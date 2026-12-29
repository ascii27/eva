// One phone's conversation: what happens when. The diary is the truth; a line to OpenAI is only a copy of it, opened
// when it is needed and thrown away when it is old.
import type { Diary, Turn } from './diary.ts';
import { SMALL_MODEL, TALK_MODEL, type Usage } from './openai/prices.ts';
import type { RealtimeSession } from './openai/session.ts';
import type { Person } from './people.ts';
import { nameOf } from './names.ts';
import type { Spend } from './spend.ts';
import type { CharacterId, FromGateway, FromPhone, Lang, LineId } from './wire.ts';
import { Aloud } from './voice/aloud.ts';
import { FLAG_LASTS_MS, ReplyReader, sentencesFor, type Flag } from './who/help.ts';
import { turnNote } from './who/instructions.ts';

const MINUTE = 60_000;
/** Quiet for this long, and the line to OpenAI is closed. */
const QUIET_MS = 90_000;
/** Nothing from OpenAI for this long in the middle of a reply, and it is lost. */
const STUCK_MS = 15_000;
/** OpenAI ends a conversation after an hour. */
const OLD_MS = 50 * MINUTE;
const LONG_TOKENS = 8000;
/** How many turns a new line is told, and how many are left as they are when the older ones are summarised. */
const SEED_TURNS = 20;
const KEEP_TURNS = 6;

export interface Voice {
  say(o: { text: string; character: CharacterId; signal: AbortSignal }, on: { sound(pcm: Uint8Array): void }): Promise<'ok' | 'failed'>;
  allows(text: string): boolean;
}

export interface ConversationOptions {
  person: Person;
  diary: Diary;
  spend: Spend;
  openSession(s: { seed: Turn[]; summary: string | null; character: CharacterId }): RealtimeSession;
  summarise(before: string | null, turns: Turn[]): Promise<{ text: string; usage: Usage }>;
  voice: Voice | null;
  send(m: FromGateway): void;
  sendSound(frame: Uint8Array): void;
  now?: () => number;
}

interface Line {
  session: RealtimeSession;
  character: CharacterId;
  openedAt: number;
  /** OpenAI remembers words here that nobody heard: not to be used again. */
  stale: boolean;
}

/** One question and its answer. */
interface Asked {
  id: number;
  said: string;
  lang: Lang;
  at: number;
  /** The sentences sent so far. */
  sent: string[];
  aloud: Aloud;
  /** She raised her hand: a fixed line is said in place of the rest. */
  flag: Flag | null;
  stuck?: NodeJS.Timeout;
}

export class Conversation {
  private readonly o: ConversationOptions;
  private readonly now: () => number;
  private character: CharacterId = 'luna';
  private ownVoice = false;
  private line: Line | null = null;
  private opening: Promise<Line> | null = null;
  private current: Asked | null = null;
  private quiet: NodeJS.Timeout | undefined;
  private summarising = false;
  /** To be done as soon as no reply is running. */
  private between: (() => void) | null = null;
  private over = false;

  constructor(o: ConversationOptions) {
    this.o = o;
    this.now = o.now ?? Date.now;
  }

  hear(m: FromPhone): void {
    switch (m.type) {
      case 'hello':
        this.character = m.character;
        this.ownVoice = m.ownVoice;
        void this.greet();
        break;
      case 'say':
        void this.answer(m);
        break;
      case 'cancel':
        if (this.current?.id === m.id) this.interrupt();
        break;
      case 'timing':
        console.log(`[turn] ${this.who} ${m.id}: ${Math.round(m.releaseToSoundMs)} ms from letting go to the first sound`);
        break;
    }
  }

  hangUp(): void {
    this.over = true;
    this.interrupt();
    this.hangUpOpenAI();
  }

  private get who(): string {
    return this.o.person.id.slice(0, 6);
  }

  private async greet(): Promise<void> {
    // In the middle of a reply the line stays as it is; settled() sees to a new character.
    if (!this.current && this.o.spend.modelAllowed(this.o.person.id)) await this.openAhead();
    this.send({ type: 'ready' });
  }

  private async answer({ id, text, lang }: Extract<FromPhone, { type: 'say' }>): Promise<void> {
    this.interrupt();
    const asked: Asked = { id, said: text, lang, at: this.now(), sent: [], aloud: this.aloud(id), flag: null };
    if (!this.o.spend.modelAllowed(this.o.person.id)) {
      this.keep(asked, false);
      this.send({ type: 'limit', line: 'limit' });
      return;
    }
    clearTimeout(this.quiet);
    this.current = asked;
    const wanted = () => this.current === asked;
    try {
      await this.line?.session.cancel();
      if (!wanted()) return;
      const line = await this.lineToOpenAI();
      if (!wanted()) return;
      await this.reply(line, asked, wanted);
    } catch (e) {
      console.error(`[turn] ${this.who} ${id}: ${nameOf(e)}`);
      if (wanted()) this.fail('asleep');
    }
  }

