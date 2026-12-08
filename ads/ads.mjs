// Ad scripts. Pure data: used by voice.mjs (Node) and stage.js (browser).
// vo  = what the voice says (spelled for pronunciation: "B.I.R.", "Kwenta Ko", "eight percent")
// cap = what appears on screen (<b> = gold highlight)

export const VOICE = { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah', model: 'eleven_multilingual_v2', settings: { stability: 0.45, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true } };
export const CTA_URL = 'kwentako.magia.ph'; // e.g. 'kwentako.ph' once the app is online; shown on the last scene when set
export const POWERED = 'MAGIA Philippines'; // shown as "Powered by …" on the last scene
export const TAGLINE = 'Accounting + BIR tax para sa mga accountant';

const M = (img, y0, y1) => ({ img, mobile: true, y0, y1 });          // phone-width capture, pans from y0 to y1 (px of the 880-wide card)
const D = (img, w, x, y, z = 1.06) => ({ img, w, x, y, z });          // desktop capture shown w px wide, shifted by x,y

export const ADS = [
  {
    id: 'reel-deadline', title: 'Reel 1 — BIR deadline', w: 1080, h: 1920,
    scenes: [
      { kind: 'hook', vo: 'Deadline na naman sa B.I.R., tapos ang dami mo pang client na hindi tapos?', cap: '<b>BIR deadline</b> na naman?',
        tiles: [['2550Q', 'Quarterly VAT', 'Due in 2d'], ['1601-EQ', 'Expanded withholding', 'Due in 5d'], ['1701Q', 'Income tax', 'Due in 9d'], ['0619-E', 'Monthly remittance', 'Due tomorrow']] },
      { kind: 'shot', vo: 'Sa Kwenta Ko, isang login lang para sa lahat ng client mo.', cap: 'Isang login.<br><b>Lahat ng client.</b>', ...M('m-dashboard', -200, -470) },
      { kind: 'shot', vo: 'I-record lang ang sales at gastos. Kusa nang nabubuo ang books, VAT, at withholding tax.', cap: 'I-record lang.<br><b>Kusa ang books at tax.</b>', ...M('m-c-overview', -230, -820) },
      { kind: 'shot', vo: 'Kita mo agad ang lahat ng deadline, kaya iwas penalty.', cap: 'Lahat ng deadline,<br><b>kita agad.</b>', ...M('m-deadlines', -190, -520) },
      { kind: 'cta', vo: 'Kwenta Ko. Libre para sa unang tatlong client. Subukan na ngayon.', cap: 'Libre para sa <b>3 clients</b>', btn: 'Subukan nang libre' },
    ],
  },
  {
    id: 'reel-8percent', title: 'Reel 2 — 8% o graduated', w: 1080, h: 1920,
    scenes: [
      { kind: 'hook', vo: 'Eight percent o graduated rates? Alin ang mas mababa ang tax?', cap: '<b>8%</b> o graduated?', big: ['8%', 'vs', 'Graduated'] },
      { kind: 'shot', vo: 'Huwag nang manghula. Ilagay lang ang kita at gastos sa Kwenta Ko.', cap: 'Huwag manghula.<br><b>Ilagay lang ang kita at gastos.</b>', ...M('m-calc-ind', -330, -760) },
      { kind: 'compare', vo: 'Makikita mo agad ang tax sa itemized, O.S.D., at eight percent, magkakatabi.', cap: 'Tatlong option, <b>magkakatabi</b>',
        note: 'Sample: ₱1.8M gross sales · ₱300K cost of sales · ₱250K expenses',
        rows: [['Itemized deductions', '₱215,000', 1], ['OSD (40%)', '₱172,500', 0.8], ['8% option', '₱124,000', 0.577, 'lowest']] },
      { kind: 'chips', vo: 'May calculator din para sa VAT, payroll, withholding tax, at penalties.', cap: 'May calculator din para sa…',
        chips: ['VAT 2550Q', 'Percentage Tax 2551Q', 'Payroll: SSS · PhilHealth · Pag-IBIG', 'Expanded Withholding Tax', 'Penalties for late filing', '13th Month Pay', 'Corporate income tax', 'CGT & DST'] },
      { kind: 'cta', vo: 'Kwenta Ko. Libre ang mga B.I.R. calculator. Subukan na ngayon.', cap: 'Libre ang <b>BIR calculators</b>', btn: 'Subukan nang libre' },
    ],
  },
  {
    id: 'reel-excel', title: 'Reel 3 — Tama na ang Excel', w: 1080, h: 1920,
    scenes: [
      { kind: 'hook', vo: 'Accountant ka ba o bookkeeper na maraming client?', cap: 'Accountant na<br><b>maraming client?</b>', big: ['10', 'clients', '10 sets of books'] },
      { kind: 'hook', vo: 'Tama na ang sandamakmak na Excel file.', cap: 'Tama na ang<br><b>sandamakmak na Excel files</b>', files: ['Client A books FINAL.xlsx', 'VAT Q3 final-FINAL2.xlsx', 'DelaCruz 2307 (copy).xlsx', 'SLSP Sept REVISED.xlsx', 'Payroll new new.xlsx', 'Trial balance v7.xlsx'] },
      { kind: 'shot', vo: 'Sa Kwenta Ko, bawat client ay may sariling books, reports, at B.I.R. worksheets.', cap: 'Bawat client: sariling <b>books, reports at BIR worksheets</b>', ...M('m-c-overview', -230, -900) },
      { kind: 'shot', vo: 'Mula sales hanggang financial statements, nasa iisang lugar.', cap: 'Sales hanggang FS,<br><b>iisang lugar.</b>', ...M('m-c-reports', -230, -700) },
      { kind: 'cta', vo: 'Libre para sa tatlong client. Ang Pro plan, four hundred ninety-nine pesos lang kada buwan.', cap: 'Free: <b>3 clients</b><br>Pro: <b>₱499</b>/buwan', btn: 'Subukan nang libre' },
    ],
  },
  {
    id: 'explainer', title: 'Explainer — Paano gumagana ang KwentaKo', w: 1920, h: 1080,
    scenes: [
      { kind: 'hook', step: 'Ang problema', vo: 'Kung accountant ka o bookkeeper, alam mo ang hirap: maraming client, maraming Excel file, at sunod-sunod na B.I.R. deadline.', cap: 'Maraming client. Maraming Excel. <b>Sunod-sunod na deadline.</b>',
        files: ['Client A books FINAL.xlsx', 'VAT Q3 final-FINAL2.xlsx', 'DelaCruz 2307 (copy).xlsx', 'SLSP Sept REVISED.xlsx', 'Payroll new new.xlsx', 'Trial balance v7.xlsx'] },
      { kind: 'shot', step: 'Ang solusyon', vo: 'Ito ang Kwenta Ko: accounting at B.I.R. tax system na ginawa para sa mga Filipino accountant.', cap: 'Accounting at BIR tax, <b>sa iisang system.</b>', ...D('dashboard', 1040, 0, 0, 1.05) },
      { kind: 'shot', step: 'Step 1', vo: 'Una, idagdag ang client mo at piliin ang tax type nila: VAT o non-VAT, individual o corporation.', cap: 'Idagdag ang client at <b>piliin ang tax type.</b>', ...D('clients', 1040, 0, 0, 1.12) },
      { kind: 'shot', step: 'Step 2', vo: 'Pangalawa, i-record ang sales at gastos. Awtomatikong nagagawa ang journal entries, kasama ang VAT at withholding tax.', cap: 'I-record ang sales at gastos. <b>Awtomatiko ang journal entries.</b>', ...D('sale-form', 1040, 0, 0, 1.12) },
      { kind: 'shot', step: 'Step 3', vo: 'Pangatlo, tingnan ang reports: income statement, balance sheet, trial balance, at general ledger.', cap: 'Reports na <b>laging updated.</b>', ...D('c-reports', 1040, 0, 0, 1.14) },
      { kind: 'shot', step: 'Filing', vo: 'Pagdating ng filing, nasa Filing Center na ang worksheet ng bawat B.I.R. form. Kokopyahin mo na lang ang mga numero sa e-B.I.R. Forms.', cap: 'Worksheet ng bawat BIR form, <b>handa nang kopyahin sa eBIRForms.</b>', ...D('c-filing', 1040, 0, 0, 1.14) },
      { kind: 'shot', step: 'Deadlines + calculators', vo: 'May compliance tracker din para sa mga deadline, at mga B.I.R. calculator para sa income tax, VAT, payroll, at penalties.', cap: 'Compliance tracker at <b>BIR calculators.</b>', ...D('c-compliance', 1040, 0, 0, 1.12), img2: 'calc-ind' },
      { kind: 'shot', step: 'International', vo: 'May client ka sa ibang bansa? May international tools din, na may sariling currency at sales tax.', cap: 'May client abroad? <b>May international tools din.</b>', ...D('intl', 1040, 0, 0, 1.12) },
      { kind: 'cta', vo: 'Magsimula nang libre para sa tatlong client. Kwenta Ko: mas kaunting kalat, mas maraming oras.', cap: 'Magsimula nang libre: <b>3 clients</b>', btn: 'Subukan nang libre' },
    ],
  },
];

// One long reel made of the three above: their closing scenes are dropped except the last one. Reuses the same voice clips (key).
const keyed = (ad, from, to) => ad.scenes.slice(from, to).map((s, i) => ({ ...s, key: `${ad.id}-${from + i}` }));
ADS.push({ id: 'reel-all', title: 'Reel 4 — Pinagsama (deadline + 8% + Excel)', w: 1080, h: 1920,
  scenes: [...keyed(ADS[0], 0, 4), ...keyed(ADS[1], 0, 4), ...keyed(ADS[2], 0, 5)] });

// ---------- Hype reels (2026-12-08): every feature, for accountants. Silent: captions + music, so they work muted in the feed. ----------
const PRO = '★ PRO';
ADS.push(
  {
    id: 'hype-lahat', title: 'Hype — Lahat ng kailangan ng accountant', w: 1080, h: 1920, silent: true, bpm: 116, music: 0.75,
    scenes: [
      { kind: 'hook', cap: 'Accountant ka?<br><b>Ilang Excel file pa?</b>', secs: 3.2,
        files: ['Client A books FINAL.xlsx', 'VAT Q3 final-FINAL2.xlsx', 'Payroll new new.xlsx', 'DelaCruz 2307 (copy).xlsx', 'Depreciation sched v4.xlsx', 'Billing Nov REVISED.xlsx'] },
      { kind: 'hook', cap: 'Isang app para sa<br><b>buong practice mo.</b>', secs: 2.8, big: ['1', 'app', 'lahat ng client'] },
      { kind: 'shot', cap: 'Lahat ng client,<br><b>isang dashboard.</b>', ...M('m-dashboard', -180, -1450) },
      { kind: 'shot', cap: 'I-record ang sales at gastos.<br><b>Kusa ang books at tax.</b>', ...M('m-c-overview', -120, -700) },
      { kind: 'shot', cap: 'FS, trial balance, GL:<br><b>laging updated.</b>', ...M('m-c-reports', -120, -620) },
      { kind: 'shot', cap: '8% o graduated?<br><b>Kita agad ang mas mababa.</b>', ...M('m-calc-ind', -1400, -2300) },
      { kind: 'shot', cap: 'Worksheet ng bawat BIR form,<br><b>pati DAT files.</b>', ...M('m-c-filing', -960, -1900) },
      { kind: 'shot', cap: 'Lahat ng deadline.<br><b>Iwas penalty.</b>', ...M('m-deadlines', -180, -900) },
      { kind: 'shot', kick: PRO, cap: 'Payroll: SSS, PhilHealth,<br><b>Pag-IBIG at tax, kusa.</b>', ...M('m-c-payroll', -500, -1500) },
      { kind: 'shot', kick: PRO, cap: 'Fixed assets.<br><b>Auto depreciation.</b>', ...M('m-c-assets', -560, -1450) },
      { kind: 'shot', kick: PRO, cap: 'Month-end checklist<br><b>para sa buong team.</b>', ...M('m-work', -720, -1560) },
      { kind: 'shot', kick: PRO, cap: 'Singilin ang client:<br><b>SOA in seconds.</b>', ...M('m-fees', -520, -1080) },
      { kind: 'shot', cap: 'Kahit sa phone,<br><b>dala mo ang opisina.</b>', ...M('m-menu', 0, -700) },
      { kind: 'chips', cap: 'At marami pa…', secs: 4.2,
        chips: ['Bank reconciliation', 'CSV import', '1601-C', '2316 summary', 'SLSP & 2307', 'International VAT/GST', 'Team access', 'Activity log', 'Books lock', 'Email OTP security'] },
      { kind: 'cta', cap: 'Libre: <b>3 clients</b><br>Pro: <b>₱499</b>/buwan', btn: 'Subukan nang libre', secs: 3 },
    ],
  },
  {
    id: 'hype-payroll', title: 'Hype — Payroll sa isang click', w: 1080, h: 1920, silent: true, bpm: 112, music: 0.7,
    scenes: [
      { kind: 'hook', cap: 'Payroll day na naman?', secs: 3,
        tiles: [['SSS', 'Contributions', 'Due in 3d'], ['PhilHealth', 'Premiums', 'Due in 3d'], ['Pag-IBIG', 'Savings', 'Due in 5d'], ['1601-C', 'Withholding on wages', 'Due in 2d']] },
      { kind: 'shot', kick: PRO, cap: 'Ilagay ang empleyado<br><b>isang beses lang.</b>', ...M('m-c-payroll', -500, -1700) },
      { kind: 'compare', kick: PRO, cap: 'Isang click:<br><b>buong payroll register.</b>', note: 'Sample: 6 employees, Nov 2026',
        rows: [['Gross pay', '₱193,500.00', 1], ['Contributions + tax', '₱21,928.60', 0.11], ['Net pay', '₱171,571.40', 0.89, 'ready']] },
      { kind: 'chips', cap: 'Kasama na…', secs: 3.8, chips: ['Payslips', 'Employer share', 'Overtime & absences', 'Auto journal entry', '1601-C worksheet', '2316 summary', 'Minimum wage earners'] },
      { kind: 'cta', cap: 'Payroll sa <b>Pro</b><br><b>₱499</b>/buwan', btn: 'Subukan nang libre', secs: 3 },
    ],
  },
  {
    id: 'hype-firm', title: 'Hype — Patakbuhin ang firm, hindi lang ang books', w: 1080, h: 1920, silent: true, bpm: 112, music: 0.7,
    scenes: [
      { kind: 'hook', cap: 'Sino na ang gumagawa<br><b>ng VAT ni Client A?</b>', secs: 3.2,
        tiles: [['Client A', '2550Q preparation', 'Overdue'], ['Client B', 'Bank recon', 'Due today'], ['Client C', 'Payroll', 'Due in 2d'], ['Client D', 'Monthly report', 'Due in 4d']] },
      { kind: 'shot', kick: PRO, cap: 'Work Tracker:<br><b>sino, ano, kailan.</b>', ...M('m-work', -720, -1700) },
      { kind: 'shot', kick: PRO, cap: 'Client Billing:<br><b>SOA na may VAT at EWT.</b>', ...M('m-fees', -520, -1100) },
      { kind: 'shot', kick: PRO, cap: 'Fixed assets:<br><b>depreciation, kusa.</b>', ...M('m-c-assets', -560, -1500) },
      { kind: 'cta', cap: 'Pro: <b>₱499</b>/buwan<br>Firm: <b>₱1,299</b>', btn: 'Subukan nang libre', secs: 3 },
    ],
  },
);

// ---------- The one full ad (2026-12-08): every feature in one voiced reel ----------
ADS.push({
  id: 'kwentako-full', title: 'KwentaKo — lahat sa iisang video (may boses)', w: 1080, h: 1920, bpm: 108, music: 0.42,
  scenes: [
    { kind: 'hook', vo: 'Accountant ka ba o bookkeeper na maraming client? Ilang Excel file pa ang bubuksan mo ngayong deadline?', cap: 'Accountant ka?<br><b>Ilang Excel file pa?</b>',
      files: ['Client A books FINAL.xlsx', 'VAT Q3 final-FINAL2.xlsx', 'Payroll new new.xlsx', 'DelaCruz 2307 (copy).xlsx', 'Depreciation sched v4.xlsx', 'Billing Nov REVISED.xlsx'] },
    { kind: 'hook', vo: 'Ito na ang Kwenta Ko. Isang app para sa buong practice mo.', cap: 'Isang app para sa<br><b>buong practice mo.</b>', big: ['1', 'app', 'lahat ng client'] },
    { kind: 'shot', vo: 'Lahat ng client mo, nasa isang dashboard.', cap: 'Lahat ng client,<br><b>isang dashboard.</b>', ...M('m-dashboard', -180, -1450) },
    { kind: 'shot', vo: 'I-record lang ang sales at gastos. Kusa nang nabubuo ang books, VAT, at withholding tax.', cap: 'I-record ang sales at gastos.<br><b>Kusa ang books at tax.</b>', ...M('m-c-overview', -120, -700) },
    { kind: 'shot', vo: 'Ang financial statements, trial balance, at general ledger, laging updated.', cap: 'FS, trial balance, GL:<br><b>laging updated.</b>', ...M('m-c-reports', -120, -620) },
    { kind: 'shot', vo: 'Eight percent o graduated? Kita agad kung alin ang mas mababa ang tax.', cap: '8% o graduated?<br><b>Kita agad ang mas mababa.</b>', ...M('m-calc-ind', -1400, -2300) },
    { kind: 'shot', vo: 'May worksheet ang bawat B.I.R. form, pati ang D.A.T. files. Kokopyahin mo na lang sa e-B.I.R. Forms.', cap: 'Worksheet ng bawat BIR form,<br><b>pati DAT files.</b>', ...M('m-c-filing', -960, -1900) },
    { kind: 'shot', vo: 'Kita mo ang lahat ng deadline ng lahat ng client, kaya iwas penalty.', cap: 'Lahat ng deadline.<br><b>Iwas penalty.</b>', ...M('m-deadlines', -180, -900) },
    { kind: 'shot', kick: '★ PRO', vo: 'Sa Pro plan, may payroll na kasama ang S.S.S., PhilHealth, Pag-IBIG, at withholding tax.', cap: 'Payroll: SSS, PhilHealth,<br><b>Pag-IBIG at tax, kusa.</b>', ...M('m-c-payroll', -500, -1500) },
    { kind: 'compare', kick: '★ PRO', vo: 'Isang click lang, buo na ang payroll register at payslips. Handa na rin ang sixteen oh one C.', cap: 'Isang click:<br><b>buong payroll register.</b>', note: 'Sample: 6 employees, Nov 2026',
      rows: [['Gross pay', '₱193,500.00', 1], ['Contributions + tax', '₱21,928.60', 0.11], ['Net pay', '₱171,571.40', 0.89, 'ready']] },
    { kind: 'shot', kick: '★ PRO', vo: 'Fixed assets na may awtomatikong depreciation bawat buwan.', cap: 'Fixed assets.<br><b>Auto depreciation.</b>', ...M('m-c-assets', -560, -1450) },
    { kind: 'shot', kick: '★ PRO', vo: 'Work Tracker at month-end checklist, para alam ng buong team kung sino ang gagawa ng ano.', cap: 'Month-end checklist<br><b>para sa buong team.</b>', ...M('m-work', -720, -1600) },
    { kind: 'shot', kick: '★ PRO', vo: 'At Client Billing, para masingil mo ang mga client mo, may VAT at E.W.T. pa.', cap: 'Singilin ang client:<br><b>SOA in seconds.</b>', ...M('m-fees', -520, -1100) },
    { kind: 'shot', vo: 'Nakalimutan ang password? Pindutin lang ang Forgot password.', cap: 'Nakalimutan ang password?<br><b>May Forgot password.</b>', ...M('m-login', 0, -60) },
    { kind: 'shot', vo: 'May six-digit code na ipapadala sa email mo. Kailangan din ito bago mapalitan ang password, kaya ligtas ang account mo.', cap: 'Code sa email.<br><b>Ligtas ang account.</b>', ...M('m-reset', 0, -300) },
    { kind: 'shot', vo: 'Kahit sa phone, dala mo ang buong opisina.', cap: 'Kahit sa phone,<br><b>dala mo ang opisina.</b>', ...M('m-menu', 0, -700) },
    { kind: 'chips', vo: 'May bank reconciliation, C.S.V. import, international tax tools, at marami pa.', cap: 'At marami pa…',
      chips: ['Bank reconciliation', 'CSV import', '1601-C', '2316 summary', 'SLSP & 2307', 'International VAT/GST', 'Team access', 'Activity log', 'Books lock', 'Email OTP security'] },
    { kind: 'cta', vo: 'Kwenta Ko. Libre para sa tatlong client. Ang Pro, four hundred ninety-nine pesos lang kada buwan. Subukan na ngayon sa kwentako dot magia dot P.H.', cap: 'Libre: <b>3 clients</b><br>Pro: <b>₱499</b>/buwan', btn: 'Subukan nang libre' },
  ],
});
// The same ad without voice (captions + music), until there is an ElevenLabs key with text-to-speech permission
ADS.push({ ...ADS.find((a) => a.id === 'kwentako-full'), id: 'kwentako-full-silent', title: 'KwentaKo — lahat sa iisang video (walang boses)', silent: true, bpm: 116, music: 0.75 });
