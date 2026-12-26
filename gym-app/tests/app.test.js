// End-to-end check of the web app in Chromium. Run: node tests/app.test.js [screenshot-dir]
const { chromium } = require('playwright');
const assert = require('assert');
const path = require('path');
const shots = process.argv[2];
const url = 'file://' + path.resolve(__dirname, '../web/index.html');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 384, height: 780 }, hasTouch: true, isMobile: true });
  // Stand-in for the Android bridge, backed by localStorage so reloads behave like restarts.
  await ctx.addInitScript(() => {
    window.calls = [];
    const log = n => (...a) => { window.calls.push([n, ...a]); };
    window.Native = { load: () => localStorage.getItem('f') || '', save: t => { localStorage.setItem('f', t); return true; } };
    for (const n of ['keepAwake', 'vibrate', 'scheduleRest', 'cancelRest', 'askNotifications', 'exportBackup', 'importBackup', 'openUrl']) window.Native[n] = log(n);
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(3000);
  const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.clock.install({ time: new Date('2026-12-23T18:00:00') });   // a Wednesday
  await page.goto(url);
  assert.deepEqual(errors, [], 'page loads without errors');
  let n = 0;
  const shot = async name => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(wide <= 0, `${name}: page is ${wide}px too wide`);
    if (shots) await page.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`) });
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
  const day = n => new Date(2026, 11, 1 + n, 18).getTime();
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

  if (shots) { await page.evaluate(t => localStorage.setItem('f', t), backup); await page.emulateMedia({ colorScheme: 'dark' }); await page.reload(); await shot('dark-train'); await act('mode', 'gym'); await act('program', 'gym-pull'); await act('startGym'); await shot('dark-workout'); }
  assert.deepEqual(errors, []);
  await browser.close(); console.log('all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
