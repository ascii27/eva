// The server: HTTP and WebSocket, nothing but wiring. Only the router on the same machine can reach it.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { readConfig, type Config } from './config.ts';
import { Conversation } from './conversation.ts';
import { Diary, purgeAll } from './diary.ts';
import { nameOf } from './names.ts';
import { TALK_MODEL } from './openai/prices.ts';
import { RealtimeSession, type SessionOptions } from './openai/session.ts';
import { JoinGuard, People, type Person } from './people.ts';
import { Spend } from './spend.ts';
import { summarise } from './summary.ts';
import { FishVoice } from './voice/fish.ts';
import { instructionsFor } from './who/instructions.ts';
import { readFromPhone } from './wire.ts';

const DAY = 86_400_000;
const MAX_BODY = 1024;
const MAX_MESSAGE = 16 * 1024;
const PING_MS = 20_000;

/** What the tests put in place of the real thing. */
export interface Stand {
  now?: () => number;
  connect?: SessionOptions['connect'];
  pingMs?: number;
}

export function startServer(config: Config, { now = Date.now, connect, pingMs = PING_MS }: Stand = {}): Promise<Server> {
  const build = String(Date.now());
  const people = new People(config.dataDir, now);
  const guard = new JoinGuard(now);
  const spend = new Spend(config.dataDir, now);
  const { fishKey, fishVoice, privateWords } = config;
  const voice = config.liveVoice ? new FishVoice({ key: fishKey!, voice: fishVoice!, privateWords, now }) : null;

  const purge = () => {
    try {
      console.log(`[diary] ${purgeAll(config.dataDir, now)} old turns gone`);
    } catch (e) {
      console.error('[diary] the purge failed:', nameOf(e));
    }
  };
  purge();
  const daily = setInterval(purge, DAY).unref();

  async function join(req: IncomingMessage, res: ServerResponse) {
    const address = addressOf(req);
    if (guard.closedTo(address)) return void res.writeHead(429).end();
    const joined = people.join(codeIn(await bodyOf(req)));
    if (!joined) {
      guard.wrong(address);
      return void res.writeHead(403).end();
    }
    console.log('[people] a phone joined');
    sendJson(res, joined);
  }

  const server = createServer((req, res) => {
    const what = `${req.method} ${req.url}`;
    if (what === 'GET /buddy/healthz') return sendJson(res, { ok: true, build });
    if (what === 'POST /buddy/join') {
      join(req, res).catch((e) => {
        console.error('[http] joining failed:', nameOf(e));
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      return;
    }
    res.writeHead(404).end();
  });
  server.on('close', () => clearInterval(daily));

  const talks = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  /** Each phone's own line, by its token. */
  const phones = new Map<string, WebSocket>();

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    if (req.url !== '/buddy/talk') return refuse(socket, '404 Not Found');
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
    const person = people.personOf(token);
    if (!person) return refuse(socket, '401 Unauthorized');
    talks.handleUpgrade(req, socket, head, (phone) => {
      phones.get(token)?.terminate();
      phones.set(token, phone);
      phone.on('close', () => {
        if (phones.get(token) === phone) phones.delete(token);
      });
      talk(phone, person, () => people.personOf(token) !== null);
    });
  });

  function talk(phone: WebSocket, person: Person, stillWelcome: () => boolean) {
    const who = person.id.slice(0, 6);
    const safetyId = createHash('sha256').update(config.idSalt + person.id).digest('hex');
    const diary = new Diary(config.dataDir, person.id, now);
    const conversation = new Conversation({
      person, diary, spend, now, voice,
      openSession: ({ seed, ...about }) =>
        new RealtimeSession({ key: config.openaiKey, model: TALK_MODEL, safetyId, instructions: instructionsFor({ ...about, style: person.style }), seed, connect }),
      summarise: (before, turns) => summarise(config.openaiKey, safetyId, before, turns),
      send: (m) => phone.send(JSON.stringify(m)),
      sendSound: (frame) => phone.send(frame),
    });
    let unanswered = 0;
    const pings = setInterval(() => {
      if (unanswered >= 2) return phone.terminate();
      if (!stillWelcome()) return phone.close(4001, 'revoked');
      unanswered++;
      phone.ping();
    }, pingMs);
    phone.on('pong', () => (unanswered = 0));
    phone.on('message', (raw, binary) => {
      const m = binary ? null : readFromPhone(String(raw));
      if (m) conversation.hear(m);
      else console.error(`[phone] ${who}: a message that makes no sense`);
    });
    phone.on('error', (e) => console.error(`[phone] ${who}: ${nameOf(e)}`));
    phone.on('close', (code) => {
      clearInterval(pings);
      conversation.hangUp();
      diary.close();
      console.log(`[phone] ${who} left (${code})`);
    });
    console.log(`[phone] ${who} is here`);
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, '127.0.0.1', () => resolve(server));
  });
}

function sendJson(res: ServerResponse, body: unknown): void {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
}

/** The router's word for who is calling. Only the last address was added by a machine of ours: the rest can be made up. */
function addressOf(req: IncomingMessage): string {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim();
  return forwarded || req.socket.remoteAddress || '';
}

/** Null if it is too long. */
async function bodyOf(req: IncomingMessage): Promise<string | null> {
  let body = '';
  for await (const chunk of req.setEncoding('utf8')) if (body.length <= MAX_BODY) body += chunk;
  return body.length <= MAX_BODY ? body : null;
}

function codeIn(body: string | null): string {
  try {
    const code = JSON.parse(body ?? '')?.code;
    return typeof code === 'string' ? code : '';
  } catch {
    return '';
  }
}

function refuse(socket: Duplex, status: string): void {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

if (import.meta.main) {
  // Node would print the message, which can hold what someone said. Where it happened is enough.
  process.on('uncaughtException', (e) => {
    const frames = e instanceof Error ? (e.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n') : '';
    console.error(`[buddy] stopped by ${nameOf(e)}\n${frames}`);
    process.exit(1);
  });
  const config = readConfig(process.env, (path) => readFileSync(path, 'utf8'));
  await startServer(config);
  console.log(`[buddy] listening on ${config.port}, live voice ${config.liveVoice ? 'on' : 'off'}`);
}
