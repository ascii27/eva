// Who may connect. Codes and tokens are kept as hashes only.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from './db.ts';

export interface Person {
  id: string;
  label: string;
  style: Style;
}

/** Whether she talks as to an eight-year-old or as to a young teenager. The rules are the same for both. */
export type Style = 'younger' | 'older';

const MINUTE = 60_000;
const INVITE_MS = 10 * MINUTE;
/** No 0, O, 1, I or L: they are read out and typed by hand. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');

export class People {
  private readonly db: DatabaseSync;
  private readonly now: () => number;

  constructor(dataDir: string, now: () => number = Date.now) {
    this.now = now;
    this.db = openDb(join(dataDir, 'people.db'), `
      CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, label TEXT NOT NULL UNIQUE, style TEXT NOT NULL DEFAULT 'younger');
      CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, label TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS phones (token TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people (id));
    `);
    // A file from before 29 December 2026.
    if (!this.db.prepare('PRAGMA table_info(people)').all().some((c) => c.name === 'style')) {
      this.db.exec("ALTER TABLE people ADD COLUMN style TEXT NOT NULL DEFAULT 'younger'");
    }
  }

  invite(label: string): { code: string; expiresAt: number } {
    const name = label.trim();
    if (!name) throw new Error('the label is empty');
    const code = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    const expiresAt = this.now() + INVITE_MS;
    this.db.prepare('DELETE FROM invites WHERE expires_at < ?').run(this.now());
    this.db.prepare('INSERT INTO invites VALUES (?, ?, ?)').run(hash(code), name, expiresAt);
    return { code, expiresAt };
  }

  join(code: string): { token: string } | null {
    const typed = code.toUpperCase().replace(/[\s-]/g, '');
    // Deleting it is what makes it work only once, even for two phones at the same moment.
    const invite = this.db.prepare('DELETE FROM invites WHERE code = ? RETURNING label, expires_at').get(hash(typed));
    if (!invite || Number(invite.expires_at) < this.now()) return null;
    const label = String(invite.label);
    this.db.prepare('INSERT INTO people (id, label) VALUES (?, ?) ON CONFLICT (label) DO NOTHING').run(randomBytes(12).toString('hex'), label);
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO phones SELECT ?, id FROM people WHERE label = ?').run(hash(token), label);
    return { token };
  }

  personOf(token: string): Person | null {
    const row = this.db.prepare('SELECT id, label, style FROM people JOIN phones ON id = person_id WHERE token = ?').get(hash(token));
    return row ? personIn(row) : null;
  }

  everyone(): Person[] {
    return this.db.prepare('SELECT id, label, style FROM people ORDER BY label').all().map(personIn);
  }

  /** From their next connection on. False if there is nobody of that name. */
  setStyle(label: string, style: Style): boolean {
    return this.db.prepare('UPDATE people SET style = ? WHERE label = ?').run(style, label.trim()).changes > 0;
  }

  /** How many phones were cut off. */
  revoke(label: string): number {
    const name = label.trim();
    this.db.prepare('DELETE FROM invites WHERE label = ?').run(name);
    const { changes } = this.db.prepare('DELETE FROM phones WHERE person_id IN (SELECT id FROM people WHERE label = ?)').run(name);
    return Number(changes);
  }
}

const personIn = (r: Record<string, unknown>): Person => ({ id: String(r.id), label: String(r.label), style: r.style === 'older' ? 'older' : 'younger' });

/** Stops codes from being guessed. */
export class JoinGuard {
  private readonly now: () => number;
  private tries: { address: string; at: number }[] = [];
  private closed = new Map<string, number>();

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  closedTo(address: string): boolean {
    for (const [who, until] of this.closed) if (until <= this.now()) this.closed.delete(who);
    return this.closed.has(address) || this.closed.has(EVERYONE);
  }

  wrong(address: string): void {
    const now = this.now();
    this.tries = [...this.tries.filter((t) => t.at > now - MINUTE), { address, at: now }];
    if (this.tries.filter((t) => t.address === address).length >= 5) this.closed.set(address, now + MINUTE);
    if (this.tries.length >= 30) this.closed.set(EVERYONE, now + MINUTE);
  }
}

const EVERYONE = '*';
