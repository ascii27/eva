// npm run invite -- "Label"            a code for one phone, good for ten minutes
// npm run invite -- --revoke "Label"   cuts that person's phones off
// There is no way to add a child (README).
import { People } from './people.ts';

const args = process.argv.slice(2);
const revoking = args[0] === '--revoke';
const [label, ...more] = revoking ? args.slice(1) : args;
const dataDir = process.env.DATA_DIR;
if (!label?.trim() || label.startsWith('-') || more.length || !dataDir) {
  console.error('usage: DATA_DIR=... npm run invite -- [--revoke] "Label"');
  process.exit(2);
}
const people = new People(dataDir);
if (revoking) {
  const n = people.revoke(label);
  console.log(`${n} phone${n === 1 ? '' : 's'} cut off`);
} else {
  const { code, expiresAt } = people.invite(label);
  const until = new Date(expiresAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' });
  console.log(`${code.slice(0, 4)} ${code.slice(4)}   good once, until ${until} in Tokyo`);
}
