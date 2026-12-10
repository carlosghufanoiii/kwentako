/* KwentaKo receipt reader — turns the text read from a photo of a receipt (OCR) into the fields of a purchase:
   supplier, TIN, date, receipt number, total, VAT. Shared by the browser (window.Receipt) and the tests (require).
   It only reads what is printed. Whatever it cannot find is listed in `missing`, a total taken without a
   "total" line is marked `amount_guess`, and the person checks every field before posting. Written for Philippine official receipts and sales invoices. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Receipt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const pad = (n) => String(n).padStart(2, '0');
  const r2 = (n) => Math.round(n * 100) / 100;

  // "1,234.50", "P 1 234.50", "1.234,50" -> 1234.5. Only figures printed with two decimals count as money.
  const MONEY = /(?<![\d.,])\d{1,3}(?:[,.]?\d{3})*[.,]\d{2}(?![\d])/g; // no space inside: "2 150.00" is a quantity and a price
  const toNumber = (s) => { const d = s.replace(/[^\d]/g, ''); return Number(d.slice(0, -2) + '.' + d.slice(-2)); };
  const moneyIn = (line) => (line.match(MONEY) || []).map(toNumber).filter((n) => n > 0 && n < 1e9);
  // a keyword line such as "TOTAL  1,250.00"; the figure may also sit alone on the next line
  function amountAt(lines, i) {
    const here = moneyIn(lines[i]);
    if (here.length) return here[here.length - 1];
    const next = lines[i + 1] || '';
    if (/^[^A-Za-z]*$/.test(next)) { const n = moneyIn(next); if (n.length) return n[n.length - 1]; }
    return null;
  }
  const lastAmount = (lines, test, skip) => { let v = null; lines.forEach((l, i) => { if (test.test(l) && !(skip && skip.test(l))) { const a = amountAt(lines, i); if (a != null) v = a; } }); return v; };

  const NOT_TOTAL = /sub\s*-?\s*total|total\s*(no\.?\s*of\s*)?(items?|qty|quantity|pcs|pieces|discounts?|savings|points)|vat\s*able|vat\s*-?\s*exempt|zero\s*-?\s*rated|\bless\b|\bvat\b(?!\s*-?\s*inc)|12\s*%/i;
  const PAID = /cash|tender|change|\bpaid\b|payment|card|gcash|maya|amount\s*received/i;
  function findTotal(lines) {
    const strong = lastAmount(lines, /total\s*amount\s*due|amount\s*due|total\s*due|grand\s*total|net\s*amount\s*due|balance\s*due|amount\s*payable|total\s*payable|total\s*amount/i, /vat\s*able|vat\s*-?\s*exempt|zero\s*-?\s*rated/i);
    if (strong != null) return { amount: strong };
    const plain = lastAmount(lines, /\bt[o0]ta[l1i]\b/i, NOT_TOTAL); // also "T0TAL", "TOTA1": common misreads
    if (plain != null) return { amount: plain };
    let best = null; // no "total" could be read: the largest figure that is not money handed over or change
    lines.forEach((l) => { if (!PAID.test(l) && !NOT_TOTAL.test(l)) for (const a of moneyIn(l)) if (best == null || a > best) best = a; });
    return { amount: best, guess: best != null };
  }

  function findDate(lines, today) {
    const max = today || '9999-12-31', out = [];
    const ok = (y, m, d) => { if (y < 100) y += 2000; const s = `${y}-${pad(m)}-${pad(d)}`; return m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && s <= max ? s : null; };
    lines.forEach((l) => {
      let m, s = null;
      if ((m = /(?<!\d)(20\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?!\d)/.exec(l))) s = ok(+m[1], +m[2], +m[3]);
      else if ((m = /(?<![\d\/\-.])(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})(?![\d\/\-.])/.exec(l))) s = +m[1] > 12 && +m[2] <= 12 ? ok(+m[3], +m[2], +m[1]) : ok(+m[3], +m[1], +m[2]); // month first, as printed in the Philippines
      else if ((m = /\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/.exec(l)) && MONTHS[m[1].toLowerCase()]) s = ok(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
      else if ((m = /(?<!\d)(\d{1,2})[\s\-]+([A-Za-z]{3})[a-z]*\.?,?[\s\-]+(20\d{2})\b/.exec(l)) && MONTHS[m[2].toLowerCase()]) s = ok(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
      if (s) out.push({ s, labelled: /date/i.test(l) });
    });
    return (out.find((d) => d.labelled) || out[0] || {}).s || null;
  }

  const digits = (s) => String(s || '').replace(/\D/g, '');
  function findTin(lines, ownTin) {
    const own = digits(ownTin).slice(0, 9), RE = /(?<!\d)(\d{3})\s*[-–.]?\s*(\d{3})\s*[-–.]?\s*(\d{3})(?:\s*[-–.]?\s*(\d{3,5}))?(?!\d)/;
    const pick = (list) => { for (const l of list) { const m = RE.exec(l); if (m && (m[1] + m[2] + m[3]) !== own) return [m[1], m[2], m[3], m[4]].filter(Boolean).join('-'); } return null; };
    return pick(lines.filter((l) => /\btin\b|vat\s*reg|tax\s*(id|payer)/i.test(l))) || null;
  }

  const NOT_NAME = /official\s*receipt|sales\s*invoice|acknowledg|\breceipt\b|\binvoice\b|welcome|thank|customer|\bcopy\b|\btin\b|vat\s*reg|^\W*(tel|phone|mobile|fax|date|time|cashier|pos|sn|min|ptu)\b/i;
  function findSupplier(lines, known) {
    let name = null;
    for (const l of lines.slice(0, 8)) {
      const t = l.replace(/[^A-Za-z0-9&.,'()\- ]/g, ' ').replace(/\s+/g, ' ').trim(), letters = (t.match(/[A-Za-z]/g) || []).length;
      if (letters >= 4 && letters / t.length > 0.6 && !NOT_NAME.test(t) && !moneyIn(t).length) { name = t.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.)]+$/g, ''); break; }
    }
    if (!name) return null;
    const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const hit = (known || []).find((k) => { const a = norm(k), b = norm(name); return a.length >= 4 && (a === b || b.includes(a) || a.includes(b)); });
    return hit || name;
  }

  function findRef(lines) {
    const RE = /\b(?:o\.?\s?r\.?|s\.?\s?i\.?|official\s*receipt|sales\s*invoice|invoice|receipt|trans(?:action)?|txn|ref(?:erence)?|control|doc(?:ument)?)\s*(?:no\.?|num(?:ber)?\.?|#)\s*[:#.]?\s*([A-Za-z0-9][A-Za-z0-9\-\/]{1,19})/i;
    for (const l of lines) { const m = RE.exec(l); if (m && /\d/.test(m[1])) return m[1].replace(/[\-\/]+$/, ''); }
    return null;
  }

  // What kind of expense it looks like, from words on the receipt. Returns part of an account name, or null.
  const KINDS = [
    [/meralco|electric|water\s*district|maynilad|manila\s*water|\bkwh\b/i, 'Utilities'],
    [/petron|shell|caltex|seaoil|phoenix\s*petroleum|unleaded|diesel|gasoline|toll|parking|grab|taxi|\bfare\b|airlines?|cebu\s*pacific/i, 'Transportation'],
    [/globe|smart\s*communications|\bpldt\b|converge|\bdito\b|internet|postpaid|prepaid\s*load/i, 'Communication'],
    [/national\s*book\s*store|office\s*warehouse|bond\s*paper|ballpen|\bink\b|toner|stationery|office\s*supplies/i, 'Office Supplies'],
    [/jollibee|mcdonald|chowking|restaurant|resto\b|caf[eé]|coffee|starbucks|dine\s*in|take\s*out|grill|pizza/i, 'Representation'],
    [/repair|maintenance|spare\s*parts|service\s*center/i, 'Repairs'],
    [/insurance|premium/i, 'Insurance'],
    [/advertis|printing\s*services|tarpaulin|signage/i, 'Advertising'],
  ];

  /* text: what the OCR read. opts: { today: 'YYYY-MM-DD', ownTin, suppliers: [names already in the books] }.
     Returns { supplier, tin, date, ref_no, amount, amount_guess, vat, vat_class, inclusive, account_hint, missing: [labels], lines: n }. */
  function parse(text, opts) {
    opts = opts || {};
    const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/[|_~`^]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const whole = lines.join('\n');
    const total = findTotal(lines), amount = total.amount;
    const vatAmt = lastAmount(lines, /vat\s*(amount|amt)|output\s*(vat|tax)|12\s*%\s*vat|vat\s*[-(:]?\s*12\s*%|value\s*added\s*tax|\bvat\b/i, /vat\s*able|vat\s*-?\s*exempt|vat\s*reg|vat\s*-?\s*incl|non\s*-?\s*vat|zero|\btin\b|total\s*sales/i);
    const exempt = lastAmount(lines, /vat\s*-?\s*exempt/i, /\btin\b/i), zero = lastAmount(lines, /zero\s*-?\s*rated/i);
    const vatable = lastAmount(lines, /vat\s*able/i);
    let vat_class = null;
    if (vatAmt) vat_class = 'vatable';
    else if (/non\s*-?\s*vat/i.test(whole)) vat_class = 'nonvat';
    else if (exempt && !vatable) vat_class = 'exempt';
    else if (zero && !vatable) vat_class = 'zero';
    else if (/vat\s*reg/i.test(whole) || vatable) vat_class = 'vatable';
    // the VAT printed must agree with 12% inside the total, or it was misread: keep the class, drop the figure
    const vat = vatAmt && amount && Math.abs(vatAmt - r2(amount - amount / 1.12)) <= Math.max(1, amount * 0.02) ? vatAmt : null;
    const kind = KINDS.find(([re]) => re.test(whole));
    const out = {
      supplier: findSupplier(lines, opts.suppliers), tin: findTin(lines, opts.ownTin), date: findDate(lines, opts.today), ref_no: findRef(lines),
      amount, amount_guess: !!total.guess, vat, vat_class, inclusive: true, account_hint: kind ? kind[1] : null, lines: lines.length,
    };
    out.missing = [['supplier', 'supplier'], ['date', 'date'], ['amount', 'total amount'], ['vat_class', 'VAT type']].filter(([k]) => out[k] == null).map(([, label]) => label);
    return out;
  }

  return { parse, moneyIn, findTotal, findDate, findTin, findSupplier, findRef };
});
