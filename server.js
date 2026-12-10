'use strict';
/* KwentaKo — accounting + BIR tax SaaS for Philippine accountants and bookkeepers.
   Zero dependencies: node:http + node:sqlite (Node 22.5+). */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const Tax = require('./public/tax.js');

// Dates (today, deadlines, plan expiry) follow Philippine time even when the host runs on UTC.
if (!process.env.TZ) process.env.TZ = 'Asia/Manila';
const PORT = Number(process.env.PORT) || 4620;
const DATA = process.env.KWENTAKO_DATA || path.join(__dirname, 'data'); const OWNER_EMAIL = String(process.env.KWENTAKO_OWNER_EMAIL || '').trim().toLowerCase(), IP_HEADER = String(process.env.KWENTAKO_IP_HEADER || '').trim().toLowerCase(); // optional: the only email that may become platform owner; a header the host's own edge sets with the visitor's address
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'kwentako.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');

const PLANS = {
  free: { name: 'Free', price: 0, clients: 3, users: 1, tx: 30, features: [], quota: { employees: 2, assets: 3, tasks: 10, bills: 3 } },
  pro: { name: 'Pro', price: 499, clients: 10, users: 3, tx: null, features: ['f2307', 'slsp', 'export', 'import', 'bankrec', 'payroll', 'assets', 'work', 'fees'], quota: { employees: 25, assets: 100, tasks: 300, bills: 100 } },
  firm: { name: 'Firm', price: 1299, clients: null, users: 15, tx: null, features: ['f2307', 'slsp', 'export', 'import', 'bankrec', 'payroll', 'assets', 'work', 'fees'], quota: { employees: null, assets: null, tasks: null, bills: null } },
};
// quota of the Pro tools (null = no limit): employees and fixed assets are per client, open tasks per firm, billing statements per firm per month.
// Free gets a small trial of each so a firm can see what it is buying.
const TERMS = { 1: 1, 3: 3, 12: 10 }; // months bought -> months charged (annual = 2 months free)
const OWNER_PW = 12, LOGIN_FAILS = 20, REG_ALL = 60; // shortest password of the platform owner; wrong passwords allowed per account in 15 minutes; new accounts per 15 minutes in all
const pwOf = (v) => (typeof v === 'string' ? v : ''); // a password that is not text (an object, a number) is simply wrong
const JOURNAL_CAP = 5000; // most journal entries one request returns

db.exec(`
CREATE TABLE IF NOT EXISTS firms(id INTEGER PRIMARY KEY, name TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'free', plan_expires TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, firm_id INTEGER NOT NULL REFERENCES firms(id) ON DELETE CASCADE, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pass TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', is_owner INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS billing(id INTEGER PRIMARY KEY, firm_id INTEGER NOT NULL REFERENCES firms(id) ON DELETE CASCADE, plan TEXT NOT NULL, months INTEGER NOT NULL, amount INTEGER NOT NULL, ref_no TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', note TEXT, created_at TEXT NOT NULL, decided_at TEXT);
CREATE TABLE IF NOT EXISTS clients(id INTEGER PRIMARY KEY, firm_id INTEGER NOT NULL REFERENCES firms(id) ON DELETE CASCADE, name TEXT NOT NULL, trade_name TEXT, tin TEXT, rdo TEXT, address TEXT, entity_type TEXT NOT NULL DEFAULT 'individual', tax_type TEXT NOT NULL DEFAULT 'nonvat', deduction TEXT NOT NULL DEFAULT 'itemized', has_employees INTEGER NOT NULL DEFAULT 0, withholds_ewt INTEGER NOT NULL DEFAULT 0, apply_mcit INTEGER NOT NULL DEFAULT 0, contact TEXT, notes TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, code TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, subtype TEXT, system_key TEXT, active INTEGER NOT NULL DEFAULT 1, UNIQUE(client_id, code));
CREATE TABLE IF NOT EXISTS contacts(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, kind TEXT NOT NULL, name TEXT NOT NULL, tin TEXT, address TEXT);
CREATE TABLE IF NOT EXISTS journals(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, date TEXT NOT NULL, ref TEXT, memo TEXT, book TEXT NOT NULL DEFAULT 'GJ', source TEXT NOT NULL DEFAULT 'manual', source_id INTEGER, created_by INTEGER, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lines(id INTEGER PRIMARY KEY, journal_id INTEGER NOT NULL REFERENCES journals(id) ON DELETE CASCADE, account_id INTEGER NOT NULL REFERENCES accounts(id), debit INTEGER NOT NULL DEFAULT 0, credit INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, date TEXT NOT NULL, invoice_no TEXT, contact_id INTEGER, description TEXT, vat_class TEXT NOT NULL, net INTEGER NOT NULL, vat INTEGER NOT NULL, gross INTEGER NOT NULL, cwt INTEGER NOT NULL DEFAULT 0, paid INTEGER NOT NULL DEFAULT 0, account_id INTEGER, terms TEXT, journal_id INTEGER);
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, date TEXT NOT NULL, ref_no TEXT, contact_id INTEGER, description TEXT, vat_class TEXT NOT NULL, category TEXT, net INTEGER NOT NULL, vat INTEGER NOT NULL, input_vat INTEGER NOT NULL DEFAULT 0, gross INTEGER NOT NULL, atc TEXT, ewt_rate REAL NOT NULL DEFAULT 0, ewt INTEGER NOT NULL DEFAULT 0, paid INTEGER NOT NULL DEFAULT 0, account_id INTEGER, terms TEXT, journal_id INTEGER);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, kind TEXT NOT NULL, doc_id INTEGER NOT NULL, date TEXT NOT NULL, amount INTEGER NOT NULL, ref TEXT, journal_id INTEGER);
CREATE TABLE IF NOT EXISTS filings(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, form TEXT NOT NULL, period TEXT NOT NULL, descr TEXT, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', filed_date TEXT, amount INTEGER, ref_no TEXT, notes TEXT, UNIQUE(client_id, form, period));
CREATE INDEX IF NOT EXISTS ix_lines_j ON lines(journal_id);
CREATE INDEX IF NOT EXISTS ix_lines_a ON lines(account_id);
CREATE INDEX IF NOT EXISTS ix_j_client ON journals(client_id, date);
`);

/* ---------- helpers ---------- */
const all = (sql, ...a) => db.prepare(sql).all(...a);
const get = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
function tx(fn) {
  db.exec('BEGIN');
  try { const v = fn(); db.exec('COMMIT'); return v; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const bad = (msg) => { throw new HttpError(400, msg); };
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const now = () => new Date().toISOString();
const toC = (v) => { const n = Math.round(Number(v || 0) * 100); if (!Number.isFinite(n)) bad('Invalid amount'); if (Math.abs(n) > 1e12) bad('Amount is too large (the limit is 10 billion per entry)'); return n; };
const P = (c) => (c || 0) / 100;
const str = (v, max = 300) => (v == null || typeof v === 'object' ? '' : String(v)).trim().slice(0, max);
// a real calendar date (no Feb 30) in a sane range, so one typo cannot break the reports
const isDate = (s) => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s && s >= '1990-01-01' && s <= '2100-12-31'; };
const yearOf = (v) => { const n = Math.trunc(Number(v)); return n >= 2000 && n <= 2100 ? n : new Date().getFullYear(); };
const needDate = (s) => { if (!isDate(s)) bad('Invalid date'); return s; };
// An ATC goes into BIR DAT files as one comma-separated field, so it may only hold letters and digits.
const atcOf = (v, max) => { const s = str(v, 30).toUpperCase().replace(/[\s-]+/g, ''); if (s && !/^[A-Z0-9]+$/.test(s)) bad(`ATC "${s}" may only contain letters and digits, for example WC158`); return s.slice(0, max); };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
function hashPass(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPass(pw, stored) {
  const [salt, h] = stored.split(':');
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const DUMMY_PASS = hashPass(crypto.randomBytes(24).toString('hex')); // nobody's password; see the login route
{
  const cols = all('PRAGMA table_info(clients)').map((c) => c.name);
  if (!cols.includes('region')) db.exec("ALTER TABLE clients ADD COLUMN region TEXT NOT NULL DEFAULT 'ph'; ALTER TABLE clients ADD COLUMN country TEXT; ALTER TABLE clients ADD COLUMN currency TEXT NOT NULL DEFAULT 'PHP'; ALTER TABLE clients ADD COLUMN tax_name TEXT NOT NULL DEFAULT 'VAT'; ALTER TABLE clients ADD COLUMN tax_rate REAL NOT NULL DEFAULT 12;");
}
if (!all('PRAGMA table_info(sales)').some((c) => c.name === 'cwt_atc')) db.exec('ALTER TABLE sales ADD COLUMN cwt_atc TEXT');
// profile details a member may add, so the firm's own team and KwentaKo support know who they are dealing with (all optional)
for (const [t, c] of [['users', 'phone'], ['users', 'position'], ['firms', 'address']]) if (!all(`PRAGMA table_info(${t})`).some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} TEXT`);
// leads: optional answers at sign-up. "marketing" is the person's own, separate consent to receive offers (Data Privacy Act):
// only those with marketing=1 may be sent promotions; everyone may get service notices about their account.
if (!all('PRAGMA table_info(users)').some((x) => x.name === 'marketing')) db.exec('ALTER TABLE users ADD COLUMN marketing INTEGER NOT NULL DEFAULT 0; ALTER TABLE users ADD COLUMN marketing_at TEXT; ALTER TABLE users ADD COLUMN source TEXT');
const LEAD_SOURCES = ['Facebook', 'Google search', 'TikTok', 'YouTube', 'Friend or colleague', 'Seminar or event', 'Other'];
if (!all('PRAGMA table_info(journals)').some((c) => c.name === 'demo')) db.exec('ALTER TABLE journals ADD COLUMN demo INTEGER NOT NULL DEFAULT 0'); // 1 = posted by "Load sample client"
// Ids of firms, users and clients are never handed out twice. SQLite alone gives the id of a deleted newest row to the
// next row, and an old log line or payment reference would then point at a stranger's firm, user or client.
db.exec('CREATE TABLE IF NOT EXISTS seq(name TEXT PRIMARY KEY, next INTEGER NOT NULL)');
function nextId(table) {
  const row = get('SELECT next FROM seq WHERE name=?', table), max = get(`SELECT COALESCE(MAX(id),0) m FROM ${table}`).m;
  const id = Math.max(row ? row.next : 1, max + 1);
  run('INSERT INTO seq(name,next) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET next=excluded.next', table, id + 1);
  return id;
}
const intl = (c) => c.region === 'intl';
const rateOf = (c) => (intl(c) ? c.tax_rate : 12);
const setting = (k, d = '') => (get('SELECT value FROM settings WHERE key=?', k) || {}).value ?? d;
// Operator details on the Terms and Privacy pages: what the owner saved in Owner Console, or these when a field was left blank.
const LEGAL_DEFAULTS = { legal_name: 'MAGIA Philippines', legal_email: 'kwentako@magia.ph', legal_dpo: 'dpo@magia.ph' };
const legal = (k) => setting(k) || LEGAL_DEFAULTS[k] || '';

/* ---------- plans ---------- */
function planOf(firm) {
  const active = firm.plan !== 'free' && firm.plan_expires && firm.plan_expires >= today();
  const key = active && PLANS[firm.plan] ? firm.plan : 'free';
  return Object.assign({ key }, PLANS[key]);
}
function usage(firmId) {
  // created_at is stored in UTC, so the month is counted from the instant the Philippine month began, not by comparing text
  const d = new Date(), monthStart = new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
  return {
    clients: get('SELECT COUNT(*) n FROM clients WHERE firm_id=?', firmId).n,
    users: get('SELECT COUNT(*) n FROM users WHERE firm_id=?', firmId).n,
    tx: get(`SELECT COUNT(*) n FROM journals j JOIN clients c ON c.id=j.client_id WHERE c.firm_id=? AND j.source IN ('manual','sale','purchase') AND j.demo=0 AND j.created_at>=?`, firmId, monthStart).n,
  };
}
const holdsOwner = (firmId) => !!get('SELECT 1 FROM users WHERE firm_id=? AND is_owner=1', firmId); // the firm the platform owner signs in to
function upgradeErr(msg) { throw new HttpError(402, msg, { upgrade: true }); }
function guardWrite(firm, isTx) {
  const plan = planOf(firm), u = usage(firm.id);
  if (plan.clients != null && u.clients > plan.clients) upgradeErr(`Your ${plan.name} plan covers ${plan.clients} client(s) but you have ${u.clients}. Upgrade to keep recording.`);
  if (isTx && plan.tx != null && u.tx >= plan.tx) upgradeErr(`You have reached the ${plan.tx} transactions/month limit of the ${plan.name} plan. Upgrade for unlimited transactions.`);
}
function needFeature(firm, f) {
  if (!planOf(firm).features.includes(f)) upgradeErr('This feature is available on the Pro and Firm plans.');
}

/* ---------- chart of accounts ---------- */
const COA = [
  ['1000', 'Cash on Hand', 'asset', 'cash', 'cash'], ['1010', 'Cash in Bank', 'asset', 'cash', 'bank'],
  ['1100', 'Accounts Receivable', 'asset', null, 'ar'], ['1200', 'Merchandise Inventory', 'asset', null, null],
  ['1300', 'Input VAT', 'asset', null, 'input_vat'], ['1310', 'Creditable Withholding Tax', 'asset', null, 'cwt'],
  ['1320', 'Prepaid Expenses', 'asset', null, null], ['1500', 'Property and Equipment', 'asset', null, null],
  ['1510', 'Accumulated Depreciation', 'asset', null, null],
  ['2000', 'Accounts Payable', 'liability', null, 'ap'], ['2100', 'Output VAT', 'liability', null, 'output_vat'],
  ['2110', 'VAT Payable', 'liability', null, null], ['2120', 'Expanded Withholding Tax Payable', 'liability', null, 'ewt'],
  ['2130', 'Withholding Tax on Compensation Payable', 'liability', null, null], ['2140', 'Percentage Tax Payable', 'liability', null, null],
  ['2150', 'SSS, PhilHealth and Pag-IBIG Payable', 'liability', null, null], ['2160', 'Income Tax Payable', 'liability', null, null],
  ['2200', 'Loans Payable', 'liability', null, null],
  ['3000', "Owner's Capital / Share Capital", 'equity', null, 'capital'], ['3100', "Owner's Drawings / Dividends", 'equity', null, null],
  ['3200', 'Retained Earnings', 'equity', null, 're'],
  ['4000', 'Sales', 'income', null, 'sales'], ['4010', 'Service Revenue', 'income', null, 'service'],
  ['4100', 'Sales Returns and Discounts', 'income', null, null], ['4900', 'Other Income', 'income', 'other', null],
  ['5000', 'Cost of Sales', 'expense', 'cogs', 'cogs'],
  ['6000', 'Salaries and Wages', 'expense', null, null], ['6010', 'SSS, PhilHealth and Pag-IBIG Contributions', 'expense', null, null],
  ['6020', 'Rent Expense', 'expense', null, null], ['6030', 'Utilities', 'expense', null, null],
  ['6040', 'Office Supplies', 'expense', null, null], ['6050', 'Professional Fees', 'expense', null, null],
  ['6060', 'Transportation and Travel', 'expense', null, null], ['6070', 'Repairs and Maintenance', 'expense', null, null],
  ['6080', 'Taxes and Licenses', 'expense', null, null], ['6090', 'Depreciation Expense', 'expense', null, null],
  ['6100', 'Communication', 'expense', null, null], ['6110', 'Advertising and Promotions', 'expense', null, null],
  ['6120', 'Representation and Entertainment', 'expense', null, null], ['6130', 'Insurance', 'expense', null, null],
  ['6140', 'Bank Charges', 'expense', null, null], ['6150', 'Interest Expense', 'expense', null, null],
  ['6900', 'Miscellaneous Expense', 'expense', null, null], ['6990', 'Income Tax Expense', 'expense', 'tax', null],
];
function seedAccounts(cid, client) {
  const T = client && intl(client) ? client.tax_name : null;
  const INTL = T && { '1300': 'Input ' + T, '1310': 'Withholding Tax Receivable', '2100': 'Output ' + T, '2110': T + ' Payable', '2120': 'Withholding Tax Payable',
    '2130': 'Payroll Tax Payable', '2150': 'Payroll Contributions Payable', '6010': 'Employer Payroll Contributions' };
  for (let [code, name, type, subtype, key] of COA) {
    if (INTL) { if (code === '2140') continue; name = INTL[code] || name; }
    run('INSERT INTO accounts(client_id,code,name,type,subtype,system_key) VALUES(?,?,?,?,?,?)', cid, code, name, type, subtype, key);
  }
}
function sysAcct(cid, key) {
  const a = get('SELECT id FROM accounts WHERE client_id=? AND system_key=?', cid, key);
  if (!a) throw new HttpError(500, 'Missing system account: ' + key);
  return a.id;
}
function ownAcct(cid, id) {
  const a = get('SELECT * FROM accounts WHERE id=? AND client_id=?', Number(id), cid);
  if (!a) bad('Invalid account');
  return a;
}

/* ---------- posting ---------- */
function postJournal(cid, j) {
  openPeriod(cid, j.date);
  const lines = j.lines.map((l) => ({ account_id: l.account_id, debit: l.debit || 0, credit: l.credit || 0 })).filter((l) => l.debit || l.credit);
  if (lines.length < 2) bad('A journal entry needs at least two lines');
  let d = 0, c = 0;
  for (const l of lines) {
    if (l.debit < 0 || l.credit < 0 || (l.debit && l.credit)) bad('Each line must be either a debit or a credit');
    d += l.debit; c += l.credit;
  }
  if (d !== c) bad(`Entry is not balanced (debits ${P(d).toFixed(2)} vs credits ${P(c).toFixed(2)})`);
  const id = run('INSERT INTO journals(client_id,date,ref,memo,book,source,source_id,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    cid, j.date, j.ref || null, j.memo || null, j.book || 'GJ', j.source || 'manual', j.source_id || null, j.uid || null, now()).lastInsertRowid;
  for (const l of lines) run('INSERT INTO lines(journal_id,account_id,debit,credit) VALUES(?,?,?,?)', id, l.account_id, l.debit || 0, l.credit || 0);
  return Number(id);
}
function contactFor(cid, kind, name, tin) {
  name = str(name, 150);
  if (!name) return null;
  const ex = get('SELECT * FROM contacts WHERE client_id=? AND kind=? AND lower(name)=lower(?)', cid, kind, name);
  if (ex) { if (tin && !ex.tin) run('UPDATE contacts SET tin=? WHERE id=?', str(tin, 30), ex.id); return ex.id; }
  return Number(run('INSERT INTO contacts(client_id,kind,name,tin) VALUES(?,?,?,?)', cid, kind, name, str(tin, 30) || null).lastInsertRowid);
}
function split(amountC, inclusive, vatable, rate = 12) {
  if (!vatable || !rate) return { net: amountC, vat: 0, gross: amountC };
  if (inclusive) { const net = Math.round(amountC / (1 + rate / 100)); return { net, vat: amountC - net, gross: amountC }; }
  const vat = Math.round(amountC * rate / 100);
  return { net: amountC, vat, gross: amountC + vat };
}
function createSale(client, b, uid) {
  const cid = client.id, date = needDate(b.date);
  const amount = toC(b.amount);
  if (amount <= 0) bad('Amount must be greater than zero');
  const vatClass = client.tax_type === 'vat' ? (['vatable', 'zero', 'exempt'].includes(b.vat_class) ? b.vat_class : 'vatable') : 'nonvat';
  const s = split(amount, b.inclusive !== false, vatClass === 'vatable', rateOf(client));
  const cwt = Math.round(s.net * Math.min(100, Math.max(0, Number(b.cwt_rate) || 0)) / 100);
  const income = b.account_id ? ownAcct(cid, b.account_id).id : sysAcct(cid, 'sales');
  const cash = b.terms === 'cash';
  const recv = s.gross - cwt;
  const contact = contactFor(cid, 'customer', b.contact_name, b.contact_tin);
  const id = Number(run('INSERT INTO sales(client_id,date,invoice_no,contact_id,description,vat_class,net,vat,gross,cwt,paid,account_id,terms,cwt_atc) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    cid, date, str(b.invoice_no, 40), contact, str(b.description), vatClass, s.net, s.vat, s.gross, cwt, cash ? recv : 0, income, cash ? 'cash' : 'credit', cwt ? atcOf(b.cwt_atc, 6) : '').lastInsertRowid);
  const jid = postJournal(cid, {
    date, ref: str(b.invoice_no, 40), memo: str(b.description) || 'Sale', book: cash ? 'CRB' : 'SJ', source: 'sale', source_id: id, uid,
    lines: [
      { account_id: cash ? cashAcct(cid, b.cash_account_id || sysAcct(cid, 'cash')).id : sysAcct(cid, 'ar'), debit: recv },
      { account_id: sysAcct(cid, 'cwt'), debit: cwt },
      { account_id: income, credit: s.net },
      { account_id: sysAcct(cid, 'output_vat'), credit: s.vat },
    ],
  });
  run('UPDATE sales SET journal_id=? WHERE id=?', jid, id);
  return id;
}
function createPurchase(client, b, uid) {
  const cid = client.id, date = needDate(b.date);
  const amount = toC(b.amount);
  if (amount <= 0) bad('Amount must be greater than zero');
  const vatClass = ['vatable', 'zero', 'exempt', 'nonvat'].includes(b.vat_class) ? b.vat_class : 'nonvat';
  const s = split(amount, b.inclusive !== false, vatClass === 'vatable', rateOf(client));
  const rate = Math.min(100, Math.max(0, Number(b.ewt_rate) || 0));
  const ewt = Math.round(s.net * rate / 100);
  const inputVat = client.tax_type === 'vat' ? s.vat : 0; // non-VAT taxpayers treat VAT paid as part of cost
  const acct = ownAcct(cid, b.account_id).id;
  const cash = b.terms === 'cash';
  const payable = s.gross - ewt;
  const contact = contactFor(cid, 'supplier', b.contact_name, b.contact_tin);
  const id = Number(run('INSERT INTO purchases(client_id,date,ref_no,contact_id,description,vat_class,category,net,vat,input_vat,gross,atc,ewt_rate,ewt,paid,account_id,terms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    cid, date, str(b.ref_no, 40), contact, str(b.description), vatClass, ['goods', 'services', 'capital'].includes(b.category) ? b.category : 'goods',
    s.net, s.vat, inputVat, s.gross, atcOf(b.atc, 10), rate, ewt, cash ? payable : 0, acct, cash ? 'cash' : 'credit').lastInsertRowid);
  const jid = postJournal(cid, {
    date, ref: str(b.ref_no, 40), memo: str(b.description) || 'Purchase', book: cash ? 'CDB' : 'PJ', source: 'purchase', source_id: id, uid,
    lines: [
      { account_id: acct, debit: s.gross - inputVat },
      { account_id: sysAcct(cid, 'input_vat'), debit: inputVat },
      { account_id: sysAcct(cid, 'ewt'), credit: ewt },
      { account_id: cash ? cashAcct(cid, b.cash_account_id || sysAcct(cid, 'cash')).id : sysAcct(cid, 'ap'), credit: payable },
    ],
  });
  run('UPDATE purchases SET journal_id=? WHERE id=?', jid, id);
  return id;
}
function createPayment(client, b, uid) {
  const cid = client.id, kind = b.kind === 'purchase' ? 'purchase' : 'sale';
  const doc = get(`SELECT * FROM ${kind === 'sale' ? 'sales' : 'purchases'} WHERE id=? AND client_id=?`, Number(b.doc_id), cid);
  if (!doc) bad('Document not found');
  const balance = doc.gross - (kind === 'sale' ? doc.cwt : doc.ewt) - doc.paid;
  const amount = toC(b.amount);
  if (amount <= 0 || amount > balance) bad(`Amount must be between 0.01 and the open balance of ${P(balance).toFixed(2)}`);
  const date = needDate(b.date);
  const cashId = cashAcct(cid, b.cash_account_id || sysAcct(cid, 'cash')).id; // money moves through a cash or bank account, never an arbitrary one
  const id = Number(run('INSERT INTO payments(client_id,kind,doc_id,date,amount,ref) VALUES(?,?,?,?,?,?)', cid, kind, doc.id, date, amount, str(b.ref, 40)).lastInsertRowid);
  const jid = postJournal(cid, kind === 'sale'
    ? { date, ref: str(b.ref, 40), memo: 'Collection - ' + (doc.invoice_no || 'invoice'), book: 'CRB', source: 'payment', source_id: id, uid,
        lines: [{ account_id: cashId, debit: amount }, { account_id: sysAcct(cid, 'ar'), credit: amount }] }
    : { date, ref: str(b.ref, 40), memo: 'Payment - ' + (doc.ref_no || 'bill'), book: 'CDB', source: 'payment', source_id: id, uid,
        lines: [{ account_id: sysAcct(cid, 'ap'), debit: amount }, { account_id: cashId, credit: amount }] });
  run('UPDATE payments SET journal_id=? WHERE id=?', jid, id);
  run(`UPDATE ${kind === 'sale' ? 'sales' : 'purchases'} SET paid=paid+? WHERE id=?`, amount, doc.id);
  return id;
}
function notReconciled(journalIds) {
  for (const j of journalIds) if (j && get('SELECT 1 FROM lines WHERE journal_id=? AND recon_id IS NOT NULL', j)) bad('This entry is part of a finished bank reconciliation. Undo that reconciliation first.');
}
function deleteDoc(cid, kind, id) {
  const table = kind === 'sale' ? 'sales' : 'purchases';
  const doc = get(`SELECT * FROM ${table} WHERE id=? AND client_id=?`, Number(id), cid);
  if (!doc) throw new HttpError(404, 'Not found');
  openPeriod(cid, doc.date);
  for (const p of all('SELECT date FROM payments WHERE client_id=? AND kind=? AND doc_id=?', cid, kind, doc.id)) openPeriod(cid, p.date);
  notReconciled([doc.journal_id, ...all('SELECT journal_id FROM payments WHERE client_id=? AND kind=? AND doc_id=?', cid, kind, doc.id).map((p) => p.journal_id)]);
  for (const p of all('SELECT * FROM payments WHERE client_id=? AND kind=? AND doc_id=?', cid, kind, doc.id)) {
    run('DELETE FROM journals WHERE id=?', p.journal_id);
    run('DELETE FROM payments WHERE id=?', p.id);
  }
  run('DELETE FROM journals WHERE id=?', doc.journal_id);
  run(`DELETE FROM ${table} WHERE id=?`, doc.id);
}

/* ---------- reports ---------- */
function balances(cid, from, to) {
  const rows = all(`SELECT a.id,a.code,a.name,a.type,a.subtype,a.system_key,
      COALESCE(SUM(CASE WHEN j.date<=:to AND (a.type IN ('asset','liability','equity') OR j.date>=:from) THEN l.debit-l.credit END),0) bal,
      COALESCE(SUM(CASE WHEN j.date<:from AND a.type IN ('income','expense') THEN l.debit-l.credit END),0) prior
    FROM accounts a LEFT JOIN lines l ON l.account_id=a.id LEFT JOIN journals j ON j.id=l.journal_id
    WHERE a.client_id=:cid GROUP BY a.id ORDER BY a.code`, { from, to, cid });
  const priorEarnings = -rows.reduce((s, r) => s + r.prior, 0);
  for (const r of rows) if (r.system_key === 're') r.bal -= priorEarnings; // virtual closing of prior periods
  return rows;
}
function incomeStatement(cid, from, to) {
  const rows = balances(cid, from, to);
  const pick = (f) => rows.filter(f).filter((r) => r.bal).map((r) => ({ code: r.code, name: r.name, amount: P(r.type === 'income' ? -r.bal : r.bal) }));
  const sum = (a) => Tax.r2(a.reduce((s, r) => s + r.amount, 0));
  const revenue = pick((r) => r.type === 'income' && r.subtype !== 'other');
  const cogs = pick((r) => r.type === 'expense' && r.subtype === 'cogs');
  const opex = pick((r) => r.type === 'expense' && !r.subtype);
  const other = pick((r) => r.type === 'income' && r.subtype === 'other');
  const taxExp = pick((r) => r.type === 'expense' && r.subtype === 'tax');
  const t = { revenue: sum(revenue), cogs: sum(cogs), opex: sum(opex), other: sum(other), tax: sum(taxExp) };
  t.gross = Tax.r2(t.revenue - t.cogs);
  t.beforeTax = Tax.r2(t.gross - t.opex + t.other);
  t.net = Tax.r2(t.beforeTax - t.tax);
  return { from, to, revenue, cogs, opex, other, taxExp, totals: t, rows };
}
function balanceSheet(cid, from, to) {
  const is = incomeStatement(cid, from, to);
  const sec = (type, sign) => is.rows.filter((r) => r.type === type && r.bal).map((r) => ({ code: r.code, name: r.name, amount: P(sign * r.bal) }));
  const assets = sec('asset', 1), liabilities = sec('liability', -1), equity = sec('equity', -1);
  equity.push({ code: '', name: 'Net Income for the Period', amount: is.totals.net });
  const sum = (a) => Tax.r2(a.reduce((s, r) => s + r.amount, 0));
  return { asof: to, assets, liabilities, equity, totals: { assets: sum(assets), liabilities: sum(liabilities), equity: sum(equity) } };
}
function quarterRange(year, q) {
  year = yearOf(year);
  q = Math.min(4, Math.max(1, Math.trunc(Number(q)) || 1));
  const endM = q * 3;
  return { year, q, from: `${year}-${pad(endM - 2)}-01`, to: `${year}-${pad(endM)}-${pad(new Date(year, endM, 0).getDate())}`, ytdFrom: `${year}-01-01` };
}
function incomeTaxFromBooks(client, year, q) {
  const r = quarterRange(year, q);
  const is = incomeStatement(client.id, r.ytdFrom, r.to);
  const cwt = P(get('SELECT COALESCE(SUM(cwt),0) s FROM sales WHERE client_id=? AND date BETWEEN ? AND ?', client.id, r.ytdFrom, r.to).s);
  const input = { sales: is.totals.revenue, cogs: is.totals.cogs, expenses: is.totals.opex, otherIncome: is.totals.other, cwt };
  const individual = client.entity_type === 'individual';
  const method = client.tax_type === '8pct' && individual ? '8pct' : client.deduction === 'osd' ? 'osd' : 'itemized';
  const result = individual
    ? Tax.individual(Object.assign({ method }, input))
    : Tax.corporate(Object.assign({ method: method === '8pct' ? 'itemized' : method, applyMcit: !!client.apply_mcit, totalAssets: balanceSheet(client.id, r.ytdFrom, r.to).totals.assets }, input));
  return { range: r, form: individual ? (q == 4 ? '1701 / 1701A' : '1701Q') : (q == 4 ? '1702-RT' : '1702Q'), entity: client.entity_type, input, result,
    compare: individual ? Tax.compareIndividual(input) : null };
}

/* ---------- compliance calendar ---------- */
// a deadline on a Saturday or Sunday moves to the next Monday (public holidays are not known here)
function workday(d) {
  const x = new Date(d + 'T00:00:00Z'), k = x.getUTCDay();
  if (k === 6) x.setUTCDate(x.getUTCDate() + 2); else if (k === 0) x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}
// every return a client's tax profile calls for in one year: [form, period, due date, description]
function filingList(c, year) {
  const out = [];
  if (intl(c)) return out;
  const add = (form, period, due, descr) => out.push([form, period, workday(due), descr]);
  const ny = year + 1;
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const qDue25 = [`${year}-04-25`, `${year}-07-25`, `${year}-10-25`, `${ny}-01-25`];
  if (c.tax_type === 'vat') qDue25.forEach((d, i) => add('2550Q', `${year} Q${i + 1}`, d, 'Quarterly VAT Return'));
  if (c.tax_type === 'nonvat') qDue25.forEach((d, i) => add('2551Q', `${year} Q${i + 1}`, d, 'Quarterly Percentage Tax Return'));
  if (c.entity_type === 'individual') {
    [`${year}-05-15`, `${year}-08-15`, `${year}-11-15`].forEach((d, i) => add('1701Q', `${year} Q${i + 1}`, d, 'Quarterly Income Tax Return (Individual)'));
    add(c.tax_type === '8pct' || c.deduction === 'osd' ? '1701A' : '1701', `${year} Annual`, `${ny}-04-15`, 'Annual Income Tax Return (Individual)');
  } else {
    [`${year}-05-30`, `${year}-08-29`, `${year}-11-29`].forEach((d, i) => add('1702Q', `${year} Q${i + 1}`, d, 'Quarterly Income Tax Return (Corporate)'));
    add('1702-RT', `${year} Annual`, `${ny}-04-15`, 'Annual Income Tax Return (Corporate)');
  }
  if (c.has_employees) {
    for (let m = 0; m < 12; m++) add('1601-C', `${year} ${M[m]}`, m === 11 ? `${ny}-01-15` : `${year}-${pad(m + 2)}-10`, 'Monthly Remittance - Withholding on Compensation');
    add('1604-C', `${year} Annual`, `${ny}-01-31`, 'Annual Information Return - Compensation (with Alphalist)');
    add('2316', `${year} Annual`, `${ny}-01-31`, 'Issue Certificates of Compensation to employees');
  }
  if (c.withholds_ewt) {
    for (let m = 0; m < 12; m++) if (m % 3 !== 2) add('0619-E', `${year} ${M[m]}`, `${year}-${pad(m + 2)}-10`, 'Monthly Remittance - Expanded Withholding Tax');
    [`${year}-04-30`, `${year}-07-31`, `${year}-10-31`, `${ny}-01-31`].forEach((d, i) => add('1601-EQ', `${year} Q${i + 1}`, d, 'Quarterly EWT Return with QAP'));
    add('1604-E', `${year} Annual`, `${ny}-03-01`, 'Annual Information Return - Expanded Withholding');
  }
  add('Permit', `${year} Annual`, `${year}-01-20`, "Business / Mayor's Permit renewal");
  add('AFS', `${year} Annual`, `${ny}-04-15`, 'Financial Statements for attachment to the annual ITR');
  return out;
}
function genFilings(c, year) {
  for (const [form, period, due, descr] of filingList(c, year)) run('INSERT OR IGNORE INTO filings(client_id,form,period,descr,due_date) VALUES(?,?,?,?,?)', c.id, form, period, descr, due);
}
// After a profile change, in the current year and any later year that already has deadlines: pending ones the new profile no
// longer calls for are removed, unless someone typed notes, an amount or a reference on them; the rest stay; new ones are added.
// Past years are left exactly as they are: a change made now (VAT registration, new staff) does not apply to them, and their
// returns that are still due in January must not disappear.
function regenFilings(c) {
  const cur = new Date().getFullYear();
  const years = new Set(all('SELECT DISTINCT substr(period,1,4) y FROM filings WHERE client_id=?', c.id).map((r) => Number(r.y)).filter((y) => y > cur && y <= 2100));
  years.add(cur);
  for (const y of years) {
    const need = new Set(filingList(c, y).map((f) => f[0] + '|' + f[1]));
    for (const f of all("SELECT id, form, period FROM filings WHERE client_id=? AND status='pending' AND period LIKE ? AND COALESCE(notes,'')='' AND amount IS NULL AND COALESCE(ref_no,'')=''", c.id, y + ' %'))
      if (!need.has(f.form + '|' + f.period)) run('DELETE FROM filings WHERE id=?', f.id);
    genFilings(c, y);
  }
}
// Opening a year's list makes its deadlines. A past year that already has some is left as it is, so a profile change made
// since then (for example VAT registration this year) is not written back into it.
function seeYear(c, y) {
  if (y >= new Date().getFullYear() || !get('SELECT 1 FROM filings WHERE client_id=? AND period LIKE ? LIMIT 1', c.id, y + ' %')) genFilings(c, y);
}
function ensureFilings(firmId) {
  const y = new Date().getFullYear();
  for (const c of all('SELECT * FROM clients WHERE firm_id=?', firmId)) genFilings(c, y);
}

/* ---------- demo data ---------- */
function seedDemo(firmId, uid) {
  const y = new Date().getFullYear(), m = new Date().getMonth() + 1;
  const cid = nextId('clients');
  run(`INSERT INTO clients(id,firm_id,name,trade_name,tin,rdo,address,entity_type,tax_type,deduction,has_employees,withholds_ewt,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    cid, firmId, 'Dela Cruz Trading (Sample)', 'DC Trading', '123-456-789-00000', '044', 'Quezon City', 'individual', 'vat', 'itemized', 1, 1, now());
  seedAccounts(cid);
  const c = get('SELECT * FROM clients WHERE id=?', cid);
  const A = (code) => get('SELECT id FROM accounts WHERE client_id=? AND code=?', cid, code).id;
  const d = (mm, dd) => `${y}-${pad(Math.min(mm, m))}-${pad(dd)}`;
  postJournal(cid, { date: `${y}-01-02`, memo: 'Initial capital', uid, lines: [{ account_id: A('1010'), debit: 50000000 }, { account_id: A('3000'), credit: 50000000 }] });
  const S = [[1, 15, 'SI-0001', 'ABC Corporation', 112000, 'credit', 1], [2, 10, 'SI-0002', 'Walk-in Customer', 56000, 'cash', 0], [4, 8, 'SI-0003', 'XYZ Enterprises', 224000, 'credit', 1],
    [5, 20, 'SI-0004', 'ABC Corporation', 168000, 'cash', 1], [8, 5, 'SI-0005', 'Walk-in Customer', 89600, 'cash', 0], [10, 12, 'SI-0006', 'XYZ Enterprises', 280000, 'credit', 1]];
  for (const [mm, dd, inv, cust, amt, terms, cwt] of S) if (mm <= m)
    createSale(c, { date: d(mm, dd), invoice_no: inv, contact_name: cust, contact_tin: cust.startsWith('Walk') ? '' : '200-100-300-00000', description: 'Merchandise', amount: amt, vat_class: 'vatable', cwt_rate: cwt, terms, cash_account_id: A('1010') }, uid);
  const Pu = [[1, 5, 'OR-771', 'Mabuhay Realty Inc.', 33600, '6020', 'services', 'WC100', 5, 'Office rent'], [1, 20, 'SI-9001', 'Supplier One Corp.', 67200, '5000', 'goods', '', 0, 'Merchandise'],
    [3, 3, 'OR-552', 'Reyes CPA Office', 15000, '6050', 'services', 'WI010', 5, 'Retainer fee'], [4, 22, 'SI-9044', 'Supplier One Corp.', 134400, '5000', 'goods', '', 0, 'Merchandise'],
    [7, 9, 'OR-803', 'Mabuhay Realty Inc.', 33600, '6020', 'services', 'WC100', 5, 'Office rent'], [9, 14, 'SI-9102', 'Supplier One Corp.', 156800, '5000', 'goods', '', 0, 'Merchandise']];
  for (const [mm, dd, ref, sup, amt, code, cat, atc, rate, desc] of Pu) if (mm <= m)
    createPurchase(c, { date: d(mm, dd), ref_no: ref, contact_name: sup, contact_tin: '300-200-100-00000', description: desc, amount: amt, vat_class: sup.includes('CPA') ? 'nonvat' : 'vatable', category: cat, atc, ewt_rate: rate, account_id: A(code), terms: code === '5000' ? 'credit' : 'cash', cash_account_id: A('1010') }, uid);
  genFilings(c, y);
  run('UPDATE journals SET demo=1 WHERE client_id=?', cid); // sample entries do not use up the Free plan's monthly transactions
  return cid;
}

/* ---------- http plumbing ---------- */
const routes = [];
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, opts });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };
const PUBLIC = path.join(__dirname, 'public');
const { pipeline } = require('node:stream');
// Browsers and the CDN keep styles.css and the scripts for hours. Every page is sent naming them with a short hash of the
// file (/app.js?v=1a2b3c4d), so the address changes when the file does and nobody runs a new page with old styles or code.
const stamps = new Map();
function stamp(name) {
  const f = path.join(PUBLIC, name); let st;
  try { st = fs.statSync(f); } catch { return ''; }
  const key = st.mtimeMs + ':' + st.size, hit = stamps.get(name);
  if (hit && hit.key === key) return hit.v;
  const v = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 8);
  stamps.set(name, { key, v }); return v;
}
const stampHtml = (html) => html.replace(/\b(href|src)="\/(styles\.css|app\.js|tax\.js|calc\.js|receipt\.js)"/g, (m, attr, name) => { const v = stamp(name); return v ? `${attr}="/${name}?v=${v}"` : m; });
function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('Bad request'); }
  const dir = rel; // as asked for, before index.html is added
  if (rel.endsWith('/')) rel += 'index.html'; // "/" and a folder of public pages such as /tools/ serve their index.html
  if (rel.includes('\0')) { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('Bad request'); }
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    // /tools goes to /tools/, so the page has one address. Only plain folder names: nothing a visitor types can become another site's address.
    if (!err && st.isDirectory() && /^(\/[a-z0-9-]+)+$/.test(dir)) { res.writeHead(301, { Location: dir + '/', 'Cache-Control': 'no-cache' }); return res.end(); }
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const head = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' };
    if (file.endsWith('.html')) { // a page names its styles and scripts by their content (stampHtml)
      return fs.readFile(file, 'utf8', (e, html) => {
        if (e) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
        const body = Buffer.from(stampHtml(html)); delete head['Accept-Ranges'];
        res.writeHead(200, { ...head, 'Content-Length': body.length });
        res.end(req.method === 'HEAD' ? undefined : body);
      });
    }
    const m = /^bytes=([0-9]*)-([0-9]*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      const start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2])), end = m[1] && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
      res.writeHead(206, { ...head, 'Content-Range': 'bytes ' + start + '-' + end + '/' + st.size, 'Content-Length': end - start + 1 });
      return pipeline(fs.createReadStream(file, { start, end }), res, () => {}); // a visitor who hangs up closes the file too
    }
    res.writeHead(200, { ...head, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    pipeline(fs.createReadStream(file), res, () => {});
  });
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 1e6) { reject(new HttpError(413, 'Payload too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      req.rawBody = Buffer.concat(chunks); // kept for webhook signature checks
      try { const v = JSON.parse(req.rawBody.toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); } catch { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', () => reject(new HttpError(400, 'The request was cut off'))); // the visitor hung up: not a server fault
  });
}
function cookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? m[1] : null;
}
const attempts = new Map(), knownIps = new Map(); // knownIps: user id -> addresses that account has signed in from
const recent = (key) => (attempts.get(key) || []).filter((x) => Date.now() - x < 15 * 60000);
function hit(key) {
  const t = Date.now(), a = recent(key);
  a.push(t); attempts.set(key, a);
  if (attempts.size > 20000) for (const [k, v] of attempts) if (!v.some((x) => t - x < 15 * 60000)) attempts.delete(k); // forget old keys
  return a.length;
}
function throttle(key, max = 10) {
  if (recent(key).length >= max) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  hit(key);
}

