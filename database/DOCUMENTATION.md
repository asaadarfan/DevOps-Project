# SecureBank — Database Architecture Documentation

**Version:** 2.0  
**Engine:** PostgreSQL 14+  
**Required Extension:** `pgcrypto` (for SHA-256 hashing)  
**Normalization Level:** BCNF (Boyce-Codd Normal Form)  

---

## 1. Architecture Overview

The SecureBank schema is structured into six logical subsystems, each enforcing a single domain boundary:

| Subsystem | Tables | Purpose |
|---|---|---|
| Reference / Lookup | 8 `lkp_*` tables | Domain values as rows, not inline CHECK enums |
| Staff System | `bank_staff`, `staff_auth`, `staff_activity_log` | Identity, credentials, and activity — separated |
| Customer System | `users`, `user_auth`, `customer_profile`, `kyc_verification`, `device_session` | Identity, credentials, extended profile, compliance, sessions |
| Account System | `account`, `daily_limits`, `account_balance_history`, `beneficiary` | Core banking state with immutable ledger history |
| Transaction System | `transaction`, `transaction_log`, `transaction_hash`, `hash_chain_audit` | Financial movements with tamper-proof audit chain |
| Fraud & Security | `fraud_rule`, `fraud_alert`, `fraud_investigation`, `security_event_log`, `login_history`, `failed_login_attempts`, `system_audit_log` | Detection, alerting, investigation, and audit |
| Admin / Reporting | `system_settings`, `report_exports`, `branch_performance` | Configuration, exports, and aggregated metrics |

---

## 2. Table-by-Table Reference

### 2.1 Lookup Tables (`lkp_*`)

All domain values that would otherwise appear in `CHECK (col IN (...))` constraints are normalized into lookup tables. This achieves:

- **Extensibility**: adding a new account type requires one `INSERT`, not a schema `ALTER`
- **Reporting**: joins to lookup tables produce human-readable names without `CASE` statements
- **BCNF**: no transitive dependencies from the lookup code to its display name

| Table | Purpose | Key Codes |
|---|---|---|
| `lkp_staff_role` | Staff permission tiers | TELLER, ANALYST, SUPERVISOR, MANAGER, ADMIN |
| `lkp_account_type` | Account product categories | SAVINGS, CURRENT, FIXED, SALARY |
| `lkp_account_status` | Account lifecycle state | ACTIVE, FROZEN, CLOSED, DORMANT, PENDING |
| `lkp_transaction_type` | Financial movement category | DEPOSIT, WITHDRAWAL, TRANSFER, REVERSAL, FEE, INTEREST |
| `lkp_transaction_status` | Transaction lifecycle state | PENDING, PROCESSING, SUCCESS, FAILED, REVERSED, FLAGGED |
| `lkp_alert_type` | Fraud detection categories | HIGH_AMOUNT, VELOCITY, NEW_DEVICE, RAPID_TRANSFER, … |
| `lkp_risk_level` | Risk scoring bands (0–100) | LOW (0–39), MEDIUM (40–69), HIGH (70–89), CRITICAL (90–100) |
| `lkp_kyc_status` | KYC compliance state | PENDING, UNDER_REVIEW, APPROVED, REJECTED, EXPIRED |

The `lkp_risk_level` table stores `min_score` and `max_score` columns, making the risk band boundaries data-driven rather than hardcoded.

---

### 2.2 Branch

`branch` stores each physical location. The `branch_code` (e.g. `SB-KHI-001`) is a human-readable unique identifier used in account number prefixes and reporting.

The `manager_id` FK references `bank_staff` and is added via `ALTER TABLE` after `bank_staff` is created, resolving the circular dependency (branch → staff → branch).

**Cascade rule:** `ON DELETE SET NULL` — removing a manager does not destroy the branch record.

---

### 2.3 Staff System

Three tables cover the staff domain:

**`bank_staff`** — Identity and role. Contains no credentials.  
**`staff_auth`** — Credentials only (1:1 with `bank_staff`, enforced by `UNIQUE (staff_id)`). Stores bcrypt hash, failed attempt counter, lockout timestamp, and refresh token hash for JWT rotation.  
**`staff_activity_log`** — Append-only record of every action a staff member performs on a business entity. Supports compliance queries like "who froze this account and when."

**BCNF rationale:** Separating auth from identity ensures that credential rotation does not modify the staff identity record, and that identity lookups do not pull credential data unnecessarily.

