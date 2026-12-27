// The rules that need no page: suggestions, summaries and merge(). Run: node tests/rules.test.js
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
const page = vm.createContext({ console, setTimeout, clearTimeout }); page.window = page;
for (const f of ['data', 'programs', 'store', 'plan', 'coach']) vm.runInContext(fs.readFileSync(path.join(__dirname, `../web/${f}.js`), 'utf8'), page, { filename: f });
const run = code => vm.runInContext(code, page), json = code => JSON.parse(run(`JSON.stringify(${code})`));
run(`const prog = id => [...GYM_PROGRAMS, ...HOME_PROGRAMS].find(p => p.id === id);
  const session = (id, prog1, ago, items) => { const start = Date.now() - ago * DAY; return { id, prog: prog1, type: 'gym', name: 'x', start, end: start + 36e5, items: items || itemsFromPlan(prog(prog1).items).map(i => ({ ...i, sets: i.sets.map(s => ({ ...s, kg: 50, done: true })) })) }; };`);

// what to do next
const next = list => { run(`db = sanitize({ workouts: [${list}] })`); return json('[nextUp().p.id, nextUp().why, lazyFor(nextUp().p).p.id]'); };
assert.equal(next('')[0], 'gym-full');
assert.deepEqual(next(`session('a', 'gym-push', 2), session('b', 'gym-pull', 1)`), ['gym-legs', 'No legs logged yet', 'home-legs']);
assert.deepEqual(json('muscles().map(m => [m.group, m.sets, m.daysSince])'), [['chest', 7, 2], ['back', 8, 1], ['shoulders', 9, 1], ['arms', 8, 1], ['legs', 0, null], ['core', 0, null]]);
assert.deepEqual(next(`session('a', 'gym-push', 6), session('b', 'gym-pull', 4), session('c', 'gym-legs', 2)`), ['gym-push', 'Chest last trained 6 days ago', 'home-pushups']);

// following the card gives every part of the split its turn, whatever the pace
for (const gap of [3.5, 2.3, 1.75]) assert.deepEqual(json(`(() => { const real = Date.now, t0 = real(), done = []; db = sanitize({ workouts: [session('w0', 'gym-push', 0)] });
  for (let i = 1; i <= 12; i++) { Date.now = () => t0 + i * ${gap} * DAY; const { p } = nextUp(); done.push(p.id.slice(4)); db.workouts.push(session('w' + i, p.id, 0)); }
  Date.now = real; return done; })()`).slice(0, 6), ['pull', 'legs', 'push', 'pull', 'legs', 'push'], `every ${gap} days`);

// six weeks at three a week, following the card: what gets suggested
const follow = (routines, first) => { const list = json(`(() => { const real = Date.now, t0 = real(), done = []; db = sanitize({ workouts: ${first}, routines: ${routines} });
  for (let i = 1; i <= 18; i++) { Date.now = () => t0 + i * 2.33 * DAY; const { p, why } = nextUp(); done.push([p.name, why]); db.workouts.push(session('w' + i, p.id, 0, itemsFromPlan(p.items).map(x => ({ ...x, sets: x.sets.map(s => ({ ...s, done: true })) })))); }
  Date.now = real; return done; })()`); return list; };
const own = (id, name, from) => `{ ...clone(prog('${from}')), id: '${id}', name: '${name}' }`, times = l => l.reduce((a, [n]) => ({ ...a, [n]: (a[n] || 0) + 1 }), {});
const three = times(follow(`[${own('a', 'Mine A', 'gym-push')}, ${own('b', 'Mine B', 'gym-push')}, ${own('c', 'Mine C', 'gym-legs')}]`, '[]')); assert(three['Mine A'] >= 4 && three['Mine B'] >= 4 && three['Mine C'] >= 6, 'every own routine gets its turn');
assert.deepEqual(Object.keys(times(follow(`[${own('a', 'My push', 'gym-push')}]`, `[session('x', 'gym-push', 5), session('y', 'a', 1, itemsFromPlan(prog('gym-push').items)), session('z', 'gym-legs', 3)]`))).sort(), ['Legs', 'My push', 'Pull'], 'an own version replaces the ready-made one');
assert.deepEqual(next(`{ ...session('a', 'gym-push', 6), prog: 'p1' }, { ...session('b', 'gym-pull', 3), prog: 'p2' }, { ...session('c', 'gym-legs', 1), prog: 'p3' }`).slice(0, 2), ['gym-push', 'Chest last trained 6 days ago'], 'prepared sessions count too');

