// App Store images: each raw screen (store/raw, from store-shots.mjs) in a phone frame on the brand background,
// with a headline. Makes store/screenshots/*.png at 1320x2868 (iPhone 6.9", accepted for every iPhone size).
// Run: node store-frames.mjs   then: powershell -File flatten-png.ps1 store/screenshots/*.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, sleep } from '../ads/lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const raw = path.join(here, 'store', 'raw'), out = path.join(here, 'store', 'screenshots');
fs.mkdirSync(out, { recursive: true });
const SLIDES = [
  ['01-clients', 'Every client.<br><em>One app.</em>', 'Books, BIR forms and deadlines for your whole practice'],
  ['02-client-overview', 'Books that <em>build themselves</em>', 'Record a sale. The journal, VAT and withholding follow.'],
  ['03-reports', 'Statements, <em>always updated</em>', 'Income statement, balance sheet, trial balance and GL'],
  ['04-bir-tax', 'BIR tax, <em>from the books</em>', '2550Q, 2551Q, 1601-EQ, 1701Q and 1702Q worksheets'],
  ['05-dashboard', 'Never miss a <em>BIR deadline</em>', "Every client's filings, due dates and status at a glance"],
  ['06-calculators', '15 BIR <em>calculators</em>', '8% or graduated? See which is lower in seconds.'],
];
const png = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
const logo = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(here, '..', 'public', 'logo.svg')).toString('base64');
const statusIcons = `<svg width="78" height="14" viewBox="0 0 78 14"><g fill="#10231c"><rect x="0" y="9" width="3.4" height="5" rx="1"/><rect x="5" y="6.5" width="3.4" height="7.5" rx="1"/><rect x="10" y="4" width="3.4" height="10" rx="1"/><rect x="15" y="1" width="3.4" height="13" rx="1"/>
  <path d="M31 4.2a10 10 0 0 1 13 0l-1.6 1.7a7.6 7.6 0 0 0-9.8 0zM34 7.4a5.6 5.6 0 0 1 7 0l-1.7 1.8a3.2 3.2 0 0 0-3.6 0zM37.5 10.6l1.8 1.9-1.8 1.5-1.8-1.5z"/>
  <rect x="52" y="1.5" width="22" height="11" rx="3.2" fill="none" stroke="#10231c" stroke-opacity=".45" stroke-width="1.2"/><rect x="54" y="3.5" width="16.5" height="7" rx="1.8"/><rect x="75.2" y="5" width="1.6" height="4" rx=".8" fill-opacity=".45"/></g></svg>`;

const page = (shot, title, sub) => `<!DOCTYPE html><html><head><style>
  *{box-sizing:border-box;margin:0}
  body{width:440px;height:956px;overflow:hidden;font-family:'Segoe UI',system-ui,sans-serif;color:#fff;position:relative;
    background:radial-gradient(120% 70% at 15% 0%,#19c591 0%,#0b8a64 38%,#06513c 75%,#043527 100%)}
  .glow{position:absolute;width:520px;height:520px;border-radius:50%;left:-40px;top:420px;background:radial-gradient(circle,#ffd66b33,#ffd66b00 65%)}
  .brand{position:absolute;top:34px;left:0;right:0;display:flex;justify-content:center;align-items:center;gap:8px;font-size:15px;font-weight:600;opacity:.92}
  .brand img{width:24px;height:24px;border-radius:6px}
  .head{position:absolute;top:70px;left:24px;right:24px;height:150px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:12px;text-align:center}
  h1{font-size:37px;line-height:1.08;font-weight:800;letter-spacing:-.8px}
  h1 em{font-style:normal;color:#ffd978}
  p{padding:0 16px;font-size:15.5px;line-height:1.35;color:#d9f3e8}
  .phone{position:absolute;left:50%;top:232px;width:352px;height:766px;margin-left:-176px;border-radius:56px;background:#0b0f0e;padding:10px;
    box-shadow:0 30px 60px #0008,0 0 0 1.5px #2c3a35 inset,0 0 0 2px #00000055}
  .screen{position:relative;width:332px;height:746px;border-radius:47px;overflow:hidden;background:#f4f7f5}
  .status{height:41px;display:flex;align-items:center;justify-content:space-between;padding:6px 26px 0 34px;font-size:13.5px;font-weight:700;color:#10231c;background:#fff}
  .island{position:absolute;top:9px;left:50%;width:92px;height:27px;margin-left:-46px;border-radius:14px;background:#0b0f0e}
  .shot{display:block;width:332px}
</style></head><body><div class="glow"></div>
  <div class="brand"><img src="${logo}"><span>Kwenta<b>Ko</b></span></div>
  <div class="head"><h1>${title}</h1><p>${sub}</p></div>
  <div class="phone"><div class="screen"><div class="status"><span>9:41</span>${statusIcons}</div><div class="island"></div><img class="shot" src="${shot}"></div></div>
</body></html>`;

const b = await browser({ port: 9398, width: 440, height: 956 });
try {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 956, deviceScaleFactor: 3, mobile: false });
  for (const [name, title, sub] of SLIDES) {
    const html = page(png(path.join(raw, name + '.png')), title, sub);
    const tmp = path.join(out, '_frame.html'); fs.writeFileSync(tmp, html);
    await b.go('file:///' + tmp.replace(/\\/g, '/'), 900); await sleep(300);
    fs.writeFileSync(path.join(out, name + '.png'), await b.shot({ format: 'png' }));
    fs.rmSync(tmp);
    console.log('framed', name);
  }
} finally { b.close(); }
process.exit(0);
