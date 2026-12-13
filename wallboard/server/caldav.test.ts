import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalDav, holdsUid, inner, responses, writeEdit } from './caldav.ts';

// A fake iCloud: discovery, two calendars (one tasks-only), resources by href.
const TOKYO = 'BEGIN:VTIMEZONE\r\nTZID:Asia/Tokyo\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0900\r\nTZOFFSETTO:+0900\r\nDTSTART:19700101T000000\r\nEND:STANDARD\r\nEND:VTIMEZONE';
const event = (uid: string, lines: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\n${TOKYO}\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20260101T000000Z\r\n${lines.replace(/\n/g, '\r\n')}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function fakeICloud(opts: { files: Record<string, { ics: string; etag: string }>; putStatus?: number[]; user?: string }) {
  const log: string[] = [];
  const H = 'https://p01-caldav.icloud.com';
  const fn = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input).replace(':443/', '/');
    const method = init?.method ?? 'GET';
    const headers = init?.headers as Record<string, string>;
    log.push(`${method} ${url.replace(H, '')}`);
    const res = (status: number, body = '', h: Record<string, string> = {}, at = url) => { const r = new Response(status === 204 ? null : body, { status, headers: h }); Object.defineProperty(r, 'url', { value: at }); return r; };
    if (headers.authorization !== `Basic ${Buffer.from(`${opts.user ?? 'eva@example.com'}:pw`).toString('base64')}`) return res(401);
    if (method === 'PROPFIND' && url === 'https://caldav.icloud.com/') {
      return res(207, '<multistatus xmlns="DAV:"><response><href>/</href><propstat><prop><current-user-principal><href>/123/principal/</href></current-user-principal></prop></propstat></response></multistatus>', {}, 'https://caldav.icloud.com/');
    }
    if (method === 'PROPFIND' && url === 'https://caldav.icloud.com/123/principal/') {
      return res(207, `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/123/principal/</d:href><d:propstat><d:prop><c:calendar-home-set><d:href>${H}:443/123/calendars/</d:href></c:calendar-home-set></d:prop></d:propstat></d:response></d:multistatus>`);
    }
    if (method === 'PROPFIND' && url === `${H}/123/calendars/`) {
      return res(207, `<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><response><href>/123/calendars/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response>`
        + `<response><href>/123/calendars/tasks/</href><propstat><prop><resourcetype><collection/><C:calendar/></resourcetype><C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set></prop></propstat></response>`
        // As iCloud writes it (seen 2026-12-13): default namespaces on each element, single-quoted names.
        + `<response xmlns="DAV:"><href>/123/calendars/family/</href><propstat><prop><resourcetype xmlns="DAV:"><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype><supported-calendar-component-set xmlns="urn:ietf:params:xml:ns:caldav"><comp name='VEVENT' xmlns='urn:ietf:params:xml:ns:caldav'/></supported-calendar-component-set></prop></propstat></response></multistatus>`);
    }
    const path = url.replace(H, '');
    if (method === 'GET') {
      const f = opts.files[path];
      return f ? res(200, f.ics, { etag: f.etag }) : res(404);
    }
    if (method === 'REPORT' && path === '/123/calendars/family/') {
      const rows = Object.entries(opts.files).filter(([p]) => p.startsWith(path)).map(([p, f]) => `<response><href>${p}</href><propstat><prop><getetag>${f.etag}</getetag><C:calendar-data>${esc(f.ics)}</C:calendar-data></prop></propstat></response>`).join('');
      return res(207, `<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">${rows}</multistatus>`);
    }
    if (method === 'PUT') {
      const status = opts.putStatus?.shift() ?? 204;
      if (status === 204) {
        if (headers['if-match'] && opts.files[path] && headers['if-match'] !== opts.files[path].etag) return res(412);
        opts.files[path] = { ics: String(init?.body), etag: `"${Math.random()}"` };
      }
      return res(status);
    }
    return res(404);
  }) as typeof fetch;
  return { fn, log };
}

const to = { date: '2026-12-15', start: '9:45', end: '11:00', title: 'Dentist (check-up)' };