// the home session varies
assert.equal(json(`(() => { db = emptyDb(); const seen = new Set(); for (let i = 0; i < 4; i++) { const { p } = lazyFor(nextUp().p); seen.add(p.id); db.workouts.push({ ...session('h' + i, p.id, 0, []), type: 'home' }); } return seen.size; })()`), 4);

// the next weight, for a range of 6 to 8 reps
const sets = (kg, ...reps) => JSON.stringify(reps.map(n => ({ kg, reps: n, secs: null, done: true })));
const advice = (...past) => { run(`db = sanitize({ workouts: [${past.map((s, i) => `session('w${i}', '', ${9 - i}, [{ ex: 'bench-press', sets: ${s} }])`)}] })`); return json(`advice('bench-press', 6, 8)`)?.kg ?? null; };
assert.equal(advice(sets(60, 8, 8, 8)), 62.5);
assert.equal(advice(sets(60, 8, 7, 8)), null);
assert.equal(advice(sets(60, 5, 5, 4), sets(60, 5, 4, 4)), 55, 'short twice running');
assert.equal(advice(sets(60, 8, 8), sets(60, 5, 4)), null, 'one bad day changes nothing');
assert.deepEqual([20, 22.5, 15].map(kg => advice(sets(kg, 4, 4), sets(kg, 4, 4))), [null, 20, 12.5], 'never lighter than the bar');

// what a new workout is filled in with: the reps of last time, within what the plan asks for
const filled = (reps, ...plan) => { run(`db = sanitize({ workouts: [session('a', '', 2, [{ ex: '${plan[0]}', sets: ${sets(60, ...reps)} }])] })`); return json(`itemFromPlan({ ex: '${plan[0]}', sets: 3, reps: ${plan[1]}, repsHi: ${plan[2]} }).sets.map(s => s.reps)`); };
assert.deepEqual(filled([8, 7, 5], 'bench-press', 6, 8), [8, 7, 5]); assert.deepEqual(filled([12, 9], 'bench-press', 6, 8), [8, 8, 8]);
assert.deepEqual(filled([15, 14], 'push-up', 8, 12), [15, 14, 14]); assert.deepEqual(json(`(db = emptyDb(), itemFromPlan({ ex: 'squat', sets: 2, reps: 6, repsHi: 8 }).sets.map(s => s.reps))`), [6, 6]);

// a big step asks for extra reps first, unless the log shows a smaller one; a break makes everything lighter
const next2 = (id, lo, hi, days, ...past) => { run(`db = sanitize({ workouts: [${past.map((s, i) => `session('w${i}', '', ${days} + ${(past.length - 1 - i) * 7}, [{ ex: '${id}', sets: ${s} }])`)}] })`); return json(`[advice('${id}', ${lo}, ${hi}), itemFromPlan({ ex: '${id}', sets: 2, reps: ${lo}, repsHi: ${hi} }).sets.map(s => [s.kg, s.reps])]`); };
let [tip, box] = next2('lateral-raise', 10, 15, 3, sets(5, 15, 15)); assert.deepEqual([tip.kg, tip.aim, box], [undefined, 18, [[5, 15], [5, 15]]]);
[tip, box] = next2('lateral-raise', 10, 15, 3, sets(5, 18, 18)); assert.deepEqual([tip.kg, box], [6, [[5, 18], [5, 18]]]);
[tip] = next2('chest-press-machine', 8, 12, 3, sets(28, 12, 12), sets(30, 12, 12)); assert.equal(tip.kg, 32, 'this machine has 2 kg steps');
for (const [days, kg] of [[21, 82.5], [22, 70], [100, 62.5], [400, 55]]) { [tip, box] = next2('bench-press', 6, 8, days, sets(80, 8, 8)); assert.equal(tip.kg, kg, `${days} days off`); if (days > 21) assert.deepEqual(box, [[kg, 8], [kg, 8]]); }
[tip, box] = next2('assisted-pull-ups', 6, 8, 40, sets(20, 6, 6)); assert(tip.kg > 20 && box[0][0] === tip.kg, 'more help, not less');
[tip] = next2('bench-press', 6, 8, 1, ...Array(4).fill(sets(60, 7, 7))); assert.match(tip.why, /No progress/); [tip] = next2('bench-press', 6, 8, 1, ...[6, 7, 7, 7].map(n => sets(60, n, 7))); assert.equal(tip, null);

