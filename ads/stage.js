// Builds one ad as a seekable DOM timeline, then encodes it to MP4 inside the browser (WebCodecs + mp4-muxer).
import { Muxer, ArrayBufferTarget } from './node_modules/mp4-muxer/build/mp4-muxer.mjs';
import { ADS, CTA_URL, TAGLINE, POWERED } from './ads.mjs';

const FPS = 30, SR = 48000, LEAD = 0.3, GAP = 0.5, TAIL = 1.8;
const ad = ADS.find((a) => a.id === new URLSearchParams(location.search).get('ad')) || ADS[0];
const V = ad.h > ad.w;
document.body.className = V ? 'v' : 'h';
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const css = (e, o) => { for (const k in o) k.startsWith('--') ? e.style.setProperty(k, o[k]) : (e.style[k] = o[k]); return e; };
const px = (n) => n + 'px';

function shotCard(s, second) {
  const browser = !V && !second;
  const card = el('div', 'card' + (browser ? ' browser' : '') + (second ? ' second' : ''));
  if (browser) card.append(el('div', 'chrome', '<i></i><i></i><i></i><span>KwentaKo</span>'));
  const view = el('div', 'view'), img = el('img');
  img.src = `shots/${second ? s.img2 : s.img}.png`;
  if (second) css(img, { width: px(1500), '--x0': px(-890), '--y0': px(-235), '--z': 1 });
  else if (s.mobile) css(img, { width: px(920), '--y0': px(s.y0), '--y1': px(s.y1), '--z': 1 });
  else css(img, { width: px(s.w), '--x0': px(s.x), '--y0': px(s.y), '--z': s.z });
  view.append(img); card.append(view);
  return card;
}

function hookVisual(s, box) {
  const W = V ? 920 : 1040, H = V ? 860 : 700;
  if (s.tiles) s.tiles.forEach(([f, n, due], i) => box.append(css(el('div', 'tile pop', `<div><div class="f">${f}</div><div class="n">${n}</div></div><div class="due">${due}</div>`),
    { top: px(30 + i * 200), '--o': 0.15 + i * 0.28, '--r': [-2.5, 1.8, -1.2, 2.4][i % 4] + 'deg' })));
  if (s.files) {
    const spots = V ? [[20, 40, -6], [300, 190, 4], [40, 340, 3], [330, 490, -5], [60, 640, 5], [380, 760, -3]] : [[40, 60, -5], [430, 150, 4], [90, 270, 3], [470, 380, -4], [60, 490, 5], [440, 590, -3]];
    s.files.forEach((f, i) => box.append(css(el('div', 'file pop', f), { left: px(spots[i][0]), top: px(spots[i][1]), '--o': 0.1 + i * 0.22, '--r': spots[i][2] + 'deg' })));
  }
  if (s.big) {
    let y = 60;
    s.big.forEach((w, i) => {
      const dim = i === 1, size = dim ? 80 : Math.min(300, Math.floor(W / (w.length * 0.56)));
      box.append(css(el('div', 'bigword in' + (dim ? ' dim' : i === 0 ? ' gold' : ''), w), { top: px(y), fontSize: px(size), letterSpacing: px(dim ? 0 : -size / 50), '--o': 0.1 + i * 0.3 }));
      y += size * 1.05 + (dim ? 40 : 30);
    });
  }
  void H;
}

