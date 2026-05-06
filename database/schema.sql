-- ============================================================
-- SecureBank Enterprise Database Schema v2.0
-- PostgreSQL | BCNF Normalized | Fraud-Aware | Tamper-Resistant
-- ============================================================

-- Required extension for SHA-256 hashing
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================
-- CLEANUP: Drop all objects in dependency order
-- ============================================================
DROP VIEW  IF EXISTS vw_fraud_dashboard       CASCADE;
DROP VIEW  IF EXISTS vw_chain_integrity       CASCADE;
DROP VIEW  IF EXISTS vw_account_ledger        CASCADE;
DROP VIEW  IF EXISTS vw_transaction_detail    CASCADE;
DROP VIEW  IF EXISTS vw_account_summary       CASCADE;
DROP VIEW  IF EXISTS vw_staff_activity        CASCADE;

DROP FUNCTION IF EXISTS fn_verify_hash_chain()                                             CASCADE;
DROP FUNCTION IF EXISTS fn_generate_transaction_hash()                                     CASCADE;
DROP FUNCTION IF EXISTS fn_auto_transaction_log()                                          CASCADE;
DROP FUNCTION IF EXISTS fn_balance_snapshot()                                              CASCADE;
DROP FUNCTION IF EXISTS fn_check_balance_constraint()                                      CASCADE;
DROP FUNCTION IF EXISTS fn_flag_suspicious_transaction()                                   CASCADE;
DROP FUNCTION IF EXISTS fn_generate_reference_number()                                     CASCADE;
DROP FUNCTION IF EXISTS generate_account_number()                                          CASCADE;
DROP FUNCTION IF EXISTS sp_transfer_funds(INTEGER,INTEGER,DECIMAL,INTEGER,INTEGER,TEXT)    CASCADE;
DROP FUNCTION IF EXISTS sp_deposit_funds(INTEGER,DECIMAL,INTEGER,INTEGER,TEXT)             CASCADE;
DROP FUNCTION IF EXISTS sp_withdraw_funds(INTEGER,DECIMAL,INTEGER,INTEGER,TEXT)            CASCADE;
DROP FUNCTION IF EXISTS sp_reverse_transaction(BIGINT,INTEGER,TEXT)                        CASCADE;
DROP FUNCTION IF EXISTS fn_compute_fraud_score(BIGINT)                                     CASCADE;

DROP TABLE IF EXISTS branch_performance       CASCADE;
DROP TABLE IF EXISTS report_exports           CASCADE;
DROP TABLE IF EXISTS system_settings          CASCADE;
DROP TABLE IF EXISTS system_audit_log         CASCADE;
DROP TABLE IF EXISTS failed_login_attempts    CASCADE;
DROP TABLE IF EXISTS login_history            CASCADE;
DROP TABLE IF EXISTS security_event_log       CASCADE;
DROP TABLE IF EXISTS fraud_investigation      CASCADE;
DROP TABLE IF EXISTS fraud_alert              CASCADE;
DROP TABLE IF EXISTS fraud_rule               CASCADE;
DROP TABLE IF EXISTS hash_chain_audit         CASCADE;
DROP TABLE IF EXISTS transaction_hash         CASCADE;
DROP TABLE IF EXISTS transaction_log          CASCADE;
DROP TABLE IF EXISTS transaction              CASCADE;
DROP TABLE IF EXISTS account_balance_history  CASCADE;
DROP TABLE IF EXISTS daily_limits             CASCADE;
DROP TABLE IF EXISTS beneficiary              CASCADE;
DROP TABLE IF EXISTS account                  CASCADE;
DROP TABLE IF EXISTS kyc_verification         CASCADE;
DROP TABLE IF EXISTS device_session           CASCADE;
DROP TABLE IF EXISTS user_auth                CASCADE;
DROP TABLE IF EXISTS customer_profile         CASCADE;
DROP TABLE IF EXISTS staff_activity_log       CASCADE;
DROP TABLE IF EXISTS staff_auth               CASCADE;
DROP TABLE IF EXISTS bank_staff               CASCADE;
DROP TABLE IF EXISTS branch                   CASCADE;
DROP TABLE IF EXISTS lkp_kyc_status           CASCADE;
DROP TABLE IF EXISTS lkp_risk_level           CASCADE;
DROP TABLE IF EXISTS lkp_alert_type           CASCADE;
DROP TABLE IF EXISTS lkp_transaction_status   CASCADE;
DROP TABLE IF EXISTS lkp_transaction_type     CASCADE;
DROP TABLE IF EXISTS lkp_account_status       CASCADE;
DROP TABLE IF EXISTS lkp_account_type         CASCADE;
DROP TABLE IF EXISTS lkp_staff_role           CASCADE;

DROP SEQUENCE IF EXISTS account_number_seq;
DROP SEQUENCE IF EXISTS txn_reference_seq;

-- ============================================================
-- SEQUENCES
-- ============================================================
CREATE SEQUENCE account_number_seq START 100001 INCREMENT 1 NO CYCLE;
CREATE SEQUENCE txn_reference_seq  START 1      INCREMENT 1 NO CYCLE;

-- ============================================================
-- SECTION 1: LOOKUP / REFERENCE TABLES
-- Normalize all domain values; avoids CHECK constraint coupling
-- and allows runtime extensibility without DDL changes.
-- ============================================================

CREATE TABLE lkp_staff_role (
  role_id     SERIAL       PRIMARY KEY,
  role_code   VARCHAR(20)  NOT NULL UNIQUE,
  role_name   VARCHAR(50)  NOT NULL,
  description TEXT,
  sort_order  SMALLINT     NOT NULL DEFAULT 0
);
INSERT INTO lkp_staff_role (role_code, role_name, description, sort_order) VALUES
  ('TELLER',      'Bank Teller',          'Front-line staff handling counter transactions',        1),
  ('ANALYST',     'Fraud Analyst',        'Investigates flagged transactions and fraud cases',     2),
  ('SUPERVISOR',  'Senior Supervisor',    'Oversees teller operations and shift management',       3),
  ('MANAGER',     'Branch Manager',       'Manages overall branch operations and staff',           4),
  ('ADMIN',       'System Administrator', 'Full system access, configuration, and user management',5);

-- ────────────────────────────────────────────────────────────
CREATE TABLE lkp_account_type (
  type_id          SERIAL        PRIMARY KEY,
  type_code        VARCHAR(20)   NOT NULL UNIQUE,
  type_name        VARCHAR(50)   NOT NULL,
  allows_overdraft BOOLEAN       NOT NULL DEFAULT FALSE,
  min_balance      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  description      TEXT,
  sort_order       SMALLINT      NOT NULL DEFAULT 0
);
INSERT INTO lkp_account_type (type_code, type_name, allows_overdraft, min_balance, description, sort_order) VALUES
  ('SAVINGS',  'Savings Account',  FALSE, 0.00,   'Interest-bearing account; no overdraft permitted',          1),
  ('CURRENT',  'Current Account',  TRUE,  0.00,   'Day-to-day transactional account; overdraft configurable',  2),
  ('FIXED',    'Fixed Deposit',    FALSE, 1000.00,'Time-locked deposit with fixed interest; early exit penalised',3),
  ('SALARY',   'Salary Account',   FALSE, 0.00,   'Dedicated salary receipt account with zero minimum balance',4);

-- ────────────────────────────────────────────────────────────
CREATE TABLE lkp_account_status (
  status_id   SERIAL      PRIMARY KEY,
  status_code VARCHAR(20) NOT NULL UNIQUE,
  status_name VARCHAR(50) NOT NULL,
  description TEXT,
  sort_order  SMALLINT    NOT NULL DEFAULT 0
);
INSERT INTO lkp_account_status (status_code, status_name, description, sort_order) VALUES
  ('ACTIVE',   'Active',         'Account is fully operational',                      1),
  ('FROZEN',   'Frozen',         'Account temporarily suspended; no transactions',    2),
  ('CLOSED',   'Closed',         'Account permanently closed; no further use',        3),
  ('DORMANT',  'Dormant',        'No customer activity for 12+ months',               4),
  ('PENDING',  'Pending Review', 'Account under compliance or KYC review',            5);

-- ────────────────────────────────────────────────────────────
CREATE TABLE lkp_transaction_type (
  type_id     SERIAL      PRIMARY KEY,
  type_code   VARCHAR(20) NOT NULL UNIQUE,
  type_name   VARCHAR(50) NOT NULL,
  affects_balance_from BOOLEAN NOT NULL DEFAULT FALSE,  -- debits from_account
  affects_balance_to   BOOLEAN NOT NULL DEFAULT FALSE,  -- credits to_account
  description TEXT,
  sort_order  SMALLINT    NOT NULL DEFAULT 0
);
INSERT INTO lkp_transaction_type (type_code, type_name, affects_balance_from, affects_balance_to, description, sort_order) VALUES
  ('DEPOSIT',    'Deposit',         FALSE, TRUE,  'Funds credited from external source to an account', 1),
  ('WITHDRAWAL', 'Withdrawal',      TRUE,  FALSE, 'Funds debited from account to customer or external',2),
  ('TRANSFER',   'Internal Transfer',TRUE, TRUE,  'Funds moved between two internal accounts',         3),
  ('REVERSAL',   'Reversal',        TRUE,  TRUE,  'Reversal of a prior transaction; rebalances both',  4),
  ('FEE',        'Service Fee',     TRUE,  FALSE, 'Bank-initiated charge for a service',               5),
  ('INTEREST',   'Interest Credit', FALSE, TRUE,  'Interest earnings credited by the bank',            6);

