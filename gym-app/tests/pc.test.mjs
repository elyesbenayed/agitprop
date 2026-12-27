// The PC side: the real server and the real MCP connector, on throwaway data folders. Run: node tests/pc.test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { loadRules } from '../pc/core.mjs';
import { pairing, serveUrls } from '../pc/pairing.mjs';
import { qr, qrSvg } from '../pc/qr.mjs';

const APP = path.join(import.meta.dirname, '..'), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-pc-')), running = new Set();
after(() => { for (const p of running) p.kill('SIGKILL'); fs.rmSync(temp, { recursive: true, force: true }); });
const rules = loadRules(), DAY = 864e5, H = 36e5, day = (n = 0) => rules.isoDay(rules.midnight(Date.now()).getTime() + n * DAY + 12 * H);
let folders = 0; const folder = () => { const d = path.join(temp, 'data ' + ++folders); fs.mkdirSync(d); return d; };

/** Start the server and wait until it says where it is. With `fails`, wait for it to give up instead. */
async function start(dir = folder(), env = {}, fails) {
  const p = spawn(process.execPath, [path.join(APP, 'server.mjs')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', GYM_PUBLIC_URL: '', GYM_DATA: dir, ...env }, windowsHide: true }); running.add(p);
  let out = ''; const ended = new Promise(r => p.on('exit', r)).then(() => running.delete(p));
  const url = await new Promise((ok, no) => { p.stderr.on('data', d => { out += d; }); p.stdout.on('data', d => { out += d; const m = /http:\/\/[\d.:]+/.exec(out); if (m) ok(m[0]); }); ended.then(() => (fails ? ok('') : no(new Error(out)))); });
  const file = n => path.join(dir, n), text = n => (fs.existsSync(file(n)) ? fs.readFileSync(file(n), 'utf8') : '');
  /** A request with full control over the headers, answered as { status, data, headers }. */
  const ask = (method, at, body, headers = {}) => new Promise((ok, no) => {
    const r = http.request(url, { method, path: at, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers } }, res => {
      let raw = ''; res.setEncoding('utf8').on('data', c => { raw += c; }).on('end', () => { let data = raw; try { data = JSON.parse(raw); } catch {} ok({ status: res.statusCode, data, headers: res.headers }); });
    });
    r.on('error', no).end(typeof body === 'string' || body === undefined ? body : JSON.stringify(body));
  });
  return { url, port: url.split(':')[2], dir, text, file, ask, get out() { return out; }, get: async (at, h) => (await ask('GET', at, undefined, h)).data, post: (at, b, h) => ask('POST', at, b, h),
    rows: n => text(n).trim().split('\n').filter(Boolean).map(l => JSON.parse(l)), stop: async sig => { p.kill(sig || 'SIGTERM'); await ended; } };
}
const work = (id, ago, ex, sets, more) => { const s = Date.now() - ago * DAY - H; return { id, type: 'gym', name: 'Push', prog: 'gym-push', start: s, end: s + 45 * 60000, m: s, items: [{ ex, rest: 90, target: '', lo: 6, hi: 8, sets: sets.map(([kg, reps]) => ({ kg, reps, secs: null, done: true })) }], ...more }; };
const versions = l => Object.fromEntries(l.map(x => [x.id, x.m]));
const syncBody = more => ({ v: 1, device: 'd1', name: 'Test phone', kind: 'phone', have: {}, workouts: [], routines: [], gone: {}, prefs: { goal: 3, bar: 20, m: 0 }, ...more });
const bench = (...sets) => ({ ex: 'bench-press', sets: sets.map(([kg, reps]) => ({ kg, reps })) });
const refused = (r, status, code) => assert.deepEqual([r.status, r.data.error], [status, code], JSON.stringify(r.data));

test('sync: two devices, deletions, lost data', async () => {
  const s = await start(), a = work('a', 9, 'bench-press', [[60, 8], [60, 8]]), b = work('b', 1, 'bench-press', [[62.5, 8], [62.5, 8]]);
  assert.equal((await s.get('/api/summary')).syncedAt, null);
  let r = (await s.post('/api/sync', syncBody({ workouts: [a, b], have: versions([a, b]), prefs: { goal: 2, bar: 15, m: 5 } }))).data;
  assert.deepEqual([r.workouts, r.want, r.prefs], [[], [], { goal: 2, bar: 15, m: 5 }], 'nothing travels back');
  const at = (await s.get('/api/summary')).syncedAt; assert(Math.abs(at - Date.now()) < 5000);

  r = (await s.post('/api/sync', syncBody({ kind: 'pc', name: 'PC' }))).data;
  assert.deepEqual(r.workouts.map(w => w.id), ['a', 'b']); assert.equal((await s.get('/api/summary')).syncedAt, at, 'the PC page is not a phone');
  r = (await s.post('/api/sync', syncBody({ kind: 'pc', have: { ...versions([b]), a: a.m + 1 }, gone: { a: a.m + 1 } }))).data; assert.deepEqual([r.gone, r.want], [{}, []]);
  r = (await s.post('/api/sync', syncBody({ have: versions([a, b]) }))).data; assert.deepEqual([r.gone, r.workouts], [{ a: a.m + 1 }, []], 'the other device hears about it');
  assert.equal(s.rows('trash.jsonl')[0].item.items[0].sets[0].kg, 60, 'a full copy is kept'); assert.match(s.rows('journal.jsonl').at(-1).text, /session "Push" of \d{4}/);

  // a slower clock may not undo a newer change, and the same request twice changes nothing
  const before = s.text('log.json'), lines = s.text('journal.jsonl');
  await s.post('/api/sync', syncBody({ kind: 'pc', workouts: [{ ...b, name: 'Old', m: b.m - 1 }, a] })); assert.equal(s.text('log.json'), before); assert.equal(s.text('journal.jsonl'), lines);

  // the log is lost: the phone is asked for everything it has
  await s.stop(); fs.rmSync(s.file('log.json')); const t = await start(s.dir);
  r = (await t.post('/api/sync', syncBody({ have: { ...versions([b]), a: a.m + 1 } }))).data; assert.deepEqual(r.want.sort(), ['a', 'b']);
  refused(await t.post('/api/sync', syncBody({ v: 2 })), 400, 'bad-version'); await t.stop();
});

test('summary, history, exercises and programs', async () => {
  const dir = folder(), old = work('a', 9, 'bench-press', [[60, 8], [60, 8]]), now = work('b', 1, 'bench-press', [[62.5, 8], [62.5, 8]], { note: 'Felt good' });
  fs.writeFileSync(path.join(dir, 'log.json'), JSON.stringify({ v: 1, workouts: [old, now, work('c', 40, 'plank', [], { items: [{ ex: 'plank', sets: [{ secs: 45 }] }] })], settings: { goal: 1 } }));   // as saved by 1.0
  const s = await start(dir), sum = await s.get('/api/summary');
  assert.deepEqual([sum.app, sum.v, sum.sessions, sum.goal, sum.week.from], ['gym-or-home', 1, 3, 1, rules.isoDay(rules.weekStart(Date.now()))]);
  assert.deepEqual(sum.last, { id: 'b', name: 'Push', type: 'gym', day: rules.isoDay(now.start), minutes: 45, daysAgo: rules.daysSince(now.start) });
  assert.deepEqual(sum.records, [{ exercise: 'bench-press', name: 'Barbell Bench Press', text: '62.5 kg', was: '60 kg', day: rules.isoDay(now.start) }]);
  assert(['gym-pull', 'gym-legs'].includes(sum.next.id) && sum.next.why && sum.lazy.type === 'home' && sum.lazy.minutes > 0);
  assert.equal(sum.muscles.length, 6); assert.deepEqual(sum.recent.map(r => [r.id, r.sets, r.note]), [['b', 2, 'Felt good'], ['a', 2, ''], ['c', 1, '']]);

  assert.deepEqual((await s.get('/api/history')).sessions.map(x => [x.id, x.items[0].sets]), [['b', ['62.5 kg × 8', '62.5 kg × 8']], ['a', ['60 kg × 8', '60 kg × 8']]]);
  assert.deepEqual((await s.get('/api/history?days=100&exercise=plank')).sessions.map(x => x.items[0].sets), [['45 s']]);
  for (const d of ['0', '3651', '1.5', 'x']) refused(await s.ask('GET', '/api/history?days=' + d), 400, 'bad-days');
  const find = async q => (await s.get('/api/exercises?' + q)).exercises.map(e => e.id);
  assert((await find('q=PushUps&where=home')).includes('push-up')); assert.deepEqual(await find('q=zumba'), []); assert((await find('group=legs&q=dumbbell')).every(id => rules.ex(id).group === 'legs'));
  const e = await s.get('/api/exercise?id=bench-press'); assert.deepEqual([e.best, e.sessions.length, e.sessions[0].best, e.advice.kg], ['62.5 kg', 2, '62.5 kg', 65]); assert(e.steps.length && e.tips.length);
  for (const id of ['', 'nope', 'constructor', '__proto__', 'toString']) refused(await s.ask('GET', '/api/exercise?id=' + id), 404, 'unknown-exercise');
  const { programs } = await s.get('/api/programs'); assert(programs.some(p => p.type === 'home' && p.items[0].work) && programs.some(p => p.id === 'gym-push' && p.items[1].reps === 6) && programs.every(p => !p.mine && p.minutes > 0));
  await s.stop();
});

test('planned sessions', async () => {
  const s = await start(), items = [{ ex: 'bench-press', sets: 4, reps: 6, repsHi: 8 }, { ex: 'plank', secs: 40, rest: 30 }], good = { name: ' Short   push ', items, day: day(), blurb: 'You asked for something short.' };
  let r = await s.post('/api/plan', good); assert.equal(r.status, 200); const { plan, created } = r.data; assert(created);
  assert.deepEqual([plan.name, plan.today, plan.items], ['Short push', true, [{ ex: 'bench-press', name: 'Barbell Bench Press', sets: 4, reps: 6, repsHi: 8, rest: 90 }, { ex: 'plank', name: 'Plank', sets: 3, secs: 40, rest: 30 }]]);
  assert.deepEqual((await s.get('/api/summary')).planned, [{ id: plan.id, name: 'Short push', day: day(), exercises: 2, minutes: plan.minutes, today: true }]);
  r = await s.post('/api/plan', { ...good, id: plan.id, day: day(2), name: 'Later' }); assert.deepEqual([r.data.created, r.data.plan.id, r.data.plan.day], [false, plan.id, day(2)]);

  const wrong = async (code, more) => { const x = await s.post('/api/plan', { ...good, ...more }); refused(x, 400, code); return x.data.detail; };
  assert.match(await wrong('unknown-exercise', { items: [{ ex: 'bench pres', reps: 5 }] }), /"bench pres".*bench-press \(/);
  for (const ex of ['constructor', '__proto__', null, {}]) await wrong('unknown-exercise', { items: [{ ex, reps: 5 }] });
  for (const i of [[], 'x', [null], Array(21).fill(items[0])]) await wrong('bad-items', { items: i });
  for (const i of [{ sets: 0 }, { sets: 11 }, { sets: 2.5 }, { reps: 0 }, { reps: 101 }, { reps: '8' }, { reps: null }, { repsHi: 5 }, { rest: 601 }]) await wrong('bad-item', { items: [{ ...items[0], ...i }] });
  for (const secs of [4, 7201, undefined]) await wrong('bad-item', { items: [{ ex: 'plank', secs, reps: 5 }] });
  for (const d of [day(-1), '2027-02-30', '2027-13-01', 'tomorrow', 5]) await wrong('bad-day', { day: d });
  for (const name of ['', '  ', 'x'.repeat(41), 7]) await wrong('bad-name', { name });
  await wrong('bad-blurb', { blurb: 'x'.repeat(201) });

  // checking first writes nothing and refuses the same things
  const was = s.text('log.json'); assert.deepEqual((await s.post('/api/plan/check', good)).data, { ok: true, names: { 'bench-press': 'Barbell Bench Press', plank: 'Plank' } });
  refused(await s.post('/api/plan/check', { ...good, items: [{ ex: 'plank', reps: 5 }] }), 400, 'bad-item'); refused(await s.post('/api/plan/check', { ...good, day: '2027-02-31' }), 400, 'bad-day'); assert.equal(s.text('log.json'), was);

  // the owner's own routine is out of reach; a phone whose clock runs ahead does not make a plan impossible to cancel
  const ahead = Date.now() + 3 * DAY, own = { id: 'own', name: 'Mine', items: [{ ex: 'squat', sets: 3, reps: 5 }], m: 9 }, theirs = { ...own, id: 'p2', by: 'assistant', m: ahead };
  await s.post('/api/sync', syncBody({ routines: [own, theirs] }));
  refused(await s.post('/api/plan', { ...good, id: 'own' }), 409, 'not-yours'); refused(await s.post('/api/plan/cancel', { id: 'own' }), 409, 'not-yours'); refused(await s.post('/api/plan/cancel', { id: 'x' }), 404, 'unknown-plan');
  assert.equal((await s.post('/api/plan', { ...good, id: 'p2' })).status, 200); assert.equal((await s.post('/api/plan/cancel', { id: 'p2' })).status, 200);
  const r2 = (await s.post('/api/sync', syncBody({ have: { own: 9, p2: ahead } }))).data; assert(r2.gone.p2 > ahead); assert.deepEqual(r2.routines.map(x => x.id), [plan.id]);
  // once done, it is no longer planned and cannot be replaced
  assert.equal((await s.post('/api/session', { type: 'gym', program: plan.id, minutes: 30, items: [bench([60, 8])] })).data.session.name, 'Later');
  assert.deepEqual((await s.get('/api/summary')).planned, []); refused(await s.post('/api/plan', { ...good, id: plan.id }), 409, 'already-done');
  // a missed one is still named for three days
  await s.post('/api/sync', syncBody({ routines: [2, 4].map(n => ({ ...theirs, id: 'missed' + n, day: day(-n) })) })); assert.deepEqual((await s.get('/api/summary')).planned.map(p => [p.id, p.today]), [['missed2', false]]); await s.stop();
});

test('logging a session afterwards', async () => {
  const s = await start(), add = b => s.post('/api/session', b), start0 = day(-2) + 'T18:30';
  let r = await add({ type: 'gym', name: 'Bench day', start: start0, minutes: 50, note: 'At a friend\'s', items: [bench([60, 8], [60, 7])] });
  assert.deepEqual({ ...r.data.session, id: 0 }, { id: 0, name: 'Bench day', type: 'gym', day: day(-2), time: '18:30', minutes: 50, note: 'At a friend\'s', items: [{ exercise: 'bench-press', name: 'Barbell Bench Press', sets: ['60 kg × 8', '60 kg × 7'] }] });
  refused(await add({ type: 'gym', name: 'Bench day', start: start0, minutes: 50, items: [bench([60, 8])] }), 409, 'already-logged');
  r = await add({ type: 'home', program: 'home-abs', minutes: 9 }); assert.deepEqual([r.data.session.name, r.data.session.day, r.data.session.items.length, r.data.session.items[0].sets], ['Abs', rules.isoDay(Date.now() - 9 * 60000), 5, ['40 s', '40 s', '40 s']]);
  assert.equal((await add({ type: 'gym', start: day(-3), minutes: 5, items: [bench([null, 5])] })).data.session.time, '12:00');
  for (const [code, b] of [['bad-type', { type: 'swim' }], ['bad-type', { type: 'gym', program: 'home-abs' }], ['bad-minutes', { minutes: 0 }], ['nothing-done', { items: undefined }], ['nothing-done', { items: [], program: 'gym-push' }], ['unknown-program', { program: '__proto__' }],
    ['bad-start', { start: Date.now() + H }], ['bad-start', { start: Date.now() - 401 * DAY }], ['bad-start', { start: 'yesterday' }], ['bad-start', { start: Date.now() - 6e5 }], ['unknown-exercise', { items: [{ ex: 'x', sets: [{ reps: 1 }] }] }], ['bad-item', { items: [bench([-1, 5])] }], ['bad-item', { items: [bench([60, null])] }],
    ['bad-item', { items: [{ ex: 'plank', sets: [{ reps: 5 }] }] }], ['bad-sets', { items: [{ ex: 'plank' }] }], ['bad-note', { note: 'x'.repeat(501) }]]) refused(await add({ type: 'gym', minutes: 30, items: [bench([60, 5])], ...b }), 400, code);
  assert.equal((await s.get('/api/summary')).sessions, 3); await s.stop();
});

test('the usual port is one that fetch and browsers accept', async () => {
  for (const f of ['server.mjs', 'mcp/gym-mcp.mjs']) { const port = /(?:PORT \|\| |127\.0\.0\.1:)(\d+)/.exec(fs.readFileSync(path.join(APP, f), 'utf8'))[1]; assert.equal(port, '4192', f); }
  await fetch('http://127.0.0.1:4192/').catch(e => assert.notEqual(e.cause?.message, 'bad port'));   // 4190 is on their list of refused ports
});

test('who may ask', async () => {
  const s = await start(folder(), { GYM_PUBLIC_URL: 'https://gym.example/' }), token = JSON.parse(s.text('access.json')).token, host = h => ({ Host: h }), sum = '/api/summary';
  if (process.platform !== 'win32') assert.equal(fs.statSync(s.file('access.json')).mode & 0o77, 0);
  for (const h of ['evil.example', 'localhost.evil.example', '10.0.0.1.evil.example', 'evilts.net', '8.8.8.8', 'localhost@evil.example']) for (const at of ['/', sum, '/api/ping', '/link']) refused(await s.ask('GET', at, undefined, { ...host(h), 'X-Token': token }), 403, 'unknown-host');
  for (const h of ['pc.tail1.ts.net:6443', '192.168.1.5:4192', '100.100.1.2', 'gym.example', 'localhost', 'localhost:1']) {
    refused(await s.ask('GET', sum, undefined, host(h)), 401, 'bad-token'); refused(await s.ask('GET', sum, undefined, { ...host(h), 'X-Token': token + 'x' }), 401, 'bad-token');
    assert.equal((await s.ask('GET', sum, undefined, { ...host(h), 'X-Token': token })).status, 200); assert.equal((await s.ask('GET', '/api/ping', undefined, host(h))).status, 200);
    for (const [m, at] of [['GET', '/api/pairing'], ['POST', '/api/pairing/reset']]) refused(await s.ask(m, at, m === 'POST' ? {} : undefined, { ...host(h), 'X-Token': token }), 403, 'local-only');
    const r = await s.ask('GET', '/', undefined, host(h)); assert.deepEqual([r.status, r.headers.location], [302, '/link']);
  }
  // someone on the tailnet who claims to be this PC: the proxy's own headers give them away
  refused(await s.ask('GET', '/api/pairing', undefined, { ...host('localhost:' + s.port), 'X-Forwarded-For': '100.64.0.9' }), 401, 'bad-token');
  // a web page on this PC
  for (const Origin of ['https://evil.example', 'null', 'http://localhost:1', `http://localhost:${s.port}.evil.example`]) refused(await s.post('/api/session', {}, { Origin }), 403, 'foreign-origin');
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'application/jsonp', '']) refused(await s.post('/api/session', '{}', { 'Content-Type': type }), 415, 'not-json');
  refused(await s.post('/api/session', {}, { Origin: s.url }), 400, 'bad-type');
  for (const b of ['', '{', '[]', 'null', '5']) refused(await s.post('/api/plan', b), 400, 'bad-json');
  refused(await s.ask('POST', sum, {}), 405, 'wrong-method'); refused(await s.ask('GET', '/api/plan'), 405, 'wrong-method'); refused(await s.ask('GET', '/api/nope'), 404, 'not-found');

  const p = await s.get('/api/pairing'), code = JSON.parse(Buffer.from(p.code, 'base64url')); assert.deepEqual([code, p.link, p.links[0].how], [{ u: 'https://gym.example', k: token }, 'https://gym.example/link#' + p.code, 'set']); assert.match(p.qr, /^<svg /);
  const q = (await s.post('/api/pairing/reset', {})).data; assert.notEqual(q.code, p.code); refused(await s.ask('GET', sum, undefined, { ...host('gym.example'), 'X-Token': token }), 401, 'bad-token');
  const fresh = JSON.parse(s.text('access.json')).token; assert.equal((await s.ask('GET', sum, undefined, { ...host('gym.example'), 'X-Token': fresh })).status, 200);
  assert(!s.out.includes(token) && !s.out.includes(fresh) && !s.text('journal.jsonl').includes(token)); await s.stop();
});

