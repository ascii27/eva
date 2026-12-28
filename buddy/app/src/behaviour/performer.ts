// What she does and when: idle life, listening, thinking, talking, gestures and touch.
// Events and time go in, a Scene comes out. No React, no clock of its own. Ported from rig.js (live, wake, the touch
// handlers); every number is the prototype's.
import type { Bit, BitKind } from '../character/features';
import { newParts, stepParts, type PartState } from '../character/parts';
import { advance, FACES, MAX_FRAME, NEUTRAL, newSprings, stepPose, type FaceName, type PoseKey, type Springs } from '../character/pose';
import type { CharacterDef, Scene, TouchEvent2 } from '../character/types';
import { clamp } from '../character/weights';
import { moodOf } from './mood';
import type { Cue } from './script';

export type Mode = 'idle' | 'listen' | 'think' | 'talk';
export const GESTURES = ['wave', 'clap', 'palm', 'palm2', 'both', 'stretch', 'hum', 'peek', 'hair'] as const;
export type Gesture = (typeof GESTURES)[number];

export interface MouthShape {
  /** 0 shut. */
  open: number;
  /** 1 ordinary; less is rounder. */
  width: number;
}

const SHUT: MouthShape = { open: 0, width: 1 };
/** Seconds without a touch, a word or a reply before she dozes, and before her eyes close altogether. */
const DOZE_AFTER = 40;
const ASLEEP_AFTER = 48;

export class Performer {
  mouth: () => MouthShape = () => SHUT;
  onSay: (line: string) => void = () => {};

  private readonly random: () => number;
  private calm: number;
  private character: CharacterDef;
  private springs: Springs = newSprings();
  private parts: PartState[];
  private bits: Bit[] = [];

  private t = 0;
  private mode: Mode = 'idle';
  private worn: FaceName = 'calm';
  private wornUntil = 0;
  private doing: { name: Gesture; from: number; to: number } | null = null;
  private nextGesture = 0;

  private blink = 1;
  private nextBlink = 1.5;
  private breath = 0;
  private glance = { x: 0, y: 0, at: 0 };
  private look = { x: 0, y: 0, until: 0 };
  private lastTouch = 0;
  private idleAt = 6;

  private typed = '';
  private heard = 0;
  private spoken = 0;
  private down = false;
  private stroked = 0;
  private pokes = 0;

  constructor(character: CharacterDef, opts: { random?: () => number; calm?: number } = {}) {
    this.character = character;
    this.random = opts.random ?? Math.random;
    this.calm = opts.calm ?? 1;
    this.parts = newParts(character);
  }

  /** The expression she has on; 'calm' when nothing in particular. */
  get face(): FaceName {
    return this.t < this.wornUntil ? this.worn : 'calm';
  }

  get gesturing(): Gesture | null {
    return this.doing?.name ?? null;
  }

  setCharacter(c: CharacterDef): void {
    this.character = c;
    this.parts = newParts(c);
    this.bits = [];
    this.doing = null;
    this.wornUntil = 0;
    this.wake(false);
  }

  /** 1 is ordinary; less when the phone's Reduce Motion is on. */
  setCalm(calm: number): void {
    this.calm = calm;
  }

  setMode(m: Mode): void {
    if (m === this.mode) return;
    this.mode = m;
    switch (m) {
      case 'listen':
        this.wake(false);
        this.heard = 0;
        this.doing = null;
        this.wornUntil = 0;
        break;
      case 'think':
        this.doing = null;
        this.wear('think', 9);
        break;
      case 'talk':
        this.spoken = 0;
        this.nextGesture = this.t + 0.5;
        break;
      case 'idle':
        // Her last expression lingers, and a long story is not 40 s of nothing happening.
        this.wornUntil = Math.min(this.wornUntil, this.t + 2.6);
        this.lastTouch = this.t;
        this.idleAt = this.t + 5;
        break;
    }
  }

  wear(face: FaceName, seconds: number): void {
    this.worn = face;
    this.wornUntil = this.t + seconds;
  }

  gesture(name: Gesture, seconds = 1.8): void {
    this.doing = { name, from: this.t, to: this.t + seconds };
  }