// the plan holds for every set of answers
run(`var me = (o = {}) => cleanMe({ aim: 'muscle', level: 'mid', days: 3, squat: 'ok', raised: null, push: '', pain: [], swap: {}, since: 1, ...o }), plan = o => { db = emptyDb(); db.settings.me = me(o); return myPlan(); }, ids = o => plan(o).map(p => p.items.map(i => i.ex));
  // the same rules, asked at an earlier day: everything logged is moved closer by that many days
  var shifted = (at, f) => { const was = db.workouts; db.workouts = was.map(w => ({ ...w, start: w.start + at * DAY })); try { return f(); } finally { db.workouts = was; } }, planAt = at => shifted(at, () => planNext().p), breakAt = (id, when, at) => shifted(at, () => afterBreak(id, when + at * DAY));`);
const flaws = json(`(() => { const out = new Set(), sore = [[], ['shoulder'], ['back'], ['knee'], ['shoulder', 'back', 'knee']];
  for (const aim of Object.keys(AIMS)) for (const level of Object.keys(LEVELS)) for (const days of [1, 2, 3, 4, 5]) for (const [squat, raised] of [['ok', null], ['heels', false], ['fold', false]]) for (const pain of sore) {
    const l = plan({ aim, level, days, squat, raised, pain }), key = [aim, level, days, squat, pain].join(' '), say = t => out.add(key + ': ' + t), week = planWeek(db.settings.me);
    if (l.length !== Math.max(2, days) || new Set(l.map(p => p.id)).size !== l.length) say('sessions');
    for (const p of l) { const e = p.items.map(i => i.ex), lifts = p.items.filter(i => i.reps), n = lifts.reduce((a, i) => a + i.sets, 0), per = setsPer(lifts.map(i => [i.ex, i.sets]));
      if (new Set(e).size !== e.length || e.some(i => !EX[i])) say(p.name + ' ' + e); if (pain.some(k => e.some(i => HURTS[k][i]))) say('hurts ' + e);
      if (!p.cardio && (n < 8 || n > 20 || gymMinutes({ items: lifts }) > 60 || lifts.length < 4 || shortOf(p).length !== 3 || Object.values(per).some(x => x > 11))) say(p.name + ' ' + n); }
    if (days > 1) for (const k of ['Chest', 'Back', 'Quads', 'Hamstrings']) if (week[k] < 4) say(k + week[k]); if (Object.values(week).some(n => n > 20)) say('too much');
    for (const push of ['', 0, 1, 8, 12]) for (const step of [-2, 0, 2, 4]) for (const h of HOME_PROGRAMS) { const v = homeVersion(h, me({ aim, level, squat, raised, pain, push }), step), e = v.items.map(i => i.ex); if (new Set(e).size !== e.length || e.length < 3 || v.items.some(i => ex(i.ex).uni && i.work < 40)) say(h.id + ' ' + e); }
  } return [...out]; })()`);
