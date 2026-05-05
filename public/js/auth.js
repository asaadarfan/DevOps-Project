/* ============================================================
   SecureBank — Auth page logic (login + register)
   ============================================================ */

// Redirect if already logged in
(function () {
  const token = getToken();
  const user  = getUser();
  if (token && user) {
    window.location.href = user.type === 'staff' ? '/staff' : '/dashboard';
  }
})();

/* ── LOGIN PAGE ── */
const loginForm  = document.getElementById('loginForm');
const loginAlert = document.getElementById('loginAlert');

if (loginForm) {
  // Role tabs
  document.querySelectorAll('.role-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.role-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
    });
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn      = loginForm.querySelector('button[type=submit]');
    const email    = loginForm.email.value.trim();
    const password = loginForm.password.value;
    const isStaff  = document.querySelector('.role-tab.active')?.dataset.role === 'staff';

    setBtnLoading(btn, true);
    loginAlert.innerHTML = '';

    try {
      let result;
      if (isStaff) {
        result = await Auth.loginStaff(email, password);
        const staff = result.staff;
        setToken(result.token);
        setUser({ ...staff, type: 'staff' });
        window.location.href = '/staff';
      } else {
        result = await Auth.loginUser(email, password);
        const user = result.user;
        setToken(result.token);
        setUser({ ...user, type: 'user' });
        window.location.href = '/dashboard';
      }
    } catch (err) {
      showAlert(loginAlert, err.message || 'Login failed', 'error');
    } finally {
      setBtnLoading(btn, false);
    }
  });
}

/* ── REGISTER PAGE ── */
const registerForm  = document.getElementById('registerForm');
const registerAlert = document.getElementById('registerAlert');

if (registerForm) {
  // Load branches into select
  (async () => {
    const select = document.getElementById('branch_id');
    try {
      const res = await fetch('/api/branches');
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      const json = await res.json();
      select.innerHTML = '<option value="">Select a branch</option>';
      if (json.data) {
        json.data.forEach(b => {
          const opt = document.createElement('option');
          opt.value       = b.branch_id;
          opt.textContent = `${b.name} — ${b.city}`;
          select.appendChild(opt);
        });
      }
    } catch {
      select.innerHTML = '<option value="">Unable to load branches — please refresh</option>';
    }
  })();

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = registerForm.querySelector('button[type=submit]');
    const data = {
      first_name:    registerForm.first_name.value.trim(),
      last_name:     registerForm.last_name.value.trim(),
      email:         registerForm.email.value.trim(),
      password:      registerForm.password.value,
      phone:         registerForm.phone.value.trim(),
      national_id:   registerForm.national_id.value.trim(),
      date_of_birth: registerForm.date_of_birth.value,
      branch_id:     registerForm.branch_id.value || null,
    };

    if (registerForm.password.value !== registerForm.confirm_password.value) {
      return showAlert(registerAlert, 'Passwords do not match', 'error');
    }

    setBtnLoading(btn, true);
    registerAlert.innerHTML = '';

    try {
      const result = await Auth.register(data);
      setToken(result.token);
      setUser({ ...result.user, type: 'user' });
      window.location.href = '/dashboard';
    } catch (err) {
      showAlert(registerAlert, err.message || 'Registration failed', 'error');
    } finally {
      setBtnLoading(btn, false);
    }
  });
}
