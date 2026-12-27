// A training week worked out from a few answers: the goal, the experience, the days, how someone squats and what hurts.
// The numbers come from the studies in SCIENCE below. Where there is no study it says so. No page code: the PC server runs this file too.
'use strict';

const AIMS = { muscle: 'Build muscle', strength: 'Get stronger', fat: 'Lose fat', health: 'Stay healthy' };
const LEVELS = { new: 'Under 6 months', mid: '6 months to 2 years', exp: 'Over 2 years' };
const SQUATS = { ok: 'I stay steady', heels: 'Heels lift, or I tip back', fold: 'My chest folds forward', '': 'Not tried yet' };
const PUSHUPS = { 0: 'None yet', 1: '1 to 7', 8: '8 to 11', 12: '12 or more' };
const PAINS = { shoulder: 'Shoulder', back: 'Lower back', knee: 'Knee' };

// ---------- the answers ----------
/** Anything read from disk or a sync, as safe answers; null when there are none. */
function cleanMe(o) {
  if (!o || typeof o !== 'object' || !Object.hasOwn(AIMS, o.aim)) return null;
  const swaps = Object.entries(o.swap && typeof o.swap === 'object' ? o.swap : {}).filter(([a, b]) => typeof b === 'string' && EX[a] && EX[b] && a !== b);
  return {
    aim: o.aim, level: Object.hasOwn(LEVELS, o.level) ? o.level : 'new', days: Number.isInteger(o.days) ? Math.min(5, Math.max(1, o.days)) : 3,
    squat: Object.hasOwn(SQUATS, o.squat) ? o.squat : '', raised: typeof o.raised === 'boolean' ? o.raised : null, push: Object.hasOwn(PUSHUPS, String(o.push)) ? String(o.push) : '',
    pain: Object.keys(PAINS).filter(k => Array.isArray(o.pain) && o.pain.includes(k)), swap: Object.fromEntries(swaps), since: Number.isFinite(o.since) && o.since > 0 ? o.since : Date.now(), ...(Number.isFinite(o.pushAt) && o.pushAt > 0 ? { pushAt: o.pushAt } : {}),
  };
}