assert.deepEqual(flaws, []);
assert.deepEqual(json('planWeek(me())'), { Chest: 9, Back: 10, Shoulders: 10.5, Biceps: 8.5, Triceps: 8.5, Quads: 10, Hamstrings: 9, Glutes: 11, Calves: 2, Core: 2 });
assert(json(`ids({ squat: 'heels', raised: true })`)[0].includes('squat')); assert.equal(json(`ids({ squat: 'heels', raised: false })`)[0][0], 'leg-press'); assert.equal(json(`ids({ squat: 'fold', raised: false })`)[0][0], 'hack-squat'); assert.equal(json(`ids({ aim: 'strength', squat: 'fold', raised: false })`)[0][0], 'squat', 'someone who wants a strong squat keeps it');
assert.deepEqual(json(`plan({ aim: 'strength', squat: 'heels', raised: false, pain: ['back'] })[0].items[0]`), { ex: 'leg-press', sets: 3, was: 'squat', why: 'easier on your lower back', reps: 6, repsHi: 8, rest: 180 });
assert.equal(json(`ids({ swap: { 'bench-press': 'chest-press-machine' } })`)[0][1], 'chest-press-machine'); assert.equal(json(`ids({ swap: { 'bench-press': 'db-bench-press', 'chest-press-machine': 'bench-press' }, pain: ['shoulder'] })`).flat().includes('bench-press'), false, 'pain beats a choice');
assert.deepEqual(json(`[cleanMe(null), cleanMe({ aim: 'constructor' }), cleanMe({ aim: 'fat', days: 99, level: 'x', squat: 5, pain: 'knee', swap: { squat: 'nope', __proto__: 1 }, since: 7 })]`), [null, null, { aim: 'fat', level: 'new', days: 5, squat: '', raised: null, push: '', pain: [], swap: {}, since: 7 }]);

// the sessions take turns, also after a skipped week, and a short one counts
assert.deepEqual(json(`(() => { const l = plan(), out = []; for (const [i, ago] of [20, 13, 11, 8, 6].entries()) { const { p } = nextUp(); out.push(p.name.slice(-1)); db.workouts.push(session('w' + i, '', ago, itemsFromPlan(i % 2 ? shortOf(p) : p.items).map(x => ({ ...x, sets: x.sets.map(s => ({ ...s, done: true })) })))); db.workouts[i].prog = p.id; } return [out.join(''), nextUp().why]; })()`), ['ABCAB', 'Session 3 of 3 in your plan']);
assert.match(json(`(() => { plan(); const p = myPlan()[0]; db.workouts = [{ ...session('a', '', 1, itemsFromPlan(p.items)), prog: p.id }]; return nextUp().why; })()`), /worked hard in the last day/);

// counting: helpers for half, no warm-ups, home only when it was hard
assert.deepEqual(json(`(() => { db = sanitize({ workouts: [session('a', '', 1, [{ ex: 'bench-press', sets: [[20, 8], [40, 5], [60, 8], [60, 8], [45, 12]].map(([kg, reps]) => ({ kg, reps })) }, { ex: 'squat', sets: [{ kg: 50, reps: 8 }] }]), { ...session('h', '', 1, [{ ex: 'push-up', sets: [{ secs: 30 }] }]), type: 'home' }] });
  const get = () => volume().filter(v => ['Chest', 'Triceps', 'Hamstrings', 'Quads'].includes(v.part)).map(v => v.sets), a = get(); db.workouts.find(w => w.type === 'home').felt = 'hard'; return [a, get()]; })()`), [[3, 1.5, 1, 0], [4, 2.5, 1, 0]]);