test('only the app\'s own files are served', async () => {
  const s = await start();
  for (const at of ['/', '/index.html', '/store.js', '/fonts/archivo.woff2', '/img/bench-press-start.webp', '/link']) { const r = await s.ask('GET', at); assert.equal(r.status, 200, at); assert.match(r.headers['content-security-policy'], /default-src 'self'.*frame-ancestors 'self'/); assert.equal(r.headers['x-content-type-options'], 'nosniff'); }
  for (const at of ['/../server.mjs', '/..%2fserver.mjs', '/%2e%2e/data/access.json', '/..%5c..%5cdata%5caccess.json', '/..\\server.mjs', '/store.js::$DATA', '/store.js%00.css', '/store.js.', '/C:/Windows/win.ini', '//etc/passwd', '/img', '/img/', '/%', '/data/access.json', '/con.js', '/__proto__']) assert.equal((await s.ask('GET', at)).status, 404, at);
  refused(await s.ask('GET', '//['), 400, 'bad-address'); const page = await s.get('/link'); assert(page.includes('intent://link#Intent;scheme=gymorhome;package=com.gymorhome.app;S.code=')); await s.stop();
});

test('hostile and huge bodies', async () => {
  const s = await start(), evil = '{"id":"__proto__","name":"x","start":1,"items":[],"m":5}';
  const r = await s.post('/api/sync', `{"v":1,"kind":"phone","name":"a\\nb","have":{"__proto__":9,"constructor":9},"workouts":[${evil},{"id":"constructor","start":1,"items":[],"m":5},null,7,{"id":"ok","start":1000,"end":2000,"m":3,"items":[{"ex":"constructor","sets":[{"reps":5,"kg":5}]}]}],"routines":{},"gone":{"__proto__":9,"x":"y"},"prefs":{"__proto__":{"goal":7},"goal":99,"m":4}}`);
  assert.equal(r.status, 200); const db = JSON.parse(s.text('log.json')); assert.deepEqual([db.workouts.map(w => w.id), db.gone, db.settings.goal], [['ok'], {}, 7]); assert.equal((await s.get('/api/summary')).sessions, 1);
  assert.equal((await s.post('/api/sync', syncBody({ workouts: 'x', routines: 5, gone: [1], have: null, prefs: 'x' }))).status, 200);
  const big = 'x'.repeat(20 * 1024 * 1024 + 1); refused(await s.post('/api/plan', big), 413, 'too-large'); refused(await s.post('/api/plan', big, { 'Transfer-Encoding': 'chunked' }), 413, 'too-large');
  assert.equal((await s.get('/api/ping')).v, 1); await s.stop();
});