// ---------- the week, by goal and number of days ----------
const CARDIO = 'incline-treadmill-walk';
const LOWER = 'squat 3, romanian-deadlift 3, leg-extension 2, seated-leg-curl 2, machine-calf-raise 2, cable-crunch 2', UPPER = 'bench-press 3, barbell-row 3, incline-db-press 2, lat-pulldown 2, lateral-raise 2, bicep-curl 2, overhead-tricep-extension 2';
const WEEKS = {
  muscle: {
    2: [['Full body A', 'squat 3, bench-press 3, lat-pulldown 3, seated-leg-curl 3, lateral-raise 2, bicep-curl 2, cable-crunch 2'],
      ['Full body B', 'romanian-deadlift 3, incline-db-press 3, seated-cable-row 3, leg-press 3, lateral-raise 2, overhead-tricep-extension 2, machine-calf-raise 2']],
    3: [['Full body A', 'squat 3, bench-press 3, lat-pulldown 3, seated-leg-curl 3, lateral-raise 2, bicep-curl 2, cable-crunch 2'],
      ['Full body B', 'romanian-deadlift 3, incline-db-press 3, seated-cable-row 3, leg-press 3, lateral-raise 2, overhead-tricep-extension 2, machine-calf-raise 2'],
      ['Full body C', 'leg-press 2, db-bench-press 3, chest-supported-machine-row 3, leg-extension 2, seated-leg-curl 3, machine-reverse-fly 2, hammer-curl 2, overhead-tricep-extension 2']],
    4: [['Upper body A', 'bench-press 3, barbell-row 3, incline-db-press 3, lat-pulldown 3, lateral-raise 3, overhead-tricep-extension 2, bicep-curl 2'],
      ['Lower body A', 'squat 4, romanian-deadlift 3, leg-extension 3, seated-leg-curl 3, machine-calf-raise 3, cable-crunch 3'],
      ['Upper body B', 'dumbbell-shoulder-press 2, lat-pulldown 3, db-bench-press 3, seated-cable-row 3, cable-fly 2, machine-reverse-fly 2, hammer-curl 2, overhead-tricep-extension 2'],
      ['Lower body B', 'leg-press 4, hip-thrust 3, seated-leg-curl 3, leg-extension 2, seated-calf-raise 3, hanging-knee-raise 3']],
    5: [['Push day', 'bench-press 3, incline-db-press 3, dumbbell-shoulder-press 2, cable-fly 2, lateral-raise 3, overhead-tricep-extension 3'],
      ['Pull day', 'lat-pulldown 3, barbell-row 3, chest-supported-machine-row 2, machine-reverse-fly 3, bicep-curl 3, hammer-curl 2'],
      ['Lower body A', 'squat 4, romanian-deadlift 3, leg-extension 3, seated-leg-curl 3, machine-calf-raise 3, cable-crunch 3'],
      ['Upper body', 'db-bench-press 3, seated-cable-row 3, chest-press-machine 2, lat-pulldown 3, lateral-raise 3, bicep-curl 2, overhead-tricep-extension 2'],
      ['Lower body B', 'leg-press 4, hip-thrust 3, seated-leg-curl 3, leg-extension 2, seated-calf-raise 3, hanging-knee-raise 3']],
  },
  strength: {
    2: [['Full body A', 'squat 3, bench-press 3, barbell-row 3, seated-leg-curl 2, cable-crunch 2'], ['Full body B', 'deadlift 2, ohp 3, squat 2, bench-press 2, lat-pulldown 3, cable-pallof-press 2']],
    3: [['Full body A', 'squat 3, bench-press 3, barbell-row 3, seated-leg-curl 2, cable-crunch 2'], ['Full body B', 'deadlift 2, ohp 3, squat 2, bench-press 2, lat-pulldown 3, cable-pallof-press 2'],
      ['Full body C', 'bench-press 3, squat 2, romanian-deadlift 3, seated-cable-row 3, lateral-raise 2, overhead-tricep-extension 2']],
    4: [['Lower body A', 'squat 3, romanian-deadlift 3, leg-press 2, seated-leg-curl 2, cable-crunch 3'], ['Upper body A', 'bench-press 3, barbell-row 3, incline-db-press 2, lat-pulldown 2, overhead-tricep-extension 2, bicep-curl 2'],
      ['Lower body B', 'deadlift 3, squat 2, leg-extension 2, machine-calf-raise 2, cable-pallof-press 2'], ['Upper body B', 'bench-press 3, ohp 2, lat-pulldown 3, seated-cable-row 2, lateral-raise 3, hammer-curl 2']],
  },
  fat: {
    2: [['Full body A', `squat 3, bench-press 3, lat-pulldown 3, seated-leg-curl 2, lateral-raise 2, cable-crunch 2, ${CARDIO} 25m`],
      ['Full body B', `romanian-deadlift 3, incline-db-press 3, seated-cable-row 3, leg-press 2, bicep-curl 2, overhead-tricep-extension 2, ${CARDIO} 25m`]],
    3: [['Full body A', `squat 3, bench-press 3, lat-pulldown 3, seated-leg-curl 2, lateral-raise 2, cable-crunch 2, ${CARDIO} 15m`],
      ['Full body B', `romanian-deadlift 3, incline-db-press 3, seated-cable-row 3, leg-press 2, bicep-curl 2, overhead-tricep-extension 2, ${CARDIO} 15m`],
      ['Full body C', `leg-press 2, db-bench-press 2, chest-supported-machine-row 2, lateral-raise 2, seated-leg-curl 2, overhead-tricep-extension 2, ${CARDIO} 15m`]],
    4: [['Upper body A', `${UPPER}, ${CARDIO} 20m`], ['Lower body A', LOWER], ['Upper body B', `${UPPER}, ${CARDIO} 20m`], ['Lower body B', LOWER]],
  },
  health: { 2: [['Full body A', 'leg-press 2, chest-press-machine 2, lat-pulldown 2, seated-leg-curl 2, machine-shoulder-press 2, cable-crunch 2'],
    ['Full body B', 'goblet-squat 2, chest-press-machine 2, chest-supported-machine-row 2, seated-leg-curl 2, lateral-raise 2, cable-pallof-press 2']] },
  new: {   // the first months, whatever the goal: machines, and three sets only where they pay off
    2: [['Full body A', 'leg-press 3, chest-press-machine 3, lat-pulldown 3, seated-leg-curl 2, lateral-raise 2, bicep-curl 2'],
      ['Full body B', 'goblet-squat 3, chest-press-machine 3, chest-supported-machine-row 3, seated-leg-curl 2, machine-shoulder-press 2, overhead-tricep-extension 2']],
    3: [['Full body A', 'leg-press 3, chest-press-machine 2, lat-pulldown 2, seated-leg-curl 2, lateral-raise 2, bicep-curl 2, crunches 2'],
      ['Full body B', 'goblet-squat 3, chest-press-machine 2, chest-supported-machine-row 2, seated-leg-curl 2, machine-shoulder-press 2, overhead-tricep-extension 2, machine-calf-raise 2'],
      ['Full body C', 'leg-press 3, chest-press-machine 2, lat-pulldown 2, seated-leg-curl 2, machine-reverse-fly 2, hammer-curl 2, overhead-tricep-extension 2']],
  },
};
WEEKS.fat[5] = WEEKS.fat[3];   // and two days of cardio
WEEKS.strength[5] = [...WEEKS.strength[4], ['Practice day', 'squat 2, bench-press 2, barbell-row 2, machine-reverse-fly 2']];

