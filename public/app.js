'use strict';
/* KwentaKo front end — vanilla JS single-page app */
const Q = (s, r = document) => r.querySelector(s);
const QA = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = (n) => (Number(n) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pesoZ = (n) => (Number(n) ? peso(n) : '');
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const YEAR = new Date().getFullYear();
const S = { me: null, clients: [], cid: Number(localStorage.kk_cid) || null, accounts: [], contacts: [], from: `${YEAR}-01-01`, to: today(), year: YEAR, q: Math.floor(new Date().getMonth() / 3) + 1 };
const client = () => S.clients.find((c) => c.id === S.cid);
const has = (f) => S.me.features.includes(f);
const isIntl = () => (client() || {}).region === 'intl';
const cur = () => { const c = client(); return !c || c.currency === 'PHP' ? '₱' : c.currency + ' '; };
const taxName = () => (isIntl() ? client().tax_name : 'VAT');
const taxRate = () => (isIntl() ? client().tax_rate : 12);
const clientTax = (c) => (c.region === 'intl' ? (c.tax_rate > 0 ? `${c.tax_name} ${c.tax_rate}%` : 'No sales tax') : TAXLABEL[c.tax_type]);

async function api(method, url, body) {
  const opt = { method };
  if (method !== 'GET') { opt.headers = { 'Content-Type': 'application/json' }; opt.body = JSON.stringify(body || {}); }
  const r = await fetch(url, opt);
  const data = await r.json().catch(() => ({}));
  if (r.ok) return data;
  if (r.status === 401 && S.me) { try { sessionStorage.kk_expired = '1'; } catch { /* private mode */ } location.reload(); }
  const err = new Error(data.error || 'Request failed');
  if (data.upgrade) { upgradePrompt(data.error); err.shown = true; }
  throw err;
}
// An action whose failure no handler catches still tells the user why it did not happen.
window.addEventListener('unhandledrejection', (e) => { const r = e.reason; if (r && r.message && !r.shown) toast(r.message); });
const qs = (o) => '?' + new URLSearchParams(o).toString();
const C = (p) => `/api/c/${S.cid}${p}`;

/* ---------- inside the KwentaKo iOS app (the Capacitor shell in mobile/) ----------
   App Store rules: the app shows no prices, plans or payment links; plans are bought on the website only.
   An iOS web view also cannot print or download files, so those go through native code. */
const STORE = /KwentaKoApp\//.test(navigator.userAgent);
const storeMsg = (m) => String(m || '').replace('This feature is available on the Pro and Firm plans.', "This feature is not included in your firm's current plan.").replace(/\s*(Delete a client or upgrade|Upgrade)[^.]*\./g, '');
let paintBar = () => {}; // phone app: colours the bar behind the clock and battery (set just below)
if (STORE && window.Capacitor && typeof window.Capacitor.nativePromise === 'function') {
  const nat = (plugin, method, opts) => window.Capacitor.nativePromise(plugin, method, opts || {});
  // the bar behind the clock and battery takes the menu's dark colour in both themes, so its text is always light
  paintBar = () => {
    const c = getComputedStyle(document.documentElement).getPropertyValue('--side-1').trim();
    Promise.resolve().then(() => nat('StatusBar', 'setStyle', { style: 'DARK' })).catch(() => {});
    if (/^#[0-9a-f]{6}$/i.test(c)) Promise.resolve().then(() => nat('StatusBar', 'setBackgroundColor', { color: c })).catch(() => {});
  };
  paintBar();
  // after the keyboard closes iOS can leave the whole page pushed up; put it back
  document.addEventListener('focusout', () => setTimeout(() => { if (!/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || document.body).tagName)) window.scrollTo(0, 0); }, 80));
  // Print buttons open the iOS print sheet (AirPrint, or save / share as PDF); the page's print styles apply
  window.print = () => { nat('KwentaKoPrint', 'print', { name: document.title || 'KwentaKo' }).catch((e) => toast(e.message || 'Printing is not available')).finally(() => window.dispatchEvent(new Event('afterprint'))); };
  // Downloads (CSV, DAT, JSON) are made as blob links; save the file and open the iOS share sheet (Save to Files, Mail, AirDrop)
  const blobs = new Map(), makeUrl = URL.createObjectURL.bind(URL), click = HTMLAnchorElement.prototype.click;
  URL.createObjectURL = (o) => { const u = makeUrl(o); if (o instanceof Blob) blobs.set(u, o); return u; };
  HTMLAnchorElement.prototype.click = function () {
    const blob = this.download && blobs.get(this.href);
    if (!blob) return click.call(this);
    blobs.delete(this.href);
    const name = this.download.replace(/[\\/:*?"<>|]/g, '_');
    new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(blob); })
      .then((data) => nat('Filesystem', 'writeFile', { path: name, data, directory: 'CACHE' }))
      .then((w) => nat('Share', 'share', { title: name, files: [w.uri] }))
      .catch((e) => { if (!/cancel/i.test((e && e.message) || '')) toast('Could not save the file: ' + ((e && e.message) || e)); });
  };
}

