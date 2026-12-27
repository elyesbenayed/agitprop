// The rules that need no page: suggestions, summaries and merge(). Run: node tests/rules.test.js
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
const page = vm.createContext({ console, setTimeout, clearTimeout }); page.window = page;
for (const f of ['data', 'programs', 'store', 'coach']) vm.runInContext(fs.readFileSync(path.join(__dirname, `../web/${f}.js`), 'utf8'), page, { filename: f });
const run = code => vm.runInContext(code, page), json = code => JSON.parse(run(`JSON.stringify(${code})`));
run(`const prog = id => [...GYM_PROGRAMS, ...HOME_PROGRAMS].find(p => p.id === id);
  const session = (id, prog1, ago, items) => { const start = Date.now() - ago * DAY; return { id, prog: prog1, type: 'gym', name: 'x', start, end: start + 36e5, items: items || itemsFromPlan(prog(prog1).items).map(i => ({ ...i, sets: i.sets.map(s => ({ ...s, kg: 50, done: true })) })) }; };`);

// what to do next
const next = list => { run(`db = sanitize({ workouts: [${list}] })`); return json('[nextUp().p.id, nextUp().why, lazyFor(nextUp().p).p.id]'); };
assert.equal(next('')[0], 'gym-full');
assert.deepEqual(next(`session('a', 'gym-push', 2), session('b', 'gym-pull', 1)`), ['gym-legs', 'No legs logged yet', 'home-legs']);
assert.deepEqual(json('muscles().map(m => [m.group, m.sets, m.daysSince])'), [['chest', 7, 2], ['back', 10, 1], ['shoulders', 9, 1], ['arms', 8, 1], ['legs', 0, null], ['core', 0, null]]);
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
