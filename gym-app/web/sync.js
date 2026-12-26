// Keeps this copy of the log and the one on the PC the same. In the phone app a request goes through the
// Android shell; the page the PC itself serves talks to its own server.
'use strict';

/** The link when this page comes from the PC's own server: no address or token needed, nothing to remember. */
const pcPage = !bridge && location.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ? { url: '', token: '', at: null, seen: {} } : null;
const pcLink = () => pcPage || (bridge && db.pc);
const canSync = () => !!pcLink() && !loadProblem;

let running = null, again = false, syncTimer = 0, syncError = '', waiting = null;

/** Called two seconds after a change was stored. A change made during a run gets one more run. */
function syncSoon() { clearTimeout(syncTimer); syncTimer = canSync() ? setTimeout(() => { syncTimer = 0; if (running) again = true; else syncNow(); }, 2000) : 0; }
function syncNow() {
  if (running || !canSync()) return running || Promise.resolve();
  clearTimeout(syncTimer); syncTimer = 0;
  running = (async () => {
    let asked = false;
    do { again = false; if (await exchange() && !asked) again = asked = true; } while (again && !syncError);
  })().finally(() => { running = null; showSync(); refresh(); });
  showSync(); return running;
}

/** Every id this copy knows, live or deleted, with the time of its last change. */
const versions = d => ({ ...d.gone, ...Object.fromEntries([...(d.workouts || []), ...(d.routines || [])].map(x => [x.id, x.m])) });

/** One request: send what the PC has not seen, take in what is newer there. True when the PC turns out to miss something. */
async function exchange() {
  const pc = pcLink(), have = versions(db), unsent = x => pc.seen[x.id] !== x.m;
  if (!db.device) db.device = uid();
  const { status, text } = await post(pc, JSON.stringify({
    v: 1, device: db.device, name: deviceName(), kind: pcPage ? 'pc' : 'phone', have,
    workouts: db.workouts.filter(unsent), routines: db.routines.filter(unsent),
    gone: Object.fromEntries(Object.entries(db.gone).filter(([id, m]) => pc.seen[id] !== m)), prefs: prefsOf(db),
  }));
  if (pcLink() !== pc) { again = !!pcLink(); return false; }   // unlinked in the meantime, or linked to another address: that one gets its own run
  let r = null; try { r = JSON.parse(text); } catch (e) { r = null; }
  if (status !== 200 || !r || r.v !== 1) { syncError = explain(status, text, r); return false; }
  const got = merge(db, r), want = Array.isArray(r.want) ? r.want : [];
  pc.seen = { ...have, ...versions(r) }; for (const id of want) delete pc.seen[id];
  pc.at = Date.now(); syncError = '';
  if (got.changed.length || got.prefs) stale = true;
  if (bridge || stale) saveNow();
  return want.length > 0;
}

function post(pc, body) {
  if (pcPage) return fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(30000) }).then(async r => ({ status: r.status, text: await r.text() })).catch(() => ({ status: 0, text: '' }));
  return new Promise(done => {
    const id = uid(), timer = setTimeout(() => window.onSyncReply(id, 0, 'timeout'), 60000);
    waiting = { id, done: r => { clearTimeout(timer); waiting = null; done(r); } };
    try { bridge.sync(id, pc.url, pc.token, body); } catch (e) { window.onSyncReply(id, 0, 'other'); }
  });
}
window.onSyncReply = (id, status, text) => { if (waiting && waiting.id === id) waiting.done({ status: +status, text }); };
function deviceName() { try { return pcPage ? 'PC' : String(bridge.device()); } catch (e) { return 'Phone'; } }

function explain(status, text, r) {
  if (status === 0 && pcPage) return 'The server on this PC does not answer. Start it again; what you log here is sent then.';
  if (status === 0) return { offline: 'This phone has no connection, or your PC is off.', timeout: 'Your PC did not answer in time.', tls: 'The secure connection to your PC could not be made.',
    'refused-address': 'The link points to an address outside your own network, so it was not used. Link again.', 'too-large': 'The answer from your PC was too big.' }[text] || 'Your PC could not be reached.';
  if (status === 401) return 'Your PC no longer accepts this phone. Tap Unlink, then link it again.';
  if (!(r && r.detail) && [502, 503, 504].includes(status)) return 'Your PC is on, but Gym or Home is not running there. Start it, then sync again.';   // the answer of Tailscale, not ours
  return r && r.detail ? String(r.detail) : `The answer from ${pcPage ? 'the server' : 'your PC'} made no sense (${status}).`;
}

// ---------- linking a phone ----------
/** The code from the PC, or the whole link it is part of. Null when it is something else. */
function readCode(text) {
  try {
    const o = JSON.parse(atob(String(text).trim().split('#').pop().replace(/-/g, '+').replace(/_/g, '/')));
    const url = String(o.u).replace(/\/+$/, '');
    return /^https?:\/\/[^\s/]+/.test(url) && typeof o.k === 'string' && o.k ? { url, token: o.k, at: null, seen: {} } : null;
  } catch (e) { return null; }
}
const hostOf = url => url.replace(/^https?:\/\//, '');

/** What the PC page shows to link a phone: { link, code, qr, help }, or { error }. */
let pairing = null;
async function loadPairing(reset) {
  try {
    if (reset) { const r = await fetch('/api/pairing/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); if (!r.ok) throw 0; }
    const r = await fetch('/api/pairing'); if (!r.ok) throw 0; pairing = await r.json();
  } catch (e) { pairing = { error: true }; }
  if (topView()?.v === 'settings') render();
}

if (pcPage) {
  setInterval(() => { if (!document.hidden) syncNow(); }, 30000); window.addEventListener('focus', syncNow);
  // Two pages of the app on one PC share the browser's copy: put the other one's copy and this one together, or the next save here would drop what it holds.
  window.addEventListener('storage', e => { if (e.key !== 'gym' || !e.newValue || loadProblem || player || topView()?.v === 'workout') return; const mine = db; loadDb(); if (merge(db, { ...mine, prefs: prefsOf(mine) }).changed.length) { dirty = true; saveSoon(); } stale = true; refresh(); });
}
