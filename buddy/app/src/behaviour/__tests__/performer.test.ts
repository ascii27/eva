import { expect, test } from '@jest/globals';
import { CAST } from '../../character/cast';
import type { Scene } from '../../character/types';
import { Performer } from '../performer';

const FRAME = 1 / 60;

/** A repeatable Math.random. */
function seeded(seed = 7) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function setup(calm = 1, seed = 7) {
  const p = new Performer(CAST.luna, { random: seeded(seed), calm });
  const said: string[] = [];
  p.onSay = (line) => said.push(line);
  const run = (seconds: number, each?: (s: Scene) => void): Scene => {
    let s = p.frame(FRAME);
    each?.(s);
    for (let i = 1; i < Math.round(seconds / FRAME); i++) {
      s = p.frame(FRAME);
      each?.(s);
    }
    return s;
  };
  const tap = (x: number, y: number) => {
    p.touch({ kind: 'down', x, y, dx: 0, dy: 0 });
    p.touch({ kind: 'up', x, y, dx: 0, dy: 0 });
  };
  return { p, said, run, tap };
}

test('left alone she dozes off, and a touch wakes her', () => {
  const { p, said, run, tap } = setup();
  run(39);
  expect(p.face).not.toBe('sleepy');
  const asleep = run(4);
  expect(p.face).toBe('sleepy');
  expect(asleep.bend.pose.open).toBeLessThan(0.5);
  tap(100, 100);
  expect(said).toEqual(['I was not sleeping!']);
  expect(p.face).not.toBe('sleepy');
  expect(run(3).bend.pose.open).toBeGreaterThan(0.9);
});

test('she blinks, and her eyes open again', () => {
  const { run } = setup();
  let blinks = 0;
  let shut = false;
  run(30, ({ blink }) => {
    if (blink < 0.3 && !shut) blinks++;
    shut = blink < 0.3;
  });
  expect(blinks).toBeGreaterThanOrEqual(5);
  let open = 0;
  run(1, ({ blink }) => (open = Math.max(open, blink)));
  expect(open).toBe(1);
});

test('she leans in to listen and back when it is over', () => {
  const { p, run } = setup();
  p.setMode('listen');
  expect(run(2).bend.pose.lean).toBeGreaterThan(0.01);
  p.setMode('idle');
  expect(Math.abs(run(2).bend.pose.lean)).toBeLessThan(0.02);
});

test('her mouth follows the voice and shuts with it', () => {
  const { p, run } = setup();
  p.setMode('talk');
  p.mouth = () => ({ open: 0.9, width: 1 });
  expect(run(0.5).bend.pose.mo).toBeGreaterThan(0.7);
  p.mouth = () => ({ open: 0, width: 1 });
  expect(run(0.3).bend.pose.mo).toBeLessThan(0.05);
});

test('an expression does not hold her mouth open between words', () => {
  const { p, run } = setup();
  p.setMode('talk');
  p.wear('joy', 5);
  expect(run(0.6).bend.pose.mo).toBeLessThan(0.05);
});

test('the sixth quick poke is one too many', () => {
  const { p, said, run, tap } = setup();
  for (let i = 0; i < 5; i++) {
    tap(100, 40);
    run(0.1);
  }
  expect(said).toEqual([]);
  tap(100, 40);
  expect(p.face).toBe('pout');
  expect(said).toEqual(['Hey! That tickles!']);
});

test.each(['talk', 'think'] as const)('pokes change nothing in %s', (mode) => {
  const { p, said, run, tap } = setup();
  p.setMode(mode);
  p.wear('care', 60);
  for (let i = 0; i < 8; i++) tap(100, 40);
  expect(p.face).toBe('care');
  expect(said).toEqual([]);
  expect(run(0.1).bits).toHaveLength(0);
});

test('stroking her head makes her happy', () => {
  const { p, run } = setup();
  p.touch({ kind: 'down', x: 60, y: 120, dx: 0, dy: 0 });
  const before = run(0.1).bits.length;
  for (let x = 60; x < 120; x += 6) p.touch({ kind: 'move', x, y: 50, dx: 6, dy: 0 });
  expect(p.face).toBe('joy');
  expect(run(0.1).bits.filter((b) => b.kind === 'heart').length).toBeGreaterThan(before);
});

test('a finger that is not down strokes nothing', () => {
  const { p, run } = setup();
  for (let x = 40; x < 140; x += 6) p.touch({ kind: 'move', x, y: 50, dx: 6, dy: 0 });
  expect(p.face).not.toBe('joy');
  expect(run(0.1).bits).toHaveLength(0);
});

test('changing character starts clean', () => {
  const { p, run } = setup();
  p.gesture('clap');
  p.wear('excited', 9);
  p.hop();
  run(0.3);
  p.setCharacter(CAST.stella);
  const s = run(0.1);
  expect(s.character.id).toBe('stella');
  expect(s.bits).toHaveLength(0);
  expect(p.gesturing).toBeNull();
  expect(s.bend.angles).toHaveLength(CAST.stella.parts.length);
  expect([...Object.values(s.bend.pose), ...s.bend.angles].every(Number.isFinite)).toBe(true);
});

test('Reduce Motion more than halves her idle sway', () => {
  const sway = (calm: number) => {
    const { run } = setup(calm);
    let most = 0;
    run(5, ({ bend }) => (most = Math.max(most, Math.abs(bend.pose.hx))));
    return most;
  };
  expect(sway(0.3)).toBeLessThan(sway(1) / 2);
});

test('words show on her face as they are typed or heard', () => {
  const { p } = setup();
  p.typing('I got 100');
  expect(p.face).toBe('excited');
  p.typing('');
  p.hearing('my friend was mean');
  expect(p.face).toBe('care');
});

test('a long pause between frames does not throw her about', () => {
  const { p, run } = setup();
  run(1);
  p.hop();
  const s = p.frame(8);
  expect(Object.values(s.bend.pose).every((v) => Math.abs(v) < 50)).toBe(true);
});

test('hearts are gone once their time is up', () => {
  const { run, tap } = setup();
  tap(100, 40);
  expect(run(0.1).bits.length).toBeGreaterThan(0);
  expect(run(3).bits).toHaveLength(0);
});

test('cues from a reply reach her face and hands', () => {
  const { p, run } = setup();
  p.setMode('talk');
  p.act({ kind: 'face', face: 'joy' });
  expect(p.face).toBe('joy');
  expect(run(0.1).bits.filter((b) => b.kind === 'heart')).toHaveLength(2);
  p.act({ kind: 'gesture', gesture: 'wave' });
  expect(p.gesturing).toBe('wave');
});

test('Reduce Motion can be turned on while she is on screen', () => {
  const { p, run } = setup();
  p.setCalm(0.3);
  expect(run(0.1).bend.calm).toBe(0.3);
});