/* ---------- ui helpers ---------- */
function toast(msg) { const t = Q('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600); }
function modal(html, wide) { const b = Q('#modalBox'); b.className = 'modal-box' + (wide ? ' wide' : '') + (wide === 'x' ? ' xw' : ''); b.innerHTML = html; Q('#modal').hidden = false; QA('[data-close]', b).forEach((x) => (x.onclick = closeModal)); return b; }
function closeModal() { Q('#modal').hidden = true; document.body.classList.remove('print-modal'); }
Q('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
function upgradePrompt(msg) {
  if (STORE) return modal(`<h2>Not included in your plan</h2><p>${esc(storeMsg(msg))}</p><div class="actions"><button class="btn" data-close>OK</button></div>`);
  modal(`<h2>Upgrade needed</h2><p>${esc(msg)}</p><div class="actions"><button class="btn ghost" data-close>Not now</button><button class="btn" id="goBill">See plans</button></div>`);
  Q('#goBill').onclick = () => { closeModal(); location.hash = '#/billing'; };
}
function fieldHtml(f, v) {
  const cls = f.full ? ' class="full"' : '', req = f.req ? ' required' : '';
  const hint = f.hint ? `<div class="hint">${esc(f.hint)}</div>` : '';
  if (f.type === 'checkbox') return `<label class="check${f.full ? ' full' : ''}"><input type="checkbox" name="${f.k}"${v ? ' checked' : ''}> ${esc(f.label)}</label>`;
  let input;
  if (f.type === 'select') input = `<select name="${f.k}"${req}>${f.options.map(([val, lab]) => `<option value="${esc(val)}"${String(val) === String(v ?? '') ? ' selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea name="${f.k}" rows="${f.rows || 2}">${esc(v)}</textarea>`;
  else if (f.type === 'list') input = `<input name="${f.k}" list="dl_${f.k}" value="${esc(v)}"${req} autocomplete="off"><datalist id="dl_${f.k}">${f.options.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>`;
  else input = `<input name="${f.k}" type="${f.type || 'text'}" value="${esc(v)}"${req}${f.type === 'number' ? ' step="any"' : ''}>`;
  return `<label${cls}>${esc(f.label)}${input}${hint}</label>`;
}
function readForm(form, fields) {
  const v = {};
  for (const f of fields) {
    const el = form.elements[f.k];
    if (!el) continue;
    v[f.k] = f.type === 'checkbox' ? el.checked : f.type === 'number' ? (el.value === '' ? 0 : Number(el.value)) : el.value;
  }
  return v;
}
function openForm({ title, fields, values = {}, submit = 'Save', onSubmit, wide }) {
  const box = modal(`<form><h2>${esc(title)}</h2><div class="grid">${fields.map((f) => fieldHtml(f, values[f.k] ?? f.def)).join('')}</div>
    <div class="err"></div><div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">${esc(submit)}</button></div></form>`, wide);
  const form = Q('form', box);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = Q('button.btn:not(.ghost)', form); btn.disabled = true;
    try { await onSubmit(readForm(form, fields)); closeModal(); } catch (err) { Q('.err', form).textContent = err.message; }
    btn.disabled = false;
  };
  return form;
}
function table(cols, rows, opts = {}) {
  if (!rows.length) return `<div class="tw"><div class="empty">${esc(opts.empty || 'Nothing here yet.')}</div></div>`;
  const body = rows.map((r) => `<tr${r._cls ? ` class="${r._cls}"` : ''}>${cols.map((c) => `<td${c.n ? ' class="n"' : ''}>${c.f(r)}</td>`).join('')}</tr>`).join('');
  return `<div class="tw"><table><thead><tr>${cols.map((c) => `<th${c.n ? ' class="n"' : ''}>${esc(c.t)}</th>`).join('')}</tr></thead><tbody>${body}${opts.foot || ''}</tbody></table></div>`;
}
function exportCsv(name) {
  if (!has('export')) return upgradePrompt('CSV export is available on the Pro and Firm plans.');
  const t = Q('#main table'); if (!t) return toast('Nothing to export');
  const csv = QA('tr', t).map((tr) => QA('th,td', tr).map((td) => {
    let x = td.innerText.trim(); if (td.classList.contains('n')) x = x.replace(/,/g, '');
    if (x.length > 1 && /^[=+\-@\t\r]/.test(x) && !/^[-+]?\d+(\.\d+)?%?$/.test(x)) x = "'" + x; // Excel must not run a cell as a formula
    return '"' + x.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `${name}.csv`; a.click(); URL.revokeObjectURL(a.href);
}
const tools = (name) => `<button class="btn ghost small" onclick="window.print()">Print</button><button class="btn ghost small" onclick="exportCsv('${name}')">Export CSV</button>`;
const rangeBar = () => `<input type="date" id="rFrom" value="${S.from}"><span class="muted">to</span><input type="date" id="rTo" value="${S.to}">`;
function bindRange(cb) { for (const [id, k] of [['#rFrom', 'from'], ['#rTo', 'to']]) { const el = Q(id); if (el) el.onchange = () => { if (el.value) { S[k] = el.value; cb(); } }; } }
const quarterBar = () => `<select id="qYear">${[YEAR - 2, YEAR - 1, YEAR, YEAR + 1].map((y) => `<option${y === S.year ? ' selected' : ''}>${y}</option>`).join('')}</select>
  <select id="qQ">${[1, 2, 3, 4].map((q) => `<option value="${q}"${q === S.q ? ' selected' : ''}>Quarter ${q}</option>`).join('')}</select>`;
function bindQuarter(cb) { const y = Q('#qYear'), q = Q('#qQ'); if (y) y.onchange = () => { S.year = Number(y.value); cb(); }; if (q) q.onchange = () => { S.q = Number(q.value); cb(); }; }
const page = (title, right, body) => { Q('#main').innerHTML = `<div class="page-head"><h1>${esc(title)}${PRO_PAGES.has(location.hash.replace('#/', '')) ? proTag(true) : ''}</h1><div class="bar">${right || ''}</div></div>${body}`; };
const atcList = () => (S.ebir && S.ebir.atc.length ? [{ code: '', rate: 0, desc: 'No withholding' }].concat(S.ebir.atc) : Tax.ATC);
const acctOpts = (filter) => S.accounts.filter((a) => a.active && (!filter || filter(a))).map((a) => [a.id, `${a.code} - ${a.name}`]);
const cashOpts = () => acctOpts((a) => a.subtype === 'cash');
const names = (kind) => S.contacts.filter((k) => k.kind === kind).map((k) => k.name);
async function loadClientData() { [S.accounts, S.contacts] = await Promise.all([api('GET', C('/accounts')), api('GET', C('/contacts'))]); }

/* ---------- auth ---------- */
let authMode = 'register', mailOn = false;
// modes: register, login, forgot (email a code), reset (code + new password)
function setAuthMode(m, note) {
  authMode = m;
  const pw = Q('#authForm [name=password]'), otp = Q('#authForm [name=otp]');
  Q('#regOnly').hidden = m !== 'register';
  Q('#authTitle').textContent = { register: 'Create your free account', login: 'Sign in to KwentaKo', forgot: 'Forgot your password?', reset: 'Set a new password' }[m];
  Q('#authBtn').textContent = { register: 'Create account', login: 'Sign in', forgot: 'Email me a code', reset: 'Save new password and sign in' }[m];
  Q('#authSwitch').textContent = m === 'register' ? 'Already have an account? Sign in' : m === 'login' ? 'New here? Create a free account' : 'Back to sign in';
  Q('#pwRow').hidden = pw.disabled = m === 'forgot';
  Q('#otpRow').hidden = otp.disabled = m !== 'reset';
  Q('#pwLabel').textContent = m === 'reset' ? 'New password (8+ characters)' : 'Password';
  pw.autocomplete = m === 'login' ? 'current-password' : 'new-password';
  if (m === 'reset') { pw.value = ''; otp.value = ''; }
  Q('#forgotP').hidden = !(m === 'login' && mailOn);
  Q('#authNote').hidden = !note; Q('#authNote').textContent = note || '';
  Q('#authErr').textContent = '';
}
Q('#forgotLink').onclick = (e) => { e.preventDefault(); setAuthMode('forgot', 'Enter the email you sign in with. We will email you a 6-digit code to set a new password.'); Q('#authForm [name=email]').focus(); };
QA('[data-auth]').forEach((b) => (b.onclick = () => { setAuthMode(b.dataset.auth); Q('#authForm input:not([hidden])').focus(); Q('#authForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); }));
Q('#authSwitch').onclick = (e) => { e.preventDefault(); setAuthMode(authMode === 'login' ? 'register' : 'login'); };
// "I am human" check (Cloudflare Turnstile): shown only when the server has it switched on
let captchaId = null;
async function setupCaptcha() {
  let site = ''; try { const r = await api('GET', '/api/captcha'); site = r.site_key; mailOn = !!r.mail; } catch { /* older server: no check */ }
  Q('#forgotP').hidden = !(authMode === 'login' && mailOn);
  if (!site) return;
  const box = Q('#captchaBox'); box.hidden = false;
  try {
    if (!window.turnstile) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    captchaId = window.turnstile.render(box, { sitekey: site, theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light' });
  } catch { box.textContent = 'The "I am human" check could not load. Check your internet connection, then reload the page.'; captchaId = -1; }
}
Q('#authForm').onsubmit = async (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  if (captchaId !== null) {
    v.captcha = captchaId === -1 ? '' : window.turnstile.getResponse(captchaId) || '';
    if (!v.captcha) { Q('#authErr').textContent = 'Please complete the "I am human" check first.'; return; }
  }
  const again = () => { if (captchaId !== null && captchaId !== -1) window.turnstile.reset(captchaId); }; // each check works once
  try {
    if (authMode === 'forgot') {
      await api('POST', '/api/password/forgot', { email: v.email, captcha: v.captcha }); again();
      return setAuthMode('reset', `If ${v.email} has a KwentaKo account, a 6-digit code is on its way to it. It expires in 10 minutes. Check your spam folder too. No email after 2 minutes? Check that this is exactly the email you sign in with, then click Back to sign in and try again.`);
    }
    if (authMode === 'reset') { await api('POST', '/api/password/reset', v); location.hash = '#/dashboard'; await boot(); return toast('Password changed. You are signed in.'); }
    await api('POST', authMode === 'register' ? '/api/register' : '/api/login', v); location.hash = '#/dashboard'; await boot();
  }
  catch (err) { Q('#authErr').textContent = err.message; again(); }
};

/* ---------- shell ---------- */
const NAV = [
  ['Firm', [['dashboard', 'Dashboard'], ['clients', 'Clients'], ['calc', 'BIR Calculators'], ['intl', 'International'], ['deadlines', 'Deadlines'], ['work', 'Work Tracker'], ['fees', 'Client Billing'], ['billing', 'Plan & Billing'], ['team', 'Team'], ['profile', 'My Profile'], ['activity', 'Activity Log'], ['help', 'Help']]],
  ['Client books', [['c/overview', 'Overview'], ['c/sales', 'Sales'], ['c/purchases', 'Purchases & Expenses'], ['c/journal', 'Journal & Books'], ['c/reports', 'Financial Reports'], ['c/recon', 'Bank Reconciliation'], ['c/payroll', 'Payroll'], ['c/assets', 'Fixed Assets'], ['c/tax', 'BIR Tax'], ['c/filing', 'Filing Center'], ['c/compliance', 'Compliance'], ['c/accounts', 'Chart of Accounts'], ['c/contacts', 'Customers & Suppliers']]],
];
const ICONS = {
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 20.5a8 8 0 0 1 16 0"/>',
  leads: '<path d="M3 5h18l-7 8.5V20l-4-2v-4.5z"/>',
  dashboard: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  clients: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>',
  intl: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
  deadlines: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  billing: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/>',
  team: '<circle cx="10" cy="8" r="3.5"/><path d="M3 20a7 7 0 0 1 14 0M19 8v6M16 11h6"/>',
  'c/overview': '<path d="M4 20V10M10 20V4M16 20v-8M21 20H3"/>',
  'c/sales': '<circle cx="12" cy="12" r="9"/><path d="M9 15l6-6M10 9h5v5"/>',
  'c/purchases': '<path d="M3.5 5h2l2.2 10h9.6l2-7H7"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="16.5" cy="19" r="1.4"/>',
  'c/journal': '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21a2 2 0 0 1 2-2h13v2H6"/><path d="M9 8h6"/>',
  'c/reports': '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
  'c/tax': '<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
  'c/filing': '<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>',
  activity: '<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="9"/>',
  'c/recon': '<path d="M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  'c/compliance': '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>',
  'c/accounts': '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  'c/contacts': '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16a3.4 3.4 0 0 1 6.4 0M15 10h3M15 14h3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 1 1 3.6 2.3c-.8.5-1.2 1-1.2 1.9M12 17h.01"/>',
  owner: '<path d="M12 3 5 6v5.5c0 4.4 3 7.6 7 9.5 4-1.9 7-5.1 7-9.5V6z"/>',
  work: '<rect x="4" y="4" width="16" height="17" rx="2.5"/><path d="M9 3h6v3H9zM8 11l2 2 4-4M8 17h8"/>',
  fees: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  'c/payroll': '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><rect x="15" y="9" width="6.5" height="9" rx="1.2"/><path d="M17 12h2.5M17 15h2.5"/>',
  'c/assets': '<path d="M3 21h18M5 21V9l7-5 7 5v12"/><path d="M9 21v-6h6v6"/>',
};
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const KI = {
  camera: '<path d="M4 8h3l1.5-2.5h7L17 8h3a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 4 8z"/><circle cx="12" cy="13" r="3.4"/>',
  cash: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>', in: '<path d="M12 19V5M6 11l6-6 6 6"/>', out: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  sales: '<path d="M4 20V10M10 20V4M16 20v-8M21 20H3"/>', profit: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>', alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
};
// The small PRO tag marks the Pro tools in the menu and on their pages.
const PRO_PAGES = new Set(['c/payroll', 'c/assets', 'work', 'fees', 'c/recon']);
const proTag = (big) => `<span class="pro-tag${big ? ' big' : ''}" title="Pro feature">${svg(KI.star)}PRO</span>`;
const kpi = (label, value, ic, tone = 'g') => `<div class="kpi t-${tone}"><div class="ki">${svg(ic.startsWith('<') ? ic : KI[ic])}</div><div><div class="l">${label}</div><div class="v">${value}</div></div></div>`;
const initials = (name) => String(name || '?').split(/\s+/).filter((w) => /[a-z0-9]/i.test(w[0])).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const short = (n) => { const a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : a >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : a >= 1e3 ? Math.round(n / 1e3) + 'K' : String(Math.round(n)); };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const datebox = (d, plain) => `<div class="datebox${!plain && d < today() ? ' late' : ''}"><b>${Number(d.slice(8))}</b><small>${MON[Number(d.slice(5, 7)) - 1]}</small></div>`;
function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.kk_theme = t; } catch { /* private mode */ } paintBar(); }
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[k] || ''}</svg>`;
function shell() {
  const curHash = location.hash.replace('#/', '') || 'dashboard';
  const nav = NAV.map(([g, items]) => [g, STORE ? items.filter(([h]) => h !== 'billing') : items]).concat(S.me.user.is_owner ? [['Platform', [['owner', 'Owner Console'], ['leads', 'Leads']]]] : []);
  const p = S.me, lim = p.limits;
  const meter = (used, max) => (max ? `<div class="meter"><i style="width:${Math.min(100, (used / max) * 100)}%"></i></div>` : '');
  const dark = document.documentElement.dataset.theme === 'dark';
  Q('#side').innerHTML = `<div class="brand"><img src="/logo.svg" alt=""><span>Kwenta<b>Ko</b></span><button class="side-x m-only" id="sideX" aria-label="Close menu">${svg('<path d="M6 6l12 12M18 6 6 18"/>')}</button></div>` +
    nav.map(([g, items]) => `<div class="grp">${g}</div>` + items.map(([h, l]) => `<a href="#/${h}"${h === curHash ? ' class="on"' : ''}>${icon(h)}<span class="nl">${h === 'c/tax' && isIntl() ? 'Tax' : l}</span>${PRO_PAGES.has(h) ? '<span class="pro-tag mini" title="Pro feature">PRO</span>' : ''}</a>`).join('')).join('') +
    `<div class="foot"><span class="planpill">${esc(p.firm.plan_name)} plan</span>
      <div style="margin-top:8px">${p.usage.clients}${lim.clients ? ' of ' + lim.clients : ''} clients</div>${meter(p.usage.clients, lim.clients)}
      ${lim.tx ? `<div style="margin-top:6px">${p.usage.tx} of ${lim.tx} transactions this month</div>${meter(p.usage.tx, lim.tx)}` : ''}
      ${p.firm.plan === 'free' ? '<a class="up" href="#/billing">Upgrade</a>' : ''}</div>
    <div class="side-acts m-only"><button id="mTheme">${svg(dark ? KI.sun : KI.moon)}${dark ? 'Light mode' : 'Dark mode'}</button><button id="mOut">${svg('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/>')}Sign out</button></div>`;
  Q('#top').innerHTML = `<button class="icon-btn m-only" id="navBtn" aria-label="Open menu">${svg('<path d="M4 7h16M4 12h16M4 17h16"/>')}</button><span class="muted">Client</span><select id="clientSel">${S.clients.length ? '' : '<option>No clients yet</option>'}${S.clients.map((c) => `<option value="${c.id}"${c.id === S.cid ? ' selected' : ''}>${esc(c.name)}${c.region === 'intl' ? ' (' + esc(c.currency) + ')' : ''}</option>`).join('')}</select>
    <span class="sp"></span>${p.firm.plan === 'free' ? `<a class="up-m" href="#/billing">${svg(KI.star)}Upgrade</a>` : ''}<a class="who" href="#/profile" title="My profile"><span><b>${esc(p.user.name)}</b><small>${esc(p.firm.name)}</small></span><div class="avatar">${esc(initials(p.user.name))}</div></a><button class="icon-btn" id="theme" title="Switch between light and dark" aria-label="Switch between light and dark">${svg(document.documentElement.dataset.theme === 'dark' ? KI.sun : KI.moon)}</button><button class="btn ghost small" id="logout">Sign out</button>`;
  Q('#theme').onclick = () => { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); shell(); };
  Q('#clientSel').onchange = (e) => { S.cid = Number(e.target.value); localStorage.kk_cid = S.cid; if (!location.hash.startsWith('#/c/')) location.hash = '#/c/overview'; else render(); };
  const signOut = async () => { await api('POST', '/api/logout'); location.hash = ''; location.reload(); };
  Q('#logout').onclick = signOut; Q('#mOut').onclick = signOut;
  Q('#mTheme').onclick = () => { setTheme(dark ? 'light' : 'dark'); shell(); };
  // phones: bottom bar with the most used pages; "Menu" opens the full grouped menu
  const BN = [['dashboard', 'Home'], ['clients', 'Clients'], ['c/sales', 'Sales'], ['deadlines', 'Deadlines']];
  Q('#bnav').innerHTML = BN.map(([h, l]) => `<a href="#/${h}"${h === curHash ? ' class="on"' : ''}>${icon(h)}<span>${l}</span></a>`).join('') +
    `<button id="bnMenu"${BN.some(([h]) => h === curHash) ? '' : ' class="on"'}>${svg('<path d="M4 7h16M4 12h16M4 17h16"/>')}<span>Menu</span></button>`;
  const openNav = () => { document.body.classList.add('nav-open'); const on = Q('#side a.on'); if (on) on.scrollIntoView({ block: 'center' }); };
  const bnOn = Q('#bnav a.on'); if (bnOn) bnOn.onclick = () => Q('#main').scrollTo({ top: 0, behavior: 'smooth' }); // tapping the page you are on goes back to its top
  Q('#navBtn').onclick = openNav; Q('#bnMenu').onclick = openNav; Q('#sideX').onclick = closeNav;
}
function closeNav() { document.body.classList.remove('nav-open'); }
Q('#scrim').onclick = closeNav;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNav(); });
async function refreshMe() { S.me = await api('GET', '/api/me'); S.ebir = await api('GET', '/api/ebir').catch(() => null); S.clients = await api('GET', '/api/clients'); if (!client()) { S.cid = S.clients[0] ? S.clients[0].id : null; if (S.cid) localStorage.kk_cid = S.cid; } }
async function boot() {
  let expired = false; try { expired = sessionStorage.kk_expired === '1'; delete sessionStorage.kk_expired; } catch { /* private mode */ }
  try { await refreshMe(); } catch { S.me = null; }
  Q('#landing').hidden = !!S.me; Q('#app').hidden = !S.me;
  document.documentElement.classList.toggle('lock', STORE || !!S.me); // signed in: the bars stay put and only the page between them scrolls (styles.css)
  if (S.me) return render();
  if (!setupCaptcha.started) { setupCaptcha.started = true; setupCaptcha(); }
  // signed out in the middle of work: show the sign-in form, not the sign-up form
  setAuthMode(expired ? 'login' : 'register');
  if (expired) Q('#authErr').textContent = 'Your session has ended. Please sign in again.';
}
const VIEWS = {};
async function render() {
  closeNav();
  if (!S.me) return;
  const key = location.hash.replace('#/', '') || 'dashboard';
  if (render.last !== key) { Q('#main').scrollTop = 0; render.last = key; }
  shell();
  const view = VIEWS[key] || VIEWS.dashboard;
  try {
    if (key.startsWith('c/')) {
      if (!S.cid) return page('No client selected', '', `<div class="card empty">Add your first client to start recording. <p><a class="btn" href="#/clients">Go to Clients</a></p></div>`);
      await loadClientData();
    }
    await view();
  } catch (err) { Q('#main').innerHTML = `<div class="card"><h2>Something went wrong</h2><p class="muted">${esc(err.message)}</p></div>`; }
}
window.addEventListener('hashchange', render);

/* ---------- firm: dashboard, clients, deadlines ---------- */
const dueTag = (d, status) => {
  if (status === 'filed') return '<span class="pill">Filed</span>';
  const days = Math.ceil((new Date(d) - new Date(today())) / 864e5);
  return days < 0 ? `<span class="pill red">Overdue ${-days}d</span>` : days <= 7 ? `<span class="pill amber">Due in ${days}d</span>` : `<span class="pill gray">In ${days}d</span>`;
};
VIEWS.dashboard = async () => {
  const d = await api('GET', '/api/deadlines'), t = today(), me = S.me;
  const overdue = d.filter((f) => f.due_date < t).length;
  const week = d.filter((f) => f.due_date >= t && (new Date(f.due_date) - new Date(t)) / 864e5 <= 7).length;
  const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const next = {}; for (const f of d) if (!next[f.client_id]) next[f.client_id] = f;
  const dl = d.slice(0, 7).map((f) => `<div class="rowitem">${datebox(f.due_date)}<div class="grow"><b>${esc(f.form)} <span style="display:inline;font-weight:500">· ${esc(f.period)}</span></b><span>${esc(f.client)} · ${esc(f.descr)}</span></div>${dueTag(f.due_date)}</div>`).join('');
  const cl = S.clients.slice(0, 7).map((c) => `<div class="rowitem"><div class="avatar sq">${esc(initials(c.name))}</div><div class="grow"><b>${esc(c.name)}</b><span>${esc(clientTax(c))}${c.region === 'intl' ? ' · ' + esc(c.currency) : next[c.id] ? ' · next: ' + esc(next[c.id].form) + ' on ' + esc(next[c.id].due_date) : ''}</span></div><button class="btn ghost small" data-open="${c.id}">Open</button></div>`).join('');
  Q('#main').innerHTML = `<div class="banner"><h1>${greet}, ${esc(me.user.name.split(' ')[0])}</h1>
      <p>${new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · ${esc(me.firm.name)}</p>
      <div class="bar"><a class="btn light" href="#/clients">Add client</a><a class="btn glass" href="#/c/sales">Record a sale</a><a class="btn glass" href="#/c/filing">Filing Center</a><a class="btn glass" href="#/calc">BIR calculators</a></div></div>
    <div class="kpis">${kpi('Clients', S.clients.length + (me.limits.clients ? ` <small>of ${me.limits.clients}</small>` : ''), ICONS.clients)}${kpi('Overdue filings', overdue, 'alert', overdue ? 'r' : 'g')}${kpi('Due within 7 days', week, 'clock', 'a')}${kpi('Plan', esc(me.firm.plan_name), 'star', 'v')}</div>
    ${S.clients.length ? '' : `<div class="info">New here? Add a client, or load a sample client with a year of transactions to explore. <button class="btn small" id="demo">Load sample client</button></div>`}
    <div class="cols"><div class="card"><div class="card-head"><h3>Upcoming BIR deadlines</h3><a href="#/deadlines">View all</a></div>${dl ? `<div class="rowlist">${dl}</div>` : '<div class="empty">No pending deadlines in the next 60 days.</div>'}</div>
      <div class="card"><div class="card-head"><h3>Your clients</h3><a href="#/clients">Manage</a></div>${cl ? `<div class="rowlist">${cl}</div>` : '<div class="empty">No clients yet.</div>'}</div></div>`;
  const b = Q('#demo'); if (b) b.onclick = loadDemo;
  QA('[data-open]').forEach((x) => (x.onclick = () => { S.cid = Number(x.dataset.open); localStorage.kk_cid = S.cid; location.hash = '#/c/overview'; }));
};
async function loadDemo() { const r = await api('POST', '/api/demo'); S.cid = r.id; localStorage.kk_cid = r.id; await refreshMe(); location.hash = '#/c/overview'; toast('Sample client loaded'); }
VIEWS.deadlines = async () => {
  const d = await api('GET', '/api/deadlines');
  page('Deadlines — all clients', tools('deadlines'),
    table([{ t: 'Due', f: (r) => esc(r.due_date) }, { t: 'Status', f: (r) => dueTag(r.due_date) }, { t: 'Client', f: (r) => esc(r.client) }, { t: 'Form', f: (r) => `<b>${esc(r.form)}</b>` }, { t: 'Period', f: (r) => esc(r.period) }, { t: 'Description', f: (r) => esc(r.descr) }],
      d, { empty: 'No pending deadlines in the next 60 days.' }) +
    `<p class="muted">Deadlines follow the regular BIR calendar for manual / eBIRForms filers and are generated from each client's tax profile. Dates falling on weekends or holidays move to the next working day. To mark a return as filed, open the client's Compliance page.</p>`);
};
const CLIENT_FIELDS = [
  { k: 'name', label: 'Registered name', req: true, full: true }, { k: 'trade_name', label: 'Trade name' }, { k: 'tin', label: 'TIN' },
  { k: 'rdo', label: 'RDO code' }, { k: 'contact', label: 'Contact person / number' }, { k: 'address', label: 'Registered address', full: true },
  { k: 'entity_type', label: 'Taxpayer type', type: 'select', options: [['individual', 'Individual (sole proprietor / professional)'], ['corporation', 'Corporation'], ['partnership', 'Partnership']] },
  { k: 'tax_type', label: 'Business tax', type: 'select', options: [['nonvat', 'Non-VAT (3% percentage tax)'], ['vat', 'VAT-registered (12%)'], ['8pct', '8% income tax option (individuals)']] },
  { k: 'deduction', label: 'Deduction method', type: 'select', options: [['itemized', 'Itemized deductions'], ['osd', 'Optional Standard Deduction (40%)']] },
  { k: 'apply_mcit', label: 'Corporation subject to MCIT (4th year onward)', type: 'checkbox' },
  { k: 'has_employees', label: 'Has employees (1601-C, 1604-C)', type: 'checkbox' }, { k: 'withholds_ewt', label: 'Withholds EWT (0619-E, 1601-EQ)', type: 'checkbox' },
  { k: 'notes', label: 'Notes', type: 'textarea', full: true },
];
const TAXLABEL = { vat: 'VAT', nonvat: 'Non-VAT', '8pct': '8% option' };
const INTL_FIELDS = [
  { k: 'name', label: 'Registered name', req: true, full: true }, { k: 'trade_name', label: 'Trade name' }, { k: 'tin', label: 'Tax ID / registration no.' },
  { k: 'country', label: 'Country', type: 'select', options: Tax.COUNTRIES.filter((c) => c.name !== 'Philippines').map((c) => [c.name, c.name]) }, { k: 'currency', label: 'Books currency (3-letter code)' },
  { k: 'tax_name', label: 'Sales tax name (VAT, GST...)' }, { k: 'tax_rate', label: 'Sales tax rate (%)', type: 'number', hint: 'Use 0 if the business does not charge sales tax.' },
  { k: 'entity_type', label: 'Business type', type: 'select', options: [['corporation', 'Company'], ['individual', 'Sole proprietor / individual'], ['partnership', 'Partnership']] }, { k: 'contact', label: 'Contact person / number' },
  { k: 'address', label: 'Address', full: true }, { k: 'notes', label: 'Notes', type: 'textarea', full: true },
];
function intlClientForm(title, values, onSubmit) {
  const form = openForm({ title, fields: INTL_FIELDS, values: values || { country: 'Singapore', currency: 'SGD', tax_name: 'GST', tax_rate: 9, entity_type: 'corporation' }, onSubmit });
  form.country.onchange = () => { const c = Tax.COUNTRIES.find((x) => x.name === form.country.value); if (c) { form.currency.value = c.currency; form.tax_name.value = c.tax; form.tax_rate.value = c.rate; } };
  Q('.grid', form).insertAdjacentHTML('beforebegin', '<div class="info">International clients keep books in their own currency and sales tax rate. Philippine BIR forms and deadlines do not apply to them.</div>');
}
VIEWS.clients = async () => {
  page('Clients', `<button class="btn ghost" id="demo">Load sample client</button><button class="btn ghost" id="addIntl">Add international client</button><button class="btn" id="add">Add client</button>`,
    table([{ t: 'Client', f: (r) => `<b>${esc(r.name)}</b>${r.trade_name ? `<div class="muted">${esc(r.trade_name)}</div>` : ''}` }, { t: 'TIN', f: (r) => esc(r.tin) }, { t: 'RDO', f: (r) => esc(r.rdo) },
      { t: 'Type', f: (r) => esc(r.entity_type) + (r.region === 'intl' ? ` <span class="pill blue">${esc(r.country || 'International')} · ${esc(r.currency)}</span>` : '') }, { t: 'Tax', f: (r) => `<span class="pill">${esc(clientTax(r))}</span>` },
      { t: '', f: (r) => `<button class="btn ghost small" data-open="${r.id}">Open books</button> <button class="btn ghost small" data-edit="${r.id}">Edit</button> <button class="btn danger small" data-del="${r.id}">Delete</button>` }],
      S.clients, { empty: 'No clients yet. Add your first client to start their books.' }));
  const save = (id, region) => async (v) => { v.region = region; if (id) await api('PUT', `/api/c/${id}`, v); else { const r = await api('POST', '/api/clients', v); S.cid = r.id; localStorage.kk_cid = r.id; } await refreshMe(); render(); toast('Client saved'); };
  Q('#add').onclick = () => openForm({ title: 'New client', fields: CLIENT_FIELDS, onSubmit: save(null, 'ph') });
  Q('#addIntl').onclick = () => intlClientForm('New international client', null, save(null, 'intl'));
  Q('#demo').onclick = loadDemo;
  QA('[data-edit]').forEach((b) => (b.onclick = () => {
    const c = S.clients.find((x) => x.id == b.dataset.edit);
    if (c.region === 'intl') intlClientForm('Edit client', c, save(c.id, 'intl')); else openForm({ title: 'Edit client', fields: CLIENT_FIELDS, values: c, onSubmit: save(c.id, 'ph') });
  }));
  QA('[data-open]').forEach((b) => (b.onclick = () => { S.cid = Number(b.dataset.open); localStorage.kk_cid = S.cid; location.hash = '#/c/overview'; }));
  QA('[data-del]').forEach((b) => (b.onclick = async () => {
    const c = S.clients.find((x) => x.id == b.dataset.del);
    if (!confirm(`Delete ${c.name} and ALL of its books, transactions and filings? This cannot be undone.`)) return;
    try { await api('DELETE', `/api/clients/${c.id}`); await refreshMe(); render(); } catch (e) { toast(e.message); }
  }));
};

/* ---------- client: overview ---------- */
VIEWS['c/overview'] = async () => {
  const o = await api('GET', C('/overview')), c = client(), t = o.totals, cu = cur();
  const max = Math.max(1, ...o.months.flatMap((m) => [m.income, m.expense])), top = Math.max(1, ...o.topExpenses.map((x) => x.amount));
  const margin = t.revenue ? Math.round((t.net / t.revenue) * 100) : 0;
  Q('#main').innerHTML = `<div class="page-head"><div style="display:flex;gap:14px;align-items:center"><div class="avatar lg">${esc(initials(c.name))}</div><div><h1>${esc(c.name)}</h1>
      <div class="bar" style="margin-top:6px;gap:6px"><span class="pill">${esc(clientTax(c))}</span><span class="pill gray">${esc(c.entity_type)}</span>${c.region === 'intl' ? `<span class="pill blue">${esc(c.country || 'International')} · ${esc(c.currency)}</span>` : ''}<span class="muted">${esc(c.tin || 'No tax ID')}${c.rdo ? ' · RDO ' + esc(c.rdo) : ''}</span></div></div></div>
      <div class="bar"><a class="btn ghost" href="#/c/purchases">Record expense</a><a class="btn" href="#/c/sales">Record sale</a></div></div>
    <div class="kpis">${kpi('Cash and bank', cu + peso(o.cash), 'cash')}${kpi('Receivables', cu + peso(o.ar), 'in', 'b')}${kpi('Payables', cu + peso(o.ap), 'out', 'a')}${kpi('Revenue ' + o.year, cu + peso(t.revenue), 'sales', 'v')}${kpi(`Net income · ${margin}%`, cu + peso(t.net), 'profit', t.net < 0 ? 'r' : 'g')}</div>
    <div class="split"><div class="card"><div class="card-head"><h3>Income vs expenses, ${o.year}</h3><div class="legend"><span><i style="background:#19c592"></i>Income</span><span><i style="background:#f3b13c"></i>Expenses</span></div></div>
        <div class="chartbox"><div class="ya"><span>${short(max)}</span><span>${short(max / 2)}</span><span>0</span></div>
        <div class="chart">${o.months.map((m, i) => `<div class="m" title="${MON[i]}: income ${peso(m.income)}, expenses ${peso(m.expense)}"><div class="bars"><div class="b i" style="height:${(m.income / max) * 100}%"></div><div class="b e" style="height:${(m.expense / max) * 100}%"></div></div>${MON[i][0]}</div>`).join('')}</div></div></div>
      <div class="card"><div class="card-head"><h3>Top expenses</h3><a href="#/c/reports">Income statement</a></div>${o.topExpenses.length ? `<div class="rowlist">${o.topExpenses.map((x) => `<div class="rowitem"><div class="grow"><div style="display:flex;justify-content:space-between;gap:10px"><b>${esc(x.name)}</b><span class="amt" style="color:var(--ink)">${peso(x.amount)}</span></div><div class="hbar"><i style="width:${(x.amount / top) * 100}%"></i></div></div></div>`).join('')}</div>` : '<div class="empty">No expenses recorded yet.</div>'}</div></div>
    <div class="cols"><div class="card"><div class="card-head"><h3>Recent transactions</h3><a href="#/c/journal">All entries</a></div>${o.recent.length ? `<div class="rowlist">${o.recent.map((x) => `<div class="rowitem">${datebox(x.date, true)}<div class="grow"><b>${esc(x.description || x.kind)}</b><span>${x.kind}${x.ref ? ' · ' + esc(x.ref) : ''}</span></div><span class="amt" style="color:${x.kind === 'Sale' ? 'var(--brand)' : 'var(--ink)'}">${x.kind === 'Sale' ? '+' : '−'}${peso(x.amt)}</span></div>`).join('')}</div>` : '<div class="empty">Nothing recorded yet. Start with a sale or an expense.</div>'}</div>
      <div class="card"${c.region === 'intl' ? ' hidden' : ''}><div class="card-head"><h3>Next filings</h3><a href="#/c/filing">Filing Center</a></div>${o.filings.length ? `<div class="rowlist">${o.filings.map((f) => `<div class="rowitem">${datebox(f.due_date)}<div class="grow"><b>${esc(f.form)}</b><span>${esc(f.period)} · ${esc(f.descr)}</span></div>${dueTag(f.due_date)}</div>`).join('')}</div>` : '<div class="empty">No filings due in the next 45 days.</div>'}</div></div>`;
};

/* ---------- client: sales & purchases ---------- */
const vatSale = () => [['vatable', isIntl() ? `Taxable (${taxRate()}% ${taxName()})` : 'VATable (12%)'], ['zero', 'Zero-rated'], ['exempt', isIntl() ? 'Exempt' : 'VAT-exempt']];
function payForm(kind, doc) {
  openForm({ title: kind === 'sale' ? 'Record collection' : 'Record payment', submit: 'Post',
    fields: [{ k: 'date', label: 'Date', type: 'date', def: today(), req: true }, { k: 'amount', label: 'Amount', type: 'number', def: doc.balance, req: true },
      { k: 'cash_account_id', label: kind === 'sale' ? 'Deposit to' : 'Paid from', type: 'select', options: cashOpts() }, { k: 'ref', label: 'Reference no.' }],
    onSubmit: async (v) => { await api('POST', C('/payments'), Object.assign(v, { kind, doc_id: doc.id })); render(); toast('Posted'); } });
}
VIEWS['c/sales'] = async () => {
  const rows = await api('GET', C('/sales') + qs({ from: S.from, to: S.to })), c = client(), isVat = c.tax_type === 'vat';
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  page('Sales', rangeBar() + tools('sales') + `<button class="btn ghost small" id="imp">Import CSV</button><button class="btn" id="add">New sale</button>`,
    table([{ t: 'Date', f: (r) => esc(r.date) }, { t: 'Invoice', f: (r) => esc(r.invoice_no) }, { t: 'Customer', f: (r) => esc(r.contact || '-') }, { t: 'Description', f: (r) => esc(r.description) },
      { t: 'Net', n: 1, f: (r) => peso(r.net) }, { t: taxName(), n: 1, f: (r) => pesoZ(r.vat) }, { t: 'Gross', n: 1, f: (r) => peso(r.gross) }, { t: isIntl() ? 'Withheld' : 'CWT', n: 1, f: (r) => pesoZ(r.cwt) }, { t: 'Balance', n: 1, f: (r) => pesoZ(r.balance) },
      { t: '', f: (r) => `<span class="noprint">${r.balance > 0 ? `<button class="btn ghost small" data-pay="${r.id}">Collect</button> ` : ''}<button class="btn danger small" data-del="${r.id}">Delete</button></span>` }],
      rows, { empty: 'No sales in this period.', foot: `<tr class="total"><td colspan="4">Total</td><td class="n">${peso(sum('net'))}</td><td class="n">${peso(sum('vat'))}</td><td class="n">${peso(sum('gross'))}</td><td class="n">${peso(sum('cwt'))}</td><td class="n">${peso(sum('balance'))}</td><td></td></tr>` }));
  bindRange(render);
  Q('#imp').onclick = () => importDialog('sales');
  Q('#add').onclick = () => openForm({ title: 'New sale', submit: 'Post sale', fields: [
    { k: 'date', label: 'Date', type: 'date', def: today(), req: true }, { k: 'invoice_no', label: 'Invoice no.' },
    { k: 'contact_name', label: 'Customer', type: 'list', options: names('customer') }, { k: 'contact_tin', label: 'Customer TIN (if new)' },
    { k: 'description', label: 'Description', full: true },
    { k: 'account_id', label: 'Income account', type: 'select', options: acctOpts((a) => a.type === 'income') },
    ...(isVat ? [{ k: 'vat_class', label: taxName() + ' classification', type: 'select', options: vatSale() }] : []),
    { k: 'amount', label: 'Amount', type: 'number', req: true }, ...(isVat ? [{ k: 'inclusive', label: `Amount is ${taxName()}-inclusive`, type: 'checkbox', def: true }] : []),
    { k: 'cwt_rate', label: 'Tax withheld by customer (%)', type: 'number', def: 0, hint: isIntl() ? 'Tax the customer deducts from the payment, computed on the net amount.' : 'Creditable withholding tax (BIR 2307 you receive), computed on the net amount.' },
    ...(isIntl() ? [] : [{ k: 'cwt_atc', label: 'ATC on the 2307 (if withheld)', hint: 'For example WC158. Needed for the SAWT file.' }]),
    { k: 'terms', label: 'Terms', type: 'select', options: [['cash', 'Cash sale (paid now)'], ['credit', 'On account (receivable)']] },
    { k: 'cash_account_id', label: 'Deposit to (cash sales)', type: 'select', options: cashOpts() }],
    onSubmit: async (v) => { await api('POST', C('/sales'), v); await refreshMe(); render(); toast('Sale posted'); } });
  QA('[data-pay]').forEach((b) => (b.onclick = () => payForm('sale', rows.find((r) => r.id == b.dataset.pay))));
  QA('[data-del]').forEach((b) => (b.onclick = async () => { if (confirm('Delete this sale and its journal entries?')) { try { await api('DELETE', C('/sales/' + b.dataset.del)); render(); } catch (err) { toast(err.message); } } }));
};
/* The purchase form. values fills it in; scan is what Receipt.parse read from a photo (see scanReceipt). */
function purchaseForm(values = {}, scan) {
  const fields = [
    { k: 'date', label: 'Date', type: 'date', def: today(), req: true }, { k: 'ref_no', label: 'Invoice / OR no.' },
    { k: 'contact_name', label: 'Supplier', type: 'list', options: names('supplier') }, { k: 'contact_tin', label: 'Supplier TIN (if new)' },
    { k: 'description', label: 'Description', full: true },
    { k: 'account_id', label: 'Expense / asset account', type: 'select', options: acctOpts((a) => a.type === 'expense' || (a.type === 'asset' && !a.system_key)), def: (S.accounts.find((a) => a.code === '6900') || {}).id },
    { k: 'category', label: 'Purchase type', type: 'select', options: [['goods', 'Goods'], ['services', 'Services'], ['capital', 'Capital goods']] },
    { k: 'vat_class', label: 'Supplier ' + taxName(), type: 'select', options: isIntl() ? [['vatable', `Charged ${taxName()} (${taxRate()}%)`], ['nonvat', `No ${taxName()} charged`], ['zero', 'Zero-rated'], ['exempt', 'Exempt']] : [['vatable', 'VAT-registered (12%)'], ['nonvat', 'Non-VAT supplier'], ['zero', 'Zero-rated'], ['exempt', 'VAT-exempt']] },
    { k: 'amount', label: 'Amount', type: 'number', req: true }, { k: 'inclusive', label: `Amount is ${taxName()}-inclusive`, type: 'checkbox', def: true },
    isIntl() ? N('wh_rate', 'Withholding tax to deduct (%)', 0, { full: true, hint: 'Computed on the amount net of sales tax. Leave 0 if none.' }) : { k: 'atc', label: 'Expanded withholding tax', type: 'select', full: true, options: atcList().map((a) => [a.code, a.code ? `${a.code} · ${a.rate}% · ${a.desc.slice(0, 95)}` : a.desc]), hint: S.ebir && S.ebir.atc.length ? `${S.ebir.atc.length} ATCs for BIR Form 1601-EQ, read from eBIRForms.` : '' },
    { k: 'terms', label: 'Terms', type: 'select', options: [['cash', 'Paid now'], ['credit', 'On account (payable)']] },
    { k: 'cash_account_id', label: 'Paid from', type: 'select', options: cashOpts() }];
const form = openForm({ title: scan ? 'Expense from the receipt' : 'New purchase / expense', submit: 'Post', fields, values,
    onSubmit: async (v) => { if (isIntl()) { v.ewt_rate = v.wh_rate; v.atc = v.wh_rate ? 'WHT' : ''; } else v.ewt_rate = (atcList().find((a) => a.code === v.atc) || { rate: 0 }).rate;
      await api('POST', C('/purchases'), v); await refreshMe(); render(); toast('Posted'); } });
  // what the entry comes to, as the server will compute it (split() in server.js), shown while typing
  const line = document.createElement('div'); line.className = 'calcline'; Q('.err', form).before(line);
  const sums = () => {
    const c = Math.round((Number(form.amount.value) || 0) * 100), rate = taxRate(), vatable = form.vat_class.value === 'vatable' && rate > 0;
    let net = c, vat = 0, gross = c;
    if (vatable) { if (form.inclusive.checked) { net = Math.round(c / (1 + rate / 100)); vat = c - net; } else { vat = Math.round(c * rate / 100); gross = c + vat; } }
    const er = isIntl() ? Number(form.wh_rate.value) || 0 : (atcList().find((x) => x.code === form.atc.value) || { rate: 0 }).rate, ewt = Math.round(net * Math.min(100, Math.max(0, er)) / 100);
    const p = (n) => cur() + peso(n / 100), own = (client() || {}).tax_type === 'vat' || isIntl();
    line.innerHTML = c > 0 ? `<span>Net <b>${p(net)}</b></span><span>${own ? 'Input ' + taxName() : taxName() + ' in the price (part of cost)'} <b>${p(vat)}</b></span><span>Total <b>${p(gross)}</b></span>${ewt ? `<span>${isIntl() ? 'Withheld' : 'EWT'} <b>${p(ewt)}</b></span><span>To pay <b>${p(gross - ewt)}</b></span>` : ''}` : '';
  };
  form.addEventListener('input', sums); form.addEventListener('change', sums); sums();
  if (scan) {
    const note = document.createElement('div'); note.className = 'info scan-note';
    const bits = [];
    if (scan.missing.length) bits.push('Could not read: <b>' + esc(scan.missing.join(', ')) + '</b>.');
    if (scan.amount_guess) bits.push('No "total" line was found, so the largest amount on the receipt was taken.');
    if (scan.vat) bits.push(esc(taxName()) + ' printed on the receipt: <b>' + cur() + peso(scan.vat) + '</b>.');
    note.innerHTML = '<b>Read from the photo.</b> Check each field against the receipt before you post. ' + bits.join(' ') +
      `<details><summary>Text read from the receipt</summary><pre>${esc(scan.text)}</pre></details>`;
    Q('h2', form).after(note);
  }
  return form;
}

/* ---------- Scan a receipt ----------
   The photo is read on the device itself (public/vendor/tesseract, public/receipt.js); it is not uploaded or kept.
   The first iOS build has no camera permission, so the app shows the button only from the build that says "camera". */
const CAN_SCAN = !STORE || /KwentaKoApp\/[^)]*camera/.test(navigator.userAgent);
let ocrWorker = null;
function loadOcr() {
  if (ocrWorker) return ocrWorker;
  const base = location.origin + '/vendor/tesseract';
  ocrWorker = new Promise((resolve, reject) => {
    const el = document.createElement('script'); el.src = base + '/tesseract.min.js';
    el.onload = resolve; el.onerror = () => reject(new Error('The receipt reader could not be loaded. Check your connection and try again.'));
    document.head.appendChild(el);
  }).then(() => window.Tesseract.createWorker('eng', 1, { workerPath: base + '/worker.min.js', corePath: base, langPath: base, logger: (m) => loadOcr.log && loadOcr.log(m) }))
    .then(async (w) => { await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' }); return w; }); // 6: one block of text, so a label and its amount stay on one line
  ocrWorker.catch(() => { ocrWorker = null; });
  return ocrWorker;
}
// The photo as the reader likes it: upright, about 2000 pixels on its long side, grey, with the contrast stretched
async function receiptCanvas(file) {
  let img = null;
  if (window.createImageBitmap) img = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!img) img = await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = () => reject(new Error('That file is not a picture the browser can open.')); im.src = URL.createObjectURL(file); });
  const long = Math.max(img.width, img.height), k = long > 2200 ? 2200 / long : long < 1200 ? Math.min(2, 1400 / long) : 1;
  const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
  const ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0, cv.width, cv.height);
  const d = ctx.getImageData(0, 0, cv.width, cv.height), p = d.data, hist = new Uint32Array(256), n = cv.width * cv.height;
  for (let x = 0; x < p.length; x += 4) { const g = (p[x] * 77 + p[x + 1] * 150 + p[x + 2] * 29) >> 8; p[x] = g; hist[g]++; }
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 254 && (acc += hist[lo]) < n * 0.02; lo++);
  for (acc = 0; hi > lo + 1 && (acc += hist[hi]) < n * 0.02; hi--);
  const span = Math.max(1, hi - lo);
  for (let x = 0; x < p.length; x += 4) { const v = Math.max(0, Math.min(255, Math.round((p[x] - lo) * 255 / span))); p[x] = p[x + 1] = p[x + 2] = v; }
  ctx.putImageData(d, 0, 0);
  return cv;
}
function pickReceipt() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.hidden = true;
  inp.onchange = () => { const file = inp.files[0]; inp.remove(); if (file) scanReceipt(file); };
  document.body.appendChild(inp); inp.click();
}
async function scanReceipt(file) {
  const run = (scanReceipt.run = (scanReceipt.run || 0) + 1);
  modal(`<h2>Reading the receipt</h2><p id="scanMsg">Getting the reader ready...</p><div class="scanbar"><i id="scanBar"></i></div>
    <p class="hint">The photo is read on this device. It is not uploaded or kept.${ocrWorker ? '' : ' The first receipt takes longer while the reader loads.'}</p>
    <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button></div>`);
  const live = () => scanReceipt.run === run && !Q('#modal').hidden && !!Q('#scanMsg');
  const show = (msg, part) => { if (live()) { Q('#scanMsg').textContent = msg; Q('#scanBar').style.width = Math.round(part * 100) + '%'; } };
  loadOcr.log = (m) => {
    if (m.status === 'recognizing text') show('Reading the receipt...', 0.4 + 0.6 * (m.progress || 0));
    else if (/loading|initializ/.test(m.status || '')) show('Getting the reader ready...', 0.05 + 0.3 * (m.progress || 0));
  };
  try {
    const [worker, canvas] = await Promise.all([loadOcr(), receiptCanvas(file)]);
    if (!live()) return;
    show('Reading the receipt...', 0.4);
    const { data } = await worker.recognize(canvas);
    if (!live()) return;
    const scan = Receipt.parse(data.text, { today: today(), ownTin: (client() || {}).tin, suppliers: names('supplier') });
    scan.text = String(data.text || '').trim();
    if (scan.amount == null && scan.lines < 3) throw new Error('No text could be read from that photo. Lay the receipt flat in good light, fill the frame with it, and try again.');
    const known = S.contacts.some((k) => k.kind === 'supplier' && k.name === scan.supplier);
    const acct = scan.account_hint && S.accounts.find((x) => x.type === 'expense' && x.name.toLowerCase().includes(scan.account_hint.toLowerCase()));
    const v = { date: scan.date || today(), ref_no: scan.ref_no || '', contact_name: scan.supplier || '', contact_tin: known ? '' : scan.tin || '', amount: scan.amount == null ? '' : scan.amount, inclusive: true };
    if (acct) v.account_id = acct.id;
    if (scan.vat_class) v.vat_class = scan.vat_class;
    if (['Utilities', 'Communication', 'Insurance', 'Advertising', 'Repairs'].includes(scan.account_hint)) v.category = 'services';
    purchaseForm(v, scan);
  } catch (err) {
    if (!live()) return;
    modal(`<h2>The receipt could not be read</h2><p>${esc(err.message || 'Something went wrong while reading the photo.')}</p>
      <div class="actions"><button type="button" class="btn ghost" data-close>Close</button><button type="button" class="btn ghost" id="scanHand">Enter by hand</button><button type="button" class="btn" id="scanAgain">Try another photo</button></div>`);
    Q('#scanAgain').onclick = pickReceipt; Q('#scanHand').onclick = () => purchaseForm();
  }
}
VIEWS['c/purchases'] = async () => {
  const rows = await api('GET', C('/purchases') + qs({ from: S.from, to: S.to }));
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  page('Purchases & Expenses', rangeBar() + tools('purchases') + `<button class="btn ghost small" id="imp">Import CSV</button>${CAN_SCAN ? `<button class="btn" id="scan">${svg(KI.camera)}Scan receipt</button>` : ''}<button class="btn" id="add">New purchase / expense</button>`,
    table([{ t: 'Date', f: (r) => esc(r.date) }, { t: 'Ref', f: (r) => esc(r.ref_no) }, { t: 'Supplier', f: (r) => esc(r.contact || '-') }, { t: 'Account', f: (r) => esc(r.account) }, { t: 'Description', f: (r) => esc(r.description) },
      { t: 'Net', n: 1, f: (r) => peso(r.net) }, { t: 'Input ' + taxName(), n: 1, f: (r) => pesoZ(r.input_vat) }, { t: 'Gross', n: 1, f: (r) => peso(r.gross) }, { t: isIntl() ? 'Withheld' : 'EWT', n: 1, f: (r) => (r.ewt ? `${peso(r.ewt)} <span class="muted">${esc(r.atc)}</span>` : '') }, { t: 'Balance', n: 1, f: (r) => pesoZ(r.balance) },
      { t: '', f: (r) => `<span class="noprint">${r.balance > 0 ? `<button class="btn ghost small" data-pay="${r.id}">Pay</button> ` : ''}<button class="btn danger small" data-del="${r.id}">Delete</button></span>` }],
      rows, { empty: 'No purchases or expenses in this period.', foot: `<tr class="total"><td colspan="5">Total</td><td class="n">${peso(sum('net'))}</td><td class="n">${peso(sum('input_vat'))}</td><td class="n">${peso(sum('gross'))}</td><td class="n">${peso(sum('ewt'))}</td><td class="n">${peso(sum('balance'))}</td><td></td></tr>` }));
  bindRange(render);
  Q('#imp').onclick = () => importDialog('purchases');
  Q('#add').onclick = () => purchaseForm();
  if (Q('#scan')) Q('#scan').onclick = pickReceipt;
  QA('[data-pay]').forEach((b) => (b.onclick = () => payForm('purchase', rows.find((r) => r.id == b.dataset.pay))));
  QA('[data-del]').forEach((b) => (b.onclick = async () => { if (confirm('Delete this document and its journal entries?')) { try { await api('DELETE', C('/purchases/' + b.dataset.del)); render(); } catch (err) { toast(err.message); } } }));
};

/* ---------- Pro: CSV import ---------- */
const IMPORT_COLS = {
  sales: ['date', 'invoice_no', 'customer', 'customer_tin', 'description', 'amount', 'vat_class', 'vat_inclusive', 'terms', 'account_code', 'cwt_rate', 'cwt_atc'],
  purchases: ['date', 'ref_no', 'supplier', 'supplier_tin', 'description', 'amount', 'vat_class', 'vat_inclusive', 'terms', 'account_code', 'category', 'ewt_rate', 'atc'],
};
const IMPORT_SAMPLE = {
  sales: [['2026-01-15', 'SI-0001', 'Mabuhay Hardware', '123-456-789-000', 'Construction supplies', '56000', 'vatable', 'yes', 'cash', '4000', '', ''], ['01/20/2026', 'SI-0002', 'Luzon Builders Inc.', '', 'Cement, on account', '112000', 'vatable', 'yes', 'credit', '4000', '1', 'WC158']],
  purchases: [['2026-01-10', 'OR-7781', 'Meralco', '', 'Electricity, January', '8400', 'vatable', 'yes', 'cash', '6030', 'services', '', ''], ['01/12/2026', 'INV-221', 'Santos Realty', '222-333-444-000', 'Office rent', '30000', 'vatable', 'yes', 'credit', '6020', 'services', '5', 'WC100']],
};
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
function importDialog(kind) {
  if (!has('import')) return upgradePrompt('CSV import is available on the Pro and Firm plans.');
  const cols = IMPORT_COLS[kind], label = kind === 'sales' ? 'sales' : 'purchases and expenses';
  const noVat = kind === 'sales' && (client() || {}).tax_type !== 'vat'; // sales of a client that is not VAT-registered carry no VAT
  const box = modal(`<h2>Import ${label} from CSV</h2>
    <p class="muted">Save your Excel sheet as CSV with these column names in the first row. Up to 500 rows per file. Nothing is saved until every row passes.</p>
    <div class="info" style="font-size:13px"><b>Columns:</b> ${cols.join(', ')}<br><b>Required:</b> date (YYYY-MM-DD or MM/DD/YYYY), amount${kind === 'purchases' ? ', account_code' : ''}. <b>vat_class:</b> ${noVat ? 'leave blank (this client is not VAT-registered)' : 'vatable, zero, exempt' + (kind === 'purchases' ? ', nonvat' : '')}. <b>vat_inclusive:</b> yes or no. <b>terms:</b> cash or credit${kind === 'purchases' ? '. <b>category:</b> goods, services or capital' : ''}. <b>account_code</b> is the code from the Chart of Accounts. A value that is not understood stops the row; blank uses the default.</div>
    <div class="bar" style="margin:12px 0"><button class="btn ghost small" id="impTpl">Download template</button><input type="file" id="impFile" accept=".csv,text/csv"></div>
    <div id="impOut"></div>
    <div class="actions"><button class="btn ghost" data-close>Close</button><button class="btn" id="impGo" disabled>Import</button></div>`, true);
  let rows = [];
  Q('#impTpl', box).onclick = () => {
    const sample = IMPORT_SAMPLE[kind].map((r) => (noVat ? r.map((c, i) => (cols[i] === 'vat_class' ? '' : c)) : r));
    const csv = [cols].concat(sample).map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `kwentako-${kind}-template.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  Q('#impFile', box).onchange = async (e) => {
    const out = Q('#impOut', box), go = Q('#impGo', box); go.disabled = true; rows = [];
    const file = e.target.files[0]; if (!file) return;
    try {
      const grid = parseCsv(await file.text());
      if (grid.length < 2) throw new Error('The file needs a header row and at least one data row.');
      const head = grid[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
      const unknown = head.filter((h) => h && !cols.includes(h)), missing = ['date', 'amount'].filter((h) => !head.includes(h));
      if (missing.length) throw new Error('Missing column(s): ' + missing.join(', '));
      rows = grid.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()]).filter(([h]) => cols.includes(h))));
      const res = await api('POST', C('/import'), { kind, rows, dry: true });
      const warn = res.warnings || [];
      out.innerHTML = `<div class="${res.errors.length ? 'note' : 'info'}"><b>${res.valid} of ${res.rows}</b> row(s) are ready, total ${cur()}${peso(res.total)}.${res.errors.length ? ` Fix the ${res.errors.length} row(s) below in your file, then choose it again.` : ''}${unknown.length ? `<br>Ignored column(s): ${esc(unknown.join(', '))}` : ''}</div>` +
        (res.errors.length ? table([{ t: 'File row', n: 1, f: (x) => x.row }, { t: 'Problem', f: (x) => esc(x.error) }], res.errors.slice(0, 30)) + (res.errors.length > 30 ? `<p class="muted">…and ${res.errors.length - 30} more.</p>` : '') : '') +
        (warn.length ? `<div class="note" style="margin-top:10px"><b>Possible duplicates: ${warn.length} row(s).</b> Importing them posts them a second time. Remove them from the file unless they really are separate documents.</div>` +
          table([{ t: 'File row', n: 1, f: (x) => x.row }, { t: 'Check', f: (x) => esc(x.warning) }], warn.slice(0, 30)) + (warn.length > 30 ? `<p class="muted">…and ${warn.length - 30} more.</p>` : '') : '');
      if (!res.errors.length) { go.disabled = false; go.textContent = `Import ${res.valid} row(s)`; }
    } catch (err) { out.innerHTML = `<div class="note">${esc(err.message)}</div>`; }
  };
  Q('#impGo', box).onclick = async () => {
    const go = Q('#impGo', box); go.disabled = true;
    try { const res = await api('POST', C('/import'), { kind, rows }); closeModal(); await refreshMe(); await loadClientData(); render(); toast(`${res.imported} row(s) imported`); }
    catch (err) { Q('#impOut', box).innerHTML = `<div class="note">${esc(err.message)}</div>`; }
  };
}

/* ---------- Pro: bank reconciliation ---------- */
const recSel = { account: '', date: today(), bal: '' };
VIEWS['c/recon'] = async () => {
  if (!has('bankrec')) return page('Bank Reconciliation', '', `<div class="card" style="max-width:640px"><h3>Available on Pro and Firm</h3><p class="muted">Tick off the deposits and withdrawals that appear on the bank statement, see what is still outstanding, and prove that the books agree with the bank.</p><a class="btn" href="#/billing">See plans</a></div>`);
  const d = await api('GET', C('/recon') + qs({ account: recSel.account, date: recSel.date }));
  recSel.account = d.account_id;
  const cents = (n) => Math.round(Number(n) * 100);
  page('Bank Reconciliation', `<select id="rcA">${d.accounts.map((a) => `<option value="${a.id}"${a.id === d.account_id ? ' selected' : ''}>${esc(a.code)} - ${esc(a.name)}</option>`).join('')}</select><span class="muted">statement date</span><input type="date" id="rcD" value="${esc(d.date)}">`,
    `<div class="card" style="margin-bottom:16px"><div class="grid"><label>Ending balance on the bank statement<input id="rcB" type="number" step="any" value="${esc(recSel.bal)}" placeholder="0.00"></label>
      <div><div class="muted" style="font-size:13px">Book balance as of ${esc(d.date)}</div><div style="font-size:20px;font-weight:700">${cur()}${peso(d.book_balance)}</div></div></div>
      <div class="kpis" style="margin-top:14px"><div class="kpi"><div class="l" title="Balance of the entries ticked so far">Ticked</div><div class="v" id="rcT"></div></div><div class="kpi"><div class="l" title="Deposits recorded in the books but not yet on the statement">In transit</div><div class="v" id="rcDep"></div></div>
        <div class="kpi"><div class="l" title="Checks and withdrawals recorded in the books but not yet on the statement">Outstanding</div><div class="v" id="rcWd"></div></div><div class="kpi"><div class="l">Difference</div><div class="v" id="rcDiff"></div></div></div>
      <div class="bar" style="margin-top:14px"><span class="muted" id="rcMsg"></span><button class="btn" id="rcGo" disabled>Finish reconciliation</button></div></div>
    <h2>Entries not yet matched to a statement</h2>` +
    table([{ t: '', f: (l) => `<input type="checkbox" class="rcx" value="${l.id}" data-v="${cents(l.debit) - cents(l.credit)}">` }, { t: 'Date', f: (l) => esc(l.date) }, { t: 'Ref', f: (l) => esc(l.ref || '') }, { t: 'Description', f: (l) => esc(l.memo || '') },
      { t: 'Deposit', n: 1, f: (l) => pesoZ(l.debit) }, { t: 'Withdrawal', n: 1, f: (l) => pesoZ(l.credit) }], d.items, { empty: 'Every entry up to this date has been matched.' }) +
    (d.items.length ? `<p class="noprint" style="margin-top:8px"><button class="btn ghost small" id="rcAll">Tick all</button> <button class="btn ghost small" id="rcNone">Untick all</button></p>` : '') +
    `<h2 style="margin-top:18px">Finished reconciliations</h2>` + table([{ t: 'Statement date', f: (r) => esc(r.stmt_date) }, { t: 'Statement balance', n: 1, f: (r) => peso(r.stmt_balance) }, { t: 'Entries', n: 1, f: (r) => r.items }, { t: 'Done by', f: (r) => esc(r.by_name || '') }, { t: 'On', f: (r) => esc(r.created_at.slice(0, 10)) },
      { t: '', f: (r) => (r.id === d.history[0].id ? `<button class="btn danger small" data-undo="${r.id}">Undo</button>` : '') }], d.history, { empty: 'None yet for this account.' }));
  const calc = () => {
    let ticked = cents(d.cleared_balance), dep = 0, wd = 0;
    QA('.rcx').forEach((x) => { const v = Number(x.dataset.v); if (x.checked) ticked += v; else if (v > 0) dep += v; else wd -= v; });
    const entered = Q('#rcB').value !== '', diff = cents(Q('#rcB').value || 0) - ticked;
    Q('#rcT').textContent = cur() + peso(ticked / 100); Q('#rcDep').textContent = cur() + peso(dep / 100); Q('#rcWd').textContent = cur() + peso(wd / 100);
    Q('#rcDiff').textContent = entered ? cur() + peso(diff / 100) : '—'; Q('#rcDiff').style.color = entered && diff === 0 ? 'var(--green, #0a7d5b)' : entered ? '#c0392b' : '';
    Q('#rcGo').disabled = !(entered && diff === 0);
    Q('#rcMsg').textContent = !entered ? 'Enter the statement ending balance, then tick the entries that appear on the statement.' : diff === 0 ? 'Reconciled. The ticked entries match the statement.' : 'Keep ticking until the difference is zero. Record any bank charges or interest first as an expense or a journal entry.';
  };
  QA('.rcx').forEach((x) => (x.onchange = calc));
  Q('#rcB').oninput = () => { recSel.bal = Q('#rcB').value; calc(); };
  Q('#rcA').onchange = () => { recSel.account = Q('#rcA').value; recSel.bal = ''; render(); };
  Q('#rcD').onchange = () => { if (Q('#rcD').value) { recSel.date = Q('#rcD').value; render(); } };
  if (Q('#rcAll')) { Q('#rcAll').onclick = () => { QA('.rcx').forEach((x) => (x.checked = true)); calc(); }; Q('#rcNone').onclick = () => { QA('.rcx').forEach((x) => (x.checked = false)); calc(); }; }
  Q('#rcGo').onclick = async () => {
    try { await api('POST', C('/recon'), { account_id: d.account_id, date: d.date, stmt_balance: Number(Q('#rcB').value), line_ids: QA('.rcx').filter((x) => x.checked).map((x) => Number(x.value)) }); recSel.bal = ''; render(); toast('Reconciliation saved'); }
    catch (err) { toast(err.message); }
  };
  QA('[data-undo]').forEach((b) => (b.onclick = async () => { if (confirm('Undo this reconciliation? Its entries go back to the unmatched list.')) { try { await api('DELETE', C('/recon/' + b.dataset.undo)); render(); } catch (err) { toast(err.message); } } }));
  calc();
};

/* ---------- Pro tools: payroll, fixed assets, work tracker, client billing ---------- */
// Each shows the small PRO tag and how much of the plan's cap is used. Free gets a small trial; Firm has no cap.
function quotaBar(q, noun) {
  if (!q) return '';
  if (q.max == null) return `<div class="quota ok">${proTag()}<span class="grow">No limit on your ${esc(S.me.firm.plan_name)} plan · ${q.used} ${noun}</span></div>`;
  const full = q.used >= q.max, pct = Math.min(100, (q.used / q.max) * 100);
  const msg = q.plan === 'free' ? `Free trial: <b>${q.used} of ${q.max}</b> ${noun}. Pro allows up to ${q.pro}; Firm has no limit.`
    : `<b>${q.used} of ${q.max}</b> ${noun} on your ${esc(S.me.firm.plan_name)} plan. Firm has no limit.`;
  return `<div class="quota${full ? ' full' : ''}">${proTag()}<span class="grow">${msg}${full ? ' <b>Limit reached.</b>' : ''}</span><div class="qm"><i style="width:${pct}%"></i></div><a class="btn small" href="#/billing">Upgrade</a></div>`;
}
const ym = (d) => d.slice(0, 7);
const nextYm = (m) => { const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)); return mo === 12 ? `${y + 1}-01` : `${y}-${pad(mo + 1)}`; };
const ymEnd = (m) => { const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)); return `${m}-${pad(new Date(y, mo, 0).getDate())}`; };
const ymName = (m) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const printModal = () => { document.body.classList.add('print-modal'); window.print(); };
const ask = async (msg, fn) => { if (confirm(msg)) { try { await fn(); } catch (err) { toast(err.message); } } };

/* payroll */
let payYear = YEAR;
const EMP_FIELDS = [{ k: 'name', label: 'Full name', req: true, full: true }, { k: 'position', label: 'Position' }, { k: 'tin', label: 'TIN' },
  { k: 'monthly_basic', label: 'Monthly basic pay', type: 'number', req: true }, { k: 'allowance', label: 'Non-taxable allowance per month', type: 'number', hint: 'De minimis benefits, e.g. rice or uniform allowance' },
  { k: 'mwe', label: 'Minimum wage earner (exempt from withholding tax)', type: 'checkbox', full: true }];
VIEWS['c/payroll'] = async () => {
  if (isIntl()) return page('Payroll', '', `<div class="card" style="max-width:640px"><h3>For Philippine clients</h3><p class="muted">Payroll uses the SSS, PhilHealth, Pag-IBIG and BIR withholding tables, so it is available for Philippine clients only.</p></div>`);
  const [d, sm] = await Promise.all([api('GET', C('/payroll')), api('GET', C('/payroll/summary') + qs({ year: payYear }))]);
  const act = d.employees.filter((e) => e.active), last = d.runs[0], c = client();
  page('Payroll', `<button class="btn ghost small" id="emAdd">Add employee</button><button class="btn small" id="prRun">Run payroll</button>`,
    quotaBar(d.quota, 'active employees for this client') +
    `<div class="kpis">${kpi('Active employees', act.length, ICONS.clients)}${kpi('Monthly basic pay', '₱' + peso(act.reduce((a, e) => a + e.monthly_basic, 0)), 'cash')}${kpi('Last payroll', last ? esc(ymName(last.period)) : '—', 'clock', 'a')}${kpi('Last net pay', last ? '₱' + peso(last.net) : '—', 'out', 'v')}</div>
    <h2>Employees</h2>` +
    table([{ t: 'Name', f: (e) => `<b>${esc(e.name)}</b>${e.position ? `<div class="muted small">${esc(e.position)}</div>` : ''}` }, { t: 'TIN', f: (e) => esc(e.tin || '') },
      { t: 'Monthly basic', n: 1, f: (e) => peso(e.monthly_basic) }, { t: 'Allowance', n: 1, f: (e) => pesoZ(e.allowance) }, { t: 'MWE', f: (e) => (e.mwe ? '<span class="pill blue">MWE</span>' : '') },
      { t: 'Status', f: (e) => (e.active ? '<span class="pill">Active</span>' : '<span class="pill gray">Inactive</span>') },
      { t: '', f: (e) => `<span class="acts"><button class="btn ghost small" data-emed="${e.id}">Edit</button> <button class="btn danger small" data-emdel="${e.id}">Remove</button></span>` }],
    d.employees, { empty: 'No employees yet. Add the people this client pays every month.' }) +
    `<h2 style="margin-top:20px">Payroll runs</h2>` +
    table([{ t: 'Month', f: (r) => `<b>${esc(ymName(r.period))}</b>` }, { t: 'Pay date', f: (r) => esc(r.pay_date) }, { t: 'Employees', n: 1, f: (r) => r.n },
      { t: 'Gross pay', n: 1, f: (r) => peso(r.gross) }, { t: 'Employee share', n: 1, f: (r) => peso(r.ee) }, { t: 'Employer share', n: 1, f: (r) => peso(r.er) },
      { t: 'Tax withheld', n: 1, f: (r) => peso(r.tax) }, { t: 'Net pay', n: 1, f: (r) => `<b>${peso(r.net)}</b>` },
      { t: '', f: (r) => `<span class="acts"><button class="btn ghost small" data-prv="${r.id}">Register &amp; payslips</button> <button class="btn danger small" data-prdel="${r.id}">Delete</button></span>` }],
    d.runs, { empty: 'No payroll yet. Click Run payroll to compute and post a month.' }) +
    `<div class="card-head" style="margin-top:22px"><h2 style="margin:0">Annual summary for BIR Form 2316 and the alphalist</h2><select id="pyY" style="width:auto">${[YEAR - 2, YEAR - 1, YEAR].map((y) => `<option${y === payYear ? ' selected' : ''}>${y}</option>`).join('')}</select></div>` +
    table([{ t: 'Employee', f: (x) => `<b>${esc(x.name)}</b>${x.mwe ? ' <span class="pill blue">MWE</span>' : ''}` }, { t: 'TIN', f: (x) => esc(x.tin || '') }, { t: 'Months', n: 1, f: (x) => x.months },
      { t: 'Gross compensation', n: 1, f: (x) => peso(x.gross) }, { t: 'Non-taxable', n: 1, f: (x) => peso(x.gross - x.taxable) }, { t: 'Taxable', n: 1, f: (x) => peso(x.taxable) }, { t: 'Tax withheld', n: 1, f: (x) => peso(x.tax) }],
    sm.rows, { empty: `No payroll runs in ${sm.year}.` }) +
    `<p class="muted" style="margin-top:12px">Payroll is monthly. Contributions follow the 2025 SSS table, PhilHealth 5% and Pag-IBIG; withholding follows the BIR monthly table (RR 11-2018), and minimum wage earners are exempt. Each run posts one entry to the Cash Disbursements Book: Salaries and Wages plus the employer share, against contributions payable, withholding tax payable and the cash account. ${c && c.has_employees ? 'The runs fill in BIR Form 1601-C in the Filing Center.' : 'Tick "Has employees" in the client profile to get the 1601-C deadlines.'} The annual summary leaves out 13th month pay and other benefits paid outside payroll: add those when preparing 2316.</p>`);
  Q('#pyY').onchange = (e) => { payYear = Number(e.target.value); render(); };
  Q('#emAdd').onclick = () => openForm({ title: 'Add employee', fields: EMP_FIELDS, submit: 'Add employee', onSubmit: async (v) => { await api('POST', C('/employees'), v); render(); toast('Employee added'); } });
  QA('[data-emed]').forEach((b) => (b.onclick = () => {
    const e = d.employees.find((x) => x.id === Number(b.dataset.emed));
    openForm({ title: 'Edit employee', fields: EMP_FIELDS.concat([{ k: 'active', label: 'Active (included in payroll runs)', type: 'checkbox', full: true }]), values: Object.assign({}, e, { mwe: !!e.mwe, active: !!e.active }),
      onSubmit: async (v) => { await api('PUT', C('/employees/' + e.id), v); render(); toast('Saved'); } });
  }));
  QA('[data-emdel]').forEach((b) => (b.onclick = () => ask('Remove this employee?', async () => { await api('DELETE', C('/employees/' + b.dataset.emdel)); render(); })));
  QA('[data-prdel]').forEach((b) => (b.onclick = () => ask('Delete this payroll run and its journal entry?', async () => { await api('DELETE', C('/payroll/runs/' + b.dataset.prdel)); render(); toast('Payroll run deleted'); })));
  QA('[data-prv]').forEach((b) => (b.onclick = () => viewPayrun(Number(b.dataset.prv))));
  Q('#prRun').onclick = () => runPayroll(d);
};
function runPayroll(d) {
  const act = d.employees.filter((e) => e.active);
  if (!act.length) return toast('Add an employee first');
  let month = d.runs[0] ? nextYm(d.runs[0].period) : ym(today());
  if (month > ym(today())) month = ym(today());
  const box = modal(`<form><h2>Run payroll</h2><div class="grid"><label>Month<input type="month" name="period" value="${month}" required></label><label>Pay date<input type="date" name="pay_date" value="${ymEnd(month)}" required></label>
      <label class="full">Paid from<select name="cash">${cashOpts().map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label></div>
    <p class="muted">Enter overtime and absences for the month, if any. Basic pay and allowances come from each employee's record.</p>
    <div class="tw"><table><thead><tr><th>Employee</th><th class="n">Monthly basic</th><th class="n">Overtime pay</th><th class="n">Absences / undertime</th></tr></thead><tbody>${act.map((e) => `<tr><td><b>${esc(e.name)}</b>${e.mwe ? ' <span class="pill blue">MWE</span>' : ''}</td><td class="n">${peso(e.monthly_basic)}</td>
      <td class="n"><input class="numin" type="number" step="any" min="0" data-ot="${e.id}" placeholder="0.00"></td><td class="n"><input class="numin" type="number" step="any" min="0" data-ab="${e.id}" placeholder="0.00"></td></tr>`).join('')}</tbody></table></div>
    <div class="err"></div><div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Compute and post</button></div></form>`, true);
  const form = Q('form', box);
  form.period.onchange = () => { if (form.period.value) form.pay_date.value = ymEnd(form.period.value); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = Q('button.btn:not(.ghost)', form); btn.disabled = true;
    try {
      const items = act.map((x) => ({ employee_id: x.id, overtime: Number(Q(`[data-ot="${x.id}"]`, form).value) || 0, absences: Number(Q(`[data-ab="${x.id}"]`, form).value) || 0 }));
      const r = await api('POST', C('/payroll/run'), { period: form.period.value, pay_date: form.pay_date.value, cash_account_id: form.cash.value, items });
      closeModal(); await render(); toast(`Payroll posted: net pay ₱${peso(r.net)} for ${r.employees} employee(s)`); viewPayrun(r.id);
    } catch (err) { Q('.err', form).textContent = err.message; }
    btn.disabled = false;
  };
}
async function viewPayrun(id) {
  const r = await api('GET', C('/payroll/runs/' + id)), c = client(), s = r.slips;
  const tot = (k) => s.reduce((a, x) => a + x[k], 0);
  const cols = [['basic', 'Basic'], ['overtime', 'Overtime'], ['allowance', 'Allowance'], ['absences', 'Absences'], ['gross', 'Gross'], ['sss_ee', 'SSS'], ['ph_ee', 'PhilHealth'], ['hdmf_ee', 'Pag-IBIG'], ['tax', 'Tax'], ['net', 'Net pay']];
  const register = () => {
    const b = modal(`<h2>Payroll register · ${esc(ymName(r.period))}</h2><p class="muted">${esc(c.name)} · pay date ${esc(r.pay_date)} · ${s.length} employee(s)</p>
      <div class="tw reg"><table><thead><tr><th>Employee</th>${cols.map(([, t]) => `<th class="n">${t}</th>`).join('')}</tr></thead><tbody>
      ${s.map((x) => `<tr><td><b>${esc(x.name)}</b>${x.mwe ? ' <span class="pill blue">MWE</span>' : ''}</td>${cols.map(([k]) => `<td class="n">${k === 'net' ? `<b>${peso(x[k])}</b>` : pesoZ(x[k])}</td>`).join('')}</tr>`).join('')}
      <tr class="tot"><td><b>Total</b></td>${cols.map(([k]) => `<td class="n"><b>${peso(tot(k))}</b></td>`).join('')}</tr></tbody></table></div>
      <p class="muted">Employer share: SSS ${peso(tot('sss_er'))} · PhilHealth ${peso(tot('ph_er'))} · Pag-IBIG ${peso(tot('hdmf_er'))}. Remit employee and employer shares to each agency.</p>
      <div class="actions"><button class="btn ghost" data-close>Close</button><button class="btn ghost" id="prSlips">Payslips</button><button class="btn" id="prPrint">Print register</button></div>`, 'x');
    Q('#prPrint', b).onclick = printModal; Q('#prSlips', b).onclick = slips;
  };
  const row = (l, v, cls) => (v ? `<tr${cls ? ` class="${cls}"` : ''}><td>${l}</td><td class="n">${peso(v)}</td></tr>` : '');
  const slips = () => {
    const b = modal(`<h2 class="noprint">Payslips · ${esc(ymName(r.period))}</h2><div class="slips">${s.map((x) => `<div class="slip"><div class="slip-h"><b>${esc(c.name)}</b><span>Payslip · ${esc(ymName(r.period))}</span></div>
      <div class="slip-who"><b>${esc(x.name)}</b>${x.position ? ' · ' + esc(x.position) : ''}${x.tin ? ' · TIN ' + esc(x.tin) : ''}</div>
      <table>${row('Basic pay', x.basic)}${row('Overtime pay', x.overtime)}${row('Non-taxable allowance', x.allowance)}${x.absences ? `<tr><td>Less: absences / undertime</td><td class="n">(${peso(x.absences)})</td></tr>` : ''}<tr class="t"><td>Gross pay</td><td class="n">${peso(x.gross)}</td></tr>
      ${row('SSS', x.sss_ee)}${row('PhilHealth', x.ph_ee)}${row('Pag-IBIG', x.hdmf_ee)}${row('Withholding tax', x.tax)}<tr class="t big"><td>Net pay</td><td class="n">₱${peso(x.net)}</td></tr></table>
      <div class="slip-f">Pay date ${esc(r.pay_date)} · Received by: ____________________</div></div>`).join('')}</div>
      <div class="actions"><button class="btn ghost" id="prBack">Back</button><button class="btn" id="prPrint2">Print payslips</button></div>`, true);
    Q('#prPrint2', b).onclick = printModal; Q('#prBack', b).onclick = register;
  };
  register();
}

/* fixed assets */
const lifeTxt = (m) => (m % 12 === 0 ? `${m / 12} yr${m === 12 ? '' : 's'}` : `${m} mos`);
VIEWS['c/assets'] = async () => {
  const d = await api('GET', C('/assets')), sum = (k, rows = d.assets) => rows.reduce((a, x) => a + x[k], 0), live = d.assets.filter((a) => a.status !== 'disposed');
  const due = sum('due_now');
  const FIELDS = [{ k: 'name', label: 'Asset', req: true, full: true }, { k: 'category', label: 'Category', type: 'select', options: d.categories.map((x) => [x, x]) }, { k: 'acquired', label: 'Date acquired', type: 'date', req: true, def: today() },
    { k: 'cost', label: 'Cost', type: 'number', req: true }, { k: 'salvage', label: 'Residual value', type: 'number', hint: 'What it is expected to be worth at the end. Often zero.' },
    { k: 'life', label: 'Useful life in months', type: 'number', req: true, def: 60, hint: '36 = 3 years, 60 = 5 years, 120 = 10 years' }];
  page('Fixed Assets', `<button class="btn ghost small" id="faAdd">Add asset</button><button class="btn small" id="faDep">Post depreciation</button>`,
    quotaBar(d.quota, 'fixed assets in use for this client') +
    `<div class="kpis">${kpi('Cost of assets in use', cur() + peso(sum('cost', live)), 'cash')}${kpi('Accumulated depreciation', cur() + peso(sum('accumulated', live)), 'out', 'a')}${kpi('Book value', cur() + peso(sum('book', live)), 'sales', 'v')}${kpi('Not yet posted', cur() + peso(due), 'clock', due ? 'r' : 'g')}</div>
    ${due ? `<div class="info">Depreciation of ${cur()}${peso(due)} through ${esc(ymName(ym(today())))} is not posted yet. Click <b>Post depreciation</b>.</div>` : ''}` +
    table([{ t: 'Asset', f: (a) => `<b>${esc(a.name)}</b><div class="muted small">${esc(a.category || '')}</div>` }, { t: 'Acquired', f: (a) => esc(a.acquired) }, { t: 'Cost', n: 1, f: (a) => peso(a.cost) },
      { t: 'Life', f: (a) => lifeTxt(a.life) }, { t: 'Monthly', n: 1, f: (a) => peso(a.monthly) }, { t: 'Accumulated', n: 1, f: (a) => peso(a.accumulated) }, { t: 'Book value', n: 1, f: (a) => `<b>${peso(a.book)}</b>` },
      { t: 'Status', f: (a) => (a.status === 'disposed' ? `<span class="pill gray">Disposed ${esc(a.disposed)}</span>` : a.status === 'full' ? '<span class="pill blue">Fully depreciated</span>' : '<span class="pill">In use</span>') },
      { t: '', f: (a) => `<span class="acts"><button class="btn ghost small" data-fas="${a.id}">Schedule</button> <button class="btn ghost small" data-fae="${a.id}">Edit</button>${a.used ? '' : ` <button class="btn danger small" data-fad="${a.id}">Delete</button>`}</span>` }],
    d.assets, { empty: 'No fixed assets yet. Add equipment, furniture, vehicles and other property this client uses for more than a year.' }) +
    `<h2 style="margin-top:20px">Depreciation runs</h2>` +
    table([{ t: 'Through', f: (r) => `<b>${esc(ymName(r.period))}</b>` }, { t: 'Assets', n: 1, f: (r) => r.items }, { t: 'Amount posted', n: 1, f: (r) => peso(r.amount) }, { t: 'Posted on', f: (r) => esc(r.created_at.slice(0, 10)) },
      { t: '', f: (r) => (r.id === d.runs[0].id ? `<button class="btn danger small" data-fau="${r.id}">Undo</button>` : '') }], d.runs, { empty: 'None yet.' }) +
    `<p class="muted" style="margin-top:12px">Straight-line, by month: the month an asset is acquired counts as a full month. Each run posts Depreciation Expense against Accumulated Depreciation, dated the last day of the month, and catches up any month that was skipped. Record the purchase of the asset itself as a purchase or a journal entry, and any gain or loss on disposal as a journal entry.</p>`);
  Q('#faAdd').onclick = () => openForm({ title: 'Add fixed asset', fields: FIELDS, submit: 'Add asset', onSubmit: async (v) => { await api('POST', C('/assets'), v); render(); toast('Asset added'); } });
  QA('[data-fae]').forEach((b) => (b.onclick = () => {
    const a = d.assets.find((x) => x.id === Number(b.dataset.fae));
    openForm({ title: 'Edit fixed asset', fields: FIELDS.concat([{ k: 'disposed', label: 'Date disposed or sold', type: 'date', full: true, hint: 'Leave blank while the asset is in use. Depreciation stops after this month.' }]), values: a,
      onSubmit: async (v) => { await api('PUT', C('/assets/' + a.id), v); render(); toast('Saved'); } });
  }));
  QA('[data-fad]').forEach((b) => (b.onclick = () => ask('Delete this asset?', async () => { await api('DELETE', C('/assets/' + b.dataset.fad)); render(); })));
  QA('[data-fau]').forEach((b) => (b.onclick = () => ask('Undo this depreciation run and delete its journal entry?', async () => { await api('DELETE', C('/depreciation/' + b.dataset.fau)); render(); toast('Depreciation run undone'); })));
  QA('[data-fas]').forEach((b) => (b.onclick = async () => {
    const s = await api('GET', C(`/assets/${b.dataset.fas}/schedule`));
    modal(`<h2>${esc(s.asset.name)}</h2><p class="muted">Cost ${cur()}${peso(s.asset.cost)} · residual ${cur()}${peso(s.asset.salvage)} · ${lifeTxt(s.asset.life)} from ${esc(s.asset.acquired)} · posted so far ${cur()}${peso(s.posted)}</p>` +
      table([{ t: 'Year', f: (x) => x.year }, { t: 'Depreciation', n: 1, f: (x) => peso(x.expense) }, { t: 'Accumulated', n: 1, f: (x) => peso(x.accumulated) }, { t: 'Book value at year end', n: 1, f: (x) => peso(x.book) }], s.rows) +
      `<div class="actions"><button class="btn ghost" data-close>Close</button><button class="btn" id="faPr">Print</button></div>`);
    Q('#faPr').onclick = printModal;
  }));
  Q('#faDep').onclick = () => {
    let m = d.runs[0] ? nextYm(d.runs[0].period) : ym(today());
    if (m > ym(today())) m = ym(today());
    openForm({ title: 'Post depreciation', fields: [{ k: 'period', label: 'Post depreciation through the month of', type: 'month', req: true, full: true, hint: 'Months skipped since the last run are caught up in this run.' }], values: { period: m }, submit: 'Post',
      onSubmit: async (v) => { const r = await api('POST', C('/depreciation'), v); render(); toast(`Posted ${cur()}${peso(r.amount)} for ${r.assets} asset(s)`); } });
  };
};

/* work tracker */
const workSel = { show: 'open', client: '' };
const TASK_ST = { todo: 'To do', doing: 'In progress', done: 'Done' }, TASK_RP = { none: 'Does not repeat', monthly: 'Every month', quarterly: 'Every quarter' };
VIEWS.work = async () => {
  const d = await api('GET', '/api/tasks'), t = today(), me = S.me.user.id;
  let rows = d.tasks.filter((x) => (workSel.show === 'done' ? x.status === 'done' : workSel.show === 'all' ? true : x.status !== 'done'));
  if (workSel.show === 'mine') rows = rows.filter((x) => x.assignee === me);
  if (workSel.client) rows = rows.filter((x) => String(x.client_id || '') === workSel.client);
  const open = d.tasks.filter((x) => x.status !== 'done');
  const fields = [{ k: 'title', label: 'Task', req: true, full: true }, { k: 'client_id', label: 'Client', type: 'select', options: [['', 'No client (firm task)']].concat(S.clients.map((c) => [c.id, c.name])) },
    { k: 'assignee', label: 'Assigned to', type: 'select', options: [['', 'Unassigned']].concat(d.users.map((u) => [u.id, u.name])) }, { k: 'due', label: 'Due date', type: 'date' },
    { k: 'repeat', label: 'Repeats', type: 'select', options: Object.entries(TASK_RP), hint: 'When a repeating task is done, the next one is added.' }, { k: 'status', label: 'Status', type: 'select', options: Object.entries(TASK_ST) },
    { k: 'notes', label: 'Notes', type: 'textarea', full: true }];
  page('Work Tracker', `<select id="wkShow">${[['open', 'Open tasks'], ['mine', 'Assigned to me'], ['done', 'Done (last 90 days)'], ['all', 'All']].map(([v, l]) => `<option value="${v}"${v === workSel.show ? ' selected' : ''}>${l}</option>`).join('')}</select>
    <select id="wkC"><option value="">All clients</option>${S.clients.map((c) => `<option value="${c.id}"${String(c.id) === workSel.client ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <button class="btn ghost small" id="wkList">Month-end checklist</button><button class="btn small" id="wkAdd">Add task</button>`,
    quotaBar(d.quota, 'open tasks') +
    `<div class="kpis">${kpi('Open tasks', open.length, 'star')}${kpi('Overdue', open.filter((x) => x.due && x.due < t).length, 'alert', open.some((x) => x.due && x.due < t) ? 'r' : 'g')}${kpi('Due within 7 days', open.filter((x) => x.due && x.due >= t && (new Date(x.due) - new Date(t)) / 864e5 <= 7).length, 'clock', 'a')}${kpi('Assigned to me', open.filter((x) => x.assignee === me).length, ICONS.team, 'v')}</div>` +
    table([{ t: '', f: (x) => `<input type="checkbox" data-wdone="${x.id}"${x.status === 'done' ? ' checked' : ''} title="Mark done">` },
      { t: 'Task', f: (x) => `<b${x.status === 'done' ? ' class="strike"' : ''}>${esc(x.title)}</b>${x.repeat !== 'none' ? ` <span class="pill gray">${esc(TASK_RP[x.repeat])}</span>` : ''}${x.notes ? `<div class="muted small">${esc(x.notes)}</div>` : ''}` },
      { t: 'Client', f: (x) => esc(x.client || '—') }, { t: 'Assigned to', f: (x) => esc(x.assignee_name || '—') },
      { t: 'Due', f: (x) => (x.due ? `${esc(x.due)} ${x.status === 'done' ? '<span class="pill">Done</span>' : dueTag(x.due)}` : '<span class="muted">—</span>') },
      { t: 'Status', f: (x) => `<select data-wst="${x.id}">${Object.entries(TASK_ST).map(([v, l]) => `<option value="${v}"${v === x.status ? ' selected' : ''}>${l}</option>`).join('')}</select>` },
      { t: '', f: (x) => `<span class="acts"><button class="btn ghost small" data-wed="${x.id}">Edit</button> <button class="btn danger small" data-wdel="${x.id}">Delete</button></span>` }],
    rows, { empty: workSel.show === 'done' ? 'No tasks done in the last 90 days.' : 'Nothing to do here. Add a task, or a month-end checklist for a client.' }) +
    `<p class="muted" style="margin-top:12px">Use the Work Tracker for the firm's own to-do list: documents to collect, books to close, returns to prepare. BIR due dates are on the <a href="#/deadlines">Deadlines</a> page. Done tasks stay visible for 90 days.</p>`);
  Q('#wkShow').onchange = (e) => { workSel.show = e.target.value; render(); };
  Q('#wkC').onchange = (e) => { workSel.client = e.target.value; render(); };
  Q('#wkAdd').onclick = () => openForm({ title: 'Add task', fields, values: { client_id: workSel.client, assignee: me, repeat: 'none', status: 'todo' }, submit: 'Add task', onSubmit: async (v) => { await api('POST', '/api/tasks', v); render(); toast('Task added'); } });
  const setTask = async (id, body) => { try { const r = await api('PUT', '/api/tasks/' + id, body); render(); if (r.next) toast('Done. The next one is added.'); } catch (err) { toast(err.message); render(); } };
  QA('[data-wdone]').forEach((b) => (b.onchange = () => setTask(b.dataset.wdone, { status: b.checked ? 'done' : 'todo' })));
  QA('[data-wst]').forEach((b) => (b.onchange = () => setTask(b.dataset.wst, { status: b.value })));
  QA('[data-wed]').forEach((b) => (b.onclick = () => {
    const x = d.tasks.find((y) => y.id === Number(b.dataset.wed));
    openForm({ title: 'Edit task', fields, values: Object.assign({}, x, { client_id: x.client_id || '', assignee: x.assignee || '' }),
      onSubmit: async (v) => { const r = await api('PUT', '/api/tasks/' + x.id, v); render(); toast(r.next ? 'Saved. The next one is added.' : 'Saved'); } });
  }));
  QA('[data-wdel]').forEach((b) => (b.onclick = () => ask('Delete this task?', async () => { await api('DELETE', '/api/tasks/' + b.dataset.wdel); render(); })));
  Q('#wkList').onclick = () => {
    if (!S.clients.length) return toast('Add a client first');
    openForm({ title: 'Month-end checklist', fields: [{ k: 'client_id', label: 'Client', type: 'select', req: true, options: S.clients.map((c) => [c.id, c.name]) }, { k: 'month', label: 'Month to close', type: 'month', req: true },
      { k: 'assignee', label: 'Assign to', type: 'select', options: [['', 'Unassigned']].concat(d.users.map((u) => [u.id, u.name])) }],
    values: { client_id: workSel.client || S.cid, month: ym(today()), assignee: me }, submit: 'Add checklist',
    onSubmit: async (v) => { const r = await api('POST', '/api/tasks/checklist', v); render(); toast(`${r.added} tasks added`); } });
  };
};

/* client billing: the firm's statements of account for its own fees */
VIEWS.fees = async () => {
  const d = await api('GET', '/api/fees'), t = today();
  const st = (b) => (b.paid_at ? `<span class="pill">Paid ${esc(b.paid_at)}</span>` : b.due && b.due < t ? '<span class="pill red">Overdue</span>' : '<span class="pill amber">Unpaid</span>');
  page('Client Billing', `<button class="btn small" id="feNew">New billing statement</button>`,
    quotaBar(d.quota, 'billing statements this month') +
    `<div class="kpis">${kpi('Unpaid', '₱' + peso(d.summary.unpaid) + ` <small>${d.summary.unpaid_count} statement(s)</small>`, 'alert', d.summary.unpaid ? 'a' : 'g')}${kpi('Billed this month', '₱' + peso(d.summary.billed_month), 'sales')}${kpi('Collected this month', '₱' + peso(d.summary.collected_month), 'in', 'v')}</div>` +
    table([{ t: 'No.', f: (b) => `<b>${esc(b.no)}</b>` }, { t: 'Date', f: (b) => esc(b.date) }, { t: 'Client', f: (b) => esc(b.client) }, { t: 'Due', f: (b) => esc(b.due || '') },
      { t: 'Amount due', n: 1, f: (b) => `<b>${peso(b.total)}</b>` }, { t: 'Status', f: st },
      { t: '', f: (b) => `<span class="acts"><button class="btn ghost small" data-fev="${b.id}">View</button> ${b.paid_at ? `<button class="btn ghost small" data-feu="${b.id}">Mark unpaid</button>` : `<button class="btn small" data-fep="${b.id}">Mark paid</button>`} <button class="btn danger small" data-fed="${b.id}">Delete</button></span>` }],
    d.bills, { empty: 'No billing statements yet. Bill your clients for retainers, bookkeeping and tax filing fees.' }) +
    `<p class="muted" style="margin-top:12px">These are your firm's own statements of account to clients. They are not recorded in any client's books. Statements are numbered SOA-year-0001 for each year.</p>`);
  const find = (id) => d.bills.find((b) => b.id === Number(id));
  Q('#feNew').onclick = () => newBill(d);
  QA('[data-fev]').forEach((b) => (b.onclick = () => showBill(find(b.dataset.fev), d.firm)));
  QA('[data-fep]').forEach((b) => (b.onclick = () => openForm({ title: 'Mark as paid', fields: [{ k: 'paid_at', label: 'Date paid', type: 'date', req: true, def: today() }, { k: 'paid_ref', label: 'Reference (OR no., GCash ref, check no.)' }], submit: 'Mark paid',
    onSubmit: async (v) => { await api('PUT', '/api/fees/' + b.dataset.fep, Object.assign(v, { paid: true })); render(); toast('Marked paid'); } })));
  QA('[data-feu]').forEach((b) => (b.onclick = () => ask('Mark this statement as unpaid?', async () => { await api('PUT', '/api/fees/' + b.dataset.feu, { paid: false }); render(); })));
  QA('[data-fed]').forEach((b) => (b.onclick = () => ask('Delete this billing statement?', async () => { await api('DELETE', '/api/fees/' + b.dataset.fed); render(); })));
};
function newBill(d) {
  if (!S.clients.length) return toast('Add a client first');
  const due = new Date(); due.setDate(due.getDate() + 15);
  const line = () => `<div class="bl-row"><input name="desc" placeholder="e.g. Monthly bookkeeping and tax filing (${esc(ymName(ym(today())))})"><input name="amt" class="numin" type="number" step="any" min="0" placeholder="0.00"></div>`;
  const box = modal(`<form class="bill"><h2>New billing statement</h2><div class="grid"><label class="full">Client<select name="client" required>${S.clients.map((c) => `<option value="${c.id}"${c.id === S.cid ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label>Statement date<input type="date" name="date" value="${today()}" required></label><label>Due date<input type="date" name="due" value="${due.toLocaleDateString('en-CA')}"></label></div>
    <div class="bl-head"><span>Description</span><span>Amount</span></div><div id="blRows">${line()}${line()}</div><button type="button" class="btn ghost small" id="blAdd">Add line</button>
    <div class="grid" style="margin-top:12px"><label class="check"><input type="checkbox" name="vat"> Add 12% VAT (VAT-registered firm)</label>
      <label>Client withholds tax<select name="ewt">${[[0, 'None'], [5, '5% (individual professional, gross up to ₱3M)'], [10, '10% (individual professional, over ₱3M)'], [15, '15% (juridical professional)'], [2, '2%'], [1, '1%']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <label class="full">Note on the statement<textarea name="note" rows="2" placeholder="e.g. Please pay by bank transfer to ..."></textarea></label></div>
    <div class="bl-tot" id="blTot"></div>
    <div class="err"></div><div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Create statement</button></div></form>`, true);
  const form = Q('form', box);
  const lines = () => QA('.bl-row', form).map((r) => ({ desc: Q('[name=desc]', r).value.trim(), amount: Number(Q('[name=amt]', r).value) || 0 })).filter((l) => l.desc || l.amount);
  const totals = () => {
    const sub = lines().reduce((a, l) => a + Math.round(l.amount * 100), 0), vat = form.vat.checked ? Math.round(sub * 0.12) : 0, ewt = Math.round(sub * Number(form.ewt.value) / 100);
    Q('#blTot', form).innerHTML = `<span>Subtotal <b>₱${peso(sub / 100)}</b></span>${vat ? `<span>VAT <b>₱${peso(vat / 100)}</b></span>` : ''}${ewt ? `<span>Less withholding <b>(₱${peso(ewt / 100)})</b></span>` : ''}<span class="due">Amount due <b>₱${peso((sub + vat - ewt) / 100)}</b></span>`;
  };
  form.oninput = totals; form.onchange = totals;
  Q('#blAdd', form).onclick = () => { Q('#blRows', form).insertAdjacentHTML('beforeend', line()); };
  totals();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = Q('button.btn:not(.ghost)', form); btn.disabled = true;
    try {
      const r = await api('POST', '/api/fees', { client_id: form.client.value, date: form.date.value, due: form.due.value, items: lines(), vat: form.vat.checked, ewt_rate: Number(form.ewt.value), note: form.note.value });
      closeModal(); await render(); toast(`${r.no} created`);
      const fresh = await api('GET', '/api/fees'); const bill = fresh.bills.find((b) => b.id === r.id); if (bill) showBill(bill, fresh.firm);
    } catch (err) { Q('.err', form).textContent = err.message; }
    btn.disabled = false;
  };
}
function showBill(b, firmName) {
  const box = modal(`<div class="soa"><div class="soa-h"><div><div class="soa-firm">${esc(firmName)}</div><div class="muted">Statement of Account</div></div><div class="soa-no"><b>${esc(b.no)}</b><div class="muted">${esc(b.date)}</div></div></div>
    <div class="soa-to"><span class="muted">Bill to</span><b>${esc(b.client)}</b>${b.due ? `<span class="muted">Due on or before <b>${esc(b.due)}</b></span>` : ''}</div>
    <table class="soa-t"><thead><tr><th>Description</th><th class="n">Amount</th></tr></thead><tbody>${b.items.map((i) => `<tr><td>${esc(i.desc)}</td><td class="n">${peso(i.amount)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Subtotal</td><td class="n">${peso(b.subtotal)}</td></tr>${b.vat ? `<tr><td>VAT (12%)</td><td class="n">${peso(b.vat)}</td></tr>` : ''}${b.ewt ? `<tr><td>Less: creditable withholding tax (${b.ewt_rate}%)</td><td class="n">(${peso(b.ewt)})</td></tr>` : ''}
    <tr class="due"><td>Amount due</td><td class="n">₱${peso(b.total)}</td></tr></tfoot></table>
    ${b.ewt ? '<p class="muted small">Please send BIR Form 2307 for the tax withheld.</p>' : ''}${b.note ? `<p class="soa-note">${esc(b.note)}</p>` : ''}
    ${b.paid_at ? `<p><span class="pill">Paid ${esc(b.paid_at)}${b.paid_ref ? ' · ref ' + esc(b.paid_ref) : ''}</span></p>` : ''}</div>
    <div class="actions"><button class="btn ghost" data-close>Close</button><button class="btn" id="soaPr">Print</button></div>`, true);
  Q('#soaPr', box).onclick = printModal;
}

/* ---------- client: journal & books ---------- */
const BOOKS = { '': 'All entries', GJ: 'General Journal', SJ: 'Sales Journal', PJ: 'Purchase Journal', CRB: 'Cash Receipts Book', CDB: 'Cash Disbursements Book' };
let bookSel = '';
VIEWS['c/journal'] = async () => {
  const d = await api('GET', C('/journals') + qs({ from: S.from, to: S.to, book: bookSel })), js = d.entries;
  const rows = js.flatMap((j) => j.lines.map((l, i) => ({ j, l, first: i === 0 })));
  // an incomplete book must say so on screen, on paper and before anyone exports it
  const cut = d.total > js.length ? `<div class="note"><b>Incomplete:</b> this period has ${d.total.toLocaleString()} entries and only the newest ${js.length.toLocaleString()} are listed${js.length ? ` (from ${esc(js[js.length - 1].date)})` : ''}. Choose a shorter date range to see, print or export the earlier ones.</div>` : '';
  page('Journal & Books of Accounts', `<select id="book">${Object.entries(BOOKS).map(([k, v]) => `<option value="${k}"${k === bookSel ? ' selected' : ''}>${v}</option>`).join('')}</select>` + rangeBar() + tools('journal') + `<button class="btn" id="add">New journal entry</button>`,
    cut + table([{ t: 'Date', f: (r) => (r.first ? esc(r.j.date) : '') }, { t: 'Book', f: (r) => (r.first ? esc(r.j.book) : '') }, { t: 'Ref', f: (r) => (r.first ? esc(r.j.ref) : '') },
      { t: 'Account', f: (r) => `<span style="padding-left:${r.l.credit ? 22 : 0}px">${esc(r.l.code)} ${esc(r.l.name)}</span>${r.first && r.j.memo ? `<div class="muted">${esc(r.j.memo)}</div>` : ''}` },
      { t: 'Debit', n: 1, f: (r) => pesoZ(r.l.debit) }, { t: 'Credit', n: 1, f: (r) => pesoZ(r.l.credit) },
      { t: '', f: (r) => (r.first && r.j.source === 'manual' ? `<button class="btn danger small noprint" data-del="${r.j.id}">Delete</button>` : '') }],
      rows, { empty: 'No entries in this period.' }));
  bindRange(render);
  Q('#book').onchange = (e) => { bookSel = e.target.value; render(); };
  Q('#add').onclick = journalForm;
  QA('[data-del]').forEach((b) => (b.onclick = async () => { if (confirm('Delete this journal entry?')) { try { await api('DELETE', C('/journals/' + b.dataset.del)); render(); } catch (err) { toast(err.message); } } }));
};
function journalForm() {
  const opts = '<option value="">Select account</option>' + acctOpts().map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  const line = () => `<div class="jl"><select>${opts}</select><input type="number" step="any" placeholder="Debit"><input type="number" step="any" placeholder="Credit"><button type="button" title="Remove">×</button></div>`;
  const box = modal(`<form><h2>New journal entry</h2><div class="grid"><label>Date<input type="date" name="date" value="${today()}" required></label><label>Reference<input name="ref"></label>
    <label class="full">Memo / explanation<input name="memo"></label></div><div id="jls">${line()}${line()}</div>
    <button type="button" class="btn ghost small" id="addLine">Add line</button> <span id="jtot" class="muted" style="margin-left:10px"></span>
    <div class="err"></div><div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">Post entry</button></div></form>`, true);
  const read = () => QA('.jl', box).map((r) => { const [d, c] = QA('input', r); return { account_id: Q('select', r).value, debit: Number(d.value) || 0, credit: Number(c.value) || 0 }; });
  const tot = () => { const l = read(), d = l.reduce((s, x) => s + x.debit, 0), c = l.reduce((s, x) => s + x.credit, 0); Q('#jtot', box).innerHTML = `Debits ${peso(d)} · Credits ${peso(c)} ${Math.abs(d - c) < 0.005 ? '' : `<b style="color:var(--red)">· Difference ${peso(d - c)}</b>`}`; };
  box.addEventListener('input', tot);
  box.addEventListener('click', (e) => { if (e.target.closest('.jl button')) { e.target.closest('.jl').remove(); tot(); } });
  Q('#addLine', box).onclick = () => Q('#jls', box).insertAdjacentHTML('beforeend', line());
  Q('form', box).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, btn = Q('button.btn:not(.ghost)', f);
    if (btn.disabled) return; btn.disabled = true; // a double click must not post the entry twice
    try { await api('POST', C('/journals'), { date: f.date.value, ref: f.ref.value, memo: f.memo.value, lines: read().filter((l) => l.account_id && (l.debit || l.credit)) }); closeModal(); await refreshMe(); render(); toast('Entry posted'); }
    catch (err) { Q('.err', f).textContent = err.message; }
    finally { btn.disabled = false; }
  };
  tot();
}

/* ---------- client: financial reports ---------- */
let repTab = 'is', glAcct = null;
const REPORTS = { is: 'Income Statement', bs: 'Balance Sheet', tb: 'Trial Balance', gl: 'General Ledger', ar: 'AR Aging', ap: 'AP Aging' };
const secRows = (title, items, total, label) => `<tr class="sec"><td colspan="2">${title}</td></tr>${items.map((r) => `<tr class="sub"><td>${esc(r.code)} ${esc(r.name)}</td><td class="n">${peso(r.amount)}</td></tr>`).join('')}<tr class="total"><td>${label}</td><td class="n">${peso(total)}</td></tr>`;
VIEWS['c/reports'] = async () => {
  const c = client(); let body = '', sub = `${S.from} to ${S.to}`;
  if (repTab === 'is') {
    const r = await api('GET', C('/reports/is') + qs({ from: S.from, to: S.to })), t = r.totals;
    body = `<div class="tw"><table><tbody>${secRows('Revenue', r.revenue, t.revenue, 'Total revenue')}${secRows('Cost of sales', r.cogs, t.cogs, 'Total cost of sales')}
      <tr class="total"><td>Gross profit</td><td class="n">${peso(t.gross)}</td></tr>${secRows('Operating expenses', r.opex, t.opex, 'Total operating expenses')}
      ${r.other.length ? secRows('Other income', r.other, t.other, 'Total other income') : ''}<tr class="total"><td>Net income before income tax</td><td class="n">${peso(t.beforeTax)}</td></tr>
      ${r.taxExp.length ? secRows('Income tax', r.taxExp, t.tax, 'Income tax expense') : ''}<tr class="total"><td>NET INCOME</td><td class="n">${peso(t.net)}</td></tr></tbody></table></div>`;
  } else if (repTab === 'bs') {
    const r = await api('GET', C('/reports/bs') + qs({ to: S.to })), t = r.totals; sub = `As of ${S.to}`;
    const ok = Math.abs(t.assets - t.liabilities - t.equity) < 0.01;
    body = `<div class="tw"><table><tbody>${secRows('Assets', r.assets, t.assets, 'TOTAL ASSETS')}${secRows('Liabilities', r.liabilities, t.liabilities, 'Total liabilities')}${secRows('Equity', r.equity, t.equity, 'Total equity')}
      <tr class="total"><td>TOTAL LIABILITIES AND EQUITY</td><td class="n">${peso(t.liabilities + t.equity)}</td></tr></tbody></table></div>${ok ? '' : '<div class="note">Balance sheet is out of balance. Check manual journal entries.</div>'}`;
  } else if (repTab === 'tb') {
    const r = await api('GET', C('/reports/tb') + qs({ from: S.from, to: S.to }));
    const d = r.rows.reduce((s, x) => s + x.debit, 0), cr = r.rows.reduce((s, x) => s + x.credit, 0);
    body = table([{ t: 'Code', f: (x) => esc(x.code) }, { t: 'Account', f: (x) => esc(x.name) }, { t: 'Debit', n: 1, f: (x) => pesoZ(x.debit) }, { t: 'Credit', n: 1, f: (x) => pesoZ(x.credit) }], r.rows,
      { empty: 'No balances yet.', foot: `<tr class="total"><td colspan="2">Total</td><td class="n">${peso(d)}</td><td class="n">${peso(cr)}</td></tr>` });
  } else if (repTab === 'gl') {
    if (!S.accounts.some((a) => a.id === glAcct)) glAcct = S.accounts[0].id;
    const r = await api('GET', C('/reports/gl') + qs({ from: S.from, to: S.to, account: glAcct }));
    body = `<div class="bar noprint" style="margin-bottom:10px"><select id="glSel">${S.accounts.map((a) => `<option value="${a.id}"${a.id === glAcct ? ' selected' : ''}>${esc(a.code)} - ${esc(a.name)}</option>`).join('')}</select></div>
      <h3>${esc(r.account.code)} ${esc(r.account.name)}</h3>` +
      table([{ t: 'Date', f: (x) => esc(x.date) }, { t: 'Book', f: (x) => esc(x.book) }, { t: 'Ref', f: (x) => esc(x.ref) }, { t: 'Particulars', f: (x) => esc(x.memo) }, { t: 'Debit', n: 1, f: (x) => pesoZ(x.debit) }, { t: 'Credit', n: 1, f: (x) => pesoZ(x.credit) }, { t: 'Balance', n: 1, f: (x) => peso(x.balance) }],
        [{ date: '', memo: 'Opening balance', balance: r.opening }].concat(r.rows), { foot: `<tr class="total"><td colspan="6">Closing balance</td><td class="n">${peso(r.closing)}</td></tr>` });
  } else {
    const r = await api('GET', C('/reports/aging') + qs({ kind: repTab })); sub = `As of ${today()}`;
    const b = [0, 0, 0, 0]; r.forEach((x) => (b[x.bucket] += x.balance));
    const col = (i) => ({ n: 1, t: ['0-30 days', '31-60', '61-90', 'Over 90'][i], f: (x) => (x.bucket === i ? peso(x.balance) : '') });
    body = table([{ t: 'Date', f: (x) => esc(x.date) }, { t: 'Ref', f: (x) => esc(x.ref) }, { t: repTab === 'ar' ? 'Customer' : 'Supplier', f: (x) => esc(x.contact || '-') }, { t: 'Age', n: 1, f: (x) => x.days + 'd' }, col(0), col(1), col(2), col(3)], r,
      { empty: repTab === 'ar' ? 'No outstanding receivables.' : 'No outstanding payables.', foot: `<tr class="total"><td colspan="4">Total ${peso(b.reduce((s, x) => s + x, 0))}</td>${b.map((x) => `<td class="n">${peso(x)}</td>`).join('')}</tr>` });
  }
  page('Financial Reports', rangeBar() + tools(repTab),
    `<div class="tabs">${Object.entries(REPORTS).map(([k, v]) => `<button data-tab="${k}"${k === repTab ? ' class="on"' : ''}>${v}</button>`).join('')}</div>
    <div class="center" style="margin-bottom:12px"><b>${esc(c.name)}</b><br>${REPORTS[repTab]}<br><span class="muted">${sub}</span></div>${body}`);
  bindRange(render);
  QA('[data-tab]').forEach((b) => (b.onclick = () => { repTab = b.dataset.tab; render(); }));
  const g = Q('#glSel'); if (g) g.onchange = () => { glAcct = Number(g.value); render(); };
};

/* ---------- client: BIR tax from books ---------- */
let taxTab = 'income';
const kv = (rows) => `<div class="tw"><table class="result"><tbody>${rows.map(([l, v, b]) => `<tr${b ? ' class="total"' : ''}><td>${l}</td><td class="n">${typeof v === 'number' ? peso(v) : esc(v)}</td></tr>`).join('')}</tbody></table></div>`;
const METHOD = { itemized: 'Itemized deductions', osd: 'OSD (40%)', '8pct': '8% option' };
VIEWS['c/tax'] = async () => {
  const c = client(), p = qs({ year: S.year, q: S.q }), intl = isIntl(), TN = taxName(); let body = '';
  const TABS = intl ? { vat: `${esc(TN)} Return`, ewt: 'Withholding Tax', cwt: 'Tax Withheld by Customers' } : { income: 'Income Tax', vat: 'VAT (2550Q)', pt: 'Percentage Tax (2551Q)', ewt: 'EWT (1601-EQ / QAP)', cwt: 'Tax Withheld by Customers (SAWT)', slsp: 'SLSP' };
  if (!TABS[taxTab]) taxTab = intl ? 'vat' : 'income';
  if (taxTab === 'income') {
    const r = await api('GET', C('/tax/income') + p), x = r.result, i = r.input;
    const rows = [['Gross sales / receipts', i.sales]];
    if (r.entity === 'individual' && x.method === '8pct') rows.push(['Other non-operating income', i.otherIncome], ['Less: exempt amount', i.sales + i.otherIncome - x.base], ['Taxable base', x.base, 1], ['Income tax due (8%)', x.taxDue, 1]);
    else if (r.entity === 'individual') rows.push([x.method === 'osd' ? 'Less: OSD (40%)' : 'Less: cost of sales and expenses', x.deduction], ['Add: other income', i.otherIncome], ['Taxable income', x.taxableIncome, 1], ['Income tax due (graduated rates)', x.taxDue, 1]);
    else rows.push(['Less: cost of sales', i.cogs], ['Add: other income', i.otherIncome], ['Gross income', x.grossIncome, 1], [x.method === 'osd' ? 'Less: OSD (40% of gross income)' : 'Less: deductions', x.deduction], ['Taxable income', x.taxableIncome, 1],
      [`RCIT (${x.rate * 100}%)`, x.rcit], ['MCIT (2%)', x.mcit], [`Income tax due (${x.basis})`, x.taxDue, 1]);
    rows.push(['Less: creditable tax withheld (2307)', x.credits], ['Tax still due (before prior quarter payments)', x.payable, 1]);
    body = `<div class="info">BIR Form <b>${r.form}</b> · cumulative from ${r.range.ytdFrom} to ${r.range.to} · ${METHOD[x.method]}</div><div class="cols"><div>${kv(rows)}${x.notes.map((n) => `<p class="muted">${esc(n)}</p>`).join('')}
      <p class="muted">Deduct income tax already paid in previous quarters of the year to get the amount payable for this return.</p></div>
      ${r.compare ? `<div><h3>Which method is lowest?</h3>${table([{ t: 'Method', f: (m) => METHOD[m.method] + (m.method === '8pct' && !m.eligible ? ' <span class="pill red">not eligible</span>' : '') }, { t: 'Taxable base', n: 1, f: (m) => peso(m.method === '8pct' ? m.base : m.taxableIncome) }, { t: 'Income tax', n: 1, f: (m) => peso(m.taxDue) }], r.compare)}
        <p class="muted">The 8% option also replaces the 3% percentage tax. The method is chosen in the first quarter return and is irrevocable for the year.</p></div>` : ''}</div>`;
  } else if (taxTab === 'vat') {
    const r = await api('GET', C('/tax/vat') + p);
    body = (r.registered ? '' : `<div class="note">This client ${intl ? 'does not charge ' + esc(TN) : 'is not VAT-registered'}. Shown for reference only.</div>`) + `<div class="cols"><div>${kv([[`${intl ? 'Taxable' : 'VATable'} sales (net)`, r.sales.vatable.net], ['Zero-rated sales', r.sales.zero.net], ['Exempt sales', r.sales.exempt.net], [`Output ${esc(TN)} (${r.rate}%)`, r.outputVat, 1],
      ...r.purchases.map((x) => [`Purchases of ${x.category} (net) · input ${esc(TN)} ${peso(x.vat)}`, x.net]), [`Purchases with no claimable input ${esc(TN)}`, r.nonCreditable], [`Input ${esc(TN)} for the quarter`, r.inputVat, 1],
      [r.net >= 0 ? `${esc(TN).toUpperCase()} PAYABLE` : `EXCESS INPUT ${esc(TN).toUpperCase()} (carry over)`, Math.abs(r.net), 1]])}</div><div><p class="muted">Quarter ${r.range.q}, ${r.range.year} (${r.range.from} to ${r.range.to}). ${intl ? 'Amounts are in ' + esc(c.currency) + '. Filing periods and rules differ per country, so use these totals as the basis for the local return.' : 'Add any excess input VAT carried over from the previous quarter and VAT withheld (2307 from government) before filing.'}</p></div></div>`;
  } else if (taxTab === 'pt') {
    const r = await api('GET', C('/tax/pt') + p);
    body = (r.applicable ? '' : `<div class="note">Percentage tax does not apply to this client (${TAXLABEL[c.tax_type]}). Shown for reference only.</div>`) +
      `<div class="cols"><div>${kv([...r.months.map((m) => [`Gross sales / receipts, ${m.month}`, m.gross]), ['Total taxable sales / receipts', r.gross, 1], ['Percentage tax due (3%)', r.tax, 1]])}</div><div></div></div>`;
  } else if (taxTab === 'ewt') {
    const r = await api('GET', C('/tax/ewt') + p);
    body = `<h3>${intl ? 'Summary by rate' : 'Summary by ATC (1601-EQ)'}</h3>` + table([{ t: 'ATC', f: (x) => esc(x.atc) }, { t: 'Rate', n: 1, f: (x) => Number(x.rate) + '%' }, { t: 'Tax base', n: 1, f: (x) => peso(x.base) }, { t: 'Tax withheld', n: 1, f: (x) => peso(x.ewt) }], r.byAtc,
      { empty: 'No expanded withholding tax this quarter.', foot: `<tr class="total"><td colspan="3">Total tax withheld for the quarter</td><td class="n">${peso(r.byAtc.reduce((s, x) => s + x.ewt, 0))}</td></tr>` }) +
      `<h3 style="margin-top:18px">${intl ? 'By payee' : 'Alphalist of payees (QAP)'}</h3>` + table([{ t: 'Payee', f: (x) => esc(x.name || '-') }, { t: 'TIN', f: (x) => esc(x.tin) }, { t: 'ATC', f: (x) => esc(x.atc) }, { t: 'Income payment', n: 1, f: (x) => peso(x.base) }, { t: 'Tax withheld', n: 1, f: (x) => peso(x.ewt) },
        { t: '', f: (x) => (x.contact_id && !intl ? `<button class="btn ghost small noprint" data-2307="${x.contact_id}">2307</button>` : '') }], r.bySupplier, { empty: 'No payees.' });
  } else if (taxTab === 'cwt') {
    const r = await api('GET', C('/tax/cwt') + p);
    body = table([{ t: 'Withholding agent (customer)', f: (x) => esc(x.name || '-') }, { t: 'TIN', f: (x) => esc(x.tin) }, { t: 'Income payment', n: 1, f: (x) => peso(x.base) }, { t: 'Tax withheld', n: 1, f: (x) => peso(x.cwt) }], r.rows,
      { empty: 'No tax withheld by customers this quarter.', foot: `<tr class="total"><td colspan="3">Total creditable tax withheld</td><td class="n">${peso(r.rows.reduce((s, x) => s + x.cwt, 0))}</td></tr>` });
  } else {
    if (!has('slsp')) body = `<div class="card"><h3>Summary List of Sales and Purchases</h3><p class="muted">SLSP is available on the Pro and Firm plans.</p><a class="btn" href="#/billing">See plans</a></div>`;
    else {
      const r = await api('GET', C('/tax/slsp') + p);
      const cols = (who) => [{ t: who, f: (x) => esc(x.name || 'No name') }, { t: 'TIN', f: (x) => esc(x.tin) }, { t: 'Exempt', n: 1, f: (x) => pesoZ(x.exempt) }, { t: 'Zero-rated', n: 1, f: (x) => pesoZ(x.zero) }, { t: 'Taxable (net)', n: 1, f: (x) => pesoZ(x.taxable) }, { t: 'VAT', n: 1, f: (x) => pesoZ(x.vat) }, { t: 'Gross', n: 1, f: (x) => peso(x.gross) }];
      body = `<h3>Summary List of Sales</h3>${table(cols('Customer'), r.sales, { empty: 'No sales.' })}<h3 style="margin-top:18px">Summary List of Purchases</h3>${table(cols('Supplier'), r.purchases, { empty: 'No purchases.' })}`;
    }
  }
  page(intl ? 'Sales Tax & Withholding — from the books' : 'BIR Tax — from the books', quarterBar() + tools('tax-' + taxTab), `<div class="tabs">${Object.entries(TABS).map(([k, v]) => `<button data-tab="${k}"${k === taxTab ? ' class="on"' : ''}>${v}</button>`).join('')}</div>${body}`);
  bindQuarter(render);
  QA('[data-tab]').forEach((b) => (b.onclick = () => { taxTab = b.dataset.tab; render(); }));
  QA('[data-2307]').forEach((b) => (b.onclick = () => show2307(b.dataset['2307'])));
};
async function show2307(contact) {
  let r; try { r = await api('GET', C('/tax/2307') + qs({ year: S.year, q: S.q, contact })); } catch { return; }
  const m = (row, n) => (row.monthInQuarter === n ? peso(row.base) : '');
  const tot = r.rows.reduce((s, x) => s + x.ewt, 0);
  modal(`<h2>Certificate of Creditable Tax Withheld at Source — BIR Form 2307 (data sheet)</h2>
    <p>For the period <b>${r.range.from}</b> to <b>${r.range.to}</b></p>
    <div class="cols"><div><b>Payee</b><br>${esc(r.payee.name)}<br>TIN: ${esc(r.payee.tin || '________________')}<br>${esc(r.payee.address || '')}</div><div><b>Payor (withholding agent)</b><br>${esc(r.payor.name)}<br>TIN: ${esc(r.payor.tin || '________________')}<br>${esc(r.payor.address || '')}</div></div><br>
    ${table([{ t: 'ATC', f: (x) => esc(x.atc) }, { t: '1st month', n: 1, f: (x) => m(x, 1) }, { t: '2nd month', n: 1, f: (x) => m(x, 2) }, { t: '3rd month', n: 1, f: (x) => m(x, 3) }, { t: 'Total', n: 1, f: (x) => peso(x.base) }, { t: 'Tax withheld', n: 1, f: (x) => peso(x.ewt) }], r.rows,
      { foot: `<tr class="total"><td colspan="5">Total tax withheld for the quarter</td><td class="n">${peso(tot)}</td></tr>` })}
    <p class="muted">Use these figures to prepare the official BIR Form 2307 for signature.</p>
    <div class="actions noprint"><button class="btn ghost" data-close>Close</button><button class="btn" id="p2307">Print</button></div>`, true);
  Q('#p2307').onclick = () => { document.body.classList.add('print-modal'); window.print(); };
}

/* ---------- client: filing center ---------- */
const EBIR_URL = 'https://www.bir.gov.ph/ebirforms';
function ebirPanel() {
  const e = S.ebir;
  if (!e || !e.local) return `<div class="card noprint" style="margin-bottom:14px"><h3 style="margin-bottom:4px">eBIRForms</h3><p class="muted" style="margin:0">Returns are submitted from the BIR's Offline eBIRForms Package on your own computer. Copy the figures below into the matching form there. No eBIRForms yet? It is free from the BIR.</p>
    <div class="bar" style="margin-top:10px"><a class="btn ghost small" href="${EBIR_URL}" target="_blank" rel="noopener">Download eBIRForms (bir.gov.ph)</a><a class="btn ghost small" href="#/help">How to install</a></div></div>`;
  if (!e.installed) return `<div class="card noprint" style="margin-bottom:14px"><h3 style="margin-bottom:4px">eBIRForms <span class="pill gray">not installed on this computer</span></h3>
    <p class="muted" style="margin:0 0 10px">Returns are submitted from the BIR's Offline eBIRForms Package. Download it from the BIR website, run the installer, then reload this page.</p>
    <div class="bar"><a class="btn ghost small" href="${EBIR_URL}" target="_blank" rel="noopener">Download eBIRForms (bir.gov.ph)</a><a class="btn ghost small" href="#/help">How to install</a></div></div>`;
  const saved = e.saved.slice(0, 6);
  return `<div class="card noprint" style="margin-bottom:14px"><div class="page-head" style="margin-bottom:8px"><h3 style="margin:0">eBIRForms <span class="pill">connected${e.version ? ' · v' + esc(e.version) : ''}</span></h3><div class="bar"><a class="btn ghost small" href="${EBIR_URL}" target="_blank" rel="noopener">Check for updates</a><button class="btn small" id="ebOpen">Open eBIRForms</button></div></div>
    <p class="muted" style="margin:0">${e.profiles.length} taxpayer profile(s) and ${e.saved.length} saved form(s) found. ATC codes and RDO list are read from eBIRForms, so they match what the forms accept.</p>
    ${saved.length ? `<div style="margin-top:10px">${saved.map((f) => `<div><b>${esc(f.name)}</b> <span class="muted">saved ${esc(f.modified.slice(0, 16).replace('T', ' '))}</span></div>`).join('')}</div>` : ''}</div>`;
}
function downloadDat(file) {
  const bytes = Uint8Array.from(file.content, (ch) => { const c = ch.charCodeAt(0); return c < 256 ? c : 63; }); // single-byte file, as the BIR modules expect
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })); a.download = file.name; a.click(); URL.revokeObjectURL(a.href);
}
VIEWS['c/filing'] = async () => {
  if (isIntl()) return page('Filing Center', '', '<div class="card empty">The Filing Center prepares Philippine BIR returns, so it is not available for international clients.</div>');
  const d = await api('GET', C('/filing') + qs({ year: S.year, q: S.q }));
  const line = ([l, v, k]) => (k === 2 ? `<tr class="sec"><td colspan="2">${esc(l)}</td></tr>` : `<tr${k ? ' class="total"' : ''}><td>${esc(l)}</td><td class="n">${typeof v === 'number' ? peso(v) : esc(v)}</td></tr>`);
  const sheets = d.sheets.map((s, i) => { const f = s.filing; return `<div class="card" style="margin-bottom:16px;page-break-inside:avoid">
    <div class="page-head" style="margin-bottom:12px"><div><h2 style="margin:0">BIR Form ${esc(s.form)} <span class="muted" style="font-weight:500">· ${esc(s.title)}</span></h2>
      <div class="muted" style="margin-top:3px">${esc(s.period)}${f ? ` · due ${esc(f.due_date)} ${dueTag(f.due_date, f.status)}${f.ref_no ? ' · ref ' + esc(f.ref_no) : ''}` : ''}</div></div>
      <div class="bar"><button class="btn ghost small" data-copy="${i}">Copy figures</button><button class="btn ghost small" data-how="${i}">How to file</button>${f ? `<button class="btn small" data-filed="${i}">${f.status === 'filed' ? 'Edit filing record' : 'Mark as filed'}</button>` : ''}</div></div>
    <div class="tw" style="box-shadow:none"><table><tbody>${s.lines.map(line).join('')}</tbody></table></div>
    ${s.notes.length ? `<ul class="muted" style="margin:10px 0 0;padding-left:18px">${s.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`; }).join('');
  const warnCount = d.files.reduce((a, f) => a + f.warnings.length, 0);
  const files = d.locked ? `<div class="card"><h3>BIR DAT files</h3><p class="muted">RELIEF (SLSP), QAP and SAWT DAT files are available on the Pro and Firm plans.</p><a class="btn" href="#/billing">See plans</a></div>`
    : table([{ t: 'File', f: (f) => `<b>${esc(f.name)}</b><div class="muted">${esc(f.kind)}</div>${f.warnings.map((w) => `<div style="color:var(--amber)">⚠ ${esc(w)}</div>`).join('')}` }, { t: 'Records', n: 1, f: (f) => f.records },
        { t: 'Layout', f: (f) => (f.verified ? '<span class="pill">per BIR layout</span>' : '<span class="pill amber">check in module</span>') }, { t: '', f: (f) => `<button class="btn small" data-dl="${d.files.indexOf(f)}">Download</button>` }], d.files,
        { empty: 'No DAT files for this quarter: there are no transactions that need a summary list or alphalist.' }) +
      `<div class="info" style="margin-top:12px"><b>How to submit the DAT files</b><ol style="margin:6px 0 0;padding-left:20px"><li>Download the file and keep the file name as it is.</li>
        <li>Open it in the BIR validation module: <b>RELIEF</b> for the sales and purchases lists, <b>Alphalist Data Entry and Validation Module</b> for QAP and SAWT. Fix anything it flags here, then download again.</li>
        <li>Email the validated file to <b>esubmission@bir.gov.ph</b> and keep the BIR confirmation email with the return.</li></ol></div>`;
  page('Filing Center', quarterBar() + '<button class="btn ghost small" onclick="window.print()">Print worksheets</button>',
    `<div class="info">Everything needed to file this quarter: figures arranged the way the BIR forms ask for them, and the DAT attachments. The BIR does not allow outside software to submit returns, so the last step is still done in eBIRForms or eFPS.</div>
    ${ebirPanel()}
    ${d.checks.map((x) => `<div class="note">${esc(x)}</div>`).join('')}
    <h2>Returns for Quarter ${d.range.q}, ${d.range.year}</h2>${sheets || '<div class="card empty">No returns apply for this quarter.</div>'}
    <h2 class="noprint" style="margin-top:22px">Attachments (DAT files)${warnCount ? ` <span class="pill amber">${warnCount} to fix</span>` : ''}</h2><div class="noprint">${files}</div>`);
  bindQuarter(render);
  const eb = Q('#ebOpen'); if (eb) eb.onclick = async () => { try { await api('POST', '/api/ebir/open'); toast('Opening eBIRForms...'); } catch (e) { toast(e.message); } };
  QA('[data-dl]').forEach((b) => (b.onclick = () => downloadDat(d.files[b.dataset.dl])));
  QA('[data-copy]').forEach((b) => (b.onclick = async () => {
    const s = d.sheets[b.dataset.copy];
    const text = [`BIR Form ${s.form} - ${s.period}`].concat(s.lines.map(([l, v]) => (v == null ? l : `${l}\t${typeof v === 'number' ? v.toFixed(2) : v}`))).join('\n');
    try { await navigator.clipboard.writeText(text); toast('Figures copied'); } catch { toast('Copy is blocked by the browser. Use Print instead.'); }
  }));
  QA('[data-how]').forEach((b) => (b.onclick = () => { const s = d.sheets[b.dataset.how]; modal(`<h2>How to file BIR Form ${esc(s.form)}</h2><ol style="padding-left:20px;margin:0">${s.how.map((x) => `<li style="margin-bottom:8px">${esc(x)}</li>`).join('')}</ol><div class="actions"><button class="btn" data-close>Got it</button></div>`); }));
  QA('[data-filed]').forEach((b) => (b.onclick = () => {
    const f = d.sheets[b.dataset.filed].filing;
    openForm({ title: `${f.form} — ${f.period}`, values: Object.assign({}, f, { status: 'filed', filed_date: f.filed_date || today(), amount: f.amount == null ? '' : f.amount / 100 }), fields: [
      { k: 'status', label: 'Status', type: 'select', options: [['filed', 'Filed'], ['pending', 'Pending']] }, { k: 'filed_date', label: 'Date filed', type: 'date' },
      { k: 'amount', label: 'Amount paid', type: 'text' }, { k: 'ref_no', label: 'Reference / confirmation no.', hint: 'From the BIR confirmation email or the payment receipt.' }],
      onSubmit: async (v) => { await api('PUT', C('/filings/' + f.id), v); render(); toast('Filing recorded'); } });
  }));
};

/* ---------- client: compliance, accounts, contacts ---------- */
VIEWS['c/compliance'] = async () => {
  if (isIntl()) return page('Compliance tracker', '', '<div class="card empty">The compliance calendar follows the Philippine BIR schedule, so it is not generated for international clients.</div>');
  const rows = await api('GET', C('/filings') + qs({ year: S.year }));
  page('Compliance tracker', `<select id="qYear">${[YEAR - 1, YEAR, YEAR + 1].map((y) => `<option${y === S.year ? ' selected' : ''}>${y}</option>`).join('')}</select>` + tools('compliance'),
    table([{ t: 'Due date', f: (r) => esc(r.due_date) }, { t: 'Status', f: (r) => dueTag(r.due_date, r.status) }, { t: 'Form', f: (r) => `<b>${esc(r.form)}</b>` }, { t: 'Period', f: (r) => esc(r.period) }, { t: 'Description', f: (r) => esc(r.descr) },
      { t: 'Filed on', f: (r) => esc(r.filed_date || '') }, { t: 'Amount paid', n: 1, f: (r) => (r.amount == null ? '' : peso(r.amount)) }, { t: 'Reference', f: (r) => esc(r.ref_no || '') },
      { t: '', f: (r) => `<button class="btn ghost small noprint" data-f="${r.id}">${r.status === 'filed' ? 'Edit' : 'Mark filed'}</button>` }], rows, { empty: 'No filings for this year.' }) +
    `<p class="muted">Generated from the client's tax profile (edit it under Clients). Regular BIR deadlines; dates on weekends or holidays move to the next working day.</p>`);
  bindQuarter(render);
  QA('[data-f]').forEach((b) => (b.onclick = () => {
    const f = rows.find((r) => r.id == b.dataset.f);
    openForm({ title: `${f.form} — ${f.period}`, values: Object.assign({}, f, { status: 'filed', filed_date: f.filed_date || today(), amount: f.amount ?? '' }), fields: [
      { k: 'status', label: 'Status', type: 'select', options: [['filed', 'Filed'], ['pending', 'Pending']] }, { k: 'filed_date', label: 'Date filed', type: 'date' },
      { k: 'amount', label: 'Amount paid', type: 'text' }, { k: 'ref_no', label: 'Reference / confirmation no.' }, { k: 'notes', label: 'Notes', type: 'textarea', full: true }],
      onSubmit: async (v) => { await api('PUT', C('/filings/' + f.id), v); render(); } });
  }));
};
VIEWS['c/accounts'] = async () => {
  page('Chart of Accounts', tools('accounts') + `<button class="btn" id="add">Add account</button>`,
    table([{ t: 'Code', f: (a) => esc(a.code) }, { t: 'Account name', f: (a) => esc(a.name) + (a.active ? '' : ' <span class="pill gray">inactive</span>') }, { t: 'Type', f: (a) => esc(a.type) + (a.subtype ? ` <span class="muted">(${esc(a.subtype)})</span>` : '') },
      { t: '', f: (a) => `<span class="noprint"><button class="btn ghost small" data-edit="${a.id}">Rename</button> <button class="btn ghost small" data-tog="${a.id}">${a.active ? 'Deactivate' : 'Activate'}</button>${a.system_key ? '' : ` <button class="btn danger small" data-del="${a.id}">Delete</button>`}</span>` }], S.accounts));
  Q('#add').onclick = () => openForm({ title: 'Add account', fields: [{ k: 'code', label: 'Code', req: true }, { k: 'name', label: 'Account name', req: true },
    { k: 'type', label: 'Type', type: 'select', options: [['asset', 'Asset'], ['liability', 'Liability'], ['equity', 'Equity'], ['income', 'Income'], ['expense', 'Expense']] },
    { k: 'subtype', label: 'Special handling', type: 'select', options: [['', 'None'], ['cash', 'Cash / bank account (asset)'], ['cogs', 'Cost of sales (expense)'], ['other', 'Other income (income)']] }],
    onSubmit: async (v) => { await api('POST', C('/accounts'), v); render(); } });
  const find = (id) => S.accounts.find((a) => a.id == id);
  QA('[data-edit]').forEach((b) => (b.onclick = () => openForm({ title: 'Rename account', fields: [{ k: 'name', label: 'Account name', req: true, full: true }], values: find(b.dataset.edit), onSubmit: async (v) => { await api('PUT', C('/accounts/' + b.dataset.edit), { name: v.name, active: !!find(b.dataset.edit).active }); render(); } })));
  QA('[data-tog]').forEach((b) => (b.onclick = async () => { const a = find(b.dataset.tog); await api('PUT', C('/accounts/' + a.id), { name: a.name, active: !a.active }); render(); }));
  QA('[data-del]').forEach((b) => (b.onclick = async () => { try { await api('DELETE', C('/accounts/' + b.dataset.del)); render(); } catch (e) { toast(e.message); } }));
};
VIEWS['c/contacts'] = async () => {
  const F = [{ k: 'kind', label: 'Type', type: 'select', options: [['customer', 'Customer'], ['supplier', 'Supplier']] }, { k: 'name', label: 'Registered name', req: true }, { k: 'tin', label: 'TIN' }, { k: 'address', label: 'Address', full: true }];
  page('Customers & Suppliers', tools('contacts') + `<button class="btn" id="add">Add contact</button>`,
    table([{ t: 'Name', f: (k) => esc(k.name) }, { t: 'Type', f: (k) => `<span class="pill ${k.kind === 'supplier' ? 'amber' : ''}">${k.kind}</span>` }, { t: 'TIN', f: (k) => esc(k.tin) }, { t: 'Address', f: (k) => esc(k.address) },
      { t: '', f: (k) => `<span class="noprint"><button class="btn ghost small" data-edit="${k.id}">Edit</button> <button class="btn danger small" data-del="${k.id}">Delete</button></span>` }], S.contacts, { empty: 'Contacts are added automatically when you record sales and purchases.' }));
  Q('#add').onclick = () => openForm({ title: 'Add contact', fields: F, onSubmit: async (v) => { await api('POST', C('/contacts'), v); render(); } });
  QA('[data-edit]').forEach((b) => (b.onclick = () => openForm({ title: 'Edit contact', fields: F.slice(1), values: S.contacts.find((k) => k.id == b.dataset.edit), onSubmit: async (v) => { await api('PUT', C('/contacts/' + b.dataset.edit), v); render(); } })));
  QA('[data-del]').forEach((b) => (b.onclick = async () => { try { await api('DELETE', C('/contacts/' + b.dataset.del)); render(); } catch (e) { toast(e.message); } }));
};

/* ---------- BIR calculators ---------- */
const N = (k, label, def = 0, extra) => Object.assign({ k, label, type: 'number', def }, extra);
const pct = (x) => x * 100 + '%';
const CALCS = [
  { id: 'ind', title: 'Income Tax — Individual', note: 'Self-employed, professionals and mixed-income earners. Graduated rates effective 2023 (TRAIN). Compares itemized, OSD and the 8% option.',
    fields: [N('sales', 'Gross sales / receipts (annual or year-to-date)'), N('cogs', 'Cost of sales'), N('expenses', 'Operating expenses (itemized)'), N('otherIncome', 'Other non-operating income'), N('compensation', 'Taxable compensation income (if mixed-income)'), N('cwt', 'Creditable tax withheld (2307)'), N('paid', 'Tax paid in previous quarters')],
    run: (v) => {
      const all = Tax.compareIndividual(v), elig = all.filter((m) => m.method !== '8pct' || m.eligible), best = elig.reduce((a, b) => (b.taxDue < a.taxDue ? b : a));
      const rows = [];
      for (const m of all) rows.push([`<b>${METHOD[m.method]}</b>${m === best ? ' <span class="pill">lowest</span>' : ''}${m.method === '8pct' && !m.eligible ? ' <span class="pill red">not eligible</span>' : ''}`, ''],
        [m.method === '8pct' ? 'Taxable base (gross less ₱250,000 if purely self-employed)' : 'Taxable income', m.method === '8pct' ? m.base + (v.compensation || 0) : m.taxableIncome], ['Income tax due', m.taxDue], ['Tax payable after credits', m.payable, 1]);
      if (v.sales > 0 && v.sales <= 3000000) rows.push(['Percentage tax (3%) if NOT on 8% and non-VAT', Tax.percentageTax(v.sales)]);
      return rows;
    } },
  { id: 'corp', title: 'Income Tax — Corporation', note: 'CREATE Act: 25% regular rate, 20% for net taxable income up to ₱5M with total assets (excluding land) up to ₱100M. MCIT is 2% of gross income.',
    fields: [N('sales', 'Gross sales / revenue'), N('cogs', 'Cost of sales / services'), N('expenses', 'Allowable deductions'), N('otherIncome', 'Other taxable income'), N('totalAssets', 'Total assets, excluding land'),
      { k: 'method', label: 'Deduction method', type: 'select', options: [['itemized', 'Itemized'], ['osd', 'OSD (40% of gross income)']] }, { k: 'applyMcit', label: 'Subject to MCIT (4th year of operations onward)', type: 'checkbox', full: true },
      N('excessMcit', 'Excess MCIT from prior years'), N('cwt', 'Creditable tax withheld (2307)'), N('paid', 'Tax paid in previous quarters')],
    run: (v) => { const r = Tax.corporate(v); return [['Gross income', r.grossIncome], ['Less: deductions', r.deduction], ['Net taxable income', r.taxableIncome, 1], [`RCIT at ${pct(r.rate)}`, r.rcit], ['MCIT at 2%', r.mcit], [`Income tax due (${r.basis})`, r.taxDue, 1], ['Less: tax credits and payments', r.credits], ['Income tax payable', r.payable, 1]]; } },
  { id: 'vat', title: 'VAT (2550Q)', note: 'Enter amounts net of VAT. VAT is 12%; the registration threshold is ₱3,000,000 gross sales.',
    fields: [N('vatableSales', 'VATable sales (net of VAT)'), N('zeroRated', 'Zero-rated sales'), N('exempt', 'Exempt sales'), N('vatablePurchases', 'Purchases with input VAT (net of VAT)'), N('otherInputVat', 'Other allowable input VAT'), N('carryOver', 'Excess input VAT from previous quarter'), N('vatWithheld', 'VAT withheld / other credits')],
    run: (v) => { const r = Tax.vat(v); return [['Total sales', r.totalSales], ['Output VAT (12%)', r.outputVat], ['Input VAT for the quarter', r.inputVat], ['Total available input VAT', r.totalInput], ['VAT payable', r.payable, 1], ['Excess input VAT to carry over', r.excessInput]]; } },
  { id: 'vatx', title: 'VAT Inclusive / Exclusive', note: 'Quick split of an amount into its net and VAT portions.',
    fields: [N('amount', 'Amount'), { k: 'inclusive', label: 'Amount already includes VAT', type: 'checkbox', def: true, full: true }],
    run: (v) => { const r = Tax.vatSplit(v.amount, v.inclusive); return [['Net of VAT', r.net], ['VAT (12%)', r.vat], ['Gross (VAT-inclusive)', r.gross, 1]]; } },
  { id: 'pt', title: 'Percentage Tax (2551Q)', note: 'Non-VAT taxpayers under Sec. 116: 3% of quarterly gross sales or receipts. Not due from taxpayers on the 8% income tax option.',
    fields: [N('gross', 'Gross sales / receipts for the quarter'), N('rate', 'Rate (%)', 3)], run: (v) => [['Percentage tax due', Tax.percentageTax(v.gross, v.rate), 1]] },
  { id: 'pay', title: 'Payroll & Withholding on Compensation', note: 'Revised withholding tax table effective 2023. SSS 15% (EE 5% / ER 10%, MSC ₱5,000-₱35,000), PhilHealth 5% shared equally (₱10,000-₱100,000), Pag-IBIG 2% each on up to ₱10,000.',
    fields: [N('monthlyBasic', 'Monthly basic salary'), { k: 'period', label: 'Pay period', type: 'select', options: [['monthly', 'Monthly'], ['semimonthly', 'Semi-monthly'], ['weekly', 'Weekly'], ['daily', 'Daily']] },
      N('overtime', 'Overtime and other taxable pay (this period)'), N('taxableAllowance', 'Taxable allowances (this period)'), N('nonTaxable', 'Non-taxable / de minimis (this period)'), N('absences', 'Absences / tardiness deduction'),
      { k: 'minimumWage', label: 'Minimum wage earner (exempt from withholding)', type: 'checkbox', full: true }, { k: 'noContrib', label: 'No SSS / PhilHealth / Pag-IBIG deduction this period', type: 'checkbox', full: true }],
    run: (v) => { const r = Tax.payroll(v); return [['Basic pay this period', r.basic], ['Gross pay', r.grossPay, 1], [`SSS, employee share (monthly, MSC ${peso(r.sss.msc)})`, r.sss.ee], ['PhilHealth, employee share (monthly)', r.philhealth.ee], ['Pag-IBIG, employee share (monthly)', r.pagibig.ee],
      ['Employee contributions this period', r.eeContrib], ['Taxable compensation', r.taxable], ['Withholding tax', r.tax, 1], ['NET PAY', r.netPay, 1], ['Employer share this period (SSS + EC, PhilHealth, Pag-IBIG)', r.erContrib]]; } },
  { id: 'ewt', title: 'Expanded Withholding Tax', note: 'EWT is computed on the amount net of VAT (RR 11-2018).',
    fields: [N('amount', 'Invoice amount'), { k: 'inclusive', label: 'Amount includes 12% VAT', type: 'checkbox', full: true },
      { k: 'atc', label: 'Nature of payment (ATC)', type: 'select', full: true, options: Tax.ATC.slice(1).map((a) => [a.code, `${a.code} · ${a.rate}% · ${a.desc}`]) }],
    run: (v) => { const a = Tax.ATC.find((x) => x.code === v.atc) || Tax.ATC[1], r = Tax.ewt(v.amount, a.rate, v.inclusive); return [['Tax base (net of VAT)', r.base], ['VAT', r.vat], [`Tax to withhold (${a.rate}%)`, r.tax, 1], ['Net amount payable to supplier', r.netPayment, 1]]; } },
  { id: 'pen', title: 'Penalties for Late Filing', note: 'Regular: 25% surcharge and 12% interest per year. Micro and small taxpayers under the EOPT Act (RA 11976): 10% surcharge and 6% interest. Add the compromise penalty from the BIR schedule.',
    fields: [N('taxDue', 'Basic tax due'), { k: 'dueDate', label: 'Due date', type: 'date', def: today() }, { k: 'payDate', label: 'Date of payment', type: 'date', def: today() },
      { k: 'tier', label: 'Taxpayer classification', type: 'select', options: [['medium', 'Medium / large (₱20M gross sales and above)'], ['small', 'Small (₱3M to under ₱20M)'], ['micro', 'Micro (under ₱3M)']] }, N('compromise', 'Compromise penalty'), { k: 'fraud', label: 'Willful neglect or fraudulent return (50% surcharge)', type: 'checkbox', full: true }],
    run: (v) => { const r = Tax.penalties(v); return [['Days late', String(r.days)], [`Surcharge (${pct(r.surchargeRate)})`, r.surcharge], [`Interest (${pct(r.interestRate)} per year)`, r.interest], ['Compromise penalty', r.compromise], ['TOTAL AMOUNT PAYABLE', r.total, 1]]; } },
  { id: '13th', title: '13th Month Pay', note: '13th month pay is total basic salary earned in the year divided by 12. 13th month and other benefits are tax-exempt up to ₱90,000.',
    fields: [N('totalBasic', 'Total basic salary earned during the year'), N('otherBenefits', 'Other bonuses and benefits')],
    run: (v) => { const r = Tax.thirteenth(v); return [['13th month pay', r.amount, 1], ['Exempt portion of 13th month and other benefits', r.exempt], ['Taxable excess over ₱90,000', r.taxable]]; } },
  { id: 'cgt', title: 'Sale of Real Property (CGT & DST)', note: 'Capital asset: 6% capital gains tax on the highest of selling price, zonal value and assessed fair market value, plus documentary stamp tax of ₱15 per ₱1,000.',
    fields: [N('sellingPrice', 'Selling price'), N('zonalValue', 'BIR zonal value'), N('fairMarketValue', "Assessor's fair market value")],
    run: (v) => { const r = Tax.realPropertySale(v); return [['Tax base (highest value)', r.base], ['Capital gains tax (6%)', r.cgt], ['Documentary stamp tax', r.dst], ['Total taxes', r.total, 1]]; } },
];
const INTL_CALCS = [
  { id: 'vatc', title: 'VAT / GST / Sales Tax', note: 'Standard national rates. Reduced rates and state, provincial or city taxes are not included, so confirm the rate that applies and edit it if needed.',
    fields: [{ k: 'country', label: 'Country', type: 'select', full: true, options: Tax.COUNTRIES.map((c) => [c.name, `${c.name} — ${c.tax} ${c.rate}%`]) }, N('rate', 'Tax rate (%)', Tax.COUNTRIES[0].rate), N('amount', 'Amount'), { k: 'inclusive', label: 'Amount already includes tax', type: 'checkbox', full: true }],
    init: (f, calc) => { f.country.onchange = () => { f.rate.value = Tax.COUNTRIES.find((c) => c.name === f.country.value).rate; calc(); }; },
    run: (v) => { const r = Tax.salesTax(v.amount, v.rate, v.inclusive); return [['Net amount', r.net], [`Tax (${v.rate}%)`, r.tax], ['Gross amount', r.gross, 1]]; } },
  { id: 'fx', title: 'Currency Conversion & FX Gain / Loss', note: "Rates are units of the books' currency per 1 unit of foreign currency. KwentaKo does not fetch live rates, so use the rate from the bank or the central bank.",
    fields: [N('amount', 'Amount in foreign currency'), N('bookedRate', 'Exchange rate when recorded', 1), N('settledRate', 'Exchange rate at settlement or period end', 1), { k: 'payable', label: 'This is a payable (leave unchecked for a receivable)', type: 'checkbox', full: true }],
    run: (v) => { const r = Tax.fx(v); return [['Value when recorded', r.booked], ['Value at settlement', r.settled], [r.gain >= 0 ? 'Foreign exchange GAIN' : 'Foreign exchange LOSS', Math.abs(r.gain), 1]]; } },
  { id: 'prog', title: 'Progressive Income Tax (custom brackets)', note: 'Works for any country with graduated rates. The brackets shown are only an example: enter the brackets for the country and tax year you are computing.',
    fields: [N('income', 'Taxable income', 0, { full: true }), { k: 'brackets', label: 'Brackets, one per line: "up to amount, rate %". Use "rest" for the top bracket.', type: 'textarea', rows: 6, full: true, def: '10000, 0\n40000, 10\n100000, 20\nrest, 30' }],
    parse: (t) => String(t).split('\n').map((l) => l.split(',').map((x) => x.trim())).filter((p) => p.length === 2 && p[1] !== '' && !isNaN(p[1])).map(([a, b]) => ({ upTo: /^\d/.test(a) ? Number(a.replace(/[ _]/g, '')) : null, rate: Number(b) })),
    run(v) { const r = Tax.progressive(v.income, this.parse(v.brackets)); return [['Income tax', r.tax, 1], ['Effective tax rate', r.effective + '%'], ['Income after tax', Tax.r2(v.income - r.tax)]]; },
    extra(v) { const r = Tax.progressive(v.income, this.parse(v.brackets)); return r.rows.length ? table([{ t: 'Bracket', f: (x) => (x.to === Infinity ? `Above ${peso(x.from)}` : `${peso(x.from)} to ${peso(x.to)}`) }, { t: 'Rate', n: 1, f: (x) => x.rate + '%' }, { t: 'Income in bracket', n: 1, f: (x) => peso(x.amount) }, { t: 'Tax', n: 1, f: (x) => peso(x.tax) }], r.rows) : ''; } },
  { id: 'xb', title: 'Cross-border Payments from the Philippines', note: 'Payments by a Philippine business to a non-resident foreign corporation: 25% final withholding tax unless a tax treaty gives a lower rate, and 12% final withholding VAT when the service is performed in the Philippines.',
    fields: [N('amount', 'Gross amount payable (in pesos)'), N('fwtRate', 'Final withholding tax rate (%)', 25), { k: 'vat', label: 'Service performed in the Philippines (withhold 12% VAT)', type: 'checkbox', full: true }],
    run: (v) => { const r = Tax.crossBorder(v); return [['Final withholding tax', r.fwt], ['Net amount to remit to the supplier', r.remittance, 1], ['Final withholding VAT (paid by the payor, claimable as input VAT)', r.vatWithheld], ['Total cost to the payor', r.totalCost, 1]]; } },
  { id: 'dep', title: 'Depreciation Schedule', note: 'Straight-line spreads the cost evenly. Double-declining charges more in the early years and stops at the salvage value.',
    fields: [N('cost', 'Asset cost'), N('salvage', 'Salvage value'), N('life', 'Useful life (years)', 5), { k: 'method', label: 'Method', type: 'select', options: [['sl', 'Straight-line'], ['ddb', 'Double-declining balance']] }],
    run: (v) => { const r = Tax.depreciation(v); return [['First-year depreciation', r.annual, 1], ['Monthly (first year)', Tax.r2(r.annual / 12)]]; },
    extra: (v) => (v.cost > 0 ? table([{ t: 'Year', f: (x) => x.year }, { t: 'Depreciation', n: 1, f: (x) => peso(x.expense) }, { t: 'Accumulated', n: 1, f: (x) => peso(x.accumulated) }, { t: 'Book value', n: 1, f: (x) => peso(x.book) }], Tax.depreciation(v).rows) : '') },
];
const calcSel = { calc: 'ind', intl: 'vatc' };
function calcView(key, title, list, sym, foot) {
  const c = list.find((x) => x.id === calcSel[key]);
  page(title, '', `<div class="calc"><div class="calc-list">${list.map((x) => `<button data-c="${x.id}"${x.id === c.id ? ' class="on"' : ''}>${x.title}</button>`).join('')}</div>
    <div><div class="info">${esc(c.note)}</div><div class="calc-body"><form class="card" id="cf"><div class="grid">${c.fields.map((f) => fieldHtml(Object.assign({ full: f.type !== 'checkbox' && c.fields.length < 5 }, f), f.def)).join('')}</div></form>
    <div class="card result-card"><h3>Result</h3><table class="result"><tbody id="cr"></tbody></table><div class="actions"><button class="btn ghost small" onclick="window.print()">Print</button></div></div></div>
    <div id="cx" style="margin-top:16px"></div><p class="muted">${foot}</p></div></div>`);
  const form = Q('#cf');
  const calc = () => {
    const v = readForm(form, c.fields);
    Q('#cr').innerHTML = c.run(v).map(([l, val, b]) => `<tr${b ? ' class="b"' : ''}><td>${l}</td><td class="n">${typeof val === 'number' ? sym + peso(val) : val}</td></tr>`).join('');
    Q('#cx').innerHTML = c.extra ? c.extra(v) : '';
  };
  form.addEventListener('input', calc); form.onsubmit = (e) => e.preventDefault();
  if (c.init) c.init(form, calc);
  calc();
  QA('[data-c]').forEach((b) => (b.onclick = () => { calcSel[key] = b.dataset.c; render(); }));
}
VIEWS.calc = async () => calcView('calc', 'BIR Calculators', CALCS, '₱', 'Computations use published BIR, SSS, PhilHealth and Pag-IBIG rates as of 2026. Review against the latest issuances before filing.');
VIEWS.intl = async () => calcView('intl', 'International Tools', INTL_CALCS, '', 'For clients and transactions outside the Philippines. To keep full books for a foreign business, add it under Clients with "Add international client".');

/* ---------- help ---------- */
const HELP = [
  ['Getting started', [
    ['What is the fastest way to see how KwentaKo works?', 'On the Dashboard or the Clients page, click <b>Load sample client</b>. It creates a VAT-registered business with a year of sales, purchases and withholding so every report and tax page has figures. Delete it from Clients when you are done.'],
    ['How do I set up a real client?', '<ol><li>Go to <a href="#/clients">Clients</a> and click <b>Add client</b>.</li><li>Enter the registered name, TIN (with branch code), RDO code and address. These go into the BIR files, so type them as they appear on the Certificate of Registration (Form 2303).</li><li>Choose the taxpayer type and business tax: VAT, Non-VAT (3% percentage tax) or the 8% option.</li><li>Tick <b>Has employees</b> and <b>Withholds EWT</b> if they apply. These decide which deadlines are generated.</li></ol>'],
    ['How do I switch between clients?', 'Use the <b>Client</b> box at the top of the screen. Everything under "Client books" in the menu then shows that client.'],
    ['Can I record an expense from a photo of the receipt?', 'Yes. Open <a href="#/c/purchases">Purchases &amp; Expenses</a> and tap <b>Scan receipt</b>, then take a photo of the receipt or choose one. KwentaKo reads the supplier, TIN, date, receipt number, total and VAT, fills in the form, and shows the net amount, input VAT and total as computed. <b>Check every field against the paper before you post</b>: faded thermal paper, handwriting and crumpled receipts are often misread. Lay the receipt flat in good light and fill the frame with it. The photo is read on your own device; it is not uploaded or stored, so keep the original receipt as BIR requires.'],
    ['How do I enter opening balances?', 'Go to <a href="#/c/journal">Journal &amp; Books</a>, click <b>New journal entry</b>, and post the balances as of the start date: debit the assets, credit the liabilities and capital. Debits and credits must be equal.'],
  ]],
  ['Recording transactions', [
    ['How do I record a sale?', 'Go to <a href="#/c/sales">Sales</a> and click <b>New sale</b>. Enter the invoice amount; for VAT clients KwentaKo splits out the 12% VAT. If the customer withheld tax (you received a 2307), enter the percentage and the ATC printed on the certificate. Choose <b>Cash sale</b> or <b>On account</b>.'],
    ['How do I record a purchase or an expense?', 'Go to <a href="#/c/purchases">Purchases &amp; Expenses</a> and click <b>New purchase / expense</b>. Pick the expense or asset account, say whether the supplier is VAT-registered, and choose the ATC if the client must withhold. The journal entry, input VAT and tax withheld are posted for you.'],
    ['How do I record a collection or a payment later?', 'Open Sales or Purchases. Any document with an open balance has a <b>Collect</b> or <b>Pay</b> button.'],
    ['I made a mistake. How do I correct it?', 'Delete the sale or purchase and enter it again. Deleting also removes its journal entries and payments. Manual journal entries are deleted from Journal &amp; Books.'],
    ['Why can I not delete a journal entry?', 'Entries posted by a sale, purchase or payment are deleted by deleting that document. Only manual entries can be deleted directly.'],
    ['What do the books mean?', 'GJ is the General Journal, SJ the Sales Journal, PJ the Purchase Journal, CRB the Cash Receipts Book and CDB the Cash Disbursements Book. Each transaction is filed in the right book automatically.'],
  ]],
  ['Reports and BIR tax', [
    ['Where are the financial statements?', '<a href="#/c/reports">Financial Reports</a> has the Income Statement, Balance Sheet, Trial Balance, General Ledger and AR / AP aging. Set the dates at the top. Use <b>Print</b> for a paper or PDF copy.'],
    ['How is income tax computed?', 'From the books, cumulative from January 1 to the end of the chosen quarter. For individuals KwentaKo also compares itemized deductions, the 40% OSD and the 8% option so you can see which is lowest.'],
    ['Why is my Balance Sheet out of balance?', 'This only happens if a manual journal entry was posted to the wrong kind of account. Check Journal &amp; Books for recent manual entries.'],
    ['Do I need to close the books at year end?', 'No. Income and expenses from earlier years are rolled into Retained Earnings automatically when you view a later period.'],
    ['Where are the calculators?', '<a href="#/calc">BIR Calculators</a> work without a client: income tax, VAT, percentage tax, payroll with SSS, PhilHealth and Pag-IBIG, EWT, penalties, 13th month, and tax on sale of real property.'],
  ]],
  ['Filing with the BIR', [
    ['Can KwentaKo file the return for me?', 'Not directly. The BIR does not let outside software submit returns. KwentaKo prepares everything, then you submit in eBIRForms or eFPS. The <a href="#/c/filing">Filing Center</a> is where this happens.'],
    ['How do I file a return, step by step?', '<ol><li>Open the <a href="#/c/filing">Filing Center</a> and choose the year and quarter.</li><li>Fix anything listed in the yellow notes at the top.</li><li>For each return, click <b>Copy figures</b> or <b>Print worksheets</b>.</li><li>Open eBIRForms, choose the same form, and enter the figures.</li><li>Click Validate, then Submit / Final Copy in eBIRForms. Keep the confirmation email.</li><li>Pay any amount due through a bank, GCash, Maya or another BIR payment channel.</li><li>Back in the Filing Center, click <b>Mark as filed</b> and enter the reference number.</li></ol>'],
    ['How do I get and install eBIRForms?', '<ol><li>Go to the BIR page: <a href="' + EBIR_URL + '" target="_blank" rel="noopener">' + EBIR_URL.replace('https://', '') + '</a>.</li><li>Download the <b>Offline eBIRForms Package</b> (latest version).</li><li>Run the downloaded file and follow the installer. It installs to <b>C:\\eBIRForms</b>.</li><li>Open eBIRForms from the desktop icon and fill in the taxpayer profile (TIN, RDO, name, address, email).</li></ol>Download it only from the BIR website. It is free, and it works on Windows only.'],
    ['What are the DAT files and how do I submit them?', 'They are the attachments the BIR requires with some returns: the Summary List of Sales and Purchases (RELIEF) with the VAT return, the Alphalist of Payees (QAP) with 1601-EQ, and the SAWT when claiming tax withheld by customers.<ol><li>Download the file from the Filing Center. Do not rename it.</li><li>Open it in the BIR validation module (RELIEF for sales and purchases, Alphalist Data Entry and Validation Module for QAP and SAWT).</li><li>Email the validated file to <b>esubmission@bir.gov.ph</b>.</li></ol>'],
    ['Why does a DAT file show a warning?', 'Something the BIR requires is missing, usually a supplier TIN, a supplier address, or the ATC on a sale where tax was withheld. Add it under <a href="#/c/contacts">Customers &amp; Suppliers</a> or re-enter the sale, then download the file again.'],
    ['Where do the deadlines come from?', 'From each client\'s tax profile, following the regular BIR calendar. See them for all clients under <a href="#/deadlines">Deadlines</a> and per client under Compliance. A deadline that falls on a weekend or holiday moves to the next working day.'],
  ]],
  ['International clients', [
    ['Can I keep books for a business outside the Philippines?', 'Yes. In <a href="#/clients">Clients</a>, click <b>Add international client</b>, then choose the country, currency and sales tax rate. Sales, purchases, the journal and the reports work the same way. BIR forms and deadlines are not generated for them.'],
    ['What is in the International tab?', '<a href="#/intl">International Tools</a> has a VAT / GST calculator with rates for 23 countries, currency conversion with foreign exchange gain or loss, an income tax calculator where you enter the brackets, withholding on payments to foreign suppliers, and a depreciation schedule.'],
  ]],
  ['Plans, billing and team', [
    ['What does the Free plan include?', 'Three clients, one user and 30 transactions a month, with all calculators, books, reports and tax summaries. DAT files, 2307 certificates, SLSP, CSV export, CSV import and bank reconciliation need Pro or Firm. The Pro tools (Payroll, Fixed Assets, Work Tracker and Client Billing) can be tried on Free with a small limit.'],
    ['What are the Pro tools, and what are their limits?', 'Tools marked with the gold <b>PRO</b> tag. <b>Payroll</b> computes SSS, PhilHealth, Pag-IBIG and withholding tax every month, prints payslips, posts the entry and fills in 1601-C. <b>Fixed Assets</b> keeps the asset register and posts monthly depreciation. <b>Work Tracker</b> is the firm\'s to-do list across clients, with a month-end checklist. <b>Client Billing</b> makes statements of account for your own fees. Limits: Free trial 2 employees and 3 assets per client, 10 open tasks, 3 statements a month. Pro 25 employees and 100 assets per client, 300 open tasks, 100 statements a month. Firm has no limit. Each page shows how much is used.'],
    ['Who can see my data, and can I get a copy or delete it?', 'Only the users of your firm can see your clients and books. The firm admin can download a full copy or delete the firm account under <a href="#/team">Team</a>. Details are in the <a href="/privacy.html" target="_blank">Privacy Policy</a> and the <a href="/terms.html" target="_blank">Terms of Service</a>.'],
    ['How do I stop a filed period from changing?', 'Open <b>Journal &amp; Books</b> and set the <b>Books lock</b> date, for example the last day of the quarter you just filed. Entries dated on or before that date can no longer be added or deleted until a firm admin unlocks it.'],
    ['Where can I see who changed what?', 'The firm admin can open <a href="#/activity">Activity Log</a>. It lists every change with the user, the client and the time.'],
    ['How do I change my name, mobile number or firm name?', 'Open <a href="#/profile">My Profile</a>. Everyone can update their own name, mobile number and position; the firm admin can also change the firm name and address. Your sign-in email cannot be changed there.'],
    ['I forgot my password.', 'Ask your firm admin to reset it under <a href="#/team">Team</a>. If you are the firm admin, contact KwentaKo support and a temporary password will be issued.'],
    ['Are these books registered with the BIR?', 'No. KwentaKo is a working tool for keeping books and preparing returns. It is not a BIR-registered Computerized Accounting System, and it does not file returns for you. Keep your official registered books as the BIR requires, and review every figure before filing.'],
    ['How do I import sales or expenses from Excel? (Pro)', 'Open <b>Sales</b> or <b>Purchases &amp; Expenses</b> and press <b>Import CSV</b>. Download the template, fill it in Excel, save it as CSV, then choose the file. KwentaKo checks every row first and lists any problem by row number. Nothing is saved until all rows pass, and each row posts its own journal entry just like a manual entry.'],
    ['How does bank reconciliation work? (Pro)', 'Open <b>Bank Reconciliation</b>, pick the bank account and the statement date, and type the ending balance from the statement. Tick every deposit and withdrawal that appears on the statement. When the difference reaches zero, press <b>Finish reconciliation</b>. Entries left unticked are deposits in transit or outstanding checks. Record bank charges and interest first so they can be ticked too. A finished reconciliation can be undone, most recent first.'],
    ['How do I upgrade?', 'Go to <a href="#/billing">Plan &amp; Billing</a>, choose a plan and term, send the payment by GCash to the number shown, and enter the GCash reference number. The plan starts once the payment is confirmed.'],
    ['What happens when my plan ends?', 'The account goes back to Free. Nothing is deleted. You can still view and print everything, but you cannot record new transactions while you are over the Free limits.'],
    ['How do I add my staff?', 'Go to <a href="#/team">Team</a> and click <b>Add team member</b>. Staff can work on all clients; only admins can change the plan, add users or delete clients.'],
  ]],
];
VIEWS.help = async () => {
  page('Help', '<input id="hq" type="search" placeholder="Search help..." style="width:260px">',
    `<div class="info">Short answers to the most common questions. Figures in KwentaKo are computed from published BIR, SSS, PhilHealth and Pag-IBIG rates; review them before filing.</div>
    <div id="hlist">${HELP.map(([sec, items]) => [sec, STORE ? items.filter(([q]) => !/upgrade/i.test(q)) : items]).map(([sec, items]) => `<div class="hsec"><h2>${sec}</h2>${items.map(([q, a]) => `<details class="faq"><summary>${q}</summary><div class="faq-a">${a}</div></details>`).join('')}</div>`).join('')}</div>
    <div class="card empty" id="hnone" hidden>No help topic matches that search.</div>`);
  Q('#hq').oninput = (e) => {
    const t = e.target.value.trim().toLowerCase(); let any = false;
    QA('.hsec').forEach((s) => { let shown = 0; QA('.faq', s).forEach((f) => { const hit = !t || f.textContent.toLowerCase().includes(t); f.hidden = !hit; f.open = !!t && hit; if (hit) shown++; }); s.hidden = !shown; if (shown) any = true; });
    Q('#hnone').hidden = any;
  };
};

/* ---------- compliance: activity log, books lock, passwords, data export and deletion ---------- */
VIEWS.activity = async () => {
  if (S.me.user.role !== 'admin') return page('Activity Log', '', '<div class="card empty">Only the firm admin can see the activity log.</div>');
  const rows = await api('GET', '/api/audit');
  // stored in UTC, shown in the clock of the device that is looking
  const when = (at) => { const d = new Date(at); return isNaN(d) ? esc(at) : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const draw = (more) => {
    page('Activity Log', tools('activity-log'), `<p class="muted">Every change made in your firm's account: who did it, when, and for which client. Newest first; the full log is also part of "Download all data" under Team.</p>` +
      table([{ t: 'When', f: (r) => when(r.at) }, { t: 'User', f: (r) => esc(r.user_name || '') }, { t: 'Client', f: (r) => esc(r.client || '') }, { t: 'What', f: (r) => esc(r.action) }], rows, { empty: 'Nothing recorded yet.' }) +
      (more ? `<p class="noprint" style="margin-top:10px"><button class="btn ghost small" id="alMore">Load older entries</button></p>` : ''));
    if (more) Q('#alMore').onclick = async () => {
      const b = Q('#alMore'); if (!b || b.disabled) return; b.disabled = true; // a double click loads once
      try { const last = rows[rows.length - 1].id, older = await api('GET', '/api/audit' + qs({ before: last })); rows.push(...older.filter((r) => r.id < last)); draw(older.length === 500); }
      finally { b.disabled = false; }
    };
  };
  draw(rows.length === 500);
};
function lockBar() {
  const c = client(), admin = S.me.user.role === 'admin', head = Q('#main .page-head');
  if (!c || !head) return;
  head.insertAdjacentHTML('afterend', `<div class="card noprint" style="margin-bottom:14px;padding:14px 18px"><div class="bar" style="justify-content:flex-start;flex-wrap:wrap">
    <span><b>Books lock:</b> ${c.lock_date ? `entries dated on or before <b>${esc(c.lock_date)}</b> cannot be added or removed.` : 'not locked. Lock a period after its returns are filed so it cannot change.'}</span>
    ${admin ? `<input type="date" id="lkD" value="${esc(c.lock_date || '')}" max="${today()}"><button class="btn small" id="lkS">Lock through this date</button>${c.lock_date ? '<button class="btn ghost small" id="lkU">Unlock</button>' : ''}` : ''}</div></div>`);
  if (!admin) return;
  const save = async (d) => { try { await api('PUT', C('/lock'), { lock_date: d }); await refreshMe(); render(); toast(d ? 'Books locked through ' + d : 'Books unlocked'); } catch (err) { toast(err.message); } };
  Q('#lkS').onclick = () => (Q('#lkD').value ? save(Q('#lkD').value) : toast('Choose a date first'));
  if (Q('#lkU')) Q('#lkU').onclick = () => { if (confirm('Unlock the books? Earlier entries can then be changed again.')) save(''); };
}
{ const journalView = VIEWS['c/journal']; VIEWS['c/journal'] = async () => { await journalView(); lockBar(); }; }
function teamExtras(admin) {
  return `<div class="card" style="margin-top:18px"><h3>Your password</h3><p class="muted" style="margin:4px 0 12px">Changing it signs you out on your other devices.</p><button class="btn ghost" id="pwMe">Change my password</button></div>` +
    (admin ? `<div class="card" style="margin-top:16px"><h3>Your firm's data</h3><p class="muted" style="margin:4px 0 12px">Download a full copy of everything your firm has stored here (clients, books, filings), or delete the firm account and all of its data for good. See the <a href="/privacy.html" target="_blank">Privacy Policy</a>.</p>
      <div class="bar" style="justify-content:flex-start"><button class="btn ghost" id="dataExp">Download all data</button>${S.me.firm.owner_firm ? '' : '<button class="btn danger" id="dataDel">Delete firm account</button>'}</div></div>` : '');
}
function bindTeamExtras(users) {
  Q('#pwMe').onclick = async () => {
    const fields = [{ k: 'current', label: 'Current password', type: 'password', req: true, full: true }, { k: 'password', label: `New password (${S.me.user.is_owner ? 12 : 8}+ characters)`, type: 'password', req: true, full: true }];
    let sentTo = '';
    if (S.me.mail) {
      const b = Q('#pwMe'); b.disabled = true;
      try { sentTo = (await api('POST', '/api/password/otp', {})).sent_to; }
      catch (err) { return toast(err.message); } finally { b.disabled = false; }
      fields.unshift({ k: 'otp', label: `Code we emailed to ${sentTo} (6 digits, expires in 10 minutes)`, req: true, full: true });
    }
    openForm({ title: 'Change my password', submit: 'Change password', fields, onSubmit: async (v) => { await api('POST', '/api/password', v); toast('Password changed'); } });
  };
  QA('[data-rp]').forEach((b) => (b.onclick = () => { const u = users.find((x) => x.id == b.dataset.rp);
    openForm({ title: `Reset password — ${u.name}`, submit: 'Set password', fields: [{ k: 'password', label: 'New temporary password (8+ characters)', type: 'password', req: true, full: true, hint: 'Tell them this password; they can change it under Team.' }],
      onSubmit: async (v) => { await api('POST', `/api/users/${u.id}/password`, v); toast('Password reset'); } }); }));
  if (Q('#dataExp')) Q('#dataExp').onclick = async () => {
    const data = await api('GET', '/api/export'), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })); a.download = `kwentako-data-${today()}.json`; a.click(); URL.revokeObjectURL(a.href);
  };
  if (Q('#dataDel')) Q('#dataDel').onclick = () => { const form = openForm({ title: 'Delete firm account', submit: 'Delete everything', fields: [{ k: 'confirm', label: `Type the firm name (${S.me.firm.name}) to confirm`, req: true, full: true }, { k: 'password', label: 'Your password', type: 'password', req: true, full: true }],
      onSubmit: async (v) => { await api('POST', '/api/firm/delete', v); location.hash = ''; location.reload(); } });
    Q('.grid', form).insertAdjacentHTML('beforebegin', '<div class="note">This permanently deletes the firm, every user, every client and all books. It cannot be undone. Download your data first: BIR rules require books and records to be kept for years after the taxable year.</div>'); };
}

/* ---------- billing, team, owner ---------- */
VIEWS.billing = async () => {
  if (STORE) return page('My Plan', '', `<div class="info">Current plan: <b>${esc(S.me.firm.plan_name)}</b>${S.me.firm.plan_expires ? ` · active until ${esc(S.me.firm.plan_expires)}` : ''} · ${S.me.usage.clients} client(s), ${S.me.usage.users} user(s), ${S.me.usage.tx} transaction(s) this month</div>`);
  // back from Ganap's payment page: ask whether the payment went through (the webhook may not have arrived yet)
  let back = false; try { back = sessionStorage.kk_ganap === '1'; delete sessionStorage.kk_ganap; } catch { /* private mode */ }
  if (back) {
    try {
      const st = (await api('POST', '/api/billing/ganap/check', {})).status;
      if (st === 'paid') { await refreshMe(); toast('Payment received. Your plan is active.'); }
      else if (st === 'unmatched') toast('Payment received, but the amount differs from the plan price. We will check it and activate your plan.');
      else if (st !== 'none' && st !== 'off') toast('Your payment is not confirmed yet. If you paid, your plan activates as soon as Ganap confirms it.');
    } catch (err) { toast(err.message); }
  }
  const b = await api('GET', '/api/billing'), me = S.me, pending = b.payments.find((p) => p.status === 'pending');
  const feat = { free: ['3 clients', '1 user', '30 transactions / month', 'All BIR calculators', 'Books, statements, tax summaries', 'Free trial of the Pro tools'], pro: ['10 clients', '3 users', 'Unlimited transactions', '2307 certificates', 'SLSP and CSV exports', 'CSV import of sales and expenses', 'Bank reconciliation', 'Payroll: 25 employees per client', 'Fixed assets: 100 per client', 'Work Tracker: 300 open tasks', 'Client Billing: 100 statements / month'], firm: ['Unlimited clients', '15 users', 'Unlimited transactions', 'Everything in Pro', 'No limit on the Pro tools', 'Pay yearly, get 2 months free'] };
  page('Plan & Billing', '', `<div class="info">Current plan: <b>${esc(me.firm.plan_name)}</b>${me.firm.plan_expires ? ` · active until ${esc(me.firm.plan_expires)}` : ''} · ${me.usage.clients} client(s), ${me.usage.users} user(s), ${me.usage.tx} transaction(s) this month</div>
    ${pending ? `<div class="note">Your payment for <b>${esc(b.plans[pending.plan].name)}</b> (ref ${esc(pending.ref_no)}) is waiting for confirmation. Your plan activates once it is verified.</div>` : ''}
    <div class="plans" style="margin:0 0 20px">${Object.entries(b.plans).map(([k, p]) => `<div class="plan${k === 'pro' ? ' hot' : ''}"><h3>${p.name}</h3><div class="price">₱${p.price.toLocaleString()}${p.price ? '<small>/month</small>' : ''}</div><ul>${feat[k].map((x) => `<li>${x}</li>`).join('')}</ul>
      ${k === me.firm.plan && k === 'free' ? '<button class="btn ghost" disabled>Current plan</button>' : p.price ? `<button class="btn" data-plan="${k}"${pending ? ' disabled' : ''}>${k === me.firm.plan ? 'Renew' : (p.price < ((b.plans[me.firm.plan] || {}).price || 0) ? 'Switch to ' : 'Upgrade to ') + p.name}</button>` : ''}</div>`).join('')}</div>
    ${me.user.role === 'admin' ? `<div class="card vc-card"><div><h3>Have a voucher?</h3><p class="muted">Enter the code from KwentaKo to turn on your plan. No payment needed.</p></div><form id="vcForm"><div class="vc-row"><input name="code" required placeholder="KK-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false"><button class="btn">Redeem</button></div><div class="err" id="vcErr"></div></form></div>` : ''}
    <h2>Payment history</h2>` + table([{ t: 'Date', f: (p) => esc(p.created_at.slice(0, 10)) }, { t: 'Plan', f: (p) => esc(b.plans[p.plan].name) }, { t: 'Months', n: 1, f: (p) => p.months }, { t: 'Amount', n: 1, f: (p) => peso(p.amount) }, { t: 'Reference', f: (p) => esc(p.ref_no) },
      { t: 'Status', f: (p) => `<span class="pill ${p.status === 'approved' ? '' : p.status === 'pending' ? 'amber' : 'red'}">${p.status}</span>${p.note ? ` <span class="muted">${esc(p.note)}</span>` : ''}` }], b.payments, { empty: 'No payments yet.' }));
  const admin = me.user.role === 'admin';
  // a voucher from KwentaKo turns a plan on without a payment
  const redeem = async (code, errEl) => {
    try {
      const r = await api('POST', '/api/billing/voucher', { code });
      closeModal(); await refreshMe(); render(); toast(`Voucher applied: ${r.plan} is active until ${r.until}`);
    } catch (err) { errEl.textContent = err.message; }
  };
  if (Q('#vcForm')) Q('#vcForm').onsubmit = async (e) => { e.preventDefault(); const btn = Q('button', e.target); btn.disabled = true; await redeem(e.target.code.value, Q('#vcErr')); btn.disabled = false; };
  QA('[data-plan]').forEach((btn) => (btn.onclick = () => {
    const k = btn.dataset.plan, p = b.plans[k];
    if (!admin) return toast('Only the firm admin can change the plan');
    const switching = me.firm.plan !== 'free' && me.firm.plan !== k ? `<div class="note">You are on <b>${esc(me.firm.plan_name)}</b> until ${esc(me.firm.plan_expires)}. The switch to ${esc(p.name)} happens when your payment clears. The days you have not used are not lost: they are carried over at their value.${k === 'pro' ? ' The Pro limits (10 clients, 3 users) apply from then.' : ''}</div>` : '';
    if (b.ganap) {
      // online payment through Ganap: KwentaKo starts a checkout for exactly this plan and term; the plan activates when Ganap confirms
      const terms = Object.entries(b.terms).map(([m, c]) => `<option value="${m}">${m} month${m > 1 ? 's' : ''} — ₱${(p.price * c).toLocaleString()}${m != c ? ' · 2 months free' : ''}</option>`).join('');
      const box = modal(`<form class="sub">
        <div class="sub-head"><img src="/logo.svg" alt=""><div><div class="sub-kicker">Subscribe to</div><h2>KwentaKo ${esc(p.name)}</h2></div><div class="sub-price">₱${p.price.toLocaleString()}<small>/month</small></div></div>
        ${switching}
        <div class="grid">
          <label class="full">Name<input name="name" required maxlength="120" autocomplete="name" value="${esc(me.user.name)}"><div class="hint">Shown on the payment page and on your receipt.</div></label>
          <label class="full">Billing term<select name="months">${terms}</select></label>
        </div>
        <div class="sub-total"><span>Total</span><b id="gnAmt"></b></div>
        <div class="err"></div>
        <button class="btn sub-pay">Pay online</button>
        <div class="sub-ways">GCash · Maya · any QR Ph bank app<br>Your plan turns on as soon as the payment clears.</div>
        <details class="sub-voucher"><summary>Have a voucher code?</summary><div class="vc-row"><input name="vcode" placeholder="KK-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false"><button type="button" class="btn ghost" id="vcGo">Redeem</button></div></details>
        <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button></div>
      </form>`);
      const form = Q('form', box), sel = form.months, amt = () => (Q('#gnAmt').textContent = '₱' + (p.price * b.terms[sel.value]).toLocaleString());
      amt(); sel.onchange = amt;
      Q('#vcGo').onclick = () => redeem(form.vcode.value, Q('.err', form));
      form.vcode.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); Q('#vcGo').click(); } };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const go = Q('.sub-pay', form); if (go.disabled) return; go.disabled = true; go.textContent = 'Opening the payment page…';
        try { const r = await api('POST', '/api/billing/ganap', { plan: k, months: Number(sel.value), name: form.elements.name.value }); try { sessionStorage.kk_ganap = '1'; } catch { /* private mode */ } location.href = r.url; }
        catch (err) { Q('.err', form).textContent = err.message; go.disabled = false; go.textContent = 'Pay online'; }
      };
      return;
    }
    // no online payment set up: a GCash transfer with its reference number, approved by KwentaKo
    const form = openForm({ title: `Subscribe to ${p.name}`, submit: 'Submit payment', fields: [
      { k: 'months', label: 'Billing term', type: 'select', full: true, options: Object.entries(b.terms).map(([m, c]) => [m, `${m} month${m > 1 ? 's' : ''} — ₱${(p.price * c).toLocaleString()}${m != c ? ' (2 months free)' : ''}`]) },
      { k: 'ref_no', label: 'GCash reference number', req: true, full: true, hint: 'Send the amount through GCash first, then enter the reference number from the receipt.' }],
      onSubmit: async (v) => { await api('POST', '/api/billing/pay', { plan: k, months: Number(v.months), ref_no: v.ref_no }); render(); toast('Payment submitted for confirmation'); } });
    if (switching) Q('.grid', form).insertAdjacentHTML('beforebegin', switching);
    Q('.grid', form).insertAdjacentHTML('beforebegin', b.gcash.number ? `<div class="info">Send payment via GCash to <b>${esc(b.gcash.number)}</b> (${esc(b.gcash.name)}).${b.gcash.note ? '<br>' + esc(b.gcash.note) : ''}</div>` : `<div class="note">Payment details are not set up yet. Please contact support.</div>`);
  }));
};
VIEWS.team = async () => {
  const users = await api('GET', '/api/users'), admin = S.me.user.role === 'admin';
  page('Team', admin ? `<button class="btn" id="add">Add team member</button>` : '', `<p class="muted">${users.length} of ${S.me.limits.users} user(s) on the ${esc(S.me.firm.plan_name)} plan.</p>` +
    table([{ t: 'Name', f: (u) => esc(u.name) + (u.position ? `<div class="muted">${esc(u.position)}</div>` : '') }, { t: 'Email', f: (u) => esc(u.email) }, { t: 'Mobile', f: (u) => esc(u.phone) }, { t: 'Role', f: (u) => `<span class="pill ${u.role === 'admin' ? '' : 'gray'}">${u.role}</span>` },
      { t: '', f: (u) => (admin && u.id !== S.me.user.id ? `<button class="btn ghost small" data-rp="${u.id}">Reset password</button> <button class="btn danger small" data-del="${u.id}">Remove</button>` : '') }], users) + teamExtras(admin));
  bindTeamExtras(users);
  if (admin) Q('#add').onclick = () => openForm({ title: 'Add team member', fields: [{ k: 'name', label: 'Name', req: true }, { k: 'email', label: 'Email', type: 'email', req: true }, { k: 'password', label: 'Temporary password (8+ characters)', type: 'password', req: true }, { k: 'role', label: 'Role', type: 'select', options: [['staff', 'Staff'], ['admin', 'Admin']] }],
    onSubmit: async (v) => { await api('POST', '/api/users', v); await refreshMe(); render(); } });
  QA('[data-del]').forEach((b) => (b.onclick = async () => { if (confirm('Remove this user?')) { try { await api('DELETE', '/api/users/' + b.dataset.del); await refreshMe(); render(); } catch (err) { toast(err.message); } } }));
};
VIEWS.profile = async () => {
  const u = S.me.user, f = S.me.firm, admin = u.role === 'admin';
  page('My Profile', '', `<p class="muted">Tell us who you are. Your team sees these details under Team, and KwentaKo support uses them to reach the right person about your account. Only the names are required. See the <a href="/privacy.html" target="_blank">Privacy Policy</a>.</p>
    <div class="card" style="margin-top:14px"><h3>About you</h3><form id="pfMe" class="grid" style="margin-top:10px">
      <label>Full name<input name="name" value="${esc(u.name)}" maxlength="80" required></label>
      <label>Email (used to sign in)<input value="${esc(u.email)}" disabled></label>
      <label>Mobile number<input name="phone" type="tel" value="${esc(u.phone)}" maxlength="30" placeholder="0917 123 4567" autocomplete="tel"></label>
      <label>Position or profession<input name="position" value="${esc(u.position)}" maxlength="80" placeholder="CPA, bookkeeper, business owner"></label>
      <label class="check full"><input type="checkbox" name="marketing" value="1"${u.marketing ? ' checked' : ''}> Send me tips, updates and offers about KwentaKo by email or SMS</label><input type="hidden" name="marketing_set" value="1">
      <div class="err full"></div><div><button class="btn">Save my profile</button></div></form></div>
    <div class="card" style="margin-top:16px"><h3>Your firm</h3>` + (admin ? `<form id="pfFirm" class="grid" style="margin-top:10px">
      <label>Firm or business name<input name="name" value="${esc(f.name)}" maxlength="120" required></label>
      <label>Address (city and province)<input name="address" value="${esc(f.address)}" maxlength="200" placeholder="Quezon City, Metro Manila"></label>
      <div class="err full"></div><div><button class="btn">Save firm details</button></div></form>` : `<p style="margin:8px 0 0"><b>${esc(f.name)}</b>${f.address ? `<br><span class="muted">${esc(f.address)}</span>` : ''}</p><p class="muted" style="margin:6px 0 0">Only a firm admin can change these.</p>`) + `</div>
    <p class="muted" style="margin-top:14px">To change your password, go to <a href="#/team">Team</a>.</p>`);
  const bind = (sel, url, msg) => { const form = Q(sel); if (!form) return; form.onsubmit = async (e) => { e.preventDefault(); const btn = Q('button', form); btn.disabled = true; Q('.err', form).textContent = '';
    try { await api('PUT', url, Object.fromEntries(new FormData(form))); await refreshMe(); shell(); render(); toast(msg); } catch (err) { Q('.err', form).textContent = err.message; btn.disabled = false; } }; };
  bind('#pfMe', '/api/profile', 'Profile saved'); bind('#pfFirm', '/api/firm', 'Firm details saved');
};
/* ---------- owner: leads ---------- */
// Everyone who signed up. Promotions go only to those who ticked "Send me tips, updates and offers" (Offers = Yes).
const leadSel = { show: 'all', q: '' };
VIEWS.leads = async () => {
  if (!S.me.user.is_owner) return VIEWS.dashboard();
  const d = await api('GET', '/api/owner/leads'), month = today().slice(0, 7), q = leadSel.q.toLowerCase();
  const SHOW = { all: 'Everyone', marketing: 'Agreed to offers', phone: 'Has a mobile number', new: 'Signed up this month', free: 'On the Free plan', paid: 'On a paid plan', idle: 'No client yet' };
  const keep = { all: () => true, marketing: (r) => r.marketing, phone: (r) => !!r.phone, new: (r) => r.created_at.slice(0, 7) === month, free: (r) => r.plan === 'free', paid: (r) => r.plan !== 'free', idle: (r) => !r.clients };
  const rows = d.rows.filter(keep[leadSel.show] || keep.all).filter((r) => !q || [r.name, r.email, r.firm, r.phone, r.position, r.address].some((x) => String(x || '').toLowerCase().includes(q)));
  const day = (t) => (t ? new Date(t).toLocaleDateString('en-CA') : '');
  page('Leads', `<input id="ldQ" type="search" placeholder="Search name, email, firm, mobile" value="${esc(leadSel.q)}">
    <select id="ldS">${Object.entries(SHOW).map(([k, l]) => `<option value="${k}"${k === leadSel.show ? ' selected' : ''}>${l}</option>`).join('')}</select>
    <button class="btn small" id="ldCsv">Download CSV (${rows.length})</button>`,
    `<div class="kpis">${kpi('People signed up', d.rows.length, ICONS.clients)}${kpi('Agreed to offers', d.rows.filter((r) => r.marketing).length, 'star', 'v')}${kpi('With mobile number', d.rows.filter((r) => r.phone).length, 'in', 'b')}${kpi('New this month', d.rows.filter((r) => r.created_at.slice(0, 7) === month).length, 'profit', 'a')}</div>
    <div class="info">Send promotions and offers only to people with <b>Offers: Yes</b>. They ticked "Send me tips, updates and offers" and can untick it any time in My Profile. Everyone else may receive service notices about their own account only (Data Privacy Act).</div>` +
    table([{ t: 'Name', f: (r) => `<b>${esc(r.name)}</b>${r.position ? `<div class="muted small">${esc(r.position)}</div>` : ''}${r.role === 'staff' ? '<div class="muted small">staff</div>' : ''}` },
      { t: 'Email', f: (r) => `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` }, { t: 'Mobile', f: (r) => (r.phone ? `<a href="tel:${esc(r.phone.replace(/[^0-9+]/g, ''))}">${esc(r.phone)}</a>` : '') },
      { t: 'Firm', f: (r) => `${esc(r.firm)}${r.address ? `<div class="muted small">${esc(r.address)}</div>` : ''}` },
      { t: 'Plan', f: (r) => `<span class="pill${r.plan === 'free' ? ' gray' : ''}">${esc(r.plan === 'free' ? 'Free' : r.plan === 'pro' ? 'Pro' : 'Firm')}</span>` }, { t: 'Clients', n: 1, f: (r) => r.clients },
      { t: 'Heard from', f: (r) => esc(r.source || '') }, { t: 'Offers', f: (r) => (r.marketing ? '<span class="pill">Yes</span>' : '<span class="muted">No</span>') },
      { t: 'Signed up', f: (r) => esc(day(r.created_at)) }, { t: 'Last active', f: (r) => esc(day(r.last_seen)) }],
    rows, { empty: d.rows.length ? 'No one matches this filter.' : 'No sign-ups yet.' }));
  const go = () => { leadSel.q = Q('#ldQ').value.trim(); render(); };
  Q('#ldQ').onchange = go; Q('#ldQ').onsearch = go;
  Q('#ldS').onchange = (e) => { leadSel.show = e.target.value; render(); };
  Q('#ldCsv').onclick = async () => {
    if (!rows.length) return toast('Nothing to download');
    await api('GET', '/api/owner/leads?download=1'); // logged in the Activity Log
    const head = ['Name', 'Email', 'Mobile', 'Position', 'Role', 'Firm', 'Address', 'Plan', 'Clients', 'Heard from', 'Agreed to offers', 'Offers consent date', 'Signed up', 'Last active'];
    const cell = (x) => { x = String(x ?? ''); if (/^[=+\-@\t\r]/.test(x) && !/^[-+]?\d+(\.\d+)?$/.test(x)) x = "'" + x; return '"' + x.replace(/"/g, '""') + '"'; }; // Excel must not run a cell as a formula
    const csv = [head].concat(rows.map((r) => [r.name, r.email, r.phone, r.position, r.role, r.firm, r.address, r.plan, r.clients, r.source, r.marketing ? 'Yes' : 'No', day(r.marketing && r.marketing_at), day(r.created_at), day(r.last_seen)]))
      .map((line) => line.map(cell).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `kwentako-leads-${leadSel.show}-${today()}.csv`; a.click(); URL.revokeObjectURL(a.href);
    toast(`Downloaded ${rows.length} lead(s)`);
  };
};

VIEWS.owner = async () => {
  const o = await api('GET', '/api/owner');
  const paying = o.firms.filter((f) => f.active_plan !== 'free').length;
  // what the owner should know before approving: a reference that was used before, or a firm that is on another paid plan
  const payNote = (p) => (p.repeat ? `<div><span class="pill red">reference used before</span></div>` : '') +
    (p.status === 'pending' && p.firm_plan && p.firm_plan !== 'free' && p.firm_plan !== p.plan && p.firm_expires >= today() ? `<div class="muted">Firm is on ${esc(p.firm_plan)} until ${esc(p.firm_expires)}; its unused days are carried over at their value.</div>` : '');
  const payRows = o.payments.concat(o.archived.map((a) => Object.assign({}, a, { firm: `${a.firm_name || 'A firm'} (account deleted)`, status: 'approved', created_at: a.created_at || a.deleted_at })));
  page('Owner Console', '', `<div class="kpis"><div class="kpi"><div class="l">Firms</div><div class="v">${o.firms.length}</div></div><div class="kpi"><div class="l">Paying firms</div><div class="v">${paying}</div></div><div class="kpi"><div class="l">Pending payments</div><div class="v">${o.pending_count}</div></div>
      <div class="kpi"><div class="l" title="Every approved payment, including those of firms that later deleted their account">Approved revenue</div><div class="v">₱${peso(o.revenue)}</div></div></div>
    <div class="card" style="margin-bottom:16px"><h3>GCash payment details shown to customers</h3><form id="gs" class="grid"><label>GCash number<input name="gcash_number" value="${esc(o.settings.gcash_number)}"></label><label>Account name<input name="gcash_name" value="${esc(o.settings.gcash_name)}"></label>
      <label class="full">Extra instructions<input name="pay_note" value="${esc(o.settings.pay_note)}"></label><div><button class="btn">Save</button></div></form></div>
    <div class="card" style="margin-bottom:16px"><h3>Ganap online payments <span class="pill ${o.ganap.secret_set ? '' : 'amber'}">${o.ganap.secret_set ? 'webhook secret set' : 'not connected'}</span></h3>
      <p class="muted" style="margin:6px 0 12px">Customers pay online from Plan &amp; Billing (GCash, Maya, QR Ph and more) and the plan activates as soon as Ganap confirms the payment. In your Ganap <b>webhook</b> project, set the Endpoint URL to <b>${esc(location.origin)}/api/ganap/webhook</b>, then paste the project UUID and the secret key here. The URL must be public HTTPS; it does not work while KwentaKo runs on localhost.</p>
      <form id="gn" class="grid"><label>Project UUID<input name="ganap_project" value="${esc(o.settings.ganap_project)}" autocomplete="off"></label><label>Secret key<input name="ganap_secret" type="password" autocomplete="off" placeholder="${o.ganap.secret_set ? 'saved — leave blank to keep' : 'paste from Ganap'}"></label><div><button class="btn">Save</button></div></form>
      ${o.ganap.events.length ? `<h3 style="margin-top:16px">Ganap notices waiting for your decision</h3><p class="muted" style="margin:4px 0 10px">Nothing was activated for these. Check each one in your Ganap account, then match it to a firm or dismiss it.</p>` + table([{ t: 'Date', f: (e) => esc(e.created_at.slice(0, 10)) }, { t: 'Ganap ref', f: (e) => esc(e.ref) }, { t: 'Payer', f: (e) => `${esc(e.name || '-')}<div class="muted">${esc(e.email || '')}</div>` }, { t: 'Amount', n: 1, f: (e) => peso(e.amount) }, { t: 'Why', f: (e) => (e.status === 'ignored' ? '<span class="pill amber">not marked paid</span> ' : '') + esc(e.detail) },
        { t: '', f: (e) => `<button class="btn small" data-gm="${esc(e.ref)}">Match</button> <button class="btn ghost small" data-gd="${esc(e.ref)}">Dismiss</button>` }], o.ganap.events) : ''}</div>
    <div class="card" style="margin-bottom:16px"><h3>Email (password codes) <span class="pill ${S.me.mail ? '' : 'amber'}">${S.me.mail ? 'set up' : 'not set up'}</span></h3>
      <p class="muted" style="margin:6px 0 12px">${S.me.mail ? 'Password changes need a 6-digit code sent to the person\'s email, and "Forgot password?" is on the sign-in page. Send yourself a test to check the mailbox.' : 'On the host, set <b>KWENTAKO_SMTP_USER</b> (the mailbox, e.g. noreply@ your domain) and <b>KWENTAKO_SMTP_PASS</b> (its password) to turn on email codes for password changes and "Forgot password?". Purelymail works with the defaults.'}</p>
      ${S.me.mail ? '<button class="btn ghost" id="mailTest">Send me a test email</button>' : ''}</div>
    <div class="card" style="margin-bottom:16px"><h3>Vouchers</h3><p class="muted" style="margin:6px 0 12px">A voucher turns on a paid plan without a payment: for promos, partners, refunds or test accounts. Each code works once. The customer enters it under Plan &amp; Billing.</p>
      <form id="vg" class="grid"><label>Plan<select name="plan"><option value="pro">Pro</option><option value="firm">Firm</option></select></label><label>Months<input name="months" type="number" min="1" max="36" step="1" value="1" required></label>
      <label>How many codes<input name="count" type="number" min="1" max="50" step="1" value="1" required></label><label>Expires (optional)<input name="expires" type="date"></label>
      <label class="full">Note (only you see it)<input name="note" maxlength="120" placeholder="e.g. Facebook promo, partner firm"></label><div><button class="btn">Generate vouchers</button></div></form>
      ${o.vouchers.length ? '<div style="margin-top:14px"></div>' + table([{ t: 'Code', f: (v) => `<span class="vc-code">${esc(v.code)}</span>` }, { t: 'Plan', f: (v) => esc(v.plan === 'firm' ? 'Firm' : 'Pro') }, { t: 'Months', n: 1, f: (v) => v.months },
        { t: 'Status', f: (v) => v.state === 'used' ? `<span class="pill gray">used</span><div class="muted">${esc(v.firm_name || 'a firm')} · ${esc(String(v.used_at).slice(0, 10))}</div>` : v.state === 'unused' ? `<span class="pill">unused</span>${v.expires ? `<div class="muted">until ${esc(v.expires)}</div>` : ''}` : `<span class="pill ${v.state === 'expired' ? 'amber' : 'red'}">${v.state}</span>` },
        { t: 'Note', f: (v) => esc(v.note || '') }, { t: 'Made', f: (v) => esc(v.created_at.slice(0, 10)) },
        { t: '', f: (v) => (v.state === 'unused' ? `<button class="btn ghost small" data-vcopy="${esc(v.code)}">Copy</button> <button class="btn danger small" data-voff="${v.id}">Disable</button>` : '') }], o.vouchers) : ''}</div>
    <div class="card" style="margin-bottom:16px"><h3>Operator details shown on the Terms and Privacy pages</h3><p class="muted" style="margin:6px 0 12px">The Data Privacy Act expects customers to know who holds their data and how to reach you. Leave nothing blank before you go live.</p>
      <form id="lg" class="grid"><label>Business / registered name<input name="legal_name" value="${esc(o.settings.legal_name)}"></label><label>Contact email<input name="legal_email" type="email" value="${esc(o.settings.legal_email)}"></label>
      <label>Business address<input name="legal_address" value="${esc(o.settings.legal_address)}"></label><label>Data Protection Officer (name and email)<input name="legal_dpo" value="${esc(o.settings.legal_dpo)}"></label><div><button class="btn">Save</button></div></form></div>
    <h2>Payments</h2><p class="muted" style="margin:0 0 8px">Waiting payments come first, oldest on top, then the newest 100 that were decided. Look the reference up in GCash before you approve.</p>` + table([{ t: 'Date', f: (p) => esc(String(p.created_at || '').slice(0, 10)) }, { t: 'Firm', f: (p) => esc(p.firm) }, { t: 'Plan', f: (p) => esc(p.plan) }, { t: 'Months', n: 1, f: (p) => p.months }, { t: 'Amount', n: 1, f: (p) => peso(p.amount) }, { t: 'Reference', f: (p) => esc(p.ref_no) + payNote(p) },
      { t: 'Status', f: (p) => (p.status === 'pending' ? `<button class="btn small" data-ok="${p.id}">Approve</button> <button class="btn danger small" data-no="${p.id}">Reject</button>` : `<span class="pill ${p.status === 'approved' ? '' : 'red'}">${p.status}</span>`) }], payRows, { empty: 'No payments yet.' }) +
    `<h2 style="margin-top:18px">Firms</h2>` + table([{ t: 'Firm', f: (f) => `<b>${esc(f.name)}</b>${f.address ? `<div class="muted">${esc(f.address)}</div>` : ''}` }, { t: 'Contact', f: (f) => `${esc(f.contact)}${f.position ? `, ${esc(f.position)}` : ''}<div class="muted">${esc(f.email)}${f.phone ? ` · ${esc(f.phone)}` : ''}</div>` }, { t: 'Plan', f: (f) => `<span class="pill ${f.active_plan === 'free' ? 'gray' : ''}">${f.active_plan}</span>` }, { t: 'Expires', f: (f) => esc(f.plan_expires || '') }, { t: 'Users', n: 1, f: (f) => f.users }, { t: 'Clients', n: 1, f: (f) => f.clients }, { t: 'Joined', f: (f) => esc(f.created_at.slice(0, 10)) },
      { t: '', f: (f) => `<button class="btn ghost small" data-fppl="${f.id}">People</button> <button class="btn ghost small" data-firm="${f.id}">Set plan</button> <button class="btn ghost small" data-fpw="${f.id}">Reset password</button>` }], o.firms));
  QA('[data-fppl]').forEach((b) => (b.onclick = async () => {
    const f = o.firms.find((x) => x.id == b.dataset.fppl);
    try {
      const people = await api('GET', `/api/owner/firms/${f.id}/people`);
      modal(`<h2>People — ${esc(f.name)}</h2>${f.address ? `<p class="muted" style="margin:0 0 10px">${esc(f.address)}</p>` : ''}` + table([{ t: 'Name', f: (u) => `<b>${esc(u.name)}</b>${u.position ? `<div class="muted">${esc(u.position)}</div>` : ''}` }, { t: 'Email', f: (u) => esc(u.email) }, { t: 'Mobile', f: (u) => esc(u.phone) },
        { t: 'Role', f: (u) => `<span class="pill ${u.role === 'admin' ? '' : 'gray'}">${u.role}</span>` }, { t: 'Joined', f: (u) => esc(String(u.created_at || '').slice(0, 10)) }], people) + `<div class="actions"><button class="btn ghost" data-close>Close</button></div>`, true);
    } catch (err) { toast(err.message); }
  }));
  Q('#lg').onsubmit = async (e) => { e.preventDefault(); await api('PUT', '/api/owner/settings', Object.fromEntries(new FormData(e.target))); toast('Saved'); };
  if (Q('#mailTest')) Q('#mailTest').onclick = async (e) => {
    e.target.disabled = true;
    try { const r = await api('POST', '/api/owner/mail-test', {}); toast(`Test email sent to ${r.sent_to} from ${r.from}`); } catch (err) { toast(err.message); } finally { e.target.disabled = false; }
  };
  QA('[data-fpw]').forEach((b) => (b.onclick = async () => { const f = o.firms.find((x) => x.id == b.dataset.fpw); if (!confirm(`Reset the admin password of ${f.name}? Their current password stops working.`)) return;
    try { const r = await api('POST', `/api/owner/firms/${f.id}/reset-password`, {}); modal(`<h2>Temporary password</h2><p>Give this to <b>${esc(r.name)}</b> (${esc(r.email)}) through a channel you trust. It is shown only once.</p><div class="info" style="font-size:20px;font-weight:700;letter-spacing:1px;user-select:all">${esc(r.temp)}</div><p class="muted">They should change it under Team after signing in.</p><div class="actions"><button class="btn" data-close>Done</button></div>`); } catch (err) { toast(err.message); } }));
  Q('#gs').onsubmit = async (e) => { e.preventDefault(); await api('PUT', '/api/owner/settings', Object.fromEntries(new FormData(e.target))); toast('Saved'); };
  Q('#gn').onsubmit = async (e) => { e.preventDefault(); await api('PUT', '/api/owner/settings', Object.fromEntries(new FormData(e.target))); toast('Saved'); render(); };
  QA('[data-gd]').forEach((b) => (b.onclick = async () => { if (confirm('Dismiss this payment without activating a plan?')) { await api('POST', '/api/owner/ganap/' + encodeURIComponent(b.dataset.gd), { action: 'dismiss' }); render(); } }));
  QA('[data-gm]').forEach((b) => (b.onclick = () => openForm({ title: 'Match Ganap payment ' + b.dataset.gm, submit: 'Activate plan', values: { plan: 'pro', months: 1 }, fields: [
    { k: 'firm_id', label: 'Firm', type: 'select', full: true, options: o.firms.map((f) => [f.id, `${f.name} (${f.email})`]) }, { k: 'plan', label: 'Plan', type: 'select', options: [['pro', 'Pro'], ['firm', 'Firm']] }, { k: 'months', label: 'Months', type: 'number' }],
    onSubmit: async (v) => { await api('POST', '/api/owner/ganap/' + encodeURIComponent(b.dataset.gm), { firm_id: Number(v.firm_id), plan: v.plan, months: Number(v.months) }); await refreshMe(); render(); toast('Plan activated'); } })));
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { prompt('Copy this:', text); } };
  Q('#vg').onsubmit = async (e) => {
    e.preventDefault();
    const btn = Q('button', e.target); btn.disabled = true;
    try {
      const v = Object.fromEntries(new FormData(e.target)), r = await api('POST', '/api/owner/vouchers', Object.assign(v, { months: Number(v.months), count: Number(v.count) }));
      const list = r.codes.join('\n'), plan = v.plan === 'firm' ? 'Firm' : 'Pro';
      const box = modal(`<h2>${r.codes.length} voucher${r.codes.length > 1 ? 's' : ''} ready</h2><p class="muted">${plan}, ${v.months} month${v.months > 1 ? 's' : ''} each${v.expires ? `, usable until ${esc(v.expires)}` : ''}. Give each code to one customer: they enter it under Plan &amp; Billing.</p>
        <textarea class="vc-list" readonly rows="${Math.min(10, r.codes.length + 1)}">${esc(list)}</textarea>
        <div class="actions"><button type="button" class="btn ghost" id="vcCopy">Copy all</button><button class="btn" data-close>Done</button></div>`);
      Q('#vcCopy', box).onclick = () => copy(list);
      QA('[data-close]', box).forEach((x) => (x.onclick = () => { closeModal(); render(); }));
    } catch (err) { toast(err.message); }
    btn.disabled = false;
  };
  QA('[data-vcopy]').forEach((b) => (b.onclick = () => copy(b.dataset.vcopy)));
  QA('[data-voff]').forEach((b) => (b.onclick = async () => { if (!confirm('Disable this voucher? It will no longer work.')) return; try { await api('DELETE', '/api/owner/vouchers/' + b.dataset.voff); render(); } catch (err) { toast(err.message); } }));
  const decide = (id, action) => async () => { const note = action === 'reject' ? prompt('Reason (shown to the customer):') : ''; if (note === null) return; try { await api('POST', '/api/owner/payments/' + id, { action, note }); await refreshMe(); render(); } catch (err) { alert(err.message); } };
  QA('[data-ok]').forEach((b) => (b.onclick = decide(b.dataset.ok, 'approve')));
  QA('[data-no]').forEach((b) => (b.onclick = decide(b.dataset.no, 'reject')));
  QA('[data-firm]').forEach((b) => (b.onclick = () => {
    const f = o.firms.find((x) => x.id == b.dataset.firm);
    openForm({ title: `Set plan — ${f.name}`, values: { plan: f.plan, plan_expires: f.plan_expires || today() }, fields: [{ k: 'plan', label: 'Plan', type: 'select', options: [['free', 'Free'], ['pro', 'Pro'], ['firm', 'Firm']] }, { k: 'plan_expires', label: 'Active until', type: 'date' }],
      onSubmit: async (v) => { await api('PUT', '/api/owner/firms/' + f.id, v); await refreshMe(); render(); } });
  }));
};

boot();
