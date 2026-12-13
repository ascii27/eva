import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, splitKey } from './icsedit.ts';
import { monthPanel } from './calendar.ts';

// Synthetic — never the family's calendar.
const TOKYO = 'BEGIN:VTIMEZONE\nTZID:Asia/Tokyo\nBEGIN:STANDARD\nTZOFFSETFROM:+0900\nTZOFFSETTO:+0900\nDTSTART:19700101T000000\nTZNAME:JST\nEND:STANDARD\nEND:VTIMEZONE';
const cal = (...ev: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:test', TOKYO, ...ev.map((e) => `BEGIN:VEVENT\nDTSTAMP:20260101T000000Z\n${e}\nEND:VEVENT`), 'END:VCALENDAR'].join('\r\n').replace(/\n/g, '\r\n').replace(/\r\r/g, '\r');
const NOW = new Date('2026-12-13T01:00:00Z');
const at = (iso: string) => new Date(`${iso}+09:00`);
const ms = (iso: string) => Date.parse(`${iso}+09:00`);
const show = (ics: string) => monthPanel(ics, at('2026-12-13T10:00:00')).map((e) => `${e.date} ${e.start ?? 'all-day'}${e.end ? `-${e.end}` : ''} ${e.title} ${e.key}`);

test('splitKey: UID and occurrence', () => {
  assert.deepEqual(splitKey('abc'), { uid: 'abc', occurrence: null });
  assert.deepEqual(splitKey('a@b.com@1797235200000'), { uid: 'a@b.com', occurrence: 1797235200000 });
  assert.deepEqual(splitKey('a@b.com'), { uid: 'a@b.com', occurrence: null });
});

test('a single event: moved, retimed and renamed in place; the feed reads it back', () => {
  const ics = cal('UID:one\nDTSTART;TZID=Asia/Tokyo:20261214T093000\nDTEND;TZID=Asia/Tokyo:20261214T100000\nSUMMARY:Dentist\nLOCATION:Clinic\nSEQUENCE:2');
  const out = applyEdit(ics, 'one', { date: '2026-12-15', start: '9:45', end: '11:00', title: 'Dentist (check-up)' }, NOW) as string;
  assert.deepEqual(show(out), ['2026-12-15 9:45-11:00 Dentist (check-up) one']);
  assert.match(out, /SEQUENCE:3/);
  assert.match(out, /LOCATION:Clinic/);
  assert.match(out, /DTSTART:20261215T004500Z/);
  // No end: the DTEND goes.
  assert.doesNotMatch(applyEdit(ics, 'one', { date: '2026-12-14', start: '9:30', title: 'Dentist' }, NOW) as string, /DTEND/);
  assert.equal(applyEdit(ics, 'nope', { date: '2026-12-15', start: '9:45', title: 'x' }, NOW), 'missing');
});

test('an all-day event moves day', () => {
  const ics = cal('UID:hol\nDTSTART;VALUE=DATE:20261214\nDTEND;VALUE=DATE:20261215\nSUMMARY:Field trip');
  const out = applyEdit(ics, 'hol', { date: '2026-12-16', start: null, title: 'Field trip' }, NOW) as string;
  assert.deepEqual(show(out), ['2026-12-16 all-day Field trip hol']);
});

test('one occurrence of a repeating event: an override for that day, the series untouched, the key kept', () => {
  const ics = cal('UID:swim\nDTSTART;TZID=Asia/Tokyo:20261214T170000\nDTEND;TZID=Asia/Tokyo:20261214T180000\nRRULE:FREQ=WEEKLY;COUNT=3\nSUMMARY:Swim');
  const key = `swim@${ms('2026-12-21T17:00:00')}`;
  const out = applyEdit(ics, key, { date: '2026-12-22', start: '16:00', end: '18:30', title: 'Swim (pool B)' }, NOW) as string;
  assert.match(out, /RECURRENCE-ID;TZID=Asia\/Tokyo:20261221T170000/);
  assert.deepEqual(show(out), [
    `2026-12-14 17:00-18:00 Swim swim@${ms('2026-12-14T17:00:00')}`,
    `2026-12-22 16:00-18:30 Swim (pool B) ${key}`,
    `2026-12-28 17:00-18:00 Swim swim@${ms('2026-12-28T17:00:00')}`,
  ]);
  // Edited again: the same override changes, no second one.
  const again = applyEdit(out, key, { date: '2026-12-21', start: '17:00', end: '18:00', title: 'Swim' }, NOW) as string;
  assert.equal(again.match(/RECURRENCE-ID/g)?.length, 1);
  assert.deepEqual(show(again).map((l) => l.split(' ').slice(0, 2).join(' ')), ['2026-12-14 17:00-18:00', '2026-12-21 17:00-18:00', '2026-12-28 17:00-18:00']);
  // An occurrence of something that doesn't repeat isn't there.
  assert.equal(applyEdit(cal('UID:x\nDTSTART:20261214T080000Z\nSUMMARY:X'), `x@${ms('2026-12-14T17:00:00')}`, { date: '2026-12-14', start: '9:00', title: 'X' }, NOW), 'missing');
});

test('a series in UTC, floating, or all-day gets a matching RECURRENCE-ID', () => {
  const u = cal('UID:u\nDTSTART:20261214T080000Z\nRRULE:FREQ=DAILY;COUNT=3\nSUMMARY:U');
  assert.match(applyEdit(u, `u@${Date.parse('2026-12-15T08:00:00Z')}`, { date: '2026-12-15', start: '18:00', title: 'U' }, NOW) as string, /RECURRENCE-ID:20261215T080000Z/);
  const f = cal('UID:f\nDTSTART:20261214T170000\nRRULE:FREQ=DAILY;COUNT=3\nSUMMARY:F');
  const fo = applyEdit(f, `f@${ms('2026-12-15T17:00:00')}`, { date: '2026-12-15', start: '18:00', title: 'F2' }, NOW) as string;
  assert.match(fo, /RECURRENCE-ID:20261215T170000\r?\n/);
  assert.ok(show(fo).includes(`2026-12-15 18:00 F2 f@${ms('2026-12-15T17:00:00')}`));
  const d = cal('UID:d\nDTSTART;VALUE=DATE:20261214\nRRULE:FREQ=DAILY;COUNT=3\nSUMMARY:D');
  const dout = applyEdit(d, `d@${ms('2026-12-15T00:00:00')}`, { date: '2026-12-15', start: null, title: 'D2' }, NOW) as string;
  assert.match(dout, /RECURRENCE-ID;VALUE=DATE:20261215/);
  assert.ok(show(dout).some((l) => l.startsWith('2026-12-15 all-day D2')));
});