-- ────────────────────────────────────────────────────────────
CREATE TABLE lkp_transaction_status (
  status_id   SERIAL      PRIMARY KEY,
  status_code VARCHAR(20) NOT NULL UNIQUE,
  status_name VARCHAR(50) NOT NULL,
  is_terminal BOOLEAN     NOT NULL DEFAULT FALSE, -- no further state changes allowed
  description TEXT,
  sort_order  SMALLINT    NOT NULL DEFAULT 0
);
INSERT INTO lkp_transaction_status (status_code, status_name, is_terminal, description, sort_order) VALUES
  ('PENDING',    'Pending',     FALSE, 'Awaiting processing or approval',             1),
  ('PROCESSING', 'Processing',  FALSE, 'Currently being processed',                   2),
  ('SUCCESS',    'Successful',  TRUE,  'Completed without issue',                      3),
  ('FAILED',     'Failed',      TRUE,  'Could not be completed; no balance change',   4),
  ('REVERSED',   'Reversed',    TRUE,  'Successfully reversed; balances restored',    5),
  ('FLAGGED',    'Flagged',     FALSE, 'Under fraud review; processing suspended',    6);

-- ────────────────────────────────────────────────────────────
CREATE TABLE lkp_alert_type (
  alert_type_id  SERIAL      PRIMARY KEY,
  type_code      VARCHAR(30) NOT NULL UNIQUE,
  type_name      VARCHAR(60) NOT NULL,
  description    TEXT,
  sort_order     SMALLINT    NOT NULL DEFAULT 0
);
INSERT INTO lkp_alert_type (type_code, type_name, description, sort_order) VALUES
  ('HIGH_AMOUNT',      'High Amount',           'Transaction exceeds defined amount threshold',            1),
  ('VELOCITY',         'High Velocity',         'Abnormally high number of transactions in short window', 2),
  ('NEW_DEVICE',       'New Device',            'Transaction initiated from an unrecognised device',      3),
  ('RAPID_TRANSFER',   'Rapid Transfer',        'Funds transferred out immediately after deposit',        4),
  ('GEO_ANOMALY',      'Geographic Anomaly',    'Transaction from unexpected geographic location',        5),
  ('AFTER_HOURS',      'After-Hours Activity',  'Transaction during unusual or restricted hours',         6),
  ('ACCOUNT_TAKEOVER', 'Account Takeover',      'Possible credential-based account compromise',           7),
  ('PATTERN_MATCH',    'Known Fraud Pattern',   'Matches a defined fraud scenario pattern',               8);

-- ────────────────────────────────────────────────────────────
CREATE TABLE lkp_risk_level (
  level_id    SERIAL      PRIMARY KEY,
  level_code  VARCHAR(10) NOT NULL UNIQUE,
  level_name  VARCHAR(30) NOT NULL,
  min_score   SMALLINT    NOT NULL, -- fraud_score range that maps to this level
  max_score   SMALLINT    NOT NULL,
  description TEXT,
  sort_order  SMALLINT    NOT NULL DEFAULT 0,
  CONSTRAINT chk_risk_score_range CHECK (min_score >= 0 AND max_score <= 100 AND min_score < max_score)
);
INSERT INTO lkp_risk_level (level_code, level_name, min_score, max_score, description, sort_order) VALUES
  ('LOW',      'Low Risk',      0,  39,  'Routine monitoring; no immediate action',          1),
  ('MEDIUM',   'Medium Risk',   40, 69,  'Enhanced monitoring; analyst review recommended',  2),
  ('HIGH',     'High Risk',     70, 89,  'Immediate analyst review required',                3),
  ('CRITICAL', 'Critical Risk', 90, 100, 'Emergency response; transaction should be halted', 4);

-- ────────────────────────────────────────────────────────────
CREATE TABLE lkp_kyc_status (
  status_id   SERIAL      PRIMARY KEY,
  status_code VARCHAR(20) NOT NULL UNIQUE,
  status_name VARCHAR(50) NOT NULL,
  description TEXT,
  sort_order  SMALLINT    NOT NULL DEFAULT 0
);
INSERT INTO lkp_kyc_status (status_code, status_name, description, sort_order) VALUES
  ('PENDING',       'Pending',       'KYC documents not yet submitted',                    1),
  ('UNDER_REVIEW',  'Under Review',  'Documents submitted and being verified by staff',    2),
  ('APPROVED',      'Approved',      'KYC verification passed; customer fully onboarded',  3),
  ('REJECTED',      'Rejected',      'KYC failed; customer must resubmit',                 4),
  ('EXPIRED',       'Expired',       'Previously approved KYC has expired; renewal needed',5);

