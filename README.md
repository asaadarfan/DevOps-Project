# SecureBank — Fraud-Aware Banking Management System

A complete semester-level DBMS project built with **Node.js + Express**, **PostgreSQL**, and **Vanilla HTML/CSS/JS**.

---

## Features

| Module | Details |
|---|---|
| Auth | JWT + bcrypt, role-based (customer / teller / fraud_analyst / manager / admin) |
| Banking | Deposit, Withdraw, Transfer with atomic DB transactions |
| Hash Chain | SHA-256 blockchain-inspired chain; tamper detection API |
| Fraud Engine | 4 rules: High Amount, Velocity, New Device/IP, Rapid Transfer |
| Audit Logs | Append-only TRANSACTION_LOG, trigger-generated on every commit |
| Device Sessions | IP + fingerprint tracking, trust/revoke |
| Reports | Daily & weekly summaries, top accounts, fraud by branch |
| Admin Panel | Branch & staff management, full audit, chain verification |

---

## Tech Stack

- **Backend** — Node.js 18+, Express 4, pg (PostgreSQL client)
- **Database** — PostgreSQL 14+
- **Auth** — jsonwebtoken, bcryptjs
- **Frontend** — Plain HTML5, CSS3, Vanilla JS (no frameworks)
- **Security** — helmet, cors, express-validator, parameterized queries

---

## Quick Start

### 1. Prerequisites

- Node.js 18+
- PostgreSQL 14+ running locally

### 2. Extract / navigate to project

```bash
cd securebank
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure environment

```bash
copy .env.example .env
```

Edit `.env` with your PostgreSQL credentials:

```env
DB_HOST=localhost
DB_PORT=5432
DB_NAME=securebank
DB_USER=postgres
DB_PASSWORD=your_password

JWT_SECRET=change_this_to_a_long_random_string
JWT_EXPIRES_IN=1h

PORT=3000
```

### 5. Create the database

```bash
psql -U postgres -c "CREATE DATABASE securebank;"
```

### 6. Run the schema

```bash
psql -U postgres -d securebank -f database/schema.sql
```

### 7. Seed demo data

```bash
npm run seed
```

This inserts branches, staff, customers, accounts, transactions, the full hash chain, and fraud alerts.

### 8. Start the server

```bash
npm start
# or for development with auto-restart:
npm run dev
```

### 9. Open in browser

```
http://localhost:3000
```

---

## Demo Credentials

### Customers
| Email | Password |
|---|---|
| customer1@securebank.com | password123 |
| customer2@securebank.com | password123 |
| customer3@securebank.com | password123 |

### Staff
| Email | Password | Role |
|---|---|---|
| teller@securebank.com   | staffpass123   | Teller |
| analyst@securebank.com  | analystpass123 | Fraud Analyst |
| manager@securebank.com  | managerpass123 | Manager |
| admin@securebank.com    | adminpass123   | Admin |

---

## API Reference

### Auth
| Method | Endpoint | Description |
|---|---|---|
| POST | /api/auth/register | Register new customer |
| POST | /api/auth/login | Customer login |
| POST | /api/auth/staff/login | Staff login |
| GET  | /api/auth/me | Get current user |

### Transactions
| Method | Endpoint | Description |
|---|---|---|
| POST | /api/transactions/deposit  | Deposit funds |
| POST | /api/transactions/withdraw | Withdraw funds |
| POST | /api/transactions/transfer | Transfer between accounts |
| GET  | /api/transactions          | List transactions |
| GET  | /api/transactions/:id      | Get single transaction |

### Accounts
| Method | Endpoint | Description |
|---|---|---|
| GET   | /api/accounts          | List accounts |
| GET   | /api/accounts/:id      | Get account |
| POST  | /api/accounts          | Create account |
| PATCH | /api/accounts/:id/status | Freeze / close account |

### Fraud
| Method | Endpoint | Description |
|---|---|---|
| GET   | /api/fraud               | List all alerts |
| GET   | /api/fraud/stats         | Alert counts by status |
| PATCH | /api/fraud/:id/resolve   | Resolve or reject alert |
| PATCH | /api/fraud/:id/assign    | Assign to analyst |

### Hash Chain
| Method | Endpoint | Description |
|---|---|---|
| GET | /api/hash/verify | Full chain integrity check |
| GET | /api/hash/chain  | List all chain links |
| GET | /api/hash/:txnId | Hash record for a transaction |

### Other
- `GET /api/reports/dashboard` — Admin stats overview
- `GET /api/reports/summary?period=daily|weekly` — Summary report
- `GET /api/logs` — Audit logs (staff only)
- `GET /api/branches` — Branch list
- `GET /api/staff` — Staff list (manager+)

---

## Fraud Simulation Examples

```bash
# Trigger High-Amount alert (amount > $10,000)
POST /api/transactions/deposit
Body: { "to_account_id": 1, "amount": 15000 }