/* Two ways in.
   - The normal port (PORT) is for the computer or network KwentaKo runs on. It behaves as it always has.
   - Internet traffic arrives either on a host that sets KWENTAKO_SECURE=1 (a cloud server behind HTTPS), or on the
     second, loopback-only listener (KWENTAKO_PUBLIC_PORT) that an HTTPS tunnel on this computer forwards to.
   Public requests get Secure cookies, trust the proxy's X-Forwarded-For, and can never use the features that
   touch the machine KwentaKo runs on (the eBIRForms connector). */
let publicServer = null;
const isPublic = (req) => !!process.env.KWENTAKO_SECURE || (!!publicServer && req.socket.server === publicServer);
function addCookie(res, c) { const h = res.getHeader('Set-Cookie'); res.setHeader('Set-Cookie', (Array.isArray(h) ? h : h ? [h] : []).concat(c)); }
function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)', sha(token), userId, new Date(Date.now() + 30 * 864e5).toISOString());
  // at most 10 sign-ins per user stay alive (the oldest go), so endless sign-ins cannot fill the disk
  run('DELETE FROM sessions WHERE user_id=? AND token NOT IN (SELECT token FROM sessions WHERE user_id=? ORDER BY expires DESC LIMIT 10)', userId, userId);
  addCookie(res, `kk_sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}${isPublic(req) ? '; Secure' : ''}`);
}
// A browser that has signed in to an account before carries a device cookie (kk_dev). Wrong passwords typed by strangers pause
// sign-in only for browsers without one, so nobody can lock the real user out of their own phone or computer. Kept in the
// database, so a restart or a new deploy does not forget them. One cookie per browser; it may vouch for several accounts.
db.exec('CREATE TABLE IF NOT EXISTS devices(token TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL, PRIMARY KEY(token, user_id))');
function knownDevice(req, userId) { const t = cookie(req, 'kk_dev'); return !!t && /^[0-9a-f]{48}$/.test(t) && !!get('SELECT 1 FROM devices WHERE token=? AND user_id=?', sha(t), userId); }
function rememberDevice(req, res, userId) {
  if (knownDevice(req, userId)) return;
  const old = cookie(req, 'kk_dev'), token = old && /^[0-9a-f]{48}$/.test(old) ? old : crypto.randomBytes(24).toString('hex');
  run('INSERT OR IGNORE INTO devices(token,user_id,created_at) VALUES(?,?,?)', sha(token), userId, now());
  run('DELETE FROM devices WHERE user_id=? AND token NOT IN (SELECT token FROM devices WHERE user_id=? ORDER BY created_at DESC LIMIT 20)', userId, userId);
  addCookie(res, `kk_dev=${token}; HttpOnly; SameSite=Lax; Path=/api/; Max-Age=${400 * 86400}${isPublic(req) ? '; Secure' : ''}`);
}

// The visitor's address. On the public side every socket comes from the proxy or tunnel,
// so the last X-Forwarded-For entry, the one the proxy itself added, is used instead.
function clientIp(req) {
  const named = isPublic(req) && IP_HEADER ? String(req.headers[IP_HEADER] || '').trim() : '', xf = isPublic(req) ? String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean) : [];
  return /^[0-9a-fA-F:.]{3,45}$/.test(named) ? named : xf.length ? xf[xf.length - 1] : req.socket.remoteAddress; // e.g. cf-connecting-ip where the host sits behind Cloudflare
}
// "I am human" check (Cloudflare Turnstile) on sign-up and sign-in. On only when the host sets both keys; this PC has none.
const CAPTCHA_SITE = String(process.env.KWENTAKO_TURNSTILE_SITEKEY || '').trim(), CAPTCHA_SECRET = String(process.env.KWENTAKO_TURNSTILE_SECRET || '').trim();
const CAPTCHA_URL = process.env.KWENTAKO_TURNSTILE_VERIFY_URL || 'https://challenges.cloudflare.com/turnstile/v0/siteverify'; // changed only by the tests
async function humanCheck(req, body) {
  if (!CAPTCHA_SITE || !CAPTCHA_SECRET) return;
  const token = typeof body.captcha === 'string' ? body.captcha.slice(0, 2048) : '';
  if (!token) throw new HttpError(400, 'Please complete the "I am human" check.');
  let r;
  try {
    const res = await fetch(CAPTCHA_URL, { method: 'POST', body: new URLSearchParams({ secret: CAPTCHA_SECRET, response: token, remoteip: clientIp(req) }), signal: AbortSignal.timeout(8000) });
    r = await res.json();
  } catch (e) { console.error('human check unreachable, request let through:', e.message); return; } // a Cloudflare outage must not shut every customer out
  if (!r || r.success !== true) throw new HttpError(400, 'The "I am human" check failed or expired. Please try it again.');
}
// For attempt limits: one IPv6 home or server usually owns a whole /64, so its addresses count as one visitor.
function ipKey(ip) {
  const s = String(ip || '').toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');
  if (!s.includes(':')) return s;
  const [a, b = ''] = s.split('::'), head = a ? a.split(':') : [], tail = b ? b.split(':') : [];
  const full = s.includes('::') ? head.concat(Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), tail) : head;
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
const handle = async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('Bad request'); }
  res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('X-Content-Type-Options', 'nosniff');
  // HSTS only on a host of its own: on a shared tunnel hostname it would also force HTTPS on that computer's other ports.
  if (process.env.KWENTAKO_SECURE) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  if (!url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, url.pathname);
  }
  const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  try {
    const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
    if (!r) throw new HttpError(404, 'Not found');
    const m = url.pathname.match(r.re), params = {};
    try { r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1]))); } catch { throw new HttpError(400, 'Bad request'); }
    const ctx = { req, res, params, query: Object.fromEntries(url.searchParams), body: {}, flags: {} };
    if (req.method !== 'GET') {
      // Exactly JSON: a page on another origin cannot send that without a preflight, and no preflight is ever granted here.
      if (String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') throw new HttpError(415, 'JSON required');
      // Browsers say where a request came from. Another site, or another port of this hostname, may not act for a signed-in user.
      const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'This request came from another site and was refused');
      ctx.body = await readBody(req);
    }
    if (!r.opts.public) {
      const tok = cookie(req, 'kk_sid');
      const u = tok && get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', sha(tok), now());
      if (!u) throw new HttpError(401, 'Please sign in');
      ctx.user = u;
      ctx.firm = get('SELECT * FROM firms WHERE id=?', u.firm_id);
      if (r.opts.owner && !u.is_owner) throw new HttpError(403, 'Platform owner only');
      // On this computer's public tunnel the Owner Console stays shut: it is reached on the computer itself or the private network.
      if (r.opts.owner && req.socket.server === publicServer) throw new HttpError(403, 'The Owner Console is closed on the public tunnel. Open it on the computer that runs KwentaKo (http://localhost:4620) or through your private network.');
      if (r.opts.admin && u.role !== 'admin') throw new HttpError(403, 'Firm admin only');
      if (params.cid) {
        ctx.client = get('SELECT * FROM clients WHERE id=? AND firm_id=?', Number(params.cid), u.firm_id);
        if (!ctx.client) throw new HttpError(404, 'Client not found');
        if (req.method !== 'GET') guardWrite(ctx.firm, !!r.opts.tx);
      }
    }
    const out = await r.handler(ctx);
    if (req.method !== 'GET' && ctx.user && !ctx.flags.noAudit) auditRequest(ctx.user, params.cid, req.method, url.pathname); // a handler sets noAudit only when it saved nothing or wrote its own log line
    send(200, out === undefined ? { ok: true } : out);
  } catch (e) {
    if (e instanceof HttpError) return send(e.status, Object.assign({ error: e.message }, e.extra));
    console.error(e);
    send(500, { error: 'Server error' });
  }
};
const server = http.createServer(handle);
publicServer = http.createServer(handle);
for (const s of [server, publicServer]) s.timeout = 120000; // a connection with nothing moving for 2 minutes is closed, so stalled visitors cannot pile up

