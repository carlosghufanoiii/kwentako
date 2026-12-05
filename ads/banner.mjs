// Renders the Pro-plan banners to out/banners/*.png
import fs from 'node:fs';
import path from 'node:path';
import { browser, serve, ROOT, sleep } from './lib.mjs';
const SIZES = [['banner-1200x630', 1200, 630, ''], ['banner-square-1080', 1080, 1080, 'sq'], ['banner-wide-1640x624', 1640, 624, 'wide']];
const out = path.join(ROOT, 'out', 'banners'); fs.mkdirSync(out, { recursive: true });
const srv = await serve(4633); const b = await browser({ port: 9389 });
for (const [name, w, h, v] of SIZES) { await b.size(w, h, 1); await b.go(`http://127.0.0.1:4633/banner.html?v=${v}`, 900); await sleep(300); fs.writeFileSync(path.join(out, name + '.png'), await b.shot()); console.log(name); }
b.close(); srv.close(); process.exit(0);
