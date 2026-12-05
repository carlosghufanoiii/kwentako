// Plays each rendered MP4 in the browser to confirm it decodes: duration, size, audio present, and a frame grab from the middle.
import fs from 'node:fs';
import path from 'node:path';
import { browser, serve, ROOT, sleep } from './lib.mjs';
import { ADS } from './ads.mjs';
const srv = await serve(4631);
const b = await browser({ port: 9399, width: 960, height: 960 });
for (const ad of ADS) {
  if (!fs.existsSync(path.join(ROOT, 'out', ad.id + '.mp4'))) { console.log(ad.id, 'MISSING'); continue; }
  await b.go('http://127.0.0.1:4631/package.json', 300);
  const r = await b.ev(`(async()=>{
    document.body.innerHTML='<video id="v" style="position:fixed;inset:0;width:100%;height:100%;background:#000;object-fit:contain" muted playsinline></video>';
    const v=document.querySelector('#v'); v.src='/out/${ad.id}.mp4';
    await new Promise((ok,no)=>{v.onloadedmetadata=ok;v.onerror=()=>no(new Error('decode error '+(v.error&&v.error.message)))});
    v.currentTime=v.duration*0.62; await new Promise(ok=>v.onseeked=ok);
    // audio check: decode the file's audio and measure its level
    const buf=await (await fetch(v.src)).arrayBuffer(); const ac=new OfflineAudioContext(2,48000,48000); const a=await ac.decodeAudioData(buf);
    const ch=a.getChannelData(0); let peak=0,sum=0; for(let i=0;i<ch.length;i+=7){const x=Math.abs(ch[i]); if(x>peak)peak=x; sum+=x*x;}
    let ts=0,tn=0; for(let i=Math.floor((a.duration-2.4)*48000);i<Math.floor((a.duration-1.7)*48000);i++){ts+=ch[i]*ch[i];tn++;}
    return JSON.stringify({musicTailRms:+Math.sqrt(ts/tn).toFixed(4),duration:+v.duration.toFixed(2),w:v.videoWidth,h:v.videoHeight,audioSeconds:+a.duration.toFixed(2),peak:+peak.toFixed(3),rms:+Math.sqrt(sum/(ch.length/7)).toFixed(4)});
  })()`);
  await sleep(300);
  fs.writeFileSync(path.join(ROOT, 'out', 'stills', `check-${ad.id}.jpg`), await b.shot({ format: 'jpeg', quality: 80 }));
  console.log(ad.id, r, (fs.statSync(path.join(ROOT, 'out', ad.id + '.mp4')).size / 1048576).toFixed(1) + ' MB');
}
b.close(); srv.close(); process.exit(0);
