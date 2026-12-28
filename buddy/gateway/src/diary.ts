// What one person and her buddy said: a file each, so nothing can cross over. The gateway's record is the truth; a
// conversation at OpenAI is seeded from it.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from './db.ts';
import type { Lang } from './wire.ts';

export interface Turn {
  id: number;
  at: number;
  lang: Lang;
  said: string;
  replied: string;
  /** She was interrupted, or the connection dropped. */
  cut: boolean;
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
        said TEXT NOT NULL, replied TEXT NOT NULL, cut INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS summary (one INTEGER PRIMARY KEY CHECK (one = 1), text TEXT NOT NULL,
        up_to INTEGER NOT NULL, oldest_at INTEGER NOT NULL);
    `);
  }

  add(t: Omit<Turn, 'id' | 'at'>): void {
    this.db.prepare('INSERT INTO turns (at, lang, said, replied, cut) VALUES (?, ?, ?, ?, ?)')
      .run(this.now(), t.lang, t.said, t.replied, t.cut ? 1 : 0);
  }

  /** The latest n since the summary, oldest first. */
  recent(n: number): Turn[] {
    return this.db.prepare(`SELECT * FROM turns WHERE id > coalesce((SELECT up_to FROM summary), 0) ORDER BY id DESC LIMIT ?`)
      .all(n).reverse()
      .map((r) => ({ id: Number(r.id), at: Number(r.at), lang: r.lang as Lang, said: String(r.said), replied: String(r.replied), cut: !!r.cut }));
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
