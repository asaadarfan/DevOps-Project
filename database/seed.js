// ============================================================
// SecureBank — Enterprise Database Seeder v2.0
// Run: node database/seed.js
// Requires schema.sql to have been executed first.
// ============================================================
'use strict';
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  host:     process.env.DB_HOST     || 'localhost',
  port:     parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME     || 'securebank',
  user:     process.env.DB_USER     || 'postgres',
  password: process.env.DB_PASSWORD || '',
});

// ────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────
const log  = (msg) => console.log(`  ✔  ${msg}`);
const head = (msg) => console.log(`\n◆ ${msg}`);

/** Build a code→id lookup map from a lookup table */
async function buildMap(client, table, codeCol, idCol) {
  const { rows } = await client.query(
    `SELECT ${idCol} AS id, ${codeCol} AS code FROM ${table}`
  );
  return Object.fromEntries(rows.map(r => [r.code, r.id]));
}

// ────────────────────────────────────────────────────────────
// Main seeder
// ────────────────────────────────────────────────────────────
async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    console.log('\n╔══════════════════════════════════════════════╗');
    console.log('║   SecureBank — Database Seeder v2.0          ║');
    console.log('╚══════════════════════════════════════════════╝\n');

    // ── Load lookup IDs ────────────────────────────────────
    const roleMap     = await buildMap(client, 'lkp_staff_role',        'role_code',   'role_id');
    const acctTypeMap = await buildMap(client, 'lkp_account_type',      'type_code',   'type_id');
    const acctStatMap = await buildMap(client, 'lkp_account_status',    'status_code', 'status_id');
    const txnTypeMap  = await buildMap(client, 'lkp_transaction_type',  'type_code',   'type_id');
    const txnStatMap  = await buildMap(client, 'lkp_transaction_status','status_code', 'status_id');
    const alertMap    = await buildMap(client, 'lkp_alert_type',        'type_code',   'alert_type_id');
    const riskMap     = await buildMap(client, 'lkp_risk_level',        'level_code',  'level_id');
    const kycStatMap  = await buildMap(client, 'lkp_kyc_status',        'status_code', 'status_id');
    log('Lookup maps loaded');

    // ══════════════════════════════════════════════════════
    // 1. DAILY LIMITS  (reference data per account type)
    // ══════════════════════════════════════════════════════
    head('Daily Limits');
    await client.query(`
      INSERT INTO daily_limits
        (account_type_id, daily_withdrawal_limit, daily_transfer_limit, single_transaction_limit)
      VALUES
        ($1, 50000.00,  100000.00, 50000.00),
        ($2, 200000.00, 500000.00, 200000.00),
        ($3, 0.00,      0.00,      0.00),
        ($4, 100000.00, 100000.00, 100000.00)
      ON CONFLICT (account_type_id) DO NOTHING
    `, [acctTypeMap.SAVINGS, acctTypeMap.CURRENT, acctTypeMap.FIXED, acctTypeMap.SALARY]);
    log('Daily limits seeded');

    // ══════════════════════════════════════════════════════
    // 2. SYSTEM SETTINGS
    // ══════════════════════════════════════════════════════
    head('System Settings');
    const settings = [
      ['max_login_attempts',       '5',       'Maximum failed logins before account lockout'],
      ['lock_duration_minutes',    '30',      'Account lockout duration in minutes'],
      ['session_timeout_minutes',  '60',      'JWT session expiry in minutes'],
      ['high_amount_threshold',    '50000',   'PKR threshold triggering high-amount fraud rule'],
      ['velocity_window_minutes',  '60',      'Time window (minutes) for velocity rule checks'],
      ['velocity_max_count',       '5',       'Max transactions within window before velocity alert'],
      ['maintenance_mode',         'false',   'Set true to enable read-only maintenance mode'],
      ['bank_name',                'SecureBank Pakistan', 'Official bank name'],
      ['bank_swift',               'SBKPPKKA','SWIFT/BIC code'],
      ['default_currency',         'PKR',     'Default transaction currency'],
      ['min_transfer_amount',      '10',      'Minimum allowed transfer in PKR'],
      ['kyc_expiry_years',         '3',       'KYC approval validity in years'],
    ];
    for (const [key, val, desc] of settings) {
      await client.query(`
        INSERT INTO system_settings (setting_key, setting_value, description)
        VALUES ($1, $2, $3)
        ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value
      `, [key, val, desc]);
    }
    log('System settings seeded');

    // ══════════════════════════════════════════════════════
    // 3. FRAUD RULES
    // ══════════════════════════════════════════════════════
    head('Fraud Rules');
    const fraudRules = [
      {
        code: 'RULE-HIGH-AMT-001', name: 'High Amount Alert (Standard)',
        alertCode: 'HIGH_AMOUNT', riskCode: 'MEDIUM',
        condType: 'amount_threshold', threshold: 50000, unit: 'PKR', weight: 30,
      },
      {
        code: 'RULE-HIGH-AMT-002', name: 'High Amount Alert (Critical)',
        alertCode: 'HIGH_AMOUNT', riskCode: 'HIGH',
        condType: 'amount_threshold', threshold: 200000, unit: 'PKR', weight: 60,
      },
      {
        code: 'RULE-VELOCITY-001', name: 'Transaction Velocity Check',
        alertCode: 'VELOCITY', riskCode: 'MEDIUM',
        condType: 'velocity_count', threshold: 5, unit: 'count', weight: 25,
      },
      {
        code: 'RULE-AFTER-HRS-001', name: 'After-Hours Transaction',
        alertCode: 'AFTER_HOURS', riskCode: 'LOW',
        condType: 'after_hours', threshold: null, unit: null, weight: 20,
      },
      {
        code: 'RULE-RAPID-TRF-001', name: 'Rapid Transfer After Deposit',
        alertCode: 'RAPID_TRANSFER', riskCode: 'HIGH',
        condType: 'pattern', threshold: null, unit: null, weight: 35,
      },
      {
        code: 'RULE-NEW-DEVICE-001', name: 'Transaction from New Device',
        alertCode: 'NEW_DEVICE', riskCode: 'LOW',
        condType: 'new_device', threshold: null, unit: null, weight: 15,
      },
    ];

    const ruleIds = [];
    for (const r of fraudRules) {
      const res = await client.query(`
        INSERT INTO fraud_rule
          (rule_code, rule_name, alert_type_id, risk_level_id, condition_type,
           threshold_value, threshold_unit, score_weight)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        RETURNING rule_id
      `, [r.code, r.name, alertMap[r.alertCode], riskMap[r.riskCode],
          r.condType, r.threshold, r.unit, r.weight]);
      ruleIds.push(res.rows[0].rule_id);
    }
    log(`${fraudRules.length} fraud rules seeded`);

    // ══════════════════════════════════════════════════════
    // 4. BRANCHES
    // ══════════════════════════════════════════════════════
    head('Branches');
    const { rows: branches } = await client.query(`
      INSERT INTO branch (branch_code, name, address, city, country, postal_code, phone, email) VALUES
        ('SB-KHI-001', 'Main Branch',     '123 Finance Avenue, Clifton',      'Karachi',   'Pakistan', '75600', '+92-21-1234567', 'main@securebank.pk'),
        ('SB-LHE-001', 'North Branch',    '456 Commerce Street, Gulberg III', 'Lahore',    'Pakistan', '54000', '+92-42-2345678', 'north@securebank.pk'),
        ('SB-ISB-001', 'Capital Branch',  '789 Blue Area, Jinnah Avenue',     'Islamabad', 'Pakistan', '44000', '+92-51-3456789', 'capital@securebank.pk')
      RETURNING branch_id, branch_code, name
    `);
    const [bMain, bNorth, bCapital] = branches;
    log(`${branches.length} branches inserted`);

    // ══════════════════════════════════════════════════════
    // 5. STAFF + AUTH
    // ══════════════════════════════════════════════════════
    head('Staff');
    const staffPwdHash     = await bcrypt.hash('staffpass123',   12);
    const analystPwdHash   = await bcrypt.hash('analystpass123', 12);
    const managerPwdHash   = await bcrypt.hash('managerpass123', 12);
    const adminPwdHash     = await bcrypt.hash('adminpass123',   12);
    const supervisorPwdHash= await bcrypt.hash('superpass123',   12);

    const { rows: staffRows } = await client.query(`
      INSERT INTO bank_staff
        (employee_id, first_name, last_name, email, phone, role_id, branch_id)
      VALUES
        ('EMP-20260001','Ahmed',  'Raza',     'teller@securebank.pk',    '+92-300-1111111', $1, $6),
        ('EMP-20260002','Sara',   'Khan',     'analyst@securebank.pk',   '+92-300-2222222', $2, $6),
        ('EMP-20260003','Khalid', 'Nawaz',    'supervisor@securebank.pk','+92-300-3333333', $3, $7),
        ('EMP-20260004','Omar',   'Sheikh',   'manager@securebank.pk',   '+92-300-4444444', $4, $6),
        ('EMP-20260005','Fatima', 'Malik',    'admin@securebank.pk',     '+92-300-5555555', $5, $6)
      RETURNING staff_id, first_name, last_name, email
    `, [
      roleMap.TELLER, roleMap.ANALYST, roleMap.SUPERVISOR,
      roleMap.MANAGER, roleMap.ADMIN,
      bMain.branch_id, bNorth.branch_id,
    ]);
    const [teller, analyst, supervisor, manager, admin1] = staffRows;

    // Insert staff_auth records
    const staffAuthData = [
      [teller.staff_id,     staffPwdHash],
      [analyst.staff_id,    analystPwdHash],
      [supervisor.staff_id, supervisorPwdHash],
      [manager.staff_id,    managerPwdHash],
      [admin1.staff_id,     adminPwdHash],
    ];
    for (const [sid, ph] of staffAuthData) {
      await client.query(`
        INSERT INTO staff_auth (staff_id, password_hash)
        VALUES ($1, $2)
      `, [sid, ph]);
    }

    // Assign branch managers
    await client.query('UPDATE branch SET manager_id = $1 WHERE branch_id = $2', [manager.staff_id, bMain.branch_id]);
    await client.query('UPDATE branch SET manager_id = $1 WHERE branch_id = $2', [supervisor.staff_id, bNorth.branch_id]);

    log(`${staffRows.length} staff + auth records inserted`);

    // ══════════════════════════════════════════════════════
    // 6. CUSTOMERS + AUTH + PROFILE + KYC
    // ══════════════════════════════════════════════════════
    head('Customers');
    const custPwdHash = await bcrypt.hash('password123', 12);

    const customerDefs = [
      { natId:'4200112345671', fn:'Ali',    ln:'Hassan',   email:'customer1@securebank.pk', phone:'+92-311-1001001', dob:'1990-05-15', branch: bMain,    gender:'male',   occ:'Software Engineer',   income:'150k-500k', street:'10 Rose Street',   city:'Karachi',   state:'Sindh',      postcode:'75300' },
      { natId:'3520223456782', fn:'Zara',   ln:'Butt',     email:'customer2@securebank.pk', phone:'+92-311-2002002', dob:'1988-11-20', branch: bNorth,   gender:'female', occ:'Medical Doctor',      income:'500k+',    street:'22 Oak Lane',      city:'Lahore',    state:'Punjab',     postcode:'54000' },
      { natId:'6110334567893', fn:'Hamza',  ln:'Qureshi',  email:'customer3@securebank.pk', phone:'+92-311-3003003', dob:'1995-03-08', branch: bCapital, gender:'male',   occ:'Business Owner',      income:'150k-500k', street:'5 Pine Road',     city:'Islamabad', state:'ICT',        postcode:'44000' },
      { natId:'4200445678904', fn:'Ayesha', ln:'Siddiqui', email:'customer4@securebank.pk', phone:'+92-311-4004004', dob:'1992-07-30', branch: bMain,    gender:'female', occ:'Chartered Accountant',income:'500k+',    street:'88 Main Boulevard', city:'Karachi',  state:'Sindh',      postcode:'75500' },
      { natId:'3520556789015', fn:'Usman',  ln:'Tariq',    email:'customer5@securebank.pk', phone:'+92-311-5005005', dob:'1985-12-12', branch: bNorth,   gender:'male',   occ:'Investment Banker',   income:'500k+',    street:'33 Tower Street',  city:'Lahore',    state:'Punjab',     postcode:'54600' },
    ];

    const customerIds = [];
    for (const c of customerDefs) {
      // Insert user
      const { rows: [usr] } = await client.query(`
        INSERT INTO users
          (national_id, first_name, last_name, email, phone, date_of_birth, branch_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
        RETURNING user_id
      `, [c.natId, c.fn, c.ln, c.email, c.phone, c.dob, c.branch.branch_id]);
      customerIds.push(usr.user_id);

      // Insert user_auth
      await client.query(`
        INSERT INTO user_auth (user_id, password_hash) VALUES ($1,$2)
      `, [usr.user_id, custPwdHash]);

      // Insert customer_profile (KYC status = APPROVED for most, PENDING for last)
      const kycStatus = c === customerDefs[4] ? kycStatMap.PENDING : kycStatMap.APPROVED;
      await client.query(`
        INSERT INTO customer_profile
          (user_id, gender, nationality, occupation, income_range,
           street_address, city, state, postal_code, country,
           kyc_status_id, risk_rating)
        VALUES ($1,$2,'Pakistani',$3,$4,$5,$6,$7,$8,'Pakistan',$9,$10)
      `, [usr.user_id, c.gender, c.occ, c.income,
          c.street, c.city, c.state, c.postcode,
          kycStatus,
          c.income === '500k+' ? 'HIGH' : 'LOW']);

      // Insert KYC verification (skip for last customer who is PENDING)
      if (c !== customerDefs[4]) {
        await client.query(`
          INSERT INTO kyc_verification
            (user_id, document_type, document_number, document_expiry,
             kyc_status_id, verified_by_staff, submitted_at, verified_at)
          VALUES ($1,'national_id',$2,'2029-12-31',$3,$4,
                  NOW() - INTERVAL '30 days', NOW() - INTERVAL '28 days')
        `, [usr.user_id, c.natId, kycStatMap.APPROVED, analyst.staff_id]);
      } else {
        await client.query(`
          INSERT INTO kyc_verification
            (user_id, document_type, document_number, kyc_status_id, submitted_at)
          VALUES ($1,'passport','AB1234567',$2, NOW() - INTERVAL '2 days')
        `, [usr.user_id, kycStatMap.UNDER_REVIEW]);
      }
    }

    const [c1, c2, c3, c4, c5] = customerIds;
    log(`${customerDefs.length} customers + auth + profiles + KYC inserted`);

    // ══════════════════════════════════════════════════════
    // 7. ACCOUNTS
    // ══════════════════════════════════════════════════════
    head('Accounts');
    // Balances are pre-set representing current state.
    // hash chain, fraud checks, and audit logs are seeded via the
    // transaction section below.
    await client.query(`
      INSERT INTO account
        (user_id, branch_id, account_type_id, account_status_id,
         balance, overdraft_limit, currency, created_by_staff)
      VALUES
        ($1,  $6,  $11, $16, 51000.00,  0.00,     'PKR', $21),
        ($1,  $6,  $12, $16, 14000.00,  25000.00, 'PKR', $21),
        ($2,  $7,  $11, $16, 87000.00,  0.00,     'PKR', $21),
        ($2,  $7,  $12, $16, 12500.00,  50000.00, 'PKR', $21),
        ($3,  $8,  $11, $16, 65000.00,  0.00,     'PKR', $21),
        ($3,  $8,  $12, $16, 8000.00,   10000.00, 'PKR', $21),
        ($4,  $6,  $11, $16, 185000.00, 0.00,     'PKR', $21),
        ($4,  $6,  $12, $16, 15500.00,  75000.00, 'PKR', $21),
        ($5,  $7,  $11, $16, 163000.00, 0.00,     'PKR', $21),
        ($5,  $7,  $12, $16, 28000.00,  30000.00, 'PKR', $21)
    `, [
      c1, c2, c3, c4, c5,                          // $1–$5
      bMain.branch_id, bNorth.branch_id,            // $6–$7
      bCapital.branch_id,                           // $8
      null, null,                                   // $9–$10 unused
      acctTypeMap.SAVINGS, acctTypeMap.CURRENT,     // $11–$12
      null, null, null,                             // $13–$15 unused
      acctStatMap.ACTIVE,                           // $16
      null, null, null, null,                       // $17–$20 unused
      teller.staff_id,                              // $21
    ]);

    // Fetch inserted accounts in order
    const { rows: accounts } = await client.query(`
      SELECT a.account_id, a.account_number, a.user_id,
             at.type_code, a.balance
      FROM account a
      JOIN lkp_account_type at ON at.type_id = a.account_type_id
      ORDER BY a.account_id
    `);
    log(`${accounts.length} accounts inserted`);

    // Assign shorthand aliases
    const [
      aliSavings, aliCurrent,
      zaraSavings, zaraCurrent,
      hamzaSavings, hamzaCurrent,
      ayeshaSavings, ayeshaCurrent,
      usmanSavings, usmanCurrent,
    ] = accounts;

    // Freeze one account for demo purposes
    await client.query(`
      UPDATE account SET account_status_id = $1 WHERE account_id = $2
    `, [acctStatMap.FROZEN, hamzaCurrent.account_id]);
    log('Hamza\'s current account marked FROZEN (demo)');

    // Add a beneficiary (Ali has saved Zara as a payee)
    await client.query(`
      INSERT INTO beneficiary
        (owner_user_id, internal_account_id, display_name, account_number,
         is_verified, verified_by_staff)
      VALUES ($1,$2,'Zara Butt',$3,TRUE,$4)
    `, [c1, zaraSavings.account_id, zaraSavings.account_number, analyst.staff_id]);
    log('Sample beneficiary added');

    // ══════════════════════════════════════════════════════
    // 8. DEVICE SESSIONS
    // ══════════════════════════════════════════════════════
    head('Device Sessions');
    const sessions = [
      [c1, 'fp_ali_chrome_win',   '192.168.1.10',  'Chrome 120 / Windows 11',    'Mozilla/5.0 Chrome/120',  true,  true,  'jti_ali_001'],
      [c2, 'fp_zara_safari_mac',  '10.0.0.50',     'Safari 17 / macOS Sonoma',   'Mozilla/5.0 Safari/17',   true,  true,  'jti_zara_001'],
      [c3, 'fp_hamza_ff_linux',   '172.16.0.5',    'Firefox 120 / Ubuntu',       'Mozilla/5.0 Firefox/120', false, true,  'jti_hamza_001'],
      [c1, 'fp_ali_chrome_mob',   '203.0.113.5',   'Chrome 120 / Android',       'Mozilla/5.0 Android',     false, false, 'jti_ali_002'],
      [c4, 'fp_ayesha_edge_win',  '192.168.2.20',  'Edge 119 / Windows 10',      'Mozilla/5.0 Edge/119',    true,  true,  'jti_ayesha_001'],
      [c5, 'fp_usman_chrome_win', '10.10.10.10',   'Chrome 121 / Windows 11',    'Mozilla/5.0 Chrome/121',  true,  true,  'jti_usman_001'],
      [c4, 'fp_ayesha_new_device','198.51.100.77', 'Unknown Device / Unknown OS','Unknown',                 false, false, 'jti_ayesha_002'],
    ];
    for (const [uid, fp, ip, devName, ua, trusted, active, jti] of sessions) {
      await client.query(`
        INSERT INTO device_session
          (user_id, jwt_jti, device_fingerprint, device_name, ip_address,
           user_agent, is_trusted, is_active, expires_at)
        VALUES ($1,$2,$3,$4,$5::inet,$6,$7,$8, NOW() + INTERVAL '7 days')
      `, [uid, jti, fp, devName, ip, ua, trusted, active]);
    }
    log(`${sessions.length} device sessions inserted`);

    // ══════════════════════════════════════════════════════
    // 9. TRANSACTIONS
    // Hash chain, audit log, and fraud alerts are auto-created
    // by database triggers on INSERT into transaction.
    // Balances were pre-loaded so we do NOT use stored procedures
    // here — this is representative historical data.
    // ══════════════════════════════════════════════════════
    head('Transactions (hash chain auto-generated by trigger)');

    const txn = async (params) => {
      const { rows: [row] } = await client.query(`
        INSERT INTO transaction
          (from_account_id, to_account_id, amount, fee_amount,
           transaction_type_id, transaction_status_id,
           initiated_by_user, initiated_by_staff,
           channel, description, ip_address, device_fingerprint, processed_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::inet,$12, NOW())
        RETURNING transaction_id, reference_number
      `, [
        params.from    ?? null,
        params.to      ?? null,
        params.amount,
        params.fee     ?? 0.00,
        txnTypeMap[params.type],
        txnStatMap[params.status ?? 'SUCCESS'],
        params.user    ?? null,
        params.staff   ?? null,
        params.channel ?? 'web',
        params.desc,
        params.ip      ?? '192.168.1.1',
        params.fp      ?? null,
      ]);
      return row;
    };

    // Transaction set — realistic banking activity over the past 30 days
    const t1  = await txn({ to: aliSavings.account_id,    amount:  5000, type:'DEPOSIT',    user: c1,          channel:'web',    desc:'Online deposit — salary credit',              ip:'192.168.1.10', fp:'fp_ali_chrome_win' });
    const t2  = await txn({ to: zaraSavings.account_id,   amount: 20000, type:'DEPOSIT',    user: c2,          channel:'mobile', desc:'Salary deposit — Dr. Zara Butt',              ip:'10.0.0.50',    fp:'fp_zara_safari_mac' });
    const t3  = await txn({ from: aliSavings.account_id,  to: zaraSavings.account_id,  amount: 2000,  type:'TRANSFER', user: c1, channel:'web', desc:'Personal transfer to Zara', ip:'192.168.1.10', fp:'fp_ali_chrome_win' });
    const t4  = await txn({ from: aliCurrent.account_id,  amount:  1000, type:'WITHDRAWAL', user: c1,          channel:'atm',    desc:'ATM cash withdrawal — Clifton Branch',        ip:'192.168.1.10', fp:'fp_ali_chrome_win' });
    const t5  = await txn({ to: hamzaSavings.account_id,  amount: 30000, type:'DEPOSIT',    staff: teller.staff_id, channel:'teller', desc:'Cash deposit by counter teller' });
    const t6  = await txn({ from: ayeshaSavings.account_id, to: usmanCurrent.account_id, amount: 15000, type:'TRANSFER', user: c4, channel:'mobile', desc:'Monthly rent transfer — Usman', ip:'192.168.2.20', fp:'fp_ayesha_edge_win' });
    const t7  = await txn({ to: ayeshaSavings.account_id, amount: 50000, type:'DEPOSIT',    user: c4,          channel:'web',    desc:'Business income — client payment',            ip:'192.168.2.20', fp:'fp_ayesha_edge_win' });
    const t8  = await txn({ from: zaraSavings.account_id, to: hamzaSavings.account_id, amount: 5000, type:'TRANSFER', user: c2, channel:'web', desc:'Medical consultation fee — Dr. Qureshi', ip:'10.0.0.50', fp:'fp_zara_safari_mac' });
    const t9  = await txn({ from: usmanCurrent.account_id, amount: 3000, type:'WITHDRAWAL', user: c5,          channel:'atm',    desc:'ATM cash withdrawal',                         ip:'10.10.10.10',  fp:'fp_usman_chrome_win' });
    // Large deposit — HIGH_AMOUNT rule will fire automatically
    const t10 = await txn({ to: usmanSavings.account_id,  amount:100000, type:'DEPOSIT',    user: c5,          channel:'web',    desc:'Property sale proceeds — large deposit',      ip:'10.10.10.10',  fp:'fp_usman_chrome_win' });
    const t11 = await txn({ from: ayeshaCurrent.account_id, to: aliSavings.account_id, amount: 7500, type:'TRANSFER', user: c4, channel:'api', desc:'Invoice payment — freelance services', ip:'192.168.2.20', fp:'fp_ayesha_edge_win' });
    const t12 = await txn({ from: zaraCurrent.account_id, amount: 2500, type:'WITHDRAWAL', user: c2,           channel:'mobile', desc:'Cash out via mobile banking',                 ip:'10.0.0.50',    fp:'fp_zara_safari_mac' });
    // Fee transaction — bank service charge
    const t13 = await txn({ from: aliCurrent.account_id,  amount:   50, type:'FEE',        staff: teller.staff_id, channel:'api', desc:'Monthly account maintenance fee' });
    // A new-device transaction — suspicious (from unknown device)
    const t14 = await txn({ from: ayeshaCurrent.account_id, to: usmanSavings.account_id, amount: 25000, type:'TRANSFER', user: c4, channel:'web', desc:'Suspicious transfer — new device', ip:'198.51.100.77', fp:'fp_ayesha_new_device' });
    // Very large deposit — CRITICAL HIGH_AMOUNT rule
    const t15 = await txn({ to: ayeshaSavings.account_id, amount:250000, type:'DEPOSIT',   user: c4,          channel:'web',    desc:'Real estate investment deposit',              ip:'192.168.2.20', fp:'fp_ayesha_edge_win' });

    const allTxns = [t1,t2,t3,t4,t5,t6,t7,t8,t9,t10,t11,t12,t13,t14,t15];
    log(`${allTxns.length} transactions inserted (hash chain auto-built by trigger)`);

    // ══════════════════════════════════════════════════════
    // 10. ADDITIONAL FRAUD ALERTS (manual — supplementing
    //     those auto-created by triggers above)
    // ══════════════════════════════════════════════════════
    head('Additional Fraud Alerts & Investigations');

    // Manual new-device alert for Ayesha's transaction from unknown device
    const { rows: [manualAlert] } = await client.query(`
      INSERT INTO fraud_alert
        (transaction_id, account_id, rule_id, alert_type_id, risk_level_id,
         risk_score, description, status, assigned_analyst)
      VALUES ($1,$2,$3,$4,$5,75,
        'Transfer initiated from unrecognised device (198.51.100.77). Device not in trusted list.',
        'ASSIGNED',$6)
      RETURNING alert_id
    `, [
      t14.transaction_id,
      ayeshaCurrent.account_id,
      ruleIds[5],            // RULE-NEW-DEVICE-001
      alertMap.NEW_DEVICE,
      riskMap.HIGH,
      analyst.staff_id,
    ]);

    // Open investigation for the manual alert
    await client.query(`
      INSERT INTO fraud_investigation
        (alert_id, analyst_id, status, priority, findings)
      VALUES ($1,$2,'IN_PROGRESS','HIGH',
        'Transaction originated from IP 198.51.100.77 which has no prior association with this account. Device fingerprint not in customer trusted device list. Contacting customer for verification.')
    `, [manualAlert.alert_id, analyst.staff_id]);

    // Resolve an auto-generated alert (velocity alert from t10 deposit area)
    await client.query(`
      UPDATE fraud_alert
      SET status = 'RESOLVED', resolved_at = NOW(),
          resolution_notes = 'Customer confirmed large deposit from property sale. Supporting documentation reviewed and filed.'
      WHERE transaction_id = $1 AND status = 'OPEN'
    `, [t10.transaction_id]);

    log('Fraud alerts and investigations configured');

    // ══════════════════════════════════════════════════════
    // 11. LOGIN HISTORY
    // ══════════════════════════════════════════════════════
    head('Login History');
    const loginEvents = [
      // [principal_type, principal_id, ip, device_fp, ua, success, failure_reason]
      ['user',  c1, '192.168.1.10',  'fp_ali_chrome_win',   'Mozilla/5.0 Chrome/120',  true,  null],
      ['user',  c2, '10.0.0.50',     'fp_zara_safari_mac',  'Mozilla/5.0 Safari/17',   true,  null],
      ['user',  c3, '172.16.0.5',    'fp_hamza_ff_linux',   'Mozilla/5.0 Firefox/120', true,  null],
      ['user',  c4, '192.168.2.20',  'fp_ayesha_edge_win',  'Mozilla/5.0 Edge/119',    true,  null],
      ['user',  c5, '10.10.10.10',   'fp_usman_chrome_win', 'Mozilla/5.0 Chrome/121',  true,  null],
      ['staff', teller.staff_id,  '10.0.1.5', null, 'Mozilla/5.0', true,  null],
      ['staff', analyst.staff_id, '10.0.1.6', null, 'Mozilla/5.0', true,  null],
      ['staff', manager.staff_id, '10.0.1.7', null, 'Mozilla/5.0', true,  null],
      ['staff', admin1.staff_id,  '10.0.1.8', null, 'Mozilla/5.0', true,  null],
      // Failed attempts
      ['user',  c1, '203.0.113.100', 'fp_unknown_001', 'curl/7.88', false, 'bad_password'],
      ['user',  c1, '203.0.113.100', 'fp_unknown_001', 'curl/7.88', false, 'bad_password'],
      ['user',  c4, '198.51.100.99', 'fp_unknown_002', 'python-requests/2.28', false, 'bad_password'],
      ['staff', teller.staff_id, '10.0.99.1', null, 'Mozilla/5.0', false, 'account_locked'],
    ];
    for (const [pt, pid, ip, fp, ua, success, reason] of loginEvents) {
      await client.query(`
        INSERT INTO login_history
          (principal_type, principal_id, ip_address, device_fingerprint,
           user_agent, success, failure_reason)
        VALUES ($1,$2,$3::inet,$4,$5,$6,$7)
      `, [pt, pid, ip, fp, ua, success, reason]);
    }
    log(`${loginEvents.length} login history records inserted`);

    // ══════════════════════════════════════════════════════
    // 12. FAILED LOGIN ATTEMPTS (brute-force tracking)
    // ══════════════════════════════════════════════════════
    head('Failed Login Attempts');
    const failedAttempts = [
      ['user',  c1, '203.0.113.100'],
      ['user',  c1, '203.0.113.100'],
      ['user',  c4, '198.51.100.99'],
      ['user',  c4, '198.51.100.99'],
      ['user',  c4, '198.51.100.99'],
    ];
    for (const [pt, pid, ip] of failedAttempts) {
      await client.query(`
        INSERT INTO failed_login_attempts (principal_type, principal_id, ip_address)
        VALUES ($1,$2,$3::inet)
      `, [pt, pid, ip]);
    }
    log(`${failedAttempts.length} failed login attempts recorded`);

    // ══════════════════════════════════════════════════════
    // 13. SECURITY EVENT LOG
    // ══════════════════════════════════════════════════════
    head('Security Events');
    const secEvents = [
      { type:'login_success',  sev:'INFO',    userId: c1,  staffId: null, ip:'192.168.1.10', desc:'Customer login successful' },
      { type:'login_success',  sev:'INFO',    userId: c2,  staffId: null, ip:'10.0.0.50',    desc:'Customer login successful' },
      { type:'login_failure',  sev:'WARNING', userId: c1,  staffId: null, ip:'203.0.113.100',desc:'Failed login — bad password', meta: { attempt: 1 } },
      { type:'login_failure',  sev:'WARNING', userId: c1,  staffId: null, ip:'203.0.113.100',desc:'Failed login — bad password', meta: { attempt: 2 } },
      { type:'login_success',  sev:'INFO',    userId: null,staffId: manager.staff_id, ip:'10.0.1.7', desc:'Staff login' },
      { type:'suspicious_access', sev:'ERROR', userId: c4, staffId: null, ip:'198.51.100.77', desc:'Login from new unrecognised device/IP', meta: { device: 'fp_ayesha_new_device' } },
      { type:'password_change', sev:'INFO',   userId: c3,  staffId: null, ip:'172.16.0.5',   desc:'Customer changed their password' },
      { type:'config_change',  sev:'WARNING', userId: null,staffId: admin1.staff_id, ip:'10.0.1.8', desc:'System setting updated: max_login_attempts', meta: { old: '3', new: '5' } },
    ];
    for (const ev of secEvents) {
      await client.query(`
        INSERT INTO security_event_log
          (event_type, severity, user_id, staff_id, ip_address, description, metadata)
        VALUES ($1,$2,$3,$4,$5::inet,$6,$7)
      `, [ev.type, ev.sev, ev.userId, ev.staffId, ev.ip, ev.desc,
          ev.meta ? JSON.stringify(ev.meta) : null]);
    }
    log(`${secEvents.length} security events logged`);

    // ══════════════════════════════════════════════════════
    // 14. STAFF ACTIVITY LOG
    // ══════════════════════════════════════════════════════
    head('Staff Activity Log');
    const staffActivities = [
      [teller.staff_id,  'CREATE_ACCOUNT',  'account',     aliSavings.account_id,    '10.0.1.1', 'Opened savings account for Ali Hassan'],
      [teller.staff_id,  'CREATE_ACCOUNT',  'account',     zaraSavings.account_id,   '10.0.1.1', 'Opened savings account for Zara Butt'],
      [teller.staff_id,  'PROCESS_DEPOSIT', 'transaction', t5.transaction_id,        '10.0.1.1', 'Counter cash deposit for Hamza Qureshi'],
      [analyst.staff_id, 'REVIEW_ALERT',    'fraud_alert', manualAlert.alert_id,     '10.0.1.2', 'Assigned and began investigation of new-device alert'],
      [analyst.staff_id, 'VERIFY_KYC',      'kyc_verification', null,                '10.0.1.2', 'Approved KYC for Ali Hassan'],
      [manager.staff_id, 'FREEZE_ACCOUNT',  'account',     hamzaCurrent.account_id,  '10.0.1.7', 'Account frozen pending compliance review'],
      [manager.staff_id, 'APPROVE_BENEFICIARY','beneficiary', null,                  '10.0.1.7', 'Verified beneficiary: Zara Butt for Ali Hassan'],
      [admin1.staff_id,  'UPDATE_SETTINGS', 'system_settings', null,                 '10.0.1.8', 'Updated max_login_attempts from 3 to 5'],
      [admin1.staff_id,  'GENERATE_REPORT', 'report_exports', null,                  '10.0.1.8', 'Generated monthly fraud report'],
    ];
    for (const [sid, action, entity, entityId, ip, desc] of staffActivities) {
      await client.query(`
        INSERT INTO staff_activity_log
          (staff_id, action_type, entity_type, entity_id, ip_address, description)
        VALUES ($1,$2,$3,$4,$5::inet,$6)
      `, [sid, action, entity, entityId, ip, desc]);
    }
    log(`${staffActivities.length} staff activity records logged`);

    // ══════════════════════════════════════════════════════
    // 15. SYSTEM AUDIT LOG (privileged actions)
    // ══════════════════════════════════════════════════════
    head('System Audit Log');
    await client.query(`
      INSERT INTO system_audit_log
        (performed_by_staff, action, table_name, record_id,
         old_value, new_value, ip_address)
      VALUES
        ($1,'UPDATE_SETTING','system_settings',NULL,
         '{"setting_key":"max_login_attempts","setting_value":"3"}',
         '{"setting_key":"max_login_attempts","setting_value":"5"}',
         '10.0.1.8'::inet),
        ($1,'FREEZE_ACCOUNT','account',$2,
         '{"status":"ACTIVE"}','{"status":"FROZEN"}','10.0.1.7'::inet),
        ($3,'ASSIGN_ANALYST','fraud_alert',$4,
         '{"assigned_analyst":null}',
         '{"assigned_analyst":' || $3::TEXT || '}',
         '10.0.1.2'::inet)
    `, [
      admin1.staff_id,
      hamzaCurrent.account_id,
      analyst.staff_id,
      manualAlert.alert_id,
    ]);
    log('System audit entries recorded');

    // ══════════════════════════════════════════════════════
    // 16. REPORT EXPORTS (demo records)
    // ══════════════════════════════════════════════════════
    head('Report Exports');
    await client.query(`
      INSERT INTO report_exports
        (report_type, generated_by_staff, parameters, status, completed_at)
      VALUES
        ('fraud_report',       $1, '{"period":"2026-04","risk_level":"HIGH"}',    'READY', NOW() - INTERVAL '1 day'),
        ('transaction_summary',$1, '{"branch_id":1,"period":"2026-04"}',           'READY', NOW() - INTERVAL '2 days'),
        ('kyc_report',         $1, '{"status":"PENDING"}',                         'READY', NOW() - INTERVAL '3 hours'),
        ('branch_performance', $1, '{"period_date":"2026-04-30"}',                 'PENDING', NULL)
    `, [admin1.staff_id]);
    log('Report export records seeded');

    // ══════════════════════════════════════════════════════
    // 17. BRANCH PERFORMANCE (April 2026 summary)
    // ══════════════════════════════════════════════════════
    head('Branch Performance');
    await client.query(`
      INSERT INTO branch_performance
        (branch_id, period_date, total_accounts, new_accounts,
         total_deposits, total_withdrawals, total_transfers,
         total_fees_collected, fraud_alerts_raised, fraud_alerts_resolved)
      VALUES
        ($1, '2026-04-30', 4, 1, 305000.00, 1000.00, 24500.00, 50.00, 3, 1),
        ($2, '2026-04-30', 4, 0,  20000.00, 5500.00, 20000.00,  0.00, 1, 0),
        ($3, '2026-04-30', 2, 0,  30000.00,    0.00,     0.00,  0.00, 0, 0)
    `, [bMain.branch_id, bNorth.branch_id, bCapital.branch_id]);
    log('Branch performance records inserted');

    // ══════════════════════════════════════════════════════
    // COMMIT
    // ══════════════════════════════════════════════════════
    await client.query('COMMIT');

    // ── Print summary ──────────────────────────────────────
    console.log('\n╔══════════════════════════════════════════════════════════════╗');
    console.log('║   SecureBank — Seeding Complete                              ║');
    console.log('╠══════════════════════════════════════════════════════════════╣');
    console.log('║  CUSTOMER CREDENTIALS                                        ║');
    console.log('║  ─────────────────────────────────────────────────────────  ║');
    console.log('║  customer1@securebank.pk  /  password123  (Ali Hassan)       ║');
    console.log('║  customer2@securebank.pk  /  password123  (Zara Butt)        ║');
    console.log('║  customer3@securebank.pk  /  password123  (Hamza Qureshi)    ║');
    console.log('║  customer4@securebank.pk  /  password123  (Ayesha Siddiqui) ║');
    console.log('║  customer5@securebank.pk  /  password123  (Usman Tariq)      ║');
    console.log('║                                                              ║');
    console.log('║  STAFF CREDENTIALS                                           ║');
    console.log('║  ─────────────────────────────────────────────────────────  ║');
    console.log('║  teller@securebank.pk     /  staffpass123    (Teller)        ║');
    console.log('║  analyst@securebank.pk    /  analystpass123  (Fraud Analyst) ║');
    console.log('║  supervisor@securebank.pk /  superpass123    (Supervisor)    ║');
    console.log('║  manager@securebank.pk    /  managerpass123  (Manager)       ║');
    console.log('║  admin@securebank.pk      /  adminpass123    (Admin)         ║');
    console.log('╚══════════════════════════════════════════════════════════════╝\n');

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('\n❌  Seeding failed:', err.message);
    console.error(err.stack);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
