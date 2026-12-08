// Two more store images, from the screens already in store/raw and store/screenshots:
//   store/header-1024x500.png and .jpg   the wide header (Google Play calls it the feature graphic; also fits a page banner)
//   store/search-result-preview.png      how the app looks in an App Store search result: icon, name, subtitle, first three screenshots
// The preview is for looking at, not for uploading: the store builds the real one from the icon, the texts and the screenshots.
// Run: node store-extras.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { browser, sleep } from '../ads/lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), store = path.join(here, 'store');
const png = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
const logo = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(here, '..', 'public', 'logo.svg')).toString('base64');
const raw = (n) => png(path.join(store, 'raw', n + '.png')), framed = (n) => png(path.join(store, 'screenshots', n + '.png'));
const NAME = 'KwentaKo', SUBTITLE = 'Books & BIR tax for PH firms'; // the same texts as the listing (asc.mjs)

const phone = (shot, cls) => `<div class="phone ${cls}"><div class="screen"><div class="status"><span>9:41</span><i></i></div><div class="island"></div><img src="${shot}"></div></div>`;
const header = `<!DOCTYPE html><html><head><style>
  *{box-sizing:border-box;margin:0}
  body{width:1024px;height:500px;overflow:hidden;font-family:'Segoe UI',system-ui,sans-serif;color:#fff;position:relative;
    background:radial-gradient(90% 130% at 8% 0%,#19c591 0%,#0b8a64 36%,#06513c 72%,#043527 100%)}
  .glow{position:absolute;width:620px;height:620px;border-radius:50%;right:-60px;top:40px;background:radial-gradient(circle,#ffd66b40,#ffd66b00 62%)}
  .text{position:absolute;left:64px;top:0;bottom:0;width:470px;display:flex;flex-direction:column;justify-content:center;gap:18px}
  .brand{display:flex;align-items:center;gap:12px;font-size:25px;font-weight:600}
  .brand img{width:46px;height:46px;border-radius:11px;box-shadow:0 6px 16px #0004}
  h1{font-size:47px;line-height:1.06;font-weight:800;letter-spacing:-1.2px}
  h1 em{font-style:normal;color:#ffd978}
  p{font-size:19px;line-height:1.4;color:#d9f3e8;max-width:430px}
  .phone{position:absolute;width:236px;height:514px;border-radius:38px;background:#0b0f0e;padding:7px;box-shadow:0 26px 50px #0009,0 0 0 1.5px #2c3a35 inset}
  .screen{position:relative;width:222px;height:500px;border-radius:32px;overflow:hidden;background:#f4f7f5}
  .status{height:28px;display:flex;align-items:center;justify-content:space-between;padding:4px 18px 0 22px;font-size:9.5px;font-weight:700;color:#10231c;background:#fff}
  .status i{width:34px;height:8px;border-radius:3px;background:#10231c;opacity:.75}
  .island{position:absolute;top:6px;left:50%;width:62px;height:18px;margin-left:-31px;border-radius:10px;background:#0b0f0e}
  .phone img{display:block;width:222px}
  .back{right:30px;top:104px;transform:rotate(6deg)}
  .front{right:250px;top:56px;transform:rotate(-5deg)}
</style></head><body><div class="glow"></div>
  <div class="text"><div class="brand"><img src="${logo}"><span>Kwenta<b>Ko</b></span></div>
    <h1>Every client's books and <em>BIR tax</em>, in one app.</h1>
    <p>Books, financial statements, BIR worksheets and deadlines for Filipino accountants and bookkeepers.</p></div>
  ${phone(raw('05-dashboard'), 'back')}${phone(raw('01-clients'), 'front')}
</body></html>`;

const search = `<!DOCTYPE html><html><head><style>
  *{box-sizing:border-box;margin:0}
  body{width:430px;height:436px;overflow:hidden;font-family:'Segoe UI',system-ui,sans-serif;color:#111;background:#fff}
  .bar{margin:14px 16px 6px;height:38px;border-radius:11px;background:#eeeef0;display:flex;align-items:center;gap:8px;padding:0 12px;font-size:16px;color:#111}
  .bar svg{width:16px;height:16px;stroke:#8a8a8f;fill:none;stroke-width:2.2}
  .app{display:flex;align-items:center;gap:12px;padding:16px 16px 12px}
  .app img{width:62px;height:62px;border-radius:14px;border:1px solid #0000001a}
  .app div{flex:1;min-width:0}.app b{display:block;font-size:17px;font-weight:600}
  .app span{display:block;font-size:13.5px;color:#8a8a8f;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .app .get{display:inline-block;flex:none;margin:0;background:#eeeef0;color:#0a7aff;font-weight:700;font-size:15px;padding:6px 20px;border-radius:99px;overflow:visible}
  .shots{display:flex;gap:8px;padding:0 16px}
  .shots img{flex:1;min-width:0;width:0;border-radius:12px;border:1px solid #0000001a}
</style></head><body>
  <div class="bar"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5 21 21"/></svg>kwentako</div>
  <div class="app"><img src="${png(path.join(store, 'app-icon-1024.png'))}"><div><b>${NAME}</b><span>${SUBTITLE.replace(/&/g, '&amp;')}</span></div><span class="get">Get</span></div>
  <div class="shots"><img src="${framed('01-clients')}"><img src="${framed('02-client-overview')}"><img src="${framed('03-reports')}"></div>
</body></html>`;

const b = await browser({ port: 9399, width: 1024, height: 500 });
const render = async (html, w, h, scale, name, jpeg) => {
  const tmp = path.join(store, '_extra.html'); fs.writeFileSync(tmp, html);
  await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false });
  await b.go(pathToFileURL(tmp).href, 1200); await sleep(400);
  fs.writeFileSync(path.join(store, name + '.png'), await b.shot({ format: 'png' }));
  if (jpeg) fs.writeFileSync(path.join(store, name + '.jpg'), await b.shot({ format: 'jpeg', quality: 93 }));
  fs.rmSync(tmp); console.log('made', name, `${w * scale}x${h * scale}`);
};
try {
  await render(header, 1024, 500, 1, 'header-1024x500', true);
  await render(search, 430, 436, 3, 'search-result-preview', false);
} finally { b.close(); }
process.exit(0);
