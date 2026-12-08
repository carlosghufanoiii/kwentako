// Draws the iOS app icon (1024x1024) and launch splash (2732x2732) from public/logo.svg with headless Edge/Chrome.
// Run: node make-icons.mjs   (then flatten-png.ps1 removes the alpha channel, which the App Store refuses on icons)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, sleep } from '../ads/lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.join(here, 'ios', 'App', 'App', 'Assets.xcassets');
const logo = fs.readFileSync(path.join(here, '..', 'public', 'logo.svg'), 'utf8');
// iOS rounds the icon corners itself, so the icon is the logo with square corners
const square = logo.replace(/ rx="15"/g, '');
const mark = logo.replace(/<rect width="64" height="64" rx="15" fill="url\(#(bg|glow)\)"\/>/g, ''); // the K alone
const uri = (s) => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64');

const pages = {
  icon: [1024, `<body style="margin:0"><img src="${uri(square)}" style="width:1024px;height:1024px;display:block"></body>`],
  splash: [2732, `<body style="margin:0;width:2732px;height:2732px;display:flex;flex-direction:column;align-items:center;justify-content:center;
    background:radial-gradient(circle at 30% 20%,#14b886 0%,#0a7d5b 45%,#053b2d 100%);font-family:'Segoe UI',system-ui,sans-serif">
    <img src="${uri(mark)}" style="width:560px;height:560px">
    <div style="color:#fff;font-size:150px;font-weight:600;letter-spacing:-3px;margin-top:10px">Kwenta<b style="font-weight:800">Ko</b></div></body>`],
};

const b = await browser({ port: 9395, width: 1024, height: 1024 });
const out = {};
try {
  for (const [name, [px, html]] of Object.entries(pages)) {
    await b.size(px, px, 1);
    await b.go('data:text/html;base64,' + Buffer.from('<!DOCTYPE html><html>' + html + '</html>').toString('base64'), 900);
    await sleep(300);
    out[name] = await b.shot({ format: 'png', captureBeyondViewport: false });
  }
} finally { b.close(); }

const write = (rel, buf) => { fs.writeFileSync(path.join(assets, rel), buf); console.log('wrote', rel, buf.length, 'bytes'); };
write('AppIcon.appiconset/AppIcon-512@2x.png', out.icon);
for (const f of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) write('Splash.imageset/' + f, out.splash);
fs.mkdirSync(path.join(here, 'store'), { recursive: true });
fs.writeFileSync(path.join(here, 'store', 'app-icon-1024.png'), out.icon);
process.exit(0);