# Trigger Velocity alert (5+ transactions in 60 min)
POST /api/transactions/deposit  x5 rapidly

# Trigger Rapid Transfer alert (3+ transfers in 10 min)
POST /api/transactions/transfer  x3 rapidly

# Trigger New Device alert
Login from a different IP or user-agent than usual
```

Alerts appear in `/api/fraud` and are auto-assigned to the first fraud analyst.

---

## Tamper Detection Demo

After seeding, call `GET /api/hash/verify` — you will see all links **intact**.

To simulate tampering:
```sql
-- In psql, directly alter a committed transaction amount
UPDATE transaction SET amount = 99999.00 WHERE transaction_id = 1;
```

Call `GET /api/hash/verify` again — the chain reports **TAMPERED** at sequence 1, showing both the stored hash and the recomputed expected hash so the discrepancy is visible.

---

## Project Structure

```
securebank/
├── server.js              # Express app entry point
├── .env.example           # Environment variable template
├── config/
│   ├── database.js        # PostgreSQL connection pool
│   └── jwt.js             # JWT secret + expiry
├── models/                # 9 models — DB query functions
│   ├── User.js
│   ├── Staff.js
│   ├── Account.js
│   ├── Transaction.js
│   ├── TransactionHash.js
│   ├── FraudAlert.js
│   ├── Branch.js
│   ├── DeviceSession.js
│   └── TransactionLog.js
├── controllers/           # Business logic (10 controllers)
├── routes/                # REST routes (10 route files)
├── middleware/
│   ├── auth.js            # JWT verification middleware
│   ├── roles.js           # Role-based access control
│   └── validate.js        # express-validator error handler
├── services/
│   ├── fraudEngine.js     # 4-rule fraud detection engine
│   ├── hashChain.js       # SHA-256 chain management
│   └── reportService.js   # Report generation queries
├── utils/
│   ├── crypto.js          # SHA-256 hash computation
│   └── helpers.js         # Response helpers, pagination, IP
├── public/
│   ├── css/style.css      # Global responsive styles
│   ├── js/
│   │   ├── api.js         # Shared API client + UI helpers
│   │   ├── auth.js        # Login + register logic
│   │   ├── customer.js    # Customer dashboard logic
│   │   ├── staff.js       # Staff dashboard logic
│   │   └── admin.js       # Admin panel logic
│   └── pages/
│       ├── index.html             # Landing / home page
│       ├── login.html             # Login (customer + staff toggle)
│       ├── register.html          # Customer registration
│       ├── customer-dashboard.html
│       ├── staff-dashboard.html
│       └── admin-dashboard.html
└── database/
    ├── schema.sql          # Full PostgreSQL schema with triggers
    └── seed.js             # Demo data seeder script
```

---

## Database Schema (9 Tables)

```
BRANCH           branch_id, name, address, city, phone, manager_id
USERS            user_id, name, email, bcrypt_hash, phone, national_id, branch_id
BANK_STAFF       staff_id, name, email, bcrypt_hash, role, branch_id
ACCOUNT          account_id, user_id, branch_id, account_number, type, balance, status
TRANSACTION      transaction_id, from/to accounts, amount, type, status, initiator
TRANSACTION_HASH hash_id, transaction_id (UNIQUE), current_hash, previous_hash, sequence
FRAUD_ALERT      alert_id, transaction_id, account_id, type, risk_level, status, analyst
DEVICE_SESSION   session_id, user_id, ip_address, fingerprint, trusted, active
TRANSACTION_LOG  log_id, transaction_id, action, performer, notes (append-only)
```

**Includes:** CHECK constraints, UNIQUE constraints, PK/FK constraints, indexes on all FK columns, auto-account-number trigger, auto-audit-log trigger, and atomic transfer stored procedure.

---

## Security Features

- Passwords hashed with **bcrypt** (12 rounds)
- All API routes protected by **JWT middleware**
- **Role-based access control** — 5 roles with scoped permissions
- All SQL uses **parameterized queries** — zero SQL injection risk
- **helmet.js** sets security headers
- Input validated with **express-validator**
- Device/IP session tracking with new-device fraud alerts

---

*SecureBank — DBMS Semester Project — Node.js + PostgreSQL + HTML/CSS/JS*