---

### 2.4 Customer System

**`users`** — Core identity: name, email, phone, national ID, branch assignment. The `national_id` UNIQUE constraint prevents duplicate registrations.

**`user_auth`** — Mirrors `staff_auth` design: 1:1, credential-only, UNIQUE on `user_id`. Includes `failed_attempts`, `locked_until`, and `refresh_token_hash`.

**`customer_profile`** — Extended personal attributes: address, occupation, income bracket, KYC status, risk rating. 1:1 with `users`. Separated because:
- Address and occupation change independently of identity
- Different queries need profile vs. identity
- Avoids wide row scans when only name/email is needed

**`kyc_verification`** — Compliance documents. One customer may have multiple KYC submissions over their lifetime (e.g. resubmission after rejection, renewal after expiry). The `chk_kyc_expiry` CHECK constraint prevents seeding expired documents.

**`device_session`** — Each authenticated browser/app session. Stores `jwt_jti` (JWT ID) for token revocation. `is_trusted` flag enables step-up authentication for sensitive operations from unfamiliar devices.

---

### 2.5 Account System

**`account`** — Core banking state. Key design decisions:

- `account_number` is auto-generated by the `trg_account_number` trigger using a dedicated `account_number_seq` sequence — format `SBxxxxxxxxxx` (12 chars)
- `balance` is stored as a cached value (not computed from ledger) for O(1) read performance
- `overdraft_limit` is the maximum negative balance allowed; constrained to 0 for non-CURRENT types by `fn_check_balance_constraint`
- `ON DELETE RESTRICT` on both `user_id` and `branch_id` — neither a customer nor a branch can be deleted while accounts exist
- `account_status_id` defaults to ACTIVE (status_id=1)

**`daily_limits`** — Per account type default limits. One row per account type (`UNIQUE (account_type_id)`). This is a 3NF structure: the limit is a fact about the account type, not about individual accounts. Application layer enforces these limits using `sp_transfer_funds` and `sp_withdraw_funds`.

**`account_balance_history`** — Immutable ledger. Populated by the `trg_balance_snapshot` trigger on every `UPDATE OF balance ON account`. Provides a historical audit trail of every balance change with before/after values. The `transaction_id` FK is back-filled by stored procedures after the transaction record is inserted.

**`beneficiary`** — Pre-approved payees. `internal_account_id` links to another SecureBank account (NULL for external banks). Self-beneficiary prevention is enforced at the application layer.

---

### 2.6 Transaction System

**`transaction`** — The central financial record.

- `transaction_id`: BIGSERIAL — supports billions of rows without overflow
- `reference_number`: auto-generated by `trg_reference_number` — format `TXN-YYYYMMDD-XXXXXXXXXX`
- `from_account_id` / `to_account_id`: nullable depending on type (deposits have no source, withdrawals have no destination)
- `chk_txn_not_self`: prevents same-account transfers at DB level
- `chk_txn_initiator`: at least one of `initiated_by_user` or `initiated_by_staff` must be present
- `reversal_of`: self-referencing FK — reversal transactions point to the original
- `channel`: restricted to `web`, `mobile`, `atm`, `teller`, `api`
- `fraud_score` (0–100): initially 0, updated by `fn_flag_suspicious_transaction` trigger
- `is_flagged`: boolean, set to TRUE when fraud_score ≥ 40

**Double-entry inspiration:** Although not a full double-entry ledger, every TRANSFER debits `from_account_id` and credits `to_account_id` atomically in stored procedures. The `account_balance_history` table records both changes, providing an account-level ledger.

**`transaction_log`** — Append-only state change log. Action must be one of: `created`, `approved`, `flagged`, `reversed`, `failed`, `unflagged`, `fee_applied`. Records the performer (user or staff). The `trg_auto_log_transaction` trigger creates the `created` entry on every INSERT.

---

### 2.7 Hash Chain Integrity System

**`transaction_hash`** — One row per transaction. Implements a blockchain-inspired integrity mechanism:

```
hash_input = txn_id | reference | amount | timestamp | from_acct | to_acct | type_id | previous_hash
current_hash = SHA-256(hash_input)
```

The `previous_hash` of each row equals the `current_hash` of the prior row (ordered by `hash_sequence`). Breaking any link — modifying any transaction's amount, accounts, or timestamp — invalidates all subsequent hashes. The `hash_input_data` column stores the exact serialized input so auditors can independently verify any hash.

