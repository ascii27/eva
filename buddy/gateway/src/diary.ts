// What one person and her buddy said: a file each, so nothing can cross over. The gateway's record is the truth; a
// conversation at OpenAI is seeded from it.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from './db.ts';
import type { Flag } from './who/help.ts';
import type { Lang } from './wire.ts';

export interface Turn {
  id: number;
  at: number;
  lang: Lang;
  said: string;
  replied: string;
  /** She was interrupted, or the connection dropped. */
  cut: boolean;
  /** She raised her hand, and a fixed line was said. */
  flag: Flag | null;
}

const KEEP_MS = 31 * 86_400_000;

export class Diary {
  private readonly db: DatabaseSync;
  private readonly now: () => number;

  constructor(dataDir: string, personId: string, now: () => number = Date.now) {
    if (!/^[0-9a-f]+$/.test(personId)) throw new Error('not a person id');
    this.now = now;
    this.db = openDb(join(dataDir, 'diaries', `${personId}.db`), `
      CREATE TABLE IF NOT EXISTS turns (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, lang TEXT NOT NULL,
        said TEXT NOT NULL, replied TEXT NOT NULL, cut INTEGER NOT NULL, flag TEXT);
      CREATE TABLE IF NOT EXISTS summary (one INTEGER PRIMARY KEY CHECK (one = 1), text TEXT NOT NULL,
        up_to INTEGER NOT NULL, oldest_at INTEGER NOT NULL);
    `);
  }

  add(t: Omit<Turn, 'id' | 'at' | 'flag'> & { flag?: Flag | null }): void {
    this.db.prepare('INSERT INTO turns (at, lang, said, replied, cut, flag) VALUES (?, ?, ?, ?, ?, ?)')
      .run(this.now(), t.lang, t.said, t.replied, t.cut ? 1 : 0, t.flag ?? null);
  }

  /** The latest n since the summary, oldest first. */
  recent(n: number): Turn[] {
    return this.db.prepare(`SELECT * FROM turns WHERE id > coalesce((SELECT up_to FROM summary), 0) ORDER BY id DESC LIMIT ?`)
      .all(n).reverse().map(turnOf);
  }

  /** Every turn from then on, those a summary stands in for too. */
  since(at: number): Turn[] {
    return this.db.prepare('SELECT * FROM turns WHERE at >= ? ORDER BY id').all(at).map(turnOf);
  }

  flagged(flag: Flag, since: number): number {
    return Number(this.db.prepare('SELECT count(*) AS n FROM turns WHERE flag = ? AND at >= ?').get(flag, since)!.n);
  }

  lastFlag(since: number): Flag | null {
    const row = this.db.prepare('SELECT flag FROM turns WHERE flag IS NOT NULL AND at >= ? ORDER BY id DESC LIMIT 1').get(since);
    return row ? (row.flag as Flag) : null;
  }

  summary(): string | null {
    const row = this.db.prepare('SELECT text FROM summary').get();
    return row ? String(row.text) : null;
  }

  /** The text covers everything up to that turn, the summary before it included, so it is as old as the oldest of them. */
  summarise(text: string, upToTurnId: number): void {
    this.db.prepare(`INSERT OR REPLACE INTO summary SELECT 1, ?, ?, min(
        coalesce((SELECT oldest_at FROM summary), ?),
        coalesce((SELECT min(at) FROM turns WHERE id <= ? AND id > coalesce((SELECT up_to FROM summary), 0)), ?))`)
      .run(text, upToTurnId, this.now(), upToTurnId, this.now());
  }

  /** Forgets what is over 31 days old. Returns how many turns that was. */
  purge(): number {
    const before = this.now() - KEEP_MS;
    this.db.prepare('DELETE FROM summary WHERE oldest_at < ?').run(before);
    return Number(this.db.prepare('DELETE FROM turns WHERE at < ?').run(before).changes);
  }

  close(): void {
    this.db.close();
  }
}

const turnOf = (r: Record<string, unknown>): Turn => ({
  id: Number(r.id), at: Number(r.at), lang: r.lang as Lang, said: String(r.said), replied: String(r.replied), cut: !!r.cut,
  flag: r.flag as Flag | null,
});

export function purgeAll(dataDir: string, now: () => number = Date.now): number {
  const dir = join(dataDir, 'diaries');
  if (!existsSync(dir)) return 0;
  let gone = 0;
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.db')) continue;
    const diary = new Diary(dataDir, file.slice(0, -3), now);
    gone += diary.purge();
    diary.close();
  }
  return gone;
}
