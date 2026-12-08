/* KwentaKo public calculators: the free pages under /tools/.
   One definition per calculator: its fields and how the result rows are built. Every figure comes from Tax (tax.js).
   The same file runs in the browser (it wires up the form on the page) and in seo/build.mjs (it writes the form and the example result into the page).
   The calculators inside the app are CALCS in app.js: when a field or a row changes there, change it here too. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.KKCalc = api; api.mount(root.document, root.Tax); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Written out by hand so a page built on one computer is identical to a page built on another.
  const peso = (n) => {
    n = Math.round((Number(n) || 0) * 100) / 100;
    const p = Math.abs(n).toFixed(2).split('.');
    return (n < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + p[1];
  };
  const pct = (x) => Math.round(x * 10000) / 100 + '%';
  const N = (k, label, extra) => Object.assign({ k, label, type: 'number' }, extra);
  const METHOD = { itemized: 'Itemized deductions', osd: 'OSD (40%)', '8pct': '8% option' };

  const CALCS = {
    ind: {
      fields: () => [N('sales', 'Gross sales / receipts (annual or year-to-date)'), N('cogs', 'Cost of sales'), N('expenses', 'Operating expenses (itemized)'), N('otherIncome', 'Other non-operating income'),
        N('compensation', 'Taxable compensation income (if mixed-income)'), N('cwt', 'Creditable tax withheld (2307)'), N('paid', 'Tax paid in previous quarters')],
      run: (v, T) => {
        const all = T.compareIndividual(v), elig = all.filter((m) => m.method !== '8pct' || m.eligible), best = elig.reduce((a, b) => (b.taxDue < a.taxDue ? b : a));
        const rows = [];
        for (const m of all) rows.push([`<b>${METHOD[m.method]}</b>${m === best ? ' <span class="pill">lowest</span>' : ''}${m.method === '8pct' && !m.eligible ? ' <span class="pill red">not eligible</span>' : ''}`, ''],
          [m.method === '8pct' ? 'Taxable base (gross less ₱250,000 if purely self-employed)' : 'Taxable income', m.method === '8pct' ? m.base + (v.compensation || 0) : m.taxableIncome], ['Income tax due', m.taxDue], ['Tax payable after credits', m.payable, 1]);
        if (v.sales > 0 && v.sales <= 3000000) rows.push(['Percentage tax (3%) if NOT on 8% and non-VAT', T.percentageTax(v.sales)]);
        return rows;
      },
    },
    corp: {
      fields: () => [N('sales', 'Gross sales / revenue'), N('cogs', 'Cost of sales / services'), N('expenses', 'Allowable deductions'), N('otherIncome', 'Other taxable income'), N('totalAssets', 'Total assets, excluding land'),
        { k: 'method', label: 'Deduction method', type: 'select', options: [['itemized', 'Itemized'], ['osd', 'OSD (40% of gross income)']] }, { k: 'applyMcit', label: 'Subject to MCIT (4th year of operations onward)', type: 'checkbox', full: true },
        N('excessMcit', 'Excess MCIT from prior years'), N('cwt', 'Creditable tax withheld (2307)'), N('paid', 'Tax paid in previous quarters')],
      run: (v, T) => { const r = T.corporate(v); return [['Gross income', r.grossIncome], ['Less: deductions', r.deduction], ['Net taxable income', r.taxableIncome, 1], [`RCIT at ${pct(r.rate)}`, r.rcit], ['MCIT at 2%', r.mcit], [`Income tax due (${r.basis})`, r.taxDue, 1], ['Less: tax credits and payments', r.credits], ['Income tax payable', r.payable, 1]]; },
    },
    vat: {
      fields: () => [N('vatableSales', 'VATable sales (net of VAT)'), N('zeroRated', 'Zero-rated sales'), N('exempt', 'Exempt sales'), N('vatablePurchases', 'Purchases with input VAT (net of VAT)'), N('otherInputVat', 'Other allowable input VAT'), N('carryOver', 'Excess input VAT from previous quarter'), N('vatWithheld', 'VAT withheld / other credits')],
      run: (v, T) => { const r = T.vat(v); return [['Total sales', r.totalSales], ['Output VAT (12%)', r.outputVat], ['Input VAT for the quarter', r.inputVat], ['Total available input VAT', r.totalInput], ['VAT payable', r.payable, 1], ['Excess input VAT to carry over', r.excessInput]]; },
    },
    vatx: {
      fields: () => [N('amount', 'Amount', { full: true }), { k: 'inclusive', label: 'Amount already includes VAT', type: 'checkbox', full: true }],
      run: (v, T) => { const r = T.vatSplit(v.amount, v.inclusive); return [['Net of VAT', r.net], ['VAT (12%)', r.vat], ['Gross (VAT-inclusive)', r.gross, 1]]; },
    },
    pt: {
      fields: () => [N('gross', 'Gross sales / receipts for the quarter', { full: true }), N('rate', 'Rate (%)', { full: true })],
      run: (v, T) => [['Percentage tax due', T.percentageTax(v.gross, v.rate), 1]],
    },
    pay: {
      fields: () => [N('monthlyBasic', 'Monthly basic salary'), { k: 'period', label: 'Pay period', type: 'select', options: [['monthly', 'Monthly'], ['semimonthly', 'Semi-monthly'], ['weekly', 'Weekly'], ['daily', 'Daily']] },
        N('overtime', 'Overtime and other taxable pay (this period)'), N('taxableAllowance', 'Taxable allowances (this period)'), N('nonTaxable', 'Non-taxable / de minimis (this period)'), N('absences', 'Absences / tardiness deduction'),
        { k: 'minimumWage', label: 'Minimum wage earner (exempt from withholding)', type: 'checkbox', full: true }, { k: 'noContrib', label: 'No SSS / PhilHealth / Pag-IBIG deduction this period', type: 'checkbox', full: true }],
      run: (v, T) => { const r = T.payroll(v); return [['Basic pay this period', r.basic], ['Gross pay', r.grossPay, 1], [`SSS, employee share (monthly, MSC ₱${peso(r.sss.msc)})`, r.sss.ee], ['PhilHealth, employee share (monthly)', r.philhealth.ee], ['Pag-IBIG, employee share (monthly)', r.pagibig.ee],
        ['Employee contributions this period', r.eeContrib], ['Taxable compensation', r.taxable], ['Withholding tax', r.tax, 1], ['NET PAY', r.netPay, 1], ['Employer share this period (SSS + EC, PhilHealth, Pag-IBIG)', r.erContrib]]; },
    },
    contrib: {
      fields: () => [N('monthly', 'Monthly basic salary', { full: true })],
      run: (v, T) => { const s = T.sss(v.monthly), p = T.philhealth(v.monthly), h = T.pagibig(v.monthly); return [
        [`<b>SSS</b> (monthly salary credit ₱${peso(s.msc)})`, ''], ['Employee share', s.ee], ['Employer share, including EC', s.er],
        ['<b>PhilHealth</b>', ''], ['Employee share', p.ee], ['Employer share', p.er],
        ['<b>Pag-IBIG</b>', ''], ['Employee share', h.ee], ['Employer share', h.er],
        ['Total deducted from the employee', T.r2(s.ee + p.ee + h.ee), 1], ['Total paid by the employer', T.r2(s.er + p.er + h.er), 1], ['Total remitted for the month', T.r2(s.ee + p.ee + h.ee + s.er + p.er + h.er), 1]]; },
    },
    ewt: {
      fields: (T) => [N('amount', 'Invoice amount', { full: true }), { k: 'inclusive', label: 'Amount includes 12% VAT', type: 'checkbox', full: true },
        { k: 'atc', label: 'Nature of payment (ATC)', type: 'select', full: true, options: T.ATC.slice(1).map((a) => [a.code, `${a.code} · ${a.rate}% · ${a.desc}`]) }],
      run: (v, T) => { const a = T.ATC.find((x) => x.code === v.atc) || T.ATC[1], r = T.ewt(v.amount, a.rate, v.inclusive); return [['Tax base (net of VAT)', r.base], ['VAT', r.vat], [`Tax to withhold (${a.rate}%)`, r.tax, 1], ['Net amount payable to supplier', r.netPayment, 1]]; },
    },
    pen: {
      fields: () => [N('taxDue', 'Basic tax due'), { k: 'dueDate', label: 'Due date', type: 'date' }, { k: 'payDate', label: 'Date of payment', type: 'date' },
        { k: 'tier', label: 'Taxpayer classification', type: 'select', options: [['medium', 'Medium / large (₱20M gross sales and above)'], ['small', 'Small (₱3M to under ₱20M)'], ['micro', 'Micro (under ₱3M)']] }, N('compromise', 'Compromise penalty'), { k: 'fraud', label: 'Willful neglect or fraudulent return (50% surcharge)', type: 'checkbox', full: true }],
      run: (v, T) => { const r = T.penalties(v); return [['Days late', String(r.days)], [`Surcharge (${pct(r.surchargeRate)})`, r.surcharge], [`Interest (${pct(r.interestRate)} per year)`, r.interest], ['Compromise penalty', r.compromise], ['TOTAL AMOUNT PAYABLE', r.total, 1]]; },
    },
    '13th': {
      fields: () => [N('totalBasic', 'Total basic salary earned during the year', { full: true }), N('otherBenefits', 'Other bonuses and benefits', { full: true })],
      run: (v, T) => { const r = T.thirteenth(v); return [['13th month pay', r.amount, 1], ['Exempt portion of 13th month and other benefits', r.exempt], ['Taxable excess over ₱90,000', r.taxable]]; },
    },
    cgt: {
      fields: () => [N('sellingPrice', 'Selling price', { full: true }), N('zonalValue', 'BIR zonal value', { full: true }), N('fairMarketValue', "Assessor's fair market value", { full: true })],
      run: (v, T) => { const r = T.realPropertySale(v); return [['Tax base (highest value)', r.base], ['Capital gains tax (6%)', r.cgt], ['Documentary stamp tax', r.dst], ['Total taxes', r.total, 1]]; },
    },
  };

  function fieldHtml(f, v) {
    if (f.type === 'checkbox') return `<label class="check${f.full ? ' full' : ''}"><input type="checkbox" name="${f.k}"${v ? ' checked' : ''}> ${esc(f.label)}</label>`;
    let input;
    if (f.type === 'select') input = `<select name="${f.k}">${f.options.map(([val, lab]) => `<option value="${esc(val)}"${String(val) === String(v == null ? '' : v) ? ' selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
    else if (f.type === 'number') input = `<input name="${f.k}" type="number" step="any" inputmode="decimal" placeholder="0" value="${v ? esc(v) : ''}">`;
    else input = `<input name="${f.k}" type="${f.type}" value="${esc(v)}">`;
    return `<label${f.full ? ' class="full"' : ''}>${esc(f.label)}${input}</label>`;
  }
  const fieldsHtml = (id, T, values) => CALCS[id].fields(T).map((f) => fieldHtml(f, (values || {})[f.k])).join('');
  // Every field has a value, so a calculator never sees "undefined": numbers default to 0, boxes to unticked, lists to their first choice.
  function complete(id, T, values) {
    const v = {};
    for (const f of CALCS[id].fields(T)) {
      const x = (values || {})[f.k];
      v[f.k] = f.type === 'checkbox' ? !!x : f.type === 'number' ? Number(x) || 0 : x != null ? String(x) : f.type === 'select' ? f.options[0][0] : '';
    }
    return v;
  }
  const rowsHtml = (id, T, values) => CALCS[id].run(complete(id, T, values), T)
    .map(([l, val, b]) => `<tr${b ? ' class="b"' : ''}><td>${l}</td><td class="n">${typeof val === 'number' ? '₱' + peso(val) : val}</td></tr>`).join('');

  function mount(doc, T) {
    const form = doc && doc.querySelector('form[data-calc]'), out = doc && doc.getElementById('calc-result');
    if (!form || !out || !T || !CALCS[form.dataset.calc]) return;
    const id = form.dataset.calc, fields = CALCS[id].fields(T);
    const calc = () => {
      const v = {};
      for (const f of fields) { const el = form.elements[f.k]; if (el) v[f.k] = f.type === 'checkbox' ? el.checked : el.value; }
      out.innerHTML = rowsHtml(id, T, v);
    };
    form.addEventListener('input', calc);
    form.addEventListener('submit', (e) => e.preventDefault());
    form.addEventListener('focusin', (e) => { if (e.target.type === 'number') e.target.select(); });
    const on = (sel, fn) => doc.querySelectorAll(sel).forEach((b) => b.addEventListener('click', fn));
    on('[data-clear]', () => { for (const f of fields) if (f.type === 'number' && f.k !== 'rate') form.elements[f.k].value = ''; calc(); form.querySelector('input[type=number]').focus(); });
    on('[data-print]', () => root.print());
    on('[data-copy]', (e) => {
      const b = e.currentTarget, done = () => { const t = b.textContent; b.textContent = 'Link copied'; setTimeout(() => (b.textContent = t), 1800); };
      if (root.navigator.clipboard) root.navigator.clipboard.writeText(root.location.href).then(done, () => root.prompt('Copy this link', root.location.href));
      else root.prompt('Copy this link', root.location.href);
    });
    calc();
  }
  const root = typeof self !== 'undefined' ? self : {};
  return { CALCS, peso, esc, fieldsHtml, rowsHtml, complete, mount };
});