const SMALL = ['lateral-raise', 'cable-lateral-raise', 'face-pull', 'machine-reverse-fly', 'leg-extension', 'leg-curl', 'seated-leg-curl', 'machine-calf-raise', 'seated-calf-raise', 'pec-deck', 'cable-fly', 'hip-abduction', 'hip-adduction', 'shrug'];
/** One joint, little weight: more reps, less rest. */
const isSmall = e => ['arms', 'core'].includes(e.group) || SMALL.includes(e.id);
const HEAVY = { squat: [4, 6], 'front-squat': [4, 6], 'bench-press': [4, 6], deadlift: [4, 6], ohp: [4, 8], 'romanian-deadlift': [6, 8], 'barbell-row': [6, 10] };
function dose(id, me, was) {
  const e = ex(id), small = isSmall(e), first = me.level === 'new', strong = me.aim === 'strength';
  let r = small ? [10, 15] : [8, 12], rest = small ? 75 : me.aim === 'health' ? 90 : 120;
  if (strong && !small && first && ['leg-press', 'goblet-squat', 'chest-press-machine'].includes(id)) r = [6, 8];
  else if (strong && !small && !first && (HEAVY[id] || HEAVY[was])) { r = HEAVY[id] || [6, 8]; rest = 180; }
  else if (!first && me.aim !== 'health' && HEAVY[id]) r = [6, 10];
  return { reps: r[0], repsHi: r[1], rest };
}

// ---------- fitting it to the person ----------
const SQUAT_LIKE = ['squat', 'front-squat', 'goblet-squat'];
/** What to do instead when something hurts, best first. An empty list leaves the exercise out. */
const HURTS = {
  shoulder: { 'bench-press': ['db-bench-press', 'chest-press-machine'], 'incline-db-press': ['chest-press-machine', 'pec-deck'], ohp: ['machine-shoulder-press'], 'dumbbell-shoulder-press': ['machine-shoulder-press'], 'overhead-tricep-extension': ['tricep-pushdown'],
    'pull-up': ['lat-pulldown'], dips: ['chest-press-machine'], 'bench-dips': [], 'push-up': ['incline-push-ups', 'wall-push-ups'], 'knee-push-ups': ['wall-push-ups', 'incline-push-ups'], 'diamond-push-ups': ['incline-push-ups', 'wall-push-ups'] },
  back: { 'barbell-row': ['chest-supported-machine-row', 'seated-cable-row'], squat: ['leg-press', 'hack-squat'], deadlift: ['seated-leg-curl', 'hip-thrust'], 'romanian-deadlift': ['seated-leg-curl', 'hip-thrust'], ohp: ['machine-shoulder-press'], 'front-squat': ['leg-press', 'hack-squat'], superman: ['bird-dog'], 'bicycle-crunch': ['dead-bug', 'bird-dog'], 'flutter-kicks': ['dead-bug', 'bird-dog'], crunches: ['dead-bug'], 'cable-crunch': ['cable-pallof-press', 'dead-bug'] },
  knee: { 'jumping-jacks': ['bicycle-crunch', 'dead-bug', 'bird-dog'], 'high-knees': ['flutter-kicks', 'dead-bug', 'bird-dog'], 'jump-squat': ['glute-bridge'], 'bodyweight-reverse-lunge': ['glute-bridge'], lunge: ['glute-bridge'], 'side-lunge': ['glute-bridge'] },
};
/** On the list of something that hurts this person. */
const sore = (id, me = db.settings.me) => !!me && me.pain.some(p => HURTS[p][id]);
/**
 * Change exercises, never the number of sets: pain comes first, then what the person picked, then how they squat.
 * Each changed item keeps `was` and `why`. `extra` holds the changes that only make sense at home.
 */