  /** A cue in what she is saying. The face stays on until the next one. */
  act(cue: Cue): void {
    if (cue.kind === 'gesture') {
      this.gesture(cue.gesture, cue.gesture === 'clap' ? 1.7 : 1.8);
      return;
    }
    this.wear(cue.face, 30);
    if (cue.face === 'surprised' || cue.face === 'excited') this.hop(0.8);
    if (cue.face === 'joy') this.puff('heart', 2, 100, 34);
    if (cue.face === 'proud') this.puff('star', 3);
  }

  hop(power = 1): void {
    this.kick('by', -105 * power);
    this.kick('sq', 1.5 * power);
  }

  /** Hearts, stars, z's or notes, floating up from x, y in stage units. */
  puff(kind: BitKind, n = 1, x = 100, y = 40): void {
    for (let i = 0; i < n; i++) {
      this.bits.push({
        kind,
        x: x + this.between(-1, 1) * Math.min(46, n * 12),
        y: y + this.between(-8, 14),
        vx: this.between(-14, 14),
        vy: this.between(-42, -22),
        r: this.between(6, 10),
        a: 0,
        life: this.between(1.1, 1.8),
        spin: this.between(-1, 1),
      });
    }
  }

  /** What is in the text box; '' when it is empty. */
  typing(text: string): void {
    this.typed = text;
    if (!text) return;
    this.wake();
    const mood = moodOf(text);
    if (mood) {
      if (this.face !== mood) this.kick('hy', -14);
      this.wear(mood, 6);
      return;
    }
    this.kick('hy', -4);
    if (this.mode === 'idle' && this.t > this.wornUntil) this.wear('curious', 0.8);
  }

  /** The words so far, while she listens. */
  hearing(partial: string): void {
    const mood = moodOf(partial);
    if (mood && this.face !== mood) {
      this.wear(mood, 20);
      this.kick('hy', -26);
    }
    // A nod every nine letters.
    const nods = Math.floor(partial.length / 9);
    if (nods > this.heard) this.kick('pitch', 5);
    this.heard = nods;
  }

  /** The words of her own reply shown so far: she moves with the punctuation. */
  saying(shown: string): void {
    const fresh = shown.slice(this.spoken);
    this.spoken = shown.length;
    for (const ch of fresh) {
      if (/[!！]/.test(ch)) this.kick('sq', 0.7);
      else if (/[?？]/.test(ch)) {
        this.kick('tilt', this.pick([-1, 1]) * 1.3);
        this.kick('hy', -22);
      } else if (/[,、\s]/.test(ch) && this.random() < 0.4) {
        this.kick('pitch', this.between(2.5, 5));
        this.kick('yaw', this.between(-2.6, 2.6));
        this.kick('tilt', this.between(-0.6, 0.6));
      }
    }
  }

  touch({ kind, x, y, dx, dy }: TouchEvent2): void {
    if (kind === 'up') {
      this.down = false;
      return;
    }
    this.look = { x: clamp((x - 100) / 110, -1, 1), y: clamp((y - 112) / 110, -1, 1), until: this.t + 2.5 };
    if (kind === 'move') {
      if (this.down) this.stroke(x, y, dx, dy);
      return;
    }
    this.down = true;
    this.stroked = 0;
    this.wake();
    this.pokes = (this.pokes + 1) % 7;
    if (this.mode === 'talk' || this.mode === 'think') return;
    this.poke(x, y);
  }

  private stroke(x: number, y: number, dx: number, dy: number): void {
    this.stroked += Math.hypot(dx, dy);
    if (this.stroked <= 50 || y >= 100 || x <= 30 || x >= 170) return;
    this.stroked = 0;
    this.wear('joy', 1.8);
    this.kick('tilt', (dx > 0 ? 1 : -1) * 0.8);
    this.kick('sq', -0.3);
    this.puff('heart', 1, x, y - 8);
    this.lastTouch = this.t;
  }

  private poke(x: number, y: number): void {
    const side = x < 100 ? 1 : -1;
    const across = Math.abs(x - 100);
    if (this.pokes === 6) {
      this.wear('pout', 2.4);
      this.onSay('Hey! That tickles!');
    } else if (y < 82) {
      this.kick('sq', -1.6);
      this.kick('hy', 45);
      this.wear('joy', 1.6);
      this.puff('heart', 2, x, y - 6);
    } else if (y < 160 && across < 62) {
      this.kick('yaw', side * 7);
      this.kick('tilt', side * 1.1);
      this.wear(across < 18 ? 'surprised' : 'shy', 1.7);
    } else if (y < 160) {
      this.flick(x < 100 ? -1 : 1);
      this.wear('curious', 1.6);
    } else {
      this.gesture('wave', 1.8);
      this.wear('happy', 2);
      this.hop(0.6);
    }
  }