The `trg_generate_hash` trigger uses `LOCK TABLE transaction_hash IN SHARE ROW EXCLUSIVE MODE` to prevent concurrent inserts from corrupting the sequence.

**`hash_chain_audit`** — Records of chain verification runs. Each run records the range verified, whether the chain was valid, and if not, the first broken sequence number.

**`fn_verify_hash_chain(from_seq, to_seq)`** — Returns a result table showing every hash entry with:
- `stored_hash`: what is in the database
- `computed_hash`: SHA-256 recomputed from stored input data
- `prev_matches`: whether `previous_hash` equals the prior row's `current_hash`
- `hash_valid`: `stored_hash = computed_hash AND prev_matches`

Any row where `hash_valid = FALSE` indicates tampering.

---

### 2.8 Fraud Detection System

**`fraud_rule`** — Registry of detection rules. Each rule has:
- `condition_type`: determines which logic the trigger applies (`amount_threshold`, `velocity_count`, `after_hours`, `new_device`, `pattern`, `geo_distance`)
- `threshold_value` / `threshold_unit`: parameterized limit (e.g. 50000 PKR, 5 count, 60 km)
- `score_weight`: how much this rule contributes to the transaction's `fraud_score`

New rules can be added at runtime without code changes.

**`fraud_alert`** — Generated by the `fn_flag_suspicious_transaction` trigger. One alert per rule violation per transaction. Workflow states: `OPEN → ASSIGNED → ESCALATED → RESOLVED | DISMISSED`.

**`fraud_investigation`** — One-to-one with a fraud alert. Created by analysts. Tracks findings, recommendation, and action taken. Closed with `CLOSED_FRAUD` or `CLOSED_CLEAR`.

**Trigger execution order** (all AFTER INSERT on transaction):
1. `trg_auto_log_transaction` — creates audit log entry
2. `trg_fraud_check` — evaluates rules, creates alerts, updates fraud_score on transaction
3. `trg_generate_hash` — computes SHA-256 after final transaction state is set

---

### 2.9 Security & Audit System

**`security_event_log`** — Structured security events with severity levels. The `metadata JSONB` column allows flexible structured data (e.g. `{"old_role": "TELLER", "new_role": "ANALYST"}`).

**`login_history`** — All authentication attempts for both customers (`principal_type = 'user'`) and staff (`principal_type = 'staff'`). The `principal_id` references the appropriate table based on `principal_type`. This denormalized design avoids two separate tables while allowing unified login reporting.

**`failed_login_attempts`** — Short-retention brute-force detection table. Application deletes records older than the configured lockout window. Indexed on `(principal_type, principal_id, attempted_at)` for fast counting.

**`system_audit_log`** — Privileged action audit for compliance. Records `old_value` and `new_value` as JSONB for flexible before/after comparison of any entity type.

---

### 2.10 Admin & Reporting

**`system_settings`** — Key-value configuration store with `UNIQUE (setting_key)`. Replaces environment-variable-driven config for database-managed settings like thresholds and timeouts.

**`report_exports`** — Tracks asynchronous report generation jobs. Parameters stored as JSONB enable flexible report criteria without schema changes.

**`branch_performance`** — Pre-aggregated daily metrics per branch. The `UNIQUE (branch_id, period_date)` constraint prevents duplicate daily entries. Populated by a scheduled job or after-hours trigger.

---

## 3. Normalization Analysis

### 3NF → BCNF Compliance

| Improvement | Original Problem | Solution Applied |
|---|---|---|
| Lookup tables | `CHECK (role IN ('teller','analyst',...))` violates BCNF — adding a role requires DDL | `lkp_staff_role` table: roles are rows, not CHECK values |
| Separate auth tables | `bank_staff.password_hash` is a fact about credentials, not identity | `staff_auth` (1:1) separates credential management from staff identity |
| Separate customer profile | `users` had address, occupation as direct attributes | `customer_profile` (1:1) groups demographic/KYC facts separately |
| Balance history | Balance was a single mutable value with no audit trail | `account_balance_history` captures every balance change via trigger |
| Daily limits | Per-account limits would repeat the same values for accounts of the same type | `daily_limits` references `account_type_id` — limits are facts about types |
| Fraud rules | Alert thresholds were hardcoded in trigger logic | `fraud_rule` table externalizes all rule parameters |

