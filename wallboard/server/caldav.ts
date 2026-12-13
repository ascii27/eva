// Writing the family calendar from the board (ASC-168), over CalDAV, signed in
// as Eva's Apple ID with an app-specific password (ICLOUD_CALDAV_USER /
// ICLOUD_CALDAV_PASSWORD in /etc/wallboard.env). The family calendar must be
// shared with Eva with "View & Edit". The password is never logged.
//
// Only what an edit needs: find the calendars Eva can see (cached for an
// hour), find the resource holding one event, PUT it back changed (icsedit.ts)
// with If-Match, so a change made on someone's phone in the meantime is never
// overwritten. `fetch` is injected, so the whole flow is tested against a fake
// server. The XML is read with a few tolerant patterns: the replies are small,
// and namespace prefixes differ between servers.

import { applyEdit, splitKey } from './icsedit.ts';
import type { EventFields } from './edits.ts';

/** `base` defaults to iCloud; ICLOUD_CALDAV_URL overrides it (a local fake, for testing). */
export interface CalDavConfig { user: string; password: string; base?: string }

const DAV_BASE = 'https://caldav.icloud.com/';
const CALS_TTL = 3600_000;
const DAY = 86_400_000;

const decode = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&amp;/g, '&');

/** The inner XML of the first element with this local name, or null. */
export function inner(xml: string, name: string): string | null {
  const m = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i').exec(xml);
  return m ? m[1] : null;
}
const has = (xml: string, name: string) => new RegExp(`<(?:[\\w-]+:)?${name}[\\s/>]`, 'i').test(xml);
const hrefIn = (xml: string | null) => { const h = xml == null ? null : inner(xml, 'href'); return h == null ? null : decode(h).trim(); };

/** A multistatus reply as its responses: each one's href and raw XML. */
export function responses(xml: string): { href: string; xml: string }[] {
  const out: { href: string; xml: string }[] = [];
  const re = /<(?:[\w-]+:)?response(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?response>/gi;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const href = hrefIn(m[1]);
    if (href) out.push({ href, xml: m[1] });
  }
  return out;
}

/** Unfolded iCalendar lines, so "UID:…" can be matched whatever the wrapping. */
const unfold = (ics: string) => ics.replace(/\r?\n[ \t]/g, '');
export const holdsUid = (ics: string, uid: string) => unfold(ics).split(/\r?\n/).some((l) => /^UID[:;]/i.test(l) && l.slice(l.indexOf(':') + 1).trim() === uid);

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export class CalDavError extends Error {
  note: string;
  constructor(note: string, detail: string) { super(detail); this.note = note; }
}

export interface Found { href: string; etag: string | null; ics: string }

export class CalDav {
  private cals: { at: number; list: string[] } | null = null;
  private readonly auth: string;
  private readonly base: string;
  private readonly fetchFn: typeof fetch;

  constructor(cfg: CalDavConfig, fetchFn: typeof fetch = fetch) {
    this.fetchFn = fetchFn;
    this.auth = `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}`;
    this.base = cfg.base ?? DAV_BASE;
  }

