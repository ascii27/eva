// How fast and how dear is a conversation?  npm run probe
// Ten turns on one connection, through the gateway's own session. Costs under a cent.
import { costOf, TALK_MODEL } from '../src/openai/prices.ts';
import { RealtimeSession } from '../src/openai/session.ts';
import { keyFrom } from './key.ts';

// About as long as her real rules, because OpenAI caches nothing under 1,024 tokens.
const RULES = 'You are Mochi, a small, cheerful, imaginary animal who talks with a child. You are an AI and say so when asked. Answer in one to three short sentences, in the language you are spoken to in.\n'.repeat(30);
const SAID = [
  'Hi! What shall we do today?', 'Tell me a fact about rabbits.', 'Why do they do that?', '日本語でもしゃべれる？', '好きな食べ物は何？',
  'Let us make up a story about a cloud.', 'What happens next?', 'The cloud should meet a dragon!', '雲はどうなったの？', 'Good night!',
];

const session = new RealtimeSession({ key: keyFrom('.buddy-openai-key'), model: TALK_MODEL, safetyId: 'probe', instructions: RULES, seed: [] });
let began = performance.now();
await session.open();
console.log(`open in ${Math.round(performance.now() - began)} ms`);

const firsts: number[] = [];
let total = 0;
for (const [i, text] of SAID.entries()) {
  began = performance.now();
  let first = 0;
  let reply = '';
  const { status, usage } = await session.ask(text, '', {
    text: (d) => {
      first ||= performance.now() - began;
      reply += d;
    },
  });
  firsts.push(first);
  if (usage) total += costOf(TALK_MODEL, usage);
  const cached = usage ? `${Math.round((100 * usage.cached) / usage.input)}% of ${usage.input} cached, ${usage.output} out` : 'no usage';
  console.log(`${i + 1}. ${status}  first word ${Math.round(first)} ms, all ${Math.round(performance.now() - began)} ms, ${cached}  ${reply}`);
}
session.close();
firsts.sort((a, b) => a - b);
console.log(`first word: middle ${Math.round(firsts[5])} ms, slowest ${Math.round(firsts[9])} ms. $${total.toFixed(5)} in all, $${(total / 10).toFixed(5)} a turn`);