**Remaining design trade-off:** `login_history.principal_id` is not a strict FK (it could reference either `users` or `bank_staff`). This is an intentional polymorphic design decision for unified login reporting. Strict FK enforcement would require two separate tables or a complex inheritance structure.

---

## 4. Indexing Strategy

### Primary Query Patterns

| Query Pattern | Index |
|---|---|
| Account by account number | `idx_account_number` (unique) |
| Transaction history for an account | `idx_txn_from_date`, `idx_txn_to_date` (composite: account_id + created_at DESC) |
| Open fraud alerts by risk level | `idx_falert_risk`, `idx_falert_status` |
| Login history for a user/staff | `idx_lhist_principal` (composite: principal_type + principal_id) |
| Failed attempts by IP | `idx_fla_ip`, `idx_fla_attempted` |
| Flagged transactions only | `idx_txn_flagged` (partial index: `WHERE is_flagged = TRUE`) |
| High-score transactions | `idx_txn_score` (DESC) |
| Staff audit trail | `idx_sal_staff`, `idx_sal_created` |

**Partial index on `transaction.is_flagged`:** Since the vast majority of transactions are not flagged, a partial index (`WHERE is_flagged = TRUE`) is far smaller and faster than a full index. This is a critical fraud dashboard optimization.

**Composite indexes** on `(from_account_id, created_at DESC)` and `(to_account_id, created_at DESC)` support account statement queries in a single index scan, avoiding a sort on `created_at`.

---

## 5. Stored Procedures & Triggers Summary

### Triggers

| Trigger | Table | Timing | Purpose |
|---|---|---|---|
| `trg_account_number` | `account` | BEFORE INSERT | Auto-generate account number from sequence |
| `trg_reference_number` | `transaction` | BEFORE INSERT | Auto-generate TXN reference number |
| `trg_balance_constraint` | `account` | BEFORE INSERT/UPDATE | Enforce overdraft rules per account type |
| `trg_balance_snapshot` | `account` | AFTER UPDATE | Record balance history on every change |
| `trg_auto_log_transaction` | `transaction` | AFTER INSERT | Create 'created' audit log entry |
| `trg_fraud_check` | `transaction` | AFTER INSERT | Evaluate fraud rules and create alerts |
| `trg_generate_hash` | `transaction` | AFTER INSERT | Compute and store SHA-256 chain hash |

### Stored Procedures

| Procedure | Purpose |
|---|---|
| `sp_transfer_funds(...)` | Atomic debit + credit with overdraft, limit, and status checks |
| `sp_deposit_funds(...)` | Atomic credit with account status validation |
| `sp_withdraw_funds(...)` | Atomic debit with balance and overdraft enforcement |
| `sp_reverse_transaction(...)` | Re-route funds and mark original as REVERSED |
| `fn_verify_hash_chain(from, to)` | Return per-row hash validity for a chain range |

### Views

| View | Purpose |
|---|---|
| `vw_account_summary` | Account with owner name, branch, type, status |
| `vw_transaction_detail` | Full transaction with account numbers, staff/user names, hash |
| `vw_account_ledger` | Balance movement history with transaction context |
| `vw_fraud_dashboard` | Open fraud alerts with risk scores and investigation status |
| `vw_chain_integrity` | Live hash chain verification report |
| `vw_staff_activity` | Staff action log with role and branch context |

---

## 6. Security Design

### Credential Storage
- All passwords stored as bcrypt hashes (rounds: 12) — never plaintext
- `password_hash` is in dedicated auth tables (`user_auth`, `staff_auth`), not in the identity tables
- `refresh_token_hash` stores only the hash of the JWT refresh token — raw token is never persisted

### Session Security
- `device_session.jwt_jti` stores the JWT ID claim, enabling O(1) token revocation
- `is_trusted` flag enables step-up authentication for sensitive operations from new devices
- `expires_at` allows server-side session expiry enforcement independent of JWT expiry

### Brute-Force Protection
- `failed_attempts` counter in auth tables
- `locked_until` timestamp for time-based lockout
- `failed_login_attempts` table enables IP-level throttling in addition to account lockout

### Role-Based Access Control
- `lkp_staff_role` defines five privilege tiers
- Application enforces role checks before calling stored procedures
- `staff_activity_log` provides a non-repudiable record of every privileged action

