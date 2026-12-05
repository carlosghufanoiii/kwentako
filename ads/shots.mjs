// Captures real KwentaKo screens for the ads, from a throwaway server with sample data (never touches data/kwentako.db).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, sleep, ROOT } from './lib.mjs';

const PORT = 4621, base = `http://localhost:${PORT}`;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-ads-data-'));
const app = spawn(process.execPath, ['server.js'], { cwd: path.join(ROOT, '..'), env: { ...process.env, PORT: String(PORT), KWENTAKO_DATA: data }, stdio: 'ignore' });
const out = path.join(ROOT, 'shots'); fs.mkdirSync(out, { recursive: true });
for (let i = 0; i < 40; i++) { await sleep(200); try { if ((await fetch(base)).ok) break; } catch {} }

const b = await browser({ width: 1280, height: 800, scale: 2 });
const clean = `(()=>{const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode())if(n.nodeValue.includes('(Sample)'))n.nodeValue=n.nodeValue.replace(/\\s*\\(Sample\\)/g,'');})()`;
const shot = async (name) => { await b.ev(clean); await sleep(120); fs.writeFileSync(path.join(out, name + '.png'), await b.shot()); console.log('shot', name); };
const nav = async (hash, wait = 800) => { await b.ev(`location.hash='#/${hash}'`); await sleep(wait); };

try {
  await b.go(base, 1200);
  await b.ev(`localStorage.kk_theme='light'`);
  await b.ev(`(()=>{const f=document.querySelector('#authForm');f.firm.value='Santos Accounting';f.name.value='Maria Santos';f.email.value='maria@example.ph';f.password.value='password123';f.agree.checked=true;f.requestSubmit();})()`);
  await sleep(1200);
  await b.ev(`loadDemo()`); await sleep(1200);
  await b.ev(`(async()=>{
    await api('POST','/api/clients',{name:'Reyes Dental Clinic',entity_type:'individual',tax_type:'8pct',tin:'412-556-781-000',rdo:'044'});
    await api('POST','/api/clients',{name:'Bayanihan Builders Corp.',entity_type:'corporation',tax_type:'vat',tin:'009-881-245-000',rdo:'050',has_employees:1,withholds_ewt:1});
    const td=new Date().toISOString().slice(0,10);
    for (const c of (await api('GET','/api/clients'))) for (const f of (await api('GET','/api/c/'+c.id+'/filings?year='+td.slice(0,4)))) if (f.due_date<td) await api('PUT','/api/c/'+c.id+'/filings/'+f.id,{status:'filed',filed_date:f.due_date,ref_no:'eBIR-'+f.id});
    await refreshMe(); S.cid=S.clients.find(c=>/Dela Cruz/.test(c.name)).id; localStorage.kk_cid=S.cid;
  })()`);
  await sleep(4000);
  for (const p of ['dashboard', 'clients', 'deadlines', 'c/overview', 'c/sales', 'c/purchases', 'c/reports', 'c/tax', 'c/compliance', 'intl']) { await nav(p); await shot(p.replace('/', '-')); }
  await nav('c/filing', 1000); await b.ev(`S.q=1;render()`); await sleep(900); await shot('c-filing');
  await nav('c/reports'); await b.ev(`repTab='bs';render()`); await sleep(700); await shot('c-reports-bs');
  await nav('c/sales'); await b.ev(`document.querySelector('#add').click()`); await sleep(400);
  await b.ev(`(()=>{const f=document.querySelector('#modalBox form');f.contact_name.value='Mabuhay Hardware';f.amount.value=56000;f.amount.dispatchEvent(new Event('input',{bubbles:true}));})()`); await sleep(300);
  await shot('sale-form'); await b.ev(`closeModal()`);
  await nav('calc'); await b.ev(`calcSel.calc='ind';render()`); await sleep(400);
  await b.ev(`(()=>{const f=document.querySelector('#cf');f.sales.value=1800000;f.cogs.value=300000;f.expenses.value=250000;f.dispatchEvent(new Event('input'))})()`); await sleep(300); await shot('calc-ind');
  await b.ev(`document.querySelector('#main').scrollTop=260`); await sleep(200); await shot('calc-ind-2');
  await b.ev(`calcSel.calc='pay';render()`); await sleep(400);
  await b.ev(`(()=>{const f=document.querySelector('#cf');f.monthlyBasic.value=35000;f.dispatchEvent(new Event('input'))})()`); await sleep(300); await shot('calc-pay');
  // narrow (phone-width) captures for the vertical reels
  await b.size(430, 880, 3);
  for (const p of ['dashboard', 'c/overview', 'c/compliance', 'deadlines', 'c/reports']) { await nav(p, 900); await shot('m-' + p.replace('/', '-')); }
  await nav('calc'); await b.ev(`calcSel.calc='ind';render()`); await sleep(400);
  await b.ev(`(()=>{const f=document.querySelector('#cf');f.sales.value=1800000;f.cogs.value=300000;f.expenses.value=250000;f.dispatchEvent(new Event('input'))})()`); await sleep(300); await shot('m-calc-ind');
  console.log('ERRORS:', b.errors.length ? b.errors.join('\n') : 'none');
} finally {
  b.close(); app.kill(); await sleep(500); fs.rmSync(data, { recursive: true, force: true });
}
process.exit(0);
