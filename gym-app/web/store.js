// Data model, persistence and the calculations that do not touch the page.
'use strict';

const EX = Object.assign(Object.create(null), Object.fromEntries(EXERCISES.map(e => [e.id, e])));   // no prototype: an id like "constructor" is simply unknown
const MISSING = { name: 'Removed exercise', where: 'gym', group: 'core', track: 'r', equip: '', muscles: [], also: [], steps: [], tips: [], img: [], about: '' };
const ex = id => EX[id] || { id, ...MISSING };

const DEFAULTS = { bar: 20, goal: 3, sound: true, awake: true };
const emptyDb = () => ({ v: 1, workouts: [], routines: [], gone: {}, active: null, rest: null, guided: null, mode: 'gym', settings: { ...DEFAULTS }, device: '', pc: null });

const bridge = window.Native || null;
let db = emptyDb();
let loadProblem = '';   // raw text of a save file we could not read
let saveTimer = 0;
let dirty = false;      // something was stamped since the last save, so there is news for the PC

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clone = o => JSON.parse(JSON.stringify(o));
/** Mark something as changed just now. Every stored workout and routine needs this when it changes: the newest copy wins a sync. */
const stamp = o => { o.m = Math.max(Date.now(), (o.m || 0) + 1); dirty = true; return o; };
/** The plan has its own time, so a new weekly goal on one device cannot undo a new plan made on the other. */
const stampPlan = () => { db.settings.meAt = stamp(db.settings).m; };
const badId = id => !id || id.length > 100 || ['__proto__', 'constructor', 'prototype'].includes(id);
const isDay = d => { const [y, m, n] = /^\d{4}-\d\d-\d\d$/.test(d) ? d.split('-').map(Number) : [], t = new Date(y, m - 1, n); return t.getMonth() === m - 1 && t.getDate() === n; };

/** Turn anything read from disk or a backup into a safe db, or null if it is not one of ours. */
function sanitize(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.workouts)) return null;
  const num = v => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : null);
  const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const id = v => { const t = v == null ? '' : String(v); return badId(t) ? uid() : t; };
  const items = list => (Array.isArray(list) ? list : []).filter(i => i && typeof i.ex === 'string').map(i => ({
    ex: i.ex, rest: num(i.rest) ?? 90, target: typeof i.target === 'string' ? i.target : '', ...(num(i.lo) ? { lo: i.lo, hi: num(i.hi) || i.lo } : {}),
    sets: (Array.isArray(i.sets) ? i.sets : []).filter(Boolean).map(s => ({ kg: num(s.kg), reps: num(s.reps), secs: num(s.secs), done: !!s.done })),
  }));
  const workout = w => ({ id: id(w.id), type: w.type === 'home' ? 'home' : 'gym', name: String(w.name || 'Workout'),
    prog: w.prog ? String(w.prog) : '', start: num(w.start), end: num(w.end), items: items(w.items), m: num(w.m) || num(w.end) || num(w.start) || 0, ...(text(w.note, 500) ? { note: text(w.note, 500) } : {}), ...(['easy', 'right', 'hard'].includes(w.felt) ? { felt: w.felt } : {}), ...(num(w.last) ? { last: w.last } : {}), ...(w.editing ? { editing: String(w.editing) } : {}) });
  const d = emptyDb();
  d.workouts = o.workouts.filter(w => w && num(w.start)).map(workout).sort((a, b) => a.start - b.start);
  d.routines = (Array.isArray(o.routines) ? o.routines : []).filter(r => r && Array.isArray(r.items)).map(r => ({
    id: id(r.id), name: String(r.name || 'My routine'), blurb: text(r.blurb, 200), m: num(r.m) || 1, ...(r.by === 'assistant' ? { by: r.by } : {}), ...(isDay(r.day) ? { day: r.day } : {}),
    items: r.items.filter(i => i && typeof i.ex === 'string').map(i => ({ ex: i.ex, sets: num(i.sets) || 3, reps: num(i.reps), repsHi: num(i.repsHi), secs: num(i.secs), rest: num(i.rest) ?? 90 })),
  }));
  for (const [k, m] of Object.entries(o.gone && typeof o.gone === 'object' ? o.gone : {})) if (!badId(k) && num(m)) d.gone[k] = m;
  for (const list of ['workouts', 'routines']) d[list] = [...new Map(d[list].map(x => [x.id, x])).values()].filter(x => !(d.gone[x.id] >= x.m) || (delete d.gone[x.id], true));
  if (o.active && num(o.active.start)) d.active = workout(o.active);
  if (o.guided && typeof o.guided.prog === 'string') d.guided = { prog: o.guided.prog, rounds: num(o.guided.rounds) || 1, idx: num(o.guided.idx) || 0, start: num(o.guided.start) || Date.now(), done: o.guided.done && typeof o.guided.done === 'object' ? o.guided.done : {} };
  if (d.active && o.rest && num(o.rest.end) && num(o.rest.total)) d.rest = { end: o.rest.end, total: o.rest.total, note: String(o.rest.note || '') };
  d.mode = o.mode === 'home' ? 'home' : 'gym';
  const s = o.settings && typeof o.settings === 'object' ? o.settings : {};
  d.settings = { bar: num(s.bar) ?? 20, goal: Math.min(7, Math.max(1, num(s.goal) || 3)), sound: s.sound !== false, awake: s.awake !== false, ...('me' in s ? { me: cleanMe(s.me), meAt: num(s.meAt) || num(s.m) || 1 } : {}), ...(num(s.m) ? { m: s.m } : {}) };
  if (!d.settings.m && (d.settings.goal !== DEFAULTS.goal || d.settings.bar !== DEFAULTS.bar)) d.settings.m = 1;   // chosen in 1.0, which kept no times: it must still beat a default
  d.device = text(o.device, 40);
  const pc = o.pc;
  if (pc && typeof pc.url === 'string' && typeof pc.token === 'string') {
    d.pc = { url: pc.url, token: pc.token, at: num(pc.at), seen: {} };
    for (const [k, m] of Object.entries(pc.seen && typeof pc.seen === 'object' ? pc.seen : {})) if (!badId(k) && num(m)) d.pc.seen[k] = m;
  }
  return d;
}

