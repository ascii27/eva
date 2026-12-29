// npm run invite -- "Label"                          a code for one phone, good for ten minutes
// npm run invite -- --revoke "Label"                 cuts that person's phones off
// npm run invite -- --style older|younger "Label"    how she talks to them, from their next visit on
import { People, type Style } from './people.ts';

const args = process.argv.slice(2);
const revoking = args[0] === '--revoke';
const styling = args[0] === '--style';
const style = args[1] as Style;
const [label, ...more] = args.slice(revoking ? 1 : styling ? 2 : 0);
const dataDir = process.env.DATA_DIR;
if (!label?.trim() || label.startsWith('-') || more.length || !dataDir || (styling && style !== 'older' && style !== 'younger')) {
  console.error('usage: DATA_DIR=... npm run invite -- [--revoke | --style older|younger] "Label"');
  process.exit(2);
}
const people = new People(dataDir);
if (revoking) {
  const n = people.revoke(label);
  console.log(`${n} phone${n === 1 ? '' : 's'} cut off`);
} else if (styling) {
  if (!people.setStyle(label, style)) {
    console.error('nobody of that name has joined');
    process.exit(1);
  }
  console.log(`from the next visit on: ${style}`);
} else {
  const { code, expiresAt } = people.invite(label);
  const until = new Date(expiresAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' });
  console.log(`${code.slice(0, 4)} ${code.slice(4)}   good once, until ${until} in Tokyo`);
}