function fit(items, me, extra = {}) {
  const out = items.map(i => ({ ...i })), free = (i, id) => !out.some(q => q !== i && q.ex === id);
  const to = (i, id, why) => { i.was = i.was || i.ex; i.ex = id; i.why = why; if (i.was === id) { delete i.was; delete i.why; } };
  const change = (rule, why, drop) => { for (const i of [...out]) { const list = rule(i); if (!list) continue; const id = list.find(x => free(i, x)); if (id) to(i, id, why); else if (drop) out.splice(out.indexOf(i), 1); } };
  if (me.raised === false && me.aim !== 'strength' && ['heels', 'fold'].includes(me.squat)) change(i => (SQUAT_LIKE.includes(i.ex) ? (me.squat === 'fold' && me.level !== 'new' ? ['hack-squat', 'leg-press'] : ['leg-press', 'hack-squat']) : extra[i.ex]), 'easier to do well with the way you squat');
  const picked = i => (me.swap[i.ex] && !sore(me.swap[i.ex], me) ? [me.swap[i.ex]] : null);
  change(picked, 'your choice');
  // twice, as what replaces one sore spot may load another
  for (let n = 0; n < 2; n++) for (const p of me.pain) change(i => HURTS[p][i.ex] && HURTS[p][i.ex].filter(id => !sore(id, me)), `easier on your ${PAINS[p].toLowerCase()}`, true);
  change(i => (i.why === 'your choice' ? null : picked(i)), 'your choice');
  return out;
}
/** The sessions of the week in the order they are done, or none when there are no answers yet. */
function myPlan(me = db.settings.me) {
  if (!me) return [];
  const table = WEEKS[me.aim === 'health' ? 'health' : me.level === 'new' ? 'new' : me.aim], most = Math.max(...Object.keys(table).map(Number)), lifts = table[Math.min(most, Math.max(2, me.days))];
  const walk = me.pain.includes('knee') ? 'stationary-bike' : CARDIO;
  const list = lifts.map(([name, text]) => {
    const parts = text.split(', ').map(t => t.split(' ')).map(([id, n]) => (n.endsWith('m') ? { ex: walk, sets: 1, secs: parseInt(n) * 60, rest: 0 } : { ex: id, sets: +n }));
    if (me.level === 'new' && me.aim === 'fat') parts.push({ ex: walk, sets: 1, secs: me.days > 3 ? 900 : 1200, rest: 0 });
    const items = fit(parts, me).map(i => (i.secs ? i : { ...i, ...dose(i.ex, me, i.was) }));
    const other = items.find(i => ex(i.ex).group !== 'shoulders' && !ex(i.ex).muscles.some(m => ex(items[0].ex).muscles.includes(m)));
    if (me.level === 'exp' && me.aim === 'muscle') for (const i of [items[0], other]) if (i && items.reduce((a, q) => a + q.sets, 0) < 20) i.sets++;
    return { name, items };
  });
  // one range per exercise all week, the heaviest, as its sessions are compared with each other
  const low = {}, sets = list.flatMap(s => s.items).filter(i => i.reps);
  for (const i of sets) if (!low[i.ex] || i.reps < low[i.ex].reps) low[i.ex] = { reps: i.reps, repsHi: i.repsHi, rest: i.rest };
  for (const i of sets) Object.assign(i, low[i.ex]);
  // more days than lifting sessions: cardio in between
  const spare = Math.max(0, me.days - Math.max(2, lifts.length)), order = [];
  list.forEach((s, i) => { order.push(s); if (i < spare) order.push(null); }); while (order.filter(x => !x).length < spare) order.push(null);
  let n = 0;
  return order.map(s => s || { name: spare > 1 ? `Cardio ${++n}` : 'Cardio', cardio: true, items: [{ ex: walk, sets: 1, secs: 2400, rest: 0 }] }).map(s => ({ id: 'my-' + s.name.toLowerCase().replace(/ /g, '-'), blurb: s.cardio ? 'Brisk enough to talk but not to sing. Any other cardio is as good.' : '', ...s }));
}
/** How often the whole list is gone through in a week: with one day a week the two sessions take turns. */
const planPace = me => me.days / myPlan(me).length;
/** Two sets of three exercises, the big lifts first, for the days without time. */
const shortOf = p => { const l = p.items.filter(i => i.reps && ex(i.ex).group !== 'core'), big = l.filter(i => !isSmall(ex(i.ex))); return [...big, ...l.filter(i => !big.includes(i))].slice(0, 3).map(i => ({ ...i, sets: 2 })); };