/* ---------- auth ---------- */
route('GET', '/api/captcha', () => ({ site_key: CAPTCHA_SECRET ? CAPTCHA_SITE : '', mail: mailReady() }), { public: true });
route('POST', '/api/register', async ({ body, res, req }) => {
  throttle('reg:' + ipKey(clientIp(req)));
  if (recent('reg-all').length >= REG_ALL) throw new HttpError(429, 'Many accounts are being created right now. Please try again in a few minutes.'); // no flood of sign-ups can fill the disk
  const email = str(body.email, 120).toLowerCase(), name = str(body.name, 80), firmName = str(body.firm, 120), pw = typeof body.password === 'string' ? body.password : '';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad('Enter a valid email address');
  if (!name || !firmName) bad('Name and firm name are required');
  if (pw.length < 8) bad('Password must be at least 8 characters');
  if (!body.agree) bad('Please agree to the Terms of Service and the Privacy Policy');
  const phone = phoneOf(body.phone), source = LEAD_SOURCES.includes(body.source) ? body.source : null, mkt = body.marketing ? 1 : 0;
  await humanCheck(req, body); // before the "already registered" answer, so programs cannot test lists of emails
  if (get('SELECT 1 FROM users WHERE email=?', email)) bad('That email is already registered');
  const first = OWNER_EMAIL ? email === OWNER_EMAIL && !get('SELECT 1 FROM users WHERE is_owner=1') : !get('SELECT 1 FROM users LIMIT 1'); // platform owner: the pinned email if one is set, else the first account ever
  if (first && pw.length < OWNER_PW) bad(`This account will run the whole platform (the Owner Console), so its password must be at least ${OWNER_PW} characters`);
  const uid = tx(() => {
    const fid = nextId('firms'), id = nextId('users');
    run('INSERT INTO firms(id,name,created_at) VALUES(?,?,?)', fid, firmName, now());
    run('INSERT INTO users(id,firm_id,email,name,pass,role,is_owner,created_at,agreed_at,phone,source,marketing,marketing_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', id, fid, email, name, hashPass(pw), 'admin', first ? 1 : 0, now(), now(), phone || null, source, mkt, mkt ? now() : null);
    return id;
  });
  hit('reg-all');
  knownIps.set(uid, [clientIp(req)]);
  startSession(req, res, uid);
  rememberDevice(req, res, uid);
}, { public: true });
route('POST', '/api/login', async ({ body, res, req }) => {
  const email = str(body.email, 120).toLowerCase(), ip = clientIp(req), ik = ipKey(ip);
  throttle('login-ip:' + ik, 60);                 // one address cannot try many accounts
  throttle('login:' + ik + ':' + email);
  await humanCheck(req, body);
  const u = get('SELECT * FROM users WHERE email=?', email);
  // Wrong passwords are also counted per account across all addresses, so changing address gains a guesser nothing.
  // A browser that has signed in to this account before (device cookie), or an address it signed in from since start-up,
  // is exempt: someone else's guessing must not lock the real user out.
  const failKey = 'login-fail:' + email, known = !!u && (knownDevice(req, u.id) || (knownIps.get(u.id) || []).includes(ip));
  if (!known && recent(failKey).length >= LOGIN_FAILS) throw new HttpError(429, 'Too many wrong passwords for this account. Try again in 15 minutes, or sign in from a browser you have used for KwentaKo before.');
  // An unknown email is checked against a dummy hash so the reply takes just as long as for a real account.
  const okPass = checkPass(typeof body.password === 'string' ? body.password : '', u ? u.pass : DUMMY_PASS);
  if (!u || !okPass) {
    if (hit(failKey) === LOGIN_FAILS && u) audit(u, null, `Sign-in paused for 15 minutes after ${LOGIN_FAILS} wrong passwords`);
    throw new HttpError(401, 'Wrong email or password');
  }
  knownIps.set(u.id, [ip].concat((knownIps.get(u.id) || []).filter((x) => x !== ip)).slice(0, 5));
  startSession(req, res, u.id);
  rememberDevice(req, res, u.id);
  audit(u, null, isPublic(req) ? 'Signed in from ' + ip : 'Signed in');
}, { public: true });
route('POST', '/api/logout', ({ req, res }) => {
  const tok = cookie(req, 'kk_sid');
  if (tok) run('DELETE FROM sessions WHERE token=?', sha(tok));
  res.setHeader('Set-Cookie', 'kk_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
}, { public: true });
route('GET', '/api/me', ({ user, firm, req }) => {
  const plan = planOf(firm);
  return { user: { id: user.id, name: user.name, email: user.email, role: user.role, is_owner: !!user.is_owner, phone: user.phone || '', position: user.position || '', marketing: !!user.marketing },
    firm: { id: firm.id, name: firm.name, address: firm.address || '', plan: plan.key, plan_name: plan.name, plan_expires: plan.key === 'free' ? null : firm.plan_expires, owner_firm: holdsOwner(firm.id) },
    limits: { clients: plan.clients, users: plan.users, tx: plan.tx }, features: plan.features, quota: plan.quota, mail: mailReady(), usage: usage(firm.id), seen_from: clientIp(req) };
});

/* ---------- team ---------- */
route('GET', '/api/users', ({ firm }) => all('SELECT id,name,email,phone,position,role,created_at FROM users WHERE firm_id=? ORDER BY id', firm.id));
route('POST', '/api/users', ({ firm, body }) => {
  const plan = planOf(firm);
  if (usage(firm.id).users >= plan.users) upgradeErr(`The ${plan.name} plan allows ${plan.users} user(s). Upgrade to add more team members.`);
  throttle('adduser:' + firm.id, 20); // the "already registered" answer must not become a way to test long lists of emails
  const email = str(body.email, 120).toLowerCase(), name = str(body.name, 80), pw = pwOf(body.password);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) bad('Name and a valid email are required');
  if (pw.length < 8) bad('Password must be at least 8 characters');
  if (get('SELECT 1 FROM users WHERE email=?', email)) bad('That email is already registered');
  run('INSERT INTO users(id,firm_id,email,name,pass,role,created_at) VALUES(?,?,?,?,?,?,?)', nextId('users'), firm.id, email, name, hashPass(pw), body.role === 'admin' ? 'admin' : 'staff', now());
}, { admin: true });
route('DELETE', '/api/users/:id', ({ firm, user, params }) => {
  if (Number(params.id) === user.id) bad('You cannot remove yourself');
  run('DELETE FROM users WHERE id=? AND firm_id=? AND is_owner=0', Number(params.id), firm.id);
}, { admin: true });

/* ---------- profile: who the member and the firm are (seen by the firm's own team and by KwentaKo support) ---------- */
const phoneOf = (v) => { const p = str(v, 30); if (p && !/^\+?[0-9][0-9 ()-]{5,22}[0-9]$/.test(p)) bad('Enter a valid mobile number, for example 0917 123 4567'); return p; };
route('PUT', '/api/profile', ({ user, body }) => {
  const name = str(body.name, 80);
  if (!name) bad('Your name is required');
  run('UPDATE users SET name=?, phone=?, position=? WHERE id=?', name, phoneOf(body.phone), str(body.position, 80), user.id);
  // the profile form always sends marketing_set, so an unticked box (which a form leaves out) means "no"
  if (body.marketing_set !== undefined) { const m = body.marketing ? 1 : 0; if (m !== user.marketing) run('UPDATE users SET marketing=?, marketing_at=? WHERE id=?', m, now(), user.id); }
});
route('PUT', '/api/firm', ({ firm, body }) => {
  const name = str(body.name, 120);
  if (!name) bad('The firm name is required');
  run('UPDATE firms SET name=?, address=? WHERE id=?', name, str(body.address, 200), firm.id);
}, { admin: true });

