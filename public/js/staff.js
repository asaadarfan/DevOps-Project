/* ============================================================
   SecureBank — Staff Dashboard Logic
   ============================================================ */

(function () {
  const user = getUser();
  if (!user || user.type !== 'staff') {
    clearToken();
    window.location.href = '/login';
  }
})();

const staffUser = getUser();
const msgEl     = document.getElementById('pageMsg');

document.getElementById('sidebarUserName')?.textContent  !== undefined && (document.getElementById('sidebarUserName').textContent  = `${staffUser.first_name} ${staffUser.last_name}`);
document.getElementById('sidebarUserEmail')?.textContent !== undefined && (document.getElementById('sidebarUserEmail').textContent = staffUser.email);
document.getElementById('sidebarRole')?.textContent      !== undefined && (document.getElementById('sidebarRole').textContent      = staffUser.role);

function signOut() { clearToken(); window.location.href = '/login'; }
document.getElementById('logoutBtn')?.addEventListener('click', signOut);
document.getElementById('topbarLogoutBtn')?.addEventListener('click', signOut);
document.querySelector('.hamburger')?.addEventListener('click', () => { document.querySelector('.sidebar')?.classList.toggle('open'); });

// Role-based nav visibility
const role = staffUser.role;
document.querySelectorAll('[data-roles]').forEach(el => {
  const allowed = el.dataset.roles.split(',');
  if (!allowed.includes(role)) el.closest('li')?.remove();
});

/* ── Section navigation ── */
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
    sectionLoader[sec]?.();
  });
});

const sectionLoader = {
  'sec-dashboard':  loadDashboard,
  'sec-customers':  loadCustomers,
  'sec-accounts':   loadAccounts,
  'sec-txns':       loadTransactions,
  'sec-fraud':      loadFraud,
  'sec-integrity':  loadIntegrity,
  'sec-logs':       loadLogs,
  'sec-reports':    loadReports,
};

showSection('sec-dashboard');
loadDashboard();

/* ── Dashboard ── */
async function loadDashboard() {
  try {
    const stats = await Reports.dashboard();
    document.getElementById('statUsers')?.textContent       !== undefined && (document.getElementById('statUsers').textContent       = stats.totalUsers        || 0);
    document.getElementById('statAccounts')?.textContent   !== undefined && (document.getElementById('statAccounts').textContent   = stats.totalAccounts      || 0);
    document.getElementById('statTxns')?.textContent       !== undefined && (document.getElementById('statTxns').textContent       = stats.totalTransactions   || 0);
    document.getElementById('statBalance')?.textContent    !== undefined && (document.getElementById('statBalance').textContent    = formatCurrency(stats.totalBalance));
    document.getElementById('statAlerts')?.textContent     !== undefined && (document.getElementById('statAlerts').textContent     = stats.pendingFraudAlerts  || 0);
  } catch (e) { console.error(e); }
}

/* ── Customers ── */
async function loadCustomers() {
  const tbody = document.getElementById('customersBody');
  if (!tbody) return;
  try {
    const result = await Users.list();
    const users  = result.users || result;
    if (!users.length) { tbody.innerHTML = '<tr class="empty-row"><td colspan="6">No customers</td></tr>'; return; }
    tbody.innerHTML = users.map(u => `
      <tr>
        <td>#${u.user_id}</td>
        <td>${u.first_name} ${u.last_name}</td>
        <td>${u.email}</td>
        <td>${u.phone || '—'}</td>
        <td>${u.branch_name || '—'}</td>
        <td>${u.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-danger">Inactive</span>'}</td>
        <td>${formatDate(u.created_at)}</td>
      </tr>`).join('');
  } catch (e) { console.error(e); }
}

/* ── Accounts ── */
async function loadAccounts() {
  const tbody = document.getElementById('staffAccountsBody');
  if (!tbody) return;
  try {
    const accounts = await Accounts.list();
    if (!accounts.length) { tbody.innerHTML = '<tr class="empty-row"><td colspan="7">No accounts</td></tr>'; return; }
    tbody.innerHTML = accounts.map(a => `
      <tr>
        <td>${a.account_number}</td>
        <td>${a.owner_name || '—'}</td>
        <td>${a.account_type}</td>
        <td>${formatCurrency(a.balance)}</td>
        <td>${statusBadge(a.status)}</td>
        <td>${a.branch_name || '—'}</td>
        <td>
          <button class="btn btn-sm btn-outline" onclick="freezeAccount(${a.account_id},'frozen')">Freeze</button>
          <button class="btn btn-sm btn-danger"  onclick="freezeAccount(${a.account_id},'closed')">Close</button>
        </td>
      </tr>`).join('');
  } catch (e) { console.error(e); }
}

async function freezeAccount(id, status) {
  try { await Accounts.updateStatus(id, status); showAlert(msgEl, `Account ${status}`); loadAccounts(); }
  catch (e) { showAlert(msgEl, e.message, 'error'); }
}

/* ── Transactions ── */
async function loadTransactions() {
  const tbody = document.getElementById('staffTxnBody');
  if (!tbody) return;
  try {
    const txns = await Transactions.list();
    if (!txns.length) { tbody.innerHTML = '<tr class="empty-row"><td colspan="7">No transactions</td></tr>'; return; }
    tbody.innerHTML = txns.map(t => `
      <tr>
        <td>#${t.transaction_id}</td>
        <td>${t.transaction_type}</td>
        <td>${formatCurrency(t.amount)}</td>
        <td>${t.from_account_number || '—'}</td>
        <td>${t.to_account_number   || '—'}</td>
        <td>${statusBadge(t.status)}</td>
        <td>${formatDate(t.created_at)}</td>
      </tr>`).join('');
  } catch (e) { console.error(e); }
}

