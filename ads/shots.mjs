// Captures real KwentaKo screens for the ads, from a throwaway server with sample data (never touches data/kwentako.db).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browser, sleep, ROOT } from './lib.mjs';

const PORT = 4621, base = `http://localhost:${PORT}`;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-ads-data-'));
const app = spawn(process.execPath, ['server.js'], { cwd: path.join(ROOT, '..'), env: { ...process.env, PORT: String(PORT), KWENTAKO_DATA: data, // a mailbox that is never used, so 'Forgot password?' shows
  KWENTAKO_SMTP_HOST: '127.0.0.1', KWENTAKO_SMTP_PORT: '9', KWENTAKO_SMTP_USER: 'noreply@example.ph', KWENTAKO_SMTP_PASS: 'unused' }, stdio: 'ignore' });
const out = path.join(ROOT, 'shots'); fs.mkdirSync(out, { recursive: true });
for (let i = 0; i < 40; i++) { await sleep(200); try { if ((await fetch(base)).ok) break; } catch {} }

const b = await browser({ width: 1280, height: 800, scale: 2 });
const clean = `(()=>{const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode())if(n.nodeValue.includes('(Sample)'))n.nodeValue=n.nodeValue.replace(/\\s*\\(Sample\\)/g,'');})()`;
const shot = async (name) => { await b.ev(clean); await sleep(120); fs.writeFileSync(path.join(out, name + '.png'), await b.shot()); console.log('shot', name); };
const nav = async (hash, wait = 800) => { await b.ev(`location.hash='#/${hash}'`); await sleep(wait); };

