// Generates the voice-over clips with ElevenLabs. Key comes from the ELEVENLABS_API_KEY environment variable (never stored here).
// Clips are cached by text+voice, so re-running only pays for lines that changed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ADS, VOICE } from './ads.mjs';
import { ROOT } from './lib.mjs';

const key = process.env.ELEVENLABS_API_KEY;
const only = process.argv.slice(2);
const dir = path.join(ROOT, 'audio'); fs.mkdirSync(dir, { recursive: true });
const manPath = path.join(dir, 'manifest.json');
const manifest = fs.existsSync(manPath) ? JSON.parse(fs.readFileSync(manPath, 'utf8')) : {};
let chars = 0, made = 0;

for (const ad of ADS) {
  if (only.length && !only.includes(ad.id)) continue;
  for (let i = 0; i < ad.scenes.length; i++) {
    const s = ad.scenes[i];
    if (s.key) continue;
    const hash = crypto.createHash('sha1').update(JSON.stringify([VOICE, s.vo])).digest('hex').slice(0, 10);
    const file = `${ad.id}-${i}-${hash}.mp3`;
    manifest[`${ad.id}-${i}`] = file;
    if (fs.existsSync(path.join(dir, file))) continue;
    if (!key) { console.log('Set ELEVENLABS_API_KEY first.'); process.exit(1); }
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE.id}?output_format=mp3_44100_128`, {
      method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: s.vo, model_id: VOICE.model, voice_settings: VOICE.settings, previous_text: ad.scenes[i - 1]?.vo, next_text: ad.scenes[i + 1]?.vo }),
    });
    if (!res.ok) { console.log('TTS failed', res.status, (await res.text()).slice(0, 300)); fs.writeFileSync(manPath, JSON.stringify(manifest, null, 1)); process.exit(1); }
    fs.writeFileSync(path.join(dir, file), Buffer.from(await res.arrayBuffer()));
    chars += s.vo.length; made++;
    console.log('voice', file, s.vo.length + ' chars');
  }
}
fs.writeFileSync(manPath, JSON.stringify(manifest, null, 1));
console.log(`Done. ${made} new clip(s), ${chars} characters used.`);
