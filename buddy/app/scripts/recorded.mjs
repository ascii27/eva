// Is every fixed line recorded, as it is worded now?   node scripts/recorded.mjs
import { existsSync, readFileSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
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
const DIR = fileURLToPath(new URL('../assets/spoken/', import.meta.url));
const index = existsSync(`${DIR}index.json`) ? JSON.parse(readFileSync(`${DIR}index.json`, 'utf8')) : [];
const missing = ALL_LINES.map((raw) => parseScript(raw).text).filter((text) => {
  const file = index.find((r) => r.text === text)?.file;
  // 44 bytes is a WAV with nothing in it.
  return !file || !existsSync(DIR + file) || statSync(DIR + file).size <= 44;
});
for (const text of missing) console.error(`not recorded: ${text}`);
console.log(`${ALL_LINES.length - missing.length} of ${ALL_LINES.length} fixed lines are recorded`);
process.exitCode = missing.length ? 1 : 0;
