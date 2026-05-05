/* ============================================================
   SecureBank — API Client (shared across all pages)
   ============================================================ */

const API_BASE = '/api';

function getToken() {
  return localStorage.getItem('sb_token');
}

function setToken(token) {
  localStorage.setItem('sb_token', token);
}

function clearToken() {
  localStorage.removeItem('sb_token');
  localStorage.removeItem('sb_user');
}

function getUser() {
  try { return JSON.parse(localStorage.getItem('sb_user') || 'null'); }
  catch { return null; }
}

function setUser(user) {
  localStorage.setItem('sb_user', JSON.stringify(user));
}

async function apiFetch(endpoint, options = {}) {
  const token   = getToken();
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const json = await res.json().catch(() => ({}));

  if (res.status === 401) {
    clearToken();
    window.location.href = '/login';
    return;
  }

  if (!json.success && res.status >= 400) {
    throw new Error(json.error || `HTTP ${res.status}`);
  }

  return json.data !== undefined ? json.data : json;
}

/* ── Auth ── */
const Auth = {
  loginUser:  (email, password) => apiFetch('/auth/login',       { method: 'POST', body: { email, password } }),
  loginStaff: (email, password) => apiFetch('/auth/staff/login', { method: 'POST', body: { email, password } }),
  register:   (data)            => apiFetch('/auth/register',    { method: 'POST', body: data }),
  me:         ()                => apiFetch('/auth/me'),
};

/* ── Accounts ── */
const Accounts = {
  list:         ()        => apiFetch('/accounts'),
  get:          (id)      => apiFetch(`/accounts/${id}`),
  create:       (data)    => apiFetch('/accounts',         { method: 'POST',  body: data }),
  updateStatus: (id, s)   => apiFetch(`/accounts/${id}/status`, { method: 'PATCH', body: { status: s } }),
};

/* ── Transactions ── */
const Transactions = {
  list:     (params = '') => apiFetch(`/transactions${params}`),
  get:      (id)          => apiFetch(`/transactions/${id}`),
  deposit:  (data)        => apiFetch('/transactions/deposit',  { method: 'POST', body: data }),
  withdraw: (data)        => apiFetch('/transactions/withdraw', { method: 'POST', body: data }),
  transfer: (data)        => apiFetch('/transactions/transfer', { method: 'POST', body: data }),
};

/* ── Fraud ── */
const Fraud = {
  list:    (params = '') => apiFetch(`/fraud${params}`),
  get:     (id)          => apiFetch(`/fraud/${id}`),
  resolve: (id, status)  => apiFetch(`/fraud/${id}/resolve`, { method: 'PATCH', body: { status } }),
  assign:  (id, analyst_id) => apiFetch(`/fraud/${id}/assign`, { method: 'PATCH', body: { analyst_id } }),
  stats:   ()            => apiFetch('/fraud/stats'),
};

/* ── Users ── */
const Users = {
  list:       (params = '') => apiFetch(`/users${params}`),
  get:        (id)          => apiFetch(`/users/${id}`),
  update:     (id, data)    => apiFetch(`/users/${id}`,         { method: 'PATCH',  body: data }),
  deactivate: (id)          => apiFetch(`/users/${id}`,         { method: 'DELETE' }),
  sessions:   ()            => apiFetch('/users/sessions'),
  trustSession: (id)        => apiFetch(`/users/sessions/${id}/trust`, { method: 'PATCH' }),
};

/* ── Staff ── */
const Staff = {
  list:       ()       => apiFetch('/staff'),
  get:        (id)     => apiFetch(`/staff/${id}`),
  create:     (data)   => apiFetch('/staff',        { method: 'POST',   body: data }),
  update:     (id, d)  => apiFetch(`/staff/${id}`,  { method: 'PATCH',  body: d }),
  deactivate: (id)     => apiFetch(`/staff/${id}`,  { method: 'DELETE' }),
};

/* ── Branches ── */
const Branches = {
  list:   ()       => apiFetch('/branches'),
  get:    (id)     => apiFetch(`/branches/${id}`),
  create: (data)   => apiFetch('/branches',        { method: 'POST',  body: data }),
  update: (id, d)  => apiFetch(`/branches/${id}`,  { method: 'PATCH', body: d }),
};

/* ── Reports ── */
const Reports = {
  dashboard:    ()         => apiFetch('/reports/dashboard'),
  summary:      (period)   => apiFetch(`/reports/summary?period=${period}`),
  topAccounts:  ()         => apiFetch('/reports/top-accounts'),
  fraudBranch:  ()         => apiFetch('/reports/fraud-by-branch'),
};

/* ── Hash ── */
const HashChain = {
  verify: ()    => apiFetch('/hash/verify'),
  chain:  ()    => apiFetch('/hash/chain'),
  get:    (id)  => apiFetch(`/hash/${id}`),
};

/* ── Logs ── */
const Logs = {
  list: (params = '') => apiFetch(`/logs${params}`),
  forTransaction: (id) => apiFetch(`/logs/transaction/${id}`),
};

/* ── UI helpers ── */
function showAlert(container, msg, type = 'success') {
  if (!container) return;
  container.innerHTML = `<div class="alert alert-${type}">${msg}</div>`;
  setTimeout(() => { if (container) container.innerHTML = ''; }, 4000);
}

function setBtnLoading(btn, loading) {
  if (!btn) return;
  if (loading) {
    btn._origText = btn.innerHTML;
    btn.innerHTML = '<span class="spinner"></span>';
    btn.disabled  = true;
  } else {
    btn.innerHTML = btn._origText || 'Submit';
    btn.disabled  = false;
  }
}

function formatCurrency(amount) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
}

function formatDate(dateStr) {
  return dateStr ? new Date(dateStr).toLocaleString() : '—';
}

function riskBadge(level) {
  const map = { high: 'danger', medium: 'warning', low: 'success' };
  return `<span class="badge badge-${map[level] || 'secondary'}">${level}</span>`;
}

function statusBadge(status) {
  const map = { success: 'success', pending: 'warning', failed: 'danger', active: 'success', frozen: 'warning', closed: 'secondary', resolved: 'success', rejected: 'danger' };
  return `<span class="badge badge-${map[status] || 'secondary'}">${status}</span>`;
}

function openModal(id)  { document.getElementById(id)?.classList.add('open'); }
function closeModal(id) { document.getElementById(id)?.classList.remove('open'); }

// Close modal on overlay click
document.addEventListener('click', e => {
  if (e.target.classList.contains('modal-overlay')) {
    e.target.classList.remove('open');
  }
});
