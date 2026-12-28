// The server: HTTP and WebSocket, nothing but wiring. Only the router on the same machine can reach it.
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { readConfig, type Config } from './config.ts';

export function startServer(config: Config): Promise<Server> {
  const build = String(Date.now());
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/buddy/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, build }));
      return;
    }
    res.writeHead(404).end();
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, '127.0.0.1', () => resolve(server));
  });
}

if (import.meta.main) {
  const config = readConfig(process.env, (path) => readFileSync(path, 'utf8'));
  await startServer(config);
  console.log(`[buddy] listening on ${config.port}, live voice ${config.liveVoice ? 'on' : 'off'}`);
}
