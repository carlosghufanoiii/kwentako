'use strict';
/* End-to-end test: runs the server on a temp database and checks the accounting and tax numbers. */
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwentako-test-'));
process.env.KWENTAKO_DATA = dir;
const { server, publicServer, db, backup } = require('./server.js');
const Tax = require('./public/tax.js');

let base, jar = '';
async function call(method, url, body, useJar = true) {
  const r = await fetch(base + url, { method, headers: Object.assign(method === 'GET' ? {} : { 'Content-Type': 'application/json' }, useJar && jar ? { cookie: jar } : {}), body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const sc = r.headers.get('set-cookie');
  if (sc && useJar) jar = sc.split(';')[0];
  return { status: r.status, data: await r.json() };
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
let n = 0; const t = (name) => console.log(`ok ${++n} - ${name}`);

// Runs in a child process started with KWENTAKO_OWNER_EMAIL and KWENTAKO_IP_HEADER set (see the last test group).
// Runs in a child process started with Turnstile keys and a stand-in for Cloudflare's check (see the last test group).
async function captchaCheck() {
  const post = async (url, body) => { const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; };
  assert.equal((await (await fetch(base + '/api/captcha')).json()).site_key, 'site-test');
  const reg = (email, captcha) => post('/api/register', { firm: 'F ' + email, name: 'N', email, password: 'password1234', agree: true, captcha });
  const none = await reg('cap@test.ph');
  assert.equal(none.status, 400); assert.match(none.data.error, /I am human/);
  assert.equal((await reg('cap@test.ph', 'bad-token')).status, 400);
  assert.equal((await reg('cap@test.ph', 'good-token')).status, 200);
  const again = await reg('cap@test.ph');
  assert.match(again.data.error, /I am human/);                         // no "already registered" answer without the check
  assert.equal((await post('/api/login', { email: 'cap@test.ph', password: 'password1234' })).status, 400);
  assert.equal((await post('/api/login', { email: 'cap@test.ph', password: 'wrong-password', captcha: 'good-token' })).status, 401);
  assert.equal((await post('/api/login', { email: 'cap@test.ph', password: 'password1234', captcha: 'good-token' })).status, 200);
  const errs = []; const ce = console.error; console.error = (...a) => errs.push(a.join(' '));
  const out = await post('/api/login', { email: 'cap@test.ph', password: 'password1234', captcha: 'outage' }); // Cloudflare cannot be reached
  console.error = ce;
  assert.equal(out.status, 200); assert.ok(errs.some((e) => e.includes('human check unreachable')));
  console.log('captcha-check ok');
  server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true });
}
async function envCheck() {
  await new Promise((r) => publicServer.listen(0, '127.0.0.1', r));
  const pub = 'http://127.0.0.1:' + publicServer.address().port;
  const reg = async (root, email, headers = {}) => {
    const r = await fetch(root + '/api/register', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify({ firm: 'Firm of ' + email, name: 'N', email, password: 'password1234', agree: true }) });
    const c = (r.headers.get('set-cookie') || '').split(';')[0];
    return { status: r.status, me: await (await fetch(root + '/api/me', { headers: Object.assign({ cookie: c }, headers) })).json() };
  };
  const a = await reg(pub, 'early@test.ph', { 'CF-Connecting-IP': '198.51.100.20', 'X-Forwarded-For': '1.2.3.4, 10.0.0.1' });
  assert.equal(a.me.user.is_owner, false);                       // with a pinned owner email, the first account is NOT the platform owner
  assert.equal(a.me.seen_from, '198.51.100.20');                 // on the public side the visitor address comes from the named header
  const b = await reg(pub, 'boss@test.ph', { 'CF-Connecting-IP': 'not an ip', 'X-Forwarded-For': '1.2.3.4, 10.0.0.1' });
  assert.equal(b.me.user.is_owner, true);                        // the pinned email becomes the owner whenever it registers
  assert.equal(b.me.seen_from, '10.0.0.1');                      // a malformed header value falls back to the proxy's own X-Forwarded-For entry
  const c = await reg(pub, 'late@test.ph', { 'CF-Connecting-IP': '198.51.100.22' });
  assert.equal(c.me.user.is_owner, false);                       // there is only ever one owner
  const d = await reg(base, 'local@test.ph', { 'CF-Connecting-IP': '198.51.100.21' });
  assert.equal(d.me.user.is_owner, false); assert.notEqual(d.me.seen_from, '198.51.100.21');   // the local port ignores visitor-supplied headers
  console.log('env-check ok');
  publicServer.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true });
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
  if (process.argv[2] === 'env-check') return envCheck();
  if (process.argv[2] === 'captcha-check') return captchaCheck();

  // --- tax engine ---
  assert.equal(Tax.graduated(250000), 0);
  assert.equal(Tax.graduated(400000), 22500);
  assert.equal(Tax.graduated(1000000), 152500);
  assert.equal(Tax.graduated(10000000), 2902500);
  assert.equal(Tax.individual({ method: '8pct', sales: 1000000 }).taxDue, 60000);
  assert.equal(Tax.individual({ method: '8pct', sales: 1000000, compensation: 300000 }).taxDue, 80000 + 7500);
  assert.equal(Tax.individual({ method: 'osd', sales: 1000000 }).taxDue, Tax.graduated(600000));
  assert.equal(Tax.corporate({ sales: 10000000, cogs: 4000000, expenses: 3000000, totalAssets: 50000000 }).taxDue, 600000);
  assert.equal(Tax.corporate({ sales: 20000000, cogs: 4000000, expenses: 6000000, totalAssets: 50000000 }).taxDue, 2500000);
  assert.equal(Tax.corporate({ sales: 10000000, cogs: 4000000, expenses: 5900000, applyMcit: true }).basis, 'MCIT');
  assert.deepEqual(Tax.vatSplit(112000, true), { net: 100000, vat: 12000, gross: 112000 });
  assert.deepEqual(Tax.sss(30000), { msc: 30000, ee: 1500, er: 3030, ec: 30 });
  assert.equal(Tax.sss(4000).msc, 5000); assert.equal(Tax.sss(50000).msc, 35000); assert.equal(Tax.sss(5250).msc, 5500);
  assert.equal(Tax.philhealth(30000).ee, 750); assert.equal(Tax.philhealth(200000).ee, 2500);
  assert.equal(Tax.pagibig(30000).ee, 200);
  const pay = Tax.payroll({ monthlyBasic: 30000, period: 'monthly' });
  assert.equal(pay.eeContrib, 2450); assert.equal(pay.taxable, 27550); assert.equal(pay.tax, Tax.r2((27550 - 20833) * 0.15));
  assert.equal(Tax.penalties({ taxDue: 10000, dueDate: '2026-01-01', payDate: '2027-01-01' }).total, 10000 + 2500 + 1200);
  assert.equal(Tax.penalties({ taxDue: 10000, dueDate: '2026-01-01', payDate: '2027-01-01', tier: 'micro' }).total, 10000 + 1000 + 600);
  assert.equal(Tax.realPropertySale({ sellingPrice: 1000000, zonalValue: 1500000 }).total, 90000 + 22500);
  t('tax engine');

  // --- auth & plan limits ---
  assert.equal((await call('GET', '/api/me')).status, 401);
  await ok('POST', '/api/register', { agree: true, firm: 'Test CPA', name: 'Ana Test', email: 'ana@test.ph', password: 'owner-pass-001' });
  let me = await ok('GET', '/api/me');
  assert.equal(me.firm.plan, 'free'); assert.equal(me.user.is_owner, true);
  const y = new Date().getFullYear();
  const { id: cid } = await ok('POST', '/api/clients', { name: 'VAT Corp', entity_type: 'corporation', tax_type: 'vat', withholds_ewt: true });
  await ok('POST', '/api/clients', { name: 'Second' }); await ok('POST', '/api/clients', { name: 'Third' });
  assert.equal((await call('POST', '/api/clients', { name: 'Fourth' })).status, 402);
  t('auth, free plan client limit');

  // --- books ---
  const C = `/api/c/${cid}`;
  const accts = await ok('GET', C + '/accounts');
  const A = (code) => accts.find((a) => a.code === code).id;
  await ok('POST', C + '/journals', { date: `${y}-01-02`, memo: 'Capital', lines: [{ account_id: A('1010'), debit: 500000 }, { account_id: A('3000'), credit: 500000 }] });
  assert.equal((await call('POST', C + '/journals', { date: `${y}-01-02`, lines: [{ account_id: A('1010'), debit: 5 }, { account_id: A('3000'), credit: 4 }] })).status, 400);
  const sale = await ok('POST', C + '/sales', { date: `${y}-01-10`, invoice_no: 'SI-1', contact_name: 'Buyer Inc', amount: 112000, vat_class: 'vatable', inclusive: true, cwt_rate: 1, terms: 'credit' });
  await ok('POST', C + '/sales', { date: `${y}-02-10`, invoice_no: 'SI-2', contact_name: 'Buyer Inc', amount: 50000, vat_class: 'zero', terms: 'cash', cash_account_id: A('1010') });
  await ok('POST', C + '/purchases', { date: `${y}-01-15`, ref_no: 'R-1', contact_name: 'Landlord Corp', contact_tin: '111', amount: 22400, vat_class: 'vatable', category: 'services', atc: 'WC100', ewt_rate: 5, account_id: A('6020'), terms: 'cash', cash_account_id: A('1010') });
  await ok('POST', C + '/purchases', { date: `${y}-03-01`, ref_no: 'R-2', contact_name: 'Goods Co', amount: 56000, vat_class: 'vatable', category: 'goods', account_id: A('5000'), terms: 'credit' });
  await ok('POST', C + '/payments', { kind: 'sale', doc_id: sale.id, date: `${y}-01-20`, amount: 50000, cash_account_id: A('1010') });
  assert.equal((await call('POST', C + '/payments', { kind: 'sale', doc_id: sale.id, date: `${y}-01-20`, amount: 999999 })).status, 400);

  const R = { from: `${y}-01-01`, to: `${y}-12-31` }, qs = (o) => '?' + new URLSearchParams(o);
  const tb = await ok('GET', C + '/reports/tb' + qs(R));
  const sum = (k) => Math.round(tb.rows.reduce((s, r) => s + r[k], 0) * 100) / 100;
  assert.equal(sum('debit'), sum('credit'));
  const is = await ok('GET', C + '/reports/is' + qs(R));
  assert.equal(is.totals.revenue, 150000); assert.equal(is.totals.cogs, 50000); assert.equal(is.totals.opex, 20000); assert.equal(is.totals.net, 80000);
  const bs = await ok('GET', C + '/reports/bs' + qs(R));
  assert.equal(bs.totals.assets, Math.round((bs.totals.liabilities + bs.totals.equity) * 100) / 100);
  const sales = await ok('GET', C + '/sales' + qs(R));
  assert.equal(sales.find((s) => s.id === sale.id).balance, 112000 - 1000 - 50000);
  const gl = await ok('GET', C + '/reports/gl' + qs(Object.assign({ account: A('1010') }, R)));
  assert.equal(gl.closing, 500000 + 50000 - (22400 - 1000) + 50000);
  assert.equal((await ok('GET', C + '/reports/aging?kind=ar')).length, 1);
  t('posting, trial balance, statements, ledger, aging');

  // --- tax from books ---
  const vat = await ok('GET', C + `/tax/vat?year=${y}&q=1`);
  assert.equal(vat.outputVat, 12000); assert.equal(vat.inputVat, 2400 + 6000); assert.equal(vat.net, 3600); assert.equal(vat.sales.zero.net, 50000);
  const ewt = await ok('GET', C + `/tax/ewt?year=${y}&q=1`);
  assert.equal(ewt.byAtc[0].ewt, 1000); assert.equal(ewt.byAtc[0].atc, 'WC100');
  const inc = await ok('GET', C + `/tax/income?year=${y}&q=1`);
  assert.equal(inc.form, '1702Q'); assert.equal(inc.result.taxableIncome, 80000); assert.equal(inc.result.taxDue, 16000); assert.equal(inc.result.credits, 1000);
  assert.equal((await call('GET', C + `/tax/slsp?year=${y}&q=1`)).status, 402);
  const filings = await ok('GET', C + `/filings?year=${y}`);
  for (const f of ['2550Q', '1702Q', '1702-RT', '0619-E', '1601-EQ']) assert.ok(filings.some((x) => x.form === f), f);
  assert.ok(!filings.some((x) => x.form === '2551Q' || x.form === '1601-C'));
  await ok('PUT', C + `/filings/${filings[0].id}`, { status: 'filed', amount: '1500.50', ref_no: 'X1' });
  t('VAT, EWT, income tax, compliance calendar');

  // --- delete reverses the books ---
  await ok('DELETE', C + '/sales/' + sale.id);
  const is2 = await ok('GET', C + '/reports/is' + qs(R));
  assert.equal(is2.totals.revenue, 50000);
  const tb2 = await ok('GET', C + '/reports/tb' + qs(R));
  assert.equal(tb2.rows.reduce((s, r) => s + r.debit - r.credit, 0).toFixed(2), '0.00');
  t('deleting a document reverses its entries');

  // --- transaction limit on free plan ---
  let blocked = 0;
  for (let i = 0; i < 30; i++) { const r = await call('POST', C + '/sales', { date: `${y}-04-01`, amount: 100, terms: 'cash' }); if (r.status === 402) blocked++; }
  assert.ok(blocked > 0);
  t('free plan monthly transaction limit');

  // --- subscription flow ---
  assert.equal((await call('POST', '/api/billing/pay', { plan: 'pro', months: 12, ref_no: '12' })).status, 400);
  await ok('POST', '/api/billing/pay', { plan: 'pro', months: 12, ref_no: 'GC123456789' });
  const owner = await ok('GET', '/api/owner');
  assert.equal(owner.payments[0].amount, 4990);
  await ok('POST', `/api/owner/payments/${owner.payments[0].id}`, { action: 'approve' });
  me = await ok('GET', '/api/me');
  assert.equal(me.firm.plan, 'pro'); assert.ok(me.features.includes('slsp'));
  await ok('POST', C + '/sales', { date: `${y}-04-02`, amount: 100, terms: 'cash' });
  await ok('GET', C + `/tax/slsp?year=${y}&q=1`);
  const sup = (await ok('GET', C + '/contacts')).find((k) => k.name === 'Landlord Corp');
  const c2307 = await ok('GET', C + `/tax/2307?year=${y}&q=1&contact=${sup.id}`);
  assert.equal(c2307.rows[0].ewt, 1000); assert.equal(c2307.rows[0].monthInQuarter, 1);
  await ok('POST', '/api/demo');
  t('GCash payment, owner approval, paid features, sample client');

  // --- filing center ---
  await ok('PUT', C, { name: 'VAT Corp', entity_type: 'corporation', tax_type: 'vat', withholds_ewt: true, tin: '123-456-789-000', rdo: '44', address: '1 Main St' });
  await ok('POST', C + '/sales', { date: `${y}-03-05`, invoice_no: 'SI-9', contact_name: 'Buyer Inc', contact_tin: '987-654-321-0001', amount: 112000, vat_class: 'vatable', cwt_rate: 2, cwt_atc: 'wc160', terms: 'cash' });
  const fc = await ok('GET', C + `/filing?year=${y}&q=1`);
  assert.deepEqual(fc.sheets.map((s) => s.form), ['2550Q', '1702Q', '0619-E', '0619-E', '1601-EQ']);
  const amt = (form, label) => fc.sheets.find((s) => s.form === form).lines.find((l) => l[0] === label)[1];
  assert.equal(amt('2550Q', 'Total output tax due'), 12000); assert.equal(amt('2550Q', 'Total current input tax'), 8400); assert.equal(amt('2550Q', 'Net VAT payable'), 3600);
  assert.equal(amt('1601-EQ', 'Total taxes withheld for the quarter'), 1000); assert.equal(amt('1601-EQ', 'Remitted with 0619-E, 1st month'), 1000); assert.equal(amt('1601-EQ', 'Tax still due (3rd month)'), 0);
  assert.ok(fc.sheets[0].filing && fc.sheets[0].filing.due_date === (() => { const x = new Date(`${y}-04-25T00:00:00Z`), k = x.getUTCDay(); x.setUTCDate(x.getUTCDate() + (k === 6 ? 2 : k === 0 ? 1 : 0)); return x.toISOString().slice(0, 10); })());
  const fl = Object.fromEntries(fc.files.map((f) => [f.name, f.content.split('\r\n')]));
  assert.deepEqual(Object.keys(fl).sort(), [`123456789000001${y}1601EQ.DAT`, `123456789000003${y}1702Q.DAT`, `123456789P01${y}.DAT`, `123456789P03${y}.DAT`, `123456789S02${y}.DAT`, `123456789S03${y}.DAT`].sort());
  assert.equal(fl[`123456789P01${y}.DAT`][0], `H,P,"123456789","VAT CORP","","","","VAT CORP","1 MAIN ST","",0.00,0.00,20000.00,0.00,0.00,2400.00,2400.00,0.00,044,01/31/${y},12`);
  assert.equal(fl[`123456789P01${y}.DAT`][1], `D,P,,"LANDLORD CORP",,,,,,0,0,20000.00,0,0,2400.00,123456789,01/31/${y}`);
  assert.equal(fl[`123456789S03${y}.DAT`][1], `D,S,"987654321","BUYER INC",,,,,,0,0,100000.00,12000.00,123456789,03/31/${y}`);
  assert.deepEqual(fl[`123456789000001${y}1601EQ.DAT`].slice(0, 3), [`HQAP,H1601EQ,123456789,0000,"VAT CORP",01/${y},044`, `D1,1601EQ,1,111,0000,"LANDLORD CORP",,,,01/${y},WC100,5.00,20000.00,1000.00`, `C1,1601EQ,123456789,0000,01/${y},20000.00,1000.00`]);
  assert.deepEqual(fl[`123456789000003${y}1702Q.DAT`].slice(0, 3), [`HSAWT,H1702Q,123456789,0000,"VAT CORP","","","",03/${y},044`, `DSAWT,D1702Q,1,987654321,0001,"BUYER INC",,,,03/${y},,WC160,2.00,100000.00,2000.00`, `CSAWT,C1702Q,123456789,0000,03/${y},100000.00,2000.00`]);
  assert.ok(fc.files.some((f) => f.warnings.some((w) => w.includes('LANDLORD') || w.includes('Landlord'))));
  const fc2 = await ok('GET', C + `/filing?year=${y}&q=2`);
  assert.equal(fc2.sheets[0].lines.find((l) => l[0] === 'Input tax carried over from previous quarter')[1], 0);
  assert.equal((await call('GET', `/api/c/${cid}/filing?year=${y}&q=1`)).status, 200);
  t('filing center worksheets and DAT files');

  // --- international ---
  assert.deepEqual(Tax.salesTax(109, 9, true), { net: 100, tax: 9, gross: 109 });
  assert.equal(Tax.progressive(50000, [{ upTo: 10000, rate: 0 }, { upTo: 40000, rate: 10 }, { upTo: null, rate: 20 }]).tax, 3000 + 2000);
  assert.equal(Tax.fx({ amount: 1000, bookedRate: 56, settledRate: 58 }).gain, 2000);
  assert.equal(Tax.fx({ amount: 1000, bookedRate: 56, settledRate: 58, payable: true }).gain, -2000);
  assert.equal(Tax.depreciation({ cost: 100000, salvage: 10000, life: 5 }).annual, 18000);
  assert.equal(Tax.depreciation({ cost: 100000, salvage: 10000, life: 5, method: 'ddb' }).rows.at(-1).book, 10000);
  assert.deepEqual(Tax.crossBorder({ amount: 100000, fwtRate: 25, vat: true }), { fwt: 25000, vatWithheld: 12000, remittance: 75000, totalCost: 112000 });
  const { id: sg } = await ok('POST', '/api/clients', { region: 'intl', name: 'Lion Pte Ltd', country: 'Singapore', currency: 'sgd', tax_name: 'GST', tax_rate: 9, entity_type: 'corporation' });
  const sgc = (await ok('GET', '/api/clients')).find((c) => c.id === sg);
  assert.equal(sgc.currency, 'SGD'); assert.equal(sgc.tax_type, 'vat'); assert.equal(sgc.region, 'intl');
  const sgA = await ok('GET', `/api/c/${sg}/accounts`);
  assert.ok(sgA.some((x) => x.name === 'Output GST')); assert.ok(!sgA.some((x) => x.code === '2140'));
  await ok('POST', `/api/c/${sg}/sales`, { date: `${y}-01-05`, amount: 109, vat_class: 'vatable', inclusive: true, terms: 'cash' });
  await ok('POST', `/api/c/${sg}/purchases`, { date: `${y}-01-06`, amount: 200, vat_class: 'vatable', inclusive: false, ewt_rate: 10, atc: 'WHT', account_id: sgA.find((x) => x.code === '6050').id, terms: 'credit' });
  const sgVat = await ok('GET', `/api/c/${sg}/tax/vat?year=${y}&q=1`);
  assert.equal(sgVat.rate, 9); assert.equal(sgVat.name, 'GST'); assert.equal(sgVat.outputVat, 9); assert.equal(sgVat.inputVat, 18);
  assert.equal((await ok('GET', `/api/c/${sg}/tax/ewt?year=${y}&q=1`)).byAtc[0].ewt, 20);
  assert.equal((await ok('GET', `/api/c/${sg}/filings?year=${y}`)).length, 0);
  assert.equal((await call('GET', `/api/c/${sg}/tax/income?year=${y}&q=1`)).status, 400);
  await ok('PUT', `/api/c/${sg}`, { name: 'Lion Pte Ltd', region: 'ph', country: 'Singapore', currency: 'SGD', tax_name: 'GST', tax_rate: 0 });
  const sgc2 = (await ok('GET', '/api/clients')).find((c) => c.id === sg);
  assert.equal(sgc2.region, 'intl'); assert.equal(sgc2.tax_type, 'nonvat');
  t('international tools and international client books');

  // --- tenant isolation ---
  const mine = jar; jar = '';
  await ok('POST', '/api/register', { agree: true, firm: 'Other Firm', name: 'Ben', email: 'ben@test.ph', password: 'password2' });
  assert.equal((await call('GET', C + '/sales')).status, 404);
  assert.equal((await call('GET', '/api/owner')).status, 403);
  assert.equal((await ok('GET', '/api/clients')).length, 0);
  jar = mine;
  assert.equal((await call('POST', '/api/login', { email: 'ana@test.ph', password: 'wrong' }, false)).status, 401);
  t('tenant isolation and access control');

  // --- Pro features: CSV import and bank reconciliation ---
  assert.ok((await ok('GET', '/api/me')).features.includes('import'));
  const salesBefore = (await ok('GET', C + `/sales?from=${y}-01-01&to=${y}-12-31`)).length;
  const good = [{ date: `${y}-02-03`, invoice_no: 'IMP-1', customer: 'Import Buyer', amount: '11,200.00', vat_class: 'vatable', vat_inclusive: 'yes', terms: 'cash', account_code: '4000' },
    { date: `02/04/${y}`, invoice_no: 'IMP-2', customer: 'Import Buyer', amount: '5600', terms: 'credit' }];
  const dry = await ok('POST', C + '/import', { kind: 'sales', rows: good, dry: true });
  assert.equal(dry.valid, 2); assert.equal(dry.imported, 0); assert.equal(dry.total, 16800);
  assert.equal((await ok('GET', C + `/sales?from=${y}-01-01&to=${y}-12-31`)).length, salesBefore);       // a dry run saves nothing
  const badFile = await ok('POST', C + '/import', { kind: 'sales', rows: [good[0], { date: 'next week', amount: 100 }, { date: `${y}-02-05`, amount: 100, account_code: '9999' }] });
  assert.equal(badFile.imported, 0); assert.deepEqual(badFile.errors.map((e) => e.row), [3, 4]);
  assert.equal((await ok('GET', C + `/sales?from=${y}-01-01&to=${y}-12-31`)).length, salesBefore);       // one bad row stops the whole file
  assert.equal((await ok('POST', C + '/import', { kind: 'sales', rows: good })).imported, 2);
  const imported = (await ok('GET', C + `/sales?from=${y}-01-01&to=${y}-12-31`)).filter((s) => /^IMP-/.test(s.invoice_no));
  assert.equal(imported.length, 2); assert.equal(imported.find((s) => s.invoice_no === 'IMP-1').net, 10000); assert.equal(imported.find((s) => s.invoice_no === 'IMP-2').date, `${y}-02-04`);
  assert.equal((await ok('POST', C + '/import', { kind: 'purchases', rows: [{ date: `${y}-02-06`, supplier: 'X', amount: 500 }], dry: true })).errors.length, 1); // account_code required
  assert.equal((await ok('POST', C + '/import', { kind: 'purchases', rows: [{ date: `${y}-02-06`, supplier: 'Import Supplier', amount: 500, account_code: '6040', terms: 'cash' }] })).imported, 1);
  const tbi = await ok('GET', C + `/reports/tb?from=${y}-01-01&to=${y}-12-31`);
  assert.equal(JSON.stringify(tbi).includes('NaN'), false);
  const cashId = (await ok('GET', C + '/accounts')).find((a) => a.code === '1000').id;
  const rc = await ok('GET', C + `/recon?account=${cashId}&date=${y}-12-31`);
  assert.ok(rc.items.length >= 2);
  const left = rc.items.find((l) => l.ref !== 'IMP-1'), pick = rc.items.filter((l) => l !== left); // IMP-1 (a cash sale) is among the ticked ones
  const stmt = Math.round(pick.reduce((s, l) => s + l.debit - l.credit, 0) * 100) / 100;
  assert.equal((await call('POST', C + '/recon', { account_id: cashId, date: `${y}-12-31`, stmt_balance: stmt + 1, line_ids: pick.map((l) => l.id) })).status, 400); // does not tie out
  const rid = (await ok('POST', C + '/recon', { account_id: cashId, date: `${y}-12-31`, stmt_balance: stmt, line_ids: pick.map((l) => l.id) })).id;
  const rc2 = await ok('GET', C + `/recon?account=${cashId}&date=${y}-12-31`);
  assert.equal(rc2.items.length, 1); assert.equal(rc2.items[0].id, left.id); assert.equal(rc2.cleared_balance, stmt); assert.equal(rc2.history.length, 1);
  assert.equal(Math.round((rc2.book_balance - rc2.cleared_balance) * 100), Math.round((left.debit - left.credit) * 100)); // book = statement + outstanding
  const imp1 = imported.find((s) => s.invoice_no === 'IMP-1');
  const delRec = await call('DELETE', C + '/sales/' + imp1.id);
  assert.equal(delRec.status, 400); assert.match(delRec.data.error, /bank reconciliation/); // reconciled entries are protected
  await ok('DELETE', C + '/recon/' + rid);
  assert.equal((await ok('GET', C + `/recon?account=${cashId}&date=${y}-12-31`)).items.length, rc.items.length);
  const proJar = jar; jar = '';
  await ok('POST', '/api/login', { email: 'ben@test.ph', password: 'password2' });
  const benClient = (await ok('POST', '/api/clients', { name: 'Ben Client' })).id;
  const lockedImp = await call('POST', `/api/c/${benClient}/import`, { kind: 'sales', rows: good, dry: true });
  assert.equal(lockedImp.status, 402); assert.equal(lockedImp.data.upgrade, true);
  assert.equal((await call('GET', `/api/c/${benClient}/recon`)).status, 402);
  jar = proJar;
  t('Pro: CSV import (dry run, all-or-nothing) and bank reconciliation; locked on Free');

  // --- Ganap webhook: a signed "paid" notice activates the plan of the firm whose user has that email ---
  const crypto = require('node:crypto');
  const hook = async (payload, secret = 'whsec_test', tamper = false) => {
    const raw = JSON.stringify(payload), sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');
    const r = await fetch(base + '/api/ganap/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ganap-Event': 'transaction.paid', 'X-Ganap-Signature': sig }, body: tamper ? raw.replace('499', '1') : raw });
    return { status: r.status, data: await r.json() };
  };
  const paid = (ref, email, amount = 499) => ({ event: 'transaction.paid', referenceNumber: ref, externalReference: null, amount, currency: 'PHP', status: 'paid', customer: { name: 'Ben', email }, metadata: null, timestamp: new Date().toISOString() });
  assert.equal((await hook(paid('REF0', 'ben@test.ph'))).status, 503);            // no secret yet
  assert.equal((await ok('GET', '/api/billing')).ganap, null);                    // online button hidden until connected
  await ok('PUT', '/api/owner/settings', { ganap_secret: 'whsec_test' });
  assert.equal((await ok('GET', '/api/billing')).ganap.online, true);
  assert.equal((await hook(paid('REF1', 'ben@test.ph'), 'wrong-secret')).status, 401);
  assert.equal((await hook(paid('REF1', 'ben@test.ph'), 'whsec_test', true)).status, 401); // body changed after signing
  const benFirm = async () => (await ok('GET', '/api/owner')).firms.find((f) => f.email === 'ben@test.ph');
  assert.equal((await benFirm()).active_plan, 'free');
  assert.equal((await hook(paid('REF1', 'Ben@Test.ph'))).data.status, 'activated');
  const b1 = await benFirm();
  assert.equal(b1.active_plan, 'pro');
  assert.equal((await hook(paid('REF1', 'ben@test.ph'))).data.duplicate, true);   // delivered twice: no double extension
  assert.equal((await benFirm()).plan_expires, b1.plan_expires);
  assert.equal((await hook(paid('REF2', 'ben@test.ph'))).data.status, 'activated'); // a second payment renews
  assert.ok((await benFirm()).plan_expires > b1.plan_expires);
  assert.equal((await hook(paid('REF3', 'stranger@nowhere.ph'))).data.status, 'unmatched');
  assert.equal((await hook(paid('REF4', 'ben@test.ph', 250))).data.status, 'unmatched');
  const ow = await ok('GET', '/api/owner');
  assert.equal(ow.ganap.secret_set, true); assert.equal(ow.ganap.events.length, 2);
  assert.equal(JSON.stringify(ow).includes('whsec_test'), false);                 // the secret is never sent back
  assert.equal(ow.payments.filter((p) => p.note === 'Ganap (automatic)').length, 2);
  await ok('POST', '/api/owner/ganap/REF3', { firm_id: b1.id, plan: 'pro', months: 1 });
  await ok('POST', '/api/owner/ganap/REF4', { action: 'dismiss' });
  assert.equal((await ok('GET', '/api/owner')).ganap.events.length, 0);
  t('Ganap webhook activates plans, rejects bad signatures, ignores duplicates');

  // --- compliance: consent, audit trail, period lock, passwords, export, erasure ---
  assert.equal((await call('POST', '/api/register', { firm: 'No Consent', name: 'Nico', email: 'nico@test.ph', password: 'password3' }, false)).status, 400); // must agree to the Terms
  const lockC = (await ok('GET', '/api/clients')).find((c) => C.endsWith('/' + c.id));
  assert.equal(lockC.lock_date, null);
  await ok('PUT', C + '/lock', { lock_date: `${y}-01-31` });
  const lockedSale = await call('POST', C + '/sales', { date: `${y}-01-15`, amount: 100, terms: 'cash' });
  assert.equal(lockedSale.status, 400); assert.match(lockedSale.data.error, /locked through/);
  assert.equal((await call('POST', C + '/journals', { date: `${y}-01-31`, lines: [] })).status, 400);
  const janSale = (await ok('GET', C + `/sales?from=${y}-01-01&to=${y}-01-31`))[0];
  if (janSale) assert.equal((await call('DELETE', C + '/sales/' + janSale.id)).status, 400);            // locked entries cannot be removed
  const openSale = await ok('POST', C + '/sales', { date: `${y}-02-10`, amount: 100, terms: 'cash' }); // later dates still work
  await ok('DELETE', C + '/sales/' + openSale.id);
  assert.equal((await call('PUT', C + '/lock', { lock_date: `${y + 5}-01-01` })).status, 400);
  await ok('PUT', C + '/lock', { lock_date: '' });
  assert.equal((await call('POST', '/api/login', { email: 'ana@test.ph', password: 'owner-pass-001' }, false)).status, 200);
  const log = await ok('GET', '/api/audit');
  for (const a of ['Recorded a sale', 'Changed the books lock date', `Deleted sale #${openSale.id}`, 'Signed in']) assert.ok(log.some((r) => r.action === a), 'audit has: ' + a);
  assert.equal(JSON.stringify(log).includes('password'), false);
  assert.equal((await call('POST', '/api/password', { current: 'nope', password: 'newpassword1' })).status, 400);
  assert.equal((await call('POST', '/api/password', { current: 'owner-pass-001', password: 'short-pw-11' })).status, 400); // the owner needs 12+ characters
  await ok('POST', '/api/password', { current: 'owner-pass-001', password: 'newpassword1' });
  assert.equal((await call('POST', '/api/login', { email: 'ana@test.ph', password: 'owner-pass-001' }, false)).status, 401);
  assert.equal((await call('POST', '/api/login', { email: 'ana@test.ph', password: 'newpassword1' }, false)).status, 200);
  assert.equal((await ok('GET', '/api/me')).user.email, 'ana@test.ph');                                 // the current session survives the change
  const benF = (await ok('GET', '/api/owner')).firms.find((f) => f.email === 'ben@test.ph');
  const reset = await ok('POST', `/api/owner/firms/${benF.id}/reset-password`, {});
  assert.equal(reset.email, 'ben@test.ph'); assert.ok(reset.temp.length >= 10);
  const exp = await ok('GET', '/api/export');
  assert.equal(exp.format, 'kwentako-export-1'); assert.ok(exp.clients.length >= 1 && exp.clients[0].journals.length > 0 && exp.clients[0].journals[0].lines.length >= 2);
  assert.equal(JSON.stringify(exp).includes('"pass"'), false);                                           // no password hashes in the export
  assert.equal((await ok('GET', '/api/legal')).name, 'MAGIA Philippines');
  assert.deepEqual([(await ok('GET', '/api/legal')).email, (await ok('GET', '/api/legal')).dpo], ['kwentako@magia.ph', 'dpo@magia.ph']); // nothing saved yet: the built-in contact and DPO
  const anaJar = jar; jar = '';
  await ok('POST', '/api/login', { email: 'ben@test.ph', password: reset.temp });                        // temp password from the owner works
  assert.equal((await call('GET', '/api/audit')).status, 200);
  assert.equal((await call('POST', '/api/firm/delete', { password: reset.temp, confirm: 'wrong name' })).status, 400);
  await ok('POST', '/api/firm/delete', { password: reset.temp, confirm: 'other firm' });
  assert.equal((await call('GET', '/api/me')).status, 401);
  assert.equal((await call('POST', '/api/login', { email: 'ben@test.ph', password: reset.temp }, false)).status, 401);
  jar = anaJar;
  assert.equal((await ok('GET', '/api/owner')).firms.some((f) => f.email === 'ben@test.ph'), false);
  assert.equal((await call('POST', '/api/firm/delete', { password: 'newpassword1', confirm: 'x' })).status, 400); // the platform owner cannot erase the platform
  const wk = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
  for (const f of await ok('GET', C + `/filings?year=${y + 1}`)) assert.ok(wk(f.due_date) !== 0 && wk(f.due_date) !== 6, 'deadline on a weekend: ' + f.form + ' ' + f.due_date);
  t('compliance: consent, period lock, audit trail, passwords, export, account deletion, weekend deadlines');

  // --- hostile and mistyped input must never take the server down or break a client's reports ---
  for (const p of ['/%E0%A4%A', '/%', '/api/c/%E0%A4%A/sales', '/..%2f..%2fserver.js', '/index.html%00.js']) {
    const r = await fetch(base + p); assert.ok(r.status >= 400 && r.status < 500, p + ' -> ' + r.status); await r.arrayBuffer();
  }
  assert.equal((await call('GET', '/api/legal')).status, 200);                                           // still alive
  for (const b of [{ date: `${y}-03-01`, amount: 1e15 }, { date: `${y}-02-30`, amount: 100 }, { date: '9999-12-31', amount: 100 }, { date: '0001-01-01', amount: 100 }, { date: `${y}-03-01`, amount: 'abc' }])
    assert.equal((await call('POST', C + '/sales', b)).status, 400, JSON.stringify(b));
  assert.equal((await call('POST', C + '/journals', { date: `${y}-03-01`, lines: [null, 5] })).status, 400);
  for (const q of ['?year=99999', '?year=abc&q=9', '?q=2.5', '?from=x&to=y', `?from=${y}-12-31&to=${y}-01-01`])
    for (const p of ['/reports/tb', '/reports/is', '/reports/bs', '/tax/vat', '/tax/income', '/filing', '/overview', '/filings'])
      assert.equal((await call('GET', C + p + q)).status, 200, p + q);
  t('hostile URLs, absurd amounts and impossible dates are refused; reports survive odd queries');

  // --- the public door (internet side): Secure cookies, the proxy's address, and no access to this computer's programs ---
  await new Promise((r) => publicServer.listen(0, '127.0.0.1', r));
  const pub = 'http://127.0.0.1:' + publicServer.address().port;
  const post = (b, url, body, headers = {}) => fetch(b + url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) });
  assert.deepEqual(await (await fetch(pub + '/api/health')).json(), { ok: true, db: true });
  let r1 = await post(pub, '/api/register', { firm: 'Public Firm', name: 'Pia', email: 'pia@test.ph', password: 'password123', agree: true }, { 'X-Forwarded-For': '198.51.100.7' });
  assert.equal(r1.status, 200); const pubCookie = r1.headers.get('set-cookie');
  assert.ok(/; Secure/.test(pubCookie), 'public cookie must be Secure: ' + pubCookie);
  assert.equal(r1.headers.get('strict-transport-security'), null);                                       // no HSTS on a shared tunnel hostname
  r1 = await post(base, '/api/login', { email: 'pia@test.ph', password: 'password123' });
  assert.equal(r1.status, 200); assert.equal(/; Secure/.test(r1.headers.get('set-cookie')), false);      // the local port is unchanged
  const pj = pubCookie.split(';')[0];
  const eb = await (await fetch(pub + '/api/ebir', { headers: { cookie: pj, host: 'localhost' } })).json();
  assert.equal(eb.local, false); assert.equal(eb.installed, null); assert.equal('saved' in eb, false);   // nothing about this computer's files
  assert.equal((await post(pub, '/api/ebir/open', {}, { cookie: pj, host: 'localhost' })).status, 403);  // and no starting programs on it
  // sign-up limit is per visitor address as reported by the tunnel, not per tunnel
  let last = 0; for (let i = 0; i < 11; i++) last = (await post(pub, '/api/register', { firm: 'F' + i, name: 'N', email: `flood${i}@test.ph`, password: 'password123', agree: true }, { 'X-Forwarded-For': '203.0.113.9' })).status;
  assert.equal(last, 429);
  assert.equal((await post(pub, '/api/register', { firm: 'Other', name: 'N', email: 'other-visitor@test.ph', password: 'password123', agree: true }, { 'X-Forwarded-For': '203.0.113.10' })).status, 200);
  // a wrong password and an unknown email give the same answer
  const w1 = await post(pub, '/api/login', { email: 'pia@test.ph', password: 'wrong-password' }, { 'X-Forwarded-For': '198.51.100.8' });
  const w2 = await post(pub, '/api/login', { email: 'nobody@test.ph', password: 'wrong-password' }, { 'X-Forwarded-For': '198.51.100.8' });
  assert.equal(w1.status, 401); assert.equal(w2.status, 401); assert.deepEqual(await w1.json(), await w2.json());
  publicServer.close();
  t('public door: Secure cookie, visitor address from the tunnel, eBIRForms connector closed, health check');

  // --- optional settings for a cloud host: a pinned owner email, and the visitor address from the host's own header ---
  const child = require('node:child_process').spawnSync(process.execPath, [__filename, 'env-check'], { env: Object.assign({}, process.env, { KWENTAKO_OWNER_EMAIL: ' Boss@Test.ph ', KWENTAKO_IP_HEADER: 'CF-Connecting-IP' }), encoding: 'utf8' });
  assert.ok(child.status === 0 && /env-check ok/.test(child.stdout), 'env-check failed: ' + child.stdout + child.stderr);
  t('cloud settings: pinned owner email, visitor address from the named header');

  // --- fixes from the pre-deploy audit: one check per finding ---
  await new Promise((r) => publicServer.listen(0, '127.0.0.1', r));
  const pub2 = 'http://127.0.0.1:' + publicServer.address().port, own = jar;
  const H = async (method, url, body, cookie, headers = {}, root = base) => {
    const r = await fetch(root + url, { method, headers: Object.assign(method === 'GET' ? {} : { 'Content-Type': 'application/json' }, cookie ? { cookie } : {}, headers), body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    const sc = r.headers.get('set-cookie'); let data = null; try { data = await r.json(); } catch { /* not JSON */ }
    return { status: r.status, data, cookie: sc ? sc.split(';')[0] : null };
  };
  const OK = async (...a) => { const r = await H(...a); assert.equal(r.status, 200, a[0] + ' ' + a[1] + ' ' + JSON.stringify(r.data)); return r.data; };
  let addr = 0;
  const firmOf = async (name, pw = 'password-123') => { // a new firm signed up from its own internet address
    const ip = `10.77.${++addr}.1`, email = name.toLowerCase().replace(/\W+/g, '') + '@audit.ph';
    const r = await H('POST', '/api/register', { firm: name, name: name + ' Admin', email, password: pw, agree: true }, null, { 'X-Forwarded-For': ip }, pub2);
    assert.equal(r.status, 200, JSON.stringify(r.data)); return { c: r.cookie, ip, email, pw };
  };
  const firmRow = async (email) => (await OK('GET', '/api/owner', null, own)).firms.find((f) => f.email === email);
  const logOf = async (cookie) => (await OK('GET', '/api/audit', null, cookie)).map((r) => `${r.action}|${r.client || ''}`);
  const daysTo = (d) => Math.round((new Date(d + 'T00:00:00') - new Date(new Date().toDateString())) / 864e5);

  // ids are never handed out twice, and the log names only the firm's own clients
  const spy = await firmOf('Spy Books'), vic = await firmOf('Victim Books');
  const bait = (await OK('POST', '/api/clients', { name: 'Bait Client' }, spy.c)).id;
  await OK('PUT', `/api/c/${bait}`, { name: 'Bait Client', address: 'x' }, spy.c);
  await OK('DELETE', `/api/clients/${bait}`, null, spy.c);
  const vc = (await OK('POST', '/api/clients', { name: 'Secret Clinic of Victim' }, vic.c)).id;
  assert.notEqual(vc, bait);
  const spyLog = await logOf(spy.c);
  assert.ok(spyLog.includes('Deleted the client and all of its books|Bait Client') && spyLog.includes('Edited the client profile|Bait Client'), spyLog.join(' / '));
  assert.equal(JSON.stringify(spyLog).includes('Secret Clinic'), false);
  const gone = await firmOf('Leaving Firm'), goneId = (await firmRow(gone.email)).id;
  await OK('POST', '/api/firm/delete', { password: gone.pw, confirm: 'Leaving Firm' }, gone.c);
  const next = await firmOf('Next Firm');
  assert.ok((await firmRow(next.email)).id > goneId);
  assert.deepEqual(await logOf(next.c), []);                                                          // no leftover line from the firm that left

  // "dry": true no longer hides a change; the firm sees what the platform did to it
  await OK('PUT', `/api/owner/firms/${(await firmRow(vic.email)).id}`, { plan: 'pro', plan_expires: `${y + 1}-12-31` }, own);
  await OK('POST', `/api/c/${vc}/sales`, { date: `${y}-02-01`, amount: 500, terms: 'cash', dry: true }, vic.c);
  let vlog = await logOf(vic.c);
  assert.ok(vlog.includes('Recorded a sale|Secret Clinic of Victim') && vlog.includes(`KwentaKo set the plan to Pro, active until ${y + 1}-12-31|`), vlog.join(' / '));
  await OK('POST', `/api/c/${vc}/import`, { kind: 'sales', rows: [{ date: `${y}-02-02`, amount: 100 }], dry: true }, vic.c);
  assert.equal((await logOf(vic.c)).some((a) => a.startsWith('Imported')), false);                    // a check that saves nothing is not a change
  await OK('POST', `/api/c/${vc}/import`, { kind: 'sales', rows: [{ date: `${y}-02-02`, amount: 100 }] }, vic.c);
  assert.ok((await logOf(vic.c)).includes('Imported 1 sales row(s) from CSV|Secret Clinic of Victim'));

  // a second admin of the owner's firm cannot delete that firm
  await OK('POST', '/api/users', { name: 'Cora', email: 'cora@test.ph', password: 'password-cora', role: 'admin' }, own);
  const cora = (await H('POST', '/api/login', { email: 'cora@test.ph', password: 'password-cora' })).cookie;
  assert.equal((await OK('GET', '/api/me', null, cora)).firm.owner_firm, true);
  const coraDel = await H('POST', '/api/firm/delete', { password: 'password-cora', confirm: 'Test CPA' }, cora);
  assert.equal(coraDel.status, 400); assert.match(coraDel.data.error, /platform owner/);

  // other pages cannot act for a signed-in user
  const ctr = await fetch(base + '/api/clients', { method: 'POST', headers: { 'Content-Type': 'text/plain; application/json', cookie: vic.c }, body: '{"name":"Sneaky"}' });
  assert.equal(ctr.status, 415); await ctr.arrayBuffer();
  for (const site of ['cross-site', 'same-site']) assert.equal((await H('POST', '/api/clients', { name: 'Sneaky' }, vic.c, { 'Sec-Fetch-Site': site })).status, 403);
  await OK('POST', '/api/clients', { name: 'From the app' }, vic.c, { 'Sec-Fetch-Site': 'same-origin' });

  // a password change ends every sign-in, a copied cookie included; this device gets a new one
  const copied = vic.c, changed = await H('POST', '/api/password', { current: vic.pw, password: 'password-456' }, vic.c);
  assert.equal(changed.status, 200); assert.ok(changed.cookie && changed.cookie !== copied);
  assert.equal((await H('GET', '/api/me', null, copied)).status, 401);
  vic.c = changed.cookie; vic.pw = 'password-456';
  assert.equal((await H('GET', '/api/me', null, vic.c)).status, 200);

  // wrong passwords are counted per account across addresses; the account holder's own address still gets in
  const tgt = await firmOf('Guess Target');
  for (let i = 0; i < 20; i++) assert.equal((await H('POST', '/api/login', { email: tgt.email, password: 'guess-' + i }, null, { 'X-Forwarded-For': `203.0.113.${100 + i}` }, pub2)).status, 401);
  assert.equal((await H('POST', '/api/login', { email: tgt.email, password: tgt.pw }, null, { 'X-Forwarded-For': '203.0.113.200' }, pub2)).status, 429);
  const back = await H('POST', '/api/login', { email: tgt.email, password: tgt.pw }, null, { 'X-Forwarded-For': tgt.ip }, pub2);
  assert.equal(back.status, 200);
  const tlog = await logOf(back.cookie);
  assert.ok(tlog.some((a) => a.startsWith('Sign-in paused')) && tlog.includes(`Signed in from ${tgt.ip}|`), tlog.join(' / '));
  const orc = await firmOf('Oracle Firm');
  for (let i = 0; i < 10; i++) assert.equal((await H('POST', '/api/firm/delete', { password: 'wrong-' + i, confirm: 'x' }, orc.c)).status, 400);
  assert.equal((await H('POST', '/api/firm/delete', { password: orc.pw, confirm: 'Oracle Firm' }, orc.c)).status, 429); // not a faster way to test passwords
  const shut = await H('GET', '/api/owner', null, own, {}, pub2);
  assert.equal(shut.status, 403); assert.match(shut.data.error, /public tunnel/);                     // Owner Console closed on this computer's tunnel

  // billing: a switch keeps the value of unused days, a reference buys one term, deleted firms' payments stay on record
  const pp = await firmOf('Prepaid Firm'), pid = (await firmRow(pp.email)).id;
  const pendingOf = async (fid) => (await OK('GET', '/api/owner', null, own)).payments.find((x) => x.status === 'pending' && x.firm_id === fid);
  await OK('POST', '/api/billing/pay', { plan: 'pro', months: 12, ref_no: 'GC-P-0001' }, pp.c);
  await OK('POST', `/api/owner/payments/${(await pendingOf(pid)).id}`, { action: 'approve' }, own);
  assert.equal((await H('POST', '/api/billing/pay', { plan: 'firm', months: 12, ref_no: 'gc p 0001' }, pp.c)).status, 400);
  assert.equal((await H('POST', '/api/billing/pay', { plan: 'pro', months: 1, ref_no: 'GC-P-0001' }, vic.c)).status, 400);
  await OK('POST', '/api/billing/pay', { plan: 'firm', months: 1, ref_no: 'GC-P-0002' }, pp.c);
  await OK('POST', `/api/owner/payments/${(await pendingOf(pid)).id}`, { action: 'approve' }, own);
  const switched = await firmRow(pp.email);
  assert.equal(switched.plan, 'firm');
  assert.ok(daysTo(switched.plan_expires) > 150 && daysTo(switched.plan_expires) < 200, switched.plan_expires); // about 141 days of Pro value + 1 month of Firm
  db.prepare('INSERT INTO billing(firm_id,plan,months,amount,ref_no,created_at) VALUES(?,?,?,?,?,?)').run(pid, 'firm', 12, 1299000, 'GC-P-0002', new Date().toISOString()); // a repeat saved before references were checked
  const repeat = await pendingOf(pid);
  assert.equal(repeat.repeat, true);
  assert.equal((await H('POST', `/api/owner/payments/${repeat.id}`, { action: 'approve' }, own)).status, 400);
  await OK('POST', `/api/owner/payments/${repeat.id}`, { action: 'reject', note: 'repeat' }, own);
  const revBefore = (await OK('GET', '/api/owner', null, own)).revenue;
  await OK('POST', '/api/firm/delete', { password: pp.pw, confirm: 'Prepaid Firm' }, pp.c);
  const ownAfter = await OK('GET', '/api/owner', null, own);
  assert.equal(ownAfter.revenue, revBefore);
  assert.ok(ownAfter.archived.some((a) => a.firm_name === 'Prepaid Firm' && a.ref_no === 'GC-P-0001'));
  assert.equal(ownAfter.pending_count, ownAfter.payments.filter((x) => x.status === 'pending').length);
  const flood = await firmOf('Flood Payer');
  for (let i = 0; i < 5; i++) assert.equal((await H('POST', '/api/billing/pay', { plan: 'pro', months: 1, ref_no: '1' }, flood.c)).status, 400);
  assert.equal((await H('POST', '/api/billing/pay', { plan: 'pro', months: 1, ref_no: 'GC-FLOOD-1' }, flood.c)).status, 429);

  // Ganap: never replaces another paid plan; a notice that does not say "paid" activates nothing but is kept for the owner
  const gf = await firmOf('Ganap Firm');
  await OK('PUT', `/api/owner/firms/${(await firmRow(gf.email)).id}`, { plan: 'firm', plan_expires: `${y + 1}-06-30` }, own);
  assert.equal((await hook(paid('G-CLASH', gf.email))).data.status, 'unmatched');
  assert.equal((await firmRow(gf.email)).plan, 'firm');
  assert.match((await OK('GET', '/api/owner', null, own)).ganap.events.find((e) => e.ref === 'G-CLASH').detail, /is on Firm until/);
  const bare = paid('G-BARE', 'pia@test.ph'); delete bare.event; delete bare.status;
  assert.equal((await hook(bare)).data.ignored, true);
  assert.equal((await OK('GET', '/api/owner', null, own)).ganap.events.find((e) => e.ref === 'G-BARE').status, 'ignored');
  await OK('POST', '/api/owner/ganap/G-BARE', { action: 'dismiss' }, own);
  const late = paid('G-BARE', 'pia@test.ph'); late.status = 'PAID';
  assert.equal((await hook(late)).data.status, 'activated');                                        // the real "paid" notice still counts later

  // CSV import: a cell that is not understood stops its row; repeats are flagged
  const vcl = (await OK('POST', '/api/clients', { name: 'Import VAT Co', tax_type: 'vat', entity_type: 'corporation' }, vic.c)).id;
  const rows3 = [{ date: `${y}-03-01`, invoice_no: 'X-1', amount: 100000, vat_class: 'zero-rated' }, { date: `${y}-03-02`, invoice_no: 'X-2', amount: 50000, vat_class: 'VAT exempt', terms: 'credit' },
    { date: `${y}-03-03`, invoice_no: 'X-3', amount: 11200, vat_inclusive: 'inclusive' }];
  const chk = await OK('POST', `/api/c/${vcl}/import`, { kind: 'sales', dry: true, rows: rows3.concat([{ date: `${y}-03-04`, invoice_no: 'X-4', amount: 1000, terms: 'Net 30' }, { date: `${y}-03-05`, invoice_no: 'X-1', amount: 1000, vat_class: 'nonvat' }]) }, vic.c);
  assert.deepEqual(chk.errors.map((e) => e.row), [5, 6]); assert.deepEqual(chk.warnings.map((w) => w.row), [6]);
  assert.equal((await OK('POST', `/api/c/${vcl}/import`, { kind: 'sales', rows: rows3 }, vic.c)).imported, 3);
  const st = await OK('GET', `/api/c/${vcl}/sales?from=${y}-03-01&to=${y}-03-31`, null, vic.c), inv = (no) => st.find((s) => s.invoice_no === no);
  assert.equal(inv('X-1').vat_class, 'zero'); assert.equal(inv('X-1').vat, 0); assert.equal(inv('X-2').vat_class, 'exempt'); assert.equal(inv('X-2').terms, 'credit');
  assert.equal(inv('X-3').gross, 11200); assert.equal(inv('X-3').net, 10000);
  assert.equal((await OK('POST', `/api/c/${vcl}/import`, { kind: 'sales', rows: rows3, dry: true }, vic.c)).warnings.length, 3);
  const pchk = await OK('POST', `/api/c/${vcl}/import`, { kind: 'purchases', dry: true, rows: [{ date: `${y}-03-06`, supplier: 'S', amount: 1120, account_code: '6050', category: 'Service' }, { date: `${y}-03-06`, supplier: 'S', amount: 1120, account_code: '6050', category: 'misc' }] }, vic.c);
  assert.deepEqual(pchk.errors.map((e) => e.row), [3]);

  // deadlines: editing a profile keeps other years and typed notes; the Filing Center form keeps the notes too
  const dk = (await OK('POST', '/api/clients', { name: 'Deadline Client', tax_type: 'vat', has_employees: true }, vic.c)).id;
  const lastYear = (await OK('GET', `/api/c/${dk}/filings?year=${y - 1}`, null, vic.c)).length;
  const noted = (await OK('GET', `/api/c/${dk}/filings?year=${y}`, null, vic.c)).find((f) => f.status === 'pending' && f.form === '2550Q');
  await OK('PUT', `/api/c/${dk}/filings/${noted.id}`, { status: 'pending', notes: 'keep me' }, vic.c);
  await OK('PUT', `/api/c/${dk}`, { name: 'Deadline Client', tax_type: 'vat', has_employees: true, address: 'New address' }, vic.c);
  assert.equal((await OK('GET', `/api/c/${dk}/filings?year=${y - 1}`, null, vic.c)).length, lastYear);
  const noteOf = async () => (await OK('GET', `/api/c/${dk}/filings?year=${y}`, null, vic.c)).find((f) => f.id === noted.id).notes;
  assert.equal(await noteOf(), 'keep me');
  await OK('PUT', `/api/c/${dk}/filings/${noted.id}`, { status: 'filed', filed_date: `${y}-01-05`, amount: '', ref_no: 'R-9' }, vic.c);
  assert.equal(await noteOf(), 'keep me');
  await OK('PUT', `/api/c/${dk}`, { name: 'Deadline Client', tax_type: 'vat', has_employees: false }, vic.c);
  assert.equal((await OK('GET', `/api/c/${dk}/filings?year=${y}`, null, vic.c)).some((f) => f.form === '1601-C' && f.status === 'pending'), false);

  // books: the journal list says how many entries there are; statements are reconciled in date order; money moves through cash accounts
  const jr = await OK('GET', `/api/c/${vcl}/journals?from=${y}-01-01&to=${y}-12-31`, null, vic.c);
  assert.ok(Array.isArray(jr.entries) && jr.total === jr.entries.length && jr.total >= 3);
  const vAccts = await OK('GET', `/api/c/${vcl}/accounts`, null, vic.c), vA = (code) => vAccts.find((a) => a.code === code).id;
  const items = (await OK('GET', `/api/c/${vcl}/recon?account=${vA('1000')}&date=${y}-03-31`, null, vic.c)).items;
  await OK('POST', `/api/c/${vcl}/recon`, { account_id: vA('1000'), date: `${y}-03-31`, stmt_balance: Math.round(items.reduce((s, l) => s + l.debit - l.credit, 0) * 100) / 100, line_ids: items.map((l) => l.id) }, vic.c);
  const early = await H('POST', `/api/c/${vcl}/recon`, { account_id: vA('1000'), date: `${y}-02-28`, stmt_balance: 0, line_ids: [] }, vic.c);
  assert.equal(early.status, 400); assert.match(early.data.error, /already reconciled through/);
  const crSale = (await OK('POST', `/api/c/${vcl}/sales`, { date: `${y}-04-10`, invoice_no: 'CR-1', amount: 1000, terms: 'credit' }, vic.c)).id;
  const toRent = await H('POST', `/api/c/${vcl}/payments`, { kind: 'sale', doc_id: crSale, date: `${y}-04-11`, amount: 100, cash_account_id: vA('6020') }, vic.c);
  assert.equal(toRent.status, 400); assert.match(toRent.data.error, /cash or bank/);

  // the sample client does not use up the Free plan; the month starts at midnight Philippine time
  const smp = await firmOf('Sample Firm');
  await OK('POST', '/api/demo', null, smp.c);
  assert.equal((await OK('GET', '/api/me', null, smp.c)).usage.tx, 0);
  const smpClient = (await OK('GET', '/api/clients', null, smp.c))[0].id, now0 = new Date();
  db.prepare("INSERT INTO journals(client_id,date,source,created_at) VALUES(?,?,'manual',?)").run(smpClient, `${y}-01-01`, new Date(now0.getFullYear(), now0.getMonth(), 1, 0, 30).toISOString());
  assert.equal((await OK('GET', '/api/me', null, smp.c)).usage.tx, 1);

  // the Activity Log: support's password reset shows in the firm's own log, older entries can be loaded, the export carries the log
  const reset2 = await OK('POST', `/api/owner/firms/${(await firmRow(vic.email)).id}/reset-password`, {}, own);
  vic.c = (await H('POST', '/api/login', { email: vic.email, password: reset2.temp })).cookie;
  const fullLog = await OK('GET', '/api/audit', null, vic.c);
  assert.ok(fullLog.some((r) => r.action === `KwentaKo support reset the password of ${vic.email}`));
  const older = await OK('GET', '/api/audit?before=' + fullLog[1].id, null, vic.c);
  assert.ok(older.length > 0 && older.every((r) => r.id < fullLog[1].id));
  assert.ok((await OK('GET', '/api/export', null, vic.c)).activity_log.length >= fullLog.length);

  // what reaches page headings and DAT files is checked; "Add team member" cannot test long lists of emails
  assert.equal((await H('POST', '/api/clients', { region: 'intl', name: 'Base Tag Ltd', country: 'X', currency: 'USD', tax_name: '<base href=//a.b>', tax_rate: 5 }, vic.c)).status, 400);
  assert.equal((await H('POST', `/api/c/${vcl}/purchases`, { date: `${y}-04-12`, contact_name: 'S', amount: 1000, account_id: vA('6050'), atc: 'WC1,9', ewt_rate: 1, terms: 'credit' }, vic.c)).status, 400);
  await OK('POST', `/api/c/${vcl}/sales`, { date: `${y}-04-12`, invoice_no: 'AT-1', amount: 1000, cwt_rate: 1, cwt_atc: 'wc-158', terms: 'credit' }, vic.c);
  assert.equal((await OK('GET', `/api/c/${vcl}/sales?from=${y}-04-12&to=${y}-04-12`, null, vic.c)).find((s) => s.invoice_no === 'AT-1').cwt_atc, 'WC158');
  for (let i = 0; i < 20; i++) assert.equal((await H('POST', '/api/users', { name: 'P', email: 'ana@test.ph', password: 'password-1' }, vic.c)).status, 400);
  assert.equal((await H('POST', '/api/users', { name: 'P', email: 'ana@test.ph', password: 'password-1' }, vic.c)).status, 429);

  // backups: nothing older than 30 days stays
  const bdir = path.join(dir, 'backups'); fs.mkdirSync(bdir, { recursive: true });
  fs.writeFileSync(path.join(bdir, 'kwentako-2001-01-01.db'), 'old');
  backup();
  const keptB = fs.readdirSync(bdir);
  assert.ok(!keptB.includes('kwentako-2001-01-01.db') && keptB.length === 1, keptB.join(','));
  t('audit fixes: ids, activity log, sign-in limits, cross-site requests, billing, Ganap, CSV import, deadlines, books, backups');

  // --- second round: what the verification of those fixes found ---
  // a browser that signed in before keeps getting in while strangers guess the password; a new browser waits
  const devReg = await fetch(pub2 + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.88.0.1' }, body: JSON.stringify({ firm: 'Device Firm', name: 'Dee', email: 'device@audit.ph', password: 'password-dev', agree: true }) });
  const devSet = devReg.headers.getSetCookie(); await devReg.arrayBuffer();
  assert.equal(devReg.status, 200); assert.ok(devSet[0].startsWith('kk_sid='));
  const devLine = devSet.find((c) => c.startsWith('kk_dev=')), devCookie = devLine.split(';')[0];
  assert.match(devLine, /HttpOnly/); assert.match(devLine, /Secure/); assert.match(devLine, /Path=\/api\//);
  for (let i = 0; i < 20; i++) assert.equal((await H('POST', '/api/login', { email: 'device@audit.ph', password: 'guess-' + i }, null, { 'X-Forwarded-For': `198.51.100.${i + 1}` }, pub2)).status, 401);
  assert.equal((await H('POST', '/api/login', { email: 'device@audit.ph', password: 'password-dev' }, null, { 'X-Forwarded-For': '192.0.2.77' }, pub2)).status, 429);
  const devBack = await H('POST', '/api/login', { email: 'device@audit.ph', password: 'password-dev' }, devCookie, { 'X-Forwarded-For': '192.0.2.78' }, pub2); // same browser, new address (phone data)
  assert.equal(devBack.status, 200, JSON.stringify(devBack.data));
  db.prepare("DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE email='device@audit.ph')").run();
  assert.equal((await H('POST', '/api/login', { email: 'device@audit.ph', password: 'password-dev' }, 'kk_dev=' + 'a'.repeat(48), { 'X-Forwarded-For': '192.0.2.79' }, pub2)).status, 429); // a made-up device cookie is worth nothing
  // at most 10 sign-ins per user stay alive
  for (let i = 0; i < 12; i++) await OK('POST', '/api/login', { email: 'device@audit.ph', password: 'password-dev' }, devCookie, { 'X-Forwarded-For': `192.0.2.${100 + i}` }, pub2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sessions WHERE user_id=(SELECT id FROM users WHERE email='device@audit.ph')").get().n, 10);
  // a password that is not text is just wrong, not a server error
  assert.equal((await H('POST', '/api/login', { email: 'nobody@audit.ph', password: { toString: 1 } })).status, 401);
  assert.equal((await H('POST', '/api/register', { firm: 'F', name: 'N', email: 'obj@audit.ph', password: { a: 1 }, agree: true }, null, { 'X-Forwarded-For': '10.89.0.1' }, pub2)).status, 400);
  // one IPv6 /64 counts as one visitor for sign-up limits
  const v6 = [];
  for (let i = 1; i <= 11; i++) v6.push((await H('POST', '/api/register', { firm: 'Six ' + i, name: 'N', email: `six${i}@audit.ph`, password: 'password-6', agree: true }, null, { 'X-Forwarded-For': `2001:db8:5:6:${i}::${i}` }, pub2)).status);
  assert.deepEqual(v6.slice(-2), [200, 429], v6.join(','));
  assert.equal((await H('POST', '/api/register', { firm: 'Six other', name: 'N', email: 'six-other@audit.ph', password: 'password-6', agree: true }, null, { 'X-Forwarded-For': '2001:db8:5:7::1' }, pub2)).status, 200);

  // payment ids are never handed out twice, so a stale Approve cannot hit a newer payment
  const p1 = await firmOf('Payer One'), p1id = (await firmRow(p1.email)).id;
  await OK('POST', '/api/billing/pay', { plan: 'pro', months: 1, ref_no: 'GC-ONE-1' }, p1.c);
  const p1pay = (await pendingOf(p1id)).id;
  await OK('POST', '/api/firm/delete', { password: p1.pw, confirm: 'Payer One' }, p1.c);
  const p2 = await firmOf('Payer Two');
  await OK('POST', '/api/billing/pay', { plan: 'firm', months: 12, ref_no: 'GC-TWO-1' }, p2.c);
  assert.ok((await pendingOf((await firmRow(p2.email)).id)).id > p1pay);
  assert.equal((await H('POST', `/api/owner/payments/${p1pay}`, { action: 'approve' }, own)).status, 400);

  // a profile change applies from this year on: last year's deadlines stay exactly as they were
  const py = (await OK('POST', '/api/clients', { name: 'Past Year Co', tax_type: 'nonvat', has_employees: true }, vic.c)).id;
  db.prepare("INSERT INTO filings(client_id,form,period,descr,due_date) VALUES(?,'1601-C',?,'x',?)").run(py, `${y - 1} Dec`, `${y}-01-15`);
  db.prepare("INSERT INTO filings(client_id,form,period,descr,due_date) VALUES(?,'2551Q',?,'x',?)").run(py, `${y - 1} Q4`, `${y}-01-25`);
  const pastOf = async () => (await OK('GET', `/api/c/${py}/filings?year=${y - 1}`, null, vic.c)).map((f) => f.form + ' ' + f.period).sort().join(',');
  const pastBefore = await pastOf();
  await OK('PUT', `/api/c/${py}`, { name: 'Past Year Co', tax_type: 'vat', has_employees: false }, vic.c);
  assert.equal(await pastOf(), pastBefore);
  assert.ok((await OK('GET', `/api/c/${py}/filings?year=${y}`, null, vic.c)).some((f) => f.form === '2550Q'));

  // an international client whose tax name an older version allowed can still be edited
  const oldTn = (await OK('POST', '/api/clients', { region: 'intl', name: 'Old Name Ltd', country: 'US', currency: 'USD', tax_name: 'Sales Tax', tax_rate: 7 }, vic.c)).id;
  db.prepare("UPDATE clients SET tax_name='Sales; Use Tax' WHERE id=?").run(oldTn);
  await OK('PUT', `/api/c/${oldTn}`, { name: 'Old Name Ltd', country: 'US', currency: 'USD', tax_name: 'Sales; Use Tax', tax_rate: 7, notes: 'edited' }, vic.c);
  await OK('PUT', `/api/c/${oldTn}`, { name: 'Old Name Ltd', country: 'US', currency: 'USD', tax_name: "Gov't GST & HST", tax_rate: 7 }, vic.c);
  assert.equal((await H('PUT', `/api/c/${oldTn}`, { name: 'Old Name Ltd', country: 'US', currency: 'USD', tax_name: '<b>x</b>', tax_rate: 7 }, vic.c)).status, 400);

  // a cut-off download closes its file; a cut-off upload is not a server error
  const net = require('node:net');
  await new Promise((resolve) => { const s = net.connect(server.address().port, '127.0.0.1', () => { s.write('GET /app.js HTTP/1.1\r\nHost: x\r\n\r\n'); s.once('data', () => { s.destroy(); setTimeout(resolve, 100); }); }); });
  const errs = []; const ce = console.error; console.error = (...a) => errs.push(a.join(' '));
  await new Promise((resolve) => { const s = net.connect(server.address().port, '127.0.0.1', () => { s.write('POST /api/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{"email":'); setTimeout(() => { s.destroy(); setTimeout(resolve, 150); }, 50); }); });
  console.error = ce;
  assert.deepEqual(errs, []);
  assert.equal(server.timeout, 120000);

  // a log line from before a firm existed is not shown to it (left behind by the old version, which reused firm ids)
  const lf = await firmOf('Late Firm'), lfId = (await firmRow(lf.email)).id;
  db.prepare("INSERT INTO audit(firm_id,user_name,action,at) VALUES(?,?,?,?)").run(lfId, 'Someone Else', 'POST firm/delete', '2000-01-01T00:00:00.000Z');
  db.prepare("DELETE FROM settings WHERE key='mig_audit_age'").run();
  db.prepare("DELETE FROM audit WHERE firm_id<>0 AND at < (SELECT created_at FROM firms f WHERE f.id=audit.firm_id)").run(); // what start-up runs once
  assert.equal((await logOf(lf.c)).some((a) => a.startsWith('POST firm/delete')), false);
  assert.ok(require('node:fs').readFileSync(path.join(__dirname, 'server.js'), 'utf8').includes("setting('mig_audit_age')"));
  t('second audit round: device cookies, session cap, IPv6 limits, payment ids, past-year deadlines, old tax names, cut-off requests, old log lines');

  // "I am human" check: off without keys; with keys, sign-up and sign-in need a token that Cloudflare accepts
  assert.equal((await ok('GET', '/api/captcha')).site_key, '');
  const seen = [];
  const fakeCf = require('node:http').createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      const f = new URLSearchParams(b); seen.push(f.get('remoteip'));
      if (f.get('response') === 'outage') return res.destroy();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: f.get('secret') === 'secret-test' && f.get('response') === 'good-token' }));
    });
  });
  await new Promise((r) => fakeCf.listen(0, '127.0.0.1', r));
  const capRun = await new Promise((resolve) => {
    const ch = require('node:child_process').spawn(process.execPath, [__filename, 'captcha-check'], { env: Object.assign({}, process.env, { KWENTAKO_TURNSTILE_SITEKEY: 'site-test', KWENTAKO_TURNSTILE_SECRET: 'secret-test', KWENTAKO_TURNSTILE_VERIFY_URL: `http://127.0.0.1:${fakeCf.address().port}/siteverify` }) });
    let o = ''; ch.stdout.on('data', (d) => (o += d)); ch.stderr.on('data', (d) => (o += d)); ch.on('close', (code) => resolve({ code, o }));
  });
  fakeCf.close();
  assert.equal(capRun.code, 0, capRun.o); assert.match(capRun.o, /captcha-check ok/);
  assert.ok(seen.length >= 5 && seen.every(Boolean));                    // Cloudflare is told the visitor's address
  t('"I am human" check on sign-up and sign-in (Cloudflare Turnstile), off unless both keys are set');

  // Ganap online checkout: KwentaKo starts the payment; the webhook or a status check activates exactly that plan, once
  const gReq = []; let gStatus = { status: 'pending', paid: false }, lastKey = '';
  const fakeGanap = require('node:http').createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
      const sigOk = req.headers['x-ganap-signature'] === crypto.createHmac('sha256', 'whsec_test').update(raw).digest('hex'), b = JSON.parse(raw);
      gReq.push({ path: req.url, sigOk, b });
      res.writeHead(sigOk ? 200 : 401, { 'Content-Type': 'application/json' });
      if (!sigOk) return res.end('{"error":"unauthorized"}');
      if (req.url === '/v1/checkout') { lastKey = b.idempotencyKey; return res.end(JSON.stringify({ referenceNumber: 'GREF' + gReq.length, redirectUrl: 'https://ganap.net/pay/GREF' + gReq.length })); }
      res.end(JSON.stringify(Object.assign({ referenceNumber: b.referenceNumber, externalReference: lastKey, currency: 'PHP', customer: { name: 'Payer', email: 'payer@else.ph' } }, gStatus)));
    });
  });
  await new Promise((r) => fakeGanap.listen(0, '127.0.0.1', r));
  process.env.KWENTAKO_GANAP_API = 'http://127.0.0.1:' + fakeGanap.address().port;
  const g1 = await firmOf('Online Payer'), g1id = (await firmRow(g1.email)).id;
  const co1 = await OK('POST', '/api/billing/ganap', { plan: 'pro', months: 12 }, g1.c);
  assert.equal(co1.url, 'https://ganap.net/pay/GREF1');
  const sent = gReq[0].b;
  assert.ok(gReq[0].sigOk); assert.equal(sent.projectUuid, '36a183d7-8889-4bc9-8491-4b660f5e54bc'); assert.equal(sent.amount, 4990);
  assert.equal(sent.customerEmail, g1.email); assert.equal(sent.externalReference, sent.idempotencyKey); assert.equal(sent.metadata.firm_id, g1id); assert.match(sent.successRedirectUrl, /\/#\/billing$/);
  assert.equal((await OK('POST', '/api/billing/ganap', { plan: 'pro', months: 12 }, g1.c)).url, co1.url); // the same choice again: same page, no second payment
  assert.equal(gReq.length, 1);
  assert.equal((await OK('POST', '/api/billing/ganap/check', {}, g1.c)).status, 'pending');
  assert.equal((await firmRow(g1.email)).active_plan, 'free');
  const viaHook = { event: 'transaction.paid', referenceNumber: 'GREF1', externalReference: sent.idempotencyKey, amount: 4990, currency: 'PHP', status: 'paid', customer: { name: 'Someone', email: 'typed-another@mail.ph' }, metadata: sent.metadata, timestamp: new Date().toISOString() };
  assert.equal((await hook(viaHook)).data.status, 'activated');                     // matched by the checkout, not by the email typed on Ganap
  const g1row = await firmRow(g1.email);
  assert.equal(g1row.active_plan, 'pro'); assert.ok(daysTo(g1row.plan_expires) > 360 && daysTo(g1row.plan_expires) < 370, g1row.plan_expires);
  assert.equal((await hook(viaHook)).data.duplicate, true);
  assert.equal((await firmRow(g1.email)).plan_expires, g1row.plan_expires);
  assert.equal((await OK('POST', '/api/billing/ganap/check', {}, g1.c)).status, 'paid');
  assert.equal(gReq.length, 2);                                                     // the status question was asked once, before the payment
  assert.ok((await OK('GET', '/api/billing', null, g1.c)).payments.some((p) => p.note === 'Ganap (online)' && p.status === 'approved'));
  assert.ok((await logOf(g1.c)).some((a) => a.startsWith('Payment received online through Ganap (ref GREF1)')));
  // the webhook never arrives: coming back from Ganap's page, a status check activates the plan; the late webhook changes nothing
  const g2 = await firmOf('Late Hook Firm');
  const co2 = await OK('POST', '/api/billing/ganap', { plan: 'firm', months: 1 }, g2.c), key2 = lastKey, ref2 = co2.url.split('/').pop();
  gStatus = { status: 'paid', paid: true, amount: 1299 };
  assert.equal((await OK('POST', '/api/billing/ganap/check', {}, g2.c)).status, 'paid');
  const g2row = await firmRow(g2.email);
  assert.equal(g2row.active_plan, 'firm');
  assert.equal((await hook(Object.assign({}, viaHook, { referenceNumber: ref2, externalReference: key2, amount: 1299 }))).data.duplicate, true);
  assert.equal((await firmRow(g2.email)).plan_expires, g2row.plan_expires);
  // a payment that is not the checkout's price activates nothing and waits for the owner
  const g3 = await firmOf('Short Payer');
  const co3 = await OK('POST', '/api/billing/ganap', { plan: 'pro', months: 1 }, g3.c);
  assert.equal((await hook(Object.assign({}, viaHook, { referenceNumber: co3.url.split('/').pop(), externalReference: lastKey, amount: 1 }))).data.status, 'unmatched');
  assert.equal((await firmRow(g3.email)).active_plan, 'free');
  assert.ok((await OK('GET', '/api/owner', null, own)).ganap.events.some((e) => /checkout was for ₱499/.test(e.detail)));
  // settings and failures
  assert.equal((await H('PUT', '/api/owner/settings', { ganap_project: 'not-a-uuid' }, own)).status, 400);
  await OK('PUT', '/api/owner/settings', { ganap_project: ' 11111111-2222-3333-4444-555555555555 ' }, own);
  await OK('POST', '/api/billing/ganap', { plan: 'pro', months: 3, name: '  Juan Dela Cruz ' }, g3.c);
  assert.equal(gReq[gReq.length - 1].b.projectUuid, '11111111-2222-3333-4444-555555555555');
  assert.equal(gReq[gReq.length - 1].b.customerName, 'Juan Dela Cruz');               // the name typed on the subscribe form
  assert.equal(gReq[0].b.customerName, 'Online Payer Admin');                       // left out: the account's own name
  await OK('PUT', '/api/owner/settings', { ganap_project: '36a183d7-8889-4bc9-8491-4b660f5e54bc' }, own);
  assert.equal((await H('POST', '/api/billing/ganap', { plan: 'free', months: 1 }, g3.c)).status, 400);
  fakeGanap.close();
  process.env.KWENTAKO_GANAP_API = 'http://127.0.0.1:9';                            // Ganap cannot be reached
  const down = await H('POST', '/api/billing/ganap', { plan: 'firm', months: 12 }, g3.c);
  assert.equal(down.status, 502); assert.match(down.data.error, /could not be reached/);
  delete process.env.KWENTAKO_GANAP_API;
  t('Ganap online checkout: signed request, one payment per choice, webhook or status check activates exactly once, price checked');

  // vouchers: the owner makes single-use codes that turn a plan on without a payment
  { // own block: these names are used by earlier groups too
  const v1 =(await firmOf('Voucher Snoop')).c;
  assert.equal((await H('POST', '/api/owner/vouchers', { plan: 'pro', months: 1 }, v1)).status, 403); // owner only
  for (const bad of [{ plan: 'free', months: 1 }, { plan: 'pro', months: 0 }, { plan: 'pro', months: 1.5 }, { plan: 'pro', months: 1, count: 51 }, { plan: 'pro', months: 1, expires: '2001-01-01' }])
    assert.equal((await H('POST', '/api/owner/vouchers', bad, own)).status, 400, JSON.stringify(bad));
  const made = (await OK('POST', '/api/owner/vouchers', { plan: 'firm', months: 3, count: 3, note: 'promo' }, own)).codes;
  assert.equal(made.length, 3); assert.equal(new Set(made).size, 3);
  made.forEach((c) => assert.match(c, /^KK-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/));
  const vf = await firmOf('Voucher Firm'), vfId = (await firmRow(vf.email)).id;
  assert.equal((await H('POST', '/api/billing/voucher', { code: 'KK-AAAA-BBBB-CCCC' }, vf.c)).status, 400); // no such code
  const used = await OK('POST', '/api/billing/voucher', { code: '  ' + made[0].toLowerCase().replace(/-/g, ' ') + ' ' }, vf.c); // typed loosely: case, spaces
  assert.equal(used.plan, 'Firm'); assert.equal(used.months, 3);
  const vrow = await firmRow(vf.email);
  assert.equal(vrow.active_plan, 'firm'); assert.ok(daysTo(vrow.plan_expires) > 85 && daysTo(vrow.plan_expires) < 95, vrow.plan_expires);
  const again = await H('POST', '/api/billing/voucher', { code: made[0] }, vf.c);
  assert.equal(again.status, 400); assert.match(again.data.error, /already been used/);         // one use only
  assert.equal((await firmRow(vf.email)).plan_expires, vrow.plan_expires);
  const vbill = await OK('GET', '/api/billing', null, vf.c);
  assert.ok(vbill.payments.some((p) => p.note === 'Voucher' && p.ref_no === made[0] && p.amount === 0 && p.status === 'approved'));
  assert.ok((await logOf(vf.c)).some((a) => a.startsWith('Redeemed a voucher')));
  let ov = (await OK('GET', '/api/owner', null, own)).vouchers;
  const vst = (code) => ov.find((v) => v.code === code);
  assert.equal(vst(made[0]).state, 'used'); assert.equal(vst(made[0]).firm_name, 'Voucher Firm'); assert.equal(vst(made[1]).state, 'unused'); assert.equal(vst(made[1]).note, 'promo');
  assert.equal((await H('DELETE', '/api/owner/vouchers/' + vst(made[0]).id, null, own)).status, 400);   // a used one stays as it is
  await OK('DELETE', '/api/owner/vouchers/' + vst(made[1]).id, null, own);
  assert.equal((await H('POST', '/api/billing/voucher', { code: made[1] }, v1)).status, 400);          // disabled
  assert.equal((await H('POST', '/api/billing/voucher', { code: made[2] }, null)).status, 401);    // signed out
  // an expired voucher is refused
  const exp = (await OK('POST', '/api/owner/vouchers', { plan: 'pro', months: 1, expires: new Date().toLocaleDateString('en-CA') }, own)).codes[0];
  db.prepare('UPDATE vouchers SET expires=? WHERE code=?').run('2001-01-01', exp);
  const expired = await H('POST', '/api/billing/voucher', { code: exp }, v1);
  assert.equal(expired.status, 400); assert.match(expired.data.error, /expired/);
  ov = (await OK('GET', '/api/owner', null, own)).vouchers;
  assert.equal(vst(exp).state, 'expired'); assert.equal(vst(made[1]).state, 'disabled');
  const rev0 = (await OK('GET', '/api/owner', null, own)).revenue;
  await OK('POST', '/api/billing/voucher', { code: made[2] }, v1);
  assert.equal((await OK('GET', '/api/owner', null, own)).revenue, rev0);                          // vouchers add nothing to revenue
  for (let i = 0; i < 12; i++) await H('POST', '/api/billing/voucher', { code: 'KK-ZZZZ-ZZZZ-ZZZ' + i }, vf.c);
  assert.equal((await H('POST', '/api/billing/voucher', { code: made[1] }, vf.c)).status, 429);         // guessing is slowed down
  }
  t('vouchers: owner-made single-use codes turn a plan on, refuse reuse, expiry and disabled codes, and cannot be guessed quickly');

  // Pro tools: payroll, fixed assets, work tracker and client billing, each with a usage cap per plan
  {
  const Y = new Date().getFullYear(), pf = await firmOf('Payroll Pros'), pc = pf.c;
  assert.deepEqual((await OK('GET', '/api/me', null, pc)).quota, { employees: 2, assets: 3, tasks: 10, bills: 3 });       // the free trial
  const cid = (await OK('POST', '/api/clients', { name: 'Tindahan ni Nena', entity_type: 'individual', tax_type: 'nonvat', has_employees: true }, pc)).id;
  const CC = (p) => `/api/c/${cid}${p}`;
  // payroll
  const e1 = (await OK('POST', CC('/employees'), { name: 'Ana Reyes', monthly_basic: 30000, allowance: 2000, tin: '123-456-789', position: 'Cashier' }, pc)).id;
  const e2 = (await OK('POST', CC('/employees'), { name: 'Ben Cruz', monthly_basic: 12000, mwe: true }, pc)).id;
  const capE = await H('POST', CC('/employees'), { name: 'Carla', monthly_basic: 15000 }, pc);
  assert.equal(capE.status, 402); assert.equal(capE.data.upgrade, true); assert.match(capE.data.error, /free trial covers 2 active employees/);
  const pr = await OK('POST', CC('/payroll/run'), { period: `${Y}-01`, pay_date: `${Y}-01-31`, items: [{ employee_id: e1, overtime: 1000, absences: 500 }] }, pc);
  const xa = Tax.payroll({ period: 'monthly', monthlyBasic: 30000, overtime: 1000, absences: 500, nonTaxable: 2000 });
  assert.equal(pr.employees, 2); assert.equal(pr.tax, xa.tax); assert.ok(xa.tax > 0);
  assert.equal(pr.gross, 32500 + 12000);
  assert.equal(pr.net, Tax.r2(32500 - xa.eeContrib - xa.tax + 12000 - 1100));                                   // the minimum wage earner pays no tax
  const run1 = await OK('GET', CC('/payroll/runs/' + pr.id), null, pc);
  const ana = run1.slips.find((s) => s.name === 'Ana Reyes'), ben = run1.slips.find((s) => s.name === 'Ben Cruz');
  assert.equal(ana.taxable, xa.taxable); assert.equal(ana.sss_ee, 1500); assert.equal(ana.ph_ee, 750); assert.equal(ana.hdmf_ee, 200);
  assert.equal(ben.tax, 0); assert.equal(ben.taxable, 0); assert.equal(ben.net, 10900);
  const pj = (await OK('GET', CC('/journals') + `?from=${Y}-01-01&to=${Y}-01-31`, null, pc)).entries.find((j) => j.ref === `PR-${Y}-01`);
  const side = (k) => Tax.r2(pj.lines.reduce((a, l) => a + l[k], 0));
  assert.equal(pj.book, 'CDB'); assert.equal(side('debit'), side('credit'));
  assert.equal(pj.lines.find((l) => l.code === '6000').debit, 44500);
  assert.equal(pj.lines.find((l) => l.code === '6010').debit, Tax.r2(3030 + 750 + 200 + 1210 + 300 + 200));   // employer shares
  assert.equal(pj.lines.find((l) => l.code === '2130').credit, xa.tax);
  assert.equal((await H('POST', CC('/payroll/run'), { period: `${Y}-01`, pay_date: `${Y}-01-31` }, pc)).status, 400);   // one run per month
  assert.match((await H('DELETE', CC('/journals/' + pj.id), null, pc)).data.error, /payroll run/);                   // removed only through its run
  assert.equal((await H('DELETE', CC('/employees/' + e2), null, pc)).status, 400);                                       // has payroll history
  await OK('PUT', CC('/employees/' + e2), { name: 'Ben Cruz', monthly_basic: 12000, mwe: true, active: false }, pc);
  await OK('POST', CC('/employees'), { name: 'Carla', monthly_basic: 15000 }, pc);                                       // the inactive one frees a place
  assert.equal((await H('PUT', CC('/employees/' + e2), { name: 'Ben Cruz', monthly_basic: 12000, mwe: true, active: true }, pc)).status, 402);
  const sm = await OK('GET', CC('/payroll/summary') + `?year=${Y}`, null, pc);
  assert.equal(sm.rows.length, 2); assert.equal(sm.rows.find((r) => r.name === 'Ana Reyes').tax, xa.tax);
  const fq = await OK('GET', CC('/filing') + `?year=${Y}&q=1`, null, pc);
  const c1 = fq.sheets.find((s) => s.form === '1601-C' && s.period === `${Y} Jan`);
  assert.ok(c1, '1601-C worksheet from the payroll run');
  assert.equal(c1.lines.find((l) => l[0] === 'Total taxes withheld')[1], xa.tax);
  assert.equal(c1.lines.find((l) => l[0] === 'Total amount of compensation')[1], 44500);
  assert.equal(c1.lines.find((l) => l[0] === 'Taxable compensation')[1], xa.taxable);
  assert.ok(fq.checks.some((x) => x.includes(`${Y} Feb, ${Y} Mar`)));                                                    // months without a run are named
  // fixed assets
  const a1 = (await OK('POST', CC('/assets'), { name: 'Laptop', category: 'Computer equipment', acquired: `${Y}-01-15`, cost: 60000, life: 36 }, pc)).id;
  for (const b of [{ name: 'X', acquired: `${Y}-01-01`, cost: 0, life: 12 }, { name: 'X', acquired: `${Y}-01-01`, cost: 100, salvage: 200, life: 12 }, { name: 'X', acquired: `${Y}-01-01`, cost: 100, life: 0 }])
    assert.equal((await H('POST', CC('/assets'), b, pc)).status, 400, JSON.stringify(b));
  const d1 = await OK('POST', CC('/depreciation'), { period: `${Y}-03` }, pc);
  assert.equal(d1.amount, 5000); assert.equal(d1.assets, 1);                                                             // 3 of 36 months of 60,000
  assert.equal((await H('POST', CC('/depreciation'), { period: `${Y}-03` }, pc)).status, 400);                         // already posted
  assert.equal((await H('POST', CC('/depreciation'), { period: `${Y + 1}-01` }, pc)).status, 400);                     // not ahead of the calendar
  const d2 = await OK('POST', CC('/depreciation'), { period: `${Y}-06` }, pc);
  assert.equal(d2.amount, 5000);                                                                                          // April to June caught up in one run
  const fa = await OK('GET', CC('/assets'), null, pc);
  assert.equal(fa.assets[0].accumulated, 10000); assert.equal(fa.assets[0].book, 50000); assert.equal(fa.assets[0].monthly, 1666.67);
  assert.match((await H('PUT', CC('/assets/' + a1), { name: 'Laptop', acquired: `${Y}-01-15`, cost: 70000, life: 36 }, pc)).data.error, /fixed/);
  assert.equal((await H('DELETE', CC('/assets/' + a1), null, pc)).status, 400);
  assert.equal((await H('DELETE', CC('/depreciation/' + d1.id), null, pc)).status, 400);                               // latest run first
  const sch = await OK('GET', CC(`/assets/${a1}/schedule`), null, pc);
  assert.deepEqual(sch.rows.map((r) => r.expense), [20000, 20000, 20000]); assert.equal(sch.rows[2].book, 0);
  const dj = (await OK('GET', CC('/journals') + `?from=${Y}-06-30&to=${Y}-06-30`, null, pc)).entries.find((j) => j.ref === `DEP-${Y}-06`);
  assert.equal(dj.lines.find((l) => l.code === '6090').debit, 5000); assert.equal(dj.lines.find((l) => l.code === '1510').credit, 5000);
  await OK('DELETE', CC('/depreciation/' + d2.id), null, pc);
  assert.equal((await OK('GET', CC('/assets'), null, pc)).assets[0].accumulated, 5000);
  await OK('POST', CC('/assets'), { name: 'Desk', acquired: `${Y}-02-01`, cost: 8000, life: 60 }, pc);
  const a3 = (await OK('POST', CC('/assets'), { name: 'Printer', acquired: `${Y}-02-01`, cost: 9000, life: 36 }, pc)).id;
  assert.equal((await H('POST', CC('/assets'), { name: 'Chair', acquired: `${Y}-02-01`, cost: 3000, life: 36 }, pc)).status, 402);
  await OK('PUT', CC('/assets/' + a3), { name: 'Printer', acquired: `${Y}-02-01`, cost: 9000, life: 36, disposed: `${Y}-03-10` }, pc);
  await OK('POST', CC('/assets'), { name: 'Chair', acquired: `${Y}-02-01`, cost: 3000, life: 36 }, pc);              // a disposed asset no longer counts
  // work tracker
  const tl = await OK('GET', '/api/tasks', null, pc);
  assert.equal(tl.quota.max, 10); assert.equal(tl.users.length, 1);
  const tk = (await OK('POST', '/api/tasks', { title: 'Collect receipts', client_id: cid, due: `${Y}-01-31`, repeat: 'monthly', assignee: tl.users[0].id }, pc)).id;
  const fin = await OK('PUT', '/api/tasks/' + tk, { status: 'done' }, pc);
  assert.ok(fin.next);
  const tasks = (await OK('GET', '/api/tasks', null, pc)).tasks;
  const nx = tasks.find((x) => x.id === fin.next);
  assert.equal(nx.due, `${Y}-02-${new Date(Y, 2, 0).getDate()}`); assert.equal(nx.title, 'Collect receipts'); assert.equal(nx.status, 'todo'); // Jan 31 → end of February
  assert.equal(tasks.find((x) => x.id === tk).status, 'done');
  assert.equal((await OK('POST', '/api/tasks/checklist', { client_id: cid, month: `${Y}-01` }, pc)).added, 7);       // employees add payroll and 1601-C
  assert.equal((await H('POST', '/api/tasks/checklist', { client_id: cid, month: `${Y}-02` }, pc)).status, 402);     // 8 open + 7 is over the trial
  const other = await firmOf('Other Books');
  const ocid = (await OK('POST', '/api/clients', { name: 'Not Yours', entity_type: 'individual', tax_type: 'nonvat' }, other.c)).id;
  assert.equal((await H('POST', '/api/tasks', { title: 'Peek', client_id: ocid }, pc)).status, 400);                 // only the firm's own clients
  assert.equal((await H('PUT', '/api/tasks/' + tk, { status: 'todo' }, other.c)).status, 404);                       // nor another firm's tasks
  assert.equal((await H('DELETE', '/api/tasks/' + tk, null, other.c)).status, 404);
  // client billing
  const b1 = await OK('POST', '/api/fees', { client_id: cid, date: `${Y}-12-01`, due: `${Y}-12-15`, items: [{ desc: 'Monthly bookkeeping', amount: 5000 }, { desc: 'Filing of 2551Q', amount: 1500 }], vat: true, ewt_rate: 10 }, pc);
  assert.equal(b1.no, `SOA-${Y}-0001`);
  const fb = (await OK('GET', '/api/fees', null, pc)).bills.find((b) => b.id === b1.id);
  assert.equal(fb.subtotal, 6500); assert.equal(fb.vat, 780); assert.equal(fb.ewt, 650); assert.equal(fb.total, 6630);
  for (const b of [{ client_id: cid, date: `${Y}-12-01`, items: [] }, { client_id: cid, date: `${Y}-12-01`, items: [{ desc: 'X', amount: -5 }] }, { client_id: ocid, date: `${Y}-12-01`, items: [{ desc: 'X', amount: 5 }] }, { client_id: cid, date: `${Y}-12-10`, due: `${Y}-12-01`, items: [{ desc: 'X', amount: 5 }] }])
    assert.equal((await H('POST', '/api/fees', b, pc)).status, 400, JSON.stringify(b));
  assert.equal((await OK('POST', '/api/fees', { client_id: cid, date: `${Y}-12-02`, items: [{ desc: 'Retainer', amount: 3000 }] }, pc)).no, `SOA-${Y}-0002`);
  await OK('POST', '/api/fees', { client_id: cid, date: `${Y}-12-03`, items: [{ desc: 'Retainer', amount: 3000 }] }, pc);
  assert.equal((await H('POST', '/api/fees', { client_id: cid, date: `${Y}-12-04`, items: [{ desc: 'Retainer', amount: 3000 }] }, pc)).status, 402); // 3 a month on the trial
  await OK('PUT', '/api/fees/' + b1.id, { paid: true, paid_at: `${Y}-12-05`, paid_ref: 'OR 1001' }, pc);
  const fs1 = await OK('GET', '/api/fees', null, pc);
  assert.equal(fs1.summary.unpaid, 6000); assert.equal(fs1.summary.unpaid_count, 2);
  assert.equal((await H('PUT', '/api/fees/' + b1.id, { paid: false }, other.c)).status, 404);
  assert.equal((await OK('GET', '/api/fees', null, other.c)).bills.length, 0);                                     // each firm sees its own
  // Pro raises the caps, Firm removes them
  await OK('PUT', `/api/owner/firms/${(await firmRow(pf.email)).id}`, { plan: 'pro', plan_expires: `${Y + 1}-12-31` }, own);
  assert.equal((await OK('GET', CC('/payroll'), null, pc)).quota.max, 25);
  await OK('PUT', CC('/employees/' + e2), { name: 'Ben Cruz', monthly_basic: 12000, mwe: true, active: true }, pc);
  await OK('POST', '/api/fees', { client_id: cid, date: `${Y}-12-04`, items: [{ desc: 'Retainer', amount: 3000 }] }, pc);
  await OK('PUT', `/api/owner/firms/${(await firmRow(pf.email)).id}`, { plan: 'firm', plan_expires: `${Y + 1}-12-31` }, own);
  assert.equal((await OK('GET', '/api/tasks', null, pc)).quota.max, null);
  // payroll is for Philippine clients; the export and the log carry the new records
  const ic = (await OK('POST', '/api/clients', { name: 'SG Pte', region: 'intl', country: 'Singapore', currency: 'SGD', tax_name: 'GST', tax_rate: 9 }, pc)).id;
  assert.match((await H('POST', `/api/c/${ic}/employees`, { name: 'Lee', monthly_basic: 5000 }, pc)).data.error, /Philippine clients only/);
  const ex = await OK('GET', '/api/export', null, pc), xc = ex.clients.find((c) => c.id === cid);
  assert.equal(xc.employees.length, 3); assert.equal(xc.payroll_runs[0].payslips.length, 2); assert.equal(xc.fixed_assets.length, 4);
  assert.ok(ex.tasks.length >= 9); assert.equal(ex.billing_statements.length, 4);
  const lg = await logOf(pc);
  for (const a of ['Ran payroll|Tindahan ni Nena', 'Posted depreciation|Tindahan ni Nena', 'Added a month-end checklist|', 'Created a billing statement|', `Updated task #${tk}|`]) assert.ok(lg.includes(a), a);
  await OK('DELETE', CC('/payroll/runs/' + pr.id), null, pc);
  assert.equal((await OK('GET', CC('/journals') + `?from=${Y}-01-01&to=${Y}-01-31`, null, pc)).entries.filter((j) => j.ref === `PR-${Y}-01`).length, 0);
  }
  t('Pro tools: payroll with 1601-C, fixed assets with depreciation, work tracker, client billing, each capped by plan');

  // profiles: each member edits their own details, the admin the firm's, and the platform owner sees who is behind each firm
  {
  const Y = new Date().getFullYear(), pf = await firmOf('Profile Firm'), pc = pf.c;
  const me0 = await OK('GET', '/api/me', null, pc);
  assert.deepEqual([me0.user.phone, me0.user.position, me0.firm.address], ['', '', '']);                               // nothing is asked for at sign-up
  await OK('PUT', '/api/profile', { name: '  Maria Santos ', phone: '0917 123 4567', position: 'CPA' }, pc);
  await OK('PUT', '/api/firm', { name: 'Santos Accounting', address: 'Quezon City, Metro Manila' }, pc);
  const me1 = await OK('GET', '/api/me', null, pc);
  assert.deepEqual([me1.user.name, me1.user.phone, me1.user.position, me1.user.email], ['Maria Santos', '0917 123 4567', 'CPA', pf.email]);
  assert.deepEqual([me1.firm.name, me1.firm.address], ['Santos Accounting', 'Quezon City, Metro Manila']);
  // refused: no name, a phone that is not a phone. Role, owner flag and sign-in email cannot be set through the profile.
  assert.match((await H('PUT', '/api/profile', { name: ' ', phone: '' }, pc)).data.error, /name is required/);
  assert.match((await H('PUT', '/api/profile', { name: 'Maria', phone: 'call me maybe' }, pc)).data.error, /valid mobile number/);
  assert.match((await H('PUT', '/api/firm', { name: '' }, pc)).data.error, /firm name is required/);
  await OK('PUT', '/api/profile', { name: 'Maria Santos', phone: '+63 917 123 4567', position: 'CPA', role: 'staff', is_owner: 1, email: 'x@y.ph' }, pc);
  const me2 = await OK('GET', '/api/me', null, pc);
  assert.deepEqual([me2.user.role, me2.user.is_owner, me2.user.email, me2.user.phone], ['admin', false, pf.email, '+63 917 123 4567']);
  assert.equal((await H('PUT', '/api/profile', { name: 'X' })).status, 401);                                          // a visitor who is not signed in changes nothing
  // staff: their own profile yes, the firm's details no; the team list carries the details
  const fid = (await firmRow(pf.email)).id;
  await OK('PUT', `/api/owner/firms/${fid}`, { plan: 'pro', plan_expires: `${Y + 1}-12-31` }, own);
  await OK('POST', '/api/users', { name: 'Jun Staff', email: 'jun@profile.ph', password: 'password-123', role: 'staff' }, pc);
  const sc = (await H('POST', '/api/login', { email: 'jun@profile.ph', password: 'password-123' })).cookie;
  await OK('PUT', '/api/profile', { name: 'Jun dela Cruz', phone: '', position: 'Bookkeeper' }, sc);
  assert.equal((await H('PUT', '/api/firm', { name: 'Hijacked', address: 'x' }, sc)).status, 403);
  const team = await OK('GET', '/api/users', null, pc);
  assert.deepEqual(team.map((u) => [u.name, u.phone || '', u.position || '']), [['Maria Santos', '+63 917 123 4567', 'CPA'], ['Jun dela Cruz', '', 'Bookkeeper']]);
  // one member cannot touch another's profile: the route only ever writes the signed-in user
  await OK('PUT', '/api/profile', { name: 'Jun dela Cruz', position: 'Bookkeeper', id: team[0].id, user_id: team[0].id }, sc);
  assert.equal((await OK('GET', '/api/me', null, pc)).user.name, 'Maria Santos');
  // the platform owner sees the contact person of each firm and can list its people; nobody else can
  const row = await firmRow(pf.email);
  assert.deepEqual([row.name, row.address, row.contact, row.phone, row.position], ['Santos Accounting', 'Quezon City, Metro Manila', 'Maria Santos', '+63 917 123 4567', 'CPA']);
  const people = await OK('GET', `/api/owner/firms/${fid}/people`, null, own);
  assert.deepEqual(people.map((u) => [u.name, u.email, u.role, u.position || '']), [['Maria Santos', pf.email, 'admin', 'CPA'], ['Jun dela Cruz', 'jun@profile.ph', 'staff', 'Bookkeeper']]);
  assert.ok(people.every((u) => !('pass' in u)));                                                                      // never the password hash
  assert.equal((await H('GET', `/api/owner/firms/${fid}/people`, null, pc)).status, 403);
  // the data export and the activity log carry the new details
  const ex = await OK('GET', '/api/export', null, pc);
  assert.equal(ex.firm.address, 'Quezon City, Metro Manila'); assert.equal(ex.users[0].phone, '+63 917 123 4567'); assert.equal(ex.users[1].position, 'Bookkeeper');
  const lg = await logOf(pc);
  for (const a of ['Updated own profile|', 'Updated the firm details|']) assert.ok(lg.includes(a), a);
  }
  t('profiles: members edit their own details, the admin the firm, the owner sees who is behind each firm');

  // leads: optional answers at sign-up, a separate consent to receive offers, and an owner-only list
  {
  const reg = (body, ip) => H('POST', '/api/register', Object.assign({ firm: 'Lead Firm', name: 'Lea Lim', password: 'password-123', agree: true }, body), null, { 'X-Forwarded-For': ip }, pub2);
  assert.match((await reg({ email: 'badphone@lead.ph', phone: 'call me' }, '10.88.0.1')).data.error, /valid mobile number/);
  const l1 = await reg({ email: 'lea@lead.ph', phone: '0918 555 0101', source: 'Facebook', marketing: true }, '10.88.0.2');
  assert.equal(l1.status, 200);
  const l2 = await reg({ email: 'noad@lead.ph', firm: 'Quiet Books', name: 'Noel Ang', source: 'Billboard on EDSA' }, '10.88.0.3');  // not on the list of sources
  assert.equal(l2.status, 200);
  assert.equal((await OK('GET', '/api/me', null, l1.cookie)).user.marketing, true);
  assert.equal((await OK('GET', '/api/me', null, l2.cookie)).user.marketing, false);                                   // never ticked for anyone
  assert.equal((await H('GET', '/api/owner/leads', null, l1.cookie)).status, 403);                                     // owner only
  let leads = (await OK('GET', '/api/owner/leads', null, own)).rows;
  const lea = leads.find((r) => r.email === 'lea@lead.ph'), noel = leads.find((r) => r.email === 'noad@lead.ph');
  assert.deepEqual([lea.name, lea.phone, lea.source, lea.marketing, lea.firm, lea.plan, lea.clients], ['Lea Lim', '0918 555 0101', 'Facebook', true, 'Lead Firm', 'free', 0]);
  assert.ok(lea.marketing_at);                                                                                        // when they agreed
  assert.deepEqual([noel.source, noel.marketing, noel.phone], [null, false, null]);
  assert.ok(leads.every((r) => !('pass' in r)));                                                                         // never the password hash
  const ownEmail = (await OK('GET', '/api/me', null, own)).user.email;
  assert.ok(!leads.some((r) => r.email === ownEmail));                                                                   // the owner is not a lead
  // the person changes their mind in My Profile; a form without the box leaves it alone
  await OK('PUT', '/api/profile', { name: 'Lea Lim', marketing_set: '1' }, l1.cookie);
  assert.equal((await OK('GET', '/api/me', null, l1.cookie)).user.marketing, false);
  await OK('PUT', '/api/profile', { name: 'Noel Ang', marketing_set: '1', marketing: '1' }, l2.cookie);
  await OK('PUT', '/api/profile', { name: 'Noel Ang' }, l2.cookie);
  leads = (await OK('GET', '/api/owner/leads', null, own)).rows;
  assert.deepEqual([leads.find((r) => r.email === 'lea@lead.ph').marketing, leads.find((r) => r.email === 'noad@lead.ph').marketing], [false, true]);
  // downloading the list is written in the owner's Activity Log
  await OK('GET', '/api/owner/leads?download=1', null, own);
  assert.ok((await logOf(own)).some((a) => a.startsWith('Downloaded the leads list')));
  assert.equal((await OK('GET', '/api/export', null, l2.cookie)).users[0].marketing, 1);                               // in the firm's own data copy too
  }
  t('leads: optional mobile and source at sign-up, separate consent to offers that the person can change, owner-only list');

  // email codes for passwords (SMTP, e.g. Purelymail), against a stand-in mail server on this computer
  {
  const net = require('node:net'), mails = [];
  const smtp = net.createServer((s) => {
    let buf = '', inData = false, msg = '', auth = '';
    s.write('220 test ESMTP\r\n');
    s.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (inData) { if (line === '.') { inData = false; mails.push({ auth, msg }); msg = ''; s.write('250 queued\r\n'); } else msg += line.replace(/^\./, '') + '\n'; continue; }
        const c = line.slice(0, 4).toUpperCase();
        if (c === 'EHLO') s.write('250-test\r\n250 AUTH PLAIN\r\n');
        else if (c === 'AUTH') { auth = Buffer.from(line.slice(11), 'base64').toString(); s.write(auth.endsWith('\0good-pass') ? '235 ok\r\n' : '535 bad credentials\r\n'); }
        else if (c === 'MAIL' || c === 'RCPT') s.write('250 ok\r\n');
        else if (c === 'DATA') { inData = true; s.write('354 go\r\n'); }
        else if (c === 'QUIT') { s.write('221 bye\r\n'); s.end(); }
        else s.write('500 what\r\n');
      }
    });
    s.on('error', () => {});
  });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitMail = async (count) => { for (let i = 0; i < 150 && mails.length < count; i++) await sleep(20); assert.equal(mails.length, count); return mails[count - 1]; };
  const textOf = (m) => Buffer.from(m.msg.split('Content-Transfer-Encoding: base64\n\n')[1].split('\n--')[0].replace(/\n/g, ''), 'base64').toString();
  const toOf = (m) => (m.msg.match(/^To: <(.+)>$/m) || [])[1];
  const codeOf = (m) => textOf(m).match(/\n(\d{6})\n/)[1];
  const other = (code) => (code === '111111' ? '222222' : '111111');
  // off until the mailbox is set: passwords change with the current password only, and no "Forgot password?"
  assert.equal((await OK('GET', '/api/captcha', null, null)).mail, false);
  assert.equal((await H('POST', '/api/password/forgot', { email: 'x@y.ph' }, null, { 'X-Forwarded-For': '10.89.9.9' }, pub2)).status, 400);
  Object.assign(process.env, { KWENTAKO_SMTP_HOST: '127.0.0.1', KWENTAKO_SMTP_PORT: String(smtp.address().port), KWENTAKO_SMTP_SECURE: 'none', KWENTAKO_SMTP_USER: 'noreply@kwentako.test', KWENTAKO_SMTP_PASS: 'good-pass' });
  assert.equal((await OK('GET', '/api/captcha', null, null)).mail, true);
  const r1 = await H('POST', '/api/register', { firm: 'Mail Firm', name: 'Mia Cruz', email: 'mia@mail.ph', password: 'password-123', agree: true }, null, { 'X-Forwarded-For': '10.89.0.1' }, pub2);
  assert.equal(r1.status, 200);
  let mia = r1.cookie;
  assert.equal((await OK('GET', '/api/me', null, mia)).mail, true);
  // change password while signed in: current password, then the emailed code
  assert.match((await H('POST', '/api/password', { current: 'password-123', password: 'new-pass-456' }, mia)).data.error, /code/);
  assert.match((await H('POST', '/api/password', { current: 'wrong-one', password: 'new-pass-456', otp: '123456' }, mia)).data.error, /Current password is wrong/);
  const sent = await OK('POST', '/api/password/otp', {}, mia);
  assert.match(sent.sent_to, /^m\*+@mail\.ph$/);                                                       // the address is masked
  let m = await waitMail(1);
  assert.equal(toOf(m), 'mia@mail.ph'); assert.equal(m.auth, '\0noreply@kwentako.test\0good-pass');
  assert.match(m.msg, /^From: KwentaKo <noreply@kwentako\.test>$/m);
  const code = codeOf(m);
  assert.match((await H('POST', '/api/password', { current: 'password-123', password: 'new-pass-456', otp: other(code) }, mia)).data.error, /code is wrong/);
  const second = (await H('POST', '/api/login', { email: 'mia@mail.ph', password: 'password-123' }, null, { 'X-Forwarded-For': '10.89.0.1' }, pub2)).cookie;
  const ch = await H('POST', '/api/password', { current: 'password-123', password: 'new-pass-456', otp: code }, mia);
  assert.equal(ch.status, 200); mia = ch.cookie;
  assert.equal((await H('GET', '/api/me', null, second)).status, 401);                                    // other sign-ins end
  assert.match((await waitMail(2)).msg, /^Subject: Your KwentaKo password was changed$/m);               // a notice to the account's email
  assert.match((await H('POST', '/api/password', { current: 'new-pass-456', password: 'another-pass-1', otp: code }, mia)).data.error, /expired or was not requested/); // a code works once
  // forgot password: the same answer for an email with no account, and nothing is sent to it
  const fg = (email, ip = '10.89.0.2') => H('POST', '/api/password/forgot', { email }, null, { 'X-Forwarded-For': ip }, pub2);
  const none = await fg('nobody@mail.ph');
  assert.deepEqual([none.status, none.data], [200, { ok: true }]);
  await sleep(150); assert.equal(mails.length, 2);
  const yes = await fg('MIA@mail.ph');
  assert.deepEqual([yes.status, yes.data], [200, { ok: true }]);
  m = await waitMail(3); assert.equal(toOf(m), 'mia@mail.ph'); assert.match(textOf(m), /reset your KwentaKo password/);
  const rs = (body) => H('POST', '/api/password/reset', Object.assign({ email: 'mia@mail.ph' }, body), null, { 'X-Forwarded-For': '10.89.0.3' }, pub2);
  assert.match((await rs({ otp: codeOf(m), password: 'short' })).data.error, /at least 8/);                // checked before the code is used up
  const same = (await rs({ otp: other(codeOf(m)), password: 'reset-pass-789' })).data.error;
  assert.match(same, /code is wrong or has expired/);
  const stranger = await H('POST', '/api/password/reset', { email: 'nobody@mail.ph', otp: '123456', password: 'reset-pass-789' }, null, { 'X-Forwarded-For': '10.89.0.3' }, pub2);
  assert.equal(stranger.data.error, same);                                                               // the same answer for an email with no account
  for (let i = 0; i < 4; i++) assert.equal((await rs({ otp: other(codeOf(m)), password: 'reset-pass-789' })).data.error, same);
  assert.equal((await rs({ otp: codeOf(m), password: 'reset-pass-789' })).data.error, same);           // five wrong tries and the code is dead
  await fg('mia@mail.ph'); m = await waitMail(4);
  const done = await rs({ otp: codeOf(m), password: 'reset-pass-789' });
  assert.equal(done.status, 200);
  assert.equal((await OK('GET', '/api/me', null, done.cookie)).user.email, 'mia@mail.ph');               // signed in on this device
  assert.equal((await H('GET', '/api/me', null, mia)).status, 401);                                       // the old sign-in ended
  assert.equal((await H('POST', '/api/login', { email: 'mia@mail.ph', password: 'reset-pass-789' }, null, { 'X-Forwarded-For': '10.89.0.1' }, pub2)).status, 200);
  assert.match((await waitMail(5)).msg, /^Subject: Your KwentaKo password was changed$/m);
  assert.ok((await logOf(done.cookie)).some((a) => a.startsWith('Reset own password with an email code')));
  await fg('mia@mail.ph'); await waitMail(6);
  await fg('mia@mail.ph'); await sleep(150);
  assert.equal(mails.length, 6);                                                                          // at most 3 codes per email in 15 minutes
  // the owner checks the mailbox from the Owner Console
  assert.equal((await H('POST', '/api/owner/mail-test', {}, done.cookie)).status, 403);
  const ownEmail = (await OK('GET', '/api/me', null, own)).user.email;
  assert.equal((await OK('POST', '/api/owner/mail-test', {}, own)).sent_to, ownEmail);
  assert.equal(toOf(await waitMail(7)), ownEmail);
  process.env.KWENTAKO_SMTP_PASS = 'wrong-pass';
  const bad = await H('POST', '/api/owner/mail-test', {}, own);
  assert.equal(bad.status, 502); assert.match(bad.data.error, /Sending failed: sign-in to the mail server refused: 535/);
  process.env.KWENTAKO_SMTP_PASS = 'good-pass';
  // the owner's 12-character rule shows only to someone holding a right code, and that code still works after it
  const ownR = await H('POST', '/api/password/forgot', { email: ownEmail }, null, { 'X-Forwarded-For': '10.89.0.4' }, pub2);
  assert.equal(ownR.status, 200);
  const ownCode = codeOf(await waitMail(8));
  const rsO = (body) => H('POST', '/api/password/reset', Object.assign({ email: ownEmail }, body), null, { 'X-Forwarded-For': '10.89.0.5' }, pub2);
  assert.match((await rsO({ otp: other(ownCode), password: 'short-pw-1' })).data.error, /code is wrong or has expired/); // a stranger learns nothing
  assert.match((await rsO({ otp: ownCode, password: 'short-pw-1' })).data.error, /at least 12/);
  assert.equal((await H('GET', '/api/me', null, own)).status, 200);                                     // nothing changed yet
  const ownDone = await rsO({ otp: ownCode, password: 'owner-reset-pass-2026' });
  assert.equal(ownDone.status, 200);
  assert.equal((await H('GET', '/api/me', null, own)).status, 401);                                     // the old owner sign-in ended
  for (const k of ['KWENTAKO_SMTP_HOST', 'KWENTAKO_SMTP_PORT', 'KWENTAKO_SMTP_SECURE', 'KWENTAKO_SMTP_USER', 'KWENTAKO_SMTP_PASS']) delete process.env[k];
  await new Promise((r) => smtp.close(r));
  }
  t('email codes: change password needs a code from the email, forgot password without telling which emails exist, tries and send limits, owner test email');

  // search engines and link previews: the landing page describes itself; robots.txt and the sitemap are served
  {
  const SITE = 'https://kwentako.magia.ph', get = async (u) => { const r = await fetch(base + u); return { status: r.status, type: r.headers.get('content-type') || '', text: await r.text() }; };
  const page = (await get('/')).text;
  for (const s of ['<meta name="description" content="', `<link rel="canonical" href="${SITE}/">`, `<meta property="og:image" content="${SITE}/og.png">`, '<meta name="twitter:card" content="summary_large_image">']) assert.ok(page.includes(s), s);
  const desc = /<meta name="description" content="([^"]+)">/.exec(page)[1];
  assert.ok(desc.length >= 110 && desc.length <= 160, 'description length ' + desc.length);                             // long enough to say something, short enough not to be cut
  const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(page)[1]);                     // must stay valid JSON
  const app = ld['@graph'].find((x) => x['@type'] === 'SoftwareApplication');
  assert.deepEqual(app.offers.map((o) => [o.name, o.price, o.priceCurrency]), [['Free', '0', 'PHP'], ['Pro', '499', 'PHP'], ['Firm', '1299', 'PHP']]);
  for (const shown of ['₱0', '₱499', '₱1,299', '3 clients', '10 clients', 'Unlimited clients']) assert.ok(page.includes(shown), shown); // the same prices and limits a visitor reads on the page
  assert.ok(!('aggregateRating' in app) && !('review' in app));                                                         // no ratings we do not have
  const robots = await get('/robots.txt');
  assert.equal(robots.status, 200); assert.match(robots.type, /^text\/plain/);
  assert.ok(robots.text.includes('Disallow: /api/')); assert.ok(robots.text.includes(`Sitemap: ${SITE}/sitemap.xml`));
  const map = await get('/sitemap.xml');
  assert.equal(map.status, 200); assert.match(map.type, /xml/);
  for (const u of ['/', '/terms.html', '/privacy.html']) {
    assert.ok(map.text.includes(`<loc>${SITE}${u}</loc>`), u);
    assert.equal((await get(u)).status, 200);                                                                            // every listed page exists
  }
  for (const u of ['/terms.html', '/privacy.html']) assert.ok((await get(u)).text.includes(`<link rel="canonical" href="${SITE}${u}">`), u);
  const og = await fetch(base + '/og.png');
  assert.equal(og.status, 200); assert.equal(og.headers.get('content-type'), 'image/png');
  const png = Buffer.from(await og.arrayBuffer());
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);                                          // the size link previews expect
  }
  t('search engines: page description, link preview image, structured data in step with the prices, robots.txt and sitemap');

  // free public calculators under /tools/: each page stands on its own for a search engine, and its figures come from tax.js
  {
  const SITE = 'https://kwentako.magia.ph', get = async (u) => { const r = await fetch(base + u, { redirect: 'manual' }); return { status: r.status, type: r.headers.get('content-type') || '', loc: r.headers.get('location'), text: await r.text() }; };
  // the committed pages are what seo/build.mjs writes from tax.js today: a changed rate cannot leave an old figure in a page
  const built = require('node:child_process').spawnSync(process.execPath, ['seo/build.mjs', '--check'], { cwd: __dirname, encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr + built.stdout);
  const map = (await get('/sitemap.xml')).text, urls = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(SITE, ''));
  const tools = urls.filter((u) => u.startsWith('/tools/') && u !== '/tools/');
  assert.ok(tools.length >= 11 && urls.includes('/tools/') && urls.includes('/'));
  const hub = await get('/tools/');
  assert.equal(hub.status, 200); assert.match(hub.type, /^text\/html/);
  const titles = new Set();
  for (const u of ['/tools/', ...tools]) {
    const p = await get(u);
    assert.equal(p.status, 200, u);
    assert.ok(p.text.includes(`<link rel="canonical" href="${SITE}${u}">`), u);                                          // one address per page
    const title = /<title>([^<]+)<\/title>/.exec(p.text)[1], desc = /<meta name="description" content="([^"]+)">/.exec(p.text)[1];
    assert.ok(!titles.has(title), 'title used twice: ' + title); titles.add(title);
    assert.ok(desc.length >= 110 && desc.length <= 160, u + ' description length ' + desc.length);
    assert.equal((p.text.match(/<h1>/g) || []).length, 1, u);
    JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(p.text)[1]);                              // must stay valid JSON
    assert.ok(!/undefined|NaN|\[object/.test(p.text.replace(/<script[\s\S]*?<\/script>/g, '')), u);                      // no hole in a computed sentence
    assert.ok(p.text.includes('href="/">Start free</a>'), u);                                                              // every page leads to the sign-up
    if (u !== '/tools/') assert.ok(hub.text.includes(`href="${u}"`), 'the list of calculators links to ' + u);
    for (const m of p.text.matchAll(/(?:href|src)="(\/[^"#]*)/g)) assert.equal((await get(m[1])).status, 200, u + ' links to ' + m[1]); // no dead link, script or stylesheet
  }
  assert.ok((await get('/')).text.includes('href="/tools/"'));                                                             // the landing page links to them
  // the example on the page and the calculator give the same figures as the app's tax engine
  const Tax = require('./public/tax.js'), K = require('./public/calc.js');
  const vatPage = (await get('/tools/vat-calculator/')).text;
  assert.ok(vatPage.includes('data-calc="vatx"') && vatPage.includes('<td class="n">₱10,000.00</td>') && vatPage.includes('<td class="n">₱1,200.00</td>'));
  assert.equal(K.rowsHtml('vatx', Tax, { amount: '11200', inclusive: true }), vatPage.split('<tbody id="calc-result" aria-live="polite">')[1].split('</tbody>')[0]); // what the browser draws from the form equals what was written into the page
  assert.ok((await get('/tools/income-tax-calculator/')).text.includes('₱' + K.peso(Tax.individual({ sales: 1200000, method: '8pct' }).taxDue)));
  assert.ok(K.rowsHtml('pay', Tax, { monthlyBasic: 30000, period: 'monthly' }).includes('₱' + K.peso(Tax.payroll({ monthlyBasic: 30000, period: 'monthly' }).netPay)));
  for (const id of Object.keys(K.CALCS)) assert.ok(!/NaN|undefined/.test(K.rowsHtml(id, Tax, {})), id);                    // an empty form still computes
  assert.equal(K.peso(1234567.891), '1,234,567.89'); assert.equal(K.peso(-0.001), '0.00');
  // a folder has one address, and nothing outside public/ is served
  const bare = await get('/tools'); assert.equal(bare.status, 301); assert.equal(bare.loc, '/tools/');
  assert.equal((await get('/tools/vat-calculator')).loc, '/tools/vat-calculator/');
  assert.equal((await get('/tools/no-such-calculator/')).status, 404);
  const raw = (p) => new Promise((res, rej) => require('node:http').get({ host: '127.0.0.1', port: server.address().port, path: p }, (r) => { r.resume(); res([r.statusCode, r.headers.location]); }).on('error', rej)); // as typed: fetch would tidy the dots away first
  for (const p of ['/.env', '/server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/tools/..%2f..%2fserver.js', '/tools/%2e%2e/%2e%2e/server.js', '/.git/config', '/seo/build.mjs', '/..%2f']) {
    const [status, loc] = await raw(p);
    assert.ok(status === 403 || status === 404, p + ' answered ' + status); assert.equal(loc, undefined, p);
  }
  for (const p of ['//example.com', '//example.com/', '/%5Cexample.com', '//tools']) assert.equal((await raw(p))[1], undefined, p);       // never a redirect to another site
  }
  t('free public calculators: every page is complete and linked, figures match the tax engine, folders redirect safely');
  publicServer.close();

  // scan a receipt: the text read from a photo becomes the fields of a purchase (public/receipt.js); figures are only ever read, never made up
  {
    const R = require('./public/receipt.js'), opts = { today: '2026-12-10', ownTin: '123-456-789-00000', suppliers: ['Mabuhay Hardware'] };
    const or = R.parse(['MABUHAY HARDWARE AND CONSTRUCTION SUPPLY', '123 Rizal Ave., Angono, Rizal', 'VAT REG TIN: 234-567-891-000', 'OFFICIAL RECEIPT', 'OR No. 004512   Date: 12/08/2026', 'Sold to: Dela Cruz Trading', 'TIN: 123-456-789-00000',
      '2 Cement 40kg @ 280.00   560.00', '5 Deformed bar 10mm @ 138.00  690.00', 'VATable Sales   1,116.07', 'VAT-Exempt Sales   0.00', 'Zero-Rated Sales 0.00', 'VAT Amount (12%)   133.93', 'TOTAL AMOUNT DUE   1,250.00', 'Cash 1,500.00', 'Change 250.00'].join('\n'), opts);
    assert.deepEqual([or.supplier, or.tin, or.date, or.ref_no, or.amount, or.vat, or.vat_class, or.amount_guess, or.missing.length],
      ['Mabuhay Hardware', '234-567-891-000', '2026-12-08', '004512', 1250, 133.93, 'vatable', false, 0]);          // the supplier already in the books, the seller's TIN (not the buyer's), the total (not the cash handed over)
    const nonvat = R.parse(['Aling Nena Sari-Sari Store', 'NON-VAT REG TIN 345 678 912 000', 'Sales Invoice No: 0123', 'December 9, 2026', 'Bond paper  250.00', 'Ballpen  75.00', 'SUBTOTAL 325.00', 'T0TAL   325.00'].join('\n'), opts);
    assert.deepEqual([nonvat.supplier, nonvat.tin, nonvat.date, nonvat.ref_no, nonvat.amount, nonvat.vat, nonvat.vat_class], ['Aling Nena Sari-Sari Store', '345-678-912-000', '2026-12-09', '0123', 325, null, 'nonvat']); // a misread "TOTAL" still counts
    const fuel = R.parse(['PETRON CORPORATION', 'VAT REG TIN 000-168-801-00123', '09-Dec-2026 14:22', 'XCS Unleaded 18.52 L   1,150.09', 'VAT 12%  123.22', 'Cash Tendered 1,200.00', 'Change 49.91'].join('\n'), opts);
    assert.deepEqual([fuel.amount, fuel.amount_guess, fuel.vat, fuel.date, fuel.account_hint], [1150.09, true, 123.22, '2026-12-09', 'Transportation']); // no "total" line: the largest amount that is not cash or change, and it says so
    // what cannot be read is reported, not invented
    const blank = R.parse('~~ |||\nxx', opts);
    assert.deepEqual([blank.amount, blank.date, blank.supplier, blank.vat_class], [null, null, null, null]); assert.deepEqual(blank.missing, ['supplier', 'date', 'total amount', 'VAT type']);
    assert.equal(R.parse('ABC STORE\nDate: 12/25/2026\nTOTAL 100.00', opts).date, null);                                   // a date after today was misread
    assert.equal(R.parse('ABC STORE\nDate: 25/11/2026\nTOTAL 100.00', opts).date, '2026-11-25');                           // day first when the first number cannot be a month
    assert.deepEqual(R.moneyIn('2 150.00  300.00'), [150, 300]);                                                             // a quantity is not part of the price
    assert.equal(R.parse('ABC STORE\nVAT 12% 50.00\nTOTAL 100.00', opts).vat, null);                                        // VAT that does not agree with the total is dropped
    assert.equal(R.findTin(['TIN: 123-456-789-00000', 'VAT REG TIN 234567891000'], '123-456-789-00000'), '234-567-891-000');
    // the page loads the reader, and the OCR files it starts on first use are all in place
    const idx = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    assert.ok(idx.indexOf('src="/receipt.js"') > 0 && idx.indexOf('src="/receipt.js"') < idx.indexOf('src="/app.js"'));
    for (const v of ['tesseract.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'eng.traineddata.gz']) assert.ok(fs.statSync(path.join(__dirname, 'public', 'vendor', 'tesseract', v)).size > 50000, v);
  }
  t('scan a receipt: supplier, TIN, date, number, total and VAT read from the text, nothing invented, reader files in place');

  console.log(`\nAll ${n} test groups passed.`);
  server.close(); db.close();
  fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error('\nFAILED:', e); process.exit(1); });