/** Exercises that can stand in for each other set for set. */
const SIMILAR = [['squat', 'leg-press', 'hack-squat', 'goblet-squat', 'front-squat', 'bulgarian-split-squat'], ['bench-press', 'db-bench-press', 'chest-press-machine', 'incline-db-press'], ['ohp', 'dumbbell-shoulder-press', 'machine-shoulder-press'],
  ['lat-pulldown', 'assisted-pull-ups', 'pull-up'], ['barbell-row', 'seated-cable-row', 'chest-supported-machine-row', 'single-arm-db-row'], ['romanian-deadlift', 'deadlift'], ['seated-leg-curl', 'leg-curl'], ['bicep-curl', 'hammer-curl', 'cable-curl', 'barbell-curl', 'preacher-curl'],
  ['overhead-tricep-extension', 'tricep-pushdown', 'skull-crusher'], ['lateral-raise', 'cable-lateral-raise'], ['machine-reverse-fly', 'face-pull'], ['cable-fly', 'pec-deck'], ['machine-calf-raise', 'seated-calf-raise'], ['cable-crunch', 'crunches', 'reverse-crunches', 'dead-bug'], ['cable-pallof-press', 'dead-bug'],
  ['incline-treadmill-walk', 'stationary-bike', 'elliptical-trainer', 'rowing-machine', 'stair-climber']];
const similarTo = id => (SIMILAR.find(l => l.includes(id)) || []).filter(x => x !== id);

// ---------- at home ----------
const PUSH_LADDER = ['wall-push-ups', 'incline-push-ups', 'knee-push-ups', 'push-up', 'diamond-push-ups'], LEG_LADDER = ['bodyweight-squat', 'bodyweight-reverse-lunge', 'lunge'];
const LEG_WORK = [...LEG_LADDER, 'wall-sit', 'glute-bridge', 'single-leg-glute-bridge'];
/**
 * How far up a ladder: two sessions in a row with these exercises that were too easy go one step up, two too hard one down.
 * Sessions that are meant to be easy say nothing, nor do push-ups from before the last answer about them.
 */
function homeStep(ladder) {
  let n = 0, run = 0;
  const push = ladder === PUSH_LADDER, from = push ? db.settings.me?.pushAt || 0 : 0;
  for (const w of db.workouts) { if (w.type !== 'home' || !w.felt || w.start < from || w.prog === 'home-barely' || (push && w.prog === 'home-standing') || !w.items.some(i => ladder.includes(i.ex))) continue; const d = { easy: 1, right: 0, hard: -1 }[w.felt]; run = d && Math.sign(run) === d ? run + d : d; if (Math.abs(run) === 2) { n = Math.max(-3, Math.min(4, n + d)); run = 0; } }
  return n;
}
function homeVersion(p, me = db.settings.me, step = homeStep(LEG_WORK), arms = homeStep(PUSH_LADDER)) {
  if (!me && !step && !arms) return p;
  const push = me?.push || '', has = id => p.items.some(i => i.ex === id), at = (l, n) => l[Math.max(0, Math.min(l.length - 1, n))];
  const rung = work => ({ 0: 0, 1: 1, 8: work <= 20 ? 3 : 1, 12: 3 }[push] ?? 3) + arms;
  let items = p.items.map(i => {
    let id = i.ex;
    if (id === 'push-up') id = at(PUSH_LADDER, rung(i.work));
    else if (id === 'knee-push-ups') { const main = Math.max(0, Math.min(4, rung(p.items.find(q => q.ex === 'push-up')?.work || i.work))); id = PUSH_LADDER[main ? main - 1 : 1]; }
    else if (id === 'bodyweight-squat' && step > 0 && i.work >= 40) { const up = at(LEG_LADDER, step); id = has(up) ? at(LEG_LADDER, step + 1) : up; }
    else if (id === 'glute-bridge' && step > 0 && i.work >= 40) id = 'single-leg-glute-bridge';
    return id === i.ex || (id !== i.ex && has(id) && !PUSH_LADDER.includes(id)) ? { ...i } : { ...i, ex: id };
  });
  if (me) items = fit(items, me, { 'bodyweight-squat': ['bodyweight-reverse-lunge', 'wall-sit'], 'squat-pulse': ['wall-sit'], 'jump-squat': ['wall-sit'] });
  if (p.id === 'home-standing') items = items.filter(i => i.ex !== 'glute-bridge');   // promises not to go down on the floor
  return { ...p, items, quiet: p.quiet || !items.some(i => ['jumping-jacks', 'high-knees', 'jump-squat'].includes(i.ex)), rounds: Math.min(4, p.rounds + (p.energy > 1 && (has('push-up') ? arms : step) > 2 ? 1 : 0)) };
}
const homePrograms = () => { const step = homeStep(LEG_WORK), arms = homeStep(PUSH_LADDER); return HOME_PROGRAMS.map(p => homeVersion(p, db.settings.me, step, arms)); };
const gymPrograms = () => [...myPlan(), ...GYM_PROGRAMS];

