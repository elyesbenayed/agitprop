// What the server answers: reading the log, planning, logging a session afterwards, and the sync with the phone.
import { refuse } from './core.mjs';

export const VERSION = '1.2';
const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const oneLine = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
/** For searching: "Push-Ups" and "pushup" both contain "push up" without its space. */
const plain = s => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ');
const pairs = s => new Set([...plain(s).replace(/ /g, '')].map((c, i, a) => c + (a[i + 1] || '')));

export function createApi(rules, log) {
  const { ex, EX, EXERCISES, gymPrograms, homePrograms, isoDay, DAY } = rules;
  const known = id => typeof id === 'string' && !!EX[id];
  const minutesOf = p => (p.rounds ? rules.homeMinutes(p) : rules.gymMinutes(p));
  const timeText = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  /** Midnight at the start of a period of so many days, today included. */
  const since = days => { const d = rules.midnight(Date.now()); d.setDate(d.getDate() - days + 1); return d.getTime(); };
  const newest = () => [...rules.db.workouts].reverse();
  const daysAgo = t => Math.max(0, rules.daysSince(t));

  // ---------- reading ----------
  const session = w => ({ id: w.id, name: w.name, type: w.type, day: isoDay(w.start), time: timeText(w.start), minutes: rules.minutesOf(w), note: w.note || '',
    items: w.items.map(i => ({ exercise: i.ex, name: ex(i.ex).name, sets: i.sets.map(s => rules.setText(ex(i.ex), s)) })) });
  const programItem = i => ({ ex: i.ex, name: ex(i.ex).name, ...(i.work ? { work: i.work, rest: i.rest } : { sets: i.sets, ...(i.reps ? { reps: i.reps, repsHi: i.repsHi || i.reps } : {}), ...(i.secs ? { secs: i.secs } : {}), rest: i.rest }) });
  const plan = r => ({ id: r.id, name: r.name, day: r.day || null, exercises: r.items.length, minutes: rules.gymMinutes(r), today: r.day === isoDay(Date.now()) });

  /** What the owner answered about themselves, in words, or null. */
  function profile() {
    const me = rules.db.settings.me; if (!me) return null;
    return { goal: rules.AIMS[me.aim], experience: rules.LEVELS[me.level], daysPerWeek: me.days, hurts: me.pain.map(p => rules.PAINS[p]) };
  }

  function summary() {
    const db = rules.db, now = Date.now(), from = rules.weekStart(now), week = db.workouts.filter(w => rules.weekStart(w.start) === from), goal = db.settings.goal;
    const last = db.workouts[db.workouts.length - 1], next = rules.nextUp(), lazy = rules.lazyFor(next.p), best = new Map();
    for (const w of newest()) if (w.start >= since(14)) for (const r of rules.records(w)) if (!best.has(r.ex)) best.set(r.ex, { exercise: r.ex, name: ex(r.ex).name, text: rules.metricText(ex(r.ex), r.now), was: rules.metricText(ex(r.ex), r.old), day: isoDay(w.start) });
    return {
      app: 'gym-or-home', v: 1, version: VERSION, sessions: db.workouts.length, syncedAt: log.phone?.at || null, goal,
      week: { from: isoDay(from), done: week.length, gym: week.filter(w => w.type === 'gym').length, home: week.filter(w => w.type === 'home').length, left: Math.max(0, goal - week.length), met: week.length >= goal },
      streak: rules.streak(),
      last: last ? { id: last.id, name: last.name, type: last.type, day: isoDay(last.start), minutes: rules.minutesOf(last), daysAgo: daysAgo(last.start) } : null,
      next: { id: next.p.id, name: next.p.name, type: 'gym', minutes: minutesOf(next.p), why: next.why },
      lazy: { id: lazy.p.id, name: lazy.p.name, type: 'home', minutes: minutesOf(lazy.p), why: lazy.why },
      planned: rules.plans().map(plan),   // also what was missed in the last three days, as on the Today card
      profile: profile(), muscles: rules.muscles(), hardSets: rules.volume(), records: [...best.values()],
      recent: newest().slice(0, 7).map(w => ({ id: w.id, name: w.name, type: w.type, day: isoDay(w.start), minutes: rules.minutesOf(w), sets: w.items.reduce((a, i) => a + i.sets.length, 0), note: w.note || '' })),
    };
  }

  function history(q) {
    const days = q.get('days') ? Number(q.get('days')) : 30, id = q.get('exercise');
    if (!whole(days, 1, 3650)) refuse(400, 'bad-days', 'days must be a whole number from 1 to 3650.');
    if (id && !known(id)) refuse(404, 'unknown-exercise', unknown(id));
    const list = newest().filter(w => w.start >= since(days)).map(session);
    return { sessions: id ? list.map(s => ({ ...s, items: s.items.filter(i => i.exercise === id) })).filter(s => s.items.length) : list };
  }

  const about = e => ({ id: e.id, name: e.name, where: e.where, group: e.group, track: e.track, equip: e.equip, muscles: e.muscles });
  function exercises(q) {
    const words = plain(q.get('q') || '').split(' ').filter(Boolean), where = q.get('where'), group = q.get('group');
    return { exercises: EXERCISES.filter(e => {
      const text = plain([e.name, e.id, e.group, e.equip, ...e.muscles].join(' ')), joined = text.replace(/ /g, '');
      return (!where || e.where === where) && (!group || e.group === group) && words.every(w => text.includes(w) || joined.includes(w));
    }).map(about) };
  }
  /** The sentence for an exercise id that does not exist, with the ones that look most like it. */
  function unknown(id) {
    const want = pairs(String(id).slice(0, 60)), like = e => Math.max(...[e.id, e.name].map(t => { const has = pairs(t); return 2 * [...want].filter(p => has.has(p)).length / (want.size + has.size); }));
    const close = EXERCISES.map(e => [like(e), e]).sort((a, b) => b[0] - a[0]).slice(0, 4).filter(([n]) => n > .2);
    return `There is no exercise with the id "${oneLine(String(id)).slice(0, 60)}".` + (close.length ? ` Closest ids: ${close.map(([, e]) => `${e.id} (${e.name})`).join(', ')}.` : '');
  }

  function exercise(q) {
    const id = q.get('id'); if (!known(id)) refuse(404, 'unknown-exercise', unknown(id || ''));
    const e = EX[id], done = rules.progress(id), all = done.map(p => p.best).filter(b => b != null);
    // the rep range of last time, or else the one of a programme that has this exercise
    const range = newest().flatMap(w => w.items).find(i => i.ex === id && i.lo) || [...rules.db.routines, ...gymPrograms()].flatMap(p => p.items).find(i => i.ex === id && i.reps);
    return { ...about(e), also: e.also, unit: e.track === 'w' ? rules.kgLabel(e) : e.track === 't' ? 'time' : 'reps', about: e.about, steps: e.steps, tips: e.tips,
      best: all.length ? rules.metricText(e, rules.isAssist(e) ? Math.min(...all) : Math.max(...all)) : null,
      sessions: done.reverse().slice(0, 30).map(p => ({ day: isoDay(p.when), sets: p.sets.map(s => rules.setText(e, s)), best: p.best == null ? null : rules.metricText(e, p.best) })),
      advice: range ? rules.advice(id, range.lo || range.reps, range.hi || range.repsHi) : null };
  }

  function programs() {
    const own = rules.db.routines.filter(r => !rules.isPlan(r));
    return { programs: [...own, ...gymPrograms(), ...homePrograms()].map(p => ({ id: p.id, name: p.name, type: p.rounds ? 'home' : 'gym', minutes: minutesOf(p), blurb: p.blurb || '', mine: own.includes(p), ...(p.rounds ? { rounds: p.rounds } : {}), items: p.items.map(programItem) })) };
  }

  // ---------- checking what is sent ----------
  const bad = (code, detail) => refuse(400, code, detail);
  function listOf(v, max, what) { if (!Array.isArray(v) || !v.length || v.length > max || v.some(i => !i || typeof i !== 'object')) bad('bad-' + what, `${what} must be a list of 1 to ${max}.`); return v; }
  function between(v, min, max, what, none) { if (v == null && none !== undefined) return none; if (!whole(v, min, max)) bad('bad-item', `${what} must be a whole number from ${min} to ${max}.`); return v; }
  function text(v, max, what) { const t = typeof v === 'string' ? v.trim() : ''; if ((v != null && typeof v !== 'string') || t.length > max) bad('bad-' + what, `${what} must be text of at most ${max} characters.`); return t; }
  function planItem(i) {
    if (!known(i.ex)) bad('unknown-exercise', unknown(i.ex));
    const { name, track } = EX[i.ex], out = { ex: i.ex, sets: between(i.sets, 1, 10, `${name}: sets`, 3), rest: between(i.rest, 0, 600, `${name}: rest`, 90) };
    if (track === 't') return { ...out, secs: between(i.secs, 5, 7200, `${name} is timed: secs`) };
    out.reps = between(i.reps, 1, 100, `${name}: reps`);
    return { ...out, repsHi: between(i.repsHi, out.reps, 100, `${name}: repsHi`, out.reps) };
  }

  // ---------- changing ----------
  /** An assistant may only touch what an assistant prepared. */
  function planOf(id) {
    const r = rules.db.routines.find(x => x.id === id);
    if (!r) refuse(404, 'unknown-plan', 'There is no planned session with that id.');
    if (!rules.isPlan(r)) refuse(409, 'not-yours', `"${r.name}" is the owner's own routine and can only be changed in the app.`);
    return r;
  }
  const save = (db, list, item) => { rules.merge(db, { [list]: [item] }); return db[list].find(x => x.id === item.id); };

  function checkPlan(b) {
    const name = oneLine(b.name); if (!name || name.length > 40) bad('bad-name', 'name must be 1 to 40 characters.');
    const blurb = text(b.blurb, 200, 'blurb'), items = listOf(b.items, 20, 'items').map(planItem), day = b.day || null;
    if (day && (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day) || isoDay(day + 'T12:00') !== day)) bad('bad-day', 'day must be a real date written as YYYY-MM-DD.');
    if (day && day < isoDay(Date.now())) bad('bad-day', `day must be today (${isoDay(Date.now())}) or later.`);
    return { name, blurb, items, day };
  }
  /** Says yes or no without writing anything, with the names of the exercises so that the owner can be asked in words. */
  const checkOnly = b => ({ ok: true, names: Object.fromEntries(checkPlan(b).items.map(i => [i.ex, ex(i.ex).name])) });
  function savePlan(b) {
    const { name, blurb, items, day } = checkPlan(b);
    return log.change('assistant', db => {
      const old = b.id ? planOf(b.id) : null;
      if (old && db.workouts.some(w => w.prog === old.id)) refuse(409, 'already-done', `"${old.name}" has already been done. Plan a new session without an id.`);
      const r = save(db, 'routines', rules.stamp({ id: old ? old.id : rules.uid(), m: old ? old.m : 0, name, blurb, by: 'assistant', ...(day ? { day } : {}), items }));
      return { plan: { ...plan(r), blurb: r.blurb, items: r.items.map(programItem) }, created: !old };
    });
  }
  const cancelPlan = b => log.change('assistant', () => { const r = planOf(b.id); rules.drop('routines', r.id); return { cancelled: { id: r.id, name: r.name } }; });

  /** ISO text or milliseconds. A date alone means that day, at noon as nobody said when. */
  function startOf(v, minutes) {
    const now = Date.now(), latest = now - minutes * 60000; if (v == null || v === isoDay(now)) return latest;
    const t = typeof v === 'number' ? v : typeof v === 'string' ? new Date(/^\d{4}-\d\d-\d\d$/.test(v) ? v + 'T12:00' : v).getTime() : NaN;
    if (!Number.isFinite(t)) bad('bad-start', 'start must be a date and time such as 2026-03-09T18:30.');
    if (t > latest + 5 * 60000) bad('bad-start', 'A session that starts then and lasts that long is not over yet.');
    if (t < now - 400 * DAY) bad('bad-start', 'start is more than 400 days ago.');
    return Math.min(t, latest);
  }
  function doneItem(i) {
    if (!known(i.ex)) bad('unknown-exercise', unknown(i.ex));
    const { name, track } = EX[i.ex];
    return { ex: i.ex, rest: track === 't' ? 0 : 90, target: '', sets: listOf(i.sets, 20, 'sets').map(s => {
      if (s.kg != null && !(Number.isFinite(s.kg) && s.kg >= 0 && s.kg <= 999)) bad('bad-item', `${name}: kg must be a number from 0 to 999.`);
      const reps = track === 't' ? null : between(s.reps, 1, 1000, `${name}: reps`, null), secs = between(s.secs, 1, 14400, `${name}: secs`, null);
      if (reps == null && secs == null) bad('bad-item', `${name}: each set needs ${track === 't' ? 'secs' : 'reps'}.`);
      return { kg: track === 'w' ? s.kg ?? null : null, reps, secs: reps == null ? secs : null, done: true };
    }) };
  }
  function logSession(b) {
    if (!['gym', 'home'].includes(b.type)) bad('bad-type', 'type must be gym or home.');
    if (!whole(b.minutes, 1, 600)) bad('bad-minutes', 'minutes must be a whole number from 1 to 600.');
    const note = text(b.note, 500, 'note'), start = startOf(b.start, b.minutes);
    const p = b.program ? [...rules.db.routines, ...gymPrograms(), ...homePrograms()].find(x => x.id === b.program) : null;
    if (b.program && !p) bad('unknown-program', 'There is no program with that id.');
    if (p && (p.rounds ? 'home' : 'gym') !== b.type) bad('bad-type', `"${p.name}" is a ${p.rounds ? 'home' : 'gym'} session.`);
    let items;
    if (b.items?.length || (b.items && !Array.isArray(b.items))) items = listOf(b.items, 20, 'items').map(doneItem);
    else if (p?.rounds) items = p.items.map(i => ({ ex: i.ex, rest: 0, target: '', sets: Array.from({ length: p.rounds }, () => ({ kg: null, reps: null, secs: i.work, done: true })) }));
    else bad('nothing-done', p ? `Say which sets of "${p.name}" were done: items with ex and sets.` : 'Say what was done: items with ex and sets, or a home program.');
    const name = oneLine(b.name).slice(0, 40) || p?.name || (b.type === 'gym' ? 'Gym session' : 'Home session');
    return log.change('assistant', db => {
      if (db.workouts.some(w => w.name === name && Math.abs(w.start - start) < 60000)) refuse(409, 'already-logged', `"${name}" at ${timeText(start)} on ${isoDay(start)} is already in the log.`);
      return { session: session(save(db, 'workouts', rules.stamp({ id: rules.uid(), type: b.type, name, prog: p?.id || '', start, end: start + b.minutes * 60000, note, items }))) };
    });
  }

  // ---------- phone and PC page ----------
  async function sync(b) {
    if (b.v !== 1) bad('bad-version', 'This server speaks sync version 1. Update the app or the server.');
    const from = oneLine(b.name).slice(0, 40), have = new Map(Object.entries(b.have && typeof b.have === 'object' ? b.have : {}).filter(([, m]) => Number.isFinite(m)));
    await log.change(b.kind === 'phone' ? 'phone ' + from : 'PC page', db => { rules.merge(db, b); }, b.kind === 'phone' && (from || 'phone'));
    // what was just sent does not need to travel back
    for (const x of [b.workouts, b.routines].flat()) if (x && typeof x.id === 'string' && x.m > (have.get(x.id) ?? -1)) have.set(x.id, x.m);
    const db = rules.db, newer = (id, m) => m > (have.get(id) ?? -1), mine = new Map([...db.workouts, ...db.routines].map(x => [x.id, x.m]));
    for (const [id, m] of Object.entries(db.gone)) mine.set(id, m);
    return { v: 1, workouts: db.workouts.filter(x => newer(x.id, x.m)), routines: db.routines.filter(x => newer(x.id, x.m)), gone: Object.fromEntries(Object.entries(db.gone).filter(([id, m]) => newer(id, m))),
      prefs: rules.prefsOf(db), want: [...have].filter(([id, m]) => m > (mine.get(id) ?? -1)).map(([id]) => id), at: Date.now() };
  }

  return { summary, history, exercises, exercise, programs, checkOnly, savePlan, cancelPlan, logSession, sync };
}