// home sessions follow the answers
const homes = (felt, push, did = ['push-up', 'bodyweight-squat']) => json(`(() => { db = sanitize({ workouts: ${JSON.stringify(felt)}.map((f, i) => ({ id: 'h' + i, type: 'home', start: 1000 + i, felt: f, items: ${JSON.stringify(did)}.map(ex => ({ ex, rest: 0, sets: [{ secs: 30, done: true }] })) })) }); db.settings.me = me({ push: ${push} }); return [homeStep(PUSH_LADDER), homePrograms().find(p => p.id === 'home-pushups').items[0].ex, homePrograms().find(p => p.id === 'home-legs').items[0].ex]; })()`);
assert.deepEqual(homes([], 0), [0, 'wall-push-ups', 'bodyweight-squat']); assert.deepEqual(homes(['easy'], 12), [0, 'push-up', 'bodyweight-squat']); assert.deepEqual(homes(['easy', 'easy'], 12), [1, 'diamond-push-ups', 'lunge']); assert.deepEqual(homes(['easy', 'right', 'easy', 'hard', 'hard'], 12), [-1, 'knee-push-ups', 'bodyweight-squat']); assert.deepEqual(homes(['easy', 'easy'], 12, ['glute-bridge']), [0, 'push-up', 'lunge'], 'easy legs say nothing about push-ups');

// when the plan stops fitting
const hint = (more, ...ago) => json(`(() => { plan({ since: Date.now() - 60 * DAY, ...${JSON.stringify(more)} }); db.workouts = ${JSON.stringify(ago)}.map((a, i) => session('w' + i, 'gym-full', a)); const h = planHint(); return h && h.set; })()`);
assert.deepEqual(hint({ level: 'new', days: 2 }, ...Array.from({ length: 12 }, (_, i) => 50 - i * 4)), { level: 'mid' }); assert.equal(hint({ level: 'new', days: 2 }, 50), null); assert.deepEqual(hint({ days: 4 }, 8, 7 + new Date().getDay() + 6, 15 + new Date().getDay())?.days < 4, true); assert.equal(hint({ days: 4 }), null, 'no word when nothing was logged');

assert.match(json(`(() => { plan({ days: 4, since: 1 }); db.workouts = [8, 15].map((a, i) => session('w' + i, 'gym-full', a + (new Date().getDay() + 6) % 7 - 1)); return planHint().text; })()`), /^You made it once a week lately\. A plan for 1 day /);
assert.equal(json(`(() => { plan({ aim: 'health', level: 'new', days: 2, since: Date.now() - 60 * DAY }); db.workouts = Array.from({ length: 16 }, (_, i) => session('w' + i, 'gym-full', 55 - i * 3)); return planHint(); })()`), null, 'health has no bigger plan to move up to');

// training steadily but seldom is not a break: a year of one session a week never makes a lift lighter
assert.deepEqual(json(`(() => { const bad = [];
  for (const aim of ['muscle', 'strength', 'fat']) for (const days of [2, 3, 4]) for (const gap of [7, 14, days < 4 ? 25 : 15]) { plan({ aim, days }); const top = {};
    for (let at = 364; at >= 0; at -= gap) { const p = planAt(at); for (const i of p.items) { if (!i.reps) continue; const l = lastSets(i.ex), kg = l ? l.sets[0].kg : 40, back = l && breakAt(i.ex, l.when, at); if (back && at < 364 - 7 * gap) bad.push([aim, days, gap, i.ex, at].join(' ')); } db.workouts.push({ ...session('w' + at, '', at, p.items.filter(i => i.reps).map(i => ({ ex: i.ex, sets: [{ kg: 40, reps: 10 }] }))), prog: p.id }); } }
  return bad; })()`), []);
assert.equal(json(`(() => { plan(); db.workouts = [session('a', '', 40, [{ ex: 'squat', sets: [{ kg: 80, reps: 8 }] }]), session('b', '', 30, [{ ex: 'squat', sets: [{ kg: 80, reps: 8 }] }])]; return afterBreak('squat', db.workouts[1].start); })()`), .9, 'a real break still restarts lighter');
assert.deepEqual(json(`[['machine-reverse-fly', 10], ['cable-fly', 7.5], ['goblet-squat', 12], ['bench-press', 80]].map(([id, kg]) => { db = emptyDb(); return lighter(ex(id), kg, .9); })`), [10, 7.5, 12, 70], 'a small weight is not halved');
[tip] = next2('bicep-curl', 10, 15, 1, sets(9, 15, 15), sets(10, 15, 15), sets(12, 15, 15)); assert.notEqual(tip.kg, 13, 'no 13 kg dumbbell');
[tip] = next2('bench-press', 6, 8, 1, sets(60, 7, 7)); assert.equal(tip, null);
assert.match(json(`(() => { db = sanitize({ workouts: Array.from({ length: 8 }, (_, i) => session('w' + i, '', 1 + i * 3, [{ ex: 'bench-press', sets: Array.from({ length: i % 2 ? 2 : 3 }, () => ({ kg: 60, reps: 7 })) }])) }); return advice('bench-press', 6, 8).why; })()`), /No progress in three weeks/, 'also at two or three times a week');

