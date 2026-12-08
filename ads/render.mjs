// Renders the ads to MP4.   node render.mjs            (all)
//                            node render.mjs reel-excel (one)
//                            node render.mjs --stills   (only preview PNGs, fast, for checking the design)
import fs from 'node:fs';
import path from 'node:path';
import { browser, serve, ROOT } from './lib.mjs';
import { ADS } from './ads.mjs';

const args = process.argv.slice(2), stills = args.includes('--stills'), ids = args.filter((a) => !a.startsWith('--'));
const FPS = 30;
fs.mkdirSync(path.join(ROOT, 'out', 'stills'), { recursive: true });
const srv = await serve(4637);
let port = 9390;
for (const ad of ADS) {
  if (ids.length && !ids.includes(ad.id)) continue;
  const b = await browser({ port: port++, width: ad.w, height: ad.h });
  try {
    await b.go(`http://127.0.0.1:4637/stage.html?ad=${ad.id}`, 1200);
    const info = await b.ev('window.prep()');
    console.log(`${ad.id}: ${info.total.toFixed(1)}s, ${info.frames} frames`);
    // one still per scene (near its end, when everything has animated in)
    for (let i = 0; i < info.scenes.length; i++) {
      const s = info.scenes[i];
      await b.ev(`window.seek(${Math.min(s.start + s.dur - 0.45, s.start + s.dur * 0.8)})`);
      fs.writeFileSync(path.join(ROOT, 'out', 'stills', `${ad.id}-${i + 1}.jpg`), await b.shot({ format: 'jpeg', quality: 82 }));
    }
    if (!stills) {
      await b.ev('window.encStart()');
      const t0 = Date.now();
      for (let f = 0; f < info.frames; f++) {
        await b.ev(`window.seek(${f / FPS})`);
        const r = await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 96 });
        await b.ev(`window.addFrame("${r.data}", ${f})`);
        if (f % 150 === 0) console.log(`  frame ${f}/${info.frames} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      }
      console.log('  saved out/' + await b.ev('window.finish()'));
    }
    if (b.errors.length) console.log('  PAGE ERRORS:\n  ' + b.errors.join('\n  '));
  } catch (e) { console.log(`  FAILED ${ad.id}: ${e.message}`); if (b.errors.length) console.log('  ' + b.errors.join('\n  ')); }
  b.close();
}
srv.close(); process.exit(0);
