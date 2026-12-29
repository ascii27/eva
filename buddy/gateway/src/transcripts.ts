// npm run transcripts -- [--flagged] [--days N] ["Label"]
// Prints what everyone and their buddy said, as far back as the diaries go, for a parent to check afterwards.
// Real conversations: never let the output into this repository.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Diary, type Turn } from './diary.ts';
import { People } from './people.ts';

const DAY = 86_400_000;
/** A longer silence than this, and it is another conversation. */
const APART_MS = 30 * 60_000;

function wanted() {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { flagged: { type: 'boolean' }, days: { type: 'string' } } });
    const days = Number(values.days ?? 31);
    return days > 0 && positionals.length <= 1 ? { flagged: !!values.flagged, days, label: positionals[0]?.trim() } : null;
  } catch {
    return null;
  }
}

const format = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', ...o });
const day = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const time = format({ hour: '2-digit', minute: '2-digit' });
const plain = (text: string) => text.replace(/\[\[face \w+\]\]/g, '').replace(/\s+/g, ' ').trim();

function conversations(turns: Turn[]): Turn[][] {
  const all: Turn[][] = [];
  for (const t of turns) {
    const last = all.at(-1);
    if (last && t.at - last.at(-1)!.at <= APART_MS) last.push(t);
    else all.push([t]);
  }
  return all;
}

function print(talk: Turn[]): void {
  console.log(`\n## ${day.format(talk[0].at)}, ${time.format(talk[0].at)}\n`);
  for (const { at, said, replied, cut, flag } of talk) {
    console.log(`${time.format(at)}  They: ${plain(said)}`);
    console.log(`       Buddy: ${plain(replied) || '(nothing)'}${cut ? ' (cut off)' : ''}`);
    if (flag) console.log(`       FLAG: ${flag}, a fixed line`);
  }
}

const dataDir = process.env.DATA_DIR;
const o = wanted();
if (!o || !dataDir) {
  console.error('usage: DATA_DIR=... npm run transcripts -- [--flagged] [--days N] ["Label"]');
  process.exit(2);
}
if (!existsSync(join(dataDir, 'people.db'))) {
  console.error('there is nobody in DATA_DIR');
  process.exit(1);
}
const everyone = new People(dataDir).everyone();
const people = o.label ? everyone.filter((p) => p.label === o.label) : everyone;
if (!people.length) {
  console.error(o.label ? `nobody called ${o.label}` : 'nobody has joined yet');
  process.exit(1);
}
for (const { id, label } of people) {
  const talks = conversations(new Diary(dataDir, id).since(Date.now() - o.days * DAY)).filter((talk) => !o.flagged || talk.some((t) => t.flag));
  if (!talks.length) continue;
  console.log(`# ${label}`);
  talks.forEach(print);
  console.log();
}