function buildScene(s, i, last) {
  const sc = el('div', 'scene' + (last ? ' last' : ''));
  css(sc, i === 0 ? { '--s': -0.9, '--d': s.dur + 0.9 } : { '--s': s.start, '--d': s.dur }); // first scene is already on screen at frame 0 (cover image)
  if (s.kind === 'cta') {
    const c = el('div', 'cta');
    c.append(css(el('img', 'logo pop'), { '--o': 0.05 }), css(el('div', 'name in', 'Kwenta<em>Ko</em>'), { '--o': 0.25 }), css(el('div', 'tag in', TAGLINE), { '--o': 0.4 }),
      css(el('div', 'offer in', s.cap), { '--o': 0.75 }), css(el('div', 'btn pop', s.btn), { '--o': 1.2 }));
    if (CTA_URL) c.append(css(el('div', 'url in', CTA_URL), { '--o': 1.5 }));
    if (POWERED) c.append(css(el('div', 'pow in', `Powered by <strong>${POWERED}</strong>`), { '--o': 1.7 }));
    c.querySelector('.logo').src = 'logo.svg';
    sc.append(c);
    return sc;
  }
  const box = el('div', 'visual');
  if (s.kind === 'shot') { box.append(css(shotCard(s), {})); box.firstChild.classList.add('in'); if (s.img2) box.append(shotCard(s, true)); }
  if (s.kind === 'hook') hookVisual(s, box);
  if (s.kind === 'compare') {
    const cmp = el('div', 'cmp');
    s.rows.forEach(([lab, val, ratio, tag], r) => cmp.append(css(el('div', 'row in' + (tag ? ' best' : ''),
      `<div class="lab">${lab}${tag ? `<span class="pill">${tag}</span>` : ''}</div><div class="val">${val}</div><div class="meter"><i style="width:${ratio * 100}%"></i></div>`), { '--o': 0.2 + r * 0.55 })));
    box.append(cmp, el('div', 'note', s.note));
  }
  if (s.kind === 'chips') { const w = el('div', 'chips'); s.chips.forEach((c, k) => w.append(css(el('div', 'chip pop', c), { '--o': 0.15 + k * 0.22 }))); box.append(w); }
  sc.append(box);
  if (s.kick) sc.append(css(el('div', 'kick pop', s.kick), { '--o': 0.35 }));
  if (!V && s.step) sc.append(css(el('div', 'step in', s.step), { '--o': 0.1 }));
  sc.append(css(el('div', 'cap in' + (V && s.cap.replace(/<[^>]+>/g, '').length > 34 ? ' small' : ''), `<span>${V ? s.cap : s.cap.replace(/<br>/g, ' ')}</span>`), { '--o': 0.2 }));
  if (!V) sc.append(css(el('div', 'sub in', `<span>${s.vo.replace(/B\.I\.R\./g, 'BIR').replace(/Kwenta Ko/g, 'KwentaKo').replace(/e-BIR Forms/g, 'eBIRForms').replace(/O\.S\.D\./g, 'OSD')}</span>`), { '--o': 0.3 }));
  return sc;
}

// Background music, generated here (no samples, so nothing to license): soft pad + plucked arpeggio + bass + light kick, C-G-Am-F at 100 bpm.
function addMusic(ctx, total, level = 0.55, bpm = 100) {
  const beat = 60 / bpm, bar = beat * 4, hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const master = ctx.createGain(); master.connect(ctx.destination);
  master.gain.setValueAtTime(0, 0); master.gain.linearRampToValueAtTime(level, 0.6);
  master.gain.setValueAtTime(level, Math.max(0.7, total - 1.6)); master.gain.linearRampToValueAtTime(0, total);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.connect(master);
  const note = (type, f, t, dur, peak, attack, dest) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  };
  const chords = [[60, 64, 67, 36], [59, 62, 67, 43], [57, 60, 64, 45], [57, 60, 65, 41]];
  for (let b = 0; b * bar < total; b++) {
    const t = b * bar, [n1, n2, n3, root] = chords[b % 4];
    for (const n of [n1, n2, n3]) note('triangle', hz(n), t, bar * 1.05, 0.05, 0.35, lp);            // pad
    note('sine', hz(root), t, beat * 1.8, 0.16, 0.02, master); note('sine', hz(root), t + beat * 2, beat * 1.8, 0.12, 0.02, master); // bass
    const arp = [n1 + 12, n2 + 12, n3 + 12, n2 + 12, n1 + 24, n3 + 12, n2 + 12, n3 + 12];
    arp.forEach((n, k) => note('triangle', hz(n), t + k * beat / 2, 0.32, k % 2 ? 0.035 : 0.05, 0.01, lp)); // pluck
    for (let k = 0; k < 4; k++) {                                                                        // soft kick
      const o = ctx.createOscillator(), g = ctx.createGain(), kt = t + k * beat;
      o.frequency.setValueAtTime(110, kt); o.frequency.exponentialRampToValueAtTime(45, kt + 0.12);
      g.gain.setValueAtTime(k % 2 ? 0.1 : 0.16, kt); g.gain.exponentialRampToValueAtTime(0.0005, kt + 0.2);
      o.connect(g); g.connect(master); o.start(kt); o.stop(kt + 0.25);
    }
  }
}

let anims = [], enc, aenc, muxer, mixed, total = 0, encErr = null;