// ---------- words for the exercise card ----------
/** A cue that belongs to this person and this exercise. */
function cue(id, home) {
  const me = db.settings.me, e = ex(id);
  if (home && id === 'single-arm-db-row') return 'No dumbbell? Fill a backpack, close it and hold the top handle.';
  if (!me) return '';
  const knee = me.pain.includes('knee') && e.group === 'legs' && e.muscles.includes('quadriceps') ? 'Only as deep as your knees stay comfortable.' : '', and = t => (knee ? t + ' ' + knee : t);
  if ([...SQUAT_LIKE, 'bodyweight-squat'].includes(id) && ['heels', 'fold'].includes(me.squat)) return and(me.raised === false ? 'Only as deep as your heels stay down and your back keeps its shape.' : `Heels on a firm ${home ? 'book' : 'plate'} about 3 cm thick, feet wider than your shoulders, toes turned out.`);
  if (id === 'hack-squat' && me.squat === 'heels') return and('Feet higher on the platform, so your ankles bend less.');
  return knee;
}
/** When to stop a set. Muscle grows a little more close to failure, strength does not need it. */
function effort(e, hi) {
  const me = db.settings.me;
  if (me && (me.level === 'new' || me.aim === 'health')) return 'Stop when you could do 2 or 3 more';
  return hi >= 12 && (isSmall(e) || !HEAVY[e.id]) ? 'Stop when you could do 1 or 2 more' : 'Stop when you could do 1 to 3 more';
}
/** Lighter sets before the first heavy one, for the first big lift of each half of the body. Text only, they are not logged. */
function warmUp(items, i) {
  const it = items[i], e = ex(it.ex), half = x => ex(x.ex).group === 'legs' || x.ex === 'deadlift', kg = it.sets.map(s => s.kg).filter(Boolean).sort((a, b) => b - a)[0];
  if (e.track !== 'w' || isAssist(e) || !it.lo || isSmall(e) || !kg || it.sets.some(s => s.done) || items.slice(0, i).some(q => q.lo && !isSmall(ex(q.ex)) && half(q) === half(it))) return '';
  const step = stepFor(e, kg), low = usesPlates(e) ? db.settings.bar : step, at = f => Math.max(low, Math.round(kg * f / step) * step);
  if (at(.5) >= kg) return '';
  return `Warm up with ${fmt(at(.5))} kg × 6` + (it.hi <= 8 && at(.75) > at(.5) && at(.75) < kg ? `, then ${fmt(at(.75))} kg × 3` : '');
}

