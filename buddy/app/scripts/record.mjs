// Records every fixed line with Fish Audio (assets/spoken/README.md).  node scripts/record.mjs <voice id> [words in the line]
// Only the lines in lines.ts are sent.
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

// The app's imports have no file extension.
registerHooks({
  resolve: (what, context, next) => {
    try {
      return next(what, context);
    } catch (e) {
      if (what.startsWith('.')) return next(`${what}.ts`, context);
      throw e;
    }
  },
});
const { ALL_LINES } = await import('../src/screens/lines.ts');
const { parseScript } = await import('../src/behaviour/script.ts');

const [voice, only] = process.argv.slice(2);
if (!voice) throw new Error('which voice?');
const key = readFileSync(`${homedir()}/.fish-audio-key`, 'utf8').trim();
const OUT = fileURLToPath(new URL('../assets/spoken/', import.meta.url));
const RATE = 24_000;
const SHORTEST_S = 0.3;

/** How each face is asked for. */
const CUES = {
  calm: '[calm]', happy: '[happy]', joy: '[delighted]', excited: '[very excited]', surprised: '[surprised]',
  sad: '[sad][soft tone]', care: '[empathetic][soft tone]', curious: '[curious]', think: '[uncertain]',
  shy: '[embarrassed][soft tone]', proud: '[proud]', pout: '[disappointed]', sleepy: '[yawning]', wink: '[playful]',
};
/** Sentences that want something more particular than their face. */
const SPECIAL = {
  'Once there was': '[mysterious]',
  'One night, BOOM': '[gasping][surprised]',
  'She hid behind': '[whispering]',
  'And the moon giggled': '[chuckling][delighted]',
  'To keep an eye': '[laughing]',
  'I have more where': '[playful]',
  'Bored?': '[gasping][playful]',
  'Eh?!': '[embarrassed][surprised]',
  'I can sit with you': '[compassionate][soft tone]',
  'Sleep well': '[soft tone][happy]',
  'You did a lot today': '[relaxed][soft tone]',
};

/** The line cut at each sentence and each change of face: [first letter, words, cue]. */
function pieces(raw) {
  const out = [];
  let at = 0;
  let last = null;
  for (const { text, face } of parseScript(raw).parts) {
    for (const [s] of text.matchAll(/.*?(?:[.!?…]+(?=\s|$)|[。！？]+|$)\s*/gsu)) {
      if (!s) continue;
      const special = Object.keys(SPECIAL).find((k) => s.startsWith(k));
      const cue = special ? SPECIAL[special] : face && CUES[face];
      out.push([at, s, cue !== last ? cue : null]);
      last = cue;
      at += [...s].length;
    }
  }
  return out;
}

async function record(raw) {
  const cut = pieces(raw);
  const { text } = parseScript(raw);
  const japanese = /[぀-ヿ]/.test(text);
  const res = await fetch('https://api.fish.audio/v1/tts/stream/with-timestamp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', model: 's3-pro' },
    body: JSON.stringify({ text: cut.map(([, s, cue]) => (cue ? `${cue} ${s}` : s)).join(''), reference_id: voice, format: 'pcm', sample_rate: RATE, latency: 'normal', language: japanese ? 'ja' : 'en' }),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  const sound = [];
  const chunks = new Map();
  for (const line of (await res.text()).split('\n')) {
    if (!line.startsWith('data:')) continue;
    const e = JSON.parse(line.slice(5));
    if (e.audio_base64) sound.push(Buffer.from(e.audio_base64, 'base64'));
    if (e.alignment) chunks.set(e.chunk_seq, { from: e.chunk_audio_offset_sec, words: e.alignment.segments });
  }
  const pcm = Buffer.concat(sound);
  const words = [...chunks].sort((a, b) => a[0] - b[0]).flatMap(([, c]) => c.words.map((w) => ({ text: w.text, start: w.start + c.from })));
  return { text, cut, pcm, words };
}

/** When each piece begins: its first letter's place among the letters heard, cues and marks left out. */
function marksOf({ cut, words }) {
  const plain = (s) => [...s.toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c));
  const heard = words.flatMap((w) => plain(w.text.replace(/\[.*?\]/g, '')).map((c) => ({ c, at: w.start })));
  const said = cut.flatMap(([, s]) => plain(s));
  if (heard.map((h) => h.c).join('') !== said.join('')) return { problem: `heard "${words.map((w) => w.text).join(' ')}"` };
  let n = 0;
  const marks = cut.map(([letter, s]) => {
    const at = n ? Math.max(0, heard[n].at - 0.04) : 0;
    n += plain(s).length;
    return [letter, Number(at.toFixed(3))];
  });
  // A piece too short to hear is a slip in the timing, and could run out before the next is ready: join it to that.
  return { marks: marks.filter(([, at], i) => i === 0 || at - marks[i - 1][1] >= SHORTEST_S) };
}

function wav(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

mkdirSync(OUT, { recursive: true });
const before = existsSync(`${OUT}index.json`) ? JSON.parse(readFileSync(`${OUT}index.json`, 'utf8')) : [];
const index = [];
let bytes = 0;
for (const [i, raw] of ALL_LINES.entries()) {
  const { text } = parseScript(raw);
  const old = before.find((r) => r.text === text);
  if (old && only !== undefined && !text.includes(only)) { index.push(old); continue; }
  const got = await record(raw);
  const { marks, problem } = marksOf(got);
  const file = `${String(i + 1).padStart(2, '0')}.wav`;
  console.log(`${file} ${(got.pcm.length / 2 / RATE).toFixed(1)} s  ${got.cut.map(([, s, c]) => (c ? `${c} ` : '') + s.trim()).join(' ')}${problem ? `\n   NO TIMING: ${problem}` : `\n   ${JSON.stringify(marks)}`}`);
  writeFileSync(OUT + file, wav(got.pcm));
  bytes += got.pcm.length;
  index.push({ text, file, marks: marks ?? [[0, 0]] });
}
writeFileSync(`${OUT}index.json`, JSON.stringify(index, null, 1));
console.log(`${index.length} lines, ${(bytes / 1e6).toFixed(1)} MB`);
