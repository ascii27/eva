// What it has cost, and the caps (the design, "Cost"). Days and months are Tokyo's.
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from './db.ts';
import { costOf, type Usage } from './openai/prices.ts';

type Kind = 'model' | 'voice';
/** US dollars: a day for one person, a month for everyone. */
const CAPS: Record<Kind, { day: number; month: number }> = { model: { day: 0.5, month: 10 }, voice: { day: 0.3, month: 15 } };
const FISH_DOLLARS_PER_BYTE = 15 / 1e6;

const TOKYO_DAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' });

export class Spend {
  private readonly db: DatabaseSync;
  private readonly now: () => number;

  constructor(dataDir: string, now: () => number = Date.now) {
    this.now = now;
    this.db = openDb(join(dataDir, 'spend.db'), `CREATE TABLE IF NOT EXISTS spend (day TEXT NOT NULL, person_id TEXT NOT NULL,
      kind TEXT NOT NULL, dollars REAL NOT NULL, PRIMARY KEY (day, person_id, kind));`);
  }

  addModel(personId: string, model: string, u: Usage): void {
    this.add(personId, 'model', costOf(model, u));
  }

  addVoice(personId: string, bytes: number): void {
    this.add(personId, 'voice', bytes * FISH_DOLLARS_PER_BYTE);
  }

  modelAllowed(personId: string): boolean {
    return this.allowed(personId, 'model');
  }

  voiceAllowed(personId: string): boolean {
    return this.allowed(personId, 'voice');
  }

  private add(personId: string, kind: Kind, dollars: number): void {
    this.db.prepare('INSERT INTO spend VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET dollars = dollars + excluded.dollars')
      .run(this.today(), personId, kind, dollars);
  }

  private allowed(personId: string, kind: Kind): boolean {
    const today = this.today();
    const row = this.db.prepare(`SELECT total(dollars) AS month, total(CASE WHEN day = ? AND person_id = ? THEN dollars END) AS day
      FROM spend WHERE kind = ? AND substr(day, 1, 7) = ?`).get(today, personId, kind, today.slice(0, 7))!;
    return Number(row.day) < CAPS[kind].day && Number(row.month) < CAPS[kind].month;
  }

  /** 2026-12-28 */
  private today(): string {
    return TOKYO_DAY.format(this.now());
  }
}