test('the log file survives', async () => {
  const s = await start(), one = i => ({ type: 'gym', name: 'S' + i, minutes: 5, items: [bench([60, 5])] });
  await Promise.all(Array.from({ length: 40 }, (_, i) => s.post('/api/session', one(i)))); assert.equal((await s.get('/api/summary')).sessions, 40); assert.equal(s.rows('journal.jsonl').length, 40);
  // a second server on the same folder, then on the same port
  const other = await start(s.dir, {}, true); assert.match(other.out, /already using/); const third = await start(folder(), { PORT: s.port }, true); assert.match(third.out, /already in use/);
  // killed in the middle of writing
  const busy = Array.from({ length: 60 }, (_, i) => s.post('/api/session', one(100 + i)).then(r => r.status === 200, () => false)); await busy[10]; await s.stop('SIGKILL');
  const saved = (await Promise.all(busy)).filter(Boolean).length; fs.writeFileSync(s.file('log.json.tmp'), '{"v":1,"wor');
  const t = await start(s.dir), n = (await t.get('/api/summary')).sessions; assert(n >= 40 + saved, `${n} sessions, ${saved} confirmed`);

  // a damaged file is never written over, and works again as soon as it is repaired
  const whole = t.text('log.json'); fs.writeFileSync(t.file('log.json'), whole.slice(0, 500));
  for (const r of [await t.ask('GET', '/api/summary'), await t.post('/api/session', one(1)), await t.post('/api/sync', syncBody())]) { refused(r, 503, 'log-unreadable'); assert(r.data.detail.includes(t.file('log.json'))); }
  assert.equal(t.text('log.json'), whole.slice(0, 500)); fs.writeFileSync(t.file('log.json'), whole); assert.equal((await t.get('/api/summary')).sessions, n);
  await t.stop(); fs.writeFileSync(t.file('log.json'), ''); const u = await start(s.dir); refused(await u.post('/api/session', one(1)), 503, 'log-unreadable'); assert.equal(u.text('log.json'), '');
  // when nothing can be written, nothing is said to be saved
  fs.rmSync(u.file('log.json')); fs.rmSync(u.file('log.json.tmp'), { force: true }); fs.mkdirSync(u.file('log.json.tmp')); refused(await u.post('/api/session', one(1)), 500, 'could-not-save'); assert.equal((await u.get('/api/summary')).sessions, 0); await u.stop();
});

