/* ============================================================
   SecureBank — Customer Dashboard Logic
   ============================================================ */

// Guard: customer only
(function () {
  const user = getUser();
  if (!user || user.type !== 'user') {
    clearToken();
    window.location.href = '/login';
  }
})();

const user = getUser();
const msgEl = document.getElementById('pageMsg');

// Populate sidebar user info
if (document.getElementById('sidebarUserName')) document.getElementById('sidebarUserName').textContent = `${user.first_name} ${user.last_name}`;
if (document.getElementById('sidebarUserEmail')) document.getElementById('sidebarUserEmail').textContent = user.email;
if (document.getElementById('sidebarRole')) document.getElementById('sidebarRole').textContent = 'Customer';

// Sign out
function signOut() { clearToken(); window.location.href = '/login'; }
document.getElementById('logoutBtn')?.addEventListener('click', signOut);
document.getElementById('topbarLogoutBtn')?.addEventListener('click', signOut);

// Hamburger
document.querySelector('.hamburger')?.addEventListener('click', () => {
  document.querySelector('.sidebar')?.classList.toggle('open');
});

/* ── Navigation sections ── */
const sections = document.querySelectorAll('.page-section');
function showSection(id) {
  sections.forEach(s => s.classList.add('hidden'));
  document.getElementById(id)?.classList.remove('hidden');
}

document.querySelectorAll('[data-section]').forEach(link => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const sec = link.dataset.section;
    showSection(sec);
    document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
    link.classList.add('active');
    if (sec === 'sec-history')   loadHistory();
    if (sec === 'sec-fraud')     loadFraudAlerts();
    if (sec === 'sec-sessions')  loadSessions();
  });
});

// Show dashboard by default
showSection('sec-dashboard');
loadDashboard();
loadAccountSelects();

/* ── Load user's accounts for transfer dropdowns ── */
let _userAccounts = [];
async function loadAccountSelects() {
  try {
    const accounts = await Accounts.list();
    _userAccounts = Array.isArray(accounts) ? accounts.filter(a => a.status === 'active') : [];
    const selects = document.querySelectorAll('.account-select');
    selects.forEach(sel => {
      sel.innerHTML = '<option value="">Select account...</option>' +
        _userAccounts.map(a =>
          `<option value="${a.account_id}">${a.account_number} (${a.account_type}) — ${formatCurrency(a.balance)}</option>`
        ).join('');
    });
  } catch (err) { console.error(err); }
}

/* ── Dashboard overview ── */
async function loadDashboard() {
  try {
    const accounts = await Accounts.list();
    let totalBal = 0;
    let accountNumber = '—';
    if (Array.isArray(accounts) && accounts.length) {
      accounts.forEach(a => { if (a.status === 'active') totalBal += parseFloat(a.balance); });
      accountNumber = accounts[0].account_number;
    }
    document.getElementById('dashBalance').textContent      = formatCurrency(totalBal);
    document.getElementById('dashAccountNumber').textContent = accountNumber;

    const txns = await Transactions.list('?limit=5');
    if (Array.isArray(txns)) {
      document.getElementById('dashTxnCount').textContent = txns.length;
      renderRecentTxns(txns.slice(0, 5));
    }
  } catch {}
}

function renderRecentTxns(txns) {
  const tbody = document.getElementById('recentTxnBody');
  if (!tbody) return;
  if (!txns.length) { tbody.innerHTML = '<tr class="empty-row"><td colspan="5">No transactions yet</td></tr>'; return; }
  tbody.innerHTML = txns.map(t => `
    <tr>
      <td>${t.transaction_id}</td>
      <td>${t.transaction_type}</td>
      <td>${formatCurrency(t.amount)}</td>
      <td>${statusBadge(t.status)}</td>
      <td>${formatDate(t.created_at)}</td>
    </tr>`).join('');
}

/* ── Transaction history ── */
async function loadHistory() {
  try {
    const txns  = await Transactions.list();
    const tbody = document.getElementById('historyBody');
    if (!tbody) return;
    if (!Array.isArray(txns) || !txns.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="7">No transactions</td></tr>';
      return;
    }
    tbody.innerHTML = txns.map(t => `
      <tr>
        <td>#${t.transaction_id}</td>
        <td>${t.transaction_type}</td>
        <td>${t.from_account_number || '—'}</td>
        <td>${t.to_account_number   || '—'}</td>
        <td>${formatCurrency(t.amount)}</td>
        <td>${statusBadge(t.status)}</td>
        <td>${formatDate(t.created_at)}</td>
      </tr>`).join('');
  } catch {}
}

/* ── Fraud alerts ── */
async function loadFraudAlerts() {
  try {
    const alerts = await Fraud.list();
    const tbody  = document.getElementById('fraudBody');
    if (!tbody) return;
    if (!Array.isArray(alerts) || !alerts.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="6">No alerts</td></tr>';
      return;
    }
    tbody.innerHTML = alerts.map(a => `
      <tr>
        <td>#${a.alert_id}</td>
        <td>${a.alert_type.replace('_',' ')}</td>
        <td>${riskBadge(a.risk_level)}</td>
        <td>${a.description}</td>
        <td>${statusBadge(a.status)}</td>
        <td>${formatDate(a.created_at)}</td>
      </tr>`).join('');
  } catch {}
}

/* ── Device sessions ── */
async function loadSessions() {
  try {
    const sessions = await Users.sessions();
    const tbody    = document.getElementById('sessionsBody');
    if (!tbody) return;
    if (!Array.isArray(sessions) || !sessions.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="6">No sessions</td></tr>';
      return;
    }
    tbody.innerHTML = sessions.map(s => `
      <tr>
        <td>${s.ip_address}</td>
        <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;">${(s.user_agent||'').substring(0,50)}...</td>
        <td>${s.is_trusted ? '<span class="badge badge-success">Trusted</span>' : '<span class="badge badge-warning">Untrusted</span>'}</td>
        <td>${s.is_active  ? '<span class="badge badge-success">Active</span>'  : '<span class="badge badge-secondary">Inactive</span>'}</td>
        <td>${formatDate(s.last_active)}</td>
        <td>${!s.is_trusted && s.is_active ? `<button class="btn btn-sm btn-outline" onclick="trustSession(${s.session_id})">Trust</button>` : ''}</td>
      </tr>`).join('');
  } catch {}
}

async function trustSession(id) {
  try { await Users.trustSession(id); loadSessions(); } catch {}
}

/* ── Transfer form ── */
document.getElementById('transferForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn  = e.target.querySelector('button[type=submit]');
  const data = {
    from_account_id: parseInt(e.target.from_account_id.value),
    to_account_id:   parseInt(e.target.to_account_id.value),
    amount:          parseFloat(e.target.amount.value),
    description:     e.target.description.value,
  };
  setBtnLoading(btn, true);
  try {
    await Transactions.transfer(data);
    showAlert(msgEl, 'Transfer successful!');
    e.target.reset();
    loadDashboard();
    loadAccountSelects();
  } catch (err) { showAlert(msgEl, err.message, 'error'); }
  finally { setBtnLoading(btn, false); }
});
