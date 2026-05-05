/* ============================================================
   SecureBank — Admin Dashboard Logic
   ============================================================ */

(function () {
  const user = getUser();
  if (!user || user.type !== 'staff' || !['admin', 'manager'].includes(user.role)) {
    window.location.href = '/staff';
  }
})();

const adminUser = getUser();
const msgEl     = document.getElementById('pageMsg');

document.getElementById('sidebarUserName')?.textContent  !== undefined && (document.getElementById('sidebarUserName').textContent  = `${adminUser.first_name} ${adminUser.last_name}`);
document.getElementById('sidebarUserEmail')?.textContent !== undefined && (document.getElementById('sidebarUserEmail').textContent = adminUser.email);
document.getElementById('sidebarRole')?.textContent      !== undefined && (document.getElementById('sidebarRole').textContent      = adminUser.role);

function signOut() { clearToken(); window.location.href = '/login'; }
document.getElementById('logoutBtn')?.addEventListener('click', signOut);
document.getElementById('topbarLogoutBtn')?.addEventListener('click', signOut);
document.querySelector('.hamburger')?.addEventListener('click', () => { document.querySelector('.sidebar')?.classList.toggle('open'); });

/* ── Navigation ── */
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
  'sec-overview':   loadOverview,
  'sec-branches':   loadBranches,
  'sec-staff':      loadStaff,
  'sec-fraud':      loadFraud,
  'sec-chain':      loadChain,
  'sec-logs':       loadLogs,
  'sec-reports':    loadFullReports,
};

showSection('sec-overview');
loadOverview();

/* ── Overview ── */
async function loadOverview() {
  try {
    const stats = await Reports.dashboard();
    const ids = { statUsers: stats.totalUsers, statAccounts: stats.totalAccounts, statTxns: stats.totalTransactions, statBalance: formatCurrency(stats.totalBalance), statAlerts: stats.pendingFraudAlerts };
    Object.entries(ids).forEach(([id, val]) => { const el = document.getElementById(id); if (el) el.textContent = val; });
  } catch {}
}

/* ── Branches ── */
async function loadBranches() {
  const tbody = document.getElementById('branchesBody');
  if (!tbody) return;
  try {
    const branches = await Branches.list();
    tbody.innerHTML = branches.map(b => `
      <tr>
        <td>#${b.branch_id}</td>
        <td>${b.name}</td>
        <td>${b.city}</td>
        <td>${b.address}</td>
        <td>${b.phone || '—'}</td>
        <td>${b.manager_name || '—'}</td>
        <td>
          <button class="btn btn-sm btn-outline" onclick="editBranch(${b.branch_id})">Edit</button>
        </td>
      </tr>`).join('');
  } catch {}
}

document.getElementById('createBranchForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type=submit]');
  setBtnLoading(btn, true);
  try {
    await Branches.create({
      name:    e.target.name.value.trim(),
      address: e.target.address.value.trim(),
      city:    e.target.city.value.trim(),
      phone:   e.target.phone.value.trim(),
    });
    showAlert(msgEl, 'Branch created');
    e.target.reset();
    closeModal('branchModal');
    loadBranches();
  } catch (err) { showAlert(msgEl, err.message, 'error'); }
  finally { setBtnLoading(btn, false); }
});

function editBranch(id) { /* In a real UI, populate and open an edit modal */ alert(`Edit branch ${id} — implement edit modal`); }

/* ── Staff management ── */
async function loadStaff() {
  const tbody = document.getElementById('staffBody');
  if (!tbody) return;
  try {
    const staff = await Staff.list();
    tbody.innerHTML = staff.map(s => `
      <tr>
        <td>#${s.staff_id}</td>
        <td>${s.first_name} ${s.last_name}</td>
        <td>${s.email}</td>
        <td><span class="badge badge-info">${s.role}</span></td>
        <td>${s.branch_name || '—'}</td>
        <td>${s.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-danger">Inactive</span>'}</td>
        <td>
          <button class="btn btn-sm btn-danger" onclick="deactivateStaff(${s.staff_id})">Deactivate</button>
        </td>
      </tr>`).join('');
  } catch {}
}

document.getElementById('createStaffForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type=submit]');
  setBtnLoading(btn, true);
  try {
    await Staff.create({
      first_name: e.target.first_name.value.trim(),
      last_name:  e.target.last_name.value.trim(),
      email:      e.target.email.value.trim(),
      password:   e.target.password.value,
      role:       e.target.role.value,
      branch_id:  e.target.branch_id.value || null,
      phone:      e.target.phone.value.trim(),
    });
    showAlert(msgEl, 'Staff member created');
    e.target.reset();
    closeModal('staffModal');
    loadStaff();
  } catch (err) { showAlert(msgEl, err.message, 'error'); }
  finally { setBtnLoading(btn, false); }
});