  private async req(method: string, url: string, body?: string, headers: Record<string, string> = {}): Promise<{ status: number; url: string; text: string; etag: string | null }> {
    let r: Response;
    try {
      r = await this.fetchFn(url, {
        method,
        headers: { authorization: this.auth, ...(body != null ? { 'content-type': method === 'PUT' ? 'text/calendar; charset=utf-8' : 'application/xml; charset=utf-8' } : {}), ...headers },
        body,
        redirect: 'follow',
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      throw new CalDavError('The calendar didn’t answer. Tap Try again.', `${method} failed: ${e instanceof Error ? e.message : e}`);
    }
    if (r.status === 401) throw new CalDavError('The calendar refused the board’s sign-in.', `${method} 401`);
    return { status: r.status, url: r.url || url, text: await r.text(), etag: r.headers.get('etag') };
  }

  private async propfind(url: string, depth: 0 | 1, props: string): Promise<{ url: string; text: string }> {
    const body = `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>`;
    const r = await this.req('PROPFIND', url, body, { depth: String(depth) });
    if (r.status !== 207) throw new CalDavError('The calendar didn’t answer. Tap Try again.', `PROPFIND ${r.status}`);
    return r;
  }

  /** Every calendar collection Eva can see that holds events, as absolute URLs. */
  async calendars(): Promise<string[]> {
    if (this.cals && Date.now() - this.cals.at < CALS_TTL) return this.cals.list;
    const me = await this.propfind(this.base, 0, '<d:current-user-principal/>');
    const principal = hrefIn(inner(me.text, 'current-user-principal'));
    if (!principal) throw new CalDavError('The calendar didn’t answer. Tap Try again.', 'no principal');
    const pUrl = new URL(principal, me.url).href;
    const p = await this.propfind(pUrl, 0, '<c:calendar-home-set/>');
    const home = hrefIn(inner(p.text, 'calendar-home-set'));
    if (!home) throw new CalDavError('The calendar didn’t answer. Tap Try again.', 'no calendar home');
    const hUrl = new URL(home, p.url).href;
    const h = await this.propfind(hUrl, 1, '<d:resourcetype/><c:supported-calendar-component-set/>');
    const list = responses(h.text)
      .filter((x) => { const rt = inner(x.xml, 'resourcetype'); return rt != null && has(rt, 'calendar'); })
      .filter((x) => { const s = inner(x.xml, 'supported-calendar-component-set'); return s == null || /name=["']VEVENT["']/i.test(s); })
      .map((x) => new URL(x.href, h.url).href);
    this.cals = { at: Date.now(), list };
    return list;
  }

  /** The resource holding event `uid`, looked for around `days` ("YYYY-MM-DD"), or null. */
  async find(uid: string, days: string[]): Promise<Found | null> {
    const cals = await this.calendars();
    // Phones name a resource after its UID, so try that first: one GET per calendar.
    for (const cal of cals) {
      const r = await this.req('GET', new URL(`${encodeURIComponent(uid)}.ics`, cal).href);
      if (r.status === 200 && holdsUid(r.text, uid)) return { href: r.url, etag: r.etag, ics: r.text };
    }
    const ms = days.map((d) => Date.parse(`${d}T00:00:00+09:00`)).filter(Number.isFinite);
    const start = stamp(Math.min(...ms) - DAY), end = stamp(Math.max(...ms) + 2 * DAY);
    const body = `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop>`
      + `<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${start}" end="${end}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
    for (const cal of cals) {
      const r = await this.req('REPORT', cal, body, { depth: '1' });
      if (r.status !== 207) continue;
      for (const x of responses(r.text)) {
        const data = inner(x.xml, 'calendar-data');
        if (!data) continue;
        const ics = decode(data);
        if (!holdsUid(ics, uid)) continue;
        const etag = inner(x.xml, 'getetag');
        return { href: new URL(x.href, r.url).href, etag: etag ? decode(etag).trim() : null, ics };
      }
    }
    return null;
  }

  /** Write a resource back. 'conflict' when it changed since it was read. */
  async put(f: Found, ics: string): Promise<'ok' | 'conflict'> {
    const r = await this.req('PUT', f.href, ics, f.etag ? { 'if-match': f.etag } : {});
    if (r.status === 412) return 'conflict';
    if (r.status === 403) throw new CalDavError('Eva can only view this calendar, not change it. Share it with her with View & Edit.', 'PUT 403');
    if (r.status < 200 || r.status >= 300) throw new CalDavError('The calendar didn’t take the change. Tap Try again.', `PUT ${r.status}`);
    return 'ok';
  }
}

export type WriteResult = { ok: true } | { ok: false; note: string; detail: string };

/**
 * Make the event named by `key` look like `to`. `days` are where it may be now
 * (its original day, the day it was last moved to, the new day). One retry
 * when someone else changed it between reading and writing.
 */
export async function writeEdit(dav: CalDav, key: string, to: EventFields, days: string[], now: () => Date = () => new Date()): Promise<WriteResult> {
  const { uid, occurrence } = splitKey(key);
  const where = [...days];
  if (occurrence != null) where.push(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(new Date(occurrence)));
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const f = await dav.find(uid, where);
      if (!f) return { ok: false, note: 'Couldn’t find this event on the calendar Eva can see.', detail: 'not found' };
      const ics = applyEdit(f.ics, key, to, now());
      if (ics === 'missing') return { ok: false, note: 'Couldn’t find this day of the event on the calendar.', detail: 'occurrence not found' };
      if (await dav.put(f, ics) === 'ok') return { ok: true };
    }
    return { ok: false, note: 'Someone changed this event at the same time. Tap Try again.', detail: 'conflict twice' };
  } catch (e) {
    if (e instanceof CalDavError) return { ok: false, note: e.note, detail: e.message };
    return { ok: false, note: 'The calendar didn’t take the change. Tap Try again.', detail: e instanceof Error ? e.message : String(e) };
  }
}