/* ---------- clients ---------- */
function regionFields(b, prevName) {
  if (b.region !== 'intl') return ['ph', 'Philippines', 'PHP', 'VAT', 12];
  const rate = Math.min(100, Math.max(0, Number(b.tax_rate) || 0));
  const cur = str(b.currency, 3).toUpperCase(), tn = str(b.tax_name, 20);
  // It is shown in page headings. A name saved by an older version may stay as it is, so editing the client still works.
  if (tn && tn !== prevName && !/^[\p{L}\p{N} .,%/()&'+-]+$/u.test(tn)) bad("The sales tax name may only use letters, numbers, spaces and . , % / ( ) & ' + -");
  return ['intl', str(b.country, 60), /^[A-Z]{3}$/.test(cur) ? cur : 'USD', tn || 'VAT', rate];
}
function clientFields(b, prevName) {
  const name = str(b.name, 150);
  if (!name) bad('Client name is required');
  const entity = ['individual', 'corporation', 'partnership'].includes(b.entity_type) ? b.entity_type : 'individual';
  let taxType = ['vat', 'nonvat', '8pct'].includes(b.tax_type) ? b.tax_type : 'nonvat';
  if (b.region === 'intl') taxType = Number(b.tax_rate) > 0 ? 'vat' : 'nonvat';
  if (taxType === '8pct' && entity !== 'individual') taxType = 'nonvat';
  return [name, str(b.trade_name, 150), str(b.tin, 30), str(b.rdo, 10), str(b.address), entity, taxType, b.deduction === 'osd' ? 'osd' : 'itemized',
    b.has_employees ? 1 : 0, b.withholds_ewt ? 1 : 0, b.apply_mcit ? 1 : 0, str(b.contact, 150), str(b.notes, 1000), ...regionFields(b, prevName)];
}
route('GET', '/api/clients', ({ firm }) => all('SELECT * FROM clients WHERE firm_id=? ORDER BY name', firm.id));
route('POST', '/api/clients', ({ firm, body }) => {
  const plan = planOf(firm);
  if (plan.clients != null && usage(firm.id).clients >= plan.clients) upgradeErr(`The ${plan.name} plan allows ${plan.clients} client(s). Upgrade to add more.`);
  return tx(() => {
    const fields = clientFields(body), id = nextId('clients');
    run('INSERT INTO clients(id,firm_id,name,trade_name,tin,rdo,address,entity_type,tax_type,deduction,has_employees,withholds_ewt,apply_mcit,contact,notes,region,country,currency,tax_name,tax_rate,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, firm.id, ...fields, now());
    const c = get('SELECT * FROM clients WHERE id=?', id);
    seedAccounts(id, c);
    genFilings(c, new Date().getFullYear());
    return { id };
  });
});
route('POST', '/api/demo', ({ firm, user }) => {
  const plan = planOf(firm);
  if (plan.clients != null && usage(firm.id).clients >= plan.clients) upgradeErr(`The ${plan.name} plan allows ${plan.clients} client(s). Delete a client or upgrade to load the sample.`);
  return tx(() => ({ id: seedDemo(firm.id, user.id) }));
});
route('PUT', '/api/c/:cid', ({ client, body }) => tx(() => {
  body.region = client.region; // a client's region is fixed once its books exist
  run('UPDATE clients SET name=?,trade_name=?,tin=?,rdo=?,address=?,entity_type=?,tax_type=?,deduction=?,has_employees=?,withholds_ewt=?,apply_mcit=?,contact=?,notes=?,region=?,country=?,currency=?,tax_name=?,tax_rate=? WHERE id=?', ...clientFields(body, client.tax_name), client.id);
  regenFilings(get('SELECT * FROM clients WHERE id=?', client.id));
}));
route('DELETE', '/api/clients/:id', ({ firm, user, params, flags }) => {
  const c = get('SELECT id, name FROM clients WHERE id=? AND firm_id=?', Number(params.id), firm.id);
  if (!c) throw new HttpError(404, 'Client not found');
  run('DELETE FROM clients WHERE id=?', c.id);
  audit(user, c.id, 'Deleted the client and all of its books', c.name); flags.noAudit = true; // logged here, with the name, because the client is gone afterwards
}, { admin: true });

/* ---------- accounts & contacts ---------- */
route('GET', '/api/c/:cid/accounts', ({ client }) => all('SELECT * FROM accounts WHERE client_id=? ORDER BY code', client.id));
route('POST', '/api/c/:cid/accounts', ({ client, body }) => {
  const code = str(body.code, 12), name = str(body.name, 120);
  if (!code || !name) bad('Code and name are required');
  if (!['asset', 'liability', 'equity', 'income', 'expense'].includes(body.type)) bad('Invalid account type');
  if (get('SELECT 1 FROM accounts WHERE client_id=? AND code=?', client.id, code)) bad('Account code already exists');
  const sub = body.type === 'expense' && body.subtype === 'cogs' ? 'cogs' : body.type === 'income' && body.subtype === 'other' ? 'other' : body.type === 'asset' && body.subtype === 'cash' ? 'cash' : null;
  run('INSERT INTO accounts(client_id,code,name,type,subtype) VALUES(?,?,?,?,?)', client.id, code, name, body.type, sub);
});
route('PUT', '/api/c/:cid/accounts/:id', ({ client, body, params }) => {
  const a = ownAcct(client.id, params.id);
  run('UPDATE accounts SET name=?, active=? WHERE id=?', str(body.name, 120) || a.name, body.active === false ? 0 : 1, a.id);
});
route('DELETE', '/api/c/:cid/accounts/:id', ({ client, params }) => {
  const a = ownAcct(client.id, params.id);
  if (a.system_key) bad('System accounts cannot be deleted');
  if (get('SELECT 1 FROM lines WHERE account_id=? LIMIT 1', a.id)) bad('Account has transactions. Deactivate it instead.');
  run('DELETE FROM accounts WHERE id=?', a.id);
});
route('GET', '/api/c/:cid/contacts', ({ client }) => all('SELECT * FROM contacts WHERE client_id=? ORDER BY kind,name', client.id));
route('POST', '/api/c/:cid/contacts', ({ client, body }) => {
  if (!str(body.name)) bad('Name is required');
  run('INSERT INTO contacts(client_id,kind,name,tin,address) VALUES(?,?,?,?,?)', client.id, body.kind === 'supplier' ? 'supplier' : 'customer', str(body.name, 150), str(body.tin, 30), str(body.address));
});
route('PUT', '/api/c/:cid/contacts/:id', ({ client, body, params }) => {
  if (!str(body.name)) bad('Name is required');
  run('UPDATE contacts SET name=?,tin=?,address=? WHERE id=? AND client_id=?', str(body.name, 150), str(body.tin, 30), str(body.address), Number(params.id), client.id);
});
route('DELETE', '/api/c/:cid/contacts/:id', ({ client, params }) => {
  const id = Number(params.id);
  if (get('SELECT 1 FROM sales WHERE contact_id=? AND client_id=? UNION SELECT 1 FROM purchases WHERE contact_id=? AND client_id=?', id, client.id, id, client.id)) bad('Contact has transactions and cannot be deleted');
  run('DELETE FROM contacts WHERE id=? AND client_id=?', id, client.id);
});

/* ---------- transactions ---------- */
const range = (q) => ({ from: isDate(q.from) ? q.from : `${new Date().getFullYear()}-01-01`, to: isDate(q.to) ? q.to : today() });
route('GET', '/api/c/:cid/sales', ({ client, query }) => {
  const r = range(query);
  return all(`SELECT s.*, k.name contact, a.name account FROM sales s LEFT JOIN contacts k ON k.id=s.contact_id LEFT JOIN accounts a ON a.id=s.account_id
    WHERE s.client_id=? AND s.date BETWEEN ? AND ? ORDER BY s.date DESC, s.id DESC`, client.id, r.from, r.to)
    .map((s) => Object.assign(s, { net: P(s.net), vat: P(s.vat), gross: P(s.gross), cwt: P(s.cwt), paid: P(s.paid), balance: P(s.gross - s.cwt - s.paid) }));
});
route('POST', '/api/c/:cid/sales', ({ client, body, user }) => tx(() => ({ id: createSale(client, body, user.id) })), { tx: true });
route('DELETE', '/api/c/:cid/sales/:id', ({ client, params }) => tx(() => deleteDoc(client.id, 'sale', params.id)));
route('GET', '/api/c/:cid/purchases', ({ client, query }) => {
  const r = range(query);
  return all(`SELECT p.*, k.name contact, a.name account FROM purchases p LEFT JOIN contacts k ON k.id=p.contact_id LEFT JOIN accounts a ON a.id=p.account_id
    WHERE p.client_id=? AND p.date BETWEEN ? AND ? ORDER BY p.date DESC, p.id DESC`, client.id, r.from, r.to)
    .map((p) => Object.assign(p, { net: P(p.net), vat: P(p.vat), input_vat: P(p.input_vat), gross: P(p.gross), ewt: P(p.ewt), paid: P(p.paid), balance: P(p.gross - p.ewt - p.paid) }));
});
route('POST', '/api/c/:cid/purchases', ({ client, body, user }) => tx(() => ({ id: createPurchase(client, body, user.id) })), { tx: true });
route('DELETE', '/api/c/:cid/purchases/:id', ({ client, params }) => tx(() => deleteDoc(client.id, 'purchase', params.id)));
route('POST', '/api/c/:cid/payments', ({ client, body, user }) => tx(() => ({ id: createPayment(client, body, user.id) })));

route('GET', '/api/c/:cid/journals', ({ client, query }) => {
  const r = range(query);
  const book = ['GJ', 'SJ', 'PJ', 'CRB', 'CDB'].includes(query.book) ? query.book : null;
  const where = `client_id=? AND date BETWEEN ? AND ? ${book ? 'AND book=?' : ''}`, args = [client.id, r.from, r.to].concat(book ? [book] : []);
  const total = get(`SELECT COUNT(*) n FROM journals WHERE ${where}`, ...args).n;
  const js = all(`SELECT * FROM journals WHERE ${where} ORDER BY date DESC, id DESC LIMIT ${JOURNAL_CAP}`, ...args);
  const byId = new Map(js.map((j) => [j.id, Object.assign(j, { lines: [] })]));
  if (js.length) for (const l of all(`SELECT l.*, a.code, a.name FROM lines l JOIN accounts a ON a.id=l.account_id JOIN journals j ON j.id=l.journal_id
      WHERE j.client_id=? AND j.date BETWEEN ? AND ? ORDER BY l.id`, client.id, r.from, r.to)) {
    const j = byId.get(l.journal_id);
    if (j) j.lines.push({ code: l.code, name: l.name, debit: P(l.debit), credit: P(l.credit) });
  }
  return { entries: js, total, from: r.from, to: r.to }; // total > entries.length means the list was cut: a book printed from it would be incomplete, so the page says so
});
route('POST', '/api/c/:cid/journals', ({ client, body, user }) => tx(() => {
  const lines = (Array.isArray(body.lines) ? body.lines : []).slice(0, 100).map((l) => (l && typeof l === 'object' ? l : {})).map((l) => ({ account_id: ownAcct(client.id, l.account_id).id, debit: toC(l.debit), credit: toC(l.credit) }));
  return { id: postJournal(client.id, { date: needDate(body.date), ref: str(body.ref, 40), memo: str(body.memo), book: 'GJ', source: 'manual', uid: user.id, lines }) };
}), { tx: true });
route('DELETE', '/api/c/:cid/journals/:id', ({ client, params }) => {
  const j = get('SELECT * FROM journals WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!j) throw new HttpError(404, 'Not found');
  if (j.source !== 'manual') bad(j.source === 'payroll' ? 'This entry was posted by a payroll run. Delete the run on the Payroll page instead.' : j.source === 'depreciation' ? 'This entry was posted by a depreciation run. Undo it on the Fixed Assets page instead.' : 'This entry was posted by a sale, purchase or payment. Delete that document instead.');
  notReconciled([j.id]);
  openPeriod(client.id, j.date);
  run('DELETE FROM journals WHERE id=?', j.id);
});

/* ---------- reports ---------- */
route('GET', '/api/c/:cid/overview', ({ client }) => {
  const y = new Date().getFullYear(), from = `${y}-01-01`, to = `${y}-12-31`;
  const is = incomeStatement(client.id, from, to);
  const bal = (f) => P(is.rows.filter(f).reduce((s, r) => s + r.bal, 0));
  const monthly = all(`SELECT substr(j.date,6,2) m, a.type, SUM(l.credit-l.debit) v FROM lines l JOIN journals j ON j.id=l.journal_id JOIN accounts a ON a.id=l.account_id
    WHERE j.client_id=? AND j.date BETWEEN ? AND ? AND a.type IN ('income','expense') GROUP BY m, a.type`, client.id, from, to);
  const months = Array.from({ length: 12 }, () => ({ income: 0, expense: 0 }));
  for (const r of monthly) months[Number(r.m) - 1][r.type] = P(r.type === 'income' ? r.v : -r.v);
  return { year: y, cash: bal((r) => r.subtype === 'cash'), ar: bal((r) => r.system_key === 'ar'), ap: -bal((r) => r.system_key === 'ap'),
    totals: is.totals, months,
    topExpenses: is.opex.concat(is.cogs).sort((a, b) => b.amount - a.amount).slice(0, 5),
    recent: all(`SELECT date, 'Sale' kind, invoice_no ref, description, gross amt, id FROM sales WHERE client_id=?
      UNION ALL SELECT date, 'Purchase', ref_no, description, gross, id FROM purchases WHERE client_id=? ORDER BY date DESC, id DESC LIMIT 6`, client.id, client.id).map((x) => Object.assign(x, { amt: P(x.amt) })),
    filings: all("SELECT * FROM filings WHERE client_id=? AND status='pending' AND due_date<=? ORDER BY due_date LIMIT 6", client.id, ymd(new Date(Date.now() + 45 * 864e5))) };
});
route('GET', '/api/c/:cid/reports/tb', ({ client, query }) => {
  const r = range(query);
  return { from: r.from, to: r.to, rows: balances(client.id, r.from, r.to).filter((x) => x.bal).map((x) => ({ code: x.code, name: x.name, debit: x.bal > 0 ? P(x.bal) : 0, credit: x.bal < 0 ? P(-x.bal) : 0 })) };
});
route('GET', '/api/c/:cid/reports/is', ({ client, query }) => { const r = range(query); const is = incomeStatement(client.id, r.from, r.to); delete is.rows; return is; });
route('GET', '/api/c/:cid/reports/bs', ({ client, query }) => { const r = range(query); return balanceSheet(client.id, r.to.slice(0, 4) + '-01-01', r.to); });
route('GET', '/api/c/:cid/reports/gl', ({ client, query }) => {
  const r = range(query), a = ownAcct(client.id, query.account);
  const permanent = ['asset', 'liability', 'equity'].includes(a.type);
  const opening = permanent ? get('SELECT COALESCE(SUM(l.debit-l.credit),0) s FROM lines l JOIN journals j ON j.id=l.journal_id WHERE l.account_id=? AND j.date<?', a.id, r.from).s : 0;
  let bal = opening;
  const rows = all('SELECT j.date,j.ref,j.memo,j.book,l.debit,l.credit FROM lines l JOIN journals j ON j.id=l.journal_id WHERE l.account_id=? AND j.date BETWEEN ? AND ? ORDER BY j.date, j.id', a.id, r.from, r.to)
    .map((x) => { bal += x.debit - x.credit; return { date: x.date, ref: x.ref, memo: x.memo, book: x.book, debit: P(x.debit), credit: P(x.credit), balance: P(bal) }; });
  return { account: { code: a.code, name: a.name }, opening: P(opening), rows, closing: P(bal) };
});
route('GET', '/api/c/:cid/reports/aging', ({ client, query }) => {
  const sale = query.kind !== 'ap';
  const docs = all(sale
    ? 'SELECT s.date, s.invoice_no ref, k.name contact, s.gross-s.cwt-s.paid bal FROM sales s LEFT JOIN contacts k ON k.id=s.contact_id WHERE s.client_id=? AND s.gross-s.cwt-s.paid>0 ORDER BY s.date'
    : 'SELECT p.date, p.ref_no ref, k.name contact, p.gross-p.ewt-p.paid bal FROM purchases p LEFT JOIN contacts k ON k.id=p.contact_id WHERE p.client_id=? AND p.gross-p.ewt-p.paid>0 ORDER BY p.date', client.id);
  const t = Date.now();
  return docs.map((d) => { const days = Math.max(0, Math.floor((t - new Date(d.date)) / 864e5)); return { date: d.date, ref: d.ref, contact: d.contact, days, bucket: days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3, balance: P(d.bal) }; });
});

/* ---------- BIR tax summaries from the books ---------- */
route('GET', '/api/c/:cid/tax/vat', ({ client, query }) => {
  const r = quarterRange(query.year, query.q);
  const s = Object.fromEntries(all('SELECT vat_class k, SUM(net) net, SUM(vat) vat FROM sales WHERE client_id=? AND date BETWEEN ? AND ? GROUP BY vat_class', client.id, r.from, r.to).map((x) => [x.k, x]));
  const p = all('SELECT category k, SUM(net) net, SUM(input_vat) vat FROM purchases WHERE client_id=? AND date BETWEEN ? AND ? AND input_vat>0 GROUP BY category', client.id, r.from, r.to);
  const other = get('SELECT COALESCE(SUM(net),0) net FROM purchases WHERE client_id=? AND date BETWEEN ? AND ? AND input_vat=0', client.id, r.from, r.to).net;
  const f = (k) => ({ net: P((s[k] || {}).net), vat: P((s[k] || {}).vat) });
  const outputVat = f('vatable').vat, inputVat = P(p.reduce((a, x) => a + x.vat, 0));
  return { range: r, registered: client.tax_type === 'vat', name: intl(client) ? client.tax_name : 'VAT', rate: rateOf(client), sales: { vatable: f('vatable'), zero: f('zero'), exempt: f('exempt') },
    purchases: p.map((x) => ({ category: x.k, net: P(x.net), vat: P(x.vat) })), nonCreditable: P(other), outputVat, inputVat, net: Tax.r2(outputVat - inputVat) };
});
route('GET', '/api/c/:cid/tax/pt', ({ client, query }) => {
  const r = quarterRange(query.year, query.q);
  const months = all('SELECT substr(date,1,7) m, SUM(gross) g FROM sales WHERE client_id=? AND date BETWEEN ? AND ? GROUP BY m ORDER BY m', client.id, r.from, r.to).map((x) => ({ month: x.m, gross: P(x.g) }));
  const gross = Tax.r2(months.reduce((a, x) => a + x.gross, 0));
  return { range: r, applicable: client.tax_type === 'nonvat' && !intl(client), months, gross, rate: 3, tax: Tax.percentageTax(gross) };
});
route('GET', '/api/c/:cid/tax/ewt', ({ client, query }) => {
  const r = quarterRange(query.year, query.q);
  const m = (x) => Object.assign(x, { base: P(x.base), ewt: P(x.ewt) });
  return { range: r,
    byAtc: all('SELECT atc, ewt_rate rate, SUM(net) base, SUM(ewt) ewt FROM purchases WHERE client_id=? AND date BETWEEN ? AND ? AND ewt>0 GROUP BY atc, ewt_rate ORDER BY atc', client.id, r.from, r.to).map(m),
    bySupplier: all(`SELECT k.id contact_id, k.name, k.tin, p.atc, SUM(p.net) base, SUM(p.ewt) ewt FROM purchases p LEFT JOIN contacts k ON k.id=p.contact_id
      WHERE p.client_id=? AND p.date BETWEEN ? AND ? AND p.ewt>0 GROUP BY k.id, p.atc ORDER BY k.name`, client.id, r.from, r.to).map(m) };
});
route('GET', '/api/c/:cid/tax/cwt', ({ client, query }) => {
  const r = quarterRange(query.year, query.q);
  return { range: r, rows: all(`SELECT k.name, k.tin, SUM(s.net) base, SUM(s.cwt) cwt FROM sales s LEFT JOIN contacts k ON k.id=s.contact_id
    WHERE s.client_id=? AND s.date BETWEEN ? AND ? AND s.cwt>0 GROUP BY k.id ORDER BY k.name`, client.id, r.from, r.to).map((x) => Object.assign(x, { base: P(x.base), cwt: P(x.cwt) })) };
});
route('GET', '/api/c/:cid/tax/income', ({ client, query }) => {
  if (intl(client)) bad('Philippine income tax computation is not available for international clients');
  return incomeTaxFromBooks(client, query.year, query.q);
});
route('GET', '/api/c/:cid/tax/slsp', ({ client, firm, query }) => {
  needFeature(firm, 'slsp');
  const r = quarterRange(query.year, query.q);
  const c = (x) => { for (const k of ['exempt', 'zero', 'taxable', 'vat', 'gross']) x[k] = P(x[k]); return x; };
  return { range: r,
    sales: all(`SELECT k.name, k.tin, SUM(CASE WHEN s.vat_class IN ('exempt','nonvat') THEN s.net ELSE 0 END) exempt, SUM(CASE WHEN s.vat_class='zero' THEN s.net ELSE 0 END) zero,
      SUM(CASE WHEN s.vat_class='vatable' THEN s.net ELSE 0 END) taxable, SUM(s.vat) vat, SUM(s.gross) gross FROM sales s LEFT JOIN contacts k ON k.id=s.contact_id
      WHERE s.client_id=? AND s.date BETWEEN ? AND ? GROUP BY k.id ORDER BY k.name`, client.id, r.from, r.to).map(c),
    purchases: all(`SELECT k.name, k.tin, SUM(CASE WHEN p.vat_class IN ('exempt','nonvat') THEN p.net ELSE 0 END) exempt, SUM(CASE WHEN p.vat_class='zero' THEN p.net ELSE 0 END) zero,
      SUM(CASE WHEN p.vat_class='vatable' THEN p.net ELSE 0 END) taxable, SUM(p.input_vat) vat, SUM(p.gross) gross FROM purchases p LEFT JOIN contacts k ON k.id=p.contact_id
      WHERE p.client_id=? AND p.date BETWEEN ? AND ? GROUP BY k.id ORDER BY k.name`, client.id, r.from, r.to).map(c) };
});
route('GET', '/api/c/:cid/tax/2307', ({ client, firm, query }) => {
  needFeature(firm, 'f2307');
  const r = quarterRange(query.year, query.q);
  const k = get("SELECT * FROM contacts WHERE id=? AND client_id=? AND kind='supplier'", Number(query.contact), client.id);
  if (!k) bad('Supplier not found');
  const rows = all('SELECT atc, ewt_rate rate, CAST(substr(date,6,2) AS INTEGER) m, SUM(net) base, SUM(ewt) ewt FROM purchases WHERE client_id=? AND contact_id=? AND date BETWEEN ? AND ? AND ewt>0 GROUP BY atc, ewt_rate, m',
    client.id, k.id, r.from, r.to).map((x) => ({ atc: x.atc, rate: x.rate, monthInQuarter: ((x.m - 1) % 3) + 1, base: P(x.base), ewt: P(x.ewt) }));
  return { range: r, payee: { name: k.name, tin: k.tin, address: k.address }, payor: { name: client.name, tin: client.tin, address: client.address }, rows };
});

/* ---------- eBIRForms connector (reads the locally installed Offline eBIRForms Package) ---------- */
const EBIR_DIR = process.env.KWENTAKO_EBIR || 'C:\\eBIRForms';
const EBIR_CACHE = path.join(DATA, 'ebir-ref.json');
function ebirRef() {
  // Official ATC and RDO lists come from eBIRForms' own data files; a cached copy is used where it is not installed.
  if (ebirRef.v) return ebirRef.v;
  let ref = null;
  try {
    const un = (x) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const atcTxt = fs.readFileSync(path.join(EBIR_DIR, 'xml', 'atcCodes.xml'), 'utf8'), rdoTxt = fs.readFileSync(path.join(EBIR_DIR, 'xml', 'rdo.xml'), 'utf8');
    const seen = new Set(), atc = [];
    for (const m of atcTxt.matchAll(/<div>atc(\d+):(.*?)atc\1:<\/div>/gs)) {
      const c = un(m[2]).split('~');
      if (c[c.length - 1] !== '1601EQ' || seen.has(c[0]) || !(Number(c[2]) > 0)) continue;
      seen.add(c[0]); atc.push({ code: c[0], rate: Number(c[2]), desc: c[1].replace(/\s+/g, ' ').trim() });
    }
    const rdo = [...rdoTxt.matchAll(/<div>rdo(\d+):(.*?)rdo\1:<\/div>/gs)].map((m) => m[2].split('~')[0]);
    if (atc.length && rdo.length) { ref = { atc, rdo, source: 'eBIRForms' }; fs.writeFileSync(EBIR_CACHE, JSON.stringify(ref)); }
  } catch { /* not installed here */ }
  // No eBIRForms here (a cloud server): use the copy cached in the data folder, else the copy shipped with the app.
  for (const file of [EBIR_CACHE, path.join(__dirname, 'ebir-ref.json')]) {
    if (ref) break;
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(j.atc) && Array.isArray(j.rdo) && j.atc.length) ref = { atc: j.atc, rdo: j.rdo, source: 'cache' }; } catch { /* try the next one */ }
  }
  if (!ref) ref = { atc: [], rdo: [], source: 'none' };
  return (ebirRef.v = ref);
}
function ebirStatus() {
  const exe = path.join(EBIR_DIR, 'BIRForms.exe');
  if (!fs.existsSync(exe)) return { installed: false };
  const list = (dir) => { try { return fs.readdirSync(path.join(EBIR_DIR, dir), { withFileTypes: true }).filter((f) => f.isFile() && !/^(readme\.txt|\.gitkeep)$/i.test(f.name)).map((f) => ({ name: f.name, modified: fs.statSync(path.join(EBIR_DIR, dir, f.name)).mtime.toISOString() })).sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 200); } catch { return []; } };
  let version = '';
  try { version = (fs.readFileSync(path.join(EBIR_DIR, 'Release Notes.txt'), 'utf8').match(/^v(\d[\d.]+)/m) || [])[1] || ''; } catch { /* no notes */ }
  return { installed: true, version, profiles: list('profile'), saved: list('savefile') };
}
const isLocal = (req) => !isPublic(req) && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') && !req.headers['x-forwarded-for'];
route('GET', '/api/ebir', ({ req }) => {
  const ref = ebirRef(), local = isLocal(req);
  return Object.assign({ atc: ref.atc, rdo: ref.rdo, source: ref.source, local }, local ? ebirStatus() : { installed: null });
});
route('POST', '/api/ebir/open', ({ req }) => {
  // Only for someone sitting at this computer: it starts a desktop program on the machine running KwentaKo.
  if (!isLocal(req)) throw new HttpError(403, 'eBIRForms can only be opened from the computer where it is installed');
  const exe = path.join(EBIR_DIR, 'BIRForms.exe');
  if (!fs.existsSync(exe)) bad('eBIRForms is not installed on this computer');
  require('node:child_process').spawn(exe, [], { cwd: EBIR_DIR, detached: true, stdio: 'ignore' }).unref();
});

/* ---------- filing center: form worksheets + BIR DAT files ---------- */
// Layout sources: SAWT = RMC 3-2006 Annex A (BIR). RELIEF sales/purchases = BIR RELIEF module layout (RMC 24-2002).
// QAP = Alphalist Data Entry module layout, written from memory: validate before submitting.
const dtxt = (v, max) => String(v || '').toUpperCase().replace(/&/g, ' AND ').replace(/["',]/g, ' ').replace(/[^\x20-\x7E\u00D1]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const dq = (v) => '"' + v + '"';
const datc = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10); // older rows were saved before ATCs were checked
const damt = (c) => (c / 100).toFixed(2);
const dz = (c) => (c ? damt(c) : '0');
function tinParts(t) {
  const d = String(t || '').replace(/\D/g, '');
  return { tin: d.slice(0, 9), branch: d.slice(9, 13).padEnd(4, '0'), ok: d.length >= 9 && d.slice(0, 9) !== '000000000' };
}
const addr2 = (a) => { const x = dtxt(a, 60); return [x.slice(0, 30).trim(), x.slice(30).trim()]; };
const rdo3 = (r) => String(r || '').replace(/\D/g, '').padStart(3, '0').slice(-3);
const monthRange = (y, m) => ({ from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`, mdY: `${pad(m)}/${pad(new Date(y, m, 0).getDate())}/${y}`, mY: `${pad(m)}/${y}`, mm: pad(m) });
const datFile = (name, kind, lines, records, warnings, verified) => ({ name, kind, content: lines.join('\r\n') + '\r\n', records, warnings, verified });

function reliefFile(c, y, m, kind) {
  const r = monthRange(y, m), own = tinParts(c.tin), warn = [];
  const sale = kind === 'S';
  const rows = all(sale
    ? `SELECT k.name,k.tin,k.address, SUM(CASE WHEN s.vat_class IN ('exempt','nonvat') THEN s.net ELSE 0 END) ex, SUM(CASE WHEN s.vat_class='zero' THEN s.net ELSE 0 END) zr,
        SUM(CASE WHEN s.vat_class='vatable' THEN s.net ELSE 0 END) tx, SUM(s.vat) vat FROM sales s LEFT JOIN contacts k ON k.id=s.contact_id WHERE s.client_id=? AND s.date BETWEEN ? AND ? GROUP BY k.id ORDER BY k.name`
    : `SELECT k.name,k.tin,k.address, SUM(CASE WHEN p.vat_class IN ('exempt','nonvat') THEN p.net ELSE 0 END) ex, SUM(CASE WHEN p.vat_class='zero' THEN p.net ELSE 0 END) zr,
        SUM(CASE WHEN p.vat_class='vatable' AND p.category='services' THEN p.net ELSE 0 END) sv, SUM(CASE WHEN p.vat_class='vatable' AND p.category='capital' THEN p.net ELSE 0 END) cg,
        SUM(CASE WHEN p.vat_class='vatable' AND p.category NOT IN ('services','capital') THEN p.net ELSE 0 END) gd, SUM(p.input_vat) vat FROM purchases p LEFT JOIN contacts k ON k.id=p.contact_id WHERE p.client_id=? AND p.date BETWEEN ? AND ? GROUP BY k.id ORDER BY k.name`, c.id, r.from, r.to);
  if (!rows.length) return null;
  const cols = sale ? ['ex', 'zr', 'tx', 'vat'] : ['ex', 'zr', 'sv', 'cg', 'gd', 'vat'];
  const tot = Object.fromEntries(cols.map((k) => [k, rows.reduce((a, x) => a + x[k], 0)]));
  const [a1, a2] = addr2(c.address);
  const head = ['H', kind, dq(own.tin), dq(dtxt(c.name, 50)), dq(''), dq(''), dq(''), dq(dtxt(c.trade_name || c.name, 50)), dq(a1), dq(a2), ...cols.map((k) => damt(tot[k]))];
  if (!sale) head.push(damt(tot.vat), '0.00'); // creditable, non-creditable input tax
  head.push(rdo3(c.rdo), r.mdY, '12');
  const lines = [head.join(',')];
  for (const x of rows) {
    const t = tinParts(x.tin), [b1, b2] = addr2(x.address), nm = dtxt(x.name, 50);
    const who = nm || 'NO NAME';
    if (!nm) warn.push(`${r.mY}: a ${sale ? 'sale' : 'purchase'} has no ${sale ? 'customer' : 'supplier'} name`);
    if (!t.ok) warn.push(`${r.mY}: ${who} has no valid TIN${sale ? ' (allowed for sales, but check)' : ' (required for purchases)'}`);
    if (!sale && !b1) warn.push(`${r.mY}: ${who} has no address (required for purchases)`);
    const o = (v) => (v ? dq(v) : '');
    lines.push(['D', kind, t.ok ? dq(t.tin) : '', o(who), '', '', '', o(b1), o(b2), ...cols.map((k) => dz(x[k])), own.tin, r.mdY].join(','));
  }
  return datFile(`${own.tin}${kind}${r.mm}${y}.DAT`, sale ? 'RELIEF - Summary List of Sales' : 'RELIEF - Summary List of Purchases', lines, rows.length, warn, true);
}
function qapFile(c, y, m) {
  const r = monthRange(y, m), own = tinParts(c.tin), warn = [];
  const rows = all(`SELECT k.name,k.tin,p.atc,p.ewt_rate rate, SUM(p.net) base, SUM(p.ewt) tax FROM purchases p LEFT JOIN contacts k ON k.id=p.contact_id
    WHERE p.client_id=? AND p.date BETWEEN ? AND ? AND p.ewt>0 GROUP BY k.id,p.atc,p.ewt_rate ORDER BY k.name`, c.id, r.from, r.to);
  if (!rows.length) return null;
  const lines = [['HQAP', 'H1601EQ', own.tin, own.branch, dq(dtxt(c.name, 50)), r.mY, rdo3(c.rdo)].join(',')];
  rows.forEach((x, i) => {
    const t = tinParts(x.tin);
    if (!t.ok) warn.push(`${r.mY}: payee ${x.name || '(no name)'} has no valid TIN`);
    lines.push(['D1', '1601EQ', i + 1, t.tin, t.branch, dq(dtxt(x.name, 50)), '', '', '', r.mY, datc(x.atc), Number(x.rate).toFixed(2), damt(x.base), damt(x.tax)].join(','));
  });
  lines.push(['C1', '1601EQ', own.tin, own.branch, r.mY, damt(rows.reduce((a, x) => a + x.base, 0)), damt(rows.reduce((a, x) => a + x.tax, 0))].join(','));
  return datFile(`${own.tin}${own.branch}${r.mm}${y}1601EQ.DAT`, 'QAP - Quarterly Alphalist of Payees (1601-EQ)', lines, rows.length, warn, false);
}
function sawtFile(c, qr, form) {
  const own = tinParts(c.tin), warn = [], endM = qr.q * 3, mY = `${pad(endM)}/${qr.year}`;
  const rows = all(`SELECT k.name,k.tin,s.cwt_atc atc, SUM(s.net) base, SUM(s.cwt) tax FROM sales s LEFT JOIN contacts k ON k.id=s.contact_id
    WHERE s.client_id=? AND s.date BETWEEN ? AND ? AND s.cwt>0 GROUP BY k.id,s.cwt_atc ORDER BY k.name`, c.id, qr.from, qr.to);
  if (!rows.length) return null;
  const lines = [['HSAWT', 'H' + form, own.tin, own.branch, dq(dtxt(c.name, 50)), dq(''), dq(''), dq(''), mY, rdo3(c.rdo)].join(',')];
  rows.forEach((x, i) => {
    const t = tinParts(x.tin);
    if (!t.ok) warn.push(`Withholding agent ${x.name || '(no name)'} has no valid TIN`);
    if (!x.atc) warn.push(`${x.name || '(no name)'}: no ATC recorded on the sale. Enter the ATC printed on the 2307.`);
    const rate = x.base ? (x.tax / x.base) * 100 : 0;
    lines.push(['DSAWT', 'D' + form, i + 1, t.tin, t.branch, dq(dtxt(x.name, 50)), '', '', '', mY, '', datc(x.atc), rate.toFixed(2), damt(x.base), damt(x.tax)].join(','));
  });
  lines.push(['CSAWT', 'C' + form, own.tin, own.branch, mY, damt(rows.reduce((a, x) => a + x.base, 0)), damt(rows.reduce((a, x) => a + x.tax, 0))].join(','));
  return datFile(`${own.tin}${own.branch}${pad(endM)}${qr.year}${form}.DAT`, `SAWT - Summary Alphalist of Withholding Taxes (${form})`, lines, rows.length, warn, true);
}
function vatFigures(c, r) {
  const s = Object.fromEntries(all('SELECT vat_class k, SUM(net) net, SUM(vat) vat FROM sales WHERE client_id=? AND date BETWEEN ? AND ? GROUP BY vat_class', c.id, r.from, r.to).map((x) => [x.k, x]));
  const p = Object.fromEntries(all("SELECT category k, SUM(net) net, SUM(input_vat) vat FROM purchases WHERE client_id=? AND date BETWEEN ? AND ? AND input_vat>0 GROUP BY category", c.id, r.from, r.to).map((x) => [x.k, x]));
  const g = (o, k, f) => P((o[k] || {})[f]);
  const out = g(s, 'vatable', 'vat'), inp = Tax.r2(['goods', 'services', 'capital'].reduce((a, k) => a + g(p, k, 'vat'), 0));
  return { s, p, g, out, inp, other: P(get('SELECT COALESCE(SUM(net),0) n FROM purchases WHERE client_id=? AND date BETWEEN ? AND ? AND input_vat=0', c.id, r.from, r.to).n) };
}
route('GET', '/api/c/:cid/filing', ({ client: c, firm, query }) => {
  if (intl(c)) bad('The Filing Center covers Philippine BIR returns only');
  const r = quarterRange(query.year, query.q), y = r.year, q = r.q, period = `${y} Q${q}`;
  seeYear(c, y);
  const filing = (form, per) => get('SELECT id,form,period,due_date,status,filed_date,ref_no,amount FROM filings WHERE client_id=? AND form=? AND period=?', c.id, form, per) || null;
  const own = tinParts(c.tin), checks = [], sheets = [];
  if (!own.ok) checks.push('The client has no valid TIN (9 digits, plus an optional 3 to 5 digit branch code). DAT files cannot be accepted without it.');
  if (!String(c.rdo || '').trim()) checks.push('The client has no RDO code. It is required in the DAT file headers.');
  else if (ebirRef().rdo.length && !ebirRef().rdo.includes(rdo3(c.rdo))) checks.push(`RDO code ${rdo3(c.rdo)} is not in the BIR list of RDOs used by eBIRForms. Check the client profile.`);
  if (!String(c.address || '').trim()) checks.push('The client has no registered address. It is required in the RELIEF file header.');
  const ebir = (form) => [`Open eBIRForms (or eFPS) and choose BIR Form ${form}.`, 'Enter the taxpayer details and the period, then copy the figures from this worksheet into the matching fields.', 'Validate, then Submit / Final Copy. Keep the email confirmation from the BIR.', 'Pay any amount due through an authorized agent bank, GCash, Maya or other BIR e-payment channel.', 'Come back here and mark the return as filed with the reference number.'];

  if (c.tax_type === 'vat') {
    let carry = 0;
    for (let i = 1; i < q; i++) { const v = vatFigures(c, quarterRange(y, i)); carry = Math.max(0, Tax.r2(carry + v.inp - v.out)); }
    const v = vatFigures(c, r), net = Tax.r2(v.out - v.inp - carry);
    sheets.push({ form: '2550Q', title: 'Quarterly Value-Added Tax Return', period, filing: filing('2550Q', period), how: ebir('2550Q'), lines: [
      ['Sales and output tax', null, 2], ['VATable sales (net of VAT)', v.g(v.s, 'vatable', 'net')], ['Output tax on VATable sales', v.out], ['Zero-rated sales', v.g(v.s, 'zero', 'net')], ['Exempt sales', v.g(v.s, 'exempt', 'net')],
      ['Total sales', Tax.r2(v.g(v.s, 'vatable', 'net') + v.g(v.s, 'zero', 'net') + v.g(v.s, 'exempt', 'net')), 1], ['Total output tax due', v.out, 1],
      ['Purchases and input tax', null, 2], ['Input tax carried over from previous quarter', carry], ['Purchases of capital goods (net)', v.g(v.p, 'capital', 'net')], ['Input tax on capital goods', v.g(v.p, 'capital', 'vat')],
      ['Domestic purchases of goods other than capital goods (net)', v.g(v.p, 'goods', 'net')], ['Input tax on goods other than capital goods', v.g(v.p, 'goods', 'vat')],
      ['Domestic purchases of services (net)', v.g(v.p, 'services', 'net')], ['Input tax on services', v.g(v.p, 'services', 'vat')], ['Purchases not qualified for input tax', v.other],
      ['Total current input tax', v.inp, 1], ['Total available input tax', Tax.r2(v.inp + carry), 1],
      ['Tax payable', null, 2], [net >= 0 ? 'Net VAT payable' : 'Excess input tax (carry over to next quarter)', Math.abs(net), 1]],
      notes: ['The carried-over input tax is computed from earlier quarters of this year only. Add any excess input tax brought in from last year.', 'Deduct creditable VAT withheld (BIR Form 2307 from government payors) and advance VAT payments, if any.', 'Attach the Summary List of Sales and Purchases (RELIEF DAT files below).'] });
  }
  if (c.tax_type === 'nonvat') {
    const gross = P(get('SELECT COALESCE(SUM(gross),0) g FROM sales WHERE client_id=? AND date BETWEEN ? AND ?', c.id, r.from, r.to).g);
    sheets.push({ form: '2551Q', title: 'Quarterly Percentage Tax Return', period, filing: filing('2551Q', period), how: ebir('2551Q'), lines: [
      ['ATC', 'PT010'], ['Taxable amount (gross sales / receipts)', gross], ['Tax rate', '3%'], ['Percentage tax due', Tax.percentageTax(gross), 1]],
      notes: ['Deduct creditable percentage tax withheld (BIR Form 2307), if any.'] });
  }
  {
    const it = incomeTaxFromBooks(c, y, q), x = it.result, i = it.input, ind = c.entity_type === 'individual';
    let prior = 0;
    if (q > 1) { const pv = incomeTaxFromBooks(c, y, q - 1).result; prior = Math.max(0, pv.payable); }
    const form = ind ? (q === 4 ? (c.tax_type === '8pct' || c.deduction === 'osd' ? '1701A' : '1701') : '1701Q') : (q === 4 ? '1702-RT' : '1702Q');
    const lines = [['Cumulative from ' + it.range.ytdFrom + ' to ' + it.range.to, null, 2], ['Sales / revenues / receipts', i.sales]];
    if (ind && x.method === '8pct') lines.push(['Add: non-operating income', i.otherIncome], ['Less: allowable reduction (P250,000, not for mixed-income earners)', Tax.r2(i.sales + i.otherIncome - x.base)], ['Taxable income', x.base, 1], ['Tax due (8%)', x.taxDue, 1]);
    else if (ind) lines.push(['Less: cost of sales / services', x.method === 'osd' ? 0 : i.cogs], ['Gross income from operation', Tax.r2(i.sales - (x.method === 'osd' ? 0 : i.cogs))], [x.method === 'osd' ? 'Less: Optional Standard Deduction (40% of sales)' : 'Less: allowable itemized deductions', x.method === 'osd' ? x.deduction : i.expenses],
      ['Add: other non-operating income', i.otherIncome], ['Taxable income to date', x.taxableIncome, 1], ['Tax due (graduated rates)', x.taxDue, 1]);
    else lines.push(['Less: cost of sales / services', i.cogs], ['Add: other taxable income', i.otherIncome], ['Gross income', x.grossIncome, 1], [x.method === 'osd' ? 'Less: Optional Standard Deduction (40% of gross income)' : 'Less: allowable deductions', x.deduction], ['Net taxable income', x.taxableIncome, 1],
      [`Regular corporate income tax (${x.rate * 100}%)`, x.rcit], ['Minimum corporate income tax (2%)', x.mcit], [`Income tax due (${x.basis})`, x.taxDue, 1]);
    lines.push(['Tax credits and payments', null, 2], ['Creditable tax withheld per BIR Form 2307 (cumulative)', x.credits], ['Income tax paid in previous quarters (computed)', prior], [x.payable - prior >= 0 ? 'Tax payable for this return' : 'Overpayment', Math.abs(Tax.r2(x.payable - prior)), 1]);
    sheets.push({ form, title: (q === 4 ? 'Annual' : 'Quarterly') + ' Income Tax Return', period: q === 4 ? `${y} Annual` : period, filing: filing(form, q === 4 ? `${y} Annual` : period), how: ebir(form), lines,
      notes: ['"Paid in previous quarters" assumes each earlier return was paid as computed here. Replace it with the actual payments.', 'Attach the SAWT (DAT file below) and the 2307 certificates when claiming tax credits.', ...(q === 4 ? ['Annual return: also attach the financial statements. Review deductions and reconciling items before filing.'] : []), ...x.notes] });
  }
  const ewtRows = all('SELECT atc, ewt_rate rate, CAST(substr(date,6,2) AS INTEGER) m, SUM(net) base, SUM(ewt) ewt FROM purchases WHERE client_id=? AND date BETWEEN ? AND ? AND ewt>0 GROUP BY atc, ewt_rate, m', c.id, r.from, r.to);
  if (c.withholds_ewt || ewtRows.length) {
    const m1 = (q - 1) * 3 + 1, byM = [0, 1, 2].map((k) => P(ewtRows.filter((x) => x.m === m1 + k).reduce((a, x) => a + x.ewt, 0)));
    const atc = {};
    for (const x of ewtRows) { const k = x.atc + '|' + x.rate; atc[k] = atc[k] || { atc: x.atc, rate: x.rate, base: 0, ewt: 0 }; atc[k].base += x.base; atc[k].ewt += x.ewt; }
    const total = Tax.r2(byM[0] + byM[1] + byM[2]), M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    [0, 1].forEach((k) => sheets.push({ form: '0619-E', title: 'Monthly Remittance of Expanded Withholding Tax', period: `${y} ${M[m1 - 1 + k]}`, filing: filing('0619-E', `${y} ${M[m1 - 1 + k]}`), how: ebir('0619-E'),
      lines: [['Amount of remittance (tax withheld for the month)', byM[k], 1]], notes: [] }));
    sheets.push({ form: '1601-EQ', title: 'Quarterly Remittance Return of Expanded Withholding Tax', period, filing: filing('1601-EQ', period), how: ebir('1601-EQ'), lines: [
      ['Tax withheld by ATC', null, 2], ...Object.values(atc).flatMap((a) => [[`${a.atc} · tax base`, P(a.base)], [`${a.atc} · tax withheld (${a.rate}%)`, P(a.ewt)]]),
      ['Total taxes withheld for the quarter', total, 1], ['Remittances', null, 2], ['Remitted with 0619-E, 1st month', byM[0]], ['Remitted with 0619-E, 2nd month', byM[1]], ['Tax still due (3rd month)', byM[2], 1]],
      notes: ['Attach the Quarterly Alphalist of Payees (QAP DAT files below).', 'Issue BIR Form 2307 to each payee: BIR Tax page, EWT tab.'] });
  }
  {
    const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], missing = [];
    for (let k = 0; k < 3; k++) {
      const m = (q - 1) * 3 + 1 + k, per = `${y} ${MN[m - 1]}`, w = comp1601c(c.id, `${y}-${pad(m)}`);
      if (!w) { if (c.has_employees) missing.push(per); continue; }
      const nontax = Tax.r2(P(w.gross) - P(w.taxable));
      sheets.push({ form: '1601-C', title: 'Monthly Remittance Return of Income Taxes Withheld on Compensation', period: per, filing: filing('1601-C', per), how: ebir('1601-C'), lines: [
        ['Total amount of compensation', P(w.gross)], ['Less: non-taxable compensation', null, 2], ['Statutory minimum wage and overtime pay of minimum wage earners', P(w.mwe_pay)],
        ['De minimis and other non-taxable allowances', P(w.allowance)], ['SSS, PhilHealth and Pag-IBIG contributions (employee share)', P(w.ee_taxed)], ['Total non-taxable compensation', nontax, 1],
        ['Taxable compensation', P(w.taxable), 1], ['Total taxes withheld', P(w.tax), 1]],
        notes: [`From the payroll run of ${per} (${w.n} employee${w.n === 1 ? '' : 's'}). Adjust for 13th month pay and other benefits paid outside the payroll run.`] });
    }
    if (missing.length) checks.push(`No payroll run is recorded for ${missing.join(', ')}, so 1601-C is not prepared for ${missing.length === 1 ? 'that month' : 'those months'}. Run payroll on the Payroll page (Pro), or use the Payroll calculator.`);
  }

  let files = [], locked = false;
  if (!planOf(firm).features.includes('export')) locked = true;
  else {
    const months = [0, 1, 2].map((k) => (q - 1) * 3 + 1 + k);
    if (c.tax_type === 'vat') for (const m of months) files.push(reliefFile(c, y, m, 'S'), reliefFile(c, y, m, 'P'));
    for (const m of months) files.push(qapFile(c, y, m));
    const ind = c.entity_type === 'individual';
    files.push(sawtFile(c, r, ind ? (q === 4 ? '1701' : '1701Q') : (q === 4 ? '1702' : '1702Q')));
    files = files.filter(Boolean);
  }
  return { range: r, checks, sheets, files, locked };
});

/* ---------- compliance ---------- */
route('GET', '/api/c/:cid/filings', ({ client, query }) => {
  const y = yearOf(query.year);
  if (y >= 2020 && y <= 2100) seeYear(client, y);
  return all('SELECT * FROM filings WHERE client_id=? AND period LIKE ? ORDER BY due_date, form', client.id, y + '%').map((f) => Object.assign(f, { amount: f.amount == null ? null : P(f.amount) }));
});
route('PUT', '/api/c/:cid/filings/:id', ({ client, body, params }) => {
  const f = get('SELECT * FROM filings WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!f) throw new HttpError(404, 'Filing not found');
  // Only what the form sent is changed: the Filing Center form has no notes box and must not wipe the notes.
  const filed = body.status === undefined ? f.status === 'filed' : body.status === 'filed';
  run('UPDATE filings SET status=?, filed_date=?, amount=?, ref_no=?, notes=? WHERE id=?', filed ? 'filed' : 'pending',
    filed ? (isDate(body.filed_date) ? body.filed_date : f.filed_date || today()) : null,
    body.amount === undefined ? f.amount : body.amount === '' || body.amount == null ? null : toC(body.amount),
    body.ref_no === undefined ? f.ref_no : str(body.ref_no, 60), body.notes === undefined ? f.notes : str(body.notes, 500), f.id);
});
route('GET', '/api/deadlines', ({ firm }) => {
  ensureFilings(firm.id);
  return all(`SELECT f.*, c.name client FROM filings f JOIN clients c ON c.id=f.client_id WHERE c.firm_id=? AND f.status='pending' AND f.due_date<=? ORDER BY f.due_date, c.name LIMIT 300`,
    firm.id, ymd(new Date(Date.now() + 60 * 864e5)));
});

/* ---------- billing ---------- */
route('GET', '/api/billing', ({ firm }) => ({
  plans: PLANS, terms: TERMS, gcash: { number: setting('gcash_number'), name: setting('gcash_name'), note: setting('pay_note') },
  ganap: ganapReady() ? { online: true } : null,
  payments: all('SELECT * FROM billing WHERE firm_id=? ORDER BY id DESC LIMIT 30', firm.id).map((b) => Object.assign(b, { amount: P(b.amount) })),
}));
route('POST', '/api/billing/pay', ({ firm, body }) => {
  throttle('billpay:' + firm.id, 5); // a rejected firm cannot flood the owner's queue with new tries
  const plan = PLANS[body.plan], months = Number(body.months);
  if (!plan || !plan.price || !TERMS[months]) bad('Choose a paid plan and a billing term');
  const ref = str(body.ref_no, 60), key = refKey(ref);
  if (key.length < 5) bad('Enter the GCash reference number of your payment');
  if (get("SELECT 1 FROM billing WHERE firm_id=? AND status='pending'", firm.id)) bad('You already have a payment waiting for confirmation');
  if (refCount(key)) bad('That reference number is already on another payment. Check the number on your receipt; if it is right, contact support.');
  run('INSERT INTO billing(id,firm_id,plan,months,amount,ref_no,created_at) VALUES(?,?,?,?,?,?,?)', nextId('billing'), firm.id, body.plan, months, plan.price * TERMS[months] * 100, ref, now());
}, { admin: true });
// One payment buys one plan term. References are compared without spaces, dashes or letter case.
const refKey = (s) => String(s || '').replace(/[^0-9a-z]/gi, '').toUpperCase();
function refCount(key, exceptBillingId = 0) { // payments that already carry this reference: waiting, approved, archived, or received through Ganap
  return all("SELECT ref_no FROM billing WHERE status IN ('pending','approved') AND id<>?", exceptBillingId).filter((b) => refKey(b.ref_no) === key).length
    + all('SELECT ref_no FROM billing_archive').filter((b) => refKey(b.ref_no) === key).length + all('SELECT ref FROM ganap_events').filter((e) => refKey(e.ref) === key).length;
}
// Approved payments of firms that later deleted their account. The operator's own income records must outlive the customer's data.
db.exec('CREATE TABLE IF NOT EXISTS billing_archive(id INTEGER PRIMARY KEY, firm_name TEXT, plan TEXT NOT NULL, months INTEGER NOT NULL, amount INTEGER NOT NULL, ref_no TEXT, note TEXT, created_at TEXT, decided_at TEXT, deleted_at TEXT NOT NULL)');

/* ---------- platform owner ---------- */
// A line in a firm's own Activity Log for something the platform did to it (a plan change, a password reset by support).
const auditFirm = (firmId, action) => { try { run('INSERT INTO audit(firm_id,user_id,user_name,client_id,action,at) VALUES(?,?,?,?,?,?)', firmId, null, 'KwentaKo', null, String(action).slice(0, 200), now()); } catch (e) { console.error('audit', e.message); } };
function activate(firmId, plan, months) {
  const f = get('SELECT * FROM firms WHERE id=?', firmId), t = today();
  const live = f.plan !== 'free' && !!PLANS[f.plan] && !!f.plan_expires && f.plan_expires >= t; // a paid plan that has not run out
  let start = new Date();
  if (live && f.plan === plan) start = new Date(f.plan_expires + 'T00:00:00');       // same plan: the new term is added to the end
  else if (live) {                                                                  // another plan: the unused days keep their value
    const daysLeft = Math.round((new Date(f.plan_expires + 'T00:00:00') - new Date(t + 'T00:00:00')) / 864e5);
    start.setDate(start.getDate() + Math.ceil(daysLeft * PLANS[f.plan].price / PLANS[plan].price));
  }
  start.setMonth(start.getMonth() + months);
  run('UPDATE firms SET plan=?, plan_expires=? WHERE id=?', plan, ymd(start), firmId);
  auditFirm(firmId, `Plan is now ${PLANS[plan].name}, active until ${ymd(start)} (payment confirmed for ${months} month${months === 1 ? '' : 's'})`);
}
// Leads: everyone who signed up, with what they told us and whether they agreed to receive offers. Owner only.
route('GET', '/api/owner/leads', ({ user, query }) => {
  const rows = all(`SELECT u.id, u.name, u.email, u.phone, u.position, u.role, u.created_at, u.marketing, u.marketing_at, u.source, f.id firm_id, f.name firm, f.address, f.plan, f.plan_expires,
      (SELECT COUNT(*) FROM clients c WHERE c.firm_id=f.id) clients, COALESCE((SELECT MAX(a.at) FROM audit a WHERE a.user_id=u.id), u.created_at) last_seen
    FROM users u JOIN firms f ON f.id=u.firm_id WHERE u.is_owner=0 ORDER BY u.id DESC`)
    .map((r) => Object.assign(r, { plan: planOf(r).key, marketing: !!r.marketing, plan_expires: undefined }));
  if (query.download === '1') audit(user, null, `Downloaded the leads list (${rows.length} people)`);
  return { rows, sources: LEAD_SOURCES };
}, { owner: true });
route('GET', '/api/owner', () => {
  const seen = new Map(); // how many payments carry each reference, so a repeat stands out before it is approved
  for (const b of all('SELECT ref_no FROM billing').concat(all('SELECT ref_no FROM billing_archive'), all('SELECT ref ref_no FROM ganap_events'))) { const k = refKey(b.ref_no); seen.set(k, (seen.get(k) || 0) + 1); }
  const pay = (b) => Object.assign(b, { amount: P(b.amount), repeat: b.note && b.note.startsWith('Ganap') ? false : seen.get(refKey(b.ref_no)) > 1 });
  return {
    settings: { gcash_number: setting('gcash_number'), gcash_name: setting('gcash_name'), pay_note: setting('pay_note'), ganap_project: ganapProject(), legal_name: legal('legal_name'), legal_address: legal('legal_address'), legal_email: legal('legal_email'), legal_dpo: legal('legal_dpo') },
    ganap: { secret_set: !!ganapSecret(), events: all("SELECT * FROM ganap_events WHERE status IN ('unmatched','ignored') ORDER BY created_at DESC LIMIT 50").map((e) => Object.assign(e, { amount: P(e.amount) })) },
    firms: all(`SELECT f.*, (SELECT COUNT(*) FROM users u WHERE u.firm_id=f.id) users, (SELECT COUNT(*) FROM clients c WHERE c.firm_id=f.id) clients,
      u.email, u.name contact, u.phone, u.position FROM firms f LEFT JOIN users u ON u.id=(SELECT MIN(id) FROM users WHERE firm_id=f.id) ORDER BY f.id DESC`).map((f) => Object.assign(f, { active_plan: planOf(f).key })),
    // every payment that waits for a decision (oldest first, never cut off), then the newest 100 decided ones
    payments: all("SELECT b.*, f.name firm, f.plan firm_plan, f.plan_expires firm_expires FROM billing b JOIN firms f ON f.id=b.firm_id WHERE b.status='pending' ORDER BY b.id LIMIT 2000")
      .concat(all("SELECT b.*, f.name firm FROM billing b JOIN firms f ON f.id=b.firm_id WHERE b.status<>'pending' ORDER BY b.id DESC LIMIT 100")).map(pay),
    archived: all('SELECT * FROM billing_archive ORDER BY id DESC LIMIT 100').map((b) => Object.assign(b, { amount: P(b.amount) })), // paid by firms that have since deleted their account
    revenue: P(get("SELECT COALESCE(SUM(amount),0) s FROM billing WHERE status='approved'").s + get('SELECT COALESCE(SUM(amount),0) s FROM billing_archive').s),
    pending_count: get("SELECT COUNT(*) n FROM billing WHERE status='pending'").n,
    vouchers: all('SELECT id, code, plan, months, note, expires, created_at, used_at, firm_name, disabled FROM vouchers ORDER BY id DESC LIMIT 300').map((v) => Object.assign(v, { state: voucherState(v) })),
  };
}, { owner: true });
route('POST', '/api/owner/payments/:id', ({ params, body }) => tx(() => {
  const b = get("SELECT * FROM billing WHERE id=? AND status='pending'", Number(params.id));
  if (!b) bad('Payment is not pending');
  const ok = body.action === 'approve';
  if (ok && refCount(refKey(b.ref_no), b.id)) bad('Another payment, waiting or already approved, carries the same reference number. Reject the repeat; one payment buys one term.');
  run('UPDATE billing SET status=?, note=?, decided_at=? WHERE id=?', ok ? 'approved' : 'rejected', str(body.note), now(), b.id);
  if (ok) activate(b.firm_id, b.plan, b.months);
}), { owner: true });
route('GET', '/api/owner/firms/:id/people', ({ params }) => all('SELECT id,name,email,phone,position,role,created_at FROM users WHERE firm_id=? ORDER BY id', Number(params.id)), { owner: true });
route('PUT', '/api/owner/firms/:id', ({ params, body }) => {
  if (!PLANS[body.plan]) bad('Invalid plan');
  const f = get('SELECT id FROM firms WHERE id=?', Number(params.id));
  if (!f) throw new HttpError(404, 'Firm not found');
  const until = body.plan === 'free' ? null : needDate(body.plan_expires);
  run('UPDATE firms SET plan=?, plan_expires=? WHERE id=?', body.plan, until, f.id);
  auditFirm(f.id, until ? `KwentaKo set the plan to ${PLANS[body.plan].name}, active until ${until}` : 'KwentaKo set the plan to Free'); // the firm sees it in its own log
}, { owner: true });
route('PUT', '/api/owner/settings', ({ body }) => {
  if (str(body.ganap_secret, 200)) run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'ganap_secret', str(body.ganap_secret, 200));
  if (body.ganap_project !== undefined) {
    body.ganap_project = String(body.ganap_project).trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(body.ganap_project)) bad('The Ganap project UUID looks like 36a183d7-8889-4bc9-8491-4b660f5e54bc (on the project page in Ganap)');
  }
  for (const k of ['gcash_number', 'gcash_name', 'pay_note', 'ganap_project', 'legal_name', 'legal_address', 'legal_email', 'legal_dpo']) if (body[k] !== undefined) run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, str(body[k], 300));
}, { owner: true });

/* ---------- Pro: CSV import of sales and purchases ---------- */
function importDate(v) {
  const s = String(v ?? '').trim();
  if (isDate(s)) return s;
  const m = /^([0-9]{1,2})[/-]([0-9]{1,2})[/-]([0-9]{4})$/.exec(s); // MM/DD/YYYY, the usual Excel format here
  if (m) { const d = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; if (isDate(d)) return d; }
  bad(`Date "${s}" must be YYYY-MM-DD or MM/DD/YYYY`);
}
function importNum(v) {
  const s = String(v ?? '').replace(/[₱,%\s]/g, '');
  if (s === '') return 0;
  const n = Number(s);
  if (!Number.isFinite(n)) bad(`"${v}" is not a number`);
  return n;
}
// A cell that is not understood stops its row. Guessing would post the wrong tax without anyone noticing.
const IMP_TERMS = { cash: 'cash', paid: 'cash', credit: 'credit', 'on account': 'credit', account: 'credit', charge: 'credit' };
const IMP_VAT = { vatable: 'vatable', vat: 'vatable', zero: 'zero', 'zero rated': 'zero', exempt: 'exempt', 'vat exempt': 'exempt', nonvat: 'nonvat', 'non vat': 'nonvat' };
const IMP_YES = { y: true, yes: true, true: true, 1: true, inclusive: true, n: false, no: false, false: false, 0: false, exclusive: false };
const IMP_CAT = { goods: 'goods', services: 'services', service: 'services', capital: 'capital', 'capital goods': 'capital' };
function importPick(v, map, column, use, def) {
  const s = String(v ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (s === '') return def;
  if (!Object.prototype.hasOwnProperty.call(map, s)) bad(`${column} "${String(v).trim().slice(0, 30)}" is not understood. Use ${use}, or leave it blank.`);
  return map[s];
}
function importRow(client, kind, r, uid) {
  const cid = client.id, code = String(r.account_code ?? '').trim();
  let acct = null;
  if (code) { acct = get('SELECT * FROM accounts WHERE client_id=? AND code=?', cid, code); if (!acct) bad(`No account with code ${code} in the chart of accounts`); }
  const vatClass = importPick(r.vat_class, IMP_VAT, 'vat_class', kind === 'sales' ? 'vatable, zero or exempt' : 'vatable, zero, exempt or nonvat');
  const base = { date: importDate(r.date), description: r.description, amount: importNum(r.amount), inclusive: importPick(r.vat_inclusive, IMP_YES, 'vat_inclusive', 'yes or no', true),
    terms: importPick(r.terms, IMP_TERMS, 'terms', 'cash or credit', 'cash'), account_id: acct ? acct.id : undefined, vat_class: vatClass };
  if (kind === 'sales') {
    if (acct && acct.type !== 'income') bad(`Account ${code} is not an income account`);
    if (client.tax_type === 'vat' && vatClass === 'nonvat') bad('vat_class "nonvat" does not apply to the sales of a VAT-registered client. Use vatable, zero or exempt.');
    if (client.tax_type !== 'vat' && vatClass && vatClass !== 'nonvat') bad(`vat_class "${vatClass}" does not apply: this client is not VAT-registered, so its sales carry no VAT. Leave vat_class blank.`);
    return createSale(client, { ...base, invoice_no: r.invoice_no, contact_name: r.customer, contact_tin: r.customer_tin, cwt_rate: importNum(r.cwt_rate), cwt_atc: r.cwt_atc }, uid);
  }
  if (!acct) bad('account_code is required (an expense or asset account)');
  if (acct.type !== 'expense' && acct.type !== 'asset') bad(`Account ${code} is not an expense or asset account`);
  return createPurchase(client, { ...base, ref_no: r.ref_no, contact_name: r.supplier, contact_tin: r.supplier_tin, category: importPick(r.category, IMP_CAT, 'category', 'goods, services or capital', 'goods'), ewt_rate: importNum(r.ewt_rate), atc: r.atc }, uid);
}
// dry:true checks every row and saves nothing. A real import is all-or-nothing: one bad row stops the whole file.
route('POST', '/api/c/:cid/import', ({ client, firm, body, user, flags }) => {
  flags.noAudit = true; // a check that saves nothing is not a change; a real import writes its own log line below
  needFeature(firm, 'import');
  if (body.kind !== 'sales' && body.kind !== 'purchases') bad('Choose sales or purchases');
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (!rows.length) bad('The file has no rows');
  if (rows.length > 500) bad('Import up to 500 rows at a time');
  // Not an error, but worth a look before importing: a document number that is already in the books, or twice in the file.
  const sale = body.kind === 'sales', warnings = [], inFile = new Set();
  const docKey = (no, who) => str(no, 40).toLowerCase() + (sale ? '' : '|' + str(who, 150).toLowerCase()); // a supplier's OR number is only unique per supplier
  const inBooks = new Set(all(sale ? "SELECT invoice_no no, '' who FROM sales WHERE client_id=? AND COALESCE(invoice_no,'')<>''"
    : "SELECT p.ref_no no, COALESCE(k.name,'') who FROM purchases p LEFT JOIN contacts k ON k.id=p.contact_id WHERE p.client_id=? AND COALESCE(p.ref_no,'')<>''", client.id).map((x) => docKey(x.no, x.who)));
  rows.forEach((r, i) => {
    const no = str(r && (sale ? r.invoice_no : r.ref_no), 40); if (!no) return;
    const k = docKey(no, r.supplier);
    if (inBooks.has(k)) warnings.push({ row: i + 2, warning: `${no} is already recorded for this client` }); else if (inFile.has(k)) warnings.push({ row: i + 2, warning: `${no} appears more than once in this file` });
    inFile.add(k);
  });
  const errors = []; let total = 0, valid = 0;
  db.exec('BEGIN');
  try {
    rows.forEach((r, i) => {
      db.exec('SAVEPOINT imp');
      try {
        const id = importRow(client, body.kind, r && typeof r === 'object' ? r : {}, user.id);
        total += get(`SELECT gross FROM ${body.kind} WHERE id=?`, id).gross; valid++;
        db.exec('RELEASE imp');
      } catch (e) {
        db.exec('ROLLBACK TO imp'); db.exec('RELEASE imp');
        if (!(e instanceof HttpError)) throw e;
        errors.push({ row: i + 2, error: e.message }); // +2: row 1 of the file is the header
      }
    });
    const commit = !body.dry && !errors.length;
    db.exec(commit ? 'COMMIT' : 'ROLLBACK');
    if (commit) audit(user, client.id, `Imported ${valid} ${sale ? 'sales' : 'purchase'} row(s) from CSV`);
    return { imported: commit ? valid : 0, valid, rows: rows.length, errors, warnings, total: P(total) };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
});

/* ---------- Pro: bank reconciliation ---------- */
if (!all('PRAGMA table_info(lines)').some((c) => c.name === 'recon_id')) db.exec('ALTER TABLE lines ADD COLUMN recon_id INTEGER');
db.exec('CREATE TABLE IF NOT EXISTS recons(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, account_id INTEGER NOT NULL, stmt_date TEXT NOT NULL, stmt_balance INTEGER NOT NULL, items INTEGER NOT NULL, created_by INTEGER, created_at TEXT NOT NULL)');
function cashAcct(cid, id) {
  const a = id ? ownAcct(cid, id) : get("SELECT * FROM accounts WHERE client_id=? AND system_key='bank'", cid) || get("SELECT * FROM accounts WHERE client_id=? AND subtype='cash' ORDER BY code", cid);
  if (!a || a.subtype !== 'cash') bad('Choose a cash or bank account');
  return a;
}
const clearedBal = (aid) => get('SELECT COALESCE(SUM(debit-credit),0) v FROM lines WHERE account_id=? AND recon_id IS NOT NULL', aid).v;
route('GET', '/api/c/:cid/recon', ({ client, firm, query }) => {
  needFeature(firm, 'bankrec');
  const a = cashAcct(client.id, query.account), date = isDate(query.date) ? query.date : today();
  return {
    accounts: all("SELECT id, code, name FROM accounts WHERE client_id=? AND subtype='cash' AND active=1 ORDER BY code", client.id), account_id: a.id, date,
    book_balance: P(get('SELECT COALESCE(SUM(l.debit-l.credit),0) v FROM lines l JOIN journals j ON j.id=l.journal_id WHERE l.account_id=? AND j.date<=?', a.id, date).v),
    cleared_balance: P(clearedBal(a.id)),
    items: all('SELECT l.id, j.date, j.ref, j.memo, j.book, l.debit, l.credit FROM lines l JOIN journals j ON j.id=l.journal_id WHERE l.account_id=? AND l.recon_id IS NULL AND j.date<=? ORDER BY j.date, l.id', a.id, date)
      .map((l) => Object.assign(l, { debit: P(l.debit), credit: P(l.credit) })),
    history: all('SELECT r.*, u.name by_name FROM recons r LEFT JOIN users u ON u.id=r.created_by AND u.firm_id=? WHERE r.client_id=? AND r.account_id=? ORDER BY r.id DESC LIMIT 12', firm.id, client.id, a.id).map((r) => Object.assign(r, { stmt_balance: P(r.stmt_balance) })),
  };
});
route('POST', '/api/c/:cid/recon', ({ client, firm, body, user }) => tx(() => {
  needFeature(firm, 'bankrec');
  const a = cashAcct(client.id, body.account_id), date = needDate(body.date), stmt = toC(body.stmt_balance);
  // Statements are reconciled in order. An earlier date would be checked against a balance that already holds later entries.
  const last = get('SELECT MAX(stmt_date) d FROM recons WHERE client_id=? AND account_id=?', client.id, a.id).d;
  if (last && date < last) bad(`This account is already reconciled through ${last}. Use a statement date on or after that, or undo that reconciliation first.`);
  const ids = [...new Set((Array.isArray(body.line_ids) ? body.line_ids : []).map(Number).filter(Number.isInteger))];
  let ticked = 0;
  for (const id of ids) {
    const l = get('SELECT l.*, j.date FROM lines l JOIN journals j ON j.id=l.journal_id WHERE l.id=? AND l.account_id=? AND j.client_id=?', id, a.id, client.id);
    if (!l || l.recon_id || l.date > date) bad('One of the ticked entries is no longer available. Reload the page and try again.');
    ticked += l.debit - l.credit;
  }
  const cleared = clearedBal(a.id) + ticked;
  if (cleared !== stmt) bad(`Not reconciled yet: ticked entries give a balance of ${P(cleared).toFixed(2)} but the statement says ${P(stmt).toFixed(2)} (difference ${P(stmt - cleared).toFixed(2)}).`);
  const id = Number(run('INSERT INTO recons(client_id,account_id,stmt_date,stmt_balance,items,created_by,created_at) VALUES(?,?,?,?,?,?,?)', client.id, a.id, date, stmt, ids.length, user.id, now()).lastInsertRowid);
  for (const l of ids) run('UPDATE lines SET recon_id=? WHERE id=?', id, l);
  return { id };
}));
route('DELETE', '/api/c/:cid/recon/:id', ({ client, firm, params }) => tx(() => {
  needFeature(firm, 'bankrec');
  const r = get('SELECT * FROM recons WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!r) throw new HttpError(404, 'Not found');
  if (get('SELECT 1 FROM recons WHERE client_id=? AND account_id=? AND id>?', client.id, r.account_id, r.id)) bad('Undo the most recent reconciliation of this account first.');
  run('UPDATE lines SET recon_id=NULL WHERE recon_id=?', r.id);
  run('DELETE FROM recons WHERE id=?', r.id);
}));

/* ---------- Pro tools: payroll, fixed assets, work tracker, client billing ----------
   Each has a usage cap per plan (PLANS[*].quota). Free gets a small trial; Firm has no cap. */
db.exec(`
CREATE TABLE IF NOT EXISTS employees(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, name TEXT NOT NULL, tin TEXT, position TEXT, monthly_basic INTEGER NOT NULL, allowance INTEGER NOT NULL DEFAULT 0, mwe INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payruns(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, period TEXT NOT NULL, pay_date TEXT NOT NULL, journal_id INTEGER, created_by INTEGER, created_at TEXT NOT NULL, UNIQUE(client_id, period));
CREATE TABLE IF NOT EXISTS payslips(id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES payruns(id) ON DELETE CASCADE, employee_id INTEGER, name TEXT NOT NULL, tin TEXT, position TEXT, mwe INTEGER NOT NULL DEFAULT 0,
  basic INTEGER NOT NULL, overtime INTEGER NOT NULL, allowance INTEGER NOT NULL, absences INTEGER NOT NULL, gross INTEGER NOT NULL, sss_ee INTEGER NOT NULL, ph_ee INTEGER NOT NULL, hdmf_ee INTEGER NOT NULL,
  sss_er INTEGER NOT NULL, ph_er INTEGER NOT NULL, hdmf_er INTEGER NOT NULL, taxable INTEGER NOT NULL, tax INTEGER NOT NULL, net INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS assets(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, name TEXT NOT NULL, category TEXT, acquired TEXT NOT NULL, cost INTEGER NOT NULL, salvage INTEGER NOT NULL DEFAULT 0, life INTEGER NOT NULL, disposed TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS deprs(id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, period TEXT NOT NULL, journal_id INTEGER, amount INTEGER NOT NULL, created_by INTEGER, created_at TEXT NOT NULL, UNIQUE(client_id, period));
CREATE TABLE IF NOT EXISTS depr_lines(depr_id INTEGER NOT NULL REFERENCES deprs(id) ON DELETE CASCADE, asset_id INTEGER NOT NULL, amount INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, firm_id INTEGER NOT NULL REFERENCES firms(id) ON DELETE CASCADE, client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE, title TEXT NOT NULL, due TEXT, assignee INTEGER,
  status TEXT NOT NULL DEFAULT 'todo', repeat TEXT NOT NULL DEFAULT 'none', notes TEXT, created_by INTEGER, created_at TEXT NOT NULL, done_at TEXT);
CREATE TABLE IF NOT EXISTS fee_bills(id INTEGER PRIMARY KEY, firm_id INTEGER NOT NULL REFERENCES firms(id) ON DELETE CASCADE, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL, client_name TEXT NOT NULL, no TEXT NOT NULL,
  date TEXT NOT NULL, due TEXT, items TEXT NOT NULL, subtotal INTEGER NOT NULL, vat INTEGER NOT NULL, ewt_rate REAL NOT NULL DEFAULT 0, ewt INTEGER NOT NULL, total INTEGER NOT NULL, paid_at TEXT, paid_ref TEXT, note TEXT, created_by INTEGER, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_tasks_firm ON tasks(firm_id, status); CREATE INDEX IF NOT EXISTS ix_fee_bills_firm ON fee_bills(firm_id, date);
`);
const quotaInfo = (firm, key, used) => ({ used, max: planOf(firm).quota[key], plan: planOf(firm).key, pro: PLANS.pro.quota[key] });
// "used" is what exists now; adding `adding` more must stay within the plan's cap
function needQuota(firm, key, used, what, adding = 1) {
  const plan = planOf(firm), max = plan.quota[key];
  if (max == null || used + adding <= max) return;
  if (plan.key === 'free') upgradeErr(`The free trial covers ${max} ${what}. Upgrade to Pro for up to ${PLANS.pro.quota[key]}, or to Firm for no limit.`);
  upgradeErr(`The ${plan.name} plan covers ${max} ${what}. Upgrade to Firm for no limit.`);
}
const monthOf = (s) => { if (typeof s !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(s) || s < '1990-01' || s > '2100-12') bad('Choose a month'); return s; };
const monthEnd = (m) => ymd(new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0));
const monthsApart = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)); // 'YYYY-MM' to 'YYYY-MM'
function codeAcct(cid, code, name) {
  const a = get('SELECT id FROM accounts WHERE client_id=? AND code=?', cid, code);
  if (!a) bad(`Account ${code} (${name}) is missing from the chart of accounts. Add it back under Chart of Accounts first.`);
  return a.id;
}

/* payroll: monthly runs with SSS, PhilHealth, Pag-IBIG and withholding tax on compensation (tax.js), posted to the books */
const activeEmps = (cid) => get('SELECT COUNT(*) n FROM employees WHERE client_id=? AND active=1', cid).n;
function empFields(b) {
  const name = str(b.name, 120), basic = toC(b.monthly_basic), allowance = toC(b.allowance);
  if (!name) bad('Employee name is required');
  if (basic <= 0) bad('Monthly basic pay must be greater than zero');
  if (allowance < 0) bad('Allowance cannot be negative');
  return [name, str(b.tin, 30), str(b.position, 80), basic, allowance, b.mwe ? 1 : 0];
}
const SLIP_SUMS = 'COUNT(s.id) n, COALESCE(SUM(s.gross),0) gross, COALESCE(SUM(s.sss_ee+s.ph_ee+s.hdmf_ee),0) ee, COALESCE(SUM(s.sss_er+s.ph_er+s.hdmf_er),0) er, COALESCE(SUM(s.taxable),0) taxable, COALESCE(SUM(s.tax),0) tax, COALESCE(SUM(s.net),0) net';
const pesos = (o, keys) => { for (const k of keys) o[k] = P(o[k]); return o; };
route('GET', '/api/c/:cid/payroll', ({ client, firm }) => ({
  employees: all('SELECT * FROM employees WHERE client_id=? ORDER BY active DESC, name', client.id).map((e) => pesos(e, ['monthly_basic', 'allowance'])),
  runs: all(`SELECT r.*, ${SLIP_SUMS} FROM payruns r LEFT JOIN payslips s ON s.run_id=r.id WHERE r.client_id=? GROUP BY r.id ORDER BY r.period DESC`, client.id).map((r) => pesos(r, ['gross', 'ee', 'er', 'taxable', 'tax', 'net'])),
  quota: quotaInfo(firm, 'employees', activeEmps(client.id)),
}));
route('GET', '/api/c/:cid/payroll/runs/:id', ({ client, params }) => {
  const r = get('SELECT * FROM payruns WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!r) throw new HttpError(404, 'Not found');
  const M = ['gross', 'basic', 'overtime', 'allowance', 'absences', 'sss_ee', 'ph_ee', 'hdmf_ee', 'sss_er', 'ph_er', 'hdmf_er', 'taxable', 'tax', 'net'];
  return Object.assign(r, { slips: all('SELECT * FROM payslips WHERE run_id=? ORDER BY name', r.id).map((s) => pesos(s, M)) });
});
// yearly totals per employee: the figures for BIR Form 2316 and the annual alphalist
route('GET', '/api/c/:cid/payroll/summary', ({ client, query }) => {
  const y = /^\d{4}$/.test(query.year || '') ? query.year : today().slice(0, 4);
  return { year: y, rows: all(`SELECT s.name, MAX(s.tin) tin, MAX(s.mwe) mwe, COUNT(*) months, SUM(s.gross) gross, SUM(s.allowance) allowance, SUM(s.sss_ee+s.ph_ee+s.hdmf_ee) ee,
      SUM(CASE WHEN s.mwe=1 THEN s.basic+s.overtime-s.absences ELSE 0 END) mwe_pay, SUM(s.taxable) taxable, SUM(s.tax) tax
    FROM payslips s JOIN payruns r ON r.id=s.run_id WHERE r.client_id=? AND substr(r.period,1,4)=? GROUP BY COALESCE(s.employee_id, s.name) ORDER BY s.name`, client.id, y)
    .map((x) => pesos(x, ['gross', 'allowance', 'ee', 'mwe_pay', 'taxable', 'tax'])) };
});
const phOnly = (c) => { if (intl(c)) bad('Payroll uses the Philippine SSS, PhilHealth, Pag-IBIG and BIR tables, so it is for Philippine clients only'); };
route('POST', '/api/c/:cid/employees', ({ client, firm, body }) => {
  phOnly(client);
  needQuota(firm, 'employees', activeEmps(client.id), 'active employees per client');
  return { id: Number(run('INSERT INTO employees(client_id,name,tin,position,monthly_basic,allowance,mwe,created_at) VALUES(?,?,?,?,?,?,?,?)', client.id, ...empFields(body), now()).lastInsertRowid) };
});
route('PUT', '/api/c/:cid/employees/:id', ({ client, firm, body, params }) => {
  const e = get('SELECT * FROM employees WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!e) throw new HttpError(404, 'Not found');
  const active = body.active === false ? 0 : 1;
  if (active && !e.active) needQuota(firm, 'employees', activeEmps(client.id), 'active employees per client');
  run('UPDATE employees SET name=?,tin=?,position=?,monthly_basic=?,allowance=?,mwe=?,active=? WHERE id=?', ...empFields(body), active, e.id);
});
route('DELETE', '/api/c/:cid/employees/:id', ({ client, params }) => {
  const e = get('SELECT * FROM employees WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!e) throw new HttpError(404, 'Not found');
  if (get('SELECT 1 FROM payslips WHERE employee_id=? LIMIT 1', e.id)) bad('This employee is in a payroll run already. Mark them inactive instead, so the payroll history stays complete.');
  run('DELETE FROM employees WHERE id=?', e.id);
});
route('POST', '/api/c/:cid/payroll/run', ({ client, firm, body, user }) => tx(() => {
  phOnly(client);
  const cid = client.id, period = monthOf(body.period), payDate = needDate(body.pay_date);
  if (get('SELECT 1 FROM payruns WHERE client_id=? AND period=?', cid, period)) bad(`Payroll for ${period} is already recorded. Delete that run first to redo it.`);
  const emps = all('SELECT * FROM employees WHERE client_id=? AND active=1 ORDER BY name', cid);
  if (!emps.length) bad('Add at least one active employee first');
  needQuota(firm, 'employees', emps.length, 'active employees per client', 0); // a plan that ran out (or a downgrade) cannot run payroll for more than it covers
  const extra = new Map((Array.isArray(body.items) ? body.items : []).filter((i) => i && typeof i === 'object').map((i) => [Number(i.employee_id), i]));
  const cash = cashAcct(cid, body.cash_account_id).id, c = (v) => Math.round(v * 100);
  const slips = emps.map((e) => {
    const x = extra.get(e.id) || {}, ot = toC(x.overtime), ab = toC(x.absences);
    if (ot < 0 || ab < 0) bad('Overtime and absences cannot be negative');
    const gross = e.monthly_basic + ot + e.allowance - ab;
    if (ab > e.monthly_basic) bad(`Absences of ${e.name} are more than the monthly basic pay`);
    const r = Tax.payroll({ period: 'monthly', monthlyBasic: P(e.monthly_basic), overtime: P(ot), absences: P(ab), nonTaxable: P(e.allowance), minimumWage: !!e.mwe });
    const s = { employee_id: e.id, name: e.name, tin: e.tin, position: e.position, mwe: e.mwe, basic: e.monthly_basic, overtime: ot, allowance: e.allowance, absences: ab, gross,
      sss_ee: c(r.sss.ee), ph_ee: c(r.philhealth.ee), hdmf_ee: c(r.pagibig.ee), sss_er: c(r.sss.er), ph_er: c(r.philhealth.er), hdmf_er: c(r.pagibig.er),
      taxable: e.mwe ? 0 : c(r.taxable), tax: e.mwe ? 0 : c(r.tax) };
    s.net = gross - s.sss_ee - s.ph_ee - s.hdmf_ee - s.tax;
    if (s.net < 0) bad(`Net pay of ${e.name} would be below zero. Check the absences.`);
    return s;
  });
  const sum = (f) => slips.reduce((a, s) => a + f(s), 0);
  const gross = sum((s) => s.gross), ee = sum((s) => s.sss_ee + s.ph_ee + s.hdmf_ee), er = sum((s) => s.sss_er + s.ph_er + s.hdmf_er), tax = sum((s) => s.tax), net = sum((s) => s.net);
  const id = nextId('payruns');
  run('INSERT INTO payruns(id,client_id,period,pay_date,created_by,created_at) VALUES(?,?,?,?,?,?)', id, cid, period, payDate, user.id, now());
  const jid = postJournal(cid, { date: payDate, ref: 'PR-' + period, memo: `Payroll for ${period} (${slips.length} employee${slips.length === 1 ? '' : 's'})`, book: 'CDB', source: 'payroll', source_id: id, uid: user.id, lines: [
    { account_id: codeAcct(cid, '6000', 'Salaries and Wages'), debit: gross }, { account_id: codeAcct(cid, '6010', 'SSS, PhilHealth and Pag-IBIG Contributions'), debit: er },
    { account_id: codeAcct(cid, '2150', 'SSS, PhilHealth and Pag-IBIG Payable'), credit: ee + er }, { account_id: codeAcct(cid, '2130', 'Withholding Tax on Compensation Payable'), credit: tax },
    { account_id: cash, credit: net }] });
  run('UPDATE payruns SET journal_id=? WHERE id=?', jid, id);
  const cols = Object.keys(slips[0]);
  for (const s of slips) run(`INSERT INTO payslips(run_id,${cols.join(',')}) VALUES(?,${cols.map(() => '?').join(',')})`, id, ...cols.map((k) => s[k] ?? null));
  return { id, employees: slips.length, gross: P(gross), net: P(net), tax: P(tax) };
}));
route('DELETE', '/api/c/:cid/payroll/runs/:id', ({ client, params }) => tx(() => {
  const r = get('SELECT * FROM payruns WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!r) throw new HttpError(404, 'Not found');
  openPeriod(client.id, r.pay_date);
  notReconciled([r.journal_id]);
  if (r.journal_id) run('DELETE FROM journals WHERE id=?', r.journal_id);
  run('DELETE FROM payruns WHERE id=?', r.id);
}));
// figures of BIR Form 1601-C for one month, from the payroll run of that month (null when there is none)
function comp1601c(cid, period) {
  return get(`SELECT r.id, r.period, ${SLIP_SUMS}, COALESCE(SUM(s.allowance),0) allowance, COALESCE(SUM(CASE WHEN s.mwe=1 THEN s.basic+s.overtime-s.absences ELSE 0 END),0) mwe_pay,
    COALESCE(SUM(CASE WHEN s.mwe=0 THEN s.sss_ee+s.ph_ee+s.hdmf_ee ELSE 0 END),0) ee_taxed FROM payruns r JOIN payslips s ON s.run_id=r.id WHERE r.client_id=? AND r.period=? GROUP BY r.id`, cid, period) || null;
}

/* fixed assets: straight-line depreciation by month, posted to the books */
const DEP_CATS = ['Building', 'Leasehold improvements', 'Machinery and equipment', 'Furniture and fixtures', 'Office equipment', 'Computer equipment', 'Transportation equipment', 'Other'];
const openAssets = (cid) => get('SELECT COUNT(*) n FROM assets WHERE client_id=? AND disposed IS NULL', cid).n;
const depAccum = (assetId) => get('SELECT COALESCE(SUM(amount),0) v FROM depr_lines WHERE asset_id=?', assetId).v;
// accumulated depreciation the schedule calls for by the end of `period` ('YYYY-MM'); the month of acquisition counts as a full month
function depDue(a, period) {
  const base = a.cost - a.salvage, stop = a.disposed ? a.disposed.slice(0, 7) : null;
  const upTo = stop && stop < period ? stop : period, n = monthsApart(a.acquired.slice(0, 7), upTo) + 1;
  if (base <= 0 || n <= 0) return 0;
  return n >= a.life ? base : Math.round(base * n / a.life);
}
function assetFields(b) {
  const name = str(b.name, 120), acquired = needDate(b.acquired), cost = toC(b.cost), salvage = toC(b.salvage), life = Math.round(Number(b.life));
  if (!name) bad('Asset name is required');
  if (cost <= 0) bad('Cost must be greater than zero');
  if (salvage < 0 || salvage > cost) bad('Residual value must be between zero and the cost');
  if (!(life >= 1 && life <= 600)) bad('Useful life must be 1 to 600 months');
  return { name, category: DEP_CATS.includes(b.category) ? b.category : 'Other', acquired, cost, salvage, life };
}
route('GET', '/api/c/:cid/assets', ({ client, firm }) => {
  const cur = today().slice(0, 7);
  const assets = all('SELECT * FROM assets WHERE client_id=? ORDER BY acquired, id', client.id).map((a) => {
    const acc = depAccum(a.id), base = a.cost - a.salvage;
    return Object.assign(a, { monthly: P(Math.round(base / a.life)), accumulated: P(acc), book: P(a.cost - acc), due_now: P(Math.max(0, depDue(a, cur) - acc)),
      status: a.disposed ? 'disposed' : acc >= base ? 'full' : 'active', cost: P(a.cost), salvage: P(a.salvage), used: acc > 0 });
  });
  const runs = all('SELECT d.*, COUNT(l.asset_id) items FROM deprs d LEFT JOIN depr_lines l ON l.depr_id=d.id WHERE d.client_id=? GROUP BY d.id ORDER BY d.period DESC', client.id).map((d) => pesos(d, ['amount']));
  return { assets, runs, categories: DEP_CATS, quota: quotaInfo(firm, 'assets', openAssets(client.id)) };
});
// year-by-year schedule of one asset
route('GET', '/api/c/:cid/assets/:id/schedule', ({ client, params }) => {
  const a = get('SELECT * FROM assets WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!a) throw new HttpError(404, 'Not found');
  const rows = [], y0 = Number(a.acquired.slice(0, 4));
  for (let y = y0, prev = 0; y <= y0 + 51; y++) {
    const acc = depDue(a, `${y}-12`);
    rows.push({ year: y, expense: P(acc - prev), accumulated: P(acc), book: P(a.cost - acc) });
    if (acc >= a.cost - a.salvage || (a.disposed && Number(a.disposed.slice(0, 4)) <= y)) break;
    prev = acc;
  }
  return { asset: pesos(a, ['cost', 'salvage']), rows, posted: P(depAccum(a.id)) };
});
route('POST', '/api/c/:cid/assets', ({ client, firm, body }) => {
  needQuota(firm, 'assets', openAssets(client.id), 'fixed assets per client');
  const f = assetFields(body);
  return { id: Number(run('INSERT INTO assets(client_id,name,category,acquired,cost,salvage,life,created_at) VALUES(?,?,?,?,?,?,?,?)', client.id, f.name, f.category, f.acquired, f.cost, f.salvage, f.life, now()).lastInsertRowid) };
});
route('PUT', '/api/c/:cid/assets/:id', ({ client, firm, body, params }) => {
  const a = get('SELECT * FROM assets WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!a) throw new HttpError(404, 'Not found');
  const f = assetFields(body), disposed = body.disposed ? needDate(body.disposed) : null;
  if (disposed && disposed < f.acquired) bad('The disposal date cannot be before the acquisition date');
  if (a.disposed && !disposed) needQuota(firm, 'assets', openAssets(client.id), 'fixed assets per client');
  if (depAccum(a.id) && (f.cost !== a.cost || f.salvage !== a.salvage || f.life !== a.life || f.acquired !== a.acquired))
    bad('Depreciation has been posted for this asset, so its cost, residual value, life and acquisition date are fixed. Undo the depreciation runs first to change them.');
  run('UPDATE assets SET name=?,category=?,acquired=?,cost=?,salvage=?,life=?,disposed=? WHERE id=?', f.name, f.category, f.acquired, f.cost, f.salvage, f.life, disposed, a.id);
});
route('DELETE', '/api/c/:cid/assets/:id', ({ client, params }) => {
  const a = get('SELECT * FROM assets WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!a) throw new HttpError(404, 'Not found');
  if (depAccum(a.id)) bad('Depreciation has been posted for this asset. Mark it disposed instead, or undo the depreciation runs first.');
  run('DELETE FROM assets WHERE id=?', a.id);
});
// One run per month, in order. A run catches up any month skipped since the last one.
route('POST', '/api/c/:cid/depreciation', ({ client, body, user }) => tx(() => {
  const cid = client.id, period = monthOf(body.period);
  if (period > today().slice(0, 7)) bad('Depreciation can be posted up to the current month only');
  const last = get('SELECT MAX(period) p FROM deprs WHERE client_id=?', cid).p;
  if (last && period <= last) bad(`Depreciation is already posted through ${last}. Choose a later month, or undo that run first.`);
  const lines = [];
  for (const a of all('SELECT * FROM assets WHERE client_id=? AND acquired<=?', cid, monthEnd(period))) {
    const amt = depDue(a, period) - depAccum(a.id);
    if (amt > 0) lines.push({ asset_id: a.id, amount: amt });
  }
  const total = lines.reduce((s, l) => s + l.amount, 0);
  if (!total) bad(`There is nothing to depreciate through ${period}`);
  const id = nextId('deprs');
  run('INSERT INTO deprs(id,client_id,period,amount,created_by,created_at) VALUES(?,?,?,?,?,?)', id, cid, period, total, user.id, now());
  const jid = postJournal(cid, { date: monthEnd(period), ref: 'DEP-' + period, memo: `Depreciation for ${period} (${lines.length} asset${lines.length === 1 ? '' : 's'})`, book: 'GJ', source: 'depreciation', source_id: id, uid: user.id,
    lines: [{ account_id: codeAcct(cid, '6090', 'Depreciation Expense'), debit: total }, { account_id: codeAcct(cid, '1510', 'Accumulated Depreciation'), credit: total }] });
  run('UPDATE deprs SET journal_id=? WHERE id=?', jid, id);
  for (const l of lines) run('INSERT INTO depr_lines(depr_id,asset_id,amount) VALUES(?,?,?)', id, l.asset_id, l.amount);
  return { id, amount: P(total), assets: lines.length };
}));
route('DELETE', '/api/c/:cid/depreciation/:id', ({ client, params }) => tx(() => {
  const d = get('SELECT * FROM deprs WHERE id=? AND client_id=?', Number(params.id), client.id);
  if (!d) throw new HttpError(404, 'Not found');
  if (get('SELECT 1 FROM deprs WHERE client_id=? AND period>?', client.id, d.period)) bad('Undo the most recent depreciation run first.');
  openPeriod(client.id, monthEnd(d.period));
  notReconciled([d.journal_id]);
  if (d.journal_id) run('DELETE FROM journals WHERE id=?', d.journal_id);
  run('DELETE FROM deprs WHERE id=?', d.id);
}));

/* work tracker: the firm's to-do list across clients, with repeating tasks and a month-end checklist */
const openTasks = (firmId) => get("SELECT COUNT(*) n FROM tasks WHERE firm_id=? AND status<>'done'", firmId).n;
const TASK_STATUS = ['todo', 'doing', 'done'], TASK_REPEAT = { none: 0, monthly: 1, quarterly: 3 };
function taskFields(firm, b) {
  const title = str(b.title, 200);
  if (!title) bad('Task title is required');
  const cl = b.client_id ? get('SELECT id FROM clients WHERE id=? AND firm_id=?', Number(b.client_id), firm.id) : null;
  if (b.client_id && !cl) bad('Choose one of your clients');
  const who = b.assignee ? get('SELECT id FROM users WHERE id=? AND firm_id=?', Number(b.assignee), firm.id) : null;
  if (b.assignee && !who) bad('Choose a member of your team');
  return { title, client_id: cl ? cl.id : null, due: b.due ? needDate(b.due) : null, assignee: who ? who.id : null,
    repeat: TASK_REPEAT[b.repeat] !== undefined ? b.repeat : 'none', notes: str(b.notes, 1000), status: TASK_STATUS.includes(b.status) ? b.status : 'todo' };
}
function addMonths(d, n) { const [y, m, day] = d.split('-').map(Number), last = new Date(y, m - 1 + n + 1, 0).getDate(); return ymd(new Date(y, m - 1 + n, Math.min(day, last))); }
route('GET', '/api/tasks', ({ firm }) => ({
  tasks: all(`SELECT t.*, c.name client, u.name assignee_name FROM tasks t LEFT JOIN clients c ON c.id=t.client_id LEFT JOIN users u ON u.id=t.assignee AND u.firm_id=t.firm_id
    WHERE t.firm_id=? AND (t.status<>'done' OR t.done_at>=?) ORDER BY t.status='done', t.due IS NULL, t.due, t.id`, firm.id, new Date(Date.now() - 90 * 864e5).toISOString()),
  users: all('SELECT id, name FROM users WHERE firm_id=? ORDER BY name', firm.id),
  quota: quotaInfo(firm, 'tasks', openTasks(firm.id)),
}));
route('POST', '/api/tasks', ({ firm, body, user }) => {
  needQuota(firm, 'tasks', openTasks(firm.id), 'open tasks');
  const t = taskFields(firm, body), id = nextId('tasks');
  run('INSERT INTO tasks(id,firm_id,client_id,title,due,assignee,status,repeat,notes,created_by,created_at,done_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    id, firm.id, t.client_id, t.title, t.due, t.assignee, t.status, t.repeat, t.notes, user.id, now(), t.status === 'done' ? now() : null);
  return { id };
});
// Fields left out keep their value, so a quick status change sends only { status }.
// Finishing a repeating task adds its next occurrence.
route('PUT', '/api/tasks/:id', ({ firm, body, params, user }) => tx(() => {
  const old = get('SELECT * FROM tasks WHERE id=? AND firm_id=?', Number(params.id), firm.id);
  if (!old) throw new HttpError(404, 'Not found');
  const keep = { title: old.title, client_id: old.client_id, due: old.due, assignee: old.assignee, repeat: old.repeat, notes: old.notes, status: old.status };
  const t = taskFields(firm, Object.assign(keep, Object.fromEntries(Object.entries(body).filter(([k]) => k in keep))));
  const finishing = t.status === 'done' && old.status !== 'done', reopening = t.status !== 'done' && old.status === 'done';
  if (reopening) needQuota(firm, 'tasks', openTasks(firm.id), 'open tasks');
  run('UPDATE tasks SET title=?,client_id=?,due=?,assignee=?,repeat=?,notes=?,status=?,done_at=? WHERE id=?', t.title, t.client_id, t.due, t.assignee, t.repeat, t.notes, t.status,
    finishing ? now() : reopening ? null : old.done_at, old.id);
  let next = null;
  if (finishing && TASK_REPEAT[t.repeat] && t.due) {
    next = nextId('tasks');
    run('INSERT INTO tasks(id,firm_id,client_id,title,due,assignee,status,repeat,notes,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      next, firm.id, t.client_id, t.title, addMonths(t.due, TASK_REPEAT[t.repeat]), t.assignee, 'todo', t.repeat, t.notes, user.id, now());
  }
  return { next };
}));
route('POST', '/api/tasks/checklist', ({ firm, body, user }) => tx(() => {
  const c = get('SELECT * FROM clients WHERE id=? AND firm_id=?', Number(body.client_id), firm.id);
  if (!c) bad('Choose one of your clients');
  const month = monthOf(body.month), next = addMonths(month + '-01', 1).slice(0, 7), who = body.assignee ? get('SELECT id FROM users WHERE id=? AND firm_id=?', Number(body.assignee), firm.id) : null;
  const items = [['Collect sales invoices, receipts and bank statements', 5], ['Record sales, purchases and expenses', 7], ['Reconcile the bank accounts', 8]];
  if (c.has_employees) items.push(['Run payroll and remit SSS, PhilHealth and Pag-IBIG', 10], ['File and pay BIR Form 1601-C', 10]);
  if (c.withholds_ewt) items.push(['File and pay BIR Form 0619-E / 1601-EQ', 10]);
  items.push(['Review the trial balance and financial statements', 12], ['Send the monthly report to the client', 15]);
  needQuota(firm, 'tasks', openTasks(firm.id), 'open tasks', items.length);
  for (const [title, day] of items) run('INSERT INTO tasks(id,firm_id,client_id,title,due,assignee,status,repeat,notes,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    nextId('tasks'), firm.id, c.id, `${title} (${month})`, `${next}-${pad(day)}`, who ? who.id : null, 'todo', 'none', '', user.id, now());
  return { added: items.length };
}));
route('DELETE', '/api/tasks/:id', ({ firm, params }) => {
  if (!run('DELETE FROM tasks WHERE id=? AND firm_id=?', Number(params.id), firm.id).changes) throw new HttpError(404, 'Not found');
});

/* client billing: the firm's own statements of account for its professional fees */
const billsThisMonth = (firmId) => { const d = new Date(); return get('SELECT COUNT(*) n FROM fee_bills WHERE firm_id=? AND created_at>=?', firmId, new Date(d.getFullYear(), d.getMonth(), 1).toISOString()).n; };
const EWT_RATES = [0, 1, 2, 5, 10, 15];
const billOut = (b) => Object.assign(b, { items: JSON.parse(b.items).map((i) => ({ desc: i.desc, amount: P(i.amount) })), subtotal: P(b.subtotal), vat: P(b.vat), ewt: P(b.ewt), total: P(b.total) });
route('GET', '/api/fees', ({ firm }) => {
  const d = new Date(), m0 = ymd(new Date(d.getFullYear(), d.getMonth(), 1));
  const bills = all('SELECT f.*, COALESCE(c.name, f.client_name) client FROM fee_bills f LEFT JOIN clients c ON c.id=f.client_id WHERE f.firm_id=? ORDER BY f.date DESC, f.id DESC LIMIT 1000', firm.id).map(billOut);
  const sum = (rows) => Tax.r2(rows.reduce((a, b) => a + b.total, 0));
  return { bills, firm: firm.name, quota: quotaInfo(firm, 'bills', billsThisMonth(firm.id)),
    summary: { unpaid: sum(bills.filter((b) => !b.paid_at)), unpaid_count: bills.filter((b) => !b.paid_at).length, billed_month: sum(bills.filter((b) => b.date >= m0)), collected_month: sum(bills.filter((b) => b.paid_at && b.paid_at >= m0)) } };
});
route('POST', '/api/fees', ({ firm, body, user }) => tx(() => {
  needQuota(firm, 'bills', billsThisMonth(firm.id), 'billing statements a month');
  const c = get('SELECT id, name FROM clients WHERE id=? AND firm_id=?', Number(body.client_id), firm.id);
  if (!c) bad('Choose one of your clients');
  const date = needDate(body.date), due = body.due ? needDate(body.due) : null;
  if (due && due < date) bad('The due date cannot be before the statement date');
  const items = (Array.isArray(body.items) ? body.items : []).filter((i) => i && typeof i === 'object' && (str(i.desc) || Number(i.amount))).slice(0, 30)
    .map((i) => { const amount = toC(i.amount), desc = str(i.desc, 200); if (!desc) bad('Every line needs a description'); if (amount <= 0) bad('Every line needs an amount greater than zero'); return { desc, amount }; });
  if (!items.length) bad('Add at least one line');
  const ewtRate = EWT_RATES.includes(Number(body.ewt_rate)) ? Number(body.ewt_rate) : 0;
  const subtotal = items.reduce((a, i) => a + i.amount, 0), vat = body.vat ? Math.round(subtotal * 0.12) : 0, ewt = Math.round(subtotal * ewtRate / 100);
  const y = date.slice(0, 4), n = (get("SELECT MAX(CAST(substr(no,10) AS INTEGER)) m FROM fee_bills WHERE firm_id=? AND no LIKE ?", firm.id, `SOA-${y}-%`).m || 0) + 1;
  const id = nextId('fee_bills'), no = `SOA-${y}-${String(n).padStart(4, '0')}`;
  run('INSERT INTO fee_bills(id,firm_id,client_id,client_name,no,date,due,items,subtotal,vat,ewt_rate,ewt,total,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, firm.id, c.id, c.name, no, date, due, JSON.stringify(items), subtotal, vat, ewtRate, ewt, subtotal + vat - ewt, str(body.note, 500), user.id, now());
  return { id, no };
}));
route('PUT', '/api/fees/:id', ({ firm, body, params }) => {
  const b = get('SELECT * FROM fee_bills WHERE id=? AND firm_id=?', Number(params.id), firm.id);
  if (!b) throw new HttpError(404, 'Not found');
  if (body.paid) run('UPDATE fee_bills SET paid_at=?, paid_ref=? WHERE id=?', body.paid_at ? needDate(body.paid_at) : today(), str(body.paid_ref, 60), b.id);
  else run('UPDATE fee_bills SET paid_at=NULL, paid_ref=NULL WHERE id=?', b.id);
});
route('DELETE', '/api/fees/:id', ({ firm, params }) => {
  if (!run('DELETE FROM fee_bills WHERE id=? AND firm_id=?', Number(params.id), firm.id).changes) throw new HttpError(404, 'Not found');
});

/* ---------- Ganap (ganap.net) online payments: a signed webhook activates the plan automatically ---------- */
db.exec('CREATE TABLE IF NOT EXISTS ganap_events(ref TEXT PRIMARY KEY, amount INTEGER NOT NULL, email TEXT, name TEXT, status TEXT NOT NULL, firm_id INTEGER, detail TEXT, created_at TEXT NOT NULL)');
const ganapSecret = () => process.env.KWENTAKO_GANAP_SECRET || setting('ganap_secret');
// The "Magia Payment" portal project in the operator's Ganap account. Not a secret: it travels in every checkout.
const ganapProject = () => String(process.env.KWENTAKO_GANAP_PROJECT || setting('ganap_project', '36a183d7-8889-4bc9-8491-4b660f5e54bc')).trim();
const ganapReady = () => !!(ganapSecret() && ganapProject());
const ganapApi = () => String(process.env.KWENTAKO_GANAP_API || 'https://convex-top-api.ganap.net').replace(/\/+$/, ''); // changed only by the tests
db.exec("CREATE TABLE IF NOT EXISTS ganap_checkouts(id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, firm_id INTEGER NOT NULL REFERENCES firms(id) ON DELETE CASCADE, plan TEXT NOT NULL, months INTEGER NOT NULL, amount INTEGER NOT NULL, ref TEXT, url TEXT, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL)");
// A signed call to Ganap's API: the exact bytes that are signed are the bytes that are sent.
async function ganapCall(pathname, payload) {
  const raw = JSON.stringify(payload), sig = crypto.createHmac('sha256', ganapSecret()).update(raw).digest('hex');
  let res, data;
  try {
    res = await fetch(ganapApi() + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ganap-Signature': sig }, body: raw, signal: AbortSignal.timeout(15000) });
    data = await res.json().catch(() => ({}));
  } catch (e) { console.error('ganap', pathname, e.message); throw new HttpError(502, 'Ganap could not be reached. Please try again in a minute.'); }
  if (!res.ok) {
    console.error('ganap', pathname, res.status, JSON.stringify(data).slice(0, 300));
    const why = data && typeof data.error === 'string' ? ': ' + data.error.slice(0, 120) : data && typeof data.message === 'string' ? ': ' + data.message.slice(0, 120) : '';
    throw new HttpError(502, `Ganap did not accept the payment request (${res.status}${why}).`);
  }
  return data || {};
}
// A payment of a checkout KwentaKo itself started: the firm, plan and term are known, so it activates exactly that (a switch keeps
// the value of unused days, as with GCash). Runs once per checkout, whether the webhook or a status check reports the payment first.
function settleCheckout(co, ref, amountC, email, name) {
  if (co.status === 'paid') return 'duplicate';
  const ok = amountC === co.amount, plan = PLANS[co.plan];
  const detail = ok ? `${plan.name}, ${co.months} month(s), paid online` : `Paid ₱${amountC / 100}, but the checkout was for ₱${co.amount / 100} (${plan.name}, ${co.months} month(s))`;
  run('INSERT INTO ganap_events(ref,amount,email,name,status,firm_id,detail,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET status=excluded.status, firm_id=excluded.firm_id, detail=excluded.detail',
    ref, amountC, email || '', name || '', ok ? 'activated' : 'unmatched', co.firm_id, detail, now());
  if (!ok) return 'unmatched';
  run("UPDATE ganap_checkouts SET status='paid', ref=? WHERE id=?", ref, co.id);
  run("INSERT INTO billing(id,firm_id,plan,months,amount,ref_no,status,note,created_at,decided_at) VALUES(?,?,?,?,?,?,'approved','Ganap (online)',?,?)", nextId('billing'), co.firm_id, co.plan, co.months, amountC, ref, now(), now());
  activate(co.firm_id, co.plan, co.months);
  auditFirm(co.firm_id, `Payment received online through Ganap (ref ${ref}): ${plan.name}, ${co.months} month(s)`);
  return 'activated';
}
route('POST', '/api/billing/ganap', async ({ firm, user, body, req }) => {
  if (!ganapReady()) bad('Online payment is not set up yet. Please pay by GCash transfer.');
  throttle('ganapco:' + firm.id, 10);
  const plan = PLANS[body.plan], months = Number(body.months);
  if (!plan || !plan.price || !TERMS[months]) bad('Choose a paid plan and a billing term');
  const amount = plan.price * TERMS[months] * 100;
  // the same choice made again within 45 minutes goes back to the same Ganap page instead of starting a second payment
  const open = get("SELECT url FROM ganap_checkouts WHERE firm_id=? AND plan=? AND months=? AND status='open' AND url IS NOT NULL AND created_at>? ORDER BY id DESC LIMIT 1", firm.id, body.plan, months, new Date(Date.now() - 45 * 60000).toISOString());
  if (open) return { url: open.url };
  const id = nextId('ganap_checkouts'), key = `kk-${id}-${crypto.randomBytes(4).toString('hex')}`;
  run('INSERT INTO ganap_checkouts(id,key,firm_id,plan,months,amount,created_at) VALUES(?,?,?,?,?,?,?)', id, key, firm.id, body.plan, months, amount, now());
  const host = String(req.headers.host || '').replace(/[^a-z0-9.:-]/gi, '');
  const payer = str(body.name, 120) || user.name; // the name the customer wants on the payment page and receipt
  const r = await ganapCall('/v1/checkout', { projectUuid: ganapProject(), amount: amount / 100, idempotencyKey: key, customerName: payer, customerEmail: user.email,
    externalReference: key, metadata: { firm_id: firm.id, plan: body.plan, months }, successRedirectUrl: host ? `${isPublic(req) ? 'https' : 'http'}://${host}/#/billing` : undefined });
  const ref = str(r.referenceNumber, 80), given = str(r.redirectUrl, 1000);
  // in Ganap's test mode the answer is "GANAP-TEST-DO-NOT-PAY:<ref>" and the payment is simulated on Ganap's own pay page
  const url = /^https:\/\//i.test(given) ? given : ref ? 'https://ganap.net/pay/' + encodeURIComponent(ref) : '';
  if (!url) { console.error('ganap checkout answer without a link:', JSON.stringify(r).slice(0, 300)); throw new HttpError(502, 'Ganap did not send a payment link. Please try again.'); }
  run('UPDATE ganap_checkouts SET ref=?, url=? WHERE id=?', ref || null, url, id);
  return { url };
}, { admin: true });
/* ---------- vouchers: a code the owner hands out that turns on a paid plan without a payment ---------- */
db.exec('CREATE TABLE IF NOT EXISTS vouchers(id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, code TEXT NOT NULL, plan TEXT NOT NULL, months INTEGER NOT NULL, note TEXT, expires TEXT, created_at TEXT NOT NULL, used_at TEXT, firm_id INTEGER, firm_name TEXT, disabled INTEGER NOT NULL DEFAULT 0)');
const VOUCHER_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I, so a code read aloud or retyped stays right
function newVoucherCode() {
  for (;;) { // 12 random letters: about 60 bits, far beyond guessing within the attempt limits
    const s = Array.from({ length: 12 }, () => VOUCHER_ABC[crypto.randomInt(VOUCHER_ABC.length)]).join('');
    const code = `KK-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
    if (!get('SELECT 1 FROM vouchers WHERE key=?', refKey(code))) return code;
  }
}
const voucherState = (v) => (v.used_at ? 'used' : v.disabled ? 'disabled' : v.expires && v.expires < today() ? 'expired' : 'unused');
route('POST', '/api/billing/voucher', ({ firm, body, req }) => {
  throttle('voucher:' + firm.id, 10); throttle('voucher-ip:' + ipKey(clientIp(req)), 20);
  const key = refKey(str(body.code, 40));
  if (key.length < 6) bad('Enter the voucher code');
  return tx(() => {
    const v = get('SELECT * FROM vouchers WHERE key=?', key);
    const state = v ? voucherState(v) : 'none';
    if (state === 'used') bad('This voucher has already been used');
    if (state === 'expired') bad(`This voucher expired on ${v.expires}`);
    if (state !== 'unused' || !PLANS[v.plan] || !PLANS[v.plan].price) bad('That voucher code is not valid. Check the code and try again.');
    run('UPDATE vouchers SET used_at=?, firm_id=?, firm_name=? WHERE id=?', now(), firm.id, firm.name, v.id);
    run("INSERT INTO billing(id,firm_id,plan,months,amount,ref_no,status,note,created_at,decided_at) VALUES(?,?,?,?,0,?,'approved','Voucher',?,?)", nextId('billing'), firm.id, v.plan, v.months, v.code, now(), now());
    activate(firm.id, v.plan, v.months);
    return { plan: PLANS[v.plan].name, months: v.months, until: get('SELECT plan_expires FROM firms WHERE id=?', firm.id).plan_expires };
  });
}, { admin: true });
route('POST', '/api/owner/vouchers', ({ body }) => {
  const months = Number(body.months), count = Number(body.count) || 1, note = str(body.note, 120), expires = body.expires ? needDate(body.expires) : null;
  if (!PLANS[body.plan] || !PLANS[body.plan].price) bad('Choose Pro or Firm');
  if (!Number.isInteger(months) || months < 1 || months > 36) bad('Months must be a whole number from 1 to 36');
  if (!Number.isInteger(count) || count < 1 || count > 50) bad('Make 1 to 50 vouchers at a time');
  if (expires && expires < today()) bad('The expiry date is already past');
  return tx(() => ({ codes: Array.from({ length: count }, () => {
    const code = newVoucherCode();
    run('INSERT INTO vouchers(key,code,plan,months,note,expires,created_at) VALUES(?,?,?,?,?,?,?)', refKey(code), code, body.plan, months, note, expires, now());
    return code;
  }) }));
}, { owner: true });
route('DELETE', '/api/owner/vouchers/:id', ({ params }) => {
  const v = get('SELECT * FROM vouchers WHERE id=?', Number(params.id));
  if (!v) throw new HttpError(404, 'Voucher not found');
  if (v.used_at) bad('A used voucher cannot be disabled');
  run('UPDATE vouchers SET disabled=1 WHERE id=?', v.id);
}, { owner: true });

// Back from Ganap's page: ask Ganap directly, so the plan activates even if the webhook is late or never arrives.
route('POST', '/api/billing/ganap/check', async ({ firm, flags }) => {
  flags.noAudit = true; // a look-up; a payment it finds writes its own log line
  if (!ganapReady()) return { status: 'off' };
  throttle('ganapchk:' + firm.id, 20);
  const co = get('SELECT * FROM ganap_checkouts WHERE firm_id=? AND ref IS NOT NULL ORDER BY id DESC LIMIT 1', firm.id);
  if (!co) return { status: 'none' };
  if (co.status === 'paid') return { status: 'paid' };
  const r = await ganapCall('/v1/transactions/status', { projectUuid: ganapProject(), referenceNumber: co.ref });
  if (r.paid !== true || String(r.status) !== 'paid' || (r.externalReference && r.externalReference !== co.key)) return { status: str(String(r.status || 'pending'), 20) };
  const cust = r.customer && typeof r.customer === 'object' ? r.customer : {};
  const out = tx(() => settleCheckout(get('SELECT * FROM ganap_checkouts WHERE id=?', co.id), co.ref, Math.round(Number(r.amount) * 100) || 0, str(cust.email, 120).toLowerCase(), str(cust.name, 120)));
  return { status: out === 'unmatched' ? 'unmatched' : 'paid' };
});
// which plan and term an amount buys (499 -> Pro 1 month, 4990 -> Pro 12 months, 1299 -> Firm 1 month, ...)
function ganapOffer(amountC) {
  for (const [key, p] of Object.entries(PLANS)) if (p.price) for (const [m, c] of Object.entries(TERMS)) if (p.price * c * 100 === amountC) return { plan: key, months: Number(m) };
  return null;
}
route('POST', '/api/ganap/webhook', ({ req, body }) => {
  const secret = ganapSecret();
  if (!secret) throw new HttpError(503, 'Ganap is not configured');
  const sig = String(req.headers['x-ganap-signature'] || '').trim().toLowerCase();
  const want = crypto.createHmac('sha256', secret).update(req.rawBody || Buffer.alloc(0)).digest('hex');
  if (!/^[0-9a-f]{64}$/.test(sig) || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) throw new HttpError(401, 'Bad signature');
  const obj = (v) => (v && typeof v === 'object' ? v : {}), cust = obj(body.customer), meta = obj(body.metadata);
  const ref = str(body.referenceNumber, 80), event = str(body.event, 60).toLowerCase(), status = str(body.status, 60).toLowerCase();
  const amountC = Math.round(Number(body.amount) * 100) || 0, email = str(cust.email, 120).toLowerCase(), name = str(cust.name, 120);
  // A plan is activated only by a notice that says "paid", and nothing in it may say otherwise. Any other signed notice
  // activates nothing but is kept, so the owner can see it and decide: Ganap's real wording was never tried with a live payment.
  const paid = (event || status) && (!event || event === 'transaction.paid') && (!status || status === 'paid');
  if (!paid) {
    if (ref && !get('SELECT 1 FROM ganap_events WHERE ref=?', ref)) run('INSERT INTO ganap_events(ref,amount,email,name,status,firm_id,detail,created_at) VALUES(?,?,?,?,?,?,?,?)', ref, amountC, email, name, 'ignored', null,
      `Not marked as paid (event: ${event || 'none'}, status: ${status || 'none'}). Check it in Ganap before matching.`, now());
    return { ignored: true };
  }
  if (!ref) bad('referenceNumber is missing');
  return tx(() => {
    const prev = get('SELECT status FROM ganap_events WHERE ref=?', ref);
    if (prev && prev.status !== 'ignored' && prev.status !== 'ignored-dismissed') return { duplicate: true }; // Ganap delivers at least once
    if (prev) run('DELETE FROM ganap_events WHERE ref=?', ref);         // an earlier "pending" notice of this payment makes way for the paid one
    // a checkout KwentaKo started: Ganap echoes its key back as externalReference
    const co = get('SELECT * FROM ganap_checkouts WHERE key=?', str(body.externalReference, 80)) || get('SELECT * FROM ganap_checkouts WHERE ref=?', ref);
    if (co) {
      if (body.currency && body.currency !== 'PHP') bad('Only PHP payments are expected');
      const out = settleCheckout(co, ref, amountC, email, name);
      return out === 'duplicate' ? { duplicate: true } : { status: out };
    }
    const offer = !body.currency || body.currency === 'PHP' ? ganapOffer(amountC) : null;
    const m = /^kk-([0-9]+)$/.exec(String(body.externalReference || ''));
    let firm = Number(meta.firm_id) || m ? get('SELECT * FROM firms WHERE id=?', Number(meta.firm_id) || Number(m[1])) : null;
    if (!firm && email) { const u = get('SELECT firm_id FROM users WHERE email=?', email); if (u) firm = get('SELECT * FROM firms WHERE id=?', u.firm_id); }
    // The payer types the email on a public page, so a payment must never take away a plan someone else paid for:
    // a firm that is on a different paid plan is left as it is and the owner decides.
    const cur = firm ? planOf(firm).key : 'free', clash = !!(firm && offer) && cur !== 'free' && cur !== offer.plan;
    const ok = !!(firm && offer) && !clash;
    const detail = ok ? `${PLANS[offer.plan].name}, ${offer.months} month(s)` : !offer ? 'Amount does not match a plan price' : !firm ? 'No KwentaKo account uses this email'
      : `Paid for ${PLANS[offer.plan].name}, ${offer.months} month(s), but ${firm.name} is on ${PLANS[cur].name} until ${firm.plan_expires}`;
    run('INSERT INTO ganap_events(ref,amount,email,name,status,firm_id,detail,created_at) VALUES(?,?,?,?,?,?,?,?)', ref, amountC, email, name, ok ? 'activated' : 'unmatched', firm ? firm.id : null, detail, now());
    if (ok) {
      run("INSERT INTO billing(id,firm_id,plan,months,amount,ref_no,status,note,created_at,decided_at) VALUES(?,?,?,?,?,?,'approved','Ganap (automatic)',?,?)", nextId('billing'), firm.id, offer.plan, offer.months, amountC, ref, now(), now());
      activate(firm.id, offer.plan, offer.months);
    }
    return { status: ok ? 'activated' : 'unmatched' };
  });
}, { public: true });
// the owner matches a payment that could not be matched automatically (different email, odd amount, another plan, unclear notice)
route('POST', '/api/owner/ganap/:ref', ({ params, body }) => tx(() => {
  const e = get("SELECT * FROM ganap_events WHERE ref=? AND status IN ('unmatched','ignored')", params.ref);
  if (!e) bad('Payment is not waiting to be matched');
  // a dismissed "not paid" notice must not block the "paid" notice of the same payment if Ganap sends it later
  if (body.action === 'dismiss') { run('UPDATE ganap_events SET status=? WHERE ref=?', e.status === 'ignored' ? 'ignored-dismissed' : 'dismissed', e.ref); return; }
  const months = Number(body.months);
  if (!get('SELECT 1 FROM firms WHERE id=?', Number(body.firm_id)) || !PLANS[body.plan] || !PLANS[body.plan].price || !(months >= 1 && months <= 36)) bad('Choose a firm, a paid plan and the number of months');
  run("UPDATE ganap_events SET status='activated', firm_id=?, detail=? WHERE ref=?", Number(body.firm_id), `${PLANS[body.plan].name}, ${months} month(s), matched by owner`, e.ref);
  run("INSERT INTO billing(id,firm_id,plan,months,amount,ref_no,status,note,created_at,decided_at) VALUES(?,?,?,?,?,?,'approved','Ganap (matched by owner)',?,?)", nextId('billing'), Number(body.firm_id), body.plan, months, e.amount, e.ref, now(), now());
  activate(Number(body.firm_id), body.plan, months);
}), { owner: true });

/* ---------- compliance: consent, audit trail, period lock, data export / erasure, passwords, backups ---------- */
if (!all('PRAGMA table_info(users)').some((c) => c.name === 'agreed_at')) db.exec('ALTER TABLE users ADD COLUMN agreed_at TEXT');
if (!all('PRAGMA table_info(clients)').some((c) => c.name === 'lock_date')) db.exec('ALTER TABLE clients ADD COLUMN lock_date TEXT');
db.exec('CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, firm_id INTEGER NOT NULL, user_id INTEGER, user_name TEXT, client_id INTEGER, action TEXT NOT NULL, at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS ix_audit_firm ON audit(firm_id, id)');
const AUDIT = [
  ['POST', /^c\/\d+\/sales$/, 'Recorded a sale'], ['DELETE', /^c\/\d+\/sales\/(\d+)$/, 'Deleted sale #$1'],
  ['POST', /^c\/\d+\/purchases$/, 'Recorded a purchase or expense'], ['DELETE', /^c\/\d+\/purchases\/(\d+)$/, 'Deleted purchase #$1'],
  ['POST', /^c\/\d+\/payments$/, 'Recorded a collection or payment'], ['POST', /^c\/\d+\/journals$/, 'Posted a journal entry'], ['DELETE', /^c\/\d+\/journals\/(\d+)$/, 'Deleted journal entry #$1'],
  ['POST', /^c\/\d+\/import$/, 'Imported rows from CSV'], ['POST', /^c\/\d+\/recon$/, 'Finished a bank reconciliation'], ['DELETE', /^c\/\d+\/recon\/(\d+)$/, 'Undid bank reconciliation #$1'],
  ['PUT', /^c\/\d+\/filings\/(\d+)$/, 'Updated filing #$1'], ['PUT', /^c\/\d+\/lock$/, 'Changed the books lock date'],
  ['POST', /^c\/\d+\/accounts$/, 'Added an account'], ['PUT', /^c\/\d+\/accounts\/(\d+)$/, 'Edited account #$1'], ['POST', /^c\/\d+\/contacts$/, 'Added a contact'], ['PUT', /^c\/\d+\/contacts\/(\d+)$/, 'Edited contact #$1'], ['DELETE', /^c\/\d+\/contacts\/(\d+)$/, 'Deleted contact #$1'],
  ['POST', /^clients$/, 'Added a client'], ['PUT', /^c\/\d+$/, 'Edited the client profile'], ['POST', /^demo$/, 'Loaded the sample client'],
  ['POST', /^users$/, 'Added a team member'], ['DELETE', /^users\/(\d+)$/, 'Removed team member #$1'], ['POST', /^users\/(\d+)\/password$/, 'Reset the password of user #$1'], ['POST', /^password$/, 'Changed own password'], ['PUT', /^profile$/, 'Updated own profile'], ['PUT', /^firm$/, 'Updated the firm details'],
  ['POST', /^billing\/pay$/, 'Submitted a plan payment'], ['POST', /^billing\/ganap$/, 'Started an online payment through Ganap'],['POST', /^owner\/payments\/(\d+)$/, 'Decided plan payment #$1'], ['PUT', /^owner\/firms\/(\d+)$/, 'Set the plan of firm #$1'],
  ['POST', /^owner\/firms\/(\d+)\/reset-password$/, 'Reset the admin password of firm #$1'], ['PUT', /^owner\/settings$/, 'Changed platform settings'],
  ['POST', /^c\/\d+\/employees$/, 'Added an employee'], ['PUT', /^c\/\d+\/employees\/(\d+)$/, 'Edited employee #$1'], ['DELETE', /^c\/\d+\/employees\/(\d+)$/, 'Removed employee #$1'],
  ['POST', /^c\/\d+\/payroll\/run$/, 'Ran payroll'], ['DELETE', /^c\/\d+\/payroll\/runs\/(\d+)$/, 'Deleted payroll run #$1'],
  ['POST', /^c\/\d+\/assets$/, 'Added a fixed asset'], ['PUT', /^c\/\d+\/assets\/(\d+)$/, 'Edited fixed asset #$1'], ['DELETE', /^c\/\d+\/assets\/(\d+)$/, 'Deleted fixed asset #$1'],
  ['POST', /^c\/\d+\/depreciation$/, 'Posted depreciation'], ['DELETE', /^c\/\d+\/depreciation\/(\d+)$/, 'Undid depreciation run #$1'],
  ['POST', /^tasks$/, 'Added a task'], ['POST', /^tasks\/checklist$/, 'Added a month-end checklist'], ['PUT', /^tasks\/(\d+)$/, 'Updated task #$1'], ['DELETE', /^tasks\/(\d+)$/, 'Deleted task #$1'],
  ['POST', /^fees$/, 'Created a billing statement'], ['PUT', /^fees\/(\d+)$/, 'Updated billing statement #$1'], ['DELETE', /^fees\/(\d+)$/, 'Deleted billing statement #$1'],
  ['POST', /^password\/otp$/, 'Asked for an email code to change the password'], ['POST', /^owner\/mail-test$/, 'Sent a test email'],
  ['POST', /^billing\/voucher$/, 'Redeemed a voucher'], ['POST', /^owner\/vouchers$/, 'Generated plan vouchers'], ['DELETE', /^owner\/vouchers\/(\d+)$/, 'Disabled voucher #$1'], ['POST', /^owner\/ganap\/.+$/, 'Matched or dismissed a Ganap payment'],
];
if (!all('PRAGMA table_info(audit)').some((c) => c.name === 'client_name')) db.exec('ALTER TABLE audit ADD COLUMN client_name TEXT');
// The client's name is written into the log line itself, so the line still says which client after that client is deleted.
function audit(user, clientId, action, clientName) {
  try {
    const cid = clientId ? Number(clientId) : null;
    if (cid && clientName === undefined) clientName = (get('SELECT name FROM clients WHERE id=? AND firm_id=?', cid, user.firm_id) || {}).name;
    run('INSERT INTO audit(firm_id,user_id,user_name,client_id,client_name,action,at) VALUES(?,?,?,?,?,?,?)', user.firm_id, user.id, user.name, cid, clientName || null, String(action).slice(0, 200), now());
  } catch (e) { console.error('audit', e.message); }
}
function auditRequest(user, clientId, method, pathname) {
  const p = pathname.replace(/^\/api\//, '');
  for (const [m, re, label] of AUDIT) { const hit = m === method && re.exec(p); if (hit) return audit(user, clientId, label.replace('$1', hit[1] || '')); }
  audit(user, clientId, `${method} ${p}`);
}
// A client is looked up only inside the same firm: an id alone must never pull in another firm's client name.
const AUDIT_ROWS = "SELECT a.id, a.at, a.user_name, a.action, COALESCE(c.name, a.client_name) client FROM audit a LEFT JOIN clients c ON c.id=a.client_id AND c.firm_id=a.firm_id WHERE a.firm_id=?";
route('GET', '/api/audit', ({ firm, query }) => {
  const before = Math.max(0, Math.trunc(Number(query.before)) || 0); // "Load older": rows with an id below this one
  return all(`${AUDIT_ROWS} AND (?=0 OR a.id<?) ORDER BY a.id DESC LIMIT 500`, firm.id, before, before);
}, { admin: true });
// Start-up tidying, in this order. First: ids that old log lines, payments or entries still mention are never handed out again.
for (const [table, refs] of [['firms', ['audit.firm_id', 'ganap_events.firm_id']], ['users', ['audit.user_id', 'recons.created_by', 'journals.created_by']], ['clients', ['audit.client_id']], ['billing', []]]) {
  const used = Math.max(...refs.map((r) => { const [t, col] = r.split('.'); return get(`SELECT COALESCE(MAX(${col}),0) m FROM ${t}`).m; }), get(`SELECT COALESCE(MAX(id),0) m FROM ${table}`).m);
  run('INSERT INTO seq(name,next) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET next=MAX(next,excluded.next)', table, used + 1);
}
// Then: log lines of firms that no longer exist carry the name of whoever deleted them, so they go.
run('DELETE FROM audit WHERE firm_id<>0 AND firm_id NOT IN (SELECT id FROM firms)');

// period lock: nothing dated on or before the lock date can be added or removed
function openPeriod(cid, date) {
  const c = get('SELECT lock_date FROM clients WHERE id=?', cid);
  if (c && c.lock_date && date <= c.lock_date) bad(`The books are locked through ${c.lock_date}. Entries dated on or before that cannot be added or removed. A firm admin can change the lock date in Journal & Books.`);
}
route('PUT', '/api/c/:cid/lock', ({ client, body }) => {
  const d = body.lock_date ? needDate(body.lock_date) : null;
  if (d && d > today()) bad('The lock date cannot be in the future');
  run('UPDATE clients SET lock_date=? WHERE id=?', d, client.id);
}, { admin: true });

// passwords
function setPassword(userId, pw) {
  const owner = !!(get('SELECT is_owner FROM users WHERE id=?', userId) || {}).is_owner;
  pw = pwOf(pw);
  if (pw.length < (owner ? OWNER_PW : 8)) bad(owner ? `The platform owner's password must be at least ${OWNER_PW} characters` : 'Password must be at least 8 characters');
  run('UPDATE users SET pass=? WHERE id=?', hashPass(pw), userId);
  run('DELETE FROM sessions WHERE user_id=?', userId); // every sign-in of this user ends, including a cookie someone may have copied
}
route('POST', '/api/password', ({ user, body, req, res }) => {
  throttle('pw:' + user.id);
  if (!checkPass(pwOf(body.current), user.pass)) bad('Current password is wrong');
  if (mailReady()) { // with email set up, a code sent to the account's email is needed as well
    const pw = pwOf(body.password);
    if (pw.length < (user.is_owner ? OWNER_PW : 8)) bad(user.is_owner ? `The platform owner's password must be at least ${OWNER_PW} characters` : 'Password must be at least 8 characters');
    useOtp('pw:' + user.id, body.otp);
  }
  setPassword(user.id, body.password);
  startSession(req, res, user.id); // this device stays signed in, on a new cookie
  mailPwNotice(user);
});
/* ---------- email (SMTP, e.g. Purelymail) and one-time codes for passwords ----------
   Set on the host: KWENTAKO_SMTP_USER and KWENTAKO_SMTP_PASS (the mailbox, e.g. noreply@magia.ph, and its password).
   Optional: KWENTAKO_SMTP_HOST (smtp.purelymail.com), KWENTAKO_SMTP_PORT (465), KWENTAKO_MAIL_FROM (the mailbox).
   Without them, passwords change as before (current password only) and "Forgot password?" is not offered. */
function mailCfg() {
  const e = process.env, host = String(e.KWENTAKO_SMTP_HOST || 'smtp.purelymail.com').trim(), port = Number(e.KWENTAKO_SMTP_PORT) || 465;
  const local = host === '127.0.0.1' || host === 'localhost'; // plain, unencrypted SMTP only to this computer (the tests)
  const secure = e.KWENTAKO_SMTP_SECURE === 'none' && local ? 'none' : port === 465 ? 'tls' : 'starttls';
  const user = String(e.KWENTAKO_SMTP_USER || '').trim(), pass = String(e.KWENTAKO_SMTP_PASS || '');
  return { host, port, secure, user, pass, from: String(e.KWENTAKO_MAIL_FROM || user).trim() };
}
const mailReady = () => { const c = mailCfg(); return !!(c.user && c.pass && /^[^@\s<>]+@[^@\s<>]+$/.test(c.from)); };
// A small SMTP client: implicit TLS (465) or STARTTLS (587), AUTH PLAIN, one message to one address.
async function smtpSend(cfg, to, message) {
  const tls = require('node:tls'), net = require('node:net');
  let sock, buf = '', lines = [], wake = null, dead = null;
  const queue = [], poke = () => { if (wake) { const w = wake; wake = null; w(); } };
  const attach = (s) => {
    s.setTimeout(20000, () => s.destroy(new Error('the mail server did not answer in time')));
    s.on('data', (d) => {
      buf += d.toString('utf8'); let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); lines.push(line);
        if (!/^\d{3}-/.test(line)) { queue.push({ code: Number(line.slice(0, 3)), text: lines.join(' | ') }); lines = []; poke(); }
      }
    });
    s.on('error', (e) => { dead = e; poke(); }); s.on('close', () => { dead = dead || new Error('the mail server closed the connection'); poke(); });
  };
  const next = async () => { while (!queue.length) { if (dead) throw dead; await new Promise((r) => (wake = r)); } return queue.shift(); };
  const cmd = async (line, ok, label) => { if (line != null) sock.write(line + '\r\n'); const r = await next(); if (!ok.includes(r.code)) throw new Error(`${label || line.split(' ')[0]} refused: ${r.text.slice(0, 200)}`); return r; };
  sock = await new Promise((ok, no) => {
    const s = cfg.secure === 'tls' ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host }) : net.connect({ host: cfg.host, port: cfg.port });
    s.once(cfg.secure === 'tls' ? 'secureConnect' : 'connect', () => ok(s)); s.once('error', no);
  });
  attach(sock);
  try {
    await cmd(null, [220], 'greeting');
    await cmd('EHLO kwentako', [250]);
    if (cfg.secure === 'starttls') {
      await cmd('STARTTLS', [220]);
      for (const ev of ['data', 'error', 'close', 'timeout']) sock.removeAllListeners(ev);
      sock = await new Promise((ok, no) => { const t = tls.connect({ socket: sock, servername: cfg.host }, () => ok(t)); t.once('error', no); });
      attach(sock);
      await cmd('EHLO kwentako', [250]);
    }
    await cmd('AUTH PLAIN ' + Buffer.from(`\0${cfg.user}\0${cfg.pass}`).toString('base64'), [235], 'sign-in to the mail server');
    await cmd(`MAIL FROM:<${cfg.from}>`, [250]);
    await cmd(`RCPT TO:<${to}>`, [250, 251]);
    await cmd('DATA', [354]);
    await cmd(message.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..') + '\r\n.', [250], 'the message');
    sock.write('QUIT\r\n');
  } finally { sock.end(); }
}
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function sendMail(to, subject, text, html) {
  const cfg = mailCfg();
  if (!/^[^@\s<>]+@[^@\s<>]+$/.test(to)) throw new Error('invalid recipient');
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n');
  const enc = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`);
  const bnd = 'kk-' + crypto.randomBytes(12).toString('hex');
  const msg = [`From: KwentaKo <${cfg.from}>`, `To: <${to}>`, `Subject: ${enc(subject)}`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomBytes(16).toString('hex')}@${cfg.from.split('@')[1]}>`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${bnd}"`, '',
    `--${bnd}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64(text),
    `--${bnd}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64(html), `--${bnd}--`, ''].join('\r\n');
  await smtpSend(cfg, to, msg);
}
const mailHtml = (title, body) => `<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#0d1a16">
  <div style="font-size:20px;font-weight:800;margin-bottom:16px">Kwenta<span style="color:#0b8a62">Ko</span></div><h2 style="font-size:18px;margin:0 0 12px">${title}</h2>${body}
  <p style="color:#5d6e67;font-size:12px;margin-top:28px;border-top:1px solid #e2e7e5;padding-top:12px">KwentaKo · Powered by MAGIA Philippines</p></div>`;
function mailCode(u, code, reset) {
  const what = reset ? 'reset your KwentaKo password' : 'change your KwentaKo password';
  return sendMail(u.email, `${code} is your KwentaKo code`,
    `Hi ${u.name},\n\nYour code to ${what} is:\n\n${code}\n\nIt expires in 10 minutes and works once. If you did not ask for it, ignore this email: your password stays the same.\n\nKwentaKo · Powered by MAGIA Philippines`,
    mailHtml('Your one-time code', `<p>Hi ${escHtml(u.name)},</p><p>Your code to ${what} is:</p><p style="font-size:32px;font-weight:800;letter-spacing:8px;background:#e5f6ef;color:#075a40;border-radius:12px;padding:14px 18px;text-align:center">${code}</p><p>It expires in 10 minutes and works once. If you did not ask for it, ignore this email: your password stays the same.</p>`));
}
// after a change, a notice to the account's email, so a change the person did not make does not go unseen
function mailPwNotice(u) {
  if (!mailReady()) return;
  sendMail(u.email, 'Your KwentaKo password was changed',
    `Hi ${u.name},\n\nThe password of your KwentaKo account (${u.email}) was changed on ${new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' })} (Philippine time).\n\nIf this was you, there is nothing to do. If it was not, reset your password right away with "Forgot password?" on the sign-in page and tell your firm admin.\n\nKwentaKo · Powered by MAGIA Philippines`,
    mailHtml('Your password was changed', `<p>Hi ${escHtml(u.name)},</p><p>The password of your KwentaKo account (${escHtml(u.email)}) was changed on ${escHtml(new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' }))} (Philippine time).</p><p>If this was you, there is nothing to do. If it was not, reset your password right away with <b>Forgot password?</b> on the sign-in page and tell your firm admin.</p>`))
    .catch((e) => console.error('password notice email:', e.message));
}
const maskEmail = (e) => e.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '*'.repeat(Math.min(6, Math.max(2, b.length))) + c);
// one-time codes: 6 digits, 10 minutes, one use, 5 wrong tries; only a hash is kept
db.exec('CREATE TABLE IF NOT EXISTS otps(key TEXT PRIMARY KEY, code TEXT NOT NULL, expires TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0)');
function newOtp(key) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  run('INSERT INTO otps(key,code,expires,tries) VALUES(?,?,?,0) ON CONFLICT(key) DO UPDATE SET code=excluded.code, expires=excluded.expires, tries=0', key, sha(key + ':' + code), new Date(Date.now() + 10 * 60000).toISOString());
  return code;
}
// keep: check the code (wrong tries still count) but leave it for one more step; the caller deletes it
function useOtp(key, code, keep) {
  const o = get('SELECT * FROM otps WHERE key=?', key), c = String(code ?? '').replace(/\s/g, '');
  if (!o || o.expires < now()) bad('The code has expired or was not requested. Ask for a new code.');
  if (o.tries >= 5) bad('Too many wrong codes. Ask for a new code.');
  if (!/^\d{6}$/.test(c) || !crypto.timingSafeEqual(Buffer.from(sha(key + ':' + c)), Buffer.from(o.code))) {
    run('UPDATE otps SET tries=tries+1 WHERE key=?', key);
    bad('The code is wrong. Use the code in the latest email from KwentaKo.');
  }
  if (!keep) run('DELETE FROM otps WHERE key=?', key);
}
// signed in: email a code before the password can be changed
route('POST', '/api/password/otp', async ({ user }) => {
  if (!mailReady()) bad('Email is not set up on this server');
  throttle('otp:' + user.id, 3);
  const code = newOtp('pw:' + user.id);
  try { await mailCode(user, code, false); } catch (e) { console.error('code email:', e.message); throw new HttpError(502, 'The email could not be sent. Try again in a few minutes.'); }
  return { sent_to: maskEmail(user.email) };
});
// signed out: "Forgot password?". The answer is the same whether or not the email has an account, and the email
// goes out after the answer, so neither the words nor the time it takes tell anyone which emails are registered.
route('POST', '/api/password/forgot', async ({ body, req }) => {
  if (!mailReady()) bad('Password reset by email is not available yet. Ask your firm admin to reset your password.');
  const email = str(body.email, 120).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad('Enter a valid email address');
  throttle('forgot-ip:' + ipKey(clientIp(req)), 10);
  await humanCheck(req, body);
  const u = get('SELECT * FROM users WHERE email=?', email);
  if (u && recent('forgot:' + email).length < 3) {
    hit('forgot:' + email);
    const code = newOtp('reset:' + u.id);
    setImmediate(() => { // after the reply, so a registered email takes no longer to answer than any other
      audit(u, null, 'Asked for a password reset code by email');
      mailCode(u, code, true).catch((e) => console.error('reset code email:', e.message));
    });
  }
  return { ok: true };
}, { public: true });
route('POST', '/api/password/reset', async ({ body, req, res }) => {
  const email = str(body.email, 120).toLowerCase(), pw = pwOf(body.password);
  throttle('reset-ip:' + ipKey(clientIp(req)), 20);
  await humanCheck(req, body);
  // Every failure before a correct code gets the same answer, so this form cannot tell anyone which emails have an
  // account, or which one is the platform owner's (whose password needs 12+ characters).
  if (pw.length < 8) bad('Password must be at least 8 characters');
  const u = get('SELECT * FROM users WHERE email=?', email), same = 'The code is wrong or has expired. Use the code in the latest email from KwentaKo, or ask for a new one.';
  if (!u) bad(same);
  try { useOtp('reset:' + u.id, body.otp, true); } catch (e) { if (e instanceof HttpError && e.status === 400) bad(same); throw e; }
  if (u.is_owner && pw.length < OWNER_PW) bad(`The platform owner's password must be at least ${OWNER_PW} characters`); // only someone with the right code sees this; the code still works
  run('DELETE FROM otps WHERE key=?', 'reset:' + u.id);
  setPassword(u.id, pw); // ends every other sign-in of this account
  startSession(req, res, u.id); rememberDevice(req, res, u.id);
  knownIps.set(u.id, [clientIp(req)].concat((knownIps.get(u.id) || []).filter((x) => x !== clientIp(req))).slice(0, 5));
  audit(u, null, 'Reset own password with an email code');
  mailPwNotice(u);
}, { public: true });
// Owner Console: check the mailbox settings by sending a test email to the owner
route('POST', '/api/owner/mail-test', async ({ user }) => {
  if (!mailReady()) bad('Set KWENTAKO_SMTP_USER and KWENTAKO_SMTP_PASS on the host first');
  throttle('mailtest:' + user.id, 5);
  try { await sendMail(user.email, 'KwentaKo test email', `This is a test from KwentaKo. Email is working: password codes will be sent from ${mailCfg().from}.`, mailHtml('Email is working', `<p>Password codes will be sent from <b>${escHtml(mailCfg().from)}</b>.</p>`)); }
  catch (e) { throw new HttpError(502, 'Sending failed: ' + e.message); }
  return { sent_to: user.email, from: mailCfg().from };
}, { owner: true });

route('POST', '/api/users/:id/password', ({ firm, user, params, body }) => {
  const u = get('SELECT * FROM users WHERE id=? AND firm_id=?', Number(params.id), firm.id);
  if (!u || u.id === user.id || u.is_owner) bad('Choose another member of your team');
  setPassword(u.id, body.password);
}, { admin: true });
route('POST', '/api/owner/firms/:id/reset-password', ({ params }) => {
  const u = get("SELECT * FROM users WHERE firm_id=? AND role='admin' AND is_owner=0 ORDER BY id LIMIT 1", Number(params.id));
  if (!u) bad('This firm has no admin account to reset');
  const temp = crypto.randomBytes(9).toString('base64url');
  setPassword(u.id, temp);
  auditFirm(u.firm_id, `KwentaKo support reset the password of ${u.email}`); // the firm sees it in its own Activity Log
  return { email: u.email, name: u.name, temp }; // shown once to the platform owner, never stored in plain text
}, { owner: true });

// data portability and erasure (Data Privacy Act: rights to access, portability and erasure)
function firmData(firm) {
  const rows = (sql, id) => all(sql, id);
  return { exported_at: now(), format: 'kwentako-export-1', firm: { id: firm.id, name: firm.name, address: firm.address, plan: firm.plan, plan_expires: firm.plan_expires, created_at: firm.created_at },
    users: rows('SELECT id,name,email,phone,position,role,created_at,agreed_at,source,marketing,marketing_at FROM users WHERE firm_id=?', firm.id),
    billing: rows('SELECT plan,months,amount,ref_no,status,note,created_at,decided_at FROM billing WHERE firm_id=?', firm.id),
    clients: rows('SELECT * FROM clients WHERE firm_id=?', firm.id).map((c) => Object.assign(c, {
      accounts: rows('SELECT * FROM accounts WHERE client_id=?', c.id), contacts: rows('SELECT * FROM contacts WHERE client_id=?', c.id),
      journals: rows('SELECT * FROM journals WHERE client_id=?', c.id).map((j) => Object.assign(j, { lines: rows('SELECT account_id,debit,credit,recon_id FROM lines WHERE journal_id=?', j.id) })),
      sales: rows('SELECT * FROM sales WHERE client_id=?', c.id), purchases: rows('SELECT * FROM purchases WHERE client_id=?', c.id), payments: rows('SELECT * FROM payments WHERE client_id=?', c.id),
      filings: rows('SELECT * FROM filings WHERE client_id=?', c.id), reconciliations: rows('SELECT * FROM recons WHERE client_id=?', c.id),
      employees: rows('SELECT * FROM employees WHERE client_id=?', c.id), payroll_runs: rows('SELECT * FROM payruns WHERE client_id=?', c.id).map((r) => Object.assign(r, { payslips: rows('SELECT * FROM payslips WHERE run_id=?', r.id) })),
      fixed_assets: rows('SELECT * FROM assets WHERE client_id=?', c.id), depreciation_runs: rows('SELECT * FROM deprs WHERE client_id=?', c.id).map((d) => Object.assign(d, { lines: rows('SELECT asset_id,amount FROM depr_lines WHERE depr_id=?', d.id) })) })),
    tasks: rows('SELECT * FROM tasks WHERE firm_id=?', firm.id), billing_statements: rows('SELECT * FROM fee_bills WHERE firm_id=?', firm.id),
    activity_log: all(`${AUDIT_ROWS} ORDER BY a.id`, firm.id).map((a) => ({ at: a.at, user: a.user_name, client: a.client, action: a.action })),
    note: 'Amounts are in centavos. Times are in UTC.' };
}
route('GET', '/api/export', ({ firm, user }) => { audit(user, null, 'Downloaded a full copy of the firm data'); return firmData(firm); }, { admin: true });
route('POST', '/api/firm/delete', ({ firm, user, body, res, flags }) => {
  throttle('pw:' + user.id); // same budget as a password change: this route must not be a faster way to test passwords
  if (holdsOwner(firm.id)) bad('The firm that holds the platform owner account cannot be deleted here');
  if (!checkPass(pwOf(body.password), user.pass)) bad('Password is wrong');
  if (str(body.confirm, 150).toLowerCase() !== firm.name.toLowerCase()) bad('Type the firm name exactly to confirm');
  tx(() => {
    // What the operator received stays on record (tax and accounting rules); the payer's name and email do not.
    run("INSERT INTO billing_archive(firm_name,plan,months,amount,ref_no,note,created_at,decided_at,deleted_at) SELECT ?,plan,months,amount,ref_no,note,created_at,decided_at,? FROM billing WHERE firm_id=? AND status='approved'", firm.name, now(), firm.id);
    run("UPDATE ganap_events SET email='', name='' WHERE firm_id=? OR email IN (SELECT email FROM users WHERE firm_id=?)", firm.id, firm.id);
    run('DELETE FROM audit WHERE firm_id=?', firm.id); run('DELETE FROM firms WHERE id=?', firm.id);
    run('INSERT INTO audit(firm_id,action,at) VALUES(0,?,?)', 'A firm deleted its account and all of its data', now());
  });
  flags.noAudit = true; // the firm and its log are gone: a line written now would be an orphan with the admin's name on it
  res.setHeader('Set-Cookie', 'kk_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
}, { admin: true });

// who operates the service, shown on the Terms and Privacy pages (set in the Owner Console)
const LEGAL = ['legal_name', 'legal_address', 'legal_email', 'legal_dpo'];
route('GET', '/api/legal', () => Object.fromEntries(LEGAL.map((k) => [k.slice(6), legal(k)])), { public: true });

// daily backup of the whole database into data/backups (keeps the newest 14)
function backup() {
  try {
    const dir = path.join(DATA, 'backups'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `kwentako-${today()}.db`);
    // A backup never fills the disk: it is skipped (and logged) unless there is room for it twice over.
    let room = Infinity; try { const st = fs.statfsSync(dir); room = st.bavail * st.bsize; } catch { /* not supported here: go ahead */ }
    const dbSize = fs.statSync(path.join(DATA, 'kwentako.db')).size;
    if (!fs.existsSync(file) && room < dbSize * 2 + 50e6) console.error(`backup skipped: only ${Math.round(room / 1e6)} MB free on the data disk`);
    else if (!fs.existsSync(file)) db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    // the newest 14, and none older than 30 days (the Privacy Policy promises deleted data leaves the backups within 30 days)
    const cutoff = ymd(new Date(Date.now() - 30 * 864e5));
    const old = fs.readdirSync(dir).filter((f) => /^kwentako-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().filter((f, i) => i >= 14 || f.slice(9, 19) < cutoff);
    for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  } catch (e) { console.error('backup failed:', e.message); }
}
// one-time: move existing pending deadlines off weekends
if (setting('mig_weekend') !== '1') {
  for (const f of all("SELECT id, due_date FROM filings WHERE status='pending'")) { const d = workday(f.due_date); if (d !== f.due_date) run('UPDATE filings SET due_date=? WHERE id=?', d, f.id); }
  run("INSERT INTO settings(key,value) VALUES('mig_weekend','1') ON CONFLICT(key) DO UPDATE SET value='1'");
}
// one-time: the old version handed out the id of a deleted firm again, so that firm's last log line (with its admin's name)
// could show up in the newer firm. No firm has log lines from before it existed.
if (setting('mig_audit_age') !== '1') {
  run('DELETE FROM audit WHERE firm_id<>0 AND at < (SELECT created_at FROM firms f WHERE f.id=audit.firm_id)');
  run("INSERT INTO settings(key,value) VALUES('mig_audit_age','1') ON CONFLICT(key) DO UPDATE SET value='1'");
}

// expired sign-ins are of no use to anyone
function housekeeping() { try { run('DELETE FROM sessions WHERE expires<?', now()); } catch (e) { console.error('housekeeping failed:', e.message); } backup(); }

// for the host's health check and for uptime monitors
route('GET', '/api/health', () => ({ ok: true, db: get('SELECT COUNT(*) n FROM firms').n >= 0 }), { public: true });

if (require.main === module) { housekeeping(); setInterval(housekeeping, 6 * 3600 * 1000).unref(); }

// A bug in one request must not take the whole service down for every firm.
if (require.main === module) {
  const stamp = () => new Date().toISOString();
  process.on('uncaughtException', (e) => console.error(stamp(), 'uncaught:', e));
  process.on('unhandledRejection', (e) => console.error(stamp(), 'unhandled:', e));
  const stop = () => { publicServer.close(); server.close(() => { try { db.close(); } catch {} process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
if (require.main === module) {
  server.on('error', (e) => { console.error(`cannot listen on port ${PORT}: ${e.message}`); process.exit(1); }); // e.g. another copy is already running
  server.listen(PORT, () => console.log(`KwentaKo running at http://localhost:${PORT}`));
  // The public door: loopback only, so nothing but an HTTPS tunnel on this computer can reach it.
  const PUBLIC_PORT = Number(process.env.KWENTAKO_PUBLIC_PORT) || 0;
  if (PUBLIC_PORT && PUBLIC_PORT !== PORT) {
    publicServer.on('error', (e) => console.error('public listener failed:', e.message));
    publicServer.listen(PUBLIC_PORT, '127.0.0.1', () => console.log(`KwentaKo public door at http://127.0.0.1:${PUBLIC_PORT} (point the HTTPS tunnel here)`));
  }
}
module.exports = { server, publicServer, db, backup };