test('xml helpers tolerate prefixes and entities', () => {
  assert.equal(inner('<A:href x="1">/a/</A:href>', 'href'), '/a/');
  assert.deepEqual(responses('<d:response><d:href>/x&amp;y/</d:href></d:response><response><href>/z/</href></response>').map((r) => r.href), ['/x&y/', '/z/']);
  assert.ok(holdsUid('BEGIN:VEVENT\r\nUID:abc-\r\n def\r\n', 'abc-def'));
  assert.ok(!holdsUid('UID:abc-def2\r\n', 'abc-def'));
});

test('discovers the event calendars, finds a resource named after its UID, writes it with If-Match', async () => {
  const files = { '/123/calendars/family/one.ics': { ics: event('one', 'DTSTART;TZID=Asia/Tokyo:20261214T093000\nSUMMARY:Dentist'), etag: '"e1"' } };
  const { fn, log } = fakeICloud({ files });
  const dav = new CalDav({ user: 'eva@example.com', password: 'pw' }, fn);
  assert.deepEqual(await dav.calendars(), ['https://p01-caldav.icloud.com/123/calendars/family/']);
  assert.deepEqual(await writeEdit(dav, 'one', to, ['2026-12-14', '2026-12-15']), { ok: true });
  assert.match(files['/123/calendars/family/one.ics'].ics, /SUMMARY:Dentist \(check-up\)/);
  assert.ok(log.includes('GET /123/calendars/family/one.ics'));
  // The calendar list is cached: the second write does no discovery.
  const before = log.filter((l) => l.startsWith('PROPFIND')).length;
  await writeEdit(dav, 'one', { ...to, title: 'Dentist' }, ['2026-12-15']);
  assert.equal(log.filter((l) => l.startsWith('PROPFIND')).length, before);
});

test('falls back to a time-range query when the resource has another name; an occurrence gets an override', async () => {
  const files = { '/123/calendars/family/X1.ics': { ics: event('swim@example', 'DTSTART;TZID=Asia/Tokyo:20261214T170000\nDTEND;TZID=Asia/Tokyo:20261214T180000\nRRULE:FREQ=WEEKLY;COUNT=3\nSUMMARY:Swim'), etag: '"s1"' } };
  const { fn } = fakeICloud({ files });
  const dav = new CalDav({ user: 'eva@example.com', password: 'pw' }, fn);
  const occ = Date.parse('2026-12-21T17:00:00+09:00');
  assert.deepEqual(await writeEdit(dav, `swim@example@${occ}`, { date: '2026-12-21', start: '16:00', end: '17:00', title: 'Swim' }, ['2026-12-21']), { ok: true });
  assert.match(files['/123/calendars/family/X1.ics'].ics, /RECURRENCE-ID;TZID=Asia\/Tokyo:20261221T170000/);
});

test('failures come back as a note for the family', async () => {
  const files = { '/123/calendars/family/one.ics': { ics: event('one', 'DTSTART:20261214T003000Z\nSUMMARY:Dentist'), etag: '"e1"' } };
  const bad = new CalDav({ user: 'eva@example.com', password: 'wrong' }, fakeICloud({ files }).fn);
  assert.equal((await writeEdit(bad, 'one', to, ['2026-12-14']) as { note: string }).note, 'The calendar refused the board’s sign-in.');
  const readOnly = new CalDav({ user: 'eva@example.com', password: 'pw' }, fakeICloud({ files, putStatus: [403] }).fn);
  assert.match((await writeEdit(readOnly, 'one', to, ['2026-12-14']) as { note: string }).note, /View & Edit/);
  const dav = new CalDav({ user: 'eva@example.com', password: 'pw' }, fakeICloud({ files }).fn);
  assert.match((await writeEdit(dav, 'gone', to, ['2026-12-14']) as { note: string }).note, /Couldn’t find this event/);
  // A conflict is retried once with a fresh read.
  const retry = new CalDav({ user: 'eva@example.com', password: 'pw' }, fakeICloud({ files, putStatus: [412, 204] }).fn);
  assert.deepEqual(await writeEdit(retry, 'one', to, ['2026-12-14']), { ok: true });
  const down = new CalDav({ user: 'eva@example.com', password: 'pw' }, (async () => { throw new Error('ECONNRESET'); }) as typeof fetch);
  assert.match((await writeEdit(down, 'one', to, ['2026-12-14']) as { note: string }).note, /didn’t answer/);
});
