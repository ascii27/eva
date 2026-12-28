// The server: HTTP and WebSocket, nothing but wiring. Only the router on the same machine can reach it.
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readConfig, type Config } from './config.ts';
import { purgeAll } from './diary.ts';
import { JoinGuard, People } from './people.ts';

const DAY = 86_400_000;
const MAX_BODY = 1024;

export function startServer(config: Config, now: () => number = Date.now): Promise<Server> {
  const build = String(Date.now());
  const people = new People(config.dataDir, now);
  const guard = new JoinGuard(now);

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

/** Never the message: it can contain what someone said. */
function nameOf(e: unknown): string {
  return e instanceof Error ? ((e as NodeJS.ErrnoException).code ?? e.name) : 'unknown';
}

if (import.meta.main) {
  const config = readConfig(process.env, (path) => readFileSync(path, 'utf8'));
  await startServer(config);
  console.log(`[buddy] listening on ${config.port}, live voice ${config.liveVoice ? 'on' : 'off'}`);
}