  private async reply(line: Line, asked: Asked, wanted: () => boolean): Promise<void> {
    const { id, lang } = asked;
    const reader = new ReplyReader();
    const watch = () => {
      clearTimeout(asked.stuck);
      asked.stuck = setTimeout(() => {
        // Ends the reply below, as a line that dropped by itself does.
        if (wanted()) this.hangUpOpenAI();
      }, STUCK_MS);
    };
    let first = 0;
    watch();
    const { status, usage } = await line.session.ask(asked.said, turnNote(lang, new Date(this.now()), this.o.diary.lastFlag(this.now() - FLAG_LASTS_MS)), {
      text: (delta) => {
        if (!wanted() || asked.flag) return;
        watch();
        first ||= this.now() - asked.at;
        this.sentences(asked, reader.push(delta));
        if (reader.flag) this.raiseHand(line, asked, reader.flag);
      },
    });
    if (usage) this.o.spend.addModel(this.o.person.id, TALK_MODEL, usage);
    clearTimeout(asked.stuck);
    if (wanted() && !asked.flag && status !== 'failed') {
      this.sentences(asked, reader.end());
      if (reader.flag) this.raiseHand(line, asked, reader.flag);
    }
    console.log(`[turn] ${this.who} ${id} ${lang}: ${status}, first word ${first} ms, all ${this.now() - asked.at} ms, `
      + `${asked.sent.length} sentences, ${usage ? `${usage.input} in (${usage.cached} cached) ${usage.output} out` : 'no usage'}`);
    if (!wanted()) return;
    const alive = line.session.alive;
    // She finishes what she has before she says that she lost the rest.
    await asked.aloud.finished();
    if (asked.sent.length) console.log(`[turn] ${this.who} ${id}: ${asked.aloud.how}`);
    if (!wanted()) return;
    if (status === 'failed' && !asked.flag) return this.fail(alive ? 'muddled' : 'lost');
    if (!asked.sent.length) return this.fail('muddled');
    this.finish(false);
    this.send({ type: 'done', id });
    this.settled(line, usage);
  }

  private raiseHand(line: Line, asked: Asked, flag: Flag): void {
    asked.flag = flag;
    line.stale = true;
    clearTimeout(asked.stuck);
    void line.session.cancel();
    this.sentences(asked, sentencesFor(flag, asked.lang, this.o.diary.flagged(flag, this.now() - FLAG_LASTS_MS)));
  }

  private sentences(asked: Asked, texts: string[]): void {
    for (const text of texts) {
      asked.aloud.sentence(text);
      asked.sent.push(text);
    }
  }

  private aloud(id: number): Aloud {
    const { spend, person, voice, sendSound } = this.o;
    return new Aloud({
      id, character: this.character, voice: this.ownVoice ? voice : null, sendSound,
      affordable: () => spend.voiceAllowed(person.id),
      spent: (bytes) => spend.addVoice(person.id, bytes),
      send: (m) => this.send(m),
    });
  }

  /** She was interrupted: nothing more of that reply is sent. */
  private interrupt(): void {
    if (!this.current) return;
    this.finish(true);
    void this.line?.session.cancel();
    this.waitQuietly();
  }

  private fail(line: LineId): void {
    const { id } = this.current!;
    this.finish(true);
    this.send({ type: 'error', id, line });
    this.waitQuietly();
  }

  private finish(cut: boolean): void {
    const asked = this.current!;
    clearTimeout(asked.stuck);
    asked.aloud.silence();
    this.current = null;
    this.keep(asked, cut);
  }

  private keep({ said, lang, sent, flag }: Asked, cut: boolean): void {
    this.o.diary.add({ lang, said, replied: sent.join(lang === 'ja' ? '' : ' '), cut, flag });
  }

  /** A reply is over and she is listening: the moment to look after the line. */
  private settled(line: Line, usage: Usage | null): void {
    this.waitQuietly();
    const { between } = this;
    this.between = null;
    if (between) return between();
    if (line.stale || line.character !== this.character) return this.openAgain();
    if ((usage?.input ?? 0) > LONG_TOKENS || this.now() - line.openedAt >= OLD_MS) void this.shorten();
  }

  /** Summarises the older turns and opens a new line. If someone speaks meanwhile, the change waits for the reply's end. */
  private async shorten(): Promise<void> {
    if (this.summarising) return;
    this.summarising = true;
    const { diary, spend, person } = this.o;
    try {
      const older = diary.recent(1000).slice(0, -KEEP_TURNS);
      let change = () => this.openAgain();
      if (older.length) {
        const { text, usage } = await this.o.summarise(diary.summary(), older);
        spend.addModel(person.id, SMALL_MODEL, usage);
        change = () => {
          diary.summarise(text, older.at(-1)!.id);
          this.openAgain();
        };
      }
      if (this.over) return;
      if (this.current) this.between = change;
      else change();
    } catch (e) {
      console.error(`[turn] ${this.who}: no summary: ${nameOf(e)}`);
    } finally {
      this.summarising = false;
    }
  }

  private openAgain(): void {
    this.hangUpOpenAI();
    void this.openAhead();
  }

  /** So that the next question need not wait for it. */
  private async openAhead(): Promise<void> {
    await this.lineToOpenAI().catch((e) => console.error(`[turn] ${this.who}: no line to OpenAI: ${nameOf(e)}`));
    if (!this.current) this.waitQuietly();
  }

  /** The open line, or a new one told what the diary holds. */
  private lineToOpenAI(): Promise<Line> {
    if (this.line?.session.alive && !this.line.stale && this.line.character === this.character) return Promise.resolve(this.line);
    this.opening ??= this.openLine().finally(() => (this.opening = null));
    return this.opening;
  }

  private async openLine(): Promise<Line> {
    for (;;) {
      this.hangUpOpenAI();
      const { diary } = this.o;
      const { character } = this;
      const session = this.o.openSession({ seed: diary.recent(SEED_TURNS), summary: diary.summary(), character });
      await session.open();
      if (this.over) {
        session.close();
        throw new Error('hung up');
      }
      this.line = { session, character, openedAt: this.now(), stale: false };
      if (character === this.character) return this.line;
    }
  }

  private waitQuietly(): void {
    clearTimeout(this.quiet);
    if (!this.over) this.quiet = setTimeout(() => this.hangUpOpenAI(), QUIET_MS);
  }

  private hangUpOpenAI(): void {
    clearTimeout(this.quiet);
    this.line?.session.close();
    this.line = null;
  }

  private send(m: FromGateway): void {
    if (!this.over) this.o.send(m);
  }
}