/* ── Fraud monitoring ── */
async function loadFraud() {
  const tbody = document.getElementById('staffFraudBody');
  if (!tbody) return;
  try {
    const alerts = await Fraud.list();
    if (!alerts.length) { tbody.innerHTML = '<tr class="empty-row"><td colspan="7">No alerts</td></tr>'; return; }
    tbody.innerHTML = alerts.map(a => `
      <tr>
        <td>#${a.alert_id}</td>
        <td>#${a.transaction_id}</td>
        <td>${a.alert_type.replace(/_/g,' ')}</td>
        <td>${riskBadge(a.risk_level)}</td>
        <td>${a.description}</td>
        <td>${statusBadge(a.status)}</td>
        <td>
          ${a.status === 'pending' ? `
            <button class="btn btn-sm btn-success" onclick="resolveAlert(${a.alert_id},'resolved')">Resolve</button>
            <button class="btn btn-sm btn-danger"  onclick="resolveAlert(${a.alert_id},'rejected')">Reject</button>
          ` : '—'}
        </td>
      </tr>`).join('');
  } catch (e) { console.error(e); }
}

async function resolveAlert(id, status) {
  try { await Fraud.resolve(id, status); showAlert(msgEl, `Alert ${status}`); loadFraud(); }
  catch (e) { showAlert(msgEl, e.message, 'error'); }
}

/* ── Hash chain integrity ── */
async function loadIntegrity() {
  const container = document.getElementById('integrityContainer');
  if (!container) return;
  container.innerHTML = '<p class="text-muted">Verifying chain...</p>';
  try {
    const result = await HashChain.verify();
    const statusHtml = result.valid
      ? `<div class="alert alert-success">✅ Chain is INTACT — all ${result.totalLinks} links verified</div>`
      : `<div class="alert alert-error">❌ Chain TAMPERED — broken at sequence #${result.brokenAt} (${result.totalLinks} total links)</div>`;

    const detailsHtml = result.details.slice(-10).map(d => `
      <div class="chain-link ${d.intact ? 'intact' : 'broken'}">
        <strong>Seq #${d.hash_sequence}</strong> — Txn #${d.transaction_id}
        ${d.intact ? '<span class="badge badge-success">OK</span>' : '<span class="badge badge-danger">TAMPERED</span>'}
        <div class="chain-hash mt-1">Hash: ${d.stored_hash}</div>
      </div>`).join('');

    container.innerHTML = statusHtml + `<h3 class="mt-2 mb-1">Last 10 chain links:</h3>` + detailsHtml;
  } catch (e) { container.innerHTML = '<p class="text-muted">Failed to load chain.</p>'; }
}

/* ── Audit logs ── */
async function loadLogs() {
  const tbody = document.getElementById('logsBody');
  if (!tbody) return;
  try {
    const logs = await Logs.list();
    if (!logs.length) { tbody.innerHTML = '<tr class="empty-row"><td colspan="6">No logs</td></tr>'; return; }
    tbody.innerHTML = logs.map(l => `
      <tr>
        <td>#${l.log_id}</td>
        <td>#${l.transaction_id}</td>
        <td><span class="badge badge-info">${l.action}</span></td>
        <td>${l.user_name || l.staff_name || '—'}</td>
        <td>${l.notes || '—'}</td>
        <td>${formatDate(l.created_at)}</td>
      </tr>`).join('');
  } catch (e) { console.error(e); }
}

/* ── Reports ── */
async function loadReports() {
  try {
    const daily = await Reports.summary('daily');
    const el    = document.getElementById('reportContent');
    if (!el) return;
    el.innerHTML = `
      <div class="card mb-2">
        <div class="card-title">Daily Summary — ${new Date().toLocaleDateString()}</div>
        <p>New Customers: <strong>${daily.newCustomers}</strong></p>
        <p>Active Accounts: <strong>${daily.activeAccounts}</strong></p>
        <p>Total Balance: <strong>${formatCurrency(daily.totalBalance)}</strong></p>
        <h3 class="mt-2 mb-1">Transactions by Type/Status</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Type</th><th>Status</th><th>Count</th><th>Total Amount</th></tr></thead>
            <tbody>
              ${(daily.transactions || []).map(r => `
                <tr><td>${r.transaction_type}</td><td>${statusBadge(r.status)}</td>
                    <td>${r.count}</td><td>${formatCurrency(r.total_amount)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  } catch (e) { console.error(e); }
}

/* ── Deposit on behalf of customer (teller) ── */
document.getElementById('staffDepositForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type=submit]');
  setBtnLoading(btn, true);
  try {
    await Transactions.deposit({
      to_account_id: parseInt(e.target.to_account_id.value),
      amount:        parseFloat(e.target.amount.value),
      description:   e.target.description.value || 'Staff deposit',
    });
    showAlert(msgEl, 'Deposit processed');
    e.target.reset();
    loadDashboard();
  } catch (err) { showAlert(msgEl, err.message, 'error'); }
  finally { setBtnLoading(btn, false); }
});