test('addresses for the phone, and the QR code', async () => {
  const web = (at, to) => ({ TCP: { [at.split(':')[1]]: { HTTPS: true } }, Web: { [at]: { Handlers: { '/': { Proxy: to } } } } });
  assert.deepEqual(serveUrls(web('pc.t.ts.net:6443', 'http://127.0.0.1:4192'), 4192), ['https://pc.t.ts.net:6443']); assert.deepEqual(serveUrls({ Foreground: { x: web('pc.t.ts.net:443', 'localhost:4192') } }, 4192), ['https://pc.t.ts.net']);
  assert.deepEqual(serveUrls(web('pc.t.ts.net:6443', 'http://127.0.0.1:41920'), 4192), []); assert.deepEqual(serveUrls({}, 4192), []);
  const real = os.networkInterfaces, ip = address => ({ address, family: 'IPv4', internal: false }); os.networkInterfaces = () => ({ 'vEthernet (WSL)': [ip('172.20.0.1')], WiFi: [ip('192.168.1.7')], Tailscale: [ip('100.101.1.2')], Public: [ip('8.8.4.4')] });
  try {
    const ask = async host => (await pairing({ host, port: 1, publicUrl: '', token: 't' })).links.filter(l => l.how !== 'tailscale-serve').map(l => l.url);
    assert.deepEqual(await ask('127.0.0.1'), []); assert.deepEqual(await ask('0.0.0.0'), ['http://100.101.1.2:1', 'http://192.168.1.7:1', 'http://172.20.0.1:1']); assert.deepEqual(await ask('192.168.1.7'), ['http://192.168.1.7:1']);
  } finally { os.networkInterfaces = real; }
  // these pictures were compared bit for bit with another encoder and read back by a decoder; see that they stay the same
  const print = n => { const m = qr('0123456789abcdefghijklmnopqrstuvwxyz'.repeat(12).slice(0, n)); return m.length + ' ' + crypto.createHash('sha256').update(m.flat().join('')).digest('hex').slice(0, 16); };
  assert.deepEqual([1, 14, 106, 122, 180, 213, 214, 412].map(print), ['21 4ff229fe7cc87c43', '21 28a120473654230b', '41 814637e2a3fb312c', '45 b3911ba87b99d72e',
    '53 2cd3480441d27cba', '57 bdbf6aab347195c9', '61 053991155a9bf478', '77 05c09cedbc235e56']); assert.equal(qr('x'.repeat(413)), null); assert.equal(qrSvg('x'.repeat(413)), null);
});