  private wake(aloud = true): void {
    if (aloud && this.mode === 'idle' && this.t - this.lastTouch > DOZE_AFTER) {
      this.wear('surprised', 0.9);
      this.hop();
      this.onSay('I was not sleeping!');
    }
    this.lastTouch = this.t;
    this.idleAt = this.t + 7;
  }

  /** Moves everything on by dt seconds and returns what to draw. The Scene is reused: draw it before the next call. */
  frame(dt: number): Scene {
    const step = clamp(dt, 0, MAX_FRAME);
    this.t += step;
    const target = this.target(step);
    advance(step, (h) => {
      stepPose(this.springs, target, h);
      stepParts(this.character, this.parts, this.springs.value, this.t, this.calm, h);
    });
    if (this.random() < step * 0.3) this.twitch();
    this.float(step);
    return {
      character: this.character,
      bend: {
        pose: this.springs.value,
        angles: this.parts.map((p) => p.a),
        breath: this.breath,
        t: this.t,
        calm: this.calm,
      },
      blink: this.blink,
      bits: this.bits,
      thinking: this.mode === 'think',
    };
  }

  /** Where every spring should be heading right now. */
  private target(dt: number) {
    const { calm, face, t } = this;
    const T = { ...NEUTRAL, ...FACES[face] };

    if (this.mode === 'listen') {
      T.lean = 0.03;
      T.hy = 2;
      T.wide = 1.05;
      T.brow = Math.max(T.brow, 0.5);
      T.browY -= 2;
      T.ear += 0.2;
      T.grow = 0.04;
      T.tilt += 0.12 + Math.sin(t * 1.1) * 0.03;
      T.gx *= 0.4;
      if (Math.sin(t * 2.1) > 0.985) this.kick('pitch', 0.9);
    }
    if (this.mode === 'talk') {
      const { open, width } = this.mouth();
      T.mo = Math.max(open * (face === 'sad' || face === 'care' ? 0.6 : 0.95), 0);
      T.mw = width * (T.mw < 0.8 ? 0.85 : 1);
      T.yaw += Math.sin(t * 1.7) * 0.13;
      T.tilt += Math.sin(t * 1.15 + 1) * 0.035;
      T.hx += Math.sin(t * 1.5) * 1.5;
      T.tail += 0.25;
      if (t > this.nextGesture && !this.doing) {
        this.gesture(this.pick(['palm', 'palm2', 'both']), this.between(0.9, 1.5));
        this.nextGesture = t + this.between(1.8, 3.2);
      }
    }
    if (face === 'joy') {
      T.by += Math.sin(t * 17) * 1.3;
      T.tilt += Math.sin(t * 5) * 0.03;
    }
    if (face === 'excited') {
      T.by -= Math.abs(Math.sin(t * 7)) * 5;
      T.arm += Math.sin(t * 14) * 0.16;
    }
    this.gestureInto(T);

    // The eyes lead, then the head follows.
    if (t > this.glance.at) {
      this.glance = { x: this.between(-0.22, 0.22), y: this.between(-0.14, 0.14), at: t + this.between(0.6, 2.4) };
    }
    if (this.typed && this.mode === 'idle') {
      T.gy += 0.75;
      T.pitch += 0.25;
    } else if (t < this.look.until && face !== 'shy') {
      T.gx += this.look.x;
      T.gy += this.look.y;
      T.yaw += this.look.x * 0.8;
      T.pitch += this.look.y * 0.6;
    }
    T.gx += this.glance.x;
    T.gy += this.glance.y;
    T.hx += Math.sin(t * 0.73) * 1.6 * calm;
    T.tilt += Math.sin(t * 0.51 + 1) * 0.022 * calm;
    T.yaw += Math.sin(t * 0.37) * 0.07 * calm;

    if (this.mode === 'idle') this.idle(T, dt);
    this.blinking();
    this.breath = Math.sin(t * (this.face === 'sleepy' ? 1.2 : 1.9)) * calm;
    T.hy -= this.breath * 0.9;
    return T;
  }