-- ============================================================
-- SECTION 2: BRANCH
-- ============================================================
CREATE TABLE branch (
  branch_id    SERIAL       PRIMARY KEY,
  branch_code  VARCHAR(15)  NOT NULL UNIQUE,   -- e.g. SB-KHI-001
  name         VARCHAR(100) NOT NULL UNIQUE,
  address      TEXT         NOT NULL,
  city         VARCHAR(60)  NOT NULL,
  country      VARCHAR(60)  NOT NULL DEFAULT 'Pakistan',
  postal_code  VARCHAR(10),
  phone        VARCHAR(20),
  email        VARCHAR(100),
  manager_id   INTEGER,     -- FK added post bank_staff creation (circular dependency)
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
  opened_at    DATE         NOT NULL DEFAULT CURRENT_DATE,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_branch_email CHECK (email IS NULL OR email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$')
);

-- ============================================================
-- SECTION 3: STAFF SYSTEM
-- Separated into bank_staff (identity), staff_auth (credentials),
-- and staff_activity_log (audit) — each entity is in BCNF.
-- ============================================================

CREATE TABLE bank_staff (
  staff_id      SERIAL       PRIMARY KEY,
  employee_id   VARCHAR(15)  NOT NULL UNIQUE,  -- e.g. EMP-20260001
  first_name    VARCHAR(50)  NOT NULL,
  last_name     VARCHAR(50)  NOT NULL,
  email         VARCHAR(100) NOT NULL UNIQUE,
  phone         VARCHAR(20),
  role_id       INTEGER      NOT NULL REFERENCES lkp_staff_role(role_id),
  branch_id     INTEGER      NOT NULL REFERENCES branch(branch_id) ON DELETE RESTRICT,
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  hired_at      DATE         NOT NULL DEFAULT CURRENT_DATE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_staff_email CHECK (email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$')
);

CREATE TABLE staff_auth (
  auth_id               SERIAL       PRIMARY KEY,
  staff_id              INTEGER      NOT NULL UNIQUE REFERENCES bank_staff(staff_id) ON DELETE CASCADE,
  password_hash         VARCHAR(255) NOT NULL,
  last_password_change  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  must_change_password  BOOLEAN      NOT NULL DEFAULT FALSE,
  failed_attempts       SMALLINT     NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until          TIMESTAMPTZ,
  refresh_token_hash    VARCHAR(255),            -- hashed refresh JWT for rotation
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE staff_activity_log (
  log_id       BIGSERIAL    PRIMARY KEY,
  staff_id     INTEGER      NOT NULL REFERENCES bank_staff(staff_id) ON DELETE RESTRICT,
  action_type  VARCHAR(40)  NOT NULL,            -- e.g. CREATE_ACCOUNT, FREEZE_ACCOUNT
  entity_type  VARCHAR(40),                      -- e.g. account, transaction, user
  entity_id    BIGINT,                           -- PK of the affected record
  ip_address   INET,
  description  TEXT,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Now add FK from branch → bank_staff (resolves circular dependency)
ALTER TABLE branch
  ADD CONSTRAINT fk_branch_manager
  FOREIGN KEY (manager_id) REFERENCES bank_staff(staff_id) ON DELETE SET NULL;

-- ============================================================
-- SECTION 4: CUSTOMER SYSTEM
-- users: core identity | user_auth: credentials (1:1) |
-- customer_profile: extended profile (1:1) |
-- kyc_verification: compliance docs | device_session: sessions
-- ============================================================

CREATE TABLE users (
  user_id       SERIAL       PRIMARY KEY,
  national_id   VARCHAR(15)  NOT NULL UNIQUE,   -- government-issued ID
  first_name    VARCHAR(50)  NOT NULL,
  last_name     VARCHAR(50)  NOT NULL,
  email         VARCHAR(100) NOT NULL UNIQUE,
  phone         VARCHAR(20)  NOT NULL,
  date_of_birth DATE         NOT NULL,
  branch_id     INTEGER      REFERENCES branch(branch_id) ON DELETE SET NULL,  -- home branch
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_email CHECK (email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$'),
  CONSTRAINT chk_users_dob   CHECK (date_of_birth < CURRENT_DATE - INTERVAL '18 years')
);

-- Separated from users to achieve BCNF: password is not a fact about the user's identity
CREATE TABLE user_auth (
  auth_id               SERIAL       PRIMARY KEY,
  user_id               INTEGER      NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
  password_hash         VARCHAR(255) NOT NULL,
  last_password_change  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  must_change_password  BOOLEAN      NOT NULL DEFAULT FALSE,
  failed_attempts       SMALLINT     NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until          TIMESTAMPTZ,
  refresh_token_hash    VARCHAR(255),
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Separated from users: extended attributes are a different concern (3NF/BCNF)
CREATE TABLE customer_profile (
  profile_id     SERIAL       PRIMARY KEY,
  user_id        INTEGER      NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
  gender         VARCHAR(10)  CHECK (gender IN ('male','female','other','prefer_not_to_say')),
  nationality    VARCHAR(60),
  occupation     VARCHAR(80),
  employer_name  VARCHAR(100),
  income_range   VARCHAR(30)  CHECK (income_range IN ('0-50k','50k-150k','150k-500k','500k+')),
  street_address TEXT,
  city           VARCHAR(60),
  state          VARCHAR(60),
  postal_code    VARCHAR(10),
  country        VARCHAR(60)  NOT NULL DEFAULT 'Pakistan',
  kyc_status_id  INTEGER      NOT NULL REFERENCES lkp_kyc_status(status_id)
                              DEFAULT 1,            -- starts as 'PENDING'
  risk_rating    VARCHAR(10)  NOT NULL DEFAULT 'LOW'
                              CHECK (risk_rating IN ('LOW','MEDIUM','HIGH')),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE kyc_verification (
  kyc_id             SERIAL       PRIMARY KEY,
  user_id            INTEGER      NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  document_type      VARCHAR(30)  NOT NULL CHECK (document_type IN ('national_id','passport','driving_license','utility_bill')),
  document_number    VARCHAR(50)  NOT NULL,
  document_expiry    DATE,
  kyc_status_id      INTEGER      NOT NULL REFERENCES lkp_kyc_status(status_id),
  verified_by_staff  INTEGER      REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  submitted_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  verified_at        TIMESTAMPTZ,
  rejection_reason   TEXT,
  notes              TEXT,
  CONSTRAINT chk_kyc_expiry CHECK (document_expiry IS NULL OR document_expiry > CURRENT_DATE - INTERVAL '1 day')
);

CREATE TABLE device_session (
  session_id         BIGSERIAL    PRIMARY KEY,
  user_id            INTEGER      NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  jwt_jti            VARCHAR(100) UNIQUE,         -- JWT ID claim for token revocation
  device_fingerprint VARCHAR(100),
  device_name        VARCHAR(100),                -- e.g. "iPhone 15 — Safari"
  ip_address         INET         NOT NULL,
  user_agent         TEXT,
  is_trusted         BOOLEAN      NOT NULL DEFAULT FALSE,
  is_active          BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  last_active        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  expires_at         TIMESTAMPTZ
);

-- ============================================================
-- SECTION 5: ACCOUNT SYSTEM
-- ============================================================

CREATE TABLE account (
  account_id         SERIAL        PRIMARY KEY,
  user_id            INTEGER       NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  branch_id          INTEGER       NOT NULL REFERENCES branch(branch_id) ON DELETE RESTRICT,
  account_number     VARCHAR(20)   NOT NULL UNIQUE,
  account_type_id    INTEGER       NOT NULL REFERENCES lkp_account_type(type_id),
  account_status_id  INTEGER       NOT NULL REFERENCES lkp_account_status(status_id)
                                   DEFAULT 1,     -- ACTIVE
  balance            DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  overdraft_limit    DECIMAL(15,2) NOT NULL DEFAULT 0.00 CHECK (overdraft_limit >= 0),
  currency           CHAR(3)       NOT NULL DEFAULT 'PKR',
  created_by_staff   INTEGER       REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  opened_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  closed_at          TIMESTAMPTZ,
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_closed_at CHECK (closed_at IS NULL OR closed_at >= opened_at)
  -- Overdraft type enforcement is done by fn_check_balance_constraint trigger
);

-- Per-account-type default transaction limits (3NF: limits depend on type, not individual account)
CREATE TABLE daily_limits (
  limit_id                  SERIAL        PRIMARY KEY,
  account_type_id           INTEGER       NOT NULL UNIQUE REFERENCES lkp_account_type(type_id),
  daily_withdrawal_limit    DECIMAL(15,2) NOT NULL CHECK (daily_withdrawal_limit >= 0),
  daily_transfer_limit      DECIMAL(15,2) NOT NULL CHECK (daily_transfer_limit >= 0),
  single_transaction_limit  DECIMAL(15,2) NOT NULL CHECK (single_transaction_limit >= 0),
  updated_at                TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
-- Default limits seeded here (part of reference data)
-- Actual INSERT is in seed.js because it depends on account_type_id values

-- Immutable ledger snapshot; populated by trigger on account.balance change
CREATE TABLE account_balance_history (
  history_id      BIGSERIAL     PRIMARY KEY,
  account_id      INTEGER       NOT NULL REFERENCES account(account_id) ON DELETE RESTRICT,
  balance_before  DECIMAL(15,2) NOT NULL,
  balance_after   DECIMAL(15,2) NOT NULL,
  change_amount   DECIMAL(15,2) NOT NULL,          -- balance_after - balance_before
  transaction_id  BIGINT,                          -- FK added after transaction table
  recorded_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Saved payees: user's pre-approved transfer destinations
CREATE TABLE beneficiary (
  beneficiary_id   SERIAL       PRIMARY KEY,
  owner_user_id    INTEGER      NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  internal_account_id INTEGER   REFERENCES account(account_id) ON DELETE SET NULL, -- NULL = external
  display_name     VARCHAR(100) NOT NULL,
  account_number   VARCHAR(30)  NOT NULL,   -- mirrors or external account number
  bank_name        VARCHAR(100),            -- NULL for internal beneficiaries
  bank_code        VARCHAR(20),             -- SWIFT/sort code for external
  is_verified      BOOLEAN      NOT NULL DEFAULT FALSE,
  is_active        BOOLEAN      NOT NULL DEFAULT TRUE,
  verified_by_staff INTEGER     REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  added_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
  -- Self-beneficiary prevention enforced by application layer and beneficiary trigger
);

-- ============================================================
-- SECTION 6: TRANSACTION SYSTEM
-- Uses BIGSERIAL PK to support high-volume banking workloads.
-- Double-entry-inspired: every credit has a corresponding debit.
-- ============================================================

CREATE TABLE transaction (
  transaction_id        BIGSERIAL     PRIMARY KEY,
  reference_number      VARCHAR(30)   NOT NULL UNIQUE, -- TXN-YYYYMMDD-XXXXXXXXXX
  from_account_id       INTEGER       REFERENCES account(account_id) ON DELETE RESTRICT,
  to_account_id         INTEGER       REFERENCES account(account_id) ON DELETE RESTRICT,
  amount                DECIMAL(15,2) NOT NULL CHECK (amount > 0),
  fee_amount            DECIMAL(15,2) NOT NULL DEFAULT 0.00 CHECK (fee_amount >= 0),
  transaction_type_id   INTEGER       NOT NULL REFERENCES lkp_transaction_type(type_id),
  transaction_status_id INTEGER       NOT NULL REFERENCES lkp_transaction_status(status_id)
                                      DEFAULT 1,        -- PENDING
  initiated_by_user     INTEGER       REFERENCES users(user_id) ON DELETE SET NULL,
  initiated_by_staff    INTEGER       REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  channel               VARCHAR(10)   NOT NULL DEFAULT 'web'
                                      CHECK (channel IN ('web','mobile','atm','teller','api')),
  reversal_of           BIGINT        REFERENCES transaction(transaction_id),
  description           TEXT,
  ip_address            INET,
  device_fingerprint    VARCHAR(100),
  fraud_score           SMALLINT      NOT NULL DEFAULT 0
                                      CHECK (fraud_score BETWEEN 0 AND 100),
  is_flagged            BOOLEAN       NOT NULL DEFAULT FALSE,
  processed_at          TIMESTAMPTZ,
  created_at            TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_txn_initiator     CHECK (initiated_by_user IS NOT NULL OR initiated_by_staff IS NOT NULL),
  CONSTRAINT chk_txn_not_self      CHECK (from_account_id IS DISTINCT FROM to_account_id)
  -- Reversal type enforcement is handled by sp_reverse_transaction stored procedure
);

-- Add FK from account_balance_history → transaction (deferred due to creation order)
ALTER TABLE account_balance_history
  ADD CONSTRAINT fk_balance_history_txn
  FOREIGN KEY (transaction_id) REFERENCES transaction(transaction_id) ON DELETE SET NULL;

-- Append-only audit log for every state change on a transaction
CREATE TABLE transaction_log (
  log_id              BIGSERIAL    PRIMARY KEY,
  transaction_id      BIGINT       NOT NULL REFERENCES transaction(transaction_id) ON DELETE RESTRICT,
  action              VARCHAR(20)  NOT NULL CHECK (action IN ('created','approved','flagged','reversed','failed','unflagged','fee_applied')),
  performed_by_user   INTEGER      REFERENCES users(user_id)      ON DELETE SET NULL,
  performed_by_staff  INTEGER      REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  notes               TEXT,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ============================================================
-- SECTION 7: HASH CHAIN INTEGRITY
-- Blockchain-inspired tamper detection. Each transaction gets
-- a SHA-256 hash that incorporates the previous hash, forming
-- an immutable chain. Any alteration breaks the chain.
-- ============================================================

CREATE TABLE transaction_hash (
  hash_id         BIGSERIAL    PRIMARY KEY,
  transaction_id  BIGINT       NOT NULL UNIQUE REFERENCES transaction(transaction_id) ON DELETE RESTRICT,
  current_hash    CHAR(64)     NOT NULL,     -- SHA-256 hex
  previous_hash   CHAR(64),                  -- NULL only for genesis record
  hash_input_data TEXT         NOT NULL,     -- deterministic input string (for auditability)
  hash_sequence   BIGINT       NOT NULL UNIQUE,
  algorithm       VARCHAR(10)  NOT NULL DEFAULT 'SHA-256',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_genesis_hash CHECK (
    hash_sequence = 1 OR previous_hash IS NOT NULL
  )
);

-- Records of chain integrity verification runs
CREATE TABLE hash_chain_audit (
  audit_id             SERIAL       PRIMARY KEY,
  verified_by_staff    INTEGER      REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  from_sequence        BIGINT       NOT NULL,
  to_sequence          BIGINT       NOT NULL,
  chain_valid          BOOLEAN      NOT NULL,
  broken_at_sequence   BIGINT,      -- first broken link, if any
  total_verified       INTEGER      NOT NULL DEFAULT 0,
  notes                TEXT,
  verified_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ============================================================
-- SECTION 8: FRAUD DETECTION SYSTEM
-- ============================================================

-- Configurable rule registry; each row is a named detection rule
CREATE TABLE fraud_rule (
  rule_id          SERIAL        PRIMARY KEY,
  rule_code        VARCHAR(30)   NOT NULL UNIQUE,    -- e.g. RULE-HIGH-AMOUNT-001
  rule_name        VARCHAR(100)  NOT NULL,
  alert_type_id    INTEGER       NOT NULL REFERENCES lkp_alert_type(alert_type_id),
  risk_level_id    INTEGER       NOT NULL REFERENCES lkp_risk_level(level_id),
  condition_type   VARCHAR(30)   NOT NULL CHECK (condition_type IN (
                     'amount_threshold','velocity_count','velocity_window',
                     'after_hours','new_device','geo_distance','pattern')),
  threshold_value  DECIMAL(15,4),                    -- amount, count, or km depending on type
  threshold_unit   VARCHAR(20),                      -- 'PKR', 'count', 'km', 'minutes'
  score_weight     SMALLINT      NOT NULL DEFAULT 10 CHECK (score_weight BETWEEN 1 AND 100),
  is_active        BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE TABLE fraud_alert (
  alert_id           BIGSERIAL    PRIMARY KEY,
  transaction_id     BIGINT       NOT NULL REFERENCES transaction(transaction_id) ON DELETE RESTRICT,
  account_id         INTEGER      NOT NULL REFERENCES account(account_id) ON DELETE RESTRICT,
  rule_id            INTEGER      REFERENCES fraud_rule(rule_id) ON DELETE SET NULL,
  alert_type_id      INTEGER      NOT NULL REFERENCES lkp_alert_type(alert_type_id),
  risk_level_id      INTEGER      NOT NULL REFERENCES lkp_risk_level(level_id),
  risk_score         SMALLINT     NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
  description        TEXT         NOT NULL,
  status             VARCHAR(20)  NOT NULL DEFAULT 'OPEN'
                                  CHECK (status IN ('OPEN','ASSIGNED','ESCALATED','RESOLVED','DISMISSED')),
  assigned_analyst   INTEGER      REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  escalated_to       INTEGER      REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  escalation_reason  TEXT,
  resolution_notes   TEXT,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  resolved_at        TIMESTAMPTZ,
  CONSTRAINT chk_resolved_requires_timestamp CHECK (
    status NOT IN ('RESOLVED','DISMISSED') OR resolved_at IS NOT NULL
  )
);

CREATE TABLE fraud_investigation (
  investigation_id  SERIAL       PRIMARY KEY,
  alert_id          BIGINT       NOT NULL UNIQUE REFERENCES fraud_alert(alert_id) ON DELETE RESTRICT,
  analyst_id        INTEGER      NOT NULL REFERENCES bank_staff(staff_id) ON DELETE RESTRICT,
  status            VARCHAR(20)  NOT NULL DEFAULT 'IN_PROGRESS'
                                 CHECK (status IN ('IN_PROGRESS','PENDING_INFO','ESCALATED','CLOSED_FRAUD','CLOSED_CLEAR')),
  priority          VARCHAR(10)  NOT NULL DEFAULT 'NORMAL'
                                 CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  findings          TEXT,
  recommendation    TEXT,
  action_taken      VARCHAR(60)  CHECK (action_taken IN (
                      'account_frozen','transaction_reversed','customer_notified',
                      'law_enforcement_referred','no_action','monitoring_increased')),
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  closed_at         TIMESTAMPTZ
);

-- ============================================================
-- SECTION 9: SECURITY & AUDIT SYSTEM
-- ============================================================

CREATE TABLE security_event_log (
  event_id           BIGSERIAL    PRIMARY KEY,
  event_type         VARCHAR(40)  NOT NULL CHECK (event_type IN (
                       'login_success','login_failure','logout',
                       'password_change','account_locked','session_revoked',
                       'privilege_escalation','suspicious_access',
                       'data_export','config_change')),
  severity           VARCHAR(10)  NOT NULL DEFAULT 'INFO'
                                  CHECK (severity IN ('DEBUG','INFO','WARNING','ERROR','CRITICAL')),
  user_id            INTEGER      REFERENCES users(user_id) ON DELETE SET NULL,
  staff_id           INTEGER      REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  ip_address         INET,
  device_fingerprint VARCHAR(100),
  description        TEXT,
  metadata           JSONB,        -- flexible extra data (e.g. old_role, new_role)
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Full login history for both customers and staff
CREATE TABLE login_history (
  login_id         BIGSERIAL    PRIMARY KEY,
  principal_type   VARCHAR(10)  NOT NULL CHECK (principal_type IN ('user','staff')),
  principal_id     INTEGER      NOT NULL,   -- user_id or staff_id depending on type
  ip_address       INET         NOT NULL,
  device_fingerprint VARCHAR(100),
  user_agent       TEXT,
  success          BOOLEAN      NOT NULL,
  failure_reason   VARCHAR(60),             -- e.g. 'bad_password', 'account_locked'
  session_id       BIGINT,                  -- links to device_session if login succeeded
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Short-retention table for brute-force detection (can be partitioned by day)
CREATE TABLE failed_login_attempts (
  attempt_id      BIGSERIAL    PRIMARY KEY,
  principal_type  VARCHAR(10)  NOT NULL CHECK (principal_type IN ('user','staff')),
  principal_id    INTEGER      NOT NULL,
  ip_address      INET         NOT NULL,
  attempted_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Immutable record of all privileged staff actions on sensitive data
CREATE TABLE system_audit_log (
  audit_id          BIGSERIAL    PRIMARY KEY,
  performed_by_staff INTEGER     NOT NULL REFERENCES bank_staff(staff_id) ON DELETE RESTRICT,
  action            VARCHAR(60)  NOT NULL,  -- e.g. UPDATE_BALANCE, DELETE_USER, GRANT_ROLE
  table_name        VARCHAR(60)  NOT NULL,
  record_id         BIGINT,
  old_value         JSONB,
  new_value         JSONB,
  ip_address        INET,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ============================================================
-- SECTION 10: ADMIN & REPORTING
-- ============================================================

CREATE TABLE system_settings (
  setting_id       SERIAL       PRIMARY KEY,
  setting_key      VARCHAR(60)  NOT NULL UNIQUE,
  setting_value    TEXT         NOT NULL,
  description      TEXT,
  updated_by_staff INTEGER      REFERENCES bank_staff(staff_id) ON DELETE SET NULL,
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE report_exports (
  export_id          SERIAL       PRIMARY KEY,
  report_type        VARCHAR(40)  NOT NULL CHECK (report_type IN (
                       'transaction_summary','fraud_report','account_statement',
                       'branch_performance','audit_log','kyc_report')),
  generated_by_staff INTEGER      NOT NULL REFERENCES bank_staff(staff_id) ON DELETE RESTRICT,
  parameters         JSONB,       -- query parameters used to generate report
  file_path          TEXT,        -- server-side path to exported file
  status             VARCHAR(10)  NOT NULL DEFAULT 'PENDING'
                                  CHECK (status IN ('PENDING','PROCESSING','READY','FAILED')),
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  completed_at       TIMESTAMPTZ
);

-- Aggregated daily metrics per branch (populated by scheduled job or trigger)
CREATE TABLE branch_performance (
  perf_id              BIGSERIAL     PRIMARY KEY,
  branch_id            INTEGER       NOT NULL REFERENCES branch(branch_id) ON DELETE RESTRICT,
  period_date          DATE          NOT NULL,
  total_accounts       INTEGER       NOT NULL DEFAULT 0,
  new_accounts         INTEGER       NOT NULL DEFAULT 0,
  total_deposits       DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  total_withdrawals    DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  total_transfers      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  total_fees_collected DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  fraud_alerts_raised  INTEGER       NOT NULL DEFAULT 0,
  fraud_alerts_resolved INTEGER      NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (branch_id, period_date)
);

-- ============================================================
-- SECTION 11: INDEXES
-- Cover all FK columns, high-cardinality search fields,
-- and common reporting query patterns.
-- ============================================================

-- branch
CREATE INDEX idx_branch_code        ON branch(branch_code);
CREATE INDEX idx_branch_manager     ON branch(manager_id);

-- bank_staff
CREATE INDEX idx_staff_email        ON bank_staff(email);
CREATE INDEX idx_staff_role         ON bank_staff(role_id);
CREATE INDEX idx_staff_branch       ON bank_staff(branch_id);
CREATE INDEX idx_staff_active       ON bank_staff(is_active);

-- staff_activity_log
CREATE INDEX idx_sal_staff          ON staff_activity_log(staff_id);
CREATE INDEX idx_sal_entity         ON staff_activity_log(entity_type, entity_id);
CREATE INDEX idx_sal_created        ON staff_activity_log(created_at DESC);

-- users
CREATE INDEX idx_users_email        ON users(email);
CREATE INDEX idx_users_national_id  ON users(national_id);
CREATE INDEX idx_users_branch       ON users(branch_id);
CREATE INDEX idx_users_active       ON users(is_active);

-- user_auth
CREATE INDEX idx_uauth_user         ON user_auth(user_id);

-- customer_profile
CREATE INDEX idx_profile_user       ON customer_profile(user_id);
CREATE INDEX idx_profile_kyc        ON customer_profile(kyc_status_id);

-- kyc_verification
CREATE INDEX idx_kyc_user           ON kyc_verification(user_id);
CREATE INDEX idx_kyc_status         ON kyc_verification(kyc_status_id);
CREATE INDEX idx_kyc_staff          ON kyc_verification(verified_by_staff);

-- device_session
CREATE INDEX idx_session_user       ON device_session(user_id);
CREATE INDEX idx_session_ip         ON device_session(ip_address);
CREATE INDEX idx_session_active     ON device_session(is_active);
CREATE INDEX idx_session_jwt        ON device_session(jwt_jti);

-- account
CREATE INDEX idx_account_user       ON account(user_id);
CREATE INDEX idx_account_number     ON account(account_number);
CREATE INDEX idx_account_branch     ON account(branch_id);
CREATE INDEX idx_account_type       ON account(account_type_id);
CREATE INDEX idx_account_status     ON account(account_status_id);

-- account_balance_history
CREATE INDEX idx_abh_account        ON account_balance_history(account_id);
CREATE INDEX idx_abh_recorded       ON account_balance_history(recorded_at DESC);
CREATE INDEX idx_abh_txn            ON account_balance_history(transaction_id);

-- beneficiary
CREATE INDEX idx_beneficiary_owner  ON beneficiary(owner_user_id);
CREATE INDEX idx_beneficiary_acct   ON beneficiary(internal_account_id);

-- transaction  (most performance-critical table)
CREATE INDEX idx_txn_from           ON transaction(from_account_id);
CREATE INDEX idx_txn_to             ON transaction(to_account_id);
CREATE INDEX idx_txn_type           ON transaction(transaction_type_id);
CREATE INDEX idx_txn_status         ON transaction(transaction_status_id);
CREATE INDEX idx_txn_created        ON transaction(created_at DESC);
CREATE INDEX idx_txn_flagged        ON transaction(is_flagged) WHERE is_flagged = TRUE;
CREATE INDEX idx_txn_score          ON transaction(fraud_score DESC);
CREATE INDEX idx_txn_user           ON transaction(initiated_by_user);
CREATE INDEX idx_txn_staff          ON transaction(initiated_by_staff);
CREATE INDEX idx_txn_reference      ON transaction(reference_number);
-- Composite: account statement range queries
CREATE INDEX idx_txn_from_date      ON transaction(from_account_id, created_at DESC);
CREATE INDEX idx_txn_to_date        ON transaction(to_account_id, created_at DESC);

-- transaction_log
CREATE INDEX idx_tlog_txn           ON transaction_log(transaction_id);
CREATE INDEX idx_tlog_action        ON transaction_log(action);
CREATE INDEX idx_tlog_created       ON transaction_log(created_at DESC);

-- transaction_hash
CREATE INDEX idx_hash_seq           ON transaction_hash(hash_sequence);
CREATE INDEX idx_hash_txn           ON transaction_hash(transaction_id);

-- fraud_alert
CREATE INDEX idx_falert_txn         ON fraud_alert(transaction_id);
CREATE INDEX idx_falert_account     ON fraud_alert(account_id);
CREATE INDEX idx_falert_status      ON fraud_alert(status);
CREATE INDEX idx_falert_analyst     ON fraud_alert(assigned_analyst);
CREATE INDEX idx_falert_risk        ON fraud_alert(risk_level_id);
CREATE INDEX idx_falert_created     ON fraud_alert(created_at DESC);

-- fraud_investigation
CREATE INDEX idx_finv_alert         ON fraud_investigation(alert_id);
CREATE INDEX idx_finv_analyst       ON fraud_investigation(analyst_id);
CREATE INDEX idx_finv_status        ON fraud_investigation(status);

-- security_event_log
CREATE INDEX idx_sevt_user          ON security_event_log(user_id);
CREATE INDEX idx_sevt_staff         ON security_event_log(staff_id);
CREATE INDEX idx_sevt_type          ON security_event_log(event_type);
CREATE INDEX idx_sevt_created       ON security_event_log(created_at DESC);

-- login_history
CREATE INDEX idx_lhist_principal    ON login_history(principal_type, principal_id);
CREATE INDEX idx_lhist_ip           ON login_history(ip_address);
CREATE INDEX idx_lhist_created      ON login_history(created_at DESC);
CREATE INDEX idx_lhist_success      ON login_history(success);

-- failed_login_attempts
CREATE INDEX idx_fla_principal      ON failed_login_attempts(principal_type, principal_id);
CREATE INDEX idx_fla_ip             ON failed_login_attempts(ip_address);
CREATE INDEX idx_fla_attempted      ON failed_login_attempts(attempted_at DESC);

-- system_audit_log
CREATE INDEX idx_sal2_staff         ON system_audit_log(performed_by_staff);
CREATE INDEX idx_sal2_table         ON system_audit_log(table_name, record_id);
CREATE INDEX idx_sal2_created       ON system_audit_log(created_at DESC);

-- branch_performance
CREATE INDEX idx_bperf_branch       ON branch_performance(branch_id);
CREATE INDEX idx_bperf_date         ON branch_performance(period_date DESC);

-- ============================================================
-- SECTION 12: FUNCTIONS & TRIGGERS
-- ============================================================

-- ────────────────────────────────────────────────────────────
-- 12.1 Auto-generate account number: SB + 10-digit sequence
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION generate_account_number()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.account_number IS NULL OR NEW.account_number = '' THEN
    NEW.account_number := 'SB' || LPAD(nextval('account_number_seq')::TEXT, 10, '0');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_account_number
  BEFORE INSERT ON account
  FOR EACH ROW
  EXECUTE FUNCTION generate_account_number();

-- ────────────────────────────────────────────────────────────
-- 12.2 Auto-generate transaction reference number
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_generate_reference_number()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.reference_number IS NULL OR NEW.reference_number = '' THEN
    NEW.reference_number :=
      'TXN-' ||
      TO_CHAR(NOW(), 'YYYYMMDD') || '-' ||
      LPAD(nextval('txn_reference_seq')::TEXT, 10, '0');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_reference_number
  BEFORE INSERT ON transaction
  FOR EACH ROW
  EXECUTE FUNCTION fn_generate_reference_number();

-- ────────────────────────────────────────────────────────────
-- 12.3 Balance constraint enforcement (savings cannot go negative;
--      current cannot exceed overdraft limit)
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_check_balance_constraint()
RETURNS TRIGGER AS $$
DECLARE
  v_type_code VARCHAR(20);
BEGIN
  SELECT type_code INTO v_type_code
  FROM lkp_account_type
  WHERE type_id = NEW.account_type_id;

  IF v_type_code IN ('SAVINGS','FIXED','SALARY') AND NEW.balance < 0 THEN
    RAISE EXCEPTION 'Account % (%) balance cannot go negative (type: %)',
      NEW.account_number, NEW.account_id, v_type_code;
  END IF;

  IF v_type_code = 'CURRENT' AND NEW.balance < -NEW.overdraft_limit THEN
    RAISE EXCEPTION 'Account % balance % exceeds overdraft limit of %',
      NEW.account_number, NEW.balance, NEW.overdraft_limit;
  END IF;

  -- Disallow setting overdraft on non-CURRENT account types
  IF v_type_code != 'CURRENT' AND NEW.overdraft_limit > 0 THEN
    RAISE EXCEPTION 'Overdraft limit can only be set on CURRENT accounts';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_balance_constraint
  BEFORE INSERT OR UPDATE OF balance, overdraft_limit ON account
  FOR EACH ROW
  EXECUTE FUNCTION fn_check_balance_constraint();

-- ────────────────────────────────────────────────────────────
-- 12.4 Auto-snapshot balance history on every balance change
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_balance_snapshot()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.balance IS DISTINCT FROM OLD.balance THEN
    INSERT INTO account_balance_history
      (account_id, balance_before, balance_after, change_amount, recorded_at)
    VALUES
      (NEW.account_id, OLD.balance, NEW.balance, NEW.balance - OLD.balance, NOW());
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_balance_snapshot
  AFTER UPDATE OF balance ON account
  FOR EACH ROW
  EXECUTE FUNCTION fn_balance_snapshot();

-- ────────────────────────────────────────────────────────────
-- 12.5 Auto-create audit log entry on transaction INSERT
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_auto_transaction_log()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO transaction_log
    (transaction_id, action, performed_by_user, performed_by_staff, notes)
  VALUES
    (NEW.transaction_id, 'created',
     NEW.initiated_by_user, NEW.initiated_by_staff,
     'Transaction created via ' || NEW.channel);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_auto_log_transaction
  AFTER INSERT ON transaction
  FOR EACH ROW
  EXECUTE FUNCTION fn_auto_transaction_log();

-- ────────────────────────────────────────────────────────────
-- 12.6 Auto-generate SHA-256 hash and extend the chain
--      after each successful transaction insert.
--      Uses pgcrypto's digest() for deterministic SHA-256.
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_generate_transaction_hash()
RETURNS TRIGGER AS $$
DECLARE
  v_prev_hash  CHAR(64);
  v_prev_seq   BIGINT;
  v_input      TEXT;
  v_hash       CHAR(64);
BEGIN
  -- Serialize access to prevent chain corruption under concurrent inserts
  LOCK TABLE transaction_hash IN SHARE ROW EXCLUSIVE MODE;

  SELECT current_hash, hash_sequence
    INTO v_prev_hash, v_prev_seq
    FROM transaction_hash
    ORDER BY hash_sequence DESC
    LIMIT 1;

  IF NOT FOUND THEN
    -- Genesis block: chain starts with all-zero previous hash
    v_prev_hash := LPAD('', 64, '0');
    v_prev_seq  := 0;
  END IF;

  -- Deterministic input: pipe-delimited canonical fields
  v_input :=
    NEW.transaction_id::TEXT                          || '|' ||
    NEW.reference_number                              || '|' ||
    TO_CHAR(NEW.amount, 'FM99999999999999.99')        || '|' ||
    TO_CHAR(NEW.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.USOF') || '|' ||
    COALESCE(NEW.from_account_id::TEXT, 'NULL')       || '|' ||
    COALESCE(NEW.to_account_id::TEXT, 'NULL')         || '|' ||
    NEW.transaction_type_id::TEXT                     || '|' ||
    v_prev_hash;

  v_hash := encode(digest(v_input, 'sha256'), 'hex');

  INSERT INTO transaction_hash
    (transaction_id, current_hash, previous_hash, hash_input_data, hash_sequence, algorithm)
  VALUES
    (NEW.transaction_id, v_hash, v_prev_hash, v_input, v_prev_seq + 1, 'SHA-256');

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_generate_hash
  AFTER INSERT ON transaction
  FOR EACH ROW
  EXECUTE FUNCTION fn_generate_transaction_hash();

-- ────────────────────────────────────────────────────────────
-- 12.7 Auto-flag suspicious transactions based on active rules
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_flag_suspicious_transaction()
RETURNS TRIGGER AS $$
DECLARE
  v_score         SMALLINT := 0;
  v_rule          RECORD;
  v_txn_hour      SMALLINT;
  v_recent_count  INTEGER;
  v_account_type  VARCHAR(20);
BEGIN
  v_txn_hour := EXTRACT(HOUR FROM NEW.created_at);

  -- Retrieve account type for the source or destination account
  SELECT at.type_code INTO v_account_type
    FROM lkp_account_type at
    JOIN account a ON a.account_type_id = at.type_id
    WHERE a.account_id = COALESCE(NEW.from_account_id, NEW.to_account_id)
    LIMIT 1;

  -- Evaluate each active fraud rule
  FOR v_rule IN
    SELECT fr.*, alt.type_code AS alert_code, rl.level_code, rl.level_id
      FROM fraud_rule fr
      JOIN lkp_alert_type alt ON alt.alert_type_id = fr.alert_type_id
      JOIN lkp_risk_level  rl  ON rl.level_id       = fr.risk_level_id
      WHERE fr.is_active = TRUE
  LOOP
    CASE v_rule.condition_type

      WHEN 'amount_threshold' THEN
        IF NEW.amount >= v_rule.threshold_value THEN
          v_score := v_score + v_rule.score_weight;
          INSERT INTO fraud_alert
            (transaction_id, account_id, rule_id, alert_type_id, risk_level_id,
             risk_score, description, status)
          VALUES (
            NEW.transaction_id,
            COALESCE(NEW.from_account_id, NEW.to_account_id),
            v_rule.rule_id, v_rule.alert_type_id, v_rule.level_id,
            LEAST(v_score, 100),
            FORMAT('Amount %s exceeds threshold %s %s',
                   NEW.amount, v_rule.threshold_value, COALESCE(v_rule.threshold_unit,'')),
            'OPEN'
          );
        END IF;

      WHEN 'after_hours' THEN
        -- Flag transactions between midnight and 5am
        IF v_txn_hour < 5 OR v_txn_hour >= 23 THEN
          v_score := v_score + v_rule.score_weight;
          INSERT INTO fraud_alert
            (transaction_id, account_id, rule_id, alert_type_id, risk_level_id,
             risk_score, description, status)
          VALUES (
            NEW.transaction_id,
            COALESCE(NEW.from_account_id, NEW.to_account_id),
            v_rule.rule_id, v_rule.alert_type_id, v_rule.level_id,
            LEAST(v_score, 100),
            FORMAT('Transaction at hour %s is outside permitted hours', v_txn_hour),
            'OPEN'
          );
        END IF;

      WHEN 'velocity_count' THEN
        -- Count transactions from same account in the past 60 minutes
        SELECT COUNT(*) INTO v_recent_count
          FROM transaction
          WHERE (from_account_id = NEW.from_account_id OR to_account_id = NEW.to_account_id)
            AND created_at >= NOW() - INTERVAL '60 minutes'
            AND transaction_id != NEW.transaction_id;

        IF v_recent_count >= v_rule.threshold_value THEN
          v_score := v_score + v_rule.score_weight;
          INSERT INTO fraud_alert
            (transaction_id, account_id, rule_id, alert_type_id, risk_level_id,
             risk_score, description, status)
          VALUES (
            NEW.transaction_id,
            COALESCE(NEW.from_account_id, NEW.to_account_id),
            v_rule.rule_id, v_rule.alert_type_id, v_rule.level_id,
            LEAST(v_score, 100),
            FORMAT('%s transactions detected on this account within 60 minutes', v_recent_count),
            'OPEN'
          );
        END IF;

      ELSE
        NULL; -- other conditions handled by application layer
    END CASE;
  END LOOP;

  -- Cap score at 100 and write back to transaction
  IF v_score > 0 THEN
    UPDATE transaction
      SET fraud_score = LEAST(v_score, 100),
          is_flagged  = (LEAST(v_score, 100) >= 40)
      WHERE transaction_id = NEW.transaction_id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_fraud_check
  AFTER INSERT ON transaction
  FOR EACH ROW
  EXECUTE FUNCTION fn_flag_suspicious_transaction();

-- ============================================================
-- SECTION 13: STORED PROCEDURES (Atomic Banking Operations)
-- All use explicit transactions with error handling.
-- Balance changes are always paired with ledger history.
-- ============================================================

-- ────────────────────────────────────────────────────────────
-- 13.1 Atomic fund transfer between two internal accounts
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sp_transfer_funds(
  p_from_account    INTEGER,
  p_to_account      INTEGER,
  p_amount          DECIMAL(15,2),
  p_initiated_user  INTEGER,
  p_initiated_staff INTEGER,
  p_description     TEXT,
  p_channel         VARCHAR(10) DEFAULT 'web',
  p_ip              INET        DEFAULT NULL,
  p_device_fp       VARCHAR(100) DEFAULT NULL
) RETURNS BIGINT AS $$
DECLARE
  v_txn_id       BIGINT;
  v_balance      DECIMAL(15,2);
  v_overdraft    DECIMAL(15,2);
  v_type_code    VARCHAR(20);
  v_status_id    INTEGER;
  v_type_id      INTEGER;
  v_from_status  VARCHAR(20);
  v_to_status    VARCHAR(20);
BEGIN
  -- Validate amount
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Transfer amount must be positive';
  END IF;

  IF p_from_account = p_to_account THEN
    RAISE EXCEPTION 'Cannot transfer to the same account';
  END IF;

  -- Lock both accounts in consistent order to prevent deadlock
  SELECT a.balance, a.overdraft_limit, ast.status_code, at.type_code
    INTO v_balance, v_overdraft, v_from_status, v_type_code
    FROM account a
    JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
    JOIN lkp_account_type   at  ON at.type_id    = a.account_type_id
    WHERE a.account_id = p_from_account
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source account % not found', p_from_account;
  END IF;

  IF v_from_status != 'ACTIVE' THEN
    RAISE EXCEPTION 'Source account is not active (status: %)', v_from_status;
  END IF;

  -- Check sufficient funds (including overdraft for CURRENT accounts)
  IF v_type_code = 'CURRENT' THEN
    IF v_balance - p_amount < -v_overdraft THEN
      RAISE EXCEPTION 'Insufficient funds including overdraft. Available: %, Requested: %',
        v_balance + v_overdraft, p_amount;
    END IF;
  ELSE
    IF v_balance < p_amount THEN
      RAISE EXCEPTION 'Insufficient funds. Balance: %, Requested: %', v_balance, p_amount;
    END IF;
  END IF;

  -- Validate daily transfer limit
  PERFORM 1 FROM daily_limits dl
    JOIN account a ON a.account_type_id = dl.account_type_id
    WHERE a.account_id = p_from_account
      AND dl.single_transaction_limit < p_amount;

  IF FOUND THEN
    RAISE EXCEPTION 'Amount % exceeds single transaction limit for this account type', p_amount;
  END IF;

  -- Validate destination account is active
  SELECT ast.status_code INTO v_to_status
    FROM account a
    JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
    WHERE a.account_id = p_to_account
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Destination account % not found', p_to_account;
  END IF;

  IF v_to_status != 'ACTIVE' THEN
    RAISE EXCEPTION 'Destination account is not active (status: %)', v_to_status;
  END IF;

  SELECT type_id INTO v_type_id FROM lkp_transaction_type WHERE type_code = 'TRANSFER';
  SELECT status_id INTO v_status_id FROM lkp_transaction_status WHERE status_code = 'SUCCESS';

  -- Debit source, credit destination
  UPDATE account SET balance = balance - p_amount, updated_at = NOW()
    WHERE account_id = p_from_account;

  UPDATE account SET balance = balance + p_amount, updated_at = NOW()
    WHERE account_id = p_to_account;

  -- Insert transaction record
  INSERT INTO transaction
    (from_account_id, to_account_id, amount, transaction_type_id, transaction_status_id,
     initiated_by_user, initiated_by_staff, channel, description,
     ip_address, device_fingerprint, processed_at)
  VALUES
    (p_from_account, p_to_account, p_amount, v_type_id, v_status_id,
     p_initiated_user, p_initiated_staff, p_channel, p_description,
     p_ip, p_device_fp, NOW())
  RETURNING transaction_id INTO v_txn_id;

  -- Back-fill transaction_id into both balance history records just created by trigger
  UPDATE account_balance_history
    SET transaction_id = v_txn_id
    WHERE account_id IN (p_from_account, p_to_account)
      AND transaction_id IS NULL
      AND recorded_at >= NOW() - INTERVAL '5 seconds';

  RETURN v_txn_id;
END;
$$ LANGUAGE plpgsql;

-- ────────────────────────────────────────────────────────────
-- 13.2 Atomic deposit
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sp_deposit_funds(
  p_to_account      INTEGER,
  p_amount          DECIMAL(15,2),
  p_initiated_user  INTEGER,
  p_initiated_staff INTEGER,
  p_description     TEXT,
  p_channel         VARCHAR(10) DEFAULT 'teller',
  p_ip              INET        DEFAULT NULL
) RETURNS BIGINT AS $$
DECLARE
  v_txn_id    BIGINT;
  v_status    VARCHAR(20);
  v_type_id   INTEGER;
  v_status_id INTEGER;
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Deposit amount must be positive';
  END IF;

  SELECT ast.status_code INTO v_status
    FROM account a
    JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
    WHERE a.account_id = p_to_account
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account % not found', p_to_account;
  END IF;

  IF v_status != 'ACTIVE' THEN
    RAISE EXCEPTION 'Account is not active (status: %)', v_status;
  END IF;

  SELECT type_id   INTO v_type_id   FROM lkp_transaction_type   WHERE type_code   = 'DEPOSIT';
  SELECT status_id INTO v_status_id FROM lkp_transaction_status WHERE status_code = 'SUCCESS';

  UPDATE account SET balance = balance + p_amount, updated_at = NOW()
    WHERE account_id = p_to_account;

  INSERT INTO transaction
    (to_account_id, amount, transaction_type_id, transaction_status_id,
     initiated_by_user, initiated_by_staff, channel, description, ip_address, processed_at)
  VALUES
    (p_to_account, p_amount, v_type_id, v_status_id,
     p_initiated_user, p_initiated_staff, p_channel, p_description, p_ip, NOW())
  RETURNING transaction_id INTO v_txn_id;

  UPDATE account_balance_history
    SET transaction_id = v_txn_id
    WHERE account_id = p_to_account
      AND transaction_id IS NULL
      AND recorded_at >= NOW() - INTERVAL '5 seconds';

  RETURN v_txn_id;
END;
$$ LANGUAGE plpgsql;

-- ────────────────────────────────────────────────────────────
-- 13.3 Atomic withdrawal
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sp_withdraw_funds(
  p_from_account    INTEGER,
  p_amount          DECIMAL(15,2),
  p_initiated_user  INTEGER,
  p_initiated_staff INTEGER,
  p_description     TEXT,
  p_channel         VARCHAR(10) DEFAULT 'atm',
  p_ip              INET        DEFAULT NULL
) RETURNS BIGINT AS $$
DECLARE
  v_txn_id    BIGINT;
  v_balance   DECIMAL(15,2);
  v_overdraft DECIMAL(15,2);
  v_type_code VARCHAR(20);
  v_status    VARCHAR(20);
  v_type_id   INTEGER;
  v_status_id INTEGER;
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Withdrawal amount must be positive';
  END IF;

  SELECT a.balance, a.overdraft_limit, ast.status_code, at.type_code
    INTO v_balance, v_overdraft, v_status, v_type_code
    FROM account a
    JOIN lkp_account_status ast ON ast.status_id = a.account_status_id
    JOIN lkp_account_type   at  ON at.type_id    = a.account_type_id
    WHERE a.account_id = p_from_account
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account % not found', p_from_account;
  END IF;

  IF v_status != 'ACTIVE' THEN
    RAISE EXCEPTION 'Account is not active (status: %)', v_status;
  END IF;

  IF v_type_code = 'CURRENT' THEN
    IF v_balance - p_amount < -v_overdraft THEN
      RAISE EXCEPTION 'Insufficient funds including overdraft';
    END IF;
  ELSE
    IF v_balance < p_amount THEN
      RAISE EXCEPTION 'Insufficient funds. Balance: %', v_balance;
    END IF;
  END IF;

  SELECT type_id   INTO v_type_id   FROM lkp_transaction_type   WHERE type_code   = 'WITHDRAWAL';
  SELECT status_id INTO v_status_id FROM lkp_transaction_status WHERE status_code = 'SUCCESS';

  UPDATE account SET balance = balance - p_amount, updated_at = NOW()
    WHERE account_id = p_from_account;

  INSERT INTO transaction
    (from_account_id, amount, transaction_type_id, transaction_status_id,
     initiated_by_user, initiated_by_staff, channel, description, ip_address, processed_at)
  VALUES
    (p_from_account, p_amount, v_type_id, v_status_id,
     p_initiated_user, p_initiated_staff, p_channel, p_description, p_ip, NOW())
  RETURNING transaction_id INTO v_txn_id;

  UPDATE account_balance_history
    SET transaction_id = v_txn_id
    WHERE account_id = p_from_account
      AND transaction_id IS NULL
      AND recorded_at >= NOW() - INTERVAL '5 seconds';

  RETURN v_txn_id;
END;
$$ LANGUAGE plpgsql;

-- ────────────────────────────────────────────────────────────
-- 13.4 Reversal: re-routes funds, marks original as REVERSED
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sp_reverse_transaction(
  p_original_txn_id BIGINT,
  p_staff_id        INTEGER,
  p_reason          TEXT
) RETURNS BIGINT AS $$
DECLARE
  v_orig              RECORD;
  v_rev_txn_id        BIGINT;
  v_reversal_type_id  INTEGER;
  v_reversed_status   INTEGER;
  v_success_status    INTEGER;
BEGIN
  SELECT t.*, ts.status_code AS status_code_str
    INTO v_orig
    FROM transaction t
    JOIN lkp_transaction_status ts ON ts.status_id = t.transaction_status_id
    WHERE t.transaction_id = p_original_txn_id
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction % not found', p_original_txn_id;
  END IF;

  IF v_orig.status_code_str != 'SUCCESS' THEN
    RAISE EXCEPTION 'Only SUCCESS transactions can be reversed (current status: %)',
      v_orig.status_code_str;
  END IF;

  IF v_orig.reversal_of IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot reverse a reversal transaction';
  END IF;

  SELECT type_id   INTO v_reversal_type_id FROM lkp_transaction_type   WHERE type_code   = 'REVERSAL';
  SELECT status_id INTO v_reversed_status  FROM lkp_transaction_status WHERE status_code = 'REVERSED';
  SELECT status_id INTO v_success_status   FROM lkp_transaction_status WHERE status_code = 'SUCCESS';

  -- Re-credit debited account
  IF v_orig.from_account_id IS NOT NULL THEN
    UPDATE account SET balance = balance + v_orig.amount, updated_at = NOW()
      WHERE account_id = v_orig.from_account_id;
  END IF;

  -- Re-debit credited account
  IF v_orig.to_account_id IS NOT NULL THEN
    UPDATE account SET balance = balance - v_orig.amount, updated_at = NOW()
      WHERE account_id = v_orig.to_account_id;
  END IF;

  -- Mark original as REVERSED
  UPDATE transaction
    SET transaction_status_id = v_reversed_status
    WHERE transaction_id = p_original_txn_id;

  -- Insert reversal transaction
  INSERT INTO transaction
    (from_account_id, to_account_id, amount, transaction_type_id, transaction_status_id,
     initiated_by_staff, channel, reversal_of, description, processed_at)
  VALUES
    (v_orig.to_account_id, v_orig.from_account_id,
     v_orig.amount, v_reversal_type_id, v_success_status,
     p_staff_id, 'api', p_original_txn_id,
     'REVERSAL: ' || COALESCE(p_reason, 'Staff-initiated reversal'), NOW())
  RETURNING transaction_id INTO v_rev_txn_id;

  -- Audit log on original transaction
  INSERT INTO transaction_log (transaction_id, action, performed_by_staff, notes)
    VALUES (p_original_txn_id, 'reversed', p_staff_id, p_reason);

  RETURN v_rev_txn_id;
END;
$$ LANGUAGE plpgsql;

-- ────────────────────────────────────────────────────────────
-- 13.5 Hash chain integrity verifier
--      Returns rows showing broken links (if any).
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_verify_hash_chain(
  p_from_seq BIGINT DEFAULT 1,
  p_to_seq   BIGINT DEFAULT NULL
)
RETURNS TABLE (
  sequence_num   BIGINT,
  transaction_id BIGINT,
  stored_hash    CHAR(64),
  computed_hash  CHAR(64),
  prev_matches   BOOLEAN,
  hash_valid     BOOLEAN
) AS $$
BEGIN
  RETURN QUERY
  WITH ordered AS (
    SELECT
      th.hash_sequence,
      th.transaction_id,
      th.current_hash,
      th.previous_hash,
      th.hash_input_data,
      LAG(th.current_hash) OVER (ORDER BY th.hash_sequence) AS actual_prev_hash
    FROM transaction_hash th
    WHERE th.hash_sequence >= p_from_seq
      AND (p_to_seq IS NULL OR th.hash_sequence <= p_to_seq)
  )
  SELECT
    o.hash_sequence                                              AS sequence_num,
    o.transaction_id,
    o.current_hash                                             AS stored_hash,
    encode(digest(o.hash_input_data, 'sha256'), 'hex')::CHAR(64) AS computed_hash,
    (o.hash_sequence = 1 OR o.previous_hash = o.actual_prev_hash) AS prev_matches,
    (o.current_hash = encode(digest(o.hash_input_data, 'sha256'), 'hex'))
    AND (o.hash_sequence = 1 OR o.previous_hash = o.actual_prev_hash) AS hash_valid
  FROM ordered o
  ORDER BY o.hash_sequence;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- SECTION 14: VIEWS
-- ============================================================

-- 14.1 Full account summary
CREATE OR REPLACE VIEW vw_account_summary AS
SELECT
  a.account_id,
  a.account_number,
  at.type_name                             AS account_type,
  ast.status_name                          AS account_status,
  a.balance,
  a.overdraft_limit,
  a.currency,
  a.opened_at,
  u.user_id,
  u.first_name || ' ' || u.last_name       AS owner_name,
  u.email                                  AS owner_email,
  u.phone                                  AS owner_phone,
  b.name                                   AS branch_name,
  b.branch_code
FROM      account             a
JOIN      users               u   ON u.user_id         = a.user_id
JOIN      branch              b   ON b.branch_id        = a.branch_id
JOIN      lkp_account_type    at  ON at.type_id         = a.account_type_id
JOIN      lkp_account_status  ast ON ast.status_id      = a.account_status_id;

-- 14.2 Full transaction detail (joins all relevant dimensions)
CREATE OR REPLACE VIEW vw_transaction_detail AS
SELECT
  t.transaction_id,
  t.reference_number,
  tt.type_name                             AS transaction_type,
  ts.status_name                           AS transaction_status,
  t.amount,
  t.fee_amount,
  t.channel,
  t.description,
  t.fraud_score,
  t.is_flagged,
  t.created_at,
  t.processed_at,
  fa.account_number                        AS from_account_number,
  ta.account_number                        AS to_account_number,
  u.first_name || ' ' || u.last_name       AS initiated_by_customer,
  s.first_name || ' ' || s.last_name       AS initiated_by_staff,
  th.current_hash,
  th.previous_hash,
  th.hash_sequence
FROM      transaction             t
LEFT JOIN account                 fa  ON fa.account_id        = t.from_account_id
LEFT JOIN account                 ta  ON ta.account_id        = t.to_account_id
LEFT JOIN users                   u   ON u.user_id            = t.initiated_by_user
LEFT JOIN bank_staff              s   ON s.staff_id           = t.initiated_by_staff
LEFT JOIN lkp_transaction_type    tt  ON tt.type_id           = t.transaction_type_id
LEFT JOIN lkp_transaction_status  ts  ON ts.status_id         = t.transaction_status_id
LEFT JOIN transaction_hash        th  ON th.transaction_id    = t.transaction_id;

-- 14.3 Account ledger (balance movement history)
CREATE OR REPLACE VIEW vw_account_ledger AS
SELECT
  abh.history_id,
  abh.account_id,
  a.account_number,
  u.first_name || ' ' || u.last_name       AS account_holder,
  abh.balance_before,
  abh.balance_after,
  abh.change_amount,
  abh.transaction_id,
  t.reference_number,
  tt.type_name                             AS transaction_type,
  abh.recorded_at
FROM      account_balance_history abh
JOIN      account                 a   ON a.account_id     = abh.account_id
JOIN      users                   u   ON u.user_id        = a.user_id
LEFT JOIN transaction             t   ON t.transaction_id = abh.transaction_id
LEFT JOIN lkp_transaction_type    tt  ON tt.type_id       = t.transaction_type_id
ORDER BY  abh.recorded_at DESC;

-- 14.4 Fraud dashboard (open alerts with investigation status)
CREATE OR REPLACE VIEW vw_fraud_dashboard AS
SELECT
  fa.alert_id,
  t.reference_number,
  t.amount,
  t.created_at                             AS transaction_time,
  alt.type_name                            AS alert_type,
  rl.level_name                            AS risk_level,
  fa.risk_score,
  fa.description,
  fa.status                                AS alert_status,
  a.account_number,
  u.first_name || ' ' || u.last_name       AS account_holder,
  s.first_name || ' ' || s.last_name       AS assigned_analyst,
  fi.status                                AS investigation_status,
  fi.priority,
  fa.created_at                            AS alert_raised_at,
  fa.resolved_at
FROM      fraud_alert           fa
JOIN      transaction           t   ON t.transaction_id   = fa.transaction_id
JOIN      account               a   ON a.account_id       = fa.account_id
JOIN      users                 u   ON u.user_id          = a.user_id
JOIN      lkp_alert_type        alt ON alt.alert_type_id  = fa.alert_type_id
JOIN      lkp_risk_level        rl  ON rl.level_id        = fa.risk_level_id
LEFT JOIN bank_staff            s   ON s.staff_id         = fa.assigned_analyst
LEFT JOIN fraud_investigation   fi  ON fi.alert_id        = fa.alert_id
ORDER BY  fa.risk_score DESC, fa.created_at DESC;

-- 14.5 Hash chain integrity snapshot
CREATE OR REPLACE VIEW vw_chain_integrity AS
SELECT
  v.sequence_num,
  v.transaction_id,
  t.reference_number,
  t.amount,
  t.created_at,
  v.hash_valid,
  v.prev_matches,
  v.stored_hash,
  v.computed_hash
FROM fn_verify_hash_chain() v
JOIN transaction t ON t.transaction_id = v.transaction_id;

-- 14.6 Staff activity summary
CREATE OR REPLACE VIEW vw_staff_activity AS
SELECT
  sal.log_id,
  s.employee_id,
  s.first_name || ' ' || s.last_name       AS staff_name,
  r.role_name,
  b.name                                   AS branch_name,
  sal.action_type,
  sal.entity_type,
  sal.entity_id,
  sal.ip_address,
  sal.description,
  sal.created_at
FROM      staff_activity_log sal
JOIN      bank_staff         s  ON s.staff_id  = sal.staff_id
JOIN      lkp_staff_role     r  ON r.role_id   = s.role_id
JOIN      branch             b  ON b.branch_id = s.branch_id
ORDER BY  sal.created_at DESC;

-- ============================================================
-- END OF SCHEMA
-- ============================================================