test('MCP connector', async () => {
  const s = await start(), connect = url => {
    const p = spawn(process.execPath, [path.join(APP, 'mcp/gym-mcp.mjs')], { env: { ...process.env, GYM_URL: url }, windowsHide: true }); running.add(p); p.on('exit', () => running.delete(p));
    let rest = '', id = 0; const waiting = new Map(), odd = [];
    p.stdout.setEncoding('utf8').on('data', d => { const l = (rest + d).split('\n'); rest = l.pop(); for (const x of l) { const m = JSON.parse(x); (waiting.get(m.id) || (y => odd.push(y)))(m); } });
    const rpc = (method, params) => new Promise(r => { waiting.set(++id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
    return { p, rpc, odd, tool: async (name, args) => { const { result } = await rpc('tools/call', { name, arguments: args }); return { text: result.content[0].text, bad: !!result.isError }; } };
  };
  const c = connect(s.url), hello = (await c.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result; assert.equal(hello.protocolVersion, '2024-11-05');
  c.p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n\nnot json\n');
  const { tools } = (await c.rpc('tools/list')).result, source = fs.readFileSync(path.join(APP, 'mcp/gym-mcp.mjs'), 'utf8');
  assert.deepEqual([...source.matchAll(/(?:^|\{)\s*name:\s*'([a-z][a-z0-9_]*)'\s*,/gm)].map(m => m[1]), tools.map(t => t.name)); assert.equal(tools.length, 8); assert(tools.every(t => t.description.length > 60 && t.inputSchema.type === 'object'));
  assert.deepEqual(c.odd.map(m => m.error.code), [-32700]); assert.equal((await c.rpc('nope')).error.code, -32601); assert.equal((await c.rpc('tools/call', { name: 'nope' })).error.code, -32602);

  assert.match((await c.tool('find_exercises', { query: 'row', where: 'gym' })).text, /^- .*barbell-row: /m); assert.match((await c.tool('list_programs', { type: 'home' })).text, /Abs \[home-abs\]: home, about \d+ min, 3 rounds/);
  let r = await c.tool('plan_session', { name: 'Pull', items: [{ ex: 'barbell-rows', sets: 3, reps: 8 }] }); assert(r.bad); assert.match(r.text, /"barbell-rows".*Closest ids: barbell-row \(/);
  r = await c.tool('plan_session', { name: 'Pull\u2028é', day: day(), items: [{ ex: 'barbell-row', sets: 3, reps: 8, repsHi: 10 }] }); assert(!r.bad, r.text); const id = /plan id (\w+)/.exec(r.text)[1];
  r = await c.tool('training_summary'); assert(r.text.includes(id) && r.text.includes('(today)') && r.text.includes('0 of 3 sessions'), r.text);
  assert(!(await c.tool('cancel_plan', { id })).bad); assert((await c.tool('cancel_plan', { id })).bad);
  r = await c.tool('log_session', { type: 'gym', minutes: 40, start: day(-1), items: [bench([60, 8], [60, 8])], note: 'Quick' }); assert.match(r.text, /Barbell Bench Press \[bench-press\]: 60 kg × 8, 60 kg × 8\n {2}Note: Quick/);
  assert.match((await c.tool('training_history', { days: 7 })).text, /1 session in the last 7 days/); assert.match((await c.tool('exercise_progress', { exercise: 'bench-press' })).text, /Best so far: 60 kg/);

  await s.stop(); r = await c.tool('training_summary'); assert(r.bad); assert.match(r.text, /not running/); c.p.stdin.end();
  // the server vanishes after it was asked to write something
  const cut = http.createServer(q => q.socket.destroy()); await new Promise(ok => cut.listen(0, '127.0.0.1', ok));
  const d = connect(`http://127.0.0.1:${cut.address().port}`); r = await d.tool('plan_session', { name: 'x', items: [] }); assert(r.bad); assert.match(r.text, /unknown whether this was saved/); assert(!(await d.tool('training_summary')).text.includes('unknown')); d.p.stdin.end(); cut.close();
});