// Populate branch select in staff modal
async function populateBranchSelect() {
  try {
    const branches = await Branches.list();
    const sel = document.getElementById('staffBranchSelect');
    if (!sel) return;
    sel.innerHTML = '<option value="">Select branch...</option>' + branches.map(b => `<option value="${b.branch_id}">${b.name}</option>`).join('');
  } catch {}
}
document.getElementById('openStaffModal')?.addEventListener('click', () => { populateBranchSelect(); openModal('staffModal'); });

async function deactivateStaff(id) {
  if (!confirm('Deactivate this staff member?')) return;
  try { await Staff.deactivate(id); showAlert(msgEl, 'Staff deactivated'); loadStaff(); }
  catch (e) { showAlert(msgEl, e.message, 'error'); }
}

/* ── Fraud monitoring ── */
async function loadFraud() {
  const tbody = document.getElementById('adminFraudBody');
  if (!tbody) return;
  try {
    const alerts = await Fraud.list();
    tbody.innerHTML = alerts.map(a => `
      <tr>
        <td>#${a.alert_id}</td>
        <td>#${a.transaction_id}</td>
        <td>${a.alert_type.replace(/_/g,' ')}</td>
        <td>${riskBadge(a.risk_level)}</td>
        <td>${a.analyst_name || 'Unassigned'}</td>
        <td>${statusBadge(a.status)}</td>
        <td>${formatDate(a.created_at)}</td>
      </tr>`).join('');
  } catch {}
}

/* ── Hash chain ── */
async function loadChain() {
  const container = document.getElementById('chainContainer');
  if (!container) return;
  container.innerHTML = '<p class="text-muted">Loading chain...</p>';
  try {
    const verify = await HashChain.verify();
    const header = verify.valid
      ? `<div class="alert alert-success">✅ Chain INTACT — ${verify.totalLinks} links</div>`
      : `<div class="alert alert-error">❌ TAMPERED at sequence #${verify.brokenAt}</div>`;
    container.innerHTML = header + verify.details.map(d => `
      <div class="chain-link ${d.intact ? 'intact' : 'broken'}">
        <strong>Seq #${d.hash_sequence}</strong> &nbsp; Txn #${d.transaction_id}
        &nbsp; ${d.intact ? '<span class="badge badge-success">Intact</span>' : '<span class="badge badge-danger">BROKEN</span>'}
        <div class="chain-hash">Stored:   ${d.stored_hash}</div>
        ${!d.intact ? `<div class="chain-hash" style="color:var(--danger)">Expected: ${d.computed_hash}</div>` : ''}
      </div>`).join('');
  } catch { container.innerHTML = '<p class="text-muted">Error loading chain.</p>'; }
}

/* ── Audit logs ── */
async function loadLogs() {
  const tbody = document.getElementById('adminLogsBody');
  if (!tbody) return;
  try {
    const logs = await Logs.list();
    tbody.innerHTML = logs.map(l => `
      <tr>
        <td>#${l.log_id}</td>
        <td>#${l.transaction_id}</td>
        <td>${l.transaction_type || ''} ${formatCurrency(l.amount || 0)}</td>
        <td><span class="badge badge-info">${l.action}</span></td>
        <td>${l.user_name || l.staff_name || '—'}</td>
        <td>${l.notes || '—'}</td>
        <td>${formatDate(l.created_at)}</td>
      </tr>`).join('');
  } catch {}
}

/* ── Full reports ── */
async function loadFullReports() {
  try {
    const [weekly, branchFraud] = await Promise.all([Reports.summary('weekly'), Reports.fraudBranch()]);
    const el = document.getElementById('fullReportContent');
    if (!el) return;
    el.innerHTML = `
      <div class="card mb-2">
        <div class="card-title">Weekly Report</div>
        <div class="stats-grid">
          <div class="stat-card"><div class="label">New Customers</div><div class="value">${weekly.newCustomers}</div></div>
          <div class="stat-card"><div class="label">Total Balance</div><div class="value">${formatCurrency(weekly.totalBalance)}</div></div>
          <div class="stat-card"><div class="label">Active Accounts</div><div class="value">${weekly.activeAccounts}</div></div>
        </div>
      </div>
      <div class="card">
        <div class="card-title">Fraud Alerts by Branch</div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Branch</th><th>Risk Level</th><th>Alerts</th></tr></thead>
            <tbody>
              ${branchFraud.map(r => `<tr><td>${r.branch_name}</td><td>${riskBadge(r.risk_level)}</td><td>${r.alert_count}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  } catch {}
}
