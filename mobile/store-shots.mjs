// App Store screenshots (iPhone 6.9": 1320x2868) of the app in iOS-app mode, from a throwaway server with the sample firm.
// Run: node store-shots.mjs   (needs nothing running; uses port 4699 and a temporary data folder)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { browser, sleep } from '../ads/lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.join(here, '..');
const out = path.join(here, 'store', 'screenshots'); fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-shots-'));
const app = spawn(process.execPath, ['server.js'], { cwd: repo, env: { ...process.env, PORT: '4699', KWENTAKO_DATA: data }, stdio: 'ignore' });
const base = 'http://localhost:4699';
for (let i = 0; i < 40; i++) { await sleep(200); try { if ((await fetch(base)).ok) break; } catch {} }
const b = await browser({ port: 9397, width: 440, height: 956 });
try {
  await b.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) KwentaKoApp/1.0 (iOS)' });
  await b.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 956, deviceScaleFactor: 3, mobile: true });
  await b.go(base, 1500);
  await b.ev(`(()=>{const f=document.querySelector('#authForm');f.firm.value='Santos & Reyes Accounting';f.name.value='Maria Santos';f.email.value='maria@example.ph';f.password.value='store-shots-123456';f.agree.checked=true;f.requestSubmit();})()`);
  await sleep(1800); await b.ev('loadDemo()'); await sleep(2000);
  const shots = [['01-dashboard', 'dashboard'], ['02-client-overview', 'c/overview'], ['03-reports', 'c/reports'], ['04-bir-tax', 'c/tax'], ['05-deadlines', 'deadlines'], ['06-calculators', 'calc']];
  for (const [name, hash] of shots) {
    await b.ev(`location.hash='#/${hash}'`); await sleep(1600);
    await b.ev('window.scrollTo(0,0)'); await sleep(200);
    fs.writeFileSync(path.join(out, name + '.png'), await b.shot({ format: 'png' }));
    console.log('shot', name);
  }
  if (b.errors.length) console.log('page errors:', b.errors.join('\n'));
} finally { b.close(); app.kill(); await sleep(600); try { fs.rmSync(data, { recursive: true, force: true }); } catch {} }
process.exit(0);