/** Store a new or changed workout or routine. It wins over every older copy, and over an older deletion. */
function put(list, x) {
  const at = db[list].findIndex(q => q.id === x.id);
  x.m = Math.max(x.m || 0, at >= 0 ? db[list][at].m : 0, db.gone[x.id] || 0); stamp(x); delete db.gone[x.id];
  if (at >= 0) db[list][at] = x; else db[list].push(x);
  if (list === 'workouts') db[list].sort((a, b) => a.start - b.start);
  return x;
}
/** Delete a stored workout or routine, leaving a trace so that a sync does not bring it back. */
function drop(list, id) {
  const was = db[list].find(x => x.id === id); if (!was) return;
  db[list] = db[list].filter(x => x.id !== id); db.gone[id] = stamp({ m: was.m }).m;
}
/** The settings that belong to the person, not to the device. `me` is left out when it was never answered, and null once the plan was dropped. */
const prefsOf = d => ({ goal: d.settings.goal, bar: d.settings.bar, ...(d.settings.me === undefined ? {} : { me: d.settings.me, meAt: d.settings.meAt }), m: d.settings.m || 0 });

/**
 * Bring newer items from another copy of the log into this one. The newest change wins for each id; at equal
 * times a deletion wins, then what is already here. Used by the phone, the PC page and the PC server alike.
 */
function merge(d, other) {
  const named = list => (Array.isArray(list) ? list : []).filter(x => x && typeof x.id === 'string' && !badId(x.id));
  const from = sanitize({ workouts: named(other.workouts), routines: named(other.routines), gone: other.gone }), changed = [];
  const stampOf = id => d.gone[id] || (d.workouts.find(x => x.id === id) || d.routines.find(x => x.id === id) || { m: -1 }).m;
  const remove = id => { d.workouts = d.workouts.filter(x => x.id !== id); d.routines = d.routines.filter(x => x.id !== id); };
  for (const list of ['workouts', 'routines']) for (const x of from[list]) {
    if (x.m <= stampOf(x.id)) continue;
    remove(x.id); delete d.gone[x.id]; d[list].push(x); changed.push(x.id);
  }
  for (const [id, m] of Object.entries(from.gone)) {
    if (d.gone[id] ? m <= d.gone[id] : m < stampOf(id)) continue;
    remove(id); d.gone[id] = m; changed.push(id);
  }
  d.workouts.sort((a, b) => a.start - b.start);
  const mine = d.settings, p = prefsOf(sanitize({ workouts: [], settings: other.prefs || {} })), newer = p.m > (mine.m || 0), plan = (p.meAt || 0) > (mine.meAt || 0);
  if (newer) Object.assign(mine, { goal: p.goal, bar: p.bar, m: p.m });
  if (plan) Object.assign(mine, { me: p.me, meAt: p.meAt, m: newer ? p.m : (mine.m || 0) + 1 });   // a new time, so the other devices hear of it
  return { changed, prefs: newer || plan };
}

