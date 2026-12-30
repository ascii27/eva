// node src/backup.ts <empty folder>   a safe copy of every database under DATA_DIR, even while they are being written to.
// deploy/backup.sh encrypts the copies and throws them away.
import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

export async function copyAll(from: string, to: string): Promise<number> {
  const files = readdirSync(from, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.db'));
  if (!files.length) throw new Error('there are no databases to copy');
  mkdirSync(to, { recursive: true, mode: 0o700 });
  for (const file of files) {
    const target = join(to, file);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(join(from, file), { readOnly: true });
    try {
      await backup(db, target);
    } finally {
      db.close();
    }
    chmodSync(target, 0o600);
  }
  return files.length;
}

if (import.meta.main) {
  const [to, ...more] = process.argv.slice(2);
  const from = process.env.DATA_DIR;
  if (!to || more.length || !from) {
    console.error('usage: DATA_DIR=... node src/backup.ts <empty folder>');
    process.exit(2);
  }
  console.log(`[backup] ${await copyAll(from, to)} databases copied`);
}