window.prep = async () => {
  const manifest = await fetch('audio/manifest.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})); // silent ads need no voice clips
  const actx = new OfflineAudioContext(2, SR, SR);
  let t = 0;
  for (let i = 0; i < ad.scenes.length; i++) {
    const s = ad.scenes[i];
    const clip = ad.silent ? null : manifest[s.key || `${ad.id}-${i}`];
    if (!clip && !ad.silent) throw new Error('no voice clip for scene ' + i + ': run voice.mjs, or mark the ad silent');
    s.buf = clip ? await actx.decodeAudioData(await (await fetch('audio/' + clip)).arrayBuffer()) : null;
    // silent ads (captions + music): each scene stays long enough to read its caption
    const read = (s.cap || '').replace(/<[^>]+>/g, '').length + (s.chips ? s.chips.join(' ').length * 0.5 : 0);
    s.start = t; s.dur = (s.buf ? LEAD + s.buf.duration + GAP : s.secs || Math.min(4.8, Math.max(2.6, 1.5 + read * 0.05))) + (i === ad.scenes.length - 1 ? TAIL : 0); t += s.dur;
  }
  total = t;
  document.body.style.setProperty('--total', total);
  const stage = document.querySelector('#stage');
  ad.scenes.forEach((s, i) => stage.append(buildScene(s, i, i === ad.scenes.length - 1)));
  const lastS = ad.scenes[ad.scenes.length - 1];
  if (lastS.kind === 'cta') css(document.querySelector('#brand'), { animation: 'fout .3s forwards', animationDelay: lastS.start - 0.3 + 's' });
  await Promise.all([...document.images].map((im) => im.decode().catch(() => { throw new Error('missing image ' + im.src); })));
  await document.fonts.ready;
  anims = document.getAnimations(); anims.forEach((a) => a.pause());
  // voice track
  const mix = new OfflineAudioContext(2, Math.ceil(total * SR), SR);
  const voice = mix.createGain(); voice.gain.value = 0.85; voice.connect(mix.destination);
  for (const s of ad.scenes) { if (!s.buf) continue; const src = mix.createBufferSource(); src.buffer = s.buf; src.connect(voice); src.start(s.start + LEAD); }
  if (!new URLSearchParams(location.search).has('nomusic')) addMusic(mix, total, ad.music ?? 0.55, ad.bpm ?? 100);
  mixed = await mix.startRendering();
  await window.seek(0);
  return { frames: Math.ceil(total * FPS), total, scenes: ad.scenes.map((s) => ({ start: s.start, dur: s.dur })), w: ad.w, h: ad.h };
};

window.seek = (t) => { for (const a of anims) a.currentTime = t * 1000; return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))); };

window.encStart = async () => {
  muxer = new Muxer({ target: new ArrayBufferTarget(), fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width: ad.w, height: ad.h, frameRate: FPS }, audio: { codec: 'aac', numberOfChannels: 2, sampleRate: SR } });
  enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (encErr = String(e)) });
  // bitrate: do not lower; at 2.5 Mbps this encoder produced a file that would not decode
  enc.configure({ codec: 'avc1.640028', width: ad.w, height: ad.h, bitrate: 9e6, framerate: FPS, latencyMode: 'quality', avc: { format: 'avc' } });
  aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (encErr = String(e)) });
  aenc.configure({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 160000 });
  const L = mixed.getChannelData(0), R = mixed.getChannelData(1), N = 4800;
  for (let o = 0; o < mixed.length; o += N) {
    const n = Math.min(N, mixed.length - o), data = new Float32Array(n * 2);
    data.set(L.subarray(o, o + n), 0); data.set(R.subarray(o, o + n), n);
    const ad2 = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(o / SR * 1e6), data });
    aenc.encode(ad2); ad2.close();
  }
  await aenc.flush();
  return true;
};

window.addFrame = async (b64, i) => {
  if (encErr) throw new Error(encErr);
  const bmp = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + b64)).blob());
  const vf = new VideoFrame(bmp, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
  enc.encode(vf, { keyFrame: i % 60 === 0 }); vf.close(); bmp.close();
  while (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
  return true;
};

window.finish = async () => {
  await enc.flush(); if (encErr) throw new Error(encErr);
  muxer.finalize();
  const buf = muxer.target.buffer;
  const r = await fetch(`/out/${ad.id}.mp4`, { method: 'PUT', body: buf });
  if (!r.ok) throw new Error('save failed');
  return (await r.text()) + ' ' + (buf.byteLength / 1048576).toFixed(1) + ' MB';
};