  private gestureInto(T: Record<PoseKey, number>): void {
    if (!this.doing) return;
    const { t } = this;
    const { from, name, to } = this.doing;
    const k = (t - from) / (to - from);
    if (k >= 1) {
      this.doing = null;
      return;
    }
    /** Eases in and out over the first and last fifth. */
    const e = Math.sin((Math.min(1, k * 5, (1 - k) * 5) * Math.PI) / 2);
    switch (name) {
      case 'wave':
        T.arm += Math.sin(t * 13) * 0.3 * e;
        T.tilt += 0.06;
        T.tail += 0.5;
        break;
      case 'clap':
        T.arm += Math.sin(t * 18) * 0.2 * e;
        T.by -= Math.abs(Math.sin(t * 9)) * 6;
        T.tail += 0.8;
        break;
      case 'palm':
      case 'both':
        T.arm += Math.sin(k * 8) * 0.16 * e;
        break;
      case 'palm2':
        T.arm -= 0.1 * e;
        T.lean += 0.03;
        break;
      case 'stretch':
        Object.assign(T, { happy: 1, mo: 0.55 * Math.sin(k * 3.1), mw: 0.75, sq: 0.07, pitch: -0.5, ear: 0.35, arm: 0.2 });
        break;
      case 'hum': {
        const sway = Math.sin(t * 4.2);
        Object.assign(T, { tilt: sway * 0.12, hx: sway * 4, happy: 1, mo: 0.12, mw: 0.55, lean: sway * 0.035, tail: 0.7 });
        break;
      }
      case 'peek':
        Object.assign(T, { lean: 0.05, hy: 3, wide: 1.07, tilt: -0.12, browY: -4, smile: 1, ear: 0.25, grow: 0.05 });
        break;
      case 'hair':
        Object.assign(T, { gx: -0.8, gy: 0.3, yaw: -0.7, tilt: 0.07, ear: -0.1 });
        break;
    }
  }

  private idle(T: Record<PoseKey, number>, dt: number): void {
    const { t } = this;
    const quiet = t - this.lastTouch;
    if (quiet > DOZE_AFTER && this.face !== 'sleepy') this.wear('sleepy', Infinity);
    if (this.face === 'sleepy') {
      const asleep = quiet > ASLEEP_AFTER;
      T.open = asleep ? 0 : 0.3;
      T.pitch += Math.sin(t * 1.1) * 0.12;
      if (asleep && this.random() < dt * 0.5) this.puff('z', 1, 150, 50);
    } else if (t > this.idleAt && !this.typed && t > this.wornUntil) {
      const name = this.pick<Gesture>(['hum', 'peek', 'hair', 'stretch', 'wave']);
      this.gesture(name, name === 'hum' ? 3 : name === 'wave' ? 1.6 : 2.3);
      if (name === 'hum') this.puff('note', 2, 150, 40);
      this.idleAt = t + this.between(6, 10);
    }
  }

  private blinking(): void {
    if (this.t <= this.nextBlink) return;
    const k = (this.t - this.nextBlink) / 0.17;
    this.blink = k < 0.4 ? 1 - k / 0.4 : (k - 0.4) / 0.6;
    if (k < 1) return;
    this.blink = 1;
    // One in five is a double blink.
    this.nextBlink = this.t + (this.random() < 0.2 ? 0.12 : this.between(1.6, 4.6));
  }

  private float(dt: number): void {
    for (const b of this.bits) {
      b.a += dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy *= Math.pow(0.985, dt * 60);
    }
    this.bits = this.bits.filter((b) => b.a < b.life);
  }

  /** An ear moves by itself. */
  private twitch(): void {
    const ears = this.parts.filter((_, i) => /ear|flop/.test(this.character.parts[i].use));
    if (ears.length) this.pick(ears).flip = this.between(-0.3, 0.3);
  }

  /** Everything loose on one side of the head is knocked. */
  private flick(side: -1 | 1): void {
    this.character.parts.forEach((q, i) => {
      if (q.on === 'head' && (q.piv[0] < this.character.mid[0] ? -1 : 1) === side) {
        this.parts[i].v -= side * this.between(3, 5);
      }
    });
  }

  private kick(key: PoseKey, speed: number): void {
    this.springs.velocity[key] += speed * this.calm;
  }

  private between(a: number, b: number): number {
    return a + this.random() * (b - a);
  }

  private pick<T>(from: readonly T[]): T {
    return from[Math.min(from.length - 1, Math.floor(this.random() * from.length))];
  }
}