### Audit Immutability
- `transaction_log`, `security_event_log`, `system_audit_log`, `account_balance_history` are designed as append-only (no UPDATE allowed by convention; enforced by application policy)
- Hash chain provides cryptographic tamper detection for the transaction record itself

---

## 7. Scalability Considerations

### Horizontal Partitioning Candidates

| Table | Partition Key | Strategy |
|---|---|---|
| `transaction` | `created_at` | RANGE by month — old months can be moved to cold storage |
| `account_balance_history` | `recorded_at` | RANGE by month |
| `security_event_log` | `created_at` | RANGE by month |
| `failed_login_attempts` | `attempted_at` | RANGE by day — short retention |
| `login_history` | `created_at` | RANGE by month |

### Connection Pooling
The schema is designed for `pg` with PgBouncer in transaction mode. Stored procedures are self-contained (single connection, explicit transaction management) and compatible with pooled connections.

### Read Replicas
All reporting views (`vw_fraud_dashboard`, `vw_chain_integrity`, `vw_account_ledger`) are read-only and can be routed to a streaming replica. Write operations go through stored procedures on the primary.

### JSON/JSONB Columns
`metadata` (security_event_log), `parameters` (report_exports), `old_value`/`new_value` (system_audit_log) use JSONB rather than TEXT for native indexing and query support (`@>` containment queries).

---

## 8. Backend Integration (Node.js / Express)

### Connection Setup
```javascript
const { Pool } = require('pg');
const pool = new Pool({ /* env vars */ });
```

### Calling Stored Procedures
```javascript
// Atomic transfer
const { rows } = await pool.query(
  'SELECT sp_transfer_funds($1,$2,$3,$4,$5,$6,$7,$8,$9) AS txn_id',
  [fromAccId, toAccId, amount, userId, null, description, 'web', ip, deviceFp]
);

// Atomic deposit
const { rows } = await pool.query(
  'SELECT sp_deposit_funds($1,$2,$3,$4,$5,$6,$7) AS txn_id',
  [toAccId, amount, userId, null, description, 'mobile', ip]
);
```

### Hash Chain Verification
```javascript
// Verify the last 100 transactions
const { rows } = await pool.query(
  'SELECT * FROM fn_verify_hash_chain($1, $2)',
  [lastSeq - 100, lastSeq]
);
const broken = rows.filter(r => !r.hash_valid);
```

### JWT Integration
```javascript
// Store JTI on login
await pool.query(
  'INSERT INTO device_session (user_id, jwt_jti, ip_address, device_fingerprint, ...) VALUES ($1,$2,$3::inet,$4,...)',
  [userId, jwtPayload.jti, req.ip, deviceFp]
);

// Revoke on logout
await pool.query(
  'UPDATE device_session SET is_active = FALSE WHERE jwt_jti = $1',
  [jwtPayload.jti]
);
```

---

## 9. Setup Instructions

```bash
# 1. Create database
createdb securebank

# 2. Apply schema (creates all tables, triggers, procedures, views)
psql -d securebank -f database/schema.sql

# 3. Seed demo data
node database/seed.js
```

### Environment Variables (`.env`)
```
DB_HOST=localhost
DB_PORT=5432
DB_NAME=securebank
DB_USER=postgres
DB_PASSWORD=your_password
JWT_SECRET=your_jwt_secret
```

---

## 10. Demo Credentials

### Customers
| Email | Password | Name | Notes |
|---|---|---|---|
| customer1@securebank.pk | password123 | Ali Hassan | KYC approved, 2 accounts |
| customer2@securebank.pk | password123 | Zara Butt | KYC approved, 2 accounts |
| customer3@securebank.pk | password123 | Hamza Qureshi | Current account FROZEN |
| customer4@securebank.pk | password123 | Ayesha Siddiqui | HIGH risk rating, fraud alert |
| customer5@securebank.pk | password123 | Usman Tariq | KYC PENDING |

### Staff
| Email | Password | Role |
|---|---|---|
| teller@securebank.pk | staffpass123 | Teller |
| analyst@securebank.pk | analystpass123 | Fraud Analyst |
| supervisor@securebank.pk | superpass123 | Supervisor |
| manager@securebank.pk | managerpass123 | Manager |
| admin@securebank.pk | adminpass123 | Administrator |