for (const [id, kg, lo, reps] of [['seated-leg-curl', 15, 10, 9], ['lateral-raise', 3, 10, 8]]) { [tip] = next2(id, lo, lo + 5, 1, sets(kg, reps, 7, 7), sets(kg, reps, 7, 7)); assert.equal(tip.kg, undefined, 'no yo-yo on light weights'); assert.match(tip.why, /step back/); }
assert.equal(json(`(() => { db = sanitize({ workouts: Array.from({ length: 6 }, (_, i) => session('w' + i, '', 1 + i * 7, [{ ex: 'bench-press', sets: Array.from({ length: i < 1 ? 4 : 3 }, () => ({ kg: 60, reps: 7 })) }])) }); return advice('bench-press', 6, 8); })()`), null, 'quiet right after a set was added');
[tip] = next2('dumbbell-shoulder-press', 8, 12, 1, sets(10, 17, 17)); assert.equal(tip.kg, 12);

// one range per exercise in a week; cardio days done elsewhere and holidays do not count against the plan
assert.deepEqual(json(`(() => { const out = new Set(); for (const aim of Object.keys(AIMS)) for (const level of Object.keys(LEVELS)) for (const days of [2, 3, 4, 5]) for (const pain of [[], ['back'], ['shoulder', 'back']]) { const seen = {}; for (const i of plan({ aim, level, days, pain }).flatMap(p => p.items)) if (i.reps) { if (seen[i.ex] && seen[i.ex] !== i.reps) out.add(i.ex); seen[i.ex] = i.reps; } } return [...out]; })()`), []);
assert.equal(json(`(() => { plan({ aim: 'health', days: 5, since: 1 }); const mon = (new Date().getDay() + 6) % 7; db.workouts = [2, 4, 9, 11].map(a => session('w' + a, 'my-full-body-a', a + mon, [])); return planHint(); })()`), null, 'both lifting days were done');
assert.equal(json(`(() => { plan({ since: 1 }); const mon = (new Date().getDay() + 6) % 7; db.workouts = [10].map(a => session('w' + a, 'gym-full', a + mon)); return planHint(); })()`), null, 'a week away is not a pace');
assert.deepEqual(json(`(() => { plan({ pain: ['knee'] }); const of = id => homePrograms().find(p => p.id === id); return [of('home-standing').items.some(i => i.ex === 'glute-bridge'), of('home-standing').items.length >= 4, of('home-cardio').quiet]; })()`), [false, true, true]);
assert.deepEqual(json(`(() => { const w = (prog, i) => ({ id: prog + i, type: 'home', prog, felt: 'easy', start: 1000 + i, items: [{ ex: 'incline-push-ups', sets: [] }, { ex: 'glute-bridge', sets: [] }] }); db = emptyDb(); db.workouts = [0, 1, 2, 3].flatMap(i => [w('home-standing', i), w('home-barely', i)]); const a = homeStep(PUSH_LADDER); db.workouts = [0, 1].map(i => w('home-pushups', i)); const b = homeStep(PUSH_LADDER); db.settings.me = me({ push: 8, pushAt: 5000 }); return [a, b, homeStep(PUSH_LADDER)]; })()`), [0, 1, 0]);

