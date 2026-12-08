// Plays every MP4 in out/ from start to end (fast) and reports decode errors.
import fs from 'node:fs';
import path from 'node:path';
import { browser, serve, ROOT } from './lib.mjs';
const srv = await serve(4636);
const b = await browser({ port: 9392, width: 800, height: 600 });
await b.go('http://127.0.0.1:4636/package.json', 400);
for (const f of fs.readdirSync(path.join(ROOT, 'out')).filter((x) => x.endsWith('.mp4'))) {
  console.log(f, await b.ev(`(async()=>{
    const v=document.createElement('video'); v.muted=true; v.src='/out/${f}'; document.body.append(v);
    await new Promise(r=>{v.onloadeddata=r;v.onerror=r;setTimeout(r,5000)}); v.playbackRate=16; try{await v.play()}catch(e){}
    await new Promise(r=>{v.onended=r;v.onerror=r;setTimeout(r,25000)});
    const q=v.getVideoPlaybackQuality(), o={ended:v.ended,reached:+v.currentTime.toFixed(1),of:+v.duration.toFixed(1),error:v.error&&v.error.message,frames:q.totalVideoFrames};
    v.remove(); return JSON.stringify(o);
  })()`));
}
b.close(); srv.close(); process.exit(0);
