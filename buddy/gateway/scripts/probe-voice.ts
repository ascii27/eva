// How soon does Fish make a sound?  FISH_VOICE=<voice id> npm run probe:voice
// Ten fixed sentences through the gateway's own FishVoice. Costs about a cent.
import { FishVoice } from '../src/voice/fish.ts';
import { keyFrom } from './key.ts';

const SENTENCES = [
  '[[face joy]] You did it!', '[[face care]] That sounds really hard, and I am glad you told me.', 'The little cloud floated over the hill and met a dragon.',
  '[[face curious]] What do you think happened next?', '[[face wink]] I have more where that came from.',
  '[[face joy]] やったね！', '[[face care]] それはつらかったね。話してくれてありがとう。', '小さな雲は、丘の上でドラゴンに会いました。',
  '[[face curious]] それから、どうなったと思う？', '[[face happy]] また明日、お話ししようね。',
];
const voice = process.env.FISH_VOICE;
if (!voice) throw new Error('FISH_VOICE is not set');
const fish = new FishVoice({ key: keyFrom('.fish-audio-key'), voice, privateWords: [] });

const firsts: number[] = [];
for (const text of SENTENCES) {
  const began = performance.now();
  let first = 0;
  let bytes = 0;
  const how = await fish.say({ text, character: 'luna', signal: new AbortController().signal }, {
    sound: (pcm) => {
      first ||= performance.now() - began;
      bytes += pcm.length;
    },
  });
  firsts.push(first);
  const [took, long] = [(performance.now() - began) / 1000, bytes / 48_000];
  console.log(`${how}  first sound ${Math.round(first)} ms, ${long.toFixed(1)} s of sound in ${took.toFixed(1)} s  ${text}`);
}
firsts.sort((a, b) => a - b);
console.log(`first sound: middle ${Math.round(firsts[5])} ms, slowest ${Math.round(firsts[9])} ms`);