function loadDb() {
  let raw = '';
  try { raw = (bridge ? bridge.load() : localStorage.getItem('gym')) || ''; } catch (e) { raw = ''; }
  if (!raw) return;
  let parsed = null;
  try { parsed = sanitize(JSON.parse(raw)); } catch (e) { parsed = null; }
  if (parsed) db = parsed; else loadProblem = raw;
}

function saveNow() {
  clearTimeout(saveTimer); saveTimer = 0;
  if (loadProblem) return true;      // never overwrite a file we failed to read
  const text = JSON.stringify(db);
  let ok = true;
  try { if (bridge) ok = bridge.save(text); else localStorage.setItem('gym', text); } catch (e) { ok = false; }
  if (!ok) toast(bridge ? 'Could not save. Is your phone storage full?' : 'This browser could not save a copy.');
  if (dirty) { dirty = false; syncSoon(); }
  return ok;
}
function saveSoon() { if (!saveTimer) saveTimer = setTimeout(saveNow, 400); }

// ---------- numbers and dates ----------
function parseNum(text) {
  const n = parseFloat(String(text).replace(',', '.').replace(/[^\d.]/g, ''));
  return isFinite(n) ? Math.min(n, 9999) : null;
}
const fmt = n => (n == null ? '' : String(Math.round(n * 100) / 100));
const clock = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const inMinutes = e => e.track === 't' && e.group === 'cardio' && e.where === 'gym';
const durText = s => (s < 60 ? s + ' s' : s % 60 ? clock(s) + ' min' : s / 60 + ' min');
const DAY = 864e5;
const midnight = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
function weekStart(t) { const d = midnight(t); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime(); }
function ago(t) {
  const days = Math.round((midnight(Date.now()) - midnight(t)) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return days + ' days ago';
  if (days < 60) return Math.round(days / 7) + ' weeks ago';
  return Math.round(days / 30) + ' months ago';
}
const minutesOf = w => Math.max(1, Math.round(((w.end || w.start) - w.start) / 60000));
const dateText = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(new Date(t).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });

// ---------- workouts ----------
const isAssist = e => e.id === 'assisted-pull-ups';
function kgLabel(e) {
  if (isAssist(e)) return 'kg help';
  if (e.equip === 'dumbbell' && !['single-arm-db-row', 'overhead-tricep-extension'].includes(e.id)) return 'kg each';
  return 'kg';
}
function setText(e, s) {
  if (s.reps == null && s.secs != null) return durText(s.secs);
  if (e.track === 't') return s.secs == null ? '–' : durText(s.secs);
  if (e.track === 'w') return (s.kg == null ? '' : fmt(s.kg) + ' kg × ') + (s.reps == null ? '–' : fmt(s.reps));
  return (s.reps == null ? '–' : fmt(s.reps)) + ' reps';
}
/** How many times the exercise at position i already appeared earlier in the list. */
const nthOf = (items, i) => items.slice(0, i).filter(q => q.ex === items[i].ex).length;
/** Most recent logged sets for the nth appearance of an exercise, ignoring timed home sessions that hold no reps. */
function lastSets(id, exceptId, nth = 0, before = Infinity) {
  const e = ex(id);
  for (let i = db.workouts.length - 1; i >= 0; i--) {
    const w = db.workouts[i];
    if (w.id === exceptId || w.start >= before) continue;
    const all = w.items.filter(it => it.ex === id).map(it => it.sets.filter(s => (e.track === 't' ? s.secs != null : s.reps != null))).filter(sets => sets.length);
    if (all.length) return { sets: all[nth] || all[0], when: w.start };
  }
  return null;
}
const METRIC = { w: ['kg', 'Heaviest set'], r: ['reps', 'Most reps in a set'], t: ['secs', 'Longest set'] };
function bestIn(e, sets) {
  const key = METRIC[e.track][0];
  const v = sets.map(s => s[key]).filter(n => n != null && (n > 0 || isAssist(e)));
  if (!v.length) return null;
  return isAssist(e) ? Math.min(...v) : Math.max(...v);
}
const metricText = (e, v) => (e.track === 'w' ? fmt(v) + ' kg' : e.track === 'r' ? fmt(v) + ' reps' : durText(v));
function progress(id) {
  const e = ex(id), out = [];
  for (const w of db.workouts) {
    const sets = w.items.filter(i => i.ex === id).flatMap(i => i.sets);
    if (!sets.length) continue;
    out.push({ when: w.start, id: w.id, best: bestIn(e, sets), sets });
  }
  return out;
}
/** Exercises in this workout that beat everything logged before it. */
function records(w) {
  const out = [];
  for (const id of new Set(w.items.map(i => i.ex))) {
    const e = ex(id);
    const now = bestIn(e, w.items.filter(i => i.ex === id).flatMap(i => i.sets));
    const before = progress(id).filter(p => p.id !== w.id && p.when < w.start && p.best != null).map(p => p.best);
    if (now == null || !before.length) continue;
    const old = isAssist(e) ? Math.min(...before) : Math.max(...before);
    if (isAssist(e) ? now < old : now > old) out.push({ ex: id, now, old });
  }
  return out;
}

