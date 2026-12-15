import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { configFromEnv, createApp } from '../../server/index.mjs';

const envFile = new URL('./.env', import.meta.url);
const defaultMemory = fileURLToPath(new URL('./.runtime/memory.db', import.meta.url));
const minute = 60_000;

export function loadConfig(file = envFile) {
  // Read only our file: an inherited PORT, ACCESS_TOKEN, etc. must not silently win.
  const env = parseEnv(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if ((env.PROVIDER ?? 'ollama') !== 'ollama' || (env.OLLAMA_URL ?? 'http://127.0.0.1:11434') !== 'http://127.0.0.1:11434') {
    throw new Error('PC setup requires Ollama on 127.0.0.1:11434');
  }
  const config = configFromEnv({ ...env, MEMORY_DB: env.MEMORY_DB || defaultMemory });
  if (!/^[0-9a-f]{64}$/i.test(config.token)) throw new Error('ACCESS_TOKEN is required');
  if (config.origins.size === 0) throw new Error('ALLOWED_ORIGINS is required');
  return config;
}

export function createPcApp(config, fetcher = fetch, now = () => performance.now()) {
  if (config.host !== '127.0.0.1' || !/^[0-9a-f]{64}$/i.test(config.token)) throw new Error('Unsafe PC server configuration');
  const app = createApp(config, fetcher);
  const [handler] = app.listeners('request');
  const key = Buffer.from('Bearer ' + config.token);
  let requests = [];

  // Apply the same quota to every authorized request, not just model generation.
  // Leave unauthenticated traffic and CORS preflights to the game's auth/CORS handler
  // so an outsider cannot exhaust the private token's allowance.
  app.removeListener('request', handler);
  app.on('request', (req, res) => {
    const supplied = req.headers.authorization;
    const valid = typeof supplied === 'string' && /^Bearer [0-9a-f]{64}$/i.test(supplied)
      && timingSafeEqual(Buffer.from('Bearer ' + supplied.slice(7)), key);
    const origin = req.headers.origin;
    if (valid && req.method !== 'OPTIONS' && (!origin || config.origins.has(origin))) {
      const current = now();
      requests = requests.filter(time => current - time < minute);
      if (requests.length >= config.perMinute) {
        res.writeHead(429, {
          'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin', 'Connection': 'close',
          'Retry-After': String(Math.max(1, Math.ceil((minute - (current - requests[0])) / 1000))),
          ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
        });
        res.end('{"error":"TRY_AGAIN_LATER"}');
        return;
      }
      requests.push(current);
    }
    return handler(req, res);
  });
  return app;
}

export function healthUrl(config, publicUrl) {
  if (publicUrl === undefined) return new URL('/api/health', `http://127.0.0.1:${config.port}`);
  const url = new URL(publicUrl);
  if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.trycloudflare\.com$/i.test(url.hostname)
      || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Expected the HTTPS address of a Cloudflare Quick Tunnel');
  }
  return new URL('/api/health', url);
}

export async function probe(config, publicUrl, fetcher = fetch) {
  const url = healthUrl(config, publicUrl);
  const options = { redirect: 'error', signal: AbortSignal.timeout(6000), cache: 'no-store' };
  const denied = await fetcher(url, options);
  await denied.body?.cancel();
  if (denied.status !== 401) return false;
  const allowed = await fetcher(url, { ...options, signal: AbortSignal.timeout(6000),
    headers: { Authorization: 'Bearer ' + config.token } });
  if (!allowed.ok) { await allowed.body?.cancel(); return false; }
  return (await allowed.json()).ok === true;
}

async function main(args) {
  const config = loadConfig();
  if (args.length === 1 && args[0] === '--install-model') {
    // This value becomes one executable argument, never a PowerShell command.
    if (!/^[a-z0-9][a-z0-9_.-]*:[a-z0-9][a-z0-9_.-]*$/i.test(config.model)) throw new Error('A named Ollama model and tag are required');
    console.log(config.model);
    return;
  }
  if (args.length === 1 && args[0] === '--port') { console.log(config.port); return; }
  if (args[0] === '--probe' && args.length <= 2) {
    try { if (!await probe(config, args[1])) process.exitCode = 1; }
    catch { process.exitCode = 1; }
    return;
  }
  if (args.length) throw new Error('Unsupported arguments');
  const app = createPcApp(config);
  app.on('error', () => { console.error('Unable to bind local companion API.'); process.exitCode = 1; });
  app.listen(config.port, config.host, () => console.log('Local companion API ready.'));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    app.close(() => {});
    app.closeAllConnections();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(() => {
    // Deliberately never print request contents, secrets, or upstream error bodies.
    console.error('Unable to start PC server. Check tools/pc-server/.env and Node.js LTS.');
    process.exitCode = 1;
  });
}