// any other cardio takes the place of the cardio day
assert.deepEqual(json(`(() => { plan({ aim: 'health', days: 3 }); const l = myPlan(), out = []; db.workouts = [{ ...session('a', '', 2, itemsFromPlan(l[0].items)), prog: l[0].id }]; out.push(planNext().p.name); db.workouts.push({ id: 'h', type: 'home', prog: 'home-cardio', start: Date.now() - DAY, items: [], m: 1 }); out.push(planNext().p.name); db.workouts = [{ ...session('a', '', 5, itemsFromPlan(l[0].items)), prog: l[0].id }]; out.push(planNext().p.name); return out; })()`), ['Cardio', 'Full body B', 'Full body B']);

// a sore spot is never swapped back in, and the squat cue keeps the knee in mind
assert.deepEqual(json(`(() => { plan({ pain: ['back'] }); const a = similarTo('leg-press').filter(id => !sore(id)); plan({ pain: ['knee'], squat: 'heels', raised: true }); return [a.includes('squat'), a.includes('front-squat'), /Heels on.*knees stay comfortable/.test(cue('squat'))]; })()`), [false, false, true]);

// a goal set on one device and a plan made on the other both survive
assert.deepEqual(json(`(() => { const phone = emptyDb(), pc = emptyDb(); phone.settings.me = me({ days: 2, pain: ['back'] }); phone.settings.meAt = phone.settings.m = 100; pc.settings.me = me(); pc.settings.meAt = 50; pc.settings.bar = 15; pc.settings.m = 110;
  for (let i = 0; i < 2; i++) { merge(pc, { prefs: prefsOf(phone) }); merge(phone, { prefs: prefsOf(pc) }); } return [phone, pc].map(d => [d.settings.bar, d.settings.me.days, d.settings.me.pain]).concat([merge(phone, { prefs: prefsOf(pc) }).prefs]); })()`), [[15, 2, ['back']], [15, 2, ['back']], false]);

// answers travel with the other settings; an app that does not know them leaves them alone
assert.deepEqual(json(`(() => { const a = emptyDb(), b = emptyDb(); a.settings.me = me({ since: 5 }); a.settings.m = 5; merge(b, { prefs: prefsOf(a) }); const one = b.settings.me?.since; merge(b, { prefs: { goal: 4, bar: 20, m: 6 } }); const two = [b.settings.goal, b.settings.me?.since]; merge(b, { prefs: { goal: 4, bar: 20, me: null, m: 7 } }); return [one, two, b.settings.me, 'me' in prefsOf(emptyDb())]; })()`), [5, [4, 5], null, false]);

// merge gives the same log in either order, and once is enough
run(`var a = sanitize({ workouts: [{ ...session('x', 'gym-push', 3), m: 10 }, { ...session('y', 'gym-push', 2), m: 20 }], gone: { z: 5 } });
  var b = sanitize({ workouts: [{ ...session('x', 'gym-legs', 3), m: 12 }, { ...session('z', 'gym-push', 1), m: 5 }], gone: { y: 20 }, settings: { goal: 5, m: 9 } });
  var one = clone(a), two = clone(b); merge(one, { ...b, prefs: prefsOf(b) }); merge(two, { ...a, prefs: prefsOf(a) });`);
const parts = n => json(`[${n}.workouts, ${n}.gone, prefsOf(${n})]`);
assert.deepEqual(parts('one'), parts('two'));
assert.deepEqual(json('[one.workouts.map(w => [w.id, w.m, w.prog]), one.gone, one.settings.goal]'), [[['x', 12, 'gym-legs']], { z: 5, y: 20 }, 5]);
assert.equal(run('merge(one, two).changed.length'), 0);

// putting something back beats its deletion, also when that deletion carries a later time than this clock
run(`db = sanitize({ workouts: [], gone: { x: Date.now() + 1e6 } }); put('workouts', session('x', 'gym-push', 1));`);
assert.deepEqual(json('[db.workouts.length, db.gone, db.workouts[0].m > Date.now() + 9e5]'), [1, {}, true]);
console.log('rules hold');