function itemFromPlan(p, nth = 0) {
  const e = ex(p.ex), last = lastSets(p.ex, null, nth), back = last && e.track === 'w' ? afterBreak(p.ex, last.when) : null;
  const n = Math.max(1, Math.min(20, p.sets || 3));
  const sets = Array.from({ length: n }, (_, i) => {
    const was = last && (last.sets[i] || last.sets[last.sets.length - 1]);
    if (e.track === 't') return { kg: null, reps: null, secs: inMinutes(e) ? p.secs || (was ? was.secs : 600) : Math.max(p.secs || 0, was ? was.secs : 0) || 30, done: false };
    // The reps of last time, as the box is often ticked as it stands. With a weight, no more than are needed before the weight goes up.
    const reps = !was ? p.reps || 10 : e.track === 'w' && p.reps ? Math.min(was.reps, repsBeforeStep(e, was.kg, p.repsHi || p.reps)) : was.reps;
    return { kg: e.track === 'w' && was ? (back ? lighter(e, was.kg, back) : was.kg) : null, reps, secs: null, done: false };
  });
  const target = e.track === 't' || !p.reps ? '' : p.repsHi && p.repsHi !== p.reps ? `${p.reps}–${p.repsHi} reps` : `${p.reps} reps`;
  return { ex: p.ex, rest: p.rest ?? 90, target, ...(target ? { lo: p.reps, hi: p.repsHi || p.reps } : {}), sets };
}

const itemsFromPlan = list => list.map((q, i) => itemFromPlan(q, nthOf(list, i)));

const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
const usesPlates = e => e.equip === 'barbell' && e.id !== 'skull-crusher';
function platesFor(total, bar) {
  let side = (total - bar) / 2;
  const out = [];
  for (const p of PLATES) while (side >= p - 1e-9 && out.length < 12) { out.push(p); side -= p; }
  return { plates: out, left: side > 0.01 ? side * 2 : 0 };
}

// ---------- guided home sessions ----------
function buildSteps(prog, rounds) {
  const steps = [{ kind: 'ready', secs: 10, ex: prog.items[0].ex, round: 1 }];
  for (let r = 1; r <= rounds; r++) {
    prog.items.forEach((it, i) => {
      steps.push({ kind: 'work', secs: it.work, ex: it.ex, round: r });
      const lastItem = i === prog.items.length - 1;
      if (lastItem && r === rounds) return;
      const next = prog.items[lastItem ? 0 : i + 1].ex;
      const rest = lastItem ? prog.roundRest || it.rest : it.rest;
      if (rest > 0) steps.push({ kind: 'rest', secs: rest, ex: next, round: lastItem ? r + 1 : r });
    });
  }
  return steps;
}
const homeMinutes = (p, rounds = p.rounds) => Math.max(1, Math.round(buildSteps(p, rounds).reduce((a, s) => a + s.secs, 0) / 60));
function gymMinutes(p) {
  let s = 0;
  for (const i of p.items) s += (i.sets || 3) * ((i.secs || 40) + (i.rest ?? 90)) + 60;
  return Math.max(5, Math.round(s / 300) * 5);
}
