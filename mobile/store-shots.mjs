// Raw app screens for the App Store images, in iOS-app mode, from a throwaway server with a sample firm.
// Makes store/raw/*.png (440x902 points at 3x: the iPhone screen below the status bar). Then run store-frames.mjs.
// Run: node store-shots.mjs   (needs nothing running; uses port 4699 and a temporary data folder)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { browser, sleep } from '../ads/lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.join(here, '..');
const out = path.join(here, 'store', 'raw'); fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-shots-'));
const app = spawn(process.execPath, ['server.js'], { cwd: repo, env: { ...process.env, PORT: '4699', KWENTAKO_DATA: data }, stdio: 'ignore' });
const base = 'http://localhost:4699';
for (let i = 0; i < 40; i++) { await sleep(200); try { if ((await fetch(base)).ok) break; } catch {} }
const b = await browser({ port: 9397, width: 440, height: 902 });
try {
  await b.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) KwentaKoApp/1.0 (iOS)' });
  await b.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 902, deviceScaleFactor: 3, mobile: true });
  await b.go(base, 1500);
  await b.ev(`(()=>{const f=document.querySelector('#authForm');f.firm.value='Santos & Reyes Accounting';f.name.value='Maria Santos';f.email.value='maria@example.ph';f.password.value='store-shots-123456';f.agree.checked=true;f.requestSubmit();})()`);
  await sleep(1800); await b.ev('loadDemo()'); await sleep(2000);
  // a fuller firm: two more clients, and every filing already past its due date marked filed (no wall of "Overdue")
  await b.ev(`(async()=>{
    await api('POST','/api/clients',{name:'Bayanihan Bakeshop',entity_type:'individual',tax_type:'8pct',tin:'123-456-789-000',rdo:'043'});
    await api('POST','/api/clients',{name:'Luzon Agri Supply Corp.',entity_type:'corporation',tax_type:'vat',tin:'234-567-891-000',rdo:'050',has_employees:true,withholds_ewt:true});
    const t=today(); let n=0;
    for (const f of await api('GET','/api/deadlines')) if (f.due_date < t) { await api('PUT','/api/c/'+f.client_id+'/filings/'+f.id,{status:'filed',filed_date:f.due_date,ref_no:'REF-'+f.id}); n++; }
    return n; })()`);
  const sample = await b.ev(`api('GET','/api/clients').then(c=>c.find(x=>/Sample/.test(x.name)).id)`);
  await b.ev(`localStorage.kk_cid='${sample}'`);
  await b.ev(`location.hash='#/dashboard'`); await b.send('Page.reload'); await sleep(2500); // reload: the app keeps its client list in memory
  const shots = [['01-clients', 'clients'], ['02-client-overview', 'c/overview'], ['03-reports', 'c/reports'], ['04-bir-tax', 'c/tax'], ['05-dashboard', 'dashboard'], ['06-calculators', 'calc']];
  for (const [name, hash] of shots) {
    await b.ev(`location.hash='#/${hash}'`); await sleep(1800);
    await b.ev('window.scrollTo(0,0)'); await sleep(250);
    if (hash === 'calc') { // a worked example: fill gross, cost and expenses, then show the result and the method comparison
      await b.ev(`(()=>{const f=document.querySelector('#cf'),i=[...f.querySelectorAll('input')];[1800000,600000,250000].forEach((v,n)=>{i[n].value=v});f.dispatchEvent(new Event('input',{bubbles:true}));
        const r=document.querySelector('.result-card').getBoundingClientRect().top+scrollY-84;window.scrollTo(0,r);})()`);
      await sleep(500);
    }
    fs.writeFileSync(path.join(out, name + '.png'), await b.shot({ format: 'png' }));
    console.log('shot', name);
  }
  if (b.errors.length) console.log('page errors:', b.errors.join('\n'));
} finally { b.close(); app.kill(); await sleep(600); try { fs.rmSync(data, { recursive: true, force: true }); } catch {} }
process.exit(0);