try {
  await b.go(base, 1200);
  await b.ev(`localStorage.kk_theme='light'`);
  await b.ev(`(()=>{const f=document.querySelector('#authForm');f.firm.value='Santos Accounting';f.name.value='Maria Santos';f.email.value='maria@example.ph';f.password.value='password-123456';f.agree.checked=true;f.requestSubmit();})()`);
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
  // Pro tools: the sample firm is put on Pro, then a corporate client gets employees, payroll runs, fixed assets, tasks and billing statements
  await b.ev(`(async()=>{
    const me=await api('GET','/api/me'), d=new Date(), ym=(k)=>{const x=new Date(d.getFullYear(),d.getMonth()+k,1);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')}, end=(p)=>{const [y,m]=p.split('-').map(Number);return p+'-'+String(new Date(y,m,0).getDate()).padStart(2,'0')}, td=d.toISOString().slice(0,10);
    await api('PUT','/api/owner/firms/'+me.firm.id,{plan:'pro',plan_expires:(d.getFullYear()+1)+'-12-31'});
    await refreshMe(); const bb=S.clients.find(c=>/Bayanihan/.test(c.name)).id, dc=S.clients.find(c=>/Dela Cruz/.test(c.name)).id, rd=S.clients.find(c=>/Reyes/.test(c.name)).id;
    for (const [name,position,b,al] of [['Andres Bautista','Site Engineer',48000,3000],['Liza Mendoza','Accounting Staff',26000,1500],['Ramon Villanueva','Foreman',32000,2000],['Joy Santiago','Admin Assistant',19000,1000],['Mark Dizon','Heavy Equipment Operator',28000,1500],['Celia Ramos','HR Officer',30000,1500]])
      await api('POST','/api/c/'+bb+'/employees',{name,position,monthly_basic:b,allowance:al,tin:''});
    for (const [name,position,b,al] of [['Rosa Aquino','Store Supervisor',22000,1000],['Ben Castro','Sales Clerk',16000,500]]) await api('POST','/api/c/'+dc+'/employees',{name,position,monthly_basic:b,allowance:al,tin:''});
    for (const c of [bb,dc]) for (const k of [-2,-1,0]) await api('POST','/api/c/'+c+'/payroll/run',{period:ym(k),pay_date:end(ym(k))});
    for (const [name,category,acquired,cost,life] of [['Isuzu Elf truck','Transportation equipment','2025-03-15',1450000,60],['Mini excavator','Machinery and equipment','2024-08-01',3200000,120],['Office computers (5 units)','Computer equipment','2025-06-10',225000,36],['Conference table and chairs','Furniture and fixtures','2025-01-20',68000,60],['Container site office','Building','2024-11-05',480000,120]])
      await api('POST','/api/c/'+bb+'/assets',{name,category,acquired,cost,salvage:0,life});
    await api('POST','/api/c/'+bb+'/depreciation',{period:ym(0)});
    await api('POST','/api/tasks/checklist',{client_id:bb,month:ym(-1),assignee:me.user.id});
    await api('POST','/api/tasks/checklist',{client_id:dc,month:ym(-1),assignee:me.user.id});
    const t=(await api('GET','/api/tasks')).tasks; for (const x of t.slice(0,3)) await api('PUT','/api/tasks/'+x.id,{status:'done'}); for (const x of t.slice(3,5)) await api('PUT','/api/tasks/'+x.id,{status:'doing'});
    await api('POST','/api/tasks',{title:'Prepare audited FS for annual ITR',client_id:bb,due:end(ym(1)),assignee:me.user.id,repeat:'none'});
    await api('POST','/api/tasks',{title:"Renew Mayor's permit",client_id:rd,due:ym(1)+'-20',repeat:'none'});
    await api('POST','/api/fees',{client_id:bb,date:td,due:end(ym(0)),vat:true,ewt_rate:10,items:[{desc:'Monthly bookkeeping and BIR compliance',amount:15000},{desc:'Payroll processing (6 employees)',amount:3500}]});
    await api('POST','/api/fees',{client_id:dc,date:td,due:end(ym(0)),items:[{desc:'Monthly bookkeeping',amount:5000},{desc:'Quarterly VAT return (2550Q)',amount:2500}]});
    const r=await api('POST','/api/fees',{client_id:rd,date:td,items:[{desc:'Bookkeeping and 1701Q preparation',amount:4500}]});
    await api('PUT','/api/fees/'+r.id,{paid:true,paid_at:td,paid_ref:'GCash 1029384756'});
    await refreshMe(); S.cid=bb; localStorage.kk_cid=bb;
  })()`);
  await sleep(1500);
  await nav('c/payroll', 1000); await shot('c-payroll');
  await b.ev(`(async()=>{const d=await api('GET',C('/payroll'));await viewPayrun(d.runs[0].id)})()`); await sleep(900); await shot('payrun'); await b.ev(`closeModal()`);
  await nav('c/assets', 1000); await shot('c-assets');
  await nav('work', 1000); await shot('work');
  await nav('fees', 1000); await shot('fees');
  await b.ev(`document.querySelector('[data-fev]')?.click()`); await sleep(900); await shot('soa'); await b.ev(`closeModal()`);
  await nav('c/filing', 1000); await b.ev(`S.q=Math.floor(new Date().getMonth()/3)+1;render()`); await sleep(900); await shot('c-filing-pro');
  // narrow (phone-width) captures for the vertical reels
  await b.size(430, 1600, 3); // tall phone captures (the whole page, not just the first screen), so the reels can pan down to the lists
  for (const p of ['c/payroll', 'c/assets', 'work', 'fees']) { await nav(p, 1000); await shot('m-' + p.replace('/', '-')); }
  await b.ev(`S.cid=S.clients.find(c=>/Dela Cruz/.test(c.name)).id;localStorage.kk_cid=S.cid`);
  for (const p of ['dashboard', 'c/overview', 'c/compliance', 'deadlines', 'c/reports', 'c/filing', 'intl']) { await nav(p, 900); await shot('m-' + p.replace('/', '-')); }
  await nav('dashboard', 900); await b.ev(`document.body.classList.add('nav-open')`); await sleep(500); await shot('m-menu'); await b.ev(`closeNav()`);
  await nav('calc'); await b.ev(`calcSel.calc='ind';render()`); await sleep(400);
  await b.ev(`(()=>{const f=document.querySelector('#cf');f.sales.value=1800000;f.cogs.value=300000;f.expenses.value=250000;f.dispatchEvent(new Event('input'))})()`); await sleep(300); await shot('m-calc-ind');
  // sign-in with 'Forgot password?', then the screen for the emailed code
  await b.ev(`fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})`); await b.go(base, 1500);
  await b.ev(`setAuthMode('login');document.querySelector('#authForm').email.value='maria@example.ph';document.querySelector('#authForm').scrollIntoView({block:'start'});scrollBy(0,-90)`); await sleep(500); await shot('m-login');
  await b.ev(`setAuthMode('reset','If maria@example.ph has a KwentaKo account, a 6-digit code is on its way to it. It expires in 10 minutes. Check your spam folder too.');const f=document.querySelector('#authForm');f.otp.value='482913';f.password.value='new-password-2026';f.scrollIntoView({block:'start'});scrollBy(0,-90)`); await sleep(500); await shot('m-reset');
  console.log('ERRORS:', b.errors.length ? b.errors.join('\n') : 'none');
} finally {
  b.close(); app.kill(); await sleep(500); fs.rmSync(data, { recursive: true, force: true });
}
process.exit(0);
