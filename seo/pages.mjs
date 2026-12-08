// The public calculator pages under /tools/: what each page says. seo/build.mjs turns this into public/tools/**.
// Every figure in the text is computed from public/tax.js when the pages are built (x.T is the Tax engine), so the
// explanations cannot drift from the calculator. After changing this file or tax.js: node seo/build.mjs
export const SITE = 'https://kwentako.magia.ph';
export const UPDATED = '2026-12-08'; // shown to search engines as the last change of these pages; move it when the content changes

const range = (table, i, P) => (i === 0 ? `Not over ${P(table[1].over)}` : i === table.length - 1 ? `Over ${P(table[i].over)}` : `Over ${P(table[i].over)} but not over ${P(table[i + 1].over)}`);
const bracketTable = (table, P, head) => `<div class="tw"><table><thead><tr><th>${head}</th><th>Tax</th></tr></thead><tbody>${table.map((b, i) =>
  `<tr><td>${range(table, i, P)}</td><td>${b.rate === 0 ? '0%' : `${b.base ? P(b.base) + ' + ' : ''}${b.rate * 100}% of the excess over ${P(b.over)}`}</td></tr>`).join('')}</tbody></table></div>`;

export const TOOLS = [
  {
    slug: 'income-tax-calculator', calc: 'ind', group: 'Business taxes', name: 'Income tax: self-employed and professionals',
    title: 'Income Tax Calculator Philippines: 8% vs Graduated vs OSD',
    desc: 'Free Philippine income tax calculator for freelancers, professionals and sole proprietors. Compares the 8% option, itemized deductions and the 40% OSD.',
    h1: 'Income tax calculator for the self-employed and professionals',
    lead: 'Enter your gross sales or receipts and your expenses. The calculator computes your Philippine income tax three ways (itemized deductions, the 40% optional standard deduction and the 8% option) and marks the lowest.',
    card: 'Compare the 8% option, itemized deductions and the 40% OSD side by side.',
    values: { sales: 1200000, expenses: 300000 },
    how: ({ T, P, v }) => {
      const [it, osd, e8] = T.compareIndividual(v);
      return `<h2>How the income tax is computed</h2>
<p>Self-employed individuals and professionals in the Philippines can compute income tax in one of three ways:</p>
<ul>
<li><b>Itemized deductions.</b> Gross sales or receipts, less cost of sales and the actual business expenses, taxed at the graduated rates.</li>
<li><b>Optional standard deduction (OSD).</b> A flat ${T.RATES.osd * 100}% of gross sales or receipts is deducted in place of cost of sales and actual expenses, then the graduated rates apply.</li>
<li><b>8% option.</b> ${T.RATES.eightPct * 100}% of gross sales or receipts and other non-operating income in excess of ${P(T.RATES.eightPctExempt)}. It replaces both the graduated income tax and the ${T.RATES.percentageTax * 100}% percentage tax. It is open only to non-VAT taxpayers whose gross sales or receipts do not exceed ${P(T.RATES.vatThreshold)}.</li>
</ul>
<h3>Graduated income tax rates (2023 onwards)</h3>
${bracketTable(T.GRADUATED, P, 'Taxable income for the year')}
<h3>Worked example</h3>
<p>A freelancer has gross receipts of ${P(v.sales)} for the year and ${P(v.expenses)} of business expenses, with no other income.</p>
<ul>
<li><b>Itemized:</b> ${P(v.sales)} less ${P(it.deduction)} leaves ${P(it.taxableIncome)} of taxable income. Income tax: <b>${P(it.taxDue)}</b>.</li>
<li><b>OSD:</b> ${T.RATES.osd * 100}% of ${P(v.sales)} is a ${P(osd.deduction)} deduction, leaving ${P(osd.taxableIncome)}. Income tax: <b>${P(osd.taxDue)}</b>.</li>
<li><b>8% option:</b> ${P(v.sales)} less ${P(T.RATES.eightPctExempt)} is ${P(e8.base)}; ${T.RATES.eightPct * 100}% of that is <b>${P(e8.taxDue)}</b>, with no percentage tax on top.</li>
</ul>
<p>Under itemized deductions or OSD, a non-VAT taxpayer also pays ${T.RATES.percentageTax * 100}% percentage tax on gross receipts, which is ${P(T.percentageTax(v.sales))} in this example. That is why the calculator shows it as a separate line.</p>`;
    },
    faq: ({ T, P }) => [
      ['Who can use the 8% income tax option?', `Self-employed individuals and professionals who are not VAT-registered and whose gross sales or receipts and other non-operating income do not exceed ${P(T.RATES.vatThreshold)} for the year. The option is chosen at the start of the year, in the first quarterly return or on registration, and it stays for the whole year.`],
      [`Do mixed-income earners get the ${P(T.RATES.eightPctExempt)} reduction?`, `No. The ${P(T.RATES.eightPctExempt)} reduction is only for those who earn purely from business or the practice of a profession. If you also earn a salary, the 8% applies to the whole of your gross sales or receipts, and your salary is taxed separately at the graduated rates. Enter your salary in the compensation field and the calculator handles this.`],
      ['Which BIR forms are used?', 'The quarterly return is BIR Form 1701Q. The annual return is Form 1701A for those who earn purely from business or profession and use the OSD or the 8% option, and Form 1701 for those who itemize deductions or who also earn compensation income.'],
      ['When is the income tax return due?', 'Quarterly returns are due on May 15, August 15 and November 15. The annual return is due on April 15 of the following year.'],
      ['What goes into "Creditable tax withheld (2307)"?', 'The total of the BIR Form 2307 certificates your clients gave you. That tax was already withheld from your fees, so it is deducted from the income tax due.'],
    ],
    related: ['percentage-tax-calculator', 'expanded-withholding-tax-calculator', 'vat-calculator'],
  },
  {
    slug: 'corporate-income-tax-calculator', calc: 'corp', group: 'Business taxes', name: 'Income tax: corporations',
    title: 'Corporate Income Tax Calculator Philippines: RCIT and MCIT',
    desc: 'Free corporate income tax calculator for the Philippines under the CREATE Act: 25% or 20% regular rate, the 2% MCIT, tax credits and the tax still payable.',
    h1: 'Corporate income tax calculator (RCIT and MCIT)',
    lead: 'Compute the income tax of a Philippine corporation or partnership: the regular corporate income tax at 25% or 20%, the 2% minimum corporate income tax, and what is still payable after credits.',
    card: 'RCIT at 25% or 20%, compared with the 2% MCIT, less tax credits.',
    values: { sales: 12000000, cogs: 7000000, expenses: 3500000, totalAssets: 20000000, applyMcit: true },
    how: ({ T, P, v }) => {
      const r = T.corporate(v);
      return `<h2>How corporate income tax is computed</h2>
<ol>
<li><b>Gross income</b> is gross sales or revenue, less cost of sales or services, plus other taxable income.</li>
<li><b>Net taxable income</b> is gross income less allowable deductions. A corporation may instead claim the OSD, which is ${T.RATES.osd * 100}% of gross income.</li>
<li>The <b>regular corporate income tax (RCIT)</b> is ${T.RATES.corpRegular * 100}% of net taxable income. The rate is ${T.RATES.corpSmall * 100}% when net taxable income is not over ${P(T.RATES.corpSmallIncomeCap)} and total assets, excluding the land where the business stands, are not over ${P(T.RATES.corpSmallAssetCap)}.</li>
<li>The <b>minimum corporate income tax (MCIT)</b> is ${T.RATES.mcit * 100}% of gross income. It applies from the fourth taxable year after the year the business started.</li>
<li>The income tax due is the higher of the RCIT and the MCIT. Creditable tax withheld, quarterly payments and excess MCIT from earlier years are then deducted.</li>
</ol>
<h3>Worked example</h3>
<p>A corporation in its fifth year has revenue of ${P(v.sales)}, cost of sales of ${P(v.cogs)}, deductions of ${P(v.expenses)} and total assets of ${P(v.totalAssets)}.</p>
<ul>
<li>Gross income: ${P(v.sales)} less ${P(v.cogs)} is ${P(r.grossIncome)}.</li>
<li>Net taxable income: ${P(r.grossIncome)} less ${P(r.deduction)} is ${P(r.taxableIncome)}.</li>
<li>RCIT at ${r.rate * 100}%: ${P(r.rcit)}. MCIT at ${T.RATES.mcit * 100}% of gross income: ${P(r.mcit)}.</li>
<li>Income tax due is the higher of the two: <b>${P(r.taxDue)}</b> (${r.basis}).</li>
</ul>`;
    },
    faq: ({ T, P }) => [
      [`When does the ${T.RATES.corpSmall * 100}% corporate tax rate apply?`, `When the corporation's net taxable income is not over ${P(T.RATES.corpSmallIncomeCap)} and its total assets are not over ${P(T.RATES.corpSmallAssetCap)}, not counting the land on which its office, plant and equipment stand. Both conditions must be met; otherwise the rate is ${T.RATES.corpRegular * 100}%.`],
      ['What is the MCIT and when does it start?', `The minimum corporate income tax is ${T.RATES.mcit * 100}% of gross income. It is compared with the regular tax starting on the fourth taxable year after the year the corporation began operating, and the higher amount is paid.`],
      ['What happens to MCIT paid in excess of the regular tax?', 'The excess of MCIT over the regular income tax can be carried forward and credited against the regular income tax for the next three taxable years. Enter it in "Excess MCIT from prior years".'],
      ['Which BIR forms are used and when are they due?', 'The quarterly return is BIR Form 1702Q, due within 60 days after the end of each of the first three quarters. The annual return (Form 1702-RT for corporations under the regular rate) is due on the 15th day of the fourth month after the end of the taxable year, which is April 15 for calendar-year corporations.'],
    ],
    related: ['vat-payable-calculator', 'expanded-withholding-tax-calculator', 'bir-penalty-calculator'],
  },
  {
    slug: 'vat-calculator', calc: 'vatx', group: 'Business taxes', name: 'VAT inclusive / exclusive (12%)',
    title: 'VAT Calculator Philippines: 12% Inclusive and Exclusive',
    desc: 'Free 12% VAT calculator for the Philippines. Enter a VAT-inclusive or VAT-exclusive amount and get the net amount, the VAT and the gross right away.',
    h1: 'VAT calculator: 12% inclusive and exclusive',
    lead: 'Type an amount and say whether it already includes VAT. The calculator splits it into the amount net of VAT, the 12% VAT and the gross amount.',
    card: 'Split any amount into net, 12% VAT and gross.',
    values: { amount: 11200, inclusive: true },
    how: ({ T, P2, v }) => {
      const inc = T.vatSplit(v.amount, true), exc = T.vatSplit(10000, false), f = 1 + T.RATES.vat;
      return `<h2>How to compute ${T.RATES.vat * 100}% VAT</h2>
<p>Philippine VAT is ${T.RATES.vat * 100}% of the selling price before VAT. Which formula to use depends on whether the amount you have already includes the VAT.</p>
<div class="tw"><table><thead><tr><th>You have</th><th>Net of VAT</th><th>VAT</th></tr></thead><tbody>
<tr><td>A VAT-inclusive amount (the total on the invoice)</td><td>Amount ÷ ${f}</td><td>Amount less the net (the same as amount ÷ ${f} × ${T.RATES.vat})</td></tr>
<tr><td>A VAT-exclusive amount (the price before VAT)</td><td>The amount itself</td><td>Amount × ${T.RATES.vat}</td></tr>
</tbody></table></div>
<h3>Worked examples</h3>
<ul>
<li><b>VAT-inclusive:</b> an invoice totals ${P2(inc.gross)}. Net of VAT is ${P2(inc.gross)} ÷ ${f} = ${P2(inc.net)}, and the VAT is <b>${P2(inc.vat)}</b>.</li>
<li><b>VAT-exclusive:</b> a price of ${P2(exc.net)} before VAT. VAT is ${P2(exc.net)} × ${T.RATES.vat} = <b>${P2(exc.vat)}</b>, so the customer pays ${P2(exc.gross)}.</li>
</ul>
<p>A common mistake is to take ${T.RATES.vat * 100}% of a VAT-inclusive amount. That overstates the VAT: ${T.RATES.vat * 100}% of ${P2(inc.gross)} is ${P2(inc.gross * T.RATES.vat)}, but the VAT inside it is only ${P2(inc.vat)}.</p>`;
    },
    faq: ({ T, P }) => [
      ['How do I get the VAT from a VAT-inclusive price?', `Divide the price by ${1 + T.RATES.vat} to get the amount net of VAT, then subtract that from the price. The difference is the ${T.RATES.vat * 100}% VAT.`],
      ['Paano i-compute ang 12% VAT?', `Kung kasama na ang VAT sa presyo, hatiin ang halaga sa ${1 + T.RATES.vat} para makuha ang halagang walang VAT; ang natira ay ang VAT. Kung wala pang VAT ang presyo, i-multiply ito sa ${T.RATES.vat}.`],
      ['Who has to register for VAT?', `A business whose gross sales or receipts exceed ${P(T.RATES.vatThreshold)} in any 12-month period must register as a VAT taxpayer. Below that, a business is non-VAT and pays percentage tax instead, unless it registers for VAT voluntarily.`],
      ['Is this the same as the quarterly VAT return?', 'No. This page splits a single amount. To compute what is payable for a quarter (output VAT less input VAT), use the <a href="/tools/vat-payable-calculator/">VAT payable calculator for Form 2550Q</a>.'],
    ],
    related: ['vat-payable-calculator', 'percentage-tax-calculator', 'expanded-withholding-tax-calculator'],
  },
  {
    slug: 'vat-payable-calculator', calc: 'vat', group: 'Business taxes', name: 'VAT payable (2550Q)',
    title: 'VAT Payable Calculator (BIR Form 2550Q): Output Less Input VAT',
    desc: 'Free quarterly VAT calculator for BIR Form 2550Q. Enter sales and purchases net of VAT to get output VAT, input VAT, VAT payable or the excess to carry over.',
    h1: 'VAT payable calculator for BIR Form 2550Q',
    lead: 'Enter the quarter\'s sales and purchases, net of VAT. The calculator works out the output VAT, the input VAT you can credit, and the VAT payable or the excess input VAT to carry over.',
    card: 'Output VAT less input VAT for the quarter, with carry-over.',
    values: { vatableSales: 1000000, vatablePurchases: 600000 },
    how: ({ T, P, v }) => {
      const r = T.vat(v);
      return `<h2>How VAT payable is computed</h2>
<ol>
<li><b>Output VAT</b> is ${T.RATES.vat * 100}% of VATable sales for the quarter. Zero-rated and exempt sales carry no output VAT but are still reported.</li>
<li><b>Input VAT</b> is the ${T.RATES.vat * 100}% VAT on purchases from VAT-registered suppliers, plus any other allowable input VAT and the excess input VAT carried over from the previous quarter.</li>
<li><b>VAT payable</b> is output VAT less total input VAT, less any VAT withheld by government customers and other credits.</li>
<li>If input VAT is larger than output VAT, nothing is payable and the <b>excess input VAT</b> is carried over to the next quarter.</li>
</ol>
<h3>Worked example</h3>
<p>For the quarter, a business has VATable sales of ${P(v.vatableSales)} and purchases with input VAT of ${P(v.vatablePurchases)}, both net of VAT.</p>
<ul>
<li>Output VAT: ${T.RATES.vat * 100}% of ${P(v.vatableSales)} is ${P(r.outputVat)}.</li>
<li>Input VAT: ${T.RATES.vat * 100}% of ${P(v.vatablePurchases)} is ${P(r.inputVat)}.</li>
<li>VAT payable: ${P(r.outputVat)} less ${P(r.totalInput)} is <b>${P(r.payable)}</b>.</li>
</ul>`;
    },
    faq: () => [
      ['When is BIR Form 2550Q due?', 'Within 25 days after the close of each taxable quarter. For calendar quarters that is April 25, July 25, October 25 and January 25.'],
      ['Is the monthly VAT return (2550M) still filed?', 'No. Since 2023, VAT taxpayers file only the quarterly return, Form 2550Q.'],
      ['What is the difference between zero-rated and exempt sales?', 'A zero-rated sale is taxed at 0%, and the input VAT related to it can still be credited or refunded. An exempt sale has no output VAT at all, and the input VAT related to it cannot be credited.'],
      ['What if my input VAT is more than my output VAT?', 'No VAT is payable for the quarter. The excess input VAT is carried over and used against output VAT in the following quarters. The calculator shows it as "Excess input VAT to carry over".'],
      ['My amounts include VAT. How do I get the net amounts?', 'Divide each VAT-inclusive amount by 1.12, or use the <a href="/tools/vat-calculator/">VAT inclusive / exclusive calculator</a>.'],
    ],
    related: ['vat-calculator', 'percentage-tax-calculator', 'bir-penalty-calculator'],
  },
  {
    slug: 'percentage-tax-calculator', calc: 'pt', group: 'Business taxes', name: 'Percentage tax (2551Q)',
    title: 'Percentage Tax Calculator (BIR Form 2551Q): 3% for Non-VAT',
    desc: 'Free percentage tax calculator for non-VAT taxpayers in the Philippines. Enter the gross sales or receipts for the quarter to get the 3% tax for Form 2551Q.',
    h1: 'Percentage tax calculator for BIR Form 2551Q',
    lead: 'Non-VAT businesses and professionals pay percentage tax on gross sales or receipts each quarter. Enter the quarter\'s gross to get the tax due.',
    card: '3% of quarterly gross sales or receipts for non-VAT taxpayers.',
    values: { gross: 500000, rate: 3 },
    how: ({ T, P, v }) => `<h2>How percentage tax is computed</h2>
<p>Percentage tax under Section 116 of the Tax Code is <b>${T.RATES.percentageTax * 100}% of gross sales or receipts</b> for the quarter. There are no deductions: it is computed on the gross, not on profit.</p>
<h3>Worked example</h3>
<p>A non-VAT sole proprietor has gross sales of ${P(v.gross)} for the quarter. Percentage tax: ${P(v.gross)} × ${T.RATES.percentageTax * 100}% = <b>${P(T.percentageTax(v.gross))}</b>.</p>
<p>The rate box can be changed for the other percentage taxes that use a different rate.</p>`,
    faq: ({ T, P }) => [
      ['Who pays percentage tax?', `Persons and businesses that are not VAT-registered and whose gross sales or receipts do not exceed ${P(T.RATES.vatThreshold)} a year. Once gross sales go over ${P(T.RATES.vatThreshold)}, VAT registration is required and VAT replaces the percentage tax.`],
      ['Is the rate 1% or 3%?', 'It is 3%. The rate was temporarily lowered to 1% from July 1, 2020 to June 30, 2023 under the CREATE Act, and went back to 3% on July 1, 2023.'],
      ['Do I pay percentage tax if I chose the 8% income tax option?', 'No. The 8% option is in place of both the graduated income tax and the 3% percentage tax. Compare the two routes with the <a href="/tools/income-tax-calculator/">income tax calculator</a>.'],
      ['When is BIR Form 2551Q due?', 'Within 25 days after the close of each taxable quarter: April 25, July 25, October 25 and January 25 for calendar quarters.'],
    ],
    related: ['income-tax-calculator', 'vat-calculator', 'bir-penalty-calculator'],
  },
  {
    slug: 'withholding-tax-calculator', calc: 'pay', group: 'Payroll', name: 'Withholding tax and net pay',
    title: 'Withholding Tax Calculator Philippines: Salary and Net Pay',
    desc: 'Free Philippine salary calculator: withholding tax on compensation, SSS, PhilHealth and Pag-IBIG deductions and net take-home pay, for any pay period.',
    h1: 'Withholding tax and net pay calculator',
    lead: 'Enter the monthly basic salary and the pay period. The calculator deducts the employee\'s SSS, PhilHealth and Pag-IBIG contributions, computes the withholding tax from the BIR table, and shows the net pay and the employer\'s share.',
    card: 'Salary to take-home pay: contributions, withholding tax and employer share.',
    values: { monthlyBasic: 30000, period: 'monthly' },
    how: ({ T, P, P2, v }) => {
      const r = T.payroll(v), b = [...T.WTC.monthly].reverse().find((x) => r.taxable > x.over);
      return `<h2>How withholding tax on salary is computed</h2>
<ol>
<li>Start with the pay for the period: basic pay plus overtime and taxable allowances, less absences and tardiness.</li>
<li>Deduct the employee's share of <b>SSS, PhilHealth and Pag-IBIG</b>. These are not taxed. See the <a href="/tools/sss-philhealth-pagibig-calculator/">contribution calculator</a> for how each is computed.</li>
<li>What is left is the <b>taxable compensation</b>. Non-taxable and de minimis benefits are not included.</li>
<li>Look up the taxable compensation in the BIR withholding tax table for the pay period (monthly, semi-monthly, weekly or daily).</li>
</ol>
<h3>Monthly withholding tax table (2023 onwards)</h3>
${bracketTable(T.WTC.monthly, P2, 'Taxable compensation for the month')}
<h3>Worked example</h3>
<p>An employee is paid a basic salary of ${P(v.monthlyBasic)} a month.</p>
<ul>
<li>Employee contributions: SSS ${P2(r.sss.ee)}, PhilHealth ${P2(r.philhealth.ee)} and Pag-IBIG ${P2(r.pagibig.ee)}, a total of ${P2(r.eeContrib)}.</li>
<li>Taxable compensation: ${P(v.monthlyBasic)} less ${P2(r.eeContrib)} is ${P2(r.taxable)}.</li>
<li>Withholding tax: ${b.base ? P2(b.base) + ' plus ' : ''}${b.rate * 100}% of the excess over ${P2(b.over)}, which is <b>${P2(r.tax)}</b>.</li>
<li>Net pay: ${P(v.monthlyBasic)} less ${P2(r.eeContrib)} less ${P2(r.tax)} is <b>${P2(r.netPay)}</b>.</li>
</ul>`;
    },
    faq: ({ T, P }) => [
      ['Paano i-compute ang withholding tax sa sahod?', 'Ibawas muna sa sahod ang hati ng empleyado sa SSS, PhilHealth at Pag-IBIG. Ang matitira ay ang taxable compensation. Hanapin ito sa withholding tax table ng BIR para sa pay period (buwanan, kinsenas, lingguhan o arawan) at sundin ang nakasaad na halaga at porsiyento.'],
      ['Are minimum wage earners taxed?', 'No. Statutory minimum wage earners are exempt from income tax on their minimum wage, and also on their holiday pay, overtime pay, night shift differential and hazard pay. Tick the minimum wage box and the withholding tax becomes zero.'],
      ['How much salary is tax-free?', `Under the graduated rates, annual taxable income of ${P(T.GRADUATED[1].over)} or less is not taxed. In the monthly table that is taxable compensation of ${P(T.WTC.monthly[1].over)} or less, after the mandatory contributions are deducted.`],
      ['Is the 13th month pay taxed?', `The 13th month pay and other benefits are exempt up to ${P(T.RATES.thirteenthExempt)} a year. Only the excess is taxable. See the <a href="/tools/13th-month-pay-calculator/">13th month pay calculator</a>.`],
      ['What does the employer file?', 'Tax withheld from salaries is remitted monthly on BIR Form 1601-C. At year end the employer files the annual return, Form 1604-C, and gives each employee a Form 2316 by January 31.'],
    ],
    related: ['sss-philhealth-pagibig-calculator', '13th-month-pay-calculator', 'expanded-withholding-tax-calculator'],
  },
  {
    slug: 'sss-philhealth-pagibig-calculator', calc: 'contrib', group: 'Payroll', name: 'SSS, PhilHealth and Pag-IBIG contributions',
    title: 'SSS, PhilHealth and Pag-IBIG Contribution Calculator',
    desc: 'Free contribution calculator for Philippine employers and employees. Enter a monthly salary to get the SSS, PhilHealth and Pag-IBIG shares of each side.',
    h1: 'SSS, PhilHealth and Pag-IBIG contribution calculator',
    lead: 'Enter a monthly basic salary to see the mandatory contributions: what is deducted from the employee, what the employer adds, and the total to remit for the month.',
    card: 'Employee and employer shares of the three mandatory contributions.',
    values: { monthly: 25000 },
    how: ({ T, P, P2, v }) => {
      const s = T.sss(v.monthly), p = T.philhealth(v.monthly), h = T.pagibig(v.monthly), lo = T.sss(1), hi = T.sss(1e9), plo = T.philhealth(1), phi = T.philhealth(1e9), hhi = T.pagibig(1e9);
      return `<h2>How the contributions are computed</h2>
<div class="tw"><table><thead><tr><th>Contribution</th><th>Basis</th><th>Employee</th><th>Employer</th></tr></thead><tbody>
<tr><td><b>SSS</b></td><td>Monthly salary credit (MSC): the salary rounded to the nearest ₱500, from ${P(lo.msc)} up to ${P(hi.msc)}</td><td>5% of MSC</td><td>10% of MSC, plus the Employees' Compensation (EC) contribution of ${P(lo.ec)} or ${P(hi.ec)}</td></tr>
<tr><td><b>PhilHealth</b></td><td>Monthly basic salary, from a floor of ${P(plo.base)} up to a ceiling of ${P(phi.base)}</td><td>2.5%</td><td>2.5%</td></tr>
<tr><td><b>Pag-IBIG</b></td><td>Monthly compensation, up to ${P(hhi.base)}</td><td>2% (1% if the salary is ₱1,500 or less)</td><td>2%</td></tr>
</tbody></table></div>
<p>The EC contribution is ${P(lo.ec)} when the MSC is below ₱15,000 and ${P(hi.ec)} from ₱15,000 up. For an MSC above ₱20,000, part of the SSS contribution goes to the member's Mandatory Provident Fund account; the total stays the same.</p>
<h3>Worked example</h3>
<p>For a monthly basic salary of ${P(v.monthly)}:</p>
<ul>
<li><b>SSS:</b> the MSC is ${P(s.msc)}. Employee ${P2(s.ee)}; employer ${P2(s.er)}, including ${P(s.ec)} EC.</li>
<li><b>PhilHealth:</b> 5% of ${P(p.base)} is ${P2(p.ee + p.er)}, split equally: ${P2(p.ee)} each.</li>
<li><b>Pag-IBIG:</b> 2% of ${P(h.base)} is ${P2(h.ee)} from each side.</li>
<li>Deducted from the employee: <b>${P2(s.ee + p.ee + h.ee)}</b>. Paid by the employer: <b>${P2(s.er + p.er + h.er)}</b>.</li>
</ul>`;
    },
    faq: ({ T, P }) => {
      const hi = T.sss(1e9), phi = T.philhealth(1e9), hhi = T.pagibig(1e9);
      return [
        ['What is the highest SSS contribution?', `The monthly salary credit stops at ${P(hi.msc)}. At that level the employee pays ${P(hi.ee)} and the employer ${P(hi.er)} a month, including the ${P(hi.ec)} EC contribution.`],
        ['What is the highest PhilHealth contribution?', `The premium is 5% of the monthly basic salary up to a ceiling of ${P(phi.base)}, so the most is ${P(phi.ee + phi.er)} a month, shared equally: ${P(phi.ee)} from the employee and ${P(phi.er)} from the employer.`],
        ['How much is the Pag-IBIG contribution?', `2% of monthly compensation from the employee and 2% from the employer, computed on at most ${P(hhi.base)}. For most employees that is ${P(hhi.ee)} each.`],
        ['Are these contributions deducted before tax?', 'Yes. The employee\'s share of SSS, PhilHealth and Pag-IBIG is taken out of the salary before withholding tax is computed. The <a href="/tools/withholding-tax-calculator/">withholding tax and net pay calculator</a> does both steps.'],
      ];
    },
    related: ['withholding-tax-calculator', '13th-month-pay-calculator'],
  },
  {
    slug: '13th-month-pay-calculator', calc: '13th', group: 'Payroll', name: '13th month pay',
    title: '13th Month Pay Calculator Philippines (with Pro-rated Pay)',
    desc: 'Free 13th month pay calculator for the Philippines. Enter the total basic salary earned in the year to get the 13th month pay and the taxable part, if any.',
    h1: '13th month pay calculator',
    lead: 'Enter the total basic salary the employee earned during the calendar year. The calculator gives the 13th month pay and how much of it, together with other benefits, is exempt from tax.',
    card: 'Total basic salary for the year divided by 12, and the taxable excess.',
    values: { totalBasic: 240000 },
    how: ({ T, P, v }) => {
      const r = T.thirteenth(v), m = v.totalBasic / 12, half = T.thirteenth({ totalBasic: m * 6 });
      return `<h2>How 13th month pay is computed</h2>
<p><b>13th month pay = total basic salary earned during the calendar year ÷ 12.</b></p>
<p>Because the formula uses what was actually earned, it handles employees who started mid-year, resigned or had unpaid absences without any extra step.</p>
<h3>Worked examples</h3>
<ul>
<li><b>Full year:</b> an employee paid ${P(m)} a month earned ${P(v.totalBasic)} of basic salary for the year. 13th month pay: ${P(v.totalBasic)} ÷ 12 = <b>${P(r.amount)}</b>.</li>
<li><b>Pro-rated:</b> an employee at the same rate who worked only 6 months earned ${P(m * 6)}. 13th month pay: ${P(m * 6)} ÷ 12 = <b>${P(half.amount)}</b>.</li>
</ul>
<p>The 13th month pay and other benefits such as bonuses are exempt from income tax up to ${P(T.RATES.thirteenthExempt)} a year. Only the excess is added to taxable compensation.</p>`;
    },
    faq: ({ T, P }) => [
      ['Paano i-compute ang 13th month pay?', 'Pagsamahin ang lahat ng basic salary na kinita ng empleyado mula Enero hanggang Disyembre, tapos hatiin sa 12. Kung hindi buong taon ang ipinasok, ang aktuwal na kinita lang ang isasama, kaya kusang pro-rated ang resulta.'],
      ['Who is entitled to 13th month pay?', 'All rank-and-file employees in the private sector who worked for at least one month during the calendar year, whatever their position or how they are paid. Employees who resigned or were separated get the pro-rated amount.'],
      ['What counts as basic salary?', 'Pay for work done, without overtime pay, holiday pay, night shift differential, allowances and the cash value of unused leave, unless these are treated as part of basic salary by company practice or agreement. Unpaid absences reduce it.'],
      ['When must it be paid?', 'Not later than December 24 each year. Some employers pay half in the middle of the year and the rest in December.'],
      ['Is 13th month pay taxable?', `Not up to ${P(T.RATES.thirteenthExempt)}. The 13th month pay and other benefits together are exempt up to ${P(T.RATES.thirteenthExempt)} a year; anything above that is taxable compensation.`],
    ],
    related: ['withholding-tax-calculator', 'sss-philhealth-pagibig-calculator'],
  },
  {
    slug: 'expanded-withholding-tax-calculator', calc: 'ewt', group: 'Business taxes', name: 'Expanded withholding tax (EWT)',
    title: 'Expanded Withholding Tax (EWT) Calculator with ATC Rates',
    desc: 'Free EWT calculator for the Philippines. Pick the ATC, enter the invoice amount and get the tax to withhold, the VAT and the net amount to pay the supplier.',
    h1: 'Expanded withholding tax (EWT) calculator',
    lead: 'Pick the nature of the payment, enter the invoice amount and say whether it includes VAT. The calculator gives the tax to withhold and the net amount to pay the supplier.',
    card: 'Tax to withhold by ATC, and the net amount payable to the supplier.',
    values: { amount: 112000, inclusive: true, atc: 'WC120' },
    how: ({ T, P, v }) => {
      const a = T.ATC.find((x) => x.code === v.atc), r = T.ewt(v.amount, a.rate, v.inclusive);
      return `<h2>How expanded withholding tax is computed</h2>
<ol>
<li>Find the <b>tax base</b>: the amount of the invoice <b>net of VAT</b>. If the supplier is VAT-registered, divide the VAT-inclusive amount by ${1 + T.RATES.vat}.</li>
<li>Multiply the tax base by the <b>EWT rate</b> for the nature of the payment (its ATC).</li>
<li>Pay the supplier the invoice amount less the tax withheld, and give them BIR Form 2307 for it.</li>
</ol>
<h3>Common EWT rates and ATCs</h3>
<div class="tw"><table><thead><tr><th>ATC</th><th>Nature of payment</th><th class="n">Rate</th></tr></thead><tbody>${T.ATC.slice(1).map((x) => `<tr><td>${x.code}</td><td>${x.desc.replace(/\bP(?=\d)/g, '₱')}</td><td class="n">${x.rate}%</td></tr>`).join('')}</tbody></table></div>
<h3>Worked example</h3>
<p>A corporate contractor bills ${P(v.amount)}, VAT included (${a.code}, ${a.rate}%).</p>
<ul>
<li>Tax base: ${P(v.amount)} ÷ ${1 + T.RATES.vat} = ${P(r.base)}. The VAT is ${P(r.vat)}.</li>
<li>Tax to withhold: ${a.rate}% of ${P(r.base)} is <b>${P(r.tax)}</b>.</li>
<li>Pay the supplier ${P(v.amount)} less ${P(r.tax)} = <b>${P(r.netPayment)}</b>.</li>
</ul>`;
    },
    faq: () => [
      ['Is EWT computed on the amount with VAT or without?', 'Without. The expanded withholding tax is computed on the amount net of VAT. The VAT itself is still paid to the supplier in full.'],
      ['What is BIR Form 2307?', 'It is the Certificate of Creditable Tax Withheld at Source. The payor gives it to the supplier to show how much tax was withheld. The supplier deducts that amount from their own income tax.'],
      ['When is the tax withheld remitted to the BIR?', 'For the first two months of each quarter, on BIR Form 0619-E, due on the 10th day of the following month (the 15th for eFPS filers). For the quarter, on Form 1601-EQ with the Quarterly Alphalist of Payees, due on the last day of the month after the quarter ends.'],
      ['What is a top withholding agent?', 'A taxpayer the BIR has named as a top withholding agent must withhold 1% on its purchases of goods and 2% on its purchases of services from regular suppliers, even when no other EWT rate applies to the payment.'],
    ],
    related: ['vat-calculator', 'income-tax-calculator', 'bir-penalty-calculator'],
  },
  {
    slug: 'bir-penalty-calculator', calc: 'pen', group: 'Other', name: 'BIR penalties for late filing',
    title: 'BIR Penalty Calculator: Surcharge, Interest and Compromise',
    desc: 'Free BIR penalty calculator for late filing and late payment: 25% surcharge and 12% interest, or the lower EOPT rates for micro and small taxpayers.',
    h1: 'BIR penalty calculator for late filing and payment',
    lead: 'Enter the basic tax, the due date and the date you will pay. The calculator adds the surcharge and the interest, using the lower rates for micro and small taxpayers when you choose that classification.',
    card: 'Surcharge and interest on a late return, with the EOPT rates for small taxpayers.',
    values: { taxDue: 50000, dueDate: '2026-04-15', payDate: '2026-07-14', tier: 'medium' },
    how: ({ T, P, P2, v }) => {
      const r = T.penalties(v), s = T.penalties({ ...v, tier: 'small' }), f = T.penalties({ ...v, fraud: true });
      return `<h2>How BIR penalties are computed</h2>
<div class="tw"><table><thead><tr><th>Penalty</th><th>Medium and large taxpayers</th><th>Micro and small taxpayers (EOPT Act)</th></tr></thead><tbody>
<tr><td><b>Surcharge</b>, once, on the basic tax</td><td>${r.surchargeRate * 100}%</td><td>${s.surchargeRate * 100}%</td></tr>
<tr><td><b>Interest</b> per year on the basic tax, counted by the day until it is paid</td><td>${r.interestRate * 100}%</td><td>${s.interestRate * 100}%</td></tr>
<tr><td><b>Compromise penalty</b></td><td colspan="2">An amount from the BIR's schedule of compromise penalties, based on the tax due. Enter it yourself.</td></tr>
</tbody></table></div>
<p>The surcharge is ${f.surchargeRate * 100}% when there is willful neglect to file or a false or fraudulent return. Micro taxpayers are those with gross sales under ₱3,000,000 a year, and small taxpayers those with ₱3,000,000 to under ₱20,000,000.</p>
<h3>Worked example</h3>
<p>A tax of ${P(v.taxDue)} was due on April 15 and is paid on July 14, which is ${r.days} days late.</p>
<ul>
<li><b>Medium or large taxpayer:</b> surcharge ${P2(r.surcharge)}; interest ${P(v.taxDue)} × ${r.interestRate * 100}% × ${r.days} ÷ 365 = ${P2(r.interest)}. Total payable before any compromise penalty: <b>${P2(r.total)}</b>.</li>
<li><b>Micro or small taxpayer:</b> surcharge ${P2(s.surcharge)}; interest ${P2(s.interest)}. Total: <b>${P2(s.total)}</b>.</li>
</ul>`;
    },
    faq: () => [
      ['Is there a penalty if I file late but no tax is due?', 'There is no surcharge or interest because both are computed on the tax due. A compromise penalty for late filing may still be charged.'],
      ['How is the interest counted?', 'Per day, from the day after the due date until the tax is fully paid: basic tax × the yearly rate × days late ÷ 365.'],
      ['Who gets the lower EOPT rates?', 'Micro and small taxpayers under the Ease of Paying Taxes Act (RA 11976): those with gross sales under ₱20,000,000 a year. They pay a 10% surcharge and 6% interest instead of 25% and 12%.'],
      ['Is the interest computed on the surcharge too?', 'No. Interest is computed on the basic tax only. The surcharge and the compromise penalty are added separately.'],
    ],
    related: ['income-tax-calculator', 'vat-payable-calculator', 'percentage-tax-calculator'],
  },
  {
    slug: 'capital-gains-tax-calculator', calc: 'cgt', group: 'Other', name: 'Capital gains tax on real property',
    title: 'Capital Gains Tax Calculator Philippines: Sale of Real Property',
    desc: 'Free capital gains tax calculator for the sale of land, a house or a condo in the Philippines: 6% CGT and documentary stamp tax on the highest value.',
    h1: 'Capital gains tax calculator for the sale of real property',
    lead: 'Enter the selling price, the BIR zonal value and the assessor\'s fair market value. The calculator takes the highest of the three and computes the 6% capital gains tax and the documentary stamp tax.',
    card: '6% CGT and documentary stamp tax on land, a house or a condo.',
    values: { sellingPrice: 3000000, zonalValue: 3500000, fairMarketValue: 2800000 },
    how: ({ T, P, v }) => {
      const r = T.realPropertySale(v);
      return `<h2>How the taxes on a sale of real property are computed</h2>
<ol>
<li>The <b>tax base</b> is the highest of three values: the selling price in the deed of sale, the BIR zonal value, and the fair market value in the latest tax declaration from the assessor.</li>
<li><b>Capital gains tax (CGT)</b> is 6% of the tax base. It is a tax on the presumed gain, so it is due even when the property is sold at a loss.</li>
<li><b>Documentary stamp tax (DST)</b> is ₱15 for every ₱1,000 of the tax base, or fraction of it, which is about 1.5%.</li>
</ol>
<h3>Worked example</h3>
<p>A lot is sold for ${P(v.sellingPrice)}. Its zonal value is ${P(v.zonalValue)} and its fair market value in the tax declaration is ${P(v.fairMarketValue)}.</p>
<ul>
<li>Tax base: the highest value, ${P(r.base)}.</li>
<li>Capital gains tax: 6% of ${P(r.base)} is <b>${P(r.cgt)}</b>.</li>
<li>Documentary stamp tax: ${P(r.base)} ÷ 1,000 × ₱15 is <b>${P(r.dst)}</b>.</li>
<li>Total: <b>${P(r.total)}</b>.</li>
</ul>
<p>The local transfer tax, registration fees and notarial fees are separate and are not included here.</p>`;
    },
    faq: () => [
      ['Does the 6% capital gains tax apply to every sale of real property?', 'It applies to real property in the Philippines that is a capital asset, meaning it is not used in business and not held for sale by a real estate dealer. The sale of an ordinary asset is subject to regular income tax, creditable withholding tax and VAT where it applies, not to the 6% CGT.'],
      ['Who pays the capital gains tax, the seller or the buyer?', 'The capital gains tax is a tax on the seller. In practice the seller usually pays the CGT and the buyer the documentary stamp tax, the transfer tax and the registration fees, but the parties can agree otherwise in the deed of sale.'],
      ['When is it due?', 'The capital gains tax return, BIR Form 1706, is filed within 30 days after the sale. The documentary stamp tax, Form 2000-OT, is due within 5 days after the close of the month when the deed was notarized.'],
      ['Where do I find the zonal value?', 'The BIR publishes zonal values per Revenue District Office, by barangay and street, on its website. The fair market value is in the tax declaration issued by the city or municipal assessor.'],
    ],
    related: ['bir-penalty-calculator', 'income-tax-calculator'],
  },
];

export const HUB = {
  title: 'Free BIR Tax Calculators for the Philippines',
  desc: 'Free Philippine tax calculators: income tax, VAT, percentage tax, withholding tax, SSS, PhilHealth and Pag-IBIG, 13th month pay, BIR penalties and CGT.',
  h1: 'Free BIR tax calculators',
  lead: 'Calculators for the taxes and payroll figures Filipino accountants, bookkeepers and business owners compute every month. Free, no account needed, and every page shows the formula with a worked example.',
  groups: ['Business taxes', 'Payroll', 'Other'],
};
