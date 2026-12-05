/* KwentaKo tax engine — Philippine tax computations (BIR).
   Shared by the browser (window.Tax) and the server (require).
   Rates as of 2025-2026: TRAIN (RA 10963) 2023+ schedule, CREATE (RA 11534),
   EOPT (RA 11976), RR 11-2018 withholding, SSS 2025, PhilHealth 5%, Pag-IBIG 2024.
   ALL RATES LIVE IN THIS FILE so they can be updated in one place. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Tax = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const pos = (n) => Math.max(0, Number(n) || 0);

  const RATES = {
    vat: 0.12,
    vatThreshold: 3000000,
    percentageTax: 0.03,
    eightPct: 0.08,
    eightPctExempt: 250000,
    osd: 0.40,
    corpRegular: 0.25,
    corpSmall: 0.20,
    corpSmallIncomeCap: 5000000,
    corpSmallAssetCap: 100000000,
    mcit: 0.02,
    thirteenthExempt: 90000,
  };

  // Annual graduated income tax, individuals (2023 onwards)
  const GRADUATED = [
    { over: 0, base: 0, rate: 0 },
    { over: 250000, base: 0, rate: 0.15 },
    { over: 400000, base: 22500, rate: 0.20 },
    { over: 800000, base: 102500, rate: 0.25 },
    { over: 2000000, base: 402500, rate: 0.30 },
    { over: 8000000, base: 2202500, rate: 0.35 },
  ];
  function bracketTax(table, amount) {
    amount = pos(amount);
    let b = table[0];
    for (const row of table) if (amount > row.over) b = row;
    return r2(b.base + (amount - b.over) * b.rate);
  }
  const graduated = (taxable) => bracketTax(GRADUATED, taxable);

  // Withholding tax on compensation tables (RR 11-2018 Annex E, 2023 onwards)
  const WTC = {
    monthly: [
      { over: 0, base: 0, rate: 0 }, { over: 20833, base: 0, rate: 0.15 },
      { over: 33333, base: 1875, rate: 0.20 }, { over: 66667, base: 8541.80, rate: 0.25 },
      { over: 166667, base: 33541.80, rate: 0.30 }, { over: 666667, base: 183541.80, rate: 0.35 },
    ],
    semimonthly: [
      { over: 0, base: 0, rate: 0 }, { over: 10417, base: 0, rate: 0.15 },
      { over: 16667, base: 937.50, rate: 0.20 }, { over: 33333, base: 4270.70, rate: 0.25 },
      { over: 83333, base: 16770.70, rate: 0.30 }, { over: 333333, base: 91770.70, rate: 0.35 },
    ],
    weekly: [
      { over: 0, base: 0, rate: 0 }, { over: 4808, base: 0, rate: 0.15 },
      { over: 7692, base: 432.60, rate: 0.20 }, { over: 15385, base: 1971.20, rate: 0.25 },
      { over: 38462, base: 7740.45, rate: 0.30 }, { over: 153846, base: 42355.65, rate: 0.35 },
    ],
    daily: [
      { over: 0, base: 0, rate: 0 }, { over: 685, base: 0, rate: 0.15 },
      { over: 1096, base: 61.65, rate: 0.20 }, { over: 2192, base: 280.85, rate: 0.25 },
      { over: 5479, base: 1102.60, rate: 0.30 }, { over: 21918, base: 6034.30, rate: 0.35 },
    ],
  };

  // Common expanded withholding tax codes (RR 11-2018)
  const ATC = [
    { code: '', rate: 0, desc: 'No withholding' },
    { code: 'WI010', rate: 5, desc: 'Professional fees - individual (gross income P3M and below)' },
    { code: 'WI011', rate: 10, desc: 'Professional fees - individual (above P3M or VAT-registered)' },
    { code: 'WC010', rate: 10, desc: 'Professional fees - corporation (gross income P720K and below)' },
    { code: 'WC011', rate: 15, desc: 'Professional fees - corporation (above P720K)' },
    { code: 'WI100', rate: 5, desc: 'Rentals - individual lessor' },
    { code: 'WC100', rate: 5, desc: 'Rentals - corporate lessor' },
    { code: 'WI120', rate: 2, desc: 'Contractors / subcontractors - individual' },
    { code: 'WC120', rate: 2, desc: 'Contractors / subcontractors - corporation' },
    { code: 'WI139', rate: 5, desc: 'Commissions - individual (P3M and below)' },
    { code: 'WI140', rate: 10, desc: 'Commissions - individual (above P3M)' },
    { code: 'WI158', rate: 1, desc: 'Top withholding agent - purchase of goods (individual supplier)' },
    { code: 'WC158', rate: 1, desc: 'Top withholding agent - purchase of goods (corporate supplier)' },
    { code: 'WI160', rate: 2, desc: 'Top withholding agent - purchase of services (individual supplier)' },
    { code: 'WC160', rate: 2, desc: 'Top withholding agent - purchase of services (corporate supplier)' },
  ];

  /* ---------- Income tax: individuals (self-employed / professionals / mixed) ---------- */
  function individual(i) {
    const sales = pos(i.sales), cogs = pos(i.cogs), expenses = pos(i.expenses);
    const other = pos(i.otherIncome), comp = pos(i.compensation);
    const credits = pos(i.cwt) + pos(i.paid);
    const out = { method: i.method || 'itemized', notes: [] };
    if (out.method === '8pct') {
      const exempt = comp > 0 ? 0 : RATES.eightPctExempt; // mixed-income earners get no P250K reduction
      out.base = pos(sales + other - exempt);
      out.businessTax = r2(out.base * RATES.eightPct);
      out.compTax = graduated(comp);
      out.taxDue = r2(out.businessTax + out.compTax);
      out.taxableIncome = r2(out.base + comp);
      out.eligible = sales + other <= RATES.vatThreshold;
      if (!out.eligible) out.notes.push('Not eligible for 8%: gross sales/receipts exceed the P3,000,000 VAT threshold.');
      out.notes.push('8% is in lieu of graduated income tax and 3% percentage tax.');
    } else {
      out.deduction = out.method === 'osd' ? r2(sales * RATES.osd) : r2(cogs + expenses);
      out.netBusiness = r2(sales - out.deduction + other);
      out.taxableIncome = pos(out.netBusiness + comp);
      out.taxDue = graduated(out.taxableIncome);
      if (out.method === 'osd') out.notes.push('OSD: 40% of gross sales/receipts, in lieu of cost of sales and itemized expenses.');
    }
    out.credits = r2(credits);
    out.payable = r2(out.taxDue - credits);
    return out;
  }
  function compareIndividual(i) {
    return ['itemized', 'osd', '8pct'].map((m) => individual(Object.assign({}, i, { method: m })));
  }

  /* ---------- Income tax: corporations / partnerships ---------- */
  function corporate(i) {
    const sales = pos(i.sales), cogs = pos(i.cogs), expenses = pos(i.expenses), other = pos(i.otherIncome);
    const grossIncome = r2(sales - cogs + other);
    const method = i.method || 'itemized';
    const deduction = method === 'osd' ? r2(pos(grossIncome) * RATES.osd) : expenses;
    const taxable = r2(grossIncome - deduction);
    const small = taxable <= RATES.corpSmallIncomeCap && pos(i.totalAssets) <= RATES.corpSmallAssetCap;
    const rate = small ? RATES.corpSmall : RATES.corpRegular;
    const rcit = r2(pos(taxable) * rate);
    const mcit = i.applyMcit ? r2(pos(grossIncome) * RATES.mcit) : 0;
    const taxDue = Math.max(rcit, mcit);
    const credits = r2(pos(i.cwt) + pos(i.paid) + pos(i.excessMcit));
    return {
      method, grossIncome, deduction, taxableIncome: taxable, rate, rcit, mcit,
      basis: mcit > rcit ? 'MCIT' : 'RCIT', taxDue, credits, payable: r2(taxDue - credits),
      notes: [
        small ? '20% rate: net taxable income not over P5M and total assets (excluding land) not over P100M.' : '25% regular corporate income tax rate.',
        i.applyMcit ? 'MCIT (2% of gross income) applies from the 4th taxable year of operations.' : 'MCIT not applied.',
      ],
    };
  }

  /* ---------- VAT / percentage tax ---------- */
  function vatSplit(amount, inclusive) {
    amount = Number(amount) || 0;
    if (inclusive) { const net = r2(amount / (1 + RATES.vat)); return { net, vat: r2(amount - net), gross: r2(amount) }; }
    const vat = r2(amount * RATES.vat);
    return { net: r2(amount), vat, gross: r2(amount + vat) };
  }
  function vat(i) {
    const outputVat = r2(pos(i.vatableSales) * RATES.vat);
    const inputVat = r2(pos(i.vatablePurchases) * RATES.vat + pos(i.otherInputVat));
    const totalInput = r2(inputVat + pos(i.carryOver));
    const net = r2(outputVat - totalInput);
    return {
      totalSales: r2(pos(i.vatableSales) + pos(i.zeroRated) + pos(i.exempt)),
      outputVat, inputVat, totalInput,
      payable: Math.max(0, r2(net - pos(i.vatWithheld))),
      excessInput: net < 0 ? r2(-net) : 0,
    };
  }
  const percentageTax = (gross, rate) => r2(pos(gross) * (rate == null ? RATES.percentageTax : rate / 100));

  /* ---------- Mandatory contributions (employee / employer monthly share) ---------- */
  function sss(monthly) {
    const s = pos(monthly);
    const msc = Math.min(35000, Math.max(5000, Math.floor((s + 250) / 500) * 500));
    const ec = msc >= 15000 ? 30 : 10;
    return { msc, ee: r2(msc * 0.05), er: r2(msc * 0.10 + ec), ec };
  }
  function philhealth(monthly) {
    const base = Math.min(100000, Math.max(10000, pos(monthly)));
    const total = r2(base * 0.05);
    return { base, ee: r2(total / 2), er: r2(total / 2) };
  }
  function pagibig(monthly) {
    const s = pos(monthly), base = Math.min(10000, s);
    return { base, ee: r2(base * (s <= 1500 ? 0.01 : 0.02)), er: r2(base * 0.02) };
  }

  /* ---------- Payroll / withholding on compensation ---------- */
  function payroll(i) {
    const period = WTC[i.period] ? i.period : 'monthly';
    const div = { monthly: 1, semimonthly: 2, weekly: 4.3333, daily: 26 }[period];
    const monthlyBasic = pos(i.monthlyBasic);
    const s = sss(monthlyBasic), p = philhealth(monthlyBasic), h = pagibig(monthlyBasic);
    const basic = r2(monthlyBasic / div);
    const eeContrib = i.noContrib ? 0 : r2((s.ee + p.ee + h.ee) / div);
    const taxableOther = pos(i.taxableAllowance) + pos(i.overtime);
    const taxable = pos(r2(basic + taxableOther - eeContrib - pos(i.absences)));
    const tax = i.minimumWage ? 0 : bracketTax(WTC[period], taxable);
    const grossPay = r2(basic + taxableOther + pos(i.nonTaxable) - pos(i.absences));
    return {
      period, basic, grossPay, sss: s, philhealth: p, pagibig: h, eeContrib,
      erContrib: i.noContrib ? 0 : r2((s.er + p.er + h.er) / div),
      taxable, tax, netPay: r2(grossPay - eeContrib - tax),
    };
  }

  function ewt(amount, ratePct, vatInclusive) {
    const base = vatInclusive ? r2((Number(amount) || 0) / (1 + RATES.vat)) : r2(amount);
    const tax = r2(base * (Number(ratePct) || 0) / 100);
    const vatAmt = vatInclusive ? r2(amount - base) : 0;
    return { base, tax, vat: vatAmt, netPayment: r2(base + vatAmt - tax) };
  }

  /* ---------- Penalties for late filing / payment ---------- */
  function penalties(i) {
    const tax = pos(i.taxDue);
    const small = i.tier === 'micro' || i.tier === 'small'; // EOPT reduced rates
    const days = Math.max(0, Math.round((new Date(i.payDate) - new Date(i.dueDate)) / 86400000) || 0);
    const surchargeRate = i.fraud ? 0.50 : small ? 0.10 : 0.25;
    const interestRate = small ? 0.06 : 0.12;
    const surcharge = days > 0 ? r2(tax * surchargeRate) : 0;
    const interest = r2(tax * interestRate * days / 365);
    const compromise = days > 0 ? pos(i.compromise) : 0;
    return { days, surchargeRate, interestRate, surcharge, interest, compromise, total: r2(tax + surcharge + interest + compromise) };
  }

  function thirteenth(i) {
    const amount = r2(pos(i.totalBasic) / 12);
    const totalBenefits = r2(amount + pos(i.otherBenefits));
    return { amount, exempt: Math.min(totalBenefits, RATES.thirteenthExempt), taxable: pos(r2(totalBenefits - RATES.thirteenthExempt)) };
  }

  function realPropertySale(i) {
    const base = Math.max(pos(i.sellingPrice), pos(i.fairMarketValue), pos(i.zonalValue));
    const cgt = r2(base * 0.06);
    const dst = r2(Math.ceil(base / 1000) * 15);
    return { base, cgt, dst, total: r2(cgt + dst) };
  }

  /* ---------- International tools ---------- */
  // Standard national VAT / GST rates. Reduced rates, state and provincial taxes are not included: always confirm locally.
  const COUNTRIES = [
    { name: 'Australia', currency: 'AUD', tax: 'GST', rate: 10 }, { name: 'Canada (federal GST only)', currency: 'CAD', tax: 'GST', rate: 5 },
    { name: 'China', currency: 'CNY', tax: 'VAT', rate: 13 }, { name: 'France', currency: 'EUR', tax: 'VAT', rate: 20 },
    { name: 'Germany', currency: 'EUR', tax: 'VAT', rate: 19 }, { name: 'Hong Kong', currency: 'HKD', tax: 'Sales tax', rate: 0 },
    { name: 'India', currency: 'INR', tax: 'GST', rate: 18 }, { name: 'Indonesia', currency: 'IDR', tax: 'VAT', rate: 11 },
    { name: 'Italy', currency: 'EUR', tax: 'VAT', rate: 22 }, { name: 'Japan', currency: 'JPY', tax: 'Consumption tax', rate: 10 },
    { name: 'Malaysia', currency: 'MYR', tax: 'SST', rate: 8 }, { name: 'Netherlands', currency: 'EUR', tax: 'VAT', rate: 21 },
    { name: 'New Zealand', currency: 'NZD', tax: 'GST', rate: 15 }, { name: 'Philippines', currency: 'PHP', tax: 'VAT', rate: 12 },
    { name: 'Saudi Arabia', currency: 'SAR', tax: 'VAT', rate: 15 }, { name: 'Singapore', currency: 'SGD', tax: 'GST', rate: 9 },
    { name: 'South Korea', currency: 'KRW', tax: 'VAT', rate: 10 }, { name: 'Spain', currency: 'EUR', tax: 'VAT', rate: 21 },
    { name: 'Thailand', currency: 'THB', tax: 'VAT', rate: 7 }, { name: 'United Arab Emirates', currency: 'AED', tax: 'VAT', rate: 5 },
    { name: 'United Kingdom', currency: 'GBP', tax: 'VAT', rate: 20 }, { name: 'United States (enter state rate)', currency: 'USD', tax: 'Sales tax', rate: 0 },
    { name: 'Vietnam', currency: 'VND', tax: 'VAT', rate: 10 }, { name: 'Other', currency: 'USD', tax: 'VAT', rate: 0 },
  ];
  function salesTax(amount, ratePct, inclusive) {
    amount = Number(amount) || 0; const rate = pos(ratePct) / 100;
    if (inclusive) { const net = r2(amount / (1 + rate)); return { net, tax: r2(amount - net), gross: r2(amount) }; }
    const tax = r2(amount * rate);
    return { net: r2(amount), tax, gross: r2(amount + tax) };
  }
  // brackets: [{ upTo: number|null, rate: percent }], ascending; upTo null = everything above
  function progressive(income, brackets) {
    income = pos(income); let prev = 0, tax = 0; const rows = [];
    for (const b of brackets) {
      const top = b.upTo == null ? Infinity : Number(b.upTo);
      if (income > prev) { const slice = Math.min(income, top) - prev, t = r2(slice * b.rate / 100); rows.push({ from: prev, to: top, rate: b.rate, amount: r2(slice), tax: t }); tax += t; }
      prev = top; if (top === Infinity) break;
    }
    return { tax: r2(tax), effective: income > 0 ? r2(tax / income * 100) : 0, rows };
  }
  function fx(i) {
    const booked = r2(pos(i.amount) * pos(i.bookedRate)), settled = r2(pos(i.amount) * pos(i.settledRate));
    const diff = r2(settled - booked);
    return { booked, settled, gain: i.payable ? -diff : diff };
  }
  function depreciation(i) {
    const cost = pos(i.cost), salvage = Math.min(cost, pos(i.salvage)), life = Math.min(60, Math.max(1, Math.round(Number(i.life) || 1)));
    const rows = []; let book = cost;
    for (let y = 1; y <= life; y++) {
      let d = i.method === 'ddb' ? book * 2 / life : (cost - salvage) / life;
      if (y === life || book - d < salvage) d = book - salvage;
      d = r2(Math.max(0, d)); book = r2(book - d);
      rows.push({ year: y, expense: d, accumulated: r2(cost - book), book });
    }
    return { annual: rows[0].expense, rows };
  }
  // Payment by a Philippine payor to a non-resident foreign corporation
  function crossBorder(i) {
    const amount = pos(i.amount), fwt = r2(amount * pos(i.fwtRate) / 100), vatWithheld = i.vat ? r2(amount * RATES.vat) : 0;
    return { fwt, vatWithheld, remittance: r2(amount - fwt), totalCost: r2(amount + vatWithheld) };
  }

  return {
    COUNTRIES, salesTax, progressive, fx, depreciation, crossBorder,
    RATES, GRADUATED, WTC, ATC, r2, graduated, individual, compareIndividual, corporate,
    vatSplit, vat, percentageTax, sss, philhealth, pagibig, payroll, ewt, penalties, thirteenth, realPropertySale,
  };
});
