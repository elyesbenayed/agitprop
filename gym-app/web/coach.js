// Suggestions and summaries worked out from the training log. No page code: the PC server runs this file too.
'use strict';

const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core'];
const daysSince = t => Math.round((midnight(Date.now()) - midnight(t)) / DAY);
/** 2026-03-09, in local time. */
const isoDay = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const listText = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);
const upper = s => s.charAt(0).toUpperCase() + s.slice(1);

/** Sets per muscle group over the last seven days, and how long each group has been waiting. */
function muscles() {
  const from = midnight(Date.now()); from.setDate(from.getDate() - 6);
  return MUSCLE_GROUPS.map(group => {
    let sets = 0, last = null;
    for (const w of db.workouts) {
      const n = w.items.reduce((a, i) => a + (ex(i.ex).group === group ? i.sets.length : 0), 0);
      if (n && w.start >= from.getTime()) sets += n;
      if (n > 1 || (n && !last)) last = w.start;   // one stray set does not count as training it again
    }
    return { group, sets, daysSince: last == null ? null : daysSince(last) };
  });
}

/** Weeks in a row in which the goal was reached. The current week counts as soon as it is reached. */
function streak() {
  const per = {}; for (const w of db.workouts) { const k = weekStart(w.start); per[k] = (per[k] || 0) + 1; }
  let k = weekStart(Date.now()), n = per[k] >= db.settings.goal ? 1 : 0;
  while (per[k = weekStart(k - 1)] >= db.settings.goal) n++;
  return n;
}

// ---------- sessions prepared by the assistant ----------
const isPlan = r => r.by === 'assistant';
/** Prepared sessions still to do. One that was missed stays for three more days. */
function plans() {
  const oldest = midnight(Date.now()); oldest.setDate(oldest.getDate() - 3);
  return db.routines.filter(r => isPlan(r) && (!r.day || r.day >= isoDay(oldest)) && !db.workouts.some(w => w.prog === r.id))
    .sort((a, b) => (a.day || '9999').localeCompare(b.day || '9999'));
}

// ---------- what to do next ----------
/** How much of a programme goes to each muscle group, from 0 to 1. */
function share(p) {
  const out = {}; let all = 0;
  for (const i of p.items) { const g = ex(i.ex).group, n = i.work || i.sets || 3; if (MUSCLE_GROUPS.includes(g)) { out[g] = (out[g] || 0) + n; all += n; } }
  for (const g in out) out[g] /= all;
  return out;
}
/** The gym session whose muscles have waited longest, among the ones this person actually does. */
function nextUp() {
  const mine = db.routines.filter(r => !isPlan(r)), all = [...mine, ...GYM_PROGRAMS], split = ['gym-push', 'gym-pull', 'gym-legs'];
  const lastOf = p => { const w = db.workouts.filter(x => x.prog === p.id).pop(); return w ? w.start : 0; };
  const recent = t => t && daysSince(t) <= 45, main = q => (Object.entries(share(q)).sort((a, b) => b[1] - a[1])[0] || [])[0];
  let list = all.filter(p => recent(lastOf(p)));
  if (!list.length && db.workouts.some(w => w.type === 'gym' && recent(w.start))) list = all.filter(p => mine.includes(p) || split.includes(p.id));   // trains, but only prepared or loose sessions
  if (list.some(p => mine.includes(p))) list = all.filter(p => list.includes(p) || (mine.includes(p) && !lastOf(p)));   // a routine that never had its turn
  if (list.some(p => split.includes(p.id))) list = all.filter(p => list.includes(p) || split.includes(p.id));   // one day of a split calls for the others
  if (!list.length) { const p = mine[0] || GYM_PROGRAMS.find(x => x.id === 'gym-full'); return { p, why: mine[0] ? 'Your own routine' : 'A bit of everything, good to start with' }; }
  list = list.filter(p => mine.includes(p) || !list.some(q => mine.includes(q) && main(q) === main(p) && lastOf(q) > lastOf(p)));   // replaced by one's own version
  // Each session counts for its main muscles only. An average would put push and pull behind legs for ever, as those two share arms and shoulders.
  const waited = Object.fromEntries(muscles().map(m => [m.group, m.daysSince ?? 9999]));
  const p = list.map(q => [waited[main(q)] ?? daysSince(lastOf(q)), -lastOf(q), q]).sort((a, b) => b[0] - a[0] || b[1] - a[1])[0][2], group = main(p), since = waited[group];
  if (!group) return { p, why: 'Last done ' + ago(lastOf(p)) };
  return { p, why: since === 9999 ? `No ${group} logged yet` : `${upper(group)} last trained ${since ? ago(Date.now() - since * DAY) : 'today'}` };
}
/** The home session closest to a gym session, for the days you would rather not go. */
function lazyFor(p) {
  const want = p ? share(p) : {}, done = db.workouts.filter(w => daysSince(w.start) <= 7).map(w => w.prog);   // not the same one every time
  const best = HOME_PROGRAMS.filter(h => h.energy < 3).map(h => {
    const has = share(h), same = Object.keys(has).filter(g => want[g]);
    return { p: h, same, score: same.reduce((a, g) => a + Math.min(has[g], want[g]), 0) - done.filter(id => id === h.id).length / 2 };
  }).sort((a, b) => b.score - a.score || homeMinutes(a.p) - homeMinutes(b.p))[0];
  return { p: best.p, why: best.same.length ? `Still works your ${listText(best.same)}` : 'Better than nothing' };
}

// ---------- the next weight ----------
const stepFor = (e, kg) => ({ barbell: 2.5, ez_bar: 2.5, cable: 2.5, kettlebell: 4, dumbbell: kg <= 10 ? 1 : 2 }[e.equip] || 5);   // the rest are machines
/**
 * Double progression: every set reached the top of the range, so add a little; most sets fell short of the
 * bottom twice running, so take a little off. Returns { kg, from, why } or null.
 */
function advice(id, lo, hi, exceptId, nth = 0, before = Infinity) {
  const e = ex(id); if (e.track !== 'w' || !lo) return null;
  const last = lastSets(id, exceptId, nth, before); if (!last) return null;
  const pick = isAssist(e) ? Math.min : Math.max;
  const work = l => { const kg = l.sets.map(s => s.kg).filter(k => k != null); if (!kg.length) return null; const top = pick(...kg); return { kg: top, reps: l.sets.filter(s => s.kg === top).map(s => s.reps) }; };
  const now = work(last); if (!now || !now.kg) return null;
  const step = stepFor(e, now.kg), sign = isAssist(e) ? -1 : 1, clean = n => Math.round(n * 100) / 100;
  if (now.reps.length >= Math.min(2, last.sets.length) && now.reps.every(r => r >= (hi || lo))) return { kg: clean(Math.max(0, now.kg + sign * step)), from: now.kg, why: 'You got every rep last time' };
  const short = w => w.reps.filter(r => r < lo).length > w.reps.length / 2;
  if (!short(now)) return null;
  const earlier = lastSets(id, exceptId, nth, last.when), was = earlier && work(earlier);
  if (!was || !short(was)) return null;
  const bar = usesPlates(e) && now.kg >= db.settings.bar ? db.settings.bar : 0;   // nothing is lighter than the empty bar
  const less = Math.round(now.kg * (1 - sign * 0.1) / step) * step, kg = Math.max(bar, clean(less === now.kg ? now.kg - sign * step : less));
  return kg > 0 && kg !== now.kg ? { kg, from: now.kg, why: 'The last two times fell short' } : null;
}