// ---------- counting sets the way the studies do ----------
const PARTS = { Chest: ['chest'], Back: ['lats', 'upper back'], Shoulders: ['side shoulders', 'rear shoulders'], Biceps: ['biceps'], Triceps: ['triceps'], Quads: ['quadriceps'], Hamstrings: ['hamstrings'], Glutes: ['glutes'], Calves: ['calves', 'lower calves'], Core: ['abs', 'obliques', 'deep abs'] };
/** 1 for a muscle an exercise is meant for, a half for one that helps. Squats and presses hardly train hamstrings and calves, so those two only count directly. */
function credit(e, part) {
  if (['cardio', 'stretch'].includes(e.group)) return 0;
  const has = l => l.some(m => PARTS[part].includes(m));
  return has(e.muscles) ? 1 : has(e.also) && !['Hamstrings', 'Calves'].includes(part) ? .5 : 0;
}
const setsPer = list => Object.fromEntries(Object.keys(PARTS).map(p => [p, list.reduce((a, [id, n]) => a + n * credit(ex(id), p), 0)]));
/** The lighter sets before the first one at the top weight are warm-ups. */
function working(e, sets) {
  if (e.track !== 'w' || isAssist(e)) return sets;
  const top = Math.max(...sets.map(s => s.kg || 0)), at = sets.findIndex(s => (s.kg || 0) === top);
  return sets.filter((s, i) => i >= at || (s.kg || 0) >= .8 * top);
}
const planWeek = me => { const pace = planPace(me), all = setsPer(myPlan(me).flatMap(p => p.items.filter(i => i.reps).map(i => [i.ex, i.sets]))); return Object.fromEntries(Object.entries(all).map(([k, n]) => [k, n * pace])); };
/** Hard sets per muscle over the last seven days, beside what the plan holds. Timed home sets count only when they were said to be hard enough. */
function volume() {
  const from = midnight(Date.now()); from.setDate(from.getDate() - 6);
  const list = db.workouts.filter(w => w.start >= from.getTime() && (w.type === 'gym' || ['right', 'hard'].includes(w.felt))).flatMap(w => w.items.map(i => [i.ex, working(ex(i.ex), i.sets).length]));
  const have = setsPer(list), want = db.settings.me ? planWeek(db.settings.me) : null;
  return Object.keys(PARTS).map(part => ({ part, sets: have[part], plan: want ? want[part] : null }));
}
/** Minutes of cardio a week inside the plan. */
const planCardio = me => Math.round(myPlan(me).flatMap(p => p.items).reduce((a, i) => a + (i.secs || 0), 0) / 60 * planPace(me));

// ---------- whose turn it is ----------
function planNext() {
  const list = myPlan(); if (!list.length) return null;
  const last = [...db.workouts].reverse().find(w => list.some(p => p.id === w.prog)), ran = w => w.prog === 'home-cardio' || w.items.some(i => ex(i.ex).group === 'cardio' && i.sets.reduce((a, s) => a + (s.secs || 0), 0) >= 600);
  let at = last ? (list.findIndex(p => p.id === last.prog) + 1) % list.length : 0, cardio = last ? db.workouts.filter(w => w.start > last.start && ran(w)).length : 0;
  while (list[at].cardio && last && (cardio-- > 0 || daysSince(last.start) >= 4)) at = (at + 1) % list.length;   // any other cardio is as good, and most of it is never logged
  const p = list[at];
  const eve = midnight(Date.now()); eve.setDate(eve.getDate() - 1);
  const did = setsPer(db.workouts.filter(w => w.start >= eve.getTime() && w.type === 'gym').flatMap(w => w.items.map(i => [i.ex, working(ex(i.ex), i.sets).length]))), will = setsPer(p.items.filter(i => i.reps).map(i => [i.ex, i.sets]));
  const same = Object.keys(PARTS).filter(k => did[k] >= 3 && will[k] >= 3 && k !== 'Core').slice(0, 2);
  return { p, why: same.length ? `Your ${listText(same.map(s => s.toLowerCase()))} worked hard in the last day, so resting first is fine too` : `Session ${at + 1} of ${list.length} in your plan` };
}
/** Now and then the plan no longer fits: past the beginner phase, or fewer days than planned. */
function planHint() {
  const me = db.settings.me; if (!me) return null;
  const gym = db.workouts.filter(w => w.type === 'gym' && !(w.prog || '').startsWith('my-cardio')), need = Math.min(me.days, myPlan(me).filter(p => !p.cardio).length), age = daysSince(me.since), in8 = gym.filter(w => w.start >= me.since && daysSince(w.start) < 56).length;
  if (me.level === 'new' && me.aim !== 'health' && age >= 56 && in8 >= .75 * 8 * need) return { text: 'Eight steady weeks. You are ready for the full plan, built around free weights.', label: 'Move up', set: { level: 'mid' } };
  const week = weekStart(Date.now()), count = n => { const a = weekStart(week - n * 7 * DAY + DAY / 2), b = weekStart(week - (n - 1) * 7 * DAY + DAY / 2); return gym.filter(w => w.start >= a && w.start < b).length; }, two = [count(1), count(2)], days = Math.max(1, Math.round((two[0] + two[1]) / 2));
  if (me.since < weekStart(week - 14 * DAY + DAY / 2) + DAY && me.days > 1 && two.every(n => n > 0 && n < need) && days < need) return { text: `You made it ${two[0] !== two[1] ? `${Math.min(...two)} to ${Math.max(...two)} times` : two[0] === 1 ? 'once' : two[0] + ' times'} a week lately. A plan for ${days} ${days === 1 ? 'day' : 'days'} trains everything in that time.`, label: `Plan for ${days} ${days === 1 ? 'day' : 'days'}`, set: { days } };
  return null;
}

