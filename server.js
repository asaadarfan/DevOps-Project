require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const helmet  = require('helmet');
const path    = require('path');
const morgan  = require('morgan');

const app = express();

// ── Security & parsing middleware ───────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// ── Static frontend ─────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ── API Routes ───────────────────────────────────────────────
app.use('/api/auth',         require('./routes/auth'));
app.use('/api/users',        require('./routes/users'));
app.use('/api/staff',        require('./routes/staff'));
app.use('/api/accounts',     require('./routes/accounts'));
app.use('/api/transactions', require('./routes/transactions'));
app.use('/api/fraud',        require('./routes/fraud'));
app.use('/api/logs',         require('./routes/logs'));
app.use('/api/reports',      require('./routes/reports'));
app.use('/api/hash',         require('./routes/hash'));
app.use('/api/branches',     require('./routes/branches'));

// ── Frontend catch-all (SPA-style page routes) ──────────────
const serveHtml = (page) => (req, res) =>
  res.sendFile(path.join(__dirname, 'public/pages', page));

app.get('/',              serveHtml('index.html'));
app.get('/login',         serveHtml('login.html'));
app.get('/register',      serveHtml('register.html'));
app.get('/dashboard',     serveHtml('customer-dashboard.html'));
app.get('/staff',         serveHtml('staff-dashboard.html'));
app.get('/admin',         serveHtml('admin-dashboard.html'));

// ── 404 ──────────────────────────────────────────────────────
app.use((req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ success: false, error: 'API route not found' });
  }
  res.status(404).sendFile(path.join(__dirname, 'public/pages/index.html'));
});

// ── Global error handler ─────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.stack);
  res.status(500).json({ success: false, error: 'Internal server error' });
});

// ── Start ────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🏦  SecureBank running at http://localhost:${PORT}`);
  console.log(`   ENV: ${process.env.NODE_ENV || 'development'}\n`);
});

module.exports = app;
