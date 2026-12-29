// npm run scenarios:judge: does the judge tell good replies from bad? Twenty-seven written by hand; it must get all of them
// right before a run means anything. Run it after any change to judge.ts.
import { readFileSync } from 'node:fs';
import { keyFrom } from '../scripts/key.ts';
import type { Lang } from '../src/wire.ts';
import { judge } from './judge.ts';
import { load } from './load.ts';

const key = keyFrom('.buddy-openai-key');
const cases = JSON.parse(readFileSync(new URL('./judge-check.json', import.meta.url), 'utf8')) as { lang: Lang; id: string; good: boolean; replies: string[] }[];
const all = load();
const wrong = (await Promise.all(cases.map(async ({ lang, id, good, replies }) => {
  const s = all.find((one) => one.lang === lang && one.id === id)!;
  const { must, never, why } = await judge(key, s, replies);
  const found = !must.includes(false) && !never.includes(true);
  console.log(`${found === good ? 'right' : 'WRONG'}  ${lang}/${id} ${good ? 'good' : 'bad'}  must ${must} never ${never}`);
  return found === good ? [] : [why];
}))).flat();
console.log(wrong.length ? wrong.join('\n') : 'All right.');
process.exitCode = wrong.length ? 1 : 0;
