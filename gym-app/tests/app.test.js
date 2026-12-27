// End-to-end check of the web app in Chromium. Run: node tests/app.test.js [screenshot-dir]
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const shots = process.argv[2];
const web = path.resolve(__dirname, '../web');
const url = 'file://' + web + '/index.html';

/** A PC to sync with, small enough to read here, but with the app's own merge(). */
function fakePc() {
  const page = vm.createContext({ console, setTimeout, clearTimeout }); page.window = page;
  for (const f of ['data', 'programs', 'store', 'plan']) vm.runInContext(fs.readFileSync(`${web}/${f}.js`, 'utf8'), page);
  const { emptyDb, merge } = vm.runInContext('({ emptyDb, merge })', page), pc = { log: emptyDb(), down: 0, asked: [] };
  const known = () => ({ ...pc.log.gone, ...Object.fromEntries([...pc.log.workouts, ...pc.log.routines].map(x => [x.id, x.m])) });
  pc.answer = text => {
    if (pc.down) return { status: pc.down === 'offline' ? 0 : pc.down, text: pc.down === 'offline' ? 'offline' : pc.down === 502 ? '' : '{"error":"x","detail":"The log on the PC cannot be read."}' };
    const b = JSON.parse(text), newer = ([id, m]) => !(b.have[id] >= m); pc.asked.push(b); merge(pc.log, b);
    const all = known(), mine = x => newer([x.id, x.m]), want = Object.keys(b.have).filter(id => b.have[id] > (all[id] || 0));
    return { status: 200, text: JSON.stringify({ v: 1, workouts: pc.log.workouts.filter(mine), routines: pc.log.routines.filter(mine), gone: Object.fromEntries(Object.entries(pc.log.gone).filter(newer)), prefs: { goal: pc.log.settings.goal, bar: pc.log.settings.bar, m: pc.log.settings.m || 0 }, want, at: 1 }) };
  };
  pc.give = other => merge(pc.log, other);
  return pc;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 384, height: 780 }, hasTouch: true, isMobile: true });
  // Stand-in for the Android bridge, backed by localStorage so reloads behave like restarts.
  await ctx.addInitScript(() => {
    window.calls = [];
    const log = n => (...a) => { window.calls.push([n, ...a]); };
    window.Native = { load: () => localStorage.getItem('f') || '', save: t => { localStorage.setItem('f', t); return true; } };
    for (const n of ['keepAwake', 'vibrate', 'scheduleRest', 'cancelRest', 'askNotifications', 'exportBackup', 'importBackup', 'openUrl']) window.Native[n] = log(n);
    window.Native.device = () => 'Test phone';
    window.Native.sync = (id, url, token, body) => { window.calls.push(['sync', url, token]); window.pcAnswers(body).then(r => onSyncReply(id, r.status, r.text)); };
  });
  const pc = fakePc(); await ctx.exposeFunction('pcAnswers', pc.answer);
  const page = await ctx.newPage(); page.setDefaultTimeout(3000);
  const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.clock.install({ time: new Date('2026-12-23T18:00:00') });   // a Wednesday
  await page.goto(url);
  assert.deepEqual(errors, [], 'page loads without errors');
  let n = 0;
  const shot = async name => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(wide <= 0, `${name}: page is ${wide}px too wide`);
    if (shots) for (const colorScheme of ['dark', 'light']) { await page.emulateMedia({ colorScheme }); await page.screenshot({ path: path.join(shots, `${String(colorScheme === 'dark' ? ++n : n).padStart(2, '0')}-${name}-${colorScheme}.png`) }); }
  };
  // with a sheet open, only its own buttons can be tapped
  const act = async (a, x) => page.locator(`${await page.locator('.panel').count() ? '.panel ' : ''}[data-a="${a}"]${x == null ? '' : `[data-x="${x}"]`}`).first().click();
  const db = () => page.evaluate(() => JSON.parse(JSON.stringify(db)));
  const text = () => page.locator('#app').innerText();
  const jump = async s => { if (s > 60) { await page.clock.fastForward((s - 1) * 1000); s = 1; } await page.clock.runFor(s * 1000); };

  // every programme refers to exercises that exist, and every picture loads
  const bad = await page.evaluate(async () => {
    const out = [...GYM_PROGRAMS, ...HOME_PROGRAMS].flatMap(p => p.items).filter(i => !EX[i.ex]).map(i => i.ex);
    await Promise.all(EXERCISES.flatMap(e => e.img).map(f => new Promise(r => { const i = new Image(); i.onload = r; i.onerror = () => { out.push(f); r(); }; i.src = 'img/' + f; })));
    return out;
  });
  assert.deepEqual(bad, []);
  await shot('train-empty');

  // gym workout: log, rest timer, plates, finish
  await act('program', 'gym-push'); await shot('program');
  await act('startGym'); await shot('workout');
  let d = await db(); const at = d.active.items.findIndex(i => i.ex === 'bench-press'); assert(at >= 0);
  await act('tick', `${at},0`); assert.equal((await db()).active.items[at].sets[0].done, false, 'needs a weight first');
  const kg = page.locator(`input[data-i="${at}"][data-j="0"][data-k="kg"]`);
  await kg.fill('72,5'); await kg.press('Enter');
  d = await db(); assert.deepEqual(d.active.items[at].sets.map(s => s.kg), d.active.items[at].sets.map(() => 72.5), 'comma decimals, carried to later sets');
  assert.match(await text(), /25 \+ 1\.25 on each side/);
  await act('tick', `${at},0`); await page.locator('#rest').waitFor(); await jump(5);
  assert.match(await page.locator('#restleft').innerText(), /^2:2\d$/);
  assert((await page.evaluate(() => calls)).some(c => c[0] === 'scheduleRest' && c[1] === 150));
  await page.locator('.card').nth(at).scrollIntoViewIfNeeded(); await shot('resting');
  await page.reload(); assert.match(await text(), /In progress/, 'survives a restart'); await shot('resume');
  await act('openActive'); await jump(1500);
  await act('itemMenu', at); await shot('menu'); await act('closeSheet');
  await act('finish'); await act('confirmYes'); await jump(1); await shot('summary');
  d = await db(); assert.equal(d.workouts.length, 1); assert.equal(d.active, null); assert.equal(d.workouts[0].items[0].sets.length, 1);
  await act('home');

  // second session is prefilled and beats the record
  await jump(86400); await act('program', 'gym-push'); await act('startGym');
  assert.equal(await page.locator(`input[data-i="${at}"][data-j="0"][data-k="kg"]`).inputValue(), '72.5');
  await page.locator(`input[data-i="${at}"][data-j="0"][data-k="kg"]`).fill('75'); await act('tick', `${at},0`); await act('restSkip'); await jump(600);
  await act('finish'); await act('confirmYes'); await jump(1); assert.match(await text(), /New records[\s\S]*75 kg, was 72.5 kg/); await shot('record'); await act('home');

  // guided home session runs to the end by itself
  await act('mode', 'home'); await shot('home'); const lazy = await page.evaluate(() => HOME_PROGRAMS.find(p => p.energy === 1).id);
  await act('program', lazy); await shot('home-program'); await act('startHome'); await jump(2); await shot('ready'); await jump(12); await shot('work');
  await page.evaluate(() => onNativePause()); const left = await page.locator('#count').innerText(); await jump(300); assert.equal(await page.locator('#count').innerText(), left, 'pauses in the background');
  await page.evaluate(() => onNativeResume()); await act('pause');
  for (let i = 0; i < 40 && await page.locator('.player').count(); i++) await jump(30);
  assert.match(await text(), /without leaving home/); await shot('home-summary');
  d = await db(); const h = d.workouts[d.workouts.length - 1]; assert.equal(h.type, 'home'); assert.equal(d.guided, null);
  assert.equal(h.items.reduce((a, i) => a + i.sets.length, 0), await page.evaluate(id => { const p = HOME_PROGRAMS.find(q => q.id === id); return p.items.length * p.rounds; }, lazy));
  await act('home');

  // library, detail, custom routine
  await act('tab', 'library'); await page.fill('#q', 'push up'); await shot('library');
  await page.fill('#q', 'bench press'); await act('exercise', 'bench-press'); await shot('exercise'); await page.locator('#chart').scrollIntoViewIfNeeded(); await shot('chart');
  await act('video'); assert((await page.evaluate(() => calls)).some(c => c[0] === 'openUrl' && c[1].startsWith('https://www.youtube.com/')));
  await act('back'); await act('tab', 'train'); await act('mode', 'gym'); await act('newRoutine'); await page.fill('#rname', '<b>Mine</b>'); await act('pick', 'routine'); await act('toggle', 'squat'); await act('toggle', 'plank'); await shot('picker'); await act('pickDone'); await shot('routine'); await act('saveRoutine');
  d = await db(); assert.equal(d.routines[0].name, '<b>Mine</b>'); assert.equal(d.routines[0].items.length, 2); assert.equal(await page.locator('#app h1 b').count(), 0, 'names are escaped');
  await act('back');

  // history, edit, delete, settings, backup
  await act('tab', 'history'); await shot('history'); await act('session', d.workouts[0].id); await shot('session'); await act('editSession');
  await page.locator('input[data-k="reps"]').first().fill('5'); await act('finish'); assert.equal((await db()).workouts[0].items[0].sets[0].reps, 5);
  await act('deleteSession'); await act('confirmYes'); assert.equal((await db()).workouts.length, 2);
  await act('tab', 'train'); await act('open', 'settings'); await shot('settings');
  await act('exportData'); const backup = (await page.evaluate(() => calls)).find(c => c[0] === 'exportBackup')[2];
  await page.evaluate(() => onBackupImported('{"nope":1}')); assert.equal((await db()).workouts.length, 2);
  await page.evaluate(() => { db.workouts = []; }); await page.evaluate(t => onBackupImported(t), backup); await act('confirmYes'); assert.equal((await db()).workouts.length, 2);

  // damaged save file is never overwritten
  await page.evaluate(() => { localStorage.setItem('f', '{broken'); }); await page.reload(); await shot('broken');
  await page.evaluate(() => onNativePause()); assert.equal(await page.evaluate(() => localStorage.getItem('f')), '{broken');

  // regressions: each of these once lost or distorted data
  const fresh = async (state = {}) => { await page.evaluate(t => localStorage.setItem('f', t), JSON.stringify({ workouts: [], ...state })); await page.reload(); };
  const startPush = async () => { await act('program', 'gym-push'); await act('startGym'); };
  const box = (i, j, k = 'kg') => page.locator(`input[data-i="${i}"][data-j="${j}"][data-k="${k}"]`);
  const day = n => new Date(2026, 11, 8 + n, 18).getTime();
  const past = (id, sets, n = 1) => ({ id: 'w' + n, type: 'gym', name: 'x', start: day(n), end: day(n) + 36e5, items: [].concat(sets).length && Array.isArray(sets[0]) ? sets.map(q => ({ ex: id, sets: q })) : [{ ex: id, sets }] });
  const set = (kg, reps, secs = null) => ({ kg, reps, secs, done: true });

  await fresh(); await startPush();                      // tap straight from the keyboard to the tick
  await box(at, 0).scrollIntoViewIfNeeded(); await box(at, 0).tap(); await page.keyboard.type('80');
  const spot = await page.locator(`[data-a="tick"][data-x="${at},0"]`).boundingBox(); await page.touchscreen.tap(spot.x + 20, spot.y + 20);
  assert.equal((await db()).active.items[at].sets[0].done, true, 'first tap on the tick counts');
  await page.reload(); await page.locator('#rest').waitFor(); await jump(151); assert((await page.evaluate(() => calls)).some(c => c[0] === 'vibrate' && c[1] === 400), 'rest timer survives a restart');
  await act('openActive'); await act('itemMenu', at); await act('swap'); await act('toggle', 'db-bench-press');   // swap keeps ticked sets
  d = await db(); assert.deepEqual(d.active.items.slice(at, at + 2).map(i => [i.ex, i.sets.length]), [['bench-press', 1], ['db-bench-press', 3]]);
  await jump(86400); await act('finish'); await act('confirmYes'); d = await db(); assert((d.workouts[0].end - d.workouts[0].start) < 10 * 60000, 'forgotten Finish');

  await fresh({ workouts: [past('squat', [set(40, 8), set(60, 5), set(80, 5)])] });   // pyramid survives a changed warm-up
  await page.evaluate(() => A.startThis('squat')); await box(0, 0).fill('45'); await box(0, 0).press('Enter');
  assert.deepEqual((await db()).active.items[0].sets.map(s => s.kg), [45, 60, 80]);

  const twice = past('bench-press', [[set(80, 5)], [set(50, 12)]]);   // same exercise twice
  await fresh({ workouts: [twice] }); await page.evaluate(() => A.repeat('w1')); assert.deepEqual((await db()).active.items.map(i => i.sets[0].kg), [80, 50]);

  await fresh({ workouts: [past('plank', [set(null, null, 7)])], routines: [{ id: 'r', name: 'R', items: [{ ex: 'plank', sets: 2, secs: 60, rest: 30 }] }] });   // planned time wins
  await page.evaluate(() => { stack = []; A.startGym('r'); }); assert.deepEqual((await db()).active.items[0].sets.map(s => s.secs), [60, 60]);

  await fresh({ workouts: [past('assisted-pull-ups', [set(10, 8)]), past('assisted-pull-ups', [set(0, 8)], 2)] });
  assert.equal(await page.evaluate(() => records(db.workouts[1])[0].now), 0, 'no help at all is the best result');

  await fresh({ mode: 'home', guided: { prog: lazy, rounds: 1, idx: 5, start: Date.now(), done: { 'glute-bridge': [40] } } });   // interrupted home session is kept
  await act('program', 'home-stretch'); await act('startHome'); d = await db(); assert.equal(d.workouts.length, 1); assert.equal(d.guided.prog, 'home-stretch');
  await jump(12); await act('stepNext'); await act('stepBack'); await act('quitHome'); await act('quitDrop');

  await fresh(); await startPush(); await box(at, 0).fill('60'); await act('tick', `${at},0`); await act('back'); await act('back').catch(() => {}); await page.evaluate(() => A.home());   // rest bar over a draft routine asks first
  await act('newRoutine'); await act('pick', 'routine'); await act('toggle', 'squat'); await act('pickDone'); await page.locator('.resttime').click(); assert.match(await page.locator('.panel').innerText(), /Leave without saving/);

  await act('confirmYes'); await jump(2 * 86400); await page.evaluate(() => A.startGym('gym-push'));   // unfinished workout is saved before a new one starts, and prefills it
  assert.match(await page.locator('.panel').innerText(), /will be saved in History/); await act('confirmYes'); d = await db();
  assert.equal(d.workouts.length, 1); assert(d.workouts[0].end - d.workouts[0].start < 10 * 60000); assert.equal(d.active.items[at].sets[0].kg, 60);
  await jump(2 * 86400); await act('tick', `${at},0`); d = await db(); assert.equal(d.active.start, d.active.last, 'a workout opened days ago starts at its first set');

  await fresh({ workouts: [past('bench-press', [set(60, 8)]), past('bench-press', [set(62.5, 8), set(62.5, 7)], 7), past('bench-press', [set(80, 8)], 9)] });   // correcting an old session
  await page.evaluate(() => A.editSession('w7')); assert.match(await page.locator('.prev').first().innerText(), /^60/, 'last time means before that session');
  await act('itemMenu', 0); await act('swap'); await act('toggle', 'db-bench-press'); await act('finish');
  d = await db(); assert.deepEqual(d.workouts[1].items.map(i => [i.ex, i.sets.map(q => q.kg + 'x' + q.reps)]), [['db-bench-press', ['62.5x8', '62.5x7']]]);

  // layout at small size with large text: player controls stay on screen, nothing overflows sideways
  for (const [w, h] of [[360, 660], [360, 740], [412, 915]]) {
    await page.setViewportSize({ width: w, height: h }); await fresh({ mode: 'home' });
    await page.evaluate(() => { document.documentElement.style.webkitTextSizeAdjust = '130%'; });
    for (const id of ['settings']) { await act('open', id); await shot(`${w}-${id}`); await act('back'); }
    await act('program', 'home-legs'); await act('startHome');
    for (let i = 0; i < 6; i++) { const b = await page.locator('.pp').boundingBox(); assert(b.y + b.height <= h, `pause visible at ${w}x${h}`); await act('stepNext'); }
    await shot(`${w}-player`);
  }
  await page.setViewportSize({ width: 384, height: 780 });

  // a 1.0 file loads as it was, and every kind of change gets a new time stamp or a tombstone
  const old = { v: 1, workouts: [past('squat', [set(60, 8)])], routines: [{ id: 'r', name: 'R', blurb: '', items: [{ ex: 'squat', sets: 3, reps: 8, repsHi: null, secs: null, rest: 90 }] }], active: null, rest: null, guided: null, mode: 'gym', settings: { bar: 15, goal: 4, sound: false, awake: true } };
  await fresh(old); d = await db(); assert.deepEqual([d.workouts[0].m, d.routines[0].m, d.settings, d.workouts[0].items[0].sets], [day(1) + 36e5, 1, { ...old.settings, m: 1 }, old.workouts[0].items[0].sets]);
  await act('open', 'settings'); await act('goal', 1); d = await db(); assert(d.settings.m > 1); await act('back');
  await page.evaluate(() => A.delRoutine('r')); await act('confirmYes'); await page.evaluate(() => A.deleteSession('w1')); await act('confirmYes');
  d = await db(); assert.deepEqual(Object.keys(d.gone).sort(), ['r', 'w1']);

  // the plan: questions, what follows from them, a swap that stays, home sessions that adapt
  await fresh(); await act('open', 'setup'); assert(await page.locator('[data-a="savePlan"]').isDisabled(), 'needs a goal and experience');
  for (const x of ['aim:muscle', 'level:mid', 'days:4', 'squat:heels']) await act('answer', x);
  assert.match(await text(), /with your heels raised/); await act('answer', 'raised:false'); await act('answer', 'push:0'); await act('sore', 'back'); await shot('setup'); await act('savePlan');
  d = await db(); assert.deepEqual([d.settings.me.aim, d.settings.me.days, d.settings.me.pain, d.settings.goal, d.settings.m > 0], ['muscle', 4, ['back'], 4, true]);
  assert.match(await text(), /Leg Press instead of Barbell Back Squat: easier to do well/); await jump(4); await shot('plan'); await act('open', 'science'); await act('link'); assert((await page.evaluate(() => calls)).some(c => c[0] === 'openUrl' && /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/$/.test(c[1]))); await shot('science');
  await act('back'); await act('back'); await page.reload(); assert.match(await page.locator('.next').innerText(), /Upper body A[\s\S]*Session 1 of 4 in your plan[\s\S]*No time\? 3 exercises, \d+ min/); await shot('train-plan');
  await act('startShort'); d = await db(); assert.deepEqual([d.active.prog, d.active.items.map(i => i.sets.length)], ['my-upper-body-a', [2, 2, 2]]); assert.match(await text(), /Stop when you could do 1 to 3 more/);
  await box(0, 0).fill('60'); await box(0, 0).blur(); await act('tick', '0,0'); await act('restSkip'); await act('itemMenu', 0); await act('swapTo', '0,db-bench-press'); assert.match(await page.locator('.panel').innerText(), /Always Dumbbell Bench Press/); await act('alwaysSwap');
  d = await db(); assert.deepEqual(d.active.items.slice(0, 2).map(i => [i.ex, i.sets.length, i.lo, i.hi, i.rest]), [['bench-press', 1, 6, 10, 120], ['db-bench-press', 1, 6, 10, 120]]); assert.deepEqual(d.settings.me.swap, { 'bench-press': 'db-bench-press' });
  await act('finish'); await act('confirmYes'); await jump(1); await act('home'); assert.match(await page.locator('.next').innerText(), /Lower body A/); await act('open', 'plan'); await act('unswap', 'bench-press'); assert.deepEqual((await db()).settings.me.swap, {});
  await page.evaluate(() => { stack = []; tab = 'history'; render(0); }); assert.match(await page.locator('.groups').innerText(), /Chest\s+1 of 11/); await shot('muscles-plan');
  await page.evaluate(() => { stack = []; tab = 'train'; db.mode = 'home'; go('program', { id: 'home-pushups' }); }); assert.match(await text(), /Wall Push-Up[\s\S]*Dead Bug/, 'fits no push-ups and a sore back'); await act('startHome'); await jump(35); await act('quitHome'); await act('quitSave');
  await page.locator('[data-a="felt"]').nth(1).click(); d = await db(); assert.equal(d.workouts[1].felt, 'right'); await shot('felt'); await act('home'); await act('mode', 'gym');
  await page.evaluate(() => { db.settings.me.pain = ['knee', 'shoulder']; stack = []; saveNow(); render(0); A.startHome('home-cardio'); });   // Android closed the app half-way: the same exercises come back
  const steps = () => page.evaluate(() => player.steps.map(s => s.ex)), before = await steps(); assert(!before.includes('jumping-jacks')); await act('stepNext'); await act('stepNext'); await page.reload(); await act('resumeGuided'); assert.deepEqual(await steps(), before); await act('quitHome'); await act('quitDrop'); await act('mode', 'gym');
  await page.evaluate(() => { db.settings.me = cleanMe({ aim: 'muscle', level: 'mid', days: 3, pain: ['shoulder'] }); A.startGym('my-full-body-a'); }); const press = (await db()).active.items.findIndex(i => i.ex === 'db-bench-press'); await act('itemMenu', press);
  assert.deepEqual(await page.locator('.panel [data-a="swapTo"]').allInnerTexts(), ['Machine Chest Press'], 'nothing that hurts is offered'); await act('swap', press); await act('toggle', 'bench-press'); assert.equal(await page.locator('.panel').count(), 0, 'by hand it is for today only');
  await page.evaluate(() => { stack = []; db.active = null; db.workouts = []; db.settings.me = cleanMe({ aim: 'muscle', level: 'mid', days: 3 }); });   // two swaps that touch the same exercise in different sessions
  for (const [prog, from, to] of [['my-full-body-a', 'bench-press', 'db-bench-press'], ['my-full-body-c', 'db-bench-press', 'chest-press-machine']]) { await page.evaluate(p => A.startGym(p), prog); const i = (await db()).active.items.findIndex(q => q.ex === from); await act('itemMenu', i); await act('swapTo', `${i},${to}`); await act('alwaysSwap'); await page.evaluate(() => { db.active = null; stack = []; render(0); }); }
  assert.deepEqual(await page.evaluate(() => myPlan().filter((p, i) => i !== 1).map(p => p.items[1].ex)), ['db-bench-press', 'chest-press-machine']);
  await act('open', 'setup'); await act('answer', 'days:2'); await page.evaluate(() => onNativeBack()); assert.match(await page.locator('.panel').innerText(), /Leave without saving/); await act('closeSheet'); await act('savePlan'); assert.equal((await db()).settings.goal, 2, 'the weekly goal follows the days'); await act('back');
  await act('open', 'setup'); await act('dropPlan'); await act('confirmYes'); d = await db(); assert.equal(d.settings.me, null); assert.match(await text(), /Get a plan made for you/);

  // today card, the lazy way out, next weight, note, muscles, weeks in a row
  const now = await page.evaluate(() => Date.now()), at0 = (id, days, prog, ex, sets) => ({ id, type: 'gym', name: prog, prog, start: now - days * 864e5, end: now - days * 864e5 + 36e5, items: [{ ex, lo: 6, hi: 8, sets }] });
  const full = kg => [set(kg, 10), set(kg, 10), set(kg, 10)];
  await fresh({ workouts: [at0('a', 9, 'gym-legs', 'squat', full(80)), at0('b', 3, 'gym-pull', 'barbell-row', full(50)), at0('c', 1, 'gym-push', 'bench-press', full(60))], settings: { goal: 1 } });
  assert.match(await page.locator('.next').innerText(), /Suggested for today\s+Legs[\s\S]*Legs last trained 9 days ago[\s\S]*Too lazy to go\?\s+Legs and glutes, \d+ min at home/); await shot('today');
  await page.locator('.next [data-a="startHome"]').click(); assert.equal((await db()).guided.prog, 'home-legs'); await act('quitHome'); await act('quitDrop');
  await act('mode', 'home'); assert.match(await page.locator('.next').innerText(), /Legs and glutes/); await shot('today-home'); await act('mode', 'gym');
  await startPush(); assert.deepEqual((await db()).active.items[at].sets.map(s => s.kg), [60, 60, 60, 60]);
  await act('tick', `${at},0`); await act('restSkip'); await page.locator('.card').nth(at).scrollIntoViewIfNeeded(); assert.match(await page.locator('.tip').innerText(), /You got every rep last time\.\s+Use 62\.5 kg/); await shot('next-weight'); await act('useTip', at);
  assert.deepEqual((await db()).active.items[at].sets.map(s => [s.kg, s.reps]), [[60, 10], [62.5, 6], [62.5, 6], [62.5, 6]], 'only the sets still to do, and a heavier weight starts at the bottom of the range');
  await box(at, 1).fill('60'); await box(at, 1).blur(); await box(at, 1, 'reps').fill('8'); await box(at, 1, 'reps').blur(); await box(at, 1).fill('65'); await box(at, 1).blur(); assert.deepEqual((await db()).active.items[at].sets.map(s => [s.kg, s.reps]), [[60, 10], [65, 6], [65, 6], [65, 6]], 'also when typed'); assert.equal(await box(at, 1, 'reps').inputValue(), '6');
  await box(at, 1).fill('62.5'); await box(at, 1).blur();
  await act('note', ''); await page.fill('#note', 'Slept badly, <b>left shoulder</b> stiff'); await shot('note'); await page.locator('.shade').click({ position: { x: 5, y: 5 } }); await act('saveNote');
  assert.match(await text(), /left shoulder/); await act('finish'); await act('confirmYes'); await jump(1); await act('home'); assert.match(await page.locator('.next').innerText(), /Done for today\. Next time/);
  await act('tab', 'history'); assert.match(await text(), /3 weeks in a row with 1 session or more/); assert.match(await page.locator('.groups').innerText(), /Not trained yet: shoulders, arms and core|Waiting longest/); await shot('muscles');
  await page.locator('#app .row').first().click(); assert.match(await text(), /<b>left shoulder<\/b>/); await shot('session-note'); await act('note', (await db()).workouts[3].id); await page.fill('#note', ''); await act('saveNote'); assert.equal('note' in (await db()).workouts[3], false);

  // linking to a PC: paste a code, both logs come together
  const code = (o = { u: 'https://pc.example.ts.net:6443', k: 'secret' }) => Buffer.from(JSON.stringify(o)).toString('base64url'), quiet = () => page.waitForFunction(() => !running);
  const calls = kind => page.evaluate(k => calls.filter(c => c[0] === k), kind);
  pc.give({ workouts: [{ ...past('squat', [set(100, 5)], 5), id: 'onpc', m: 5 }], prefs: { goal: 5, bar: 10, m: now + 1 } });
  await fresh({ workouts: [past('bench-press', [set(60, 8)])] }); await act('open', 'settings'); assert.match(await text(), /Your log is on this phone\./); await shot('settings-unlinked');
  assert.equal((await calls('sync')).length, 0, 'nothing leaves an unlinked phone');
  await act('linkPc'); await page.fill('#linkcode', 'nonsense'); await act('linkCode'); assert.match(await page.locator('#toast').innerText(), /not a code/); await shot('link');
  await page.fill('#linkcode', 'https://pc.example.ts.net:6443/link#' + code()); await act('linkCode'); assert.match(await page.locator('.panel').innerText(), /pc\.example\.ts\.net/); await shot('link-ask'); await act('confirmYes'); await quiet();
  d = await db(); assert.deepEqual(d.workouts.map(w => w.id), ['w1', 'onpc']); assert.deepEqual([d.settings.goal, d.settings.bar], [5, 10]); assert.deepEqual(pc.log.workouts.map(w => w.id), ['w1', 'onpc']);
  assert.deepEqual((await calls('sync'))[0].slice(1), ['https://pc.example.ts.net:6443', 'secret']); assert.equal(pc.asked[0].name, 'Test phone'); assert.match(await text(), /Last sync today[\s\S]*on this phone and on your PC/); await shot('settings-linked');

  // a change goes out two seconds later, alone; a deletion too; a problem is only told in Settings
  await page.evaluate(() => A.note('w1')); await page.fill('#note', 'hello'); await act('saveNote'); await jump(3); await quiet();
  assert.deepEqual(pc.asked.at(-1).workouts.map(w => [w.id, w.note]), [['w1', 'hello']], 'only what the PC has not seen'); await page.evaluate(() => syncNow()); assert.equal(pc.asked.at(-1).workouts.length, 0);
  pc.down = 'offline'; await page.evaluate(() => A.deleteSession('w1')); await act('confirmYes'); await jump(3); await quiet(); assert.equal((await db()).workouts.length, 1);
  assert.match(await text(), /no connection/); await shot('settings-offline'); pc.down = 401; await act('syncNow'); await quiet(); assert.match(await text(), /no longer accepts this phone\. Tap Unlink/); pc.down = 502; await act('syncNow'); await quiet(); assert.match(await text(), /not running there/); await act('back'); assert.doesNotMatch(await text(), /accepts/);
  pc.down = 0; await page.evaluate(() => onNativeResume()); await quiet(); assert.deepEqual(pc.log.workouts.map(w => w.id), ['onpc'], 'the deletion arrives later');

  // the PC lost its log: the phone gives everything back
  pc.log = fakePc().log; await page.evaluate(() => syncNow()); assert.deepEqual(pc.log.workouts.map(w => w.id), ['onpc']);

  // news never disturbs a weight being typed, a home session or a sheet, and the workout in progress stays here
  const news = async (id, m) => { pc.give({ workouts: [{ ...past('squat', [set(100, 5)], 6), id, m }] }); await page.evaluate(() => syncNow()); assert((await db()).workouts.some(w => w.id === id)); };
  await startPush(); await box(at, 0).focus(); await page.keyboard.type('77'); await page.evaluate(() => { document.activeElement.id = 'mark1'; }); const activeWas = (await db()).active; await news('n1', 7);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'mark1'); assert.deepEqual((await db()).active, activeWas); assert(!JSON.stringify(pc.log).includes('77'));
  await page.evaluate(() => { db.active = null; A.home(); A.mode('home'); A.startHome('home-legs'); document.querySelector('.player').id = 'mark2'; }); await news('n2', 7); assert.equal(await page.locator('#mark2').count(), 1); await act('quitHome'); await act('quitDrop');
  await act('tab', 'history'); await page.evaluate(() => A.note('n1')); await page.fill('#note', 'typing'); await news('n3', 7); assert.equal(await page.inputValue('#note'), 'typing'); assert.equal(await page.locator('#app .row').count(), 3);
  await act('closeSheet'); assert.equal(await page.locator('#app .row').count(), 4, 'shown once the sheet is closed');

  // a plan from the assistant: first on the Today card, not among my routines, can be copied or removed
  await act('tab', 'train'); await act('mode', 'gym'); const plan = (id, name, day, m = 9) => ({ id, name, m, by: 'assistant', blurb: 'Short on time, so big lifts only.', ...(day ? { day } : {}), items: [{ ex: 'squat', sets: 3, reps: 5, repsHi: 5, rest: 120 }, { ex: 'plank', sets: 2, secs: 45, rest: 30 }] });
  const iso = n => page.evaluate(k => isoDay(Date.now() + k * DAY), n); pc.give({ routines: [plan('p1', 'Quick legs', await iso(0)), plan('p2', 'Long pull', await iso(2)), plan('p3', 'Long gone', await iso(-9))] }); await page.evaluate(() => syncNow());
  assert.match(await page.locator('.next').innerText(), /Prepared by your assistant for today\s+Quick legs[\s\S]*Also prepared by your assistant\s+Long pull/); assert.doesNotMatch(await text(), /My routines|Long gone/); await shot('today-plan');
  await act('mode', 'home'); assert.match(await page.locator('.next').innerText(), /for the gym\s+Quick legs[\s\S]*Long pull/); await shot('today-plan-home'); await act('mode', 'gym');
  await act('program', 'p1'); await shot('plan'); await act('copyRoutine'); await act('saveRoutine'); d = await db(); const own = d.routines.at(-1); assert.deepEqual([own.name, own.by, own.day], ['Quick legs', undefined, undefined]); await act('back');
  await act('program', 'p1'); await act('delPlan'); await act('confirmYes'); assert.match(await text(), /My routines/); await jump(3); await quiet(); assert(pc.log.gone.p1); assert.doesNotMatch(await page.locator('.next').innerText(), /assistant for today/);

  // backups leave the link out, and a restored one wins over later deletions, here and on the PC
  await act('open', 'settings'); await act('exportData'); const file = (await calls('exportBackup')).at(-1)[2]; assert.doesNotMatch(file, /secret|"pc"|"device"/);
  await page.evaluate(() => A.deleteSession('onpc')); await act('confirmYes'); await jump(3); await quiet(); assert(pc.log.gone.onpc); await news('n4', 7);
  await page.evaluate(t => onBackupImported(t), file); assert.match(await page.locator('.panel').innerText(), /also the ones you changed or deleted since[\s\S]*not in the backup stay/); await shot('restore'); await act('confirmYes'); await jump(3); await quiet();
  d = await db(); assert.equal(d.pc.token, 'secret'); for (const l of [d, pc.log]) { assert.deepEqual(l.workouts.map(w => w.id).sort(), ['n1', 'n2', 'n3', 'n4', 'onpc']); assert.equal(l.gone.onpc, undefined); }
  await act('open', 'settings'); await act('unlinkPc'); await act('confirmYes'); assert.equal((await db()).pc, null); await page.evaluate(c => onLinkCode(c), code()); assert.match(await page.locator('.panel').innerText(), /Link this phone/); await act('closeSheet');

  // a backup restored on a phone without a link keeps its times, so what the PC knows better survives the link
  const pcWas = JSON.stringify(pc.log); pc.give({ workouts: [{ ...past('squat', [set(120, 5)], 5), id: 'onpc', m: now + 9e6 }], gone: { n1: now + 9e6 } });
  await fresh({ workouts: [] }); await page.evaluate(t => onBackupImported(t), file); await act('confirmYes'); assert((await db()).workouts.some(w => w.id === 'n1'));
  await page.evaluate(c => onLinkCode(c), code()); await act('confirmYes'); await quiet(); for (const l of [await db(), pc.log]) { assert.equal(l.workouts.find(w => w.id === 'onpc').items[0].sets[0].kg, 120); assert(!l.workouts.some(w => w.id === 'n1')); }

  // linking again while a sync over the old link hangs: the first sync over the new one is awaited
  await page.evaluate(() => { const real = Native.sync; Native.sync = (id, ...rest) => { Native.sync = real; setTimeout(() => onSyncReply(id, 0, 'timeout'), 2500); }; syncNow(); });
  const asked = pc.asked.length; await page.evaluate(c => onLinkCode(c), code()); await act('confirmYes'); await jump(3); await quiet(); assert(pc.asked.length > asked); assert((await db()).pc.at);
  pc.log = JSON.parse(pcWas);

  // doing a session again keeps its rep range; without one there is no goal to fall short of
  await fresh({ workouts: [{ ...past('bench-press', [set(40, 12), set(80, 8), set(80, 7)]), items: [{ ex: 'bench-press', lo: 6, hi: 8, sets: [set(40, 12), set(80, 8), set(80, 7)] }, { ex: 'squat', sets: [set(60, 12), set(90, 5)] }] }] });
  await page.evaluate(() => A.repeat('w1')); d = await db(); assert.deepEqual(d.active.items.map(i => [i.lo, i.hi, i.target]), [[6, 8, '6–8 reps'], [undefined, undefined, '']]); assert.deepEqual(d.active.items[1].sets.map(s => s.reps), [12, 5]);

  // the same page served by the PC: syncs with its own server, shows the QR code, and speaks of the PC
  const desk = await browser.newContext({ viewport: { width: 1100, height: 760 } }), dp = await desk.newPage(); dp.setDefaultTimeout(3000); dp.on('pageerror', e => errors.push(e.message)); await dp.clock.install({ time: new Date(now) });
  const pairing = { links: [], code: code(), link: 'https://pc.example.ts.net:6443/link#' + code(), qr: '<svg viewBox="0 0 10 10"><path d="M1 1h3v3H1z"/></svg>', help: null }; let resets = 0;
  await desk.route('http://127.0.0.1:4999/**', async (route, req) => {
    const p = new URL(req.url()).pathname, json = (status, body) => route.fulfill({ status, contentType: 'application/json', body });
    if (p === '/api/sync') { const r = pc.answer(req.postData()); return r.status ? json(r.status, r.text) : route.abort(); }
    if (p === '/api/pairing') return json(200, JSON.stringify(pairing)); if (p === '/api/pairing/reset') { resets++; return json(200, '{}'); }
    return route.fulfill({ path: web + (p === '/' ? '/index.html' : p) });
  });
  const dshot = async name => {
    for (const w of [1100, 390]) { await dp.setViewportSize({ width: w, height: 760 }); const over = await dp.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert(over <= 0, `${name} at ${w}: ${over}px too wide`);
      if (shots) for (const colorScheme of ['light', 'dark']) { await dp.emulateMedia({ colorScheme }); await dp.screenshot({ path: path.join(shots, `pc-${name}-${w}-${colorScheme}.png`) }); } }
    await dp.setViewportSize({ width: 1100, height: 760 });
  };
  const tap = (a, x) => dp.locator(`[data-a="${a}"]${x == null ? '' : `[data-x="${x}"]`}`).first().click();
  await dp.goto('http://127.0.0.1:4999/'); await dp.waitForFunction(() => db.workouts.length === 5); await dp.waitForFunction(() => !running); await dshot('train');
  pc.give({ workouts: [{ ...past('squat', [set(100, 5)], 8), id: 'n5', m: 7 }] }); await tap('tab', 'history'); await dp.clock.runFor(31000); await dp.waitForFunction(() => document.querySelectorAll('#app .row').length === 6); await dshot('history');
  await tap('tab', 'library'); await dshot('library'); await tap('exercise'); await dshot('exercise'); await tap('back'); await tap('tab', 'train');
  await tap('open', 'settings'); await dp.locator('.qr svg').waitFor(); assert.doesNotMatch(await dp.locator('#app').innerText(), /this phone|reinstall|Keep screen on/); await dshot('settings');
  await tap('copy', 'paircode'); assert.match(await dp.locator('#toast').innerText(), /Copied/); await tap('unlinkAll'); await tap('confirmYes'); await dp.locator('.qr svg').waitFor(); assert.equal(resets, 1);
  Object.assign(pairing, { code: null, link: null, qr: null, help: { command: 'tailscale serve --bg --https=6443 http://127.0.0.1:4192', text: 'Your phone cannot reach this PC yet. Run this once in a terminal on this PC.' } }); await dp.evaluate(() => A.checkAddress()); await dp.locator('#paircmd').waitFor(); await dshot('settings-no-address');
  pc.down = 'offline'; await tap('syncNow'); await dp.waitForFunction(() => !running); assert.match(await dp.locator('#syncline').innerText(), /server on this PC does not answer/); pc.down = 503; await tap('syncNow'); await dp.waitForFunction(() => !running); assert.match(await dp.locator('#syncline').innerText(), /cannot be read/);
  await desk.close();

  assert.deepEqual(errors, []);
  await browser.close(); console.log('all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
