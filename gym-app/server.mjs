// Gym or Home on the PC: keeps the training log, serves the app, and syncs with the phone. Run: node server.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { VERSION, createApi } from './pc/api.mjs';
import { APP, WEB, loadRules, refuse } from './pc/core.mjs';
import { linkPage, linkScriptHash } from './pc/link.mjs';
import { openLog } from './pc/log.mjs';
import { isPrivate, openAccess, pairing } from './pc/pairing.mjs';

const PORT = Number(process.env.PORT || 4192), HOST = process.env.HOST || '127.0.0.1', DATA = path.resolve(process.env.GYM_DATA || path.join(APP, 'data'));
const MAX_BODY = 20 * 1024 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };

const stop = why => { console.error(why); process.exit(1); };
const rules = loadRules();
const publicUrl = (process.env.GYM_PUBLIC_URL || '').replace(/\/+$/, '');
if (publicUrl && !/^https?:\/\/[^/?#@]+$/.test(publicUrl)) stop('GYM_PUBLIC_URL must look like https://name.example');
const publicHost = publicUrl && new URL(publicUrl).hostname;
const log = await openLog(DATA, rules).catch(e => stop(e.message)), access = await openAccess(DATA).catch(e => stop(e.message)), api = createApi(rules, log);

// The only files that can be served, so no address can reach anything else. New files are seen after a restart, like new rules.
const files = new Map(fs.readdirSync(WEB, { recursive: true, withFileTypes: true }).filter(f => f.isFile() && TYPES[path.extname(f.name)])
  .map(f => path.join(f.parentPath, f.name)).map(f => ['/' + path.relative(WEB, f).split(path.sep).join('/'), f]));
files.set('/', files.get('/index.html'));

const routes = {
  'GET /api/summary': api.summary, 'GET /api/history': api.history, 'GET /api/exercises': api.exercises, 'GET /api/exercise': api.exercise, 'GET /api/programs': api.programs,
  'POST /api/plan': api.savePlan, 'POST /api/plan/check': b => { api.checkPlan(b); return { ok: true }; }, 'POST /api/plan/cancel': api.cancelPlan, 'POST /api/session': api.logSession, 'POST /api/sync': api.sync,
};
const pair = () => pairing({ host: HOST, port: server.address().port, publicUrl, token: access.token });
const localRoutes = { 'GET /api/pairing': pair, 'POST /api/pairing/reset': async () => { await access.reset(); return pair(); } };

/**
 * Who is asking: 'local' (this PC, no token needed), 'remote', or '' for a name that is not ours. That last one is how a
 * web page would reach us through a domain of its own pointed at this PC. A proxy such as `tailscale serve` also
 * connects from this PC, but adds its own headers.
 */
function origin(req) {
  const host = (req.headers.host || '').toLowerCase(), name = host.replace(/:\d+$/, ''), loopback = ['localhost', '127.0.0.1', '[::1]'].includes(name);
  if (!loopback && !isPrivate(name) && name !== publicHost) return '';
  const near = /^(127\.|::1$|::ffff:127\.)/.test(req.socket.remoteAddress || ''), forwarded = Object.keys(req.headers).some(h => /^(x-forwarded-|forwarded$|tailscale-)/.test(h));
  return near && !forwarded && loopback && host === `${name}:${server.address().port}` ? 'local' : 'remote';
}

async function readBody(req) {
  const own = req.headers.origin;
  if (own !== undefined && own.replace(/^https?:\/\//, '') !== req.headers.host) refuse(403, 'foreign-origin', 'Another web page may not change your log.');
  if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) refuse(415, 'not-json', 'Send the body as application/json.');
  let chunks = [], size = Number(req.headers['content-length']) || 0;
  if (size <= MAX_BODY) { size = 0; for await (const c of req) { size += c.length; if (size > MAX_BODY) chunks = []; else chunks.push(c); } }   // read to the end, or the sender never sees the answer
  if (size > MAX_BODY) refuse(413, 'too-large', 'The body is larger than 20 MB.');
  let body = null; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* answered below */ }
  if (!body || typeof body !== 'object' || Array.isArray(body)) refuse(400, 'bad-json', 'The body must be a JSON object.');
  return body;
}

const policy = script => `default-src 'self'; script-src 'self' ${script}; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self' http://127.0.0.1:* http://localhost:*`;
function send(res, status, type, body, more) {
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': policy(''), ...more });
  res.end(body);
}
const sendJson = (res, status, data) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(data));

async function answer(req, res) {
  const from = origin(req); if (!from) refuse(403, 'unknown-host', 'This server does not answer under that name.');
  let url; try { url = new URL(req.url, 'http://here'); } catch { refuse(400, 'bad-address', 'That address cannot be read.'); }
  const at = url.pathname, method = req.method === 'HEAD' ? 'GET' : req.method, key = `${method} ${at}`;
  if (key === 'GET /api/ping') return sendJson(res, 200, { app: 'gym-or-home', v: 1 });
  if (at.startsWith('/api/')) {
    if (from !== 'local' && !access.accepts(req.headers['x-token'] || '')) refuse(401, 'bad-token', 'This device is not linked, or no longer. Link it again.');
    if (localRoutes[key] && from !== 'local') refuse(403, 'local-only', 'Only available on the PC itself.');
    const work = routes[key] || localRoutes[key];
    if (!work && Object.keys({ ...routes, ...localRoutes }).some(k => k.endsWith(' ' + at))) refuse(405, 'wrong-method', 'Not with this method.');
    if (!work) refuse(404, 'not-found', 'There is nothing at this address.');
    if (routes[key]) log.refresh();
    return sendJson(res, 200, await work(method === 'POST' ? await readBody(req) : url.searchParams));
  }
  if (method !== 'GET') refuse(405, 'wrong-method', 'Not with this method.');
  if (at === '/link') return send(res, 200, TYPES['.html'], linkPage, { 'Content-Security-Policy': policy(linkScriptHash) });
  const file = files.get(at); if (!file) refuse(404, 'not-found', 'There is nothing at this address.');
  if (from !== 'local' && file === files.get('/')) return send(res, 302, TYPES['.txt'], '', { Location: '/link' });
  const type = TYPES[path.extname(file)];
  send(res, 200, type, await fs.promises.readFile(file), { 'Cache-Control': /^(image|font)/.test(type) ? 'max-age=86400' : 'no-cache' });
}

const server = http.createServer((req, res) => answer(req, res).catch(e => {
  if (!e.status && !req.destroyed) console.error('Unexpected error:', e.stack);
  if (!res.headersSent) sendJson(res, e.status || 500, { error: e.code && e.status ? e.code : 'server-error', detail: e.status ? e.message : 'Something went wrong. The server window says what.' });
}));
server.on('error', e => stop(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is Gym or Home already running?` : e.message));
server.listen(PORT, HOST, () => console.log(`Gym or Home ${VERSION} is running at http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${server.address().port}\nTraining log: ${log.file}`));
// let a write in progress finish
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await log.idle(); process.exit(0); });
