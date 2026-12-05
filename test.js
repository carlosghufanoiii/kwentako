'use strict';
/* End-to-end test: runs the server on a temp database and checks the accounting and tax numbers. */
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwentako-test-'));
process.env.KWENTAKO_DATA = dir;
const { server, publicServer, db } = require('./server.js');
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
async function envCheck() {
  await new Promise((r) => publicServer.listen(0, '127.0.0.1', r));
  const pub = 'http://127.0.0.1:' + publicServer.address().port;
  const reg = async (root, email, headers = {}) => {
    const r = await fetch(root + '/api/register', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify({ firm: 'Firm of ' + email, name: 'N', email, password: 'password123', agree: true }) });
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
  await ok('POST', '/api/register', { agree: true, firm: 'Test CPA', name: 'Ana Test', email: 'ana@test.ph', password: 'password1' });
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
  assert.equal((await ok('GET', '/api/billing')).ganap.url, 'https://ganap.net/p/kwentako');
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
  assert.equal((await call('POST', '/api/login', { email: 'ana@test.ph', password: 'password1' }, false)).status, 200);
  const log = await ok('GET', '/api/audit');
  for (const a of ['Recorded a sale', 'Changed the books lock date', `Deleted sale #${openSale.id}`, 'Signed in']) assert.ok(log.some((r) => r.action === a), 'audit has: ' + a);
  assert.equal(JSON.stringify(log).includes('password'), false);
  assert.equal((await call('POST', '/api/password', { current: 'nope', password: 'newpassword1' })).status, 400);
  await ok('POST', '/api/password', { current: 'password1', password: 'newpassword1' });
  assert.equal((await call('POST', '/api/login', { email: 'ana@test.ph', password: 'password1' }, false)).status, 401);
  assert.equal((await call('POST', '/api/login', { email: 'ana@test.ph', password: 'newpassword1' }, false)).status, 200);
  assert.equal((await ok('GET', '/api/me')).user.email, 'ana@test.ph');                                 // the current session survives the change
  const benF = (await ok('GET', '/api/owner')).firms.find((f) => f.email === 'ben@test.ph');
  const reset = await ok('POST', `/api/owner/firms/${benF.id}/reset-password`, {});
  assert.equal(reset.email, 'ben@test.ph'); assert.ok(reset.temp.length >= 10);
  const exp = await ok('GET', '/api/export');
  assert.equal(exp.format, 'kwentako-export-1'); assert.ok(exp.clients.length >= 1 && exp.clients[0].journals.length > 0 && exp.clients[0].journals[0].lines.length >= 2);
  assert.equal(JSON.stringify(exp).includes('"pass"'), false);                                           // no password hashes in the export
  assert.equal((await ok('GET', '/api/legal')).name, 'MAGIA Philippines');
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

  console.log(`\nAll ${n} test groups passed.`);
  server.close(); db.close();
  fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error('\nFAILED:', e); process.exit(1); });