// ---------- what this is based on ----------
/** Each study was looked up on PubMed. The grade says how sure the finding is, not how important it is. */
const SCIENCE = [
  { title: 'Sets per week', grade: 'Moderate', text: 'More hard sets build more muscle, with less and less extra. About 4 per muscle a week already works, 10 to 20 works better, and beyond 20 there is little to gain. Helping muscles count for half. The steps by experience are coaching habit.', refs: [['ACSM position stand 2026', 41843416], ['Pelland 2026', 41343037], ['Baz-Valle 2022', 35291645]] },
  { title: 'Weight and reps', grade: 'Strong', text: 'For muscle, any weight works if the set is hard. For strength, heavy sets of few reps work better.', refs: [['Lopez 2021', 33433148], ['ACSM position stand 2026', 41843416]] },
  { title: 'Full body or split', grade: 'Strong', text: 'With the same weekly sets both give the same result. So your number of days decides, not fashion.', refs: [['Ramos-Campo 2024', 38595233]] },
  { title: 'How hard', grade: 'Moderate', text: 'Stopping 1 to 3 reps before failure is enough. Going closer helps muscle a little and strength not at all.', refs: [['Robinson 2024', 38970765], ['Refalo 2023', 36334240]] },
  { title: 'Going up', grade: 'Moderate', text: 'First more reps, then more weight: both count as progress. A large jump asks for extra reps first, which is coaching habit.', refs: [['Plotkin 2022', 36199287], ['Chaves 2024', 38286426]] },
  { title: 'Rest between sets', grade: 'Weak', text: 'Over a minute seems slightly better for muscle. Studies disagree on strength. Start the next set when you feel ready.', refs: [['Singer 2024', 39205815], ['ACSM position stand 2026', 41843416]] },
  { title: 'Losing fat', grade: 'Moderate', text: 'Food decides most of it. In people with overweight, exercise while eating less prevented almost half of the lean mass loss. Keeping your weights up is coaching habit. Eating more than about 500 kcal a day below your needs works against that.', refs: [['Deller 2026', 42144246], ['Murphy and Koehler 2022', 34623696]] },
  { title: 'Protein', grade: 'Moderate', text: 'About 1.6 g per kg of body weight a day is enough to grow; more adds little. With kidney disease, ask your doctor first.', refs: [['Morton 2018', 28698222]] },
  { title: 'Cardio', grade: 'Strong', text: '150 to 300 minutes a week at a pace where you can still talk, plus two strength days, is the advice for every adult. It does not cost you muscle.', refs: [['WHO guidelines 2020', 33239350], ['Schumann 2022', 34757594]] },
  { title: 'Your build', grade: 'Weak', text: 'Ankles and proportions can change which squat feels right, and raised heels help stiff ankles. No study shows that matching exercises to your proportions builds more muscle, or that tall, short, slim or heavy people need other sets or reps. So your build changes the exercises here, never the amount. What replaces an exercise that hurts is coaching habit, not a study result.', refs: [['Ghasemi 2026', 41612762], ['Gomes 2022', 32022631], ['Fuglsang 2017', 28301442], ['Haugen 2023', 37582807]] },
  { title: 'Body types', grade: 'Not supported', text: 'Ectomorph, mesomorph and endomorph do not tell you how to train. No study of adults was found that tested it for lifting, so the app does not ask.', refs: [] },
  { title: 'Women and men', grade: 'Strong', text: 'Relative gains are much the same, so the plan is the same.', refs: [['Refalo 2025', 40028215]] },
  { title: 'Training at home', grade: 'Weak', text: 'Push-ups and one-leg squat moves can build muscle when the last reps are hard. The studies are small. Without weights there is little for your back and biceps, so a loaded backpack helps, and the gym helps more.', refs: [['Kikuchi 2017', 29541130], ['Wei 2023', 37598268]] },
  { title: 'After a break', grade: 'Weak', text: 'Three weeks off cost untrained young men no measurable muscle or strength, and lost ground comes back fast. The lighter restart is a precaution.', refs: [['Ogasawara 2011', 21771261], ['Halonen 2024', 39364857]] },
];
