// Screens and interactions. Every button carries data-a (action) and optional data-x (argument).
'use strict';

const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const btn = (a, x, label, cls = '', extra = '') => `<button class="${cls}" data-a="${a}" data-x="${esc(x)}" ${extra}>${label}</button>`;

const ICON = {
  back: '<path d="M15 5l-7 7 7 7"/>', gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.200v3M2.800 12h3M18.200 12h3M5.500 5.500l2.100 2.100M16.400 16.400l2.100 2.100M18.500 5.500l-2.100 2.100M7.600 16.400l-2.100 2.100"/>',
  train: '<path d="M3 9v6M6.500 6v12M17.500 6v12M21 9v6M6.500 12h11"/>', book: '<rect x="4" y="4" width="7" height="7" rx="1.500"/><rect x="13" y="4" width="7" height="7" rx="1.500"/><rect x="4" y="13" width="7" height="7" rx="1.500"/><rect x="13" y="13" width="7" height="7" rx="1.500"/>',
  hist: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.500 3v4M15.500 3v4"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="3.500"/>',
  next: '<path d="M6 5l9 7-9 7zM18.500 5v14"/>', prev: '<path d="M18 5l-9 7 9 7zM5.500 5v14"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  up: '<path d="M6 14l6-6 6 6"/>', down: '<path d="M6 10l6 6 6-6"/>',
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

let tab = 'train';
let stack = [];            // screens opened on top of the current tab
let lib = { where: 'all', group: 'all', q: '' };
let month = null;
let sheetOpen = null;
let drawnDay = '';         // the day the screen was last drawn, to notice midnight
let stale = false;         // a sync brought something that is not on the screen yet
const topView = () => stack[stack.length - 1] || null;

// ---------- sound, vibration, screen ----------
let audio = null, hidden = false;
function wakeAudio() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) { audio = null; }
}
function beep(freq = 880, len = 0.14, when = 0) {
  if (!db.settings.sound || !audio || hidden) return;
  const t = audio.currentTime + when, o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = freq; o.type = 'triangle';
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len + 0.02);
}
const buzz = ms => { if (hidden) return; try { bridge ? bridge.vibrate(ms) : navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* no vibrator */ } };
const chime = () => { beep(880, 0.15); beep(1320, 0.3, 0.17); buzz(400); };
function updateAwake() {
  const on = db.settings.awake && (!!player || (!!db.active && !db.active.editing && topView()?.v === 'workout'));
  try { bridge && bridge.keepAwake(on); } catch (e) { /* preview */ }
}

// ---------- page plumbing ----------
let toastTimer = 0;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.className = 'on';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 3200);
}
function openSheet(html, kind = 'sheet') {
  sheetOpen = kind; const s = $('#sheet');
  s.innerHTML = `<div class="shade" data-a="closeSheet"></div><div class="panel" role="dialog" aria-modal="true">${html}</div>`; s.hidden = false; showChips();
}
/** Scroll each filter row so the chosen chip is visible. */
function showChips() {
  document.querySelectorAll('.chips .on').forEach(b => { const r = b.parentNode, p = r.getBoundingClientRect(), q = b.getBoundingClientRect(); r.scrollLeft += q.left - p.left - (p.width - q.width) / 2; });
}
function closeSheet() { sheetOpen = null; confirmYes = null; $('#sheet').hidden = true; $('#sheet').innerHTML = ''; }
let confirmYes = null;
function ask(title, text, yes, fn, danger = false) {
  openSheet(`<h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}<div class="stackbtn">${btn('confirmYes', '', esc(yes), danger ? 'main danger' : 'main')}${btn('closeSheet', '', 'Cancel', 'quiet')}</div>`);
  confirmYes = fn;
}
function go(v, params = {}) { const cur = topView(); if (cur) cur.y = scrollY; else tabY[tab] = scrollY; stack.push({ v, ...params }); render(0); }
const tabY = {};
function back() { if (!stack.length) return; stack.pop(); render(topView() ? topView().y || 0 : tabY[tab] || 0); }
/** Someone is typing, training or answering a question: news from the PC waits. */
const busy = () => !!player || !!sheetOpen || ['workout', 'routine', 'picker', 'summary'].includes(topView()?.v) || ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
/** Redraw for what a sync brought in, or because it is a new day, but never under someone's hands. */
function refresh() {
  const newDay = dayKey(Date.now()) !== drawnDay; if (busy() || !(stale || newDay)) return;
  if (newDay) month = null; render();
}
function render(y) {
  const keep = y == null ? scrollY : y, s = topView(), at = y == null && $('#app').contains(document.activeElement) ? document.activeElement.dataset : null;
  $('#app').innerHTML = s ? SCREENS[s.v](s) : TABS[tab]();
  const c = $('#count'); if (c && c.scrollWidth > c.clientWidth) c.style.fontSize = Math.floor(parseFloat(getComputedStyle(c).fontSize) * .97 * c.clientWidth / c.scrollWidth) + 'px';   // large phone text
  $('#app').className = s ? 'v-' + s.v : 'v-' + tab;
  $('#tabs').hidden = !!s;
  $('#tabs').innerHTML = s ? '' : [['train', 'Train', 'train'], ['library', 'Exercises', 'book'], ['history', 'History', 'hist']].map(([id, name, ic]) =>
    btn('tab', id, icon(ic) + `<span>${name}</span>`, tab === id ? 'on' : '', tab === id ? 'aria-current="page"' : '')).join('');
  if (at && at.a) document.querySelector(`#app [data-a="${at.a}"][data-x="${CSS.escape(at.x)}"]`)?.focus({ preventScroll: true });   // for keyboards
  drawnDay = dayKey(Date.now()); stale = false; showChips(); drawRest(); updateAwake(); window.scrollTo(0, keep);
}
const bar = (title, right = '') => `<header class="bar">${btn('back', '', icon('back'), 'ico', 'aria-label="Back"')}<h1>${esc(title)}</h1><span class="right">${right}</span></header>`;
const pic = f => 'img/' + f;
/** Illustration that alternates between the start and peak position. */
const figure = (e, cls = '') => e.img.length ? `<div class="fig ${e.img.length > 1 ? 'move' : ''} ${cls}" role="img" aria-label="Illustration of ${esc(e.name)}">${e.img.map(f => `<img src="${pic(f)}" alt="">`).join('')}</div>` : `<div class="fig ${cls}"></div>`;
const thumb = e => `<span class="thumb">${e.img.length ? `<img src="${pic(e.img[e.img.length - 1])}" alt="" loading="lazy">` : ''}</span>`;

// ---------- Train ----------
/** The week drawn as a barbell: every session loads one plate on each side. */
function weekBar(fresh) {
  const from = weekStart(Date.now()), done = db.workouts.filter(w => w.start >= from), goal = db.settings.goal;
  const slots = Math.max(goal, done.length), shown = Math.min(slots, 9), gap = 3, w = Math.min(15, Math.floor(118 / shown) - gap);
  let out = '';
  for (let i = 0; i < shown; i++) {
    const d = done[i], off = 62 + i * (w + gap), h = d ? 76 : 70;
    const cls = d ? 'plate ' + d.type + (fresh && i === done.length - 1 ? ' fresh' : '') : 'plate ghost';
    for (const x of [180 - off - w, 180 + off]) out += `<rect class="${cls}" x="${x}" y="${45 - h / 2}" width="${w}" height="${h}" rx="4"/>`;
  }
  const gym = done.filter(d => d.type === 'gym').length, home = done.length - gym;
  const parts = [gym && `<i class="dot gym"></i>${gym} gym`, home && `<i class="dot home"></i>${home} home`].filter(Boolean);
  const head = !done.length ? 'Empty bar this week' : done.length >= goal ? 'Week done' : `${done.length} of ${goal} this week`;
  return `<section class="week"><svg viewBox="0 0 360 90" role="img" aria-label="${done.length} of ${goal} sessions this week"><rect class="rod" x="0" y="41" width="360" height="8" rx="4"/><rect class="collar" x="118" y="34" width="5" height="22" rx="2"/><rect class="collar" x="237" y="34" width="5" height="22" rx="2"/>${out}</svg>
  <p><strong>${head}</strong><span>${parts.length ? parts.join('') : 'Each session adds a plate'}</span></p></section>`;
}
/** The exercises that show what a session is about: not the warm-up on a bike. */
const faces = p => { const l = p.items.filter(i => !inMinutes(ex(i.ex))); return l.length ? l : p.items; };
const strip = p => `<span class="strip">${faces(p).slice(0, 5).map(i => thumb(ex(i.ex))).join('')}</span>`;
const lastDone = id => { const w = db.workouts.filter(x => x.prog === id).pop(); return w ? 'last done ' + ago(w.start) : ''; };
const findProgram = id => db.routines.find(r => r.id === id) || gymPrograms().find(p => p.id === id) || homePrograms().find(p => p.id === id);

const programCard = (p, meta) => `<button class="prog" data-a="program" data-x="${esc(p.id)}">${strip(p)}<span class="ptext"><strong>${esc(p.name)}</strong><span class="meta">${meta}</span>${p.blurb ? `<span class="blurb">${esc(p.blurb)}</span>` : ''}</span></button>`;

// ---------- what to do today ----------
const planDay = r => dateText(new Date(r.day + 'T12:00'));
const dayName = r => (r.day === isoDay(Date.now()) ? 'today' : planDay(r));
function todayCard() {
  const today = isoDay(Date.now()), all = plans(), due = all.find(r => r.day === today) || all.find(r => !r.day || r.day < today);
  const trained = db.workouts.some(w => isoDay(w.start) === today), up = due ? { p: due, why: due.blurb } : nextUp(), lazy = lazyFor(up.p);
  const what = (p, mins) => `<button class="who" data-a="program" data-x="${esc(p.id)}">${thumb(ex(faces(p)[0]?.ex))}<span><strong>${esc(p.name)}</strong><span class="meta">${plural(p.items.length, 'exercise')}, about ${mins} min</span></span></button>`;
  const more = all.filter(r => db.mode === 'home' || r !== due);
  const others = title => (more.length ? `<p class="meta also">${title}</p>${more.map(r => btn('program', r.id, `<strong>${esc(r.name)}</strong><span class="meta">${r.day ? dayName(r) : 'any day'}</span>`, 'planrow')).join('')}` : '');
  if (db.mode === 'home') return `<section class="card next"><p class="meta">${trained ? 'You already trained today. If you want more' : 'Suggested for today'}</p>${what(lazy.p, homeMinutes(lazy.p))}<p>${esc(lazy.why)}.</p>${btn('startHome', lazy.p.id, 'Start', 'main wide')}${others('Prepared by your assistant, for the gym')}</section>`;
  const head = due ? `Prepared by your assistant${due.day ? ' for ' + dayName(due) : ''}` : trained ? 'Done for today. Next time' : 'Suggested for today';
  return `<section class="card next"><p class="meta">${head}</p>${what(up.p, gymMinutes(up.p))}${up.why ? `<p>${esc(up.why)}${due ? '' : '.'}</p>` : ''}${btn('startGym', up.p.id, 'Start', 'main wide')}${!due && db.settings.me && shortOf(up.p).length > 2 ? btn('startShort', up.p.id, shortLabel(up.p), 'quiet wide') : ''}
  ${trained ? '' : `<button class="lazy" data-a="startHome" data-x="${lazy.p.id}"><span><strong>Too lazy to go?</strong><span class="meta">${esc(lazy.p.name)}, ${homeMinutes(lazy.p)} min at home. ${esc(lazy.why)}.</span></span>${icon('play')}</button>`}
  ${others(due ? 'Also prepared by your assistant' : 'Prepared by your assistant')}</section>`;
}

const shortLabel = p => `No time? ${plural(shortOf(p).length, 'exercise')}, ${gymMinutes({ items: shortOf(p) })} min`;
const cardMeta = p => [plural(p.items.length, 'exercise'), 'about ' + gymMinutes(p) + ' min', lastDone(p.id)].filter(Boolean).join(', ');
/** The plan made from the answers, or the invitation to make one. */
function planPart() {
  const me = db.settings.me, hint = planHint();
  if (!me) return `<section class="card ask"><strong>Get a plan made for you</strong><p>A few taps about your goal, your days and your body. The sets and reps are built on studies, the choice of exercises partly on coaching habit.</p>${btn('open', 'setup', 'Make my plan', 'main wide')}</section>`;
  return `${hint ? `<section class="card ask"><p>${esc(hint.text)}</p>${btn('takeHint', '', esc(hint.label), 'main wide')}${btn('keepPlan', '', 'Keep it as it is', 'quiet wide')}</section>` : ''}
  <h2>Your plan</h2><p class="meta plansub">${AIMS[me.aim]}, ${plural(me.days, 'day')} a week</p><div class="cards">${myPlan().map(p => programCard(p, cardMeta(p))).join('')}</div>
  <div class="two">${btn('open', 'plan', 'Why this plan', 'soft')}${btn('open', 'setup', 'Change it', 'soft')}</div>`;
}

const TABS = {
  train() {
    const a = db.active, g = db.guided && HOME_PROGRAMS.find(p => p.id === db.guided.prog);
    const resume = (a ? `<div class="resume"><span><strong>${esc(a.name)}</strong>${a.editing ? 'You were editing this' : 'In progress, started ' + (ago(a.start) === 'today' ? 'at ' + new Date(a.start).toTimeString().slice(0, 5) : ago(a.start))}</span>${btn('openActive', '', 'Continue', 'main small')}</div>` : '')
      + (g ? `<div class="resume"><span><strong>${esc(g.name)}</strong>You stopped halfway</span>${btn('resumeGuided', '', 'Continue', 'main small')}</div>` : '');
    const seg = `<div class="seg" role="group" aria-label="Where are you training">${btn('mode', 'gym', "I'm at the gym", db.mode === 'gym' ? 'on gym' : '', `aria-pressed="${db.mode === 'gym'}"`)}${btn('mode', 'home', "I'm staying home", db.mode === 'home' ? 'on home' : '', `aria-pressed="${db.mode === 'home'}"`)}</div>`;
    let body;
    if (db.mode === 'gym') {
      const card = p => programCard(p, cardMeta(p));
      const mine = db.routines.filter(r => !isPlan(r));
      body = planPart() + (mine.length ? `<h2>My routines</h2><div class="cards">${mine.map(card).join('')}</div>` : '')
        + `<h2>${mine.length || db.settings.me ? 'Ready-made' : 'Or pick a session'}</h2><div class="cards">${GYM_PROGRAMS.map(card).join('')}</div>
        <div class="two">${btn('startEmpty', '', 'Start empty workout', 'soft')}${btn('newRoutine', '', 'Build my own routine', 'soft')}</div>`;
    } else {
      const names = { 1: 'Barely any energy', 2: 'Some energy', 3: 'A proper session' };
      const homes = homePrograms();
      body = [1, 2, 3].map(n => { const list = homes.filter(p => p.energy === n); return list.length ? `<h2>${names[n]}</h2><div class="cards">` + list.map(p => programCard(p, [homeMinutes(p) + ' min', p.quiet ? 'no jumping' : 'some jumping', lastDone(p.id)].filter(Boolean).join(', '))).join('') + '</div>' : ''; }).join('');
    }
    return `<header class="title"><h1>Gym or Home</h1>${btn('open', 'settings', icon('gear'), 'ico', 'aria-label="Settings"')}</header><div class="top"><div>${weekBar()}${resume}${seg}</div>${resume ? '' : todayCard()}</div>${body}`;
  },
  library() { return `<header class="title"><h1>Exercises</h1></header>${libraryControls()}<div id="results">${libraryResults('exercise')}</div>`; },
  history() {
    const now = new Date(); if (!month) month = [now.getFullYear(), now.getMonth()];
    const [y, m] = month, first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate(), pad = (first.getDay() + 6) % 7;
    const inMonth = db.workouts.filter(w => { const d = new Date(w.start); return d.getFullYear() === y && d.getMonth() === m; });
    const by = {}; inMonth.forEach(w => { (by[new Date(w.start).getDate()] = by[new Date(w.start).getDate()] || []).push(w); });
    let cells = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span class="dow">${d}</span>`).join('') + '<span></span>'.repeat(pad);
    for (let d = 1; d <= days; d++) cells += `<span class="day ${dayKey(new Date(y, m, d)) === dayKey(now) ? 'today' : ''}">${d}<span class="dots">${(by[d] || []).slice(0, 3).map(w => `<i class="dot ${w.type}"></i>`).join('')}</span></span>`;
    const isNow = y === now.getFullYear() && m === now.getMonth();
    const gym = inMonth.filter(w => w.type === 'gym').length;
    const list = [...inMonth].reverse().map(sessionRow).join('');
    const weeks = streak();
    return `<header class="title"><h1>History</h1></header>${weeks > 1 ? `<p class="lead"><strong>${weeks} weeks in a row</strong> with ${plural(db.settings.goal, 'session')} or more</p>` : ''}
    <div class="split"><div><section class="cal"><div class="calhead">${btn('month', -1, icon('back'), 'ico', 'aria-label="Previous month"')}<strong>${first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</strong>${btn('month', 1, icon('back'), 'ico flip', `aria-label="Next month" ${isNow ? 'disabled' : ''}`)}</div><div class="grid7">${cells}</div>
    <p class="legend"><span><i class="dot gym"></i>${gym} gym</span><span><i class="dot home"></i>${inMonth.length - gym} home</span></p></section>${isNow && db.workouts.length ? muscleBars() : ''}</div>
    <div>${list || `<p class="empty">${db.workouts.length ? 'Nothing logged this month.' : 'Finished sessions show up here.'}</p>`}</div></div>`;
  },
};
const sessionRow = w => `<button class="row" data-a="session" data-x="${esc(w.id)}"><i class="bigdot ${w.type}"></i><span><strong>${esc(w.name)}</strong><span class="meta">${dateText(w.start)}, ${minutesOf(w)} min, ${plural(w.items.reduce((a, i) => a + i.sets.length, 0), 'set')}</span>${w.note ? `<span class="meta notel">${esc(w.note)}</span>` : ''}</span></button>`;
/** Hard sets per muscle over the last seven days, with a mark where the plan ends. One measure, so one colour; every value is written at its bar. */
function muscleBars() {
  const list = muscles(), all = volume(), planned = !!db.settings.me, top = Math.max(1, ...all.map(m => Math.max(m.sets, m.plan || 0))), never = list.filter(m => m.daysSince == null && !m.sets), wait = [...list].sort((a, b) => b.daysSince - a.daysSince)[0];
  const note = never.length ? 'Not trained yet: ' + listText(never.map(m => m.group)) : wait.daysSince ? `Waiting longest: ${wait.group}, last trained ${ago(Date.now() - wait.daysSince * DAY)}` : '';
  return `<section class="card groups"><strong>Hard sets per muscle, last 7 days</strong>${note ? `<p class="meta">${note}</p>` : ''}<ul class="${planned ? 'planned' : ''}">${all.map(m =>
    `<li><span>${m.part}</span><i style="--n:${(m.sets / top).toFixed(3)}"></i>${planned ? `<em style="--n:${(m.plan / top).toFixed(3)}"></em>` : ''}<b>${fmt(m.sets)}${planned ? `<small> of ${Math.round(m.plan)}</small>` : ''}</b></li>`).join('')}</ul><p class="meta">A muscle that only helps counts for half. Timed home sets count when you said the last reps were hard.</p></section>`;
}
const noteBox = w => (w.note ? `<p class="note">${esc(w.note)}</p>` : '');

// ---------- exercise library ----------
const GROUPS = ['all', 'chest', 'back', 'shoulders', 'arms', 'legs', 'core', 'cardio', 'stretch'];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const chips = (action, list, cur) => `<div class="chips">${list.map(([id, name]) => btn(action, id, name, cur === id ? 'on' : '', `aria-pressed="${cur === id}"`)).join('')}</div>`;
const libraryControls = () => `<div class="controls"><input id="q" type="search" placeholder="Search exercises or muscles" aria-label="Search exercises" value="${esc(lib.q)}" autocomplete="off">
  ${chips('libWhere', [['all', 'Everywhere'], ['gym', 'Gym'], ['home', 'Home']], lib.where)}${chips('libGroup', GROUPS.map(g => [g, g === 'all' ? 'All' : cap(g)]), lib.group)}</div>`;
function libraryResults(action, picked) {
  const words = lib.q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = EXERCISES.filter(e => (lib.where === 'all' || e.where === lib.where) && (lib.group === 'all' || e.group === lib.group)
    && words.every(w => (e.name + ' ' + e.group + ' ' + e.equip + ' ' + e.muscles.join(' ')).toLowerCase().replace(/[-_]/g, ' ').includes(w.replace(/[-_]/g, ' '))));
  if (!list.length) return '<p class="empty">No exercise matches. Try another word or filter.</p>';
  return `<div class="tiles">${list.map(e => { const n = picked ? picked.indexOf(e.id) + 1 : 0; return `<button class="tile ${n ? 'picked' : ''}" data-a="${action}" data-x="${e.id}" ${picked ? `aria-pressed="${!!n}"` : ''}>${thumb(e)}${n ? `<b class="badge">${n}</b>` : ''}<strong>${esc(e.name)}</strong><span class="meta">${cap(e.group)}, ${e.where}</span></button>`; }).join('')}</div>`;
}

function chart(e, points) {
  const p = points.filter(x => x.best != null).slice(-20);
  if (p.length < 2) return '';
  const W = 340, H = 150, L = 8, R = 44, T = 16, B = 22, v = p.map(x => x.best);
  let lo = Math.min(...v), hi = Math.max(...v); const padv = (hi - lo || hi * 0.1 || 1) * 0.15; lo = Math.max(0, lo - padv); hi += padv;
  const X = i => L + (W - L - R) * i / (p.length - 1), Y = n => T + (H - T - B) * (1 - (n - lo) / (hi - lo));
  const day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const pts = p.map((x, i) => [X(i), Y(x.best)]);
  const grid = [Math.min(...v), Math.max(...v)].filter((n, i, a) => a.indexOf(n) === i);
  return `<div class="chart"><p class="readout" id="readout"><strong>${metricText(e, v[v.length - 1])}</strong> ${dateText(p[p.length - 1].when)}</p>
  <svg viewBox="0 0 ${W} ${H}" id="chart" data-pts="${esc(JSON.stringify(p.map((x, i) => [pts[i][0], pts[i][1], metricText(e, x.best), dateText(x.when)])))}" role="img" aria-label="${METRIC[e.track][1]} over the last ${p.length} sessions, from ${metricText(e, v[0])} to ${metricText(e, v[v.length - 1])}">
  ${grid.map(n => `<line class="gridl" x1="${L}" x2="${W - R}" y1="${Y(n)}" y2="${Y(n)}"/><text x="${W - R + 8}" y="${Y(n) + 4}">${e.track === 't' ? clock(n) : fmt(n)}</text>`).join('')}
  <polyline points="${pts.map(q => q.map(n => n.toFixed(1)).join(',')).join(' ')}"/><line class="cross" id="cross" y1="${T}" y2="${H - B}" x1="${pts[pts.length - 1][0]}" x2="${pts[pts.length - 1][0]}"/><circle id="mark" r="5" cx="${pts[pts.length - 1][0]}" cy="${pts[pts.length - 1][1]}"/>
  <text x="${L}" y="${H - 5}">${day(p[0].when)}</text><text x="${W - R}" y="${H - 5}" text-anchor="end">${day(p[p.length - 1].when)}</text></svg></div>`;
}

const SCREENS = {
  exercise({ id }) {
    const e = ex(id), hist = progress(id), bests = hist.map(h => h.best).filter(b => b != null);
    const best = bests.length ? (isAssist(e) ? Math.min(...bests) : Math.max(...bests)) : null;
    const canAdd = db.active && !db.active.items.some(i => i.ex === id);
    return `${bar(e.name)}${figure(e, 'hero')}
    <div class="pad"><p class="lead">${esc(e.about)}</p>
    <div class="two">${btn('video', id, icon('play') + 'Watch video', 'soft')}${db.active ? (canAdd ? btn('addThis', id, icon('plus') + 'Add to workout', 'soft') : btn('openActive', '', 'Back to workout', 'soft')) : btn('startThis', id, 'Log this now', 'soft')}</div>
    <h2>How to do it</h2><ol class="steps">${e.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
    ${e.tips.length ? `<h2>Keep in mind</h2><ul class="tips">${[cue(id, e.where === 'home'), ...e.tips].filter(Boolean).map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
    <p class="muscles"><strong>Works</strong> ${esc(e.muscles.join(', '))}${e.also.length ? `<br><strong>Helps</strong> ${esc(e.also.join(', '))}` : ''}</p>
    <h2>Your progress</h2>${best != null ? `<p class="best"><span>${isAssist(e) ? 'Least help needed' : METRIC[e.track][1]}</span><strong>${metricText(e, best)}</strong></p>` : ''}
    ${chart(e, hist)}${hist.length ? `<div class="log">${hist.slice(-10).reverse().map(h => `<button class="logrow" data-a="session" data-x="${esc(h.id)}"><span>${dateText(h.when)}</span><span>${setsLine(e, h.sets)}</span></button>`).join('')}</div>` : '<p class="empty">Nothing logged yet.</p>'}</div>`;
  },

  program({ id, rounds }) {
    const p = findProgram(id); if (!p) return bar('Not found') + '<p class="empty">This routine was deleted.</p>';
    const home = !!p.energy, r = rounds || p.rounds;
    const row = i => { const e = ex(i.ex); const what = home ? `${i.work} s` : i.secs || e.track === 't' ? `${i.sets} × ${durText(i.secs || (inMinutes(e) ? 600 : 30))}` : `${i.sets} × ${i.reps || 10}${i.repsHi && i.repsHi !== i.reps ? '–' + i.repsHi : ''}`; return `<button class="row" data-a="exercise" data-x="${esc(i.ex)}">${thumb(e)}<span><strong>${esc(e.name)}</strong><span class="meta">${what}${home && e.uni ? ', switch sides halfway' : ''}</span>${i.was ? `<span class="meta">Instead of ${esc(ex(i.was).name)}: ${esc(i.why)}</span>` : ''}${cue(i.ex, home) ? `<span class="meta">${esc(cue(i.ex, home))}</span>` : ''}</span></button>`; };
    const plan = isPlan(p), mine = !plan && db.routines.some(x => x.id === id);
    return `${bar(p.name, mine ? btn('routineMenu', id, icon('more'), 'ico', 'aria-label="Routine options"') : '')}<div class="pad">
    ${plan ? `<p class="meta">Prepared by your assistant${p.day ? ' for ' + dayName(p) : ''}</p>` : ''}${p.blurb ? `<p class="lead">${esc(p.blurb)}</p>` : ''}
    ${home ? `<div class="stepper"><span><strong>${homeMinutes(p, r)} min</strong><span class="meta">${plural(r, 'round')}${p.quiet ? ', no jumping' : ''}</span></span>${btn('rounds', -1, icon('minus'), 'ico', `aria-label="Fewer rounds" ${r <= 1 ? 'disabled' : ''}`)}${btn('rounds', 1, icon('plus'), 'ico', `aria-label="More rounds" ${r >= 6 ? 'disabled' : ''}`)}</div>` : `<p class="meta">About ${gymMinutes(p)} min with rests</p>`}
    ${p.items.map(row).join('')}
    ${home || shortOf(p).length < 3 || p.items.length < 5 ? '' : btn('startShort', id, shortLabel(p), 'soft wide')}
    ${home || mine ? '' : btn('copyRoutine', id, 'Make my own version', 'quiet wide')}${plan ? btn('delPlan', id, 'Remove', 'quiet wide') : ''}</div>
    <div class="dock">${btn(home ? 'startHome' : 'startGym', id, 'Start', 'main wide')}</div>`;
  },

  workout() {
    const w = db.active; if (!w) return bar('Workout') + '<p class="empty">No workout in progress.</p>';
    const cards = w.items.map((it, i) => exerciseCard(it, i, w)).join('');
    const right = w.editing ? btn('finish', '', 'Save', 'main small') : `<span class="elapsed" id="elapsed">${elapsed(w)}</span>${btn('finish', '', 'Finish', 'main small')}`;
    return `${bar(w.name, right)}<div class="pad">${cards || '<p class="empty">Add your first exercise to begin.</p>'}
    ${btn('pick', 'workout', icon('plus') + 'Add exercise', 'soft wide')}${noteBox(w)}${btn('note', '', w.note ? 'Edit note' : 'Add a note', 'quiet wide')}${btn('discard', '', w.editing ? 'Cancel editing' : 'Discard workout', 'quiet wide')}</div>`;
  },

  picker(s) {
    const swap = s.to === 'swap';
    return `${bar(swap ? 'Swap for' : 'Add exercises')}${libraryControls()}<div id="results">${libraryResults('toggle', s.picked)}</div><div class="dock">${btn('pickDone', '', s.picked.length ? 'Add ' + plural(s.picked.length, 'exercise') : 'Tap the ones you want', 'main wide', s.picked.length ? '' : 'disabled')}</div>`;
  },

  routine(s) {
    const r = s.draft;
    const step = (i, k, label, val) => `<span class="mini"><span class="meta">${label}</span>${btn('rStep', [i, k, -1], icon('minus'), 'ico', `aria-label="Less ${label.toLowerCase()}"`)}<b>${val}</b>${btn('rStep', [i, k, 1], icon('plus'), 'ico', `aria-label="More ${label.toLowerCase()}"`)}</span>`;
    return `${bar(s.isNew ? 'New routine' : 'Edit routine', btn('saveRoutine', '', 'Save', 'main small'))}<div class="pad">
    <label class="field">Name<input id="rname" maxlength="40" value="${esc(r.name)}" placeholder="For example: Tuesday legs"></label>
    ${r.items.map((it, i) => { const e = ex(it.ex); return `<section class="card"><div class="cardhead">${thumb(e)}<strong>${esc(e.name)}</strong>${btn('rMove', [i, -1], icon('up'), 'ico', `aria-label="Move up" ${i ? '' : 'disabled'}`)}${btn('rMove', [i, 1], icon('down'), 'ico', `aria-label="Move down" ${i < r.items.length - 1 ? '' : 'disabled'}`)}${btn('rDel', i, icon('x'), 'ico', `aria-label="Remove ${esc(e.name)}"`)}</div>
      <div class="minis">${step(i, 'sets', 'Sets', it.sets)}${e.track === 't' ? step(i, 'secs', 'Time', durText(it.secs || 30)) : step(i, 'reps', 'Reps', it.reps || 10)}${step(i, 'rest', 'Rest', it.rest + ' s')}</div></section>`; }).join('')}
    ${btn('pick', 'routine', icon('plus') + 'Add exercises', 'soft wide')}</div>`;
  },

  summary({ id }) {
    const w = db.workouts.find(x => x.id === id); if (!w) return bar('Done');
    const rec = records(w), sets = w.items.reduce((a, i) => a + i.sets.length, 0);
    return `<div class="pad summary"><h1>${w.type === 'home' ? 'Done, without leaving home' : 'Workout saved'}</h1>${weekBar(true)}
    <p class="lead">${esc(w.name)}: ${minutesOf(w)} min, ${plural(sets, 'set')}.</p>
    ${rec.length ? `<h2>New records</h2>${rec.map(r => { const e = ex(r.ex); return `<div class="row static">${thumb(e)}<span><strong>${esc(e.name)}</strong><span class="meta">${metricText(e, r.now)}, was ${metricText(e, r.old)}</span></span></div>`; }).join('')}` : ''}
    ${w.type === 'home' && w.prog !== 'home-barely' && w.items.some(i => !['stretch', 'cardio'].includes(ex(i.ex).group)) ? `<h2>How were the last reps?</h2><div class="wrap">${chips('felt', [['easy', 'Could do a lot more'], ['right', 'Hard, but good'], ['hard', 'Too hard']].map(([k, n]) => [id + ',' + k, n]), id + ',' + (w.felt || ''))}</div><p class="meta">Two easy sessions in a row and the exercises get harder. Two that were too hard and they get easier.</p>` : ''}
    ${noteBox(w)}${btn('note', id, w.note ? 'Edit note' : 'Add a note', 'soft wide')}${w.type === 'gym' && !w.prog ? btn('sessionToRoutine', id, 'Save as a routine', 'soft wide') : ''}</div><div class="dock">${btn('home', '', 'Done', 'main wide')}</div>`;
  },

  session({ id }) {
    const w = db.workouts.find(x => x.id === id); if (!w) return bar('Not found') + '<p class="empty">This session was deleted.</p>';
    return `${bar(w.name)}<div class="pad"><p class="lead">${dateText(w.start)} at ${new Date(w.start).toTimeString().slice(0, 5)}, ${minutesOf(w)} min ${w.type === 'home' ? 'at home' : 'at the gym'}</p>${noteBox(w)}
    ${w.items.map(it => { const e = ex(it.ex); return `<button class="row top" data-a="exercise" data-x="${esc(it.ex)}">${thumb(e)}<span><strong>${esc(e.name)}</strong><span class="meta">${w.type === 'home' ? setsLine(e, it.sets) : it.sets.map(s => esc(setText(e, s))).join('<br>')}</span></span></button>`; }).join('')}
    <div class="two">${w.type === 'gym' ? btn('repeat', id, 'Do it again', 'soft') + btn('editSession', id, 'Edit', 'soft') : findProgram(w.prog) ? btn('program', w.prog, 'Do it again', 'soft') : ''}</div>
    ${btn('note', id, w.note ? 'Edit note' : 'Add a note', 'quiet wide')}${btn('deleteSession', id, 'Delete session', 'quiet wide')}</div>`;
  },

  settings() {
    const s = db.settings, line = (label, sub, ctl) => `<div class="set"><span><strong>${label}</strong>${sub ? `<span class="meta">${sub}</span>` : ''}</span>${ctl}</div>`;
    const sw = (k, on, label) => btn('toggleSet', k, '<i></i>', 'switch' + (on ? ' on' : ''), `role="switch" aria-checked="${on}" aria-label="${label}"`);
    return `${bar('Settings')}<div class="pad">
    ${line('Your plan', s.me ? `${AIMS[s.me.aim]}, ${plural(s.me.days, 'gym day')} a week` : 'Not made yet', btn('open', s.me ? 'plan' : 'setup', s.me ? 'Open' : 'Make it', 'soft'))}
    ${line('Weekly goal', 'Gym and home both count', `<span class="mini">${btn('goal', -1, icon('minus'), 'ico', 'aria-label="Lower goal"')}<b>${s.goal}</b>${btn('goal', 1, icon('plus'), 'ico', 'aria-label="Raise goal"')}</span>`)}
    ${line('Barbell weight', 'Used for the plate hint', chips('barKg', [[10, '10'], [15, '15'], [20, '20']], s.bar))}
    ${line('Sounds', 'Beeps for rests and home sessions', sw('sound', s.sound, 'Sounds'))}
    ${bridge ? line('Keep screen on', 'Only while you train', sw('awake', s.awake, 'Keep screen on')) : ''}
    ${pcPage ? phoneHtml() : bridge ? pcHtml() : ''}
    <h2>Your data</h2><p>${pcPage ? 'Your log is kept on this PC. A phone you link gets a copy.' : !bridge ? 'Everything stays in this browser.' : db.pc ? 'Your log is on this phone and on your PC. If Android backup is on, your Google account keeps a copy too.' : 'Your log is on this phone. If Android backup is on, your Google account keeps a copy too. Save a backup before you change phone or reinstall.'}</p>
    <div class="two">${btn('exportData', '', 'Save a backup', 'soft')}${btn('importData', '', 'Restore a backup', 'soft')}</div>
    <h2>Credits</h2><p>${btn('link', 'https://repdb.co', 'Exercise data by RepDB (repdb.co)', 'link')}<br>Illustrations and instructions are from RepDB's free tier. Typeface: Archivo, SIL Open Font License.</p>
    <p class="meta">Exercise instructions are general information, not medical advice. Stop if something hurts.</p></div>`;
  },

  player() { return playerHtml(); },

  /** The questions. Everything is a tap, and nothing changes before the button at the bottom. */
  setup(s) {
    const d = s.draft = s.draft || (db.settings.me ? clone(db.settings.me) : { aim: '', level: '', days: 3, squat: '', raised: null, push: '', pain: [], swap: {} });
    const q = (title, sub, k, list) => `<h2>${title}</h2>${sub ? `<p class="meta">${sub}</p>` : ''}<div class="wrap">${chips('answer', list.map(([v, n]) => [k + ':' + v, n]), k + ':' + d[k])}</div>`, of = o => Object.entries(o);
    const odd = ['heels', 'fold'].includes(d.squat), ready = d.aim && d.level;
    return `${bar(db.settings.me ? 'Change your plan' : 'Your plan')}<div class="pad">
    ${q('What do you want most?', '', 'aim', of(AIMS))}
    ${q('How long have you lifted regularly?', 'All together, also if it was a while ago.', 'level', of(LEVELS))}
    ${q('Gym days a week', 'What you really manage. Fewer days get fuller sessions.', 'days', [1, 2, 3, 4, 5].map(n => [n, n]))}
    ${q('How do you squat?', 'Do five slow squats without weight and film them from the side. This says more about your build than measuring your legs.', 'squat', of(SQUATS))}
    ${odd ? q('And with your heels raised?', 'Try again with your heels on a firm book, about 3 cm, and your feet wider.', 'raised', [[true, 'That is better'], [false, 'No better']]) : ''}
    ${q('Full push-ups in a row', 'So the home sessions fit you.', 'push', of(PUSHUPS))}
    <h2>Does anything hurt?</h2><p class="meta">Exercises that load it are replaced, or done only as deep as is comfortable. Tap what applies.</p><div class="wrap"><div class="chips">${of(PAINS).map(([k, n]) => btn('sore', k, n, d.pain.includes(k) ? 'on' : '', `aria-pressed="${d.pain.includes(k)}"`)).join('')}</div></div>
    <div class="card safety"><strong>See a doctor before you start</strong><p>if you get chest pain, have fainted or lost your balance from dizziness, or were told to train only under supervision. With a heart condition, high blood pressure, another long-term illness, a recent operation or a pregnancy, ask first too.</p></div>
    ${db.settings.me ? btn('dropPlan', '', 'Stop using a plan', 'quiet wide') : ''}</div>
    <div class="dock">${btn('savePlan', '', ready ? (db.settings.me ? 'Update my plan' : 'Make my plan') : 'Pick a goal and your experience', 'main wide', ready ? '' : 'disabled')}</div>`;
  },

  plan() {
    const me = db.settings.me; if (!me) return bar('Your plan') + '<p class="empty">No plan yet.</p>';
    const list = myPlan(), lifts = list.filter(p => !p.cardio), week = planWeek(me), walk = planCardio(me), mins = list.map(gymMinutes), swaps = Object.entries(me.swap).filter(([, b]) => !sore(b, me)), changed = new Map(lifts.flatMap(p => p.items).filter(i => i.was).map(i => [i.was + i.ex, i]));
    const eat = { fat: 'Food decides most of the fat loss. Stay at most about 500 kcal a day below what you need, and eat about 1.6 g of protein per kg of body weight a day.', muscle: 'Eat enough, with about 1.6 g of protein per kg of body weight a day.', strength: 'Eat enough, with about 1.6 g of protein per kg of body weight a day.' }[me.aim];
    const why = { muscle: `Hard sets for every muscle, spread over your days.${me.days === 2 ? ' Two days give about 6 for each big muscle. That works, and a third day adds a little.' : ''} Your days set the split, as full body and split days work equally well.`, strength: `A main leg lift and a main press with more weight and fewer reps${me.days > 1 ? ', each at least twice a week' : ''}. The rest supports them.`, fat: 'Lifting at your usual weights helps you lose less muscle while you lose fat. The rest of the time goes to cardio.', health: me.days === 1 ? 'One short session for the whole body. Two versions take turns.' : `Two short sessions for the whole body${me.days > 2 ? ', and cardio on the other days' : '. Add cardio on other days'}.` }[me.aim];
    return `${bar('Why this plan', btn('open', 'setup', 'Change', 'soft small'))}<div class="pad"><p class="lead">${why}</p>
    ${me.level === 'new' && me.aim !== 'health' ? '<p>The first eight weeks use mostly machines and a modest number of sets. Beginners grow from less.</p>' : ''}
    <p class="meta">${plural(me.days, 'day')} a week, ${Math.min(...mins) === Math.max(...mins) ? mins[0] : `${Math.min(...mins)} to ${Math.max(...mins)}`} min each time${walk ? ', cardio included' : ''}</p>
    ${me.days === 1 ? '<p>One day a week makes beginners stronger and keeps what you have. Two days do clearly more for muscle.</p>' : ''}
    <h2>Hard sets a week</h2><ul class="weekly">${Object.entries(week).map(([k, n]) => `<li><span>${k}</span><b>${fmt(Math.round(n * 2) / 2)}</b></li>`).join('')}</ul><p class="meta">A muscle that only helps counts for half.</p>
    ${changed.size || swaps.length ? `<h2>Changed for you</h2>${[...changed.values()].map(i => `<p><strong>${esc(ex(i.ex).name)}</strong> instead of ${esc(ex(i.was).name)}: ${esc(i.why)}.</p>`).join('')}${swaps.map(([a, b]) => `<div class="planrow"><span>${esc(ex(b).name)} for ${esc(ex(a).name)}</span>${btn('unswap', a, 'Undo', 'quiet')}</div>`).join('')}` : ''}
    ${['heels', 'fold'].includes(me.squat) && me.raised !== false && lifts.some(p => p.items.some(i => SQUAT_LIKE.includes(i.ex))) ? `<p><strong>Squats</strong>: ${esc(cue('squat'))}</p>` : ''}
    <h2>How hard</h2><p>${esc(effort(ex('squat'), 10))}. When every set reaches the top of its range, the app suggests a little more weight.</p>
    <h2>Beside the gym</h2><p>${walk ? `The plan holds about ${walk} minutes of cardio a week. ` : ''}${walk >= 150 ? 'That is what health guidelines ask for.' : `Health guidelines ask for 150 minutes of cardio a week${walk ? `, so add about ${Math.round((150 - walk) / 10) * 10}` : ''}. Brisk walking or cycling counts, and any amount helps.`}</p>${eat ? `<p>${eat} With kidney disease, ask your doctor first.</p>` : ''}
    ${btn('open', 'science', 'The studies behind it', 'soft wide')}</div>`;
  },

  science() {
    return `${bar('The studies behind it')}<div class="pad"><p class="lead">What is known, how sure it is, and where the app relies on coaching habit. Most studies followed young adults for two to three months.</p>
    ${SCIENCE.map(x => `<section class="card"><div class="cardhead grade"><strong>${esc(x.title)}</strong><span class="meta">${x.grade}</span></div><p>${esc(x.text)}</p>${x.refs.map(([n, id]) => btn('link', `https://pubmed.ncbi.nlm.nih.gov/${id}/`, esc(n), 'link')).join(' ')}</section>`).join('')}
    <p class="meta">Strong: many studies agree. Moderate: good studies with limits. Weak: few or small studies.</p></div>`;
  },
};

// ---------- settings: the phone and the PC ----------
const syncLine = () => { const at = pcLink()?.at; return `${running ? 'Syncing' : at ? `Last sync ${ago(at)} at ${new Date(at).toTimeString().slice(0, 5)}` : 'Not synced yet'}${!running && syncError ? `<span class="problem">${esc(syncError)}</span>` : ''}`; };
function showSync() { const el = $('#syncline'); if (el) el.innerHTML = syncLine(); }
function pcHtml() {
  if (!db.pc) return `<h2>Your PC</h2><p>Keep the same log on this phone and on the Gym or Home page on your PC.</p>${btn('linkPc', '', 'Link to your PC', 'soft wide')}`;
  return `<h2>Your PC</h2><p>Linked to <strong>${esc(hostOf(db.pc.url))}</strong></p><p class="meta" id="syncline">${syncLine()}</p><div class="two">${btn('syncNow', '', 'Sync now', 'soft')}${btn('unlinkPc', '', 'Unlink', 'soft')}</div>`;
}
function phoneHtml() {
  const p = pairing, copy = (id, label, text) => `<label class="field">${label}<span class="copy"><input id="${id}" readonly value="${esc(text)}">${btn('copy', id, 'Copy', 'soft')}</span></label>`;
  const body = !p ? '<p class="meta">Looking for an address your phone can use.</p>'
    : p.link ? `<p>Scan this with your phone's camera, then tap the button on the page that opens.</p><div class="qr">${p.qr || ''}</div>${copy('paircode', 'Or paste this code in the app, under Settings, Your PC', p.code)}
      ${btn('unlinkAll', '', 'Unlink all phones', 'quiet wide')}`
    : p.help ? `<p>${esc(p.help.text)}</p>${copy('paircmd', 'Command', p.help.command)}${btn('checkAddress', '', 'Check again', 'soft wide')}`
    : `<p>The code could not be loaded.</p>${btn('checkAddress', '', 'Try again', 'soft wide')}`;
  return `<h2>Your phone</h2>${body}<h2>This page</h2><p class="meta" id="syncline">${syncLine()}</p>${btn('syncNow', '', 'Sync now', 'soft wide')}`;
}
/** Both ways in, a pasted code and the camera, ask first. */
function askLink(pc) {
  if (loadProblem) return showLocked();
  ask('Link this phone to your PC?', `Your sessions here and on ${hostOf(pc.url)} are put together, and stay the same on both from now on. Only link to a PC of your own.`, 'Link', async () => {
    db.pc = pc; syncError = ''; saveNow(); refreshSettings(); await syncNow(); toast(syncError || 'Linked. Your log is on both now.'); refreshSettings();
  });
}
const refreshSettings = () => { if (topView()?.v === 'settings' && !sheetOpen) render(); };

function setsLine(e, sets) {
  const t = sets.map(s => setText(e, s));
  return esc(t.length > 1 && t.every(x => x === t[0]) ? `${t.length} × ${t[0]}` : t.join(', '));
}

// ---------- logging a gym workout ----------
const elapsed = w => { const s = Math.floor((Date.now() - w.start) / 1000), h = Math.floor(s / 3600); return h ? h + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : clock(s); };
function plateHint(it, e) {
  if (!usesPlates(e)) return '';
  // Always one line of the same height, so the set rows never move under a finger.
  const s = it.sets.find(x => !x.done) || it.sets[it.sets.length - 1], b = db.settings.bar;
  if (!s || !s.kg) return '<p class="plates"><span>Enter a weight to see the plates</span></p>';
  if (s.kg < b) return `<p class="plates"><span>Lighter than the ${b} kg bar</span></p>`;
  const { plates, left } = platesFor(s.kg, b); let x = 26;
  const H = { 25: 40, 20: 40, 15: 36, 10: 31, 5: 25, 2.5: 20, 1.25: 16 }, WD = { 25: 11, 20: 10, 15: 9, 10: 8, 5: 7, 2.5: 6, 1.25: 5 };
  const rects = plates.map(p => { const r = `<rect class="p${String(p).replace('.', '_')}" x="${x}" y="${22 - H[p] / 2}" width="${WD[p]}" height="${H[p]}" rx="2"/>`; x += WD[p] + 2; return r; }).join('');
  return `<p class="plates"><svg viewBox="0 0 120 44" aria-hidden="true"><rect class="rod" x="0" y="20" width="112" height="4" rx="2"/><rect class="collar" x="20" y="14" width="4" height="16" rx="1"/>${rects}</svg><span>${plates.length ? plates.map(fmt).join(' + ') + ' on each side' : 'Just the bar'}${left ? `, ${fmt(left)} kg short` : ''}</span></p>`;
}
/** When to stop (said again only when it changes), how to warm up, and what this body needs. */
const coachLines = (it, i, w, e) => { const hard = q => (q && q.lo ? effort(ex(q.ex), q.hi) + '.' : ''), before = w.items.slice(0, i).filter(q => q.lo).pop(), l = [hard(it) !== hard(before) ? hard(it) : '', warmUp(w.items, i) && warmUp(w.items, i) + '.', cue(it.ex)].filter(Boolean); return l.length ? `<p class="meta coach">${l.map(esc).join('<br>')}</p>` : ''; };
function exerciseCard(it, i, w) {
  const e = ex(it.ex), last = lastSets(it.ex, w.editing || w.id, nthOf(w.items, i), w.editing ? w.start : Infinity), mins = inMinutes(e);
  const tip = w.editing ? null : advice(it.ex, it.lo, it.hi, w.id, nthOf(w.items, i));
  const cols = e.track === 'w' ? 'c4' : 'c3';
  const inp = (j, k, v, label) => `<input inputmode="decimal" enterkeyhint="done" autocomplete="off" data-i="${i}" data-j="${j}" data-k="${k}" value="${v}" aria-label="${label}, set ${j + 1}" placeholder="–">`;
  const rows = it.sets.map((s, j) => {
    const prev = last && last.sets[j] ? esc(setText(e, last.sets[j]).replace(' kg × ', ' × ').replace(' reps', '')) : '–';
    const f = e.track === 'w' ? inp(j, 'kg', fmt(s.kg), 'Weight') + inp(j, 'reps', fmt(s.reps), 'Reps') : e.track === 'r' ? inp(j, 'reps', fmt(s.reps), 'Reps') : inp(j, mins ? 'min' : 'secs', mins ? fmt(s.secs == null ? null : s.secs / 60) : fmt(s.secs), mins ? 'Minutes' : 'Seconds');
    return `<div class="set-row ${cols} ${s.done ? 'done' : ''}">${btn('setMenu', [i, j], j + 1, 'num', `aria-label="Set ${j + 1} options"`)}<span class="prev">${prev}</span>${f}${btn('tick', [i, j], icon('check'), 'tick', `aria-label="Set ${j + 1} done" aria-pressed="${s.done}"`)}</div>`;
  }).join('');
  const head = e.track === 'w' ? `<span>${kgLabel(e)}</span><span>reps</span>` : `<span>${e.track === 'r' ? 'reps' : mins ? 'min' : 'sec'}</span>`;
  return `<section class="card"><div class="cardhead"><button class="who" data-a="exercise" data-x="${esc(it.ex)}">${thumb(e)}<span><strong>${esc(e.name)}</strong><span class="meta">${[it.target, 'rest ' + durText(it.rest)].filter(Boolean).join(', ')}</span></span></button>${btn('itemMenu', i, icon('more'), 'ico', `aria-label="${esc(e.name)} options"`)}</div>
  ${w.editing ? '' : coachLines(it, i, w, e)}${plateHint(it, e)}${tip ? `<p class="tip"><span>${tip.why}.</span>${tip.kg != null && tipSets(it, tip).length ? btn('useTip', i, `Use ${fmt(tip.kg)} ${kgLabel(e)}`, 'soft small') : ''}</p>` : ''}<div class="set-row headrow ${cols}"><span>Set</span><span>Last time</span>${head}<span></span></div>${rows}${btn('addSet', i, icon('plus') + 'Add set', 'quiet addset')}</section>`;
}
/** The sets a suggested weight goes into: not done yet, and still empty or at last time's weight. Warm-ups stay as they are. */
const tipSets = (it, tip) => it.sets.filter(s => !s.done && (s.kg == null || s.kg === tip.from));
/** Put another exercise in the place of one, with the same sets, reps and rest. What was ticked stays logged under the old one. */
function swapItem(at, id) {
  const old = db.active.items[at], did = old.sets.filter(q => q.done), e = ex(id), like = old.lo && e.track !== 't', timed = e.track === 't';
  const it = itemFromPlan({ ex: id, sets: timed && inMinutes(e) ? 1 : Math.max(1, old.sets.length - did.length), reps: timed ? null : like ? old.lo : 10, repsHi: like ? old.hi : null, secs: timed && ex(old.ex).track === 't' ? old.sets[0].secs : null, rest: old.rest });
  db.active.items.splice(at, 1, ...(did.length ? [{ ...old, sets: did }] : []), it);
  const p = myPlan().find(q => q.id === db.active.prog);
  if (p && !sore(id) && p.items.some(i => i.ex === old.ex) && !p.items.some(i => i.ex === id)) openSheet(`<h2>Always ${esc(e.name)}?</h2><p>Your plan can use it instead of ${esc(ex(old.ex).name)} from now on.</p><div class="stackbtn">${btn('alwaysSwap', old.ex + ',' + id, 'From now on', 'main')}${btn('closeSheet', '', 'Only today', 'quiet')}</div>`);
}
const tickedItems = w => w.items.map(it => ({ ...it, sets: it.sets.filter(s => s.done) })).filter(it => it.sets.length);
/** Move a workout to the history. If Finish was forgotten it ended at the last ticked set, not now. */
function storeWorkout(w) {
  const done = { ...w, items: tickedItems(w), end: w.last && Date.now() - w.last > 30 * 60000 ? w.last + 60000 : Date.now() }; delete done.last;
  return put('workouts', done);
}
/** items is a function: the sets are prefilled only after a previous workout has been saved. */
function startWorkout(name, items, prog) {
  const begin = () => { db.active = { id: uid(), type: 'gym', name, prog: prog || '', start: Date.now(), end: null, items: items() }; stopRest(); saveNow(); stack = []; go('workout'); };
  const w = db.active; if (!w) return begin();
  const n = tickedItems(w).reduce((a, it) => a + it.sets.length, 0);
  if (w.editing) ask('Stop editing?', `Your changes to "${w.name}" will be lost. The saved session stays as it was.`, 'Stop editing and start', begin, true);
  else if (n) ask('Save the current workout first?', `"${w.name}" was never finished. Its ${plural(n, 'ticked set')} will be saved in History.`, 'Save it and start', () => { storeWorkout(w); begin(); });
  else begin();
}
function finishWorkout() {
  const w = db.active, items = tickedItems(w);
  if (!items.length) { toast('Tick at least one set first.'); return; }
  const save = () => {
    const isEdit = w.editing; let done;
    if (isEdit) {
      done = { ...w, items, id: isEdit }; delete done.editing; delete done.last; put('workouts', done);
    } else done = storeWorkout(w);
    db.active = null; stopRest(); saveNow(); stack = [];
    if (isEdit) { tab = 'history'; go('session', { id: done.id }); toast('Changes saved.'); } else { tab = 'train'; go('summary', { id: done.id }); chime(); }
  };
  const open = w.items.reduce((a, it) => a + it.sets.filter(s => !s.done).length, 0);
  if (open) ask(w.editing ? 'Save changes?' : 'Finish workout?', `${plural(open, 'set')} not ticked. Only ticked sets are saved.`, w.editing ? 'Save' : 'Finish', save); else save();
}

// rest timer, based on the clock so it stays right when the app sleeps
let rest = null;     // mirrored in db.rest so it survives the app being closed
const keepRest = () => { db.rest = rest && { ...rest }; saveSoon(); };
function startRest(secs, note) {
  if (!secs) return stopRest();
  rest = { end: Date.now() + secs * 1000, total: secs, note }; keepRest(); armRest(); drawRest();
}
function armRest() { try { if (bridge) { bridge.askNotifications(); bridge.scheduleRest(Math.max(1, Math.round((rest.end - Date.now()) / 1000)), 'Rest is over', rest.note); } } catch (e) { /* preview */ } }
function stopRest() { rest = null; keepRest(); try { bridge && bridge.cancelRest(); } catch (e) { /* preview */ } drawRest(); }
function drawRest() {
  const el = $('#rest'), show = !!rest && !player && !['summary'].includes(topView()?.v);
  el.hidden = !show; document.body.classList.toggle('resting', show);
  if (!show) return;
  el.className = topView() ? '' : 'abovetabs';
  el.innerHTML = `<i id="restfill"></i><button class="resttime" data-a="openActive" data-x="" aria-label="Rest timer, back to workout"><b id="restleft"></b><span>${esc(rest.note)}</span></button>${btn('restAdd', -15, '−15', 'rb', 'aria-label="15 seconds less"')}${btn('restAdd', 15, '+15', 'rb', 'aria-label="15 seconds more"')}${btn('restSkip', '', 'Skip', 'rb')}`;
  tickRest();
}
function tickRest() {
  if (!rest) return;
  const left = (rest.end - Date.now()) / 1000;
  if (left <= 0) { rest = null; keepRest(); if (left > -3) chime(); drawRest(); return; }
  const a = $('#restleft'), f = $('#restfill'); if (a) a.textContent = clock(Math.ceil(left)); if (f) f.style.transform = `scaleX(${Math.min(1, left / rest.total)})`;
}

// ---------- guided home session ----------
let player = null;   // {prog, rounds, steps, idx, left, end, paused, start, done, said}
function startHome(prog, rounds, from) {
  wakeAudio();
  const steps = buildSteps(prog, rounds), idx = from ? Math.min(from.idx, steps.length - 1) : 0;
  player = { prog, rounds, steps, idx, paused: false, start: from ? from.start : Date.now(), done: from ? from.done : {}, said: {} };
  if (from) { const s = steps[idx]; if (s.kind === 'work') player.steps[idx] = { ...s }; }
  stack = []; beginStep(idx); go('player');
}
function beginStep(i) {
  player.idx = i; player.left = player.steps[i].secs; player.end = Date.now() + player.left * 1000; player.said = {};
  db.guided = { prog: player.prog.id, rounds: player.rounds, idx: i, start: player.start, done: player.done }; saveNow();
}
function creditStep(full) {
  const s = player.steps[player.idx]; if (s.kind !== 'work') return;
  const secs = full ? s.secs : Math.floor(s.secs - Math.max(0, player.paused ? player.left : (player.end - Date.now()) / 1000));
  (player.done[s.ex] = player.done[s.ex] || []).push(secs >= 5 ? secs : 0);   // one entry per step, so Previous can undo exactly one
}
function nextStep(full) {
  creditStep(full);
  if (player.idx + 1 >= player.steps.length) return endHome();
  const wasPaused = player.paused; beginStep(player.idx + 1); if (wasPaused) player.end = 0;
  const k = player.steps[player.idx].kind; if (full) { if (k === 'work') { beep(1320, 0.4); buzz(300); } else { beep(660, 0.4); buzz(150); } }
  render(0);
}
/** Log a guided session, complete or not. Returns null when nothing was done. */
function saveHome(p) {
  const items = Object.entries(p.done).filter(([, s]) => Array.isArray(s) && s.some(n => n > 0)).map(([id, s]) => ({ ex: id, rest: 0, target: '', sets: s.filter(n => n > 0).map(secs => ({ kg: null, reps: null, secs, done: true })) }));
  if (!items.length) return null;
  const w = { id: uid(), type: 'home', name: p.prog.name, prog: p.prog.id, start: p.start, end: 0, items };
  // Count time spent training, not a break of several hours in the middle.
  const planned = p.steps.slice(0, p.idx + 1).reduce((a, s) => a + s.secs, 0) * 1000;
  w.end = Math.min(Date.now(), p.start + planned * 1.5);
  return put('workouts', w);
}
function endHome() {
  const w = saveHome(player); player = null; db.guided = null; stack = []; tab = 'train'; saveNow();
  if (w) { go('summary', { id: w.id }); chime(); } else { render(0); toast('Nothing done yet, so nothing was saved.'); }
}
function setPaused(on) {
  if (!player || player.paused === on) return;
  if (on) { player.left = Math.max(0, (player.end - Date.now()) / 1000); player.paused = true; } else { wakeAudio(); player.end = Date.now() + player.left * 1000; player.paused = false; }
  if (topView()?.v === 'player') render();
}
function playerHtml() {
  const s = player.steps[player.idx], e = ex(s.ex), work = s.kind === 'work';
  const upcoming = player.steps.slice(player.idx + 1).find(x => x.kind === 'work');
  const n = player.steps.filter(x => x.kind === 'work').length, at = player.steps.slice(0, player.idx + 1).filter(x => x.kind === 'work').length;
  return `<div class="player ${s.kind}"><header class="bar">${btn('quitHome', '', icon('x'), 'ico', 'aria-label="Stop session"')}<h1>${esc(player.prog.name)}</h1><span class="right meta">${work ? at : at + 1} of ${n}</span></header>
  <div class="segs">${player.steps.map((x, i) => (x.kind === 'work' ? `<i class="${i < player.idx ? 'past' : i === player.idx ? 'cur' : ''}"></i>` : '')).join('')}</div>
  <button class="figbtn" data-a="peek" data-x="${esc(s.ex)}" aria-label="How to do ${esc(e.name)}">${figure(e, 'hero')}</button>
  <div class="now"><p class="state">${work ? (e.uni ? '<span id="side">First side</span>' : 'Go') : s.kind === 'ready' ? 'Get ready for' : 'Rest, next up'}</p><h2>${esc(e.name)}</h2><p class="count" id="count">${clock(Math.ceil(player.paused ? player.left : (player.end - Date.now()) / 1000))}</p></div>
  <p class="then">${work && upcoming ? 'Then ' + esc(ex(upcoming.ex).name) : work ? 'Last one' : esc((cue(s.ex, true) || e.tips[0] || e.steps[0] || ''))}</p>
  <div class="ctrl">${btn('stepBack', '', icon('prev'), 'ico big', `aria-label="Previous" ${player.idx ? '' : 'disabled'}`)}${btn('pause', '', icon(player.paused ? 'play' : 'pause'), 'pp', `aria-label="${player.paused ? 'Continue' : 'Pause'}"`)}${btn('stepNext', '', icon('next'), 'ico big', 'aria-label="Skip"')}</div></div>`;
}
function tickPlayer() {
  if (!player || player.paused) return;
  const s = player.steps[player.idx], left = (player.end - Date.now()) / 1000;
  if (left <= 0) return nextStep(true);
  const c = $('#count'); if (c) c.textContent = clock(Math.ceil(left));
  const sec = Math.ceil(left);
  if (sec <= 3 && !player.said[sec]) { player.said[sec] = 1; beep(740, 0.1); }
  if (s.kind === 'work' && ex(s.ex).uni && left <= s.secs / 2) { const side = $('#side'); if (side) side.textContent = 'Second side'; if (!player.said.half) { player.said.half = 1; beep(990, 0.12); beep(990, 0.12, 0.2); buzz(250); } }
}
setInterval(() => { tickPlayer(); tickRest(); const el = $('#elapsed'); if (el && db.active) el.textContent = elapsed(db.active); }, 200);

// ---------- actions ----------
const pair = x => x.split(',').map(Number);
function showLocked() { openSheet(`<h2>Your saved data could not be read</h2><p>Nothing has been deleted. Save a copy of the file first, then restore a backup or start again.</p><div class="stackbtn">${btn('saveBroken', '', 'Save a copy', 'main')}${btn('importData', '', 'Restore a backup', 'soft')}${btn('startFresh', '', 'Start again with no history', 'quiet')}</div>`, 'locked'); }
const A = {
  closeSheet() { closeSheet(); if (loadProblem) showLocked(); else refresh(); }, back,
  confirmYes() { const f = confirmYes; closeSheet(); f && f(); },
  tab(id) { if (tab === id) { window.scrollTo(0, 0); return; } if (id === 'history') month = null; tabY[tab] = scrollY; tab = id; render(tabY[id] || 0); },
  open(v) { go(v); if (pcPage && v === 'settings') loadPairing(); }, home() { stack = []; tab = 'train'; render(0); },
  mode(m) { db.mode = m; saveSoon(); render(); },
  program(id) { go('program', { id }); }, exercise(id) { go('exercise', { id }); }, session(id) { go('session', { id }); },
  rounds(d) { const s = topView(), p = findProgram(s.id); s.rounds = Math.min(6, Math.max(1, (s.rounds || p.rounds) + +d)); render(); },
  libWhere(v) { lib.where = v; render(); }, libGroup(v) { lib.group = v; render(); },
  month(d) { const n = new Date(month[0], month[1] + +d, 1); month = [n.getFullYear(), n.getMonth()]; render(); },
  link(u) { bridge ? bridge.openUrl(u) : window.open(u, '_blank'); },
  video(id) { setPaused(true); A.link('https://www.youtube.com/results?search_query=' + encodeURIComponent(ex(id).name.toLowerCase() + ' exercise proper form')); },

  startGym(id) { const p = findProgram(id); startWorkout(p.name, () => itemsFromPlan(p.items), p.id); },
  startShort(id) { const p = findProgram(id); startWorkout(p.name + ', short', () => itemsFromPlan(shortOf(p)), p.id); },
  startEmpty() { startWorkout('Workout', () => [], ''); },
  startThis(id) { startWorkout(ex(id).name, () => [itemFromPlan({ ex: id, sets: ex(id).group === 'cardio' ? 1 : 3 })], ''); },
  addThis(id) { db.active.items.push(itemFromPlan({ ex: id, sets: ex(id).group === 'cardio' ? 1 : 3 })); saveNow(); A.openActive(); window.scrollTo(0, 1e6); toast('Added.'); },
  openActive() {
    if (!db.active) return;
    if (stack.some(s => s.v === 'routine' && s.draft.items.length)) return ask('Leave without saving?', 'Your changes to this routine will be lost.', 'Leave', () => { stack = stack.filter(s => s.v !== 'routine' && s.v !== 'picker'); A.openActive(); }, true);
    const at = stack.findIndex(s => s.v === 'workout'); if (at >= 0) { if (at === stack.length - 1) return; stack.length = at + 1; render(topView().y || 0); } else { stack = []; go('workout'); } },
  finish: finishWorkout,
  discard() { const ed = db.active.editing; ask(ed ? 'Cancel editing?' : 'Discard this workout?', ed ? 'The session stays as it was.' : 'Nothing from it will be saved.', ed ? 'Cancel editing' : 'Discard', () => { db.active = null; stopRest(); saveNow(); stack = []; render(0); }, !ed); },
  tick(x) {
    const [i, j] = pair(x), it = db.active.items[i], s = it.sets[j], e = ex(it.ex); wakeAudio();
    if (!s.done) {
      const need = e.track === 'w' ? (s.kg == null ? 'kg' : s.reps == null ? 'reps' : '') : e.track === 'r' ? (s.reps == null ? 'reps' : '') : s.secs == null ? (inMinutes(e) ? 'min' : 'secs') : '';
      if (need) { const f = document.querySelector(`input[data-i="${i}"][data-j="${j}"][data-k="${need}"]`); f && f.focus(); toast(need === 'kg' ? 'Enter the weight first.' : 'Fill this in first.'); return; }
    }
    s.done = !s.done; buzz(20);
    if (s.done && !db.active.editing) {   // a gap of hours is not training time
      const w = db.active, now = Date.now(), old = t => now - t > 3 * 36e5;
      if (old(w.start) && !w.items.some(q => q.sets.some(z => z.done && z !== s))) w.start = w.last = now;
      else if (!w.last || !old(w.last)) w.last = now;
    }
    if (s.done) {   // the next set usually repeats this one
      const n = it.sets[j + 1]; if (n && !n.done && n.kg == null) n.kg = s.kg;
      if (!db.active.editing) {
        const later = db.active.items.slice(i).concat(db.active.items.slice(0, i)), nx = later.find(q => q.sets.some(z => !z.done));
        if (nx) startRest(it.rest, `Next: ${ex(nx.ex).name}, set ${nx.sets.findIndex(z => !z.done) + 1}`); else stopRest();
      }
    }
    saveNow(); render();
  },
  addSet(i) { const it = db.active.items[i], l = it.sets[it.sets.length - 1]; it.sets.push(l ? { ...l, done: false } : { kg: null, reps: 10, secs: null, done: false }); saveNow(); render(); },
  setMenu(x) { const [i, j] = pair(x); openSheet(`<h2>Set ${j + 1}</h2><div class="stackbtn">${btn('delSet', x, 'Remove this set', 'main danger')}${btn('closeSheet', '', 'Cancel', 'quiet')}</div>`); },
  delSet(x) { const [i, j] = pair(x), it = db.active.items[i]; closeSheet(); it.sets.splice(j, 1); if (!it.sets.length) db.active.items.splice(i, 1); saveNow(); render(); },
  itemMenu(i) {
    i = +i; const it = db.active.items[i], n = db.active.items.length, similar = similarTo(it.ex).filter(id => !sore(id) && !db.active.items.some(q => q.ex === id)).slice(0, 3);
    openSheet(`<h2>${esc(ex(it.ex).name)}</h2><p class="meta">Rest after each set</p>${chips('itemRest', [...new Set([0, 30, 45, 60, 75, 90, 120, 150, 180, it.rest])].sort((a, b) => a - b).map(s => [i + ',' + s, s ? durText(s) : 'None']), i + ',' + it.rest)}
    ${db.active.editing || !similar.length ? '' : `<p class="meta">Taken, or uncomfortable? These train the same muscles.</p><div class="wrap">${chips('swapTo', similar.map(id => [i + ',' + id, esc(ex(id).name)]), '')}</div>`}<p class="meta">Sharp or growing pain in a joint: stop this one and swap it. Chest pain or feeling faint: stop training and get help.</p>
    <div class="stackbtn">${btn('swap', i, 'Swap for another exercise', 'soft')}${i ? btn('moveItem', [i, -1], 'Move up', 'soft') : ''}${i < n - 1 ? btn('moveItem', [i, 1], 'Move down', 'soft') : ''}${btn('delItem', i, 'Remove from workout', 'main danger')}${btn('closeSheet', '', 'Close', 'quiet')}</div>`);
  },
  itemRest(x) { const [i, s] = pair(x); db.active.items[i].rest = s; saveNow(); render(); A.itemMenu(i); },
  moveItem(x) { const [i, d] = pair(x), l = db.active.items; closeSheet(); [l[i], l[i + d]] = [l[i + d], l[i]]; saveNow(); render(); },
  delItem(i) { closeSheet(); db.active.items.splice(+i, 1); saveNow(); render(); },
  /** A tap on one of the suggestions in the menu. */
  swapTo(x) { const [i, id] = x.split(','); closeSheet(); swapItem(+i, id); saveNow(); render(); },
  /** Keep a swap in the plan. When the exercise was itself this person's choice in this session, the first choice is replaced. */
  alwaysSwap(x) {
    const [from, to] = x.split(','), me = db.settings.me; closeSheet(); if (!me) return;
    const now = (myPlan().find(p => p.id === db.active?.prog)?.items || []).find(i => i.ex === from);
    const root = now?.why !== 'your choice' ? from : me.swap[now.was] === from ? now.was : Object.keys(me.swap).find(k => me.swap[k] === from) || from; if (root === to) delete me.swap[root]; else me.swap[root] = to;
    stampPlan(); saveNow(); render(); toast('Your plan is changed.');
  },
  unswap(id) { delete db.settings.me.swap[id]; stampPlan(); saveNow(); render(); },
  answer(x) { const [k, v] = x.split(':'), s = topView(), d = s.draft; s.touched = true; d[k] = k === 'days' ? +v : k === 'raised' ? v === 'true' : v; if (k === 'squat') d.raised = null; render(); },
  sore(k) { const s = topView(), d = s.draft; s.touched = true; d.pain = d.pain.includes(k) ? d.pain.filter(p => p !== k) : [...d.pain, k]; render(); },
  savePlan() {
    const d = topView().draft, was = db.settings.me, same = was && was.level === d.level && was.days === d.days;
    db.settings.me = cleanMe({ ...d, ...(was && was.push !== d.push ? { pushAt: Date.now() } : {}), since: same ? was.since : Date.now() }); if (!was || was.days !== d.days) db.settings.goal = d.days;
    stampPlan(); db.mode = 'gym'; saveNow(); stack = []; tab = 'train'; render(0); go('plan'); toast(was ? 'Plan updated.' : 'Your plan is ready.');
  },
  dropPlan() { ask('Stop using a plan?', 'Your answers are removed. What you logged stays.', 'Stop', () => { db.settings.me = null; stampPlan(); saveNow(); stack = []; render(0); }, true); },
  takeHint() { const h = planHint(); if (!h) return render(); if (h.set.days) db.settings.goal = h.set.days; Object.assign(db.settings.me, h.set, { since: Date.now() }); stampPlan(); saveNow(); render(); toast('Your plan is changed.'); },
  keepPlan() { db.settings.me.since = Date.now(); stampPlan(); saveNow(); render(); },
  felt(x) { const at = x.lastIndexOf(','), w = db.workouts.find(q => q.id === x.slice(0, at)), v = x.slice(at + 1), step = () => homeStep(LEG_WORK) + homeStep(PUSH_LADDER), was = step(); if (!w) return; if (w.felt === v) delete w.felt; else w.felt = v; put('workouts', w); saveNow(); render(); const now = step(); if (now !== was) toast(now > was ? 'Home sessions get a step harder.' : 'Home sessions get a step easier.'); },
  swap(i) { closeSheet(); const e = ex(db.active.items[+i].ex); lib = { where: 'all', group: e.group, q: '' }; go('picker', { to: 'swap', at: +i, picked: [] }); },
  pick(to) { lib = { where: to === 'workout' ? 'all' : lib.where, group: 'all', q: '' }; go('picker', { to, picked: [] }); },
  toggle(id) { const s = topView(); if (s.to === 'swap') { s.picked = [id]; return A.pickDone(); } const at = s.picked.indexOf(id); at >= 0 ? s.picked.splice(at, 1) : s.picked.push(id); render(); },
  pickDone() {
    const s = topView(), plan = id => ({ ex: id, sets: ex(id).group === 'cardio' ? 1 : 3, reps: ex(id).track === 't' ? null : 10, secs: ex(id).track === 't' && s.to === 'routine' ? (inMinutes(ex(id)) ? 600 : 30) : null, rest: ex(id).group === 'cardio' ? 0 : 90 });
    stack.pop();
    if (s.to === 'routine') topView().draft.items.push(...s.picked.map(plan));
    else if (s.to === 'swap' && db.active.editing) {   // correcting a past session: same sets, right exercise
      const old = db.active.items[s.at], to = ex(s.picked[0]).track, same = to === ex(old.ex).track;
      db.active.items[s.at] = { ex: s.picked[0], rest: old.rest, target: '', sets: same ? old.sets : old.sets.map(q => ({ kg: null, reps: to === 't' ? null : q.reps, secs: to === 't' ? q.secs : null, done: q.done && to !== 'w' && (to === 't' ? q.secs : q.reps) != null })) };
    } else if (s.to === 'swap') {   // sets already ticked stay logged under the old exercise
      lib = { where: 'all', group: 'all', q: '' }; const id = s.picked[0]; swapItem(s.at, id); saveNow(); return render(topView().y || 0);
    }
    else db.active.items.push(...s.picked.map(id => itemFromPlan(plan(id))));
    lib = { where: 'all', group: 'all', q: '' }; saveNow(); render(s.to === 'swap' ? topView().y || 0 : 1e6);
  },
  restAdd(d) { if (!rest) return; rest.end += +d * 1000; rest.total = Math.max(rest.total, (rest.end - Date.now()) / 1000); if (rest.end <= Date.now()) return stopRest(); keepRest(); armRest(); tickRest(); },
  restSkip: stopRest,

  newRoutine() { go('routine', { isNew: true, draft: { id: uid(), name: '', blurb: '', items: [] } }); },
  copyRoutine(id) { const p = findProgram(id); go('routine', { isNew: true, draft: { id: uid(), name: isPlan(p) ? p.name : 'My ' + p.name.toLowerCase(), blurb: '', items: clone(p.items) } }); },
  routineMenu(id) { openSheet(`<h2>${esc(findProgram(id).name)}</h2><div class="stackbtn">${btn('editRoutine', id, 'Edit', 'soft')}${btn('delRoutine', id, 'Delete routine', 'main danger')}${btn('closeSheet', '', 'Cancel', 'quiet')}</div>`); },
  editRoutine(id) { closeSheet(); go('routine', { draft: clone(findProgram(id)) }); },
  delRoutine(id) { ask('Delete this routine?', 'Workouts you logged with it stay in your history.', 'Delete', () => { drop('routines', id); saveNow(); stack = []; render(0); }, true); },
  delPlan(id) { ask('Remove this session?', 'Your assistant prepared it for you. Workouts you logged with it stay in your history.', 'Remove', () => { drop('routines', id); saveNow(); stack = []; render(0); }, true); },
  rStep(x) {
    const [i, k, d] = x.split(','), it = topView().draft.items[+i], e = ex(it.ex), by = { sets: 1, reps: 1, rest: 15, secs: inMinutes(e) ? 60 : 5 }[k], lim = { sets: [1, 12], reps: [1, 50], rest: [0, 300], secs: [by, 7200] }[k];
    const cur = it[k] ?? { sets: 3, reps: 10, rest: 90, secs: 30 }[k]; it[k] = Math.min(lim[1], Math.max(lim[0], cur + d * by)); if (k === 'reps') it.repsHi = null; render();
  },
  rMove(x) { const [i, d] = pair(x), l = topView().draft.items; [l[i], l[i + d]] = [l[i + d], l[i]]; render(); },
  rDel(i) { topView().draft.items.splice(+i, 1); render(); },
  saveRoutine() {
    const r = topView().draft; r.name = r.name.trim() || 'My routine';
    if (!r.items.length) { toast('Add at least one exercise.'); return; }
    put('routines', r); db.mode = 'gym'; saveNow(); stack = []; tab = 'train'; go('program', { id: r.id }); toast('Routine saved.');
  },
  sessionToRoutine(id) { const w = db.workouts.find(x => x.id === id); go('routine', { isNew: true, draft: { id: uid(), name: w.name === 'Workout' ? '' : w.name, blurb: '', items: planFrom(w) } }); },

  repeat(id) { const w = db.workouts.find(x => x.id === id); startWorkout(w.name, () => itemsFromPlan(planFrom(w, true)), w.prog); },
  editSession(id) { if (db.active) { toast('Finish or discard your current workout first.'); return; } const w = db.workouts.find(x => x.id === id); db.active = { ...clone(w), editing: w.id }; db.active.items.forEach(i => i.sets.forEach(s => { s.done = true; })); saveNow(); stack = []; go('workout'); },
  deleteSession(id) { ask('Delete this session?', 'It disappears from your history and records.', 'Delete', () => { drop('workouts', id); saveNow(); stack = stack.filter(s => s.v !== 'session'); render(0); }, true); },

  startHome(id) {
    const rounds = topView()?.rounds, p = findProgram(id), g = db.guided, old = g && homePrograms().find(q => q.id === g.prog);
    const kept = old && saveHome({ ...g, prog: old, steps: buildSteps(old, g.rounds) });
    startHome(p, rounds || p.rounds); if (kept) toast(`Your unfinished "${old.name}" is saved in History.`);
  },
  resumeGuided() { const g = db.guided, p = homePrograms().find(x => x.id === g.prog); startHome(p, g.rounds, g); },
  pause() { setPaused(!player.paused); },
  stepNext() { nextStep(false); },
  stepBack() {
    const p = player, s = p.steps[p.idx], used = s.secs - (p.paused ? p.left : (p.end - Date.now()) / 1000);
    let i = p.idx; if (!(s.kind === 'work' && used > 4)) { i--; while (i > 0 && p.steps[i].kind !== 'work') i--; i = Math.max(0, i); const e = p.steps[i]; if (e.kind === 'work' && p.done[e.ex]) p.done[e.ex].pop(); }
    p.paused = false; beginStep(i); render(0);
  },
  quitHome() {
    setPaused(true);
    openSheet(`<h2>Stop here?</h2><p>What you did so far can still count.</p><div class="stackbtn">${btn('closeSheetResume', '', 'Keep going', 'main')}${btn('quitSave', '', 'Stop and save', 'soft')}${btn('quitDrop', '', 'Stop without saving', 'quiet')}</div>`, 'quit');
  },
  closeSheetResume() { closeSheet(); setPaused(false); },
  quitSave() { closeSheet(); creditStep(false); endHome(); },
  quitDrop() { closeSheet(); player = null; db.guided = null; saveNow(); stack = []; render(0); },
  peek(id) { setPaused(true); const e = ex(id); openSheet(`<h2>${esc(e.name)}</h2>${cue(id, true) ? `<p>${esc(cue(id, true))}</p>` : ''}<ol class="steps">${e.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol><div class="stackbtn">${btn('video', id, icon('play') + 'Watch video', 'soft')}${btn('closeSheetResume', '', 'Continue', 'main')}</div>`, 'quit'); },

  goal(d) { db.settings.goal = Math.min(7, Math.max(1, db.settings.goal + +d)); stamp(db.settings); saveNow(); render(); },
  barKg(v) { db.settings.bar = +v; stamp(db.settings); saveNow(); render(); },
  toggleSet(k) { db.settings[k] = !db.settings[k]; saveNow(); render(); },
  exportData() {
    const name = `gym-or-home-${new Date().toISOString().slice(0, 10)}.json`, { pc, device, ...data } = db;   // the link belongs to this phone and holds a key, so it stays out
    saveFile(name, JSON.stringify(data));
  },
  importData() {
    if (bridge) return bridge.importBackup();
    const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json'; f.onchange = () => f.files[0].text().then(window.onBackupImported); f.click();
  },
  saveBroken() { saveFile('gym-or-home-unreadable.json', loadProblem); },
  startFresh() { closeSheet(); loadProblem = ''; saveNow(); render(0); syncNow(); },

  useTip(i) { const it = db.active.items[i], tip = advice(it.ex, it.lo, it.hi, db.active.id, nthOf(db.active.items, +i)); tipSets(it, tip).forEach(s => { s.kg = tip.kg; s.reps = it.lo; }); saveNow(); render(); },
  /** A note on the workout in progress (no id) or on a saved session. */
  note(id) {
    const w = id ? db.workouts.find(x => x.id === id) : db.active; if (!w) return;
    openSheet(`<h2>Note</h2><textarea id="note" maxlength="500" rows="4" aria-label="Note" placeholder="For example: knee felt fine, slept badly">${esc(w.note || '')}</textarea><div class="stackbtn">${btn('saveNote', id, 'Save', 'main')}${btn('closeSheet', '', 'Cancel', 'quiet')}</div>`, 'note'); $('#note').focus();
  },
  saveNote(id) {
    const text = $('#note').value.trim().slice(0, 500), w = id ? db.workouts.find(x => x.id === id) : db.active; closeSheet();
    if (w) { if (text) w.note = text; else delete w.note; if (id) put('workouts', w); saveNow(); } render();
  },

  syncNow() { syncNow(); },
  linkPc() { openSheet(`<h2>Link to your PC</h2><p>Open Gym or Home on your PC and go to Settings. Scan the code there with this phone's camera, or paste it here.</p><label class="field">Code<input id="linkcode" autocomplete="off" autocapitalize="off" spellcheck="false"></label><div class="stackbtn">${btn('linkCode', '', 'Continue', 'main')}${btn('closeSheet', '', 'Cancel', 'quiet')}</div>`); },
  linkCode() { const pc = readCode($('#linkcode').value); if (pc) askLink(pc); else toast('That is not a code from Gym or Home. Copy it again.'); },
  unlinkPc() { ask('Unlink from your PC?', 'The log stays on both, but they no longer update each other.', 'Unlink', () => { db.pc = null; syncError = ''; saveNow(); render(); }); },
  checkAddress() { pairing = null; render(); loadPairing(); },
  unlinkAll() { ask('Unlink all phones?', 'They stop syncing until you link them again with a new code. Nothing is deleted.', 'Unlink all', () => { pairing = null; render(); loadPairing(true); }, true); },
  copy(id) { const f = $('#' + id); f.select(); toast(document.execCommand('copy') ? 'Copied.' : 'Select the text and copy it.'); f.blur(); },
};
function saveFile(name, text) {
  if (bridge) return bridge.exportBackup(name, text);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click();
}
/** A plan from a session that was done. Repeating one without a rep range sets no goal: the reps of last time are filled in, set by set. */
const planFrom = (w, again) => w.items.map(i => { const e = ex(i.ex), s = i.sets.find(x => x.kg != null && x.kg === bestIn(e, i.sets)) || i.sets[0] || {}; return { ex: i.ex, sets: i.sets.length, reps: e.track === 't' ? null : i.lo || (again ? null : s.reps), repsHi: i.lo ? i.hi : null, secs: e.track === 't' ? s.secs : null, rest: i.rest }; });

document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-a]'); if (!b || b.disabled) return;
  if (b.dataset.a === 'closeSheet' && sheetOpen === 'quit') return A.closeSheetResume();
  if (sheetOpen === 'locked' && b.dataset.a === 'closeSheet') return;
  if (sheetOpen === 'note' && b.className === 'shade') return;   // a tap beside the sheet must not lose what was typed
  A[b.dataset.a](b.dataset.x);
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'q') { lib.q = t.value; const s = topView(); $('#results').innerHTML = s && s.v === 'picker' ? libraryResults('toggle', s.picked) : libraryResults('exercise'); return; }
  if (t.id === 'rname') { topView().draft.name = t.value; return; }
  if (t.dataset.k && db.active) { const n = parseNum(t.value), s = db.active.items[t.dataset.i].sets[t.dataset.j]; if (t.dataset.k === 'min') s.secs = n == null ? null : Math.round(n * 60); else s[t.dataset.k] = n; saveSoon(); }
});
document.addEventListener('change', ev => {   // carry a new weight down to the sets not done yet, refresh the plate hint
  const t = ev.target; if (t.dataset.k !== 'kg' || !db.active) return;
  const it = db.active.items[t.dataset.i], j = +t.dataset.j, v = it.sets[j].kg, e = ex(it.ex), from = parseNum(t.dataset.was || '');
  const field = (n, k) => document.querySelector(`input[data-i="${t.dataset.i}"][data-j="${n}"][data-k="${k}"]`), harder = it.lo && v != null && from != null && (isAssist(e) ? v < from : v > from);
  const put = (s, n) => { if (s.kg !== v) { s.kg = v; const f = field(n, 'kg'); if (f) f.value = fmt(v); } if (harder && !s.done) { s.reps = it.lo; const f = field(n, 'reps'); if (f) f.value = fmt(it.lo); } };   // a harder weight starts at the bottom of the range again
  it.sets.forEach((s, n) => { if (n === j || (n > j && !s.done && (s.kg == null || fmt(s.kg) === t.dataset.was))) put(s, n); });
  const card = t.closest('.card'), html = plateHint(it, e), old = card.querySelector('.plates');
  if (old) old.remove(); if (html) card.querySelector('.cardhead').insertAdjacentHTML('afterend', html); saveSoon();
});
document.addEventListener('focusin', ev => { if (ev.target.dataset && ev.target.dataset.k) { ev.target.dataset.was = fmt(parseNum(ev.target.value)); ev.target.select(); } });
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && sheetOpen) window.onNativeBack(); if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') ev.target.blur(); });
document.addEventListener('pointermove', chartAt); document.addEventListener('pointerdown', chartAt);
function chartAt(ev) {
  const c = ev.target.closest && ev.target.closest('#chart'); if (!c) return;
  const box = c.getBoundingClientRect(), x = (ev.clientX - box.left) * 340 / box.width, p = JSON.parse(c.dataset.pts).reduce((a, b) => (Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a));
  $('#mark').setAttribute('cx', p[0]); $('#mark').setAttribute('cy', p[1]); $('#cross').setAttribute('x1', p[0]); $('#cross').setAttribute('x2', p[0]); $('#readout').innerHTML = `<strong>${esc(p[2])}</strong> ${esc(p[3])}`;
}

// ---------- called by the Android shell ----------
window.onNativePause = () => { hidden = true; setPaused(true); saveNow(); if (syncTimer) syncNow(); };   // do not wait: the phone may go to sleep
window.onNativeResume = () => { hidden = false; wakeAudio(); if (rest && rest.end <= Date.now()) { rest = null; keepRest(); } drawRest(); updateAwake(); refresh(); syncNow(); };
window.onNativeBack = () => {
  if (sheetOpen === 'locked') return false;
  if (sheetOpen) { sheetOpen === 'quit' ? A.closeSheetResume() : A.closeSheet(); return true; }
  if (player) { A.quitHome(); return true; }
  if (topView()?.v === 'routine') { const s = topView(); if (s.draft.items.length) ask('Leave without saving?', 'Your changes to this routine will be lost.', 'Leave', back, true); else back(); return true; }
  if (topView()?.v === 'setup' && topView().touched) { ask('Leave without saving?', 'Your answers will be lost.', 'Leave', back, true); return true; }
  if (topView()?.v === 'summary') { A.home(); return true; }
  if (stack.length) { back(); return true; }
  if (tab !== 'train') { A.tab('train'); return true; }
  return false;
};
A.back = () => window.onNativeBack();
window.onBackupExported = ok => toast(ok ? 'Backup saved.' : 'The backup could not be saved.');
window.onBackupImported = text => {
  let d = null; try { d = sanitize(JSON.parse(text)); } catch (e) { d = null; }
  if (!d) { toast('That file is not a Gym or Home backup.'); return; }
  // With a PC in play the two logs are put together anyway, so say that and do it. Without one the backup replaces everything.
  const linked = canSync(), holds = `It holds ${plural(d.workouts.length, 'session')}. `;
  ask('Restore this backup?', holds + (linked ? `They are put back ${pcPage ? 'in the log on this PC' : 'here and on your PC'} as they were in the backup, also the ones you changed or deleted since. Sessions that are not in the backup stay.` : `It replaces the ${plural(db.workouts.length, 'session')} ${bridge ? 'on this phone' : 'here'}.`), 'Restore', () => {
    const { workouts, routines, settings } = d;
    if (linked) {
      workouts.forEach(w => put('workouts', w)); routines.forEach(r => put('routines', r));
      Object.assign(db.settings, { goal: settings.goal, bar: settings.bar }, settings.me ? { me: settings.me } : {}); settings.me ? stampPlan() : stamp(db.settings);
    } else { db = { ...d, pc: db.pc, device: db.device }; player = null; stopRest(); }   // with the times it carries: a PC linked later may know better
    loadProblem = ''; saveNow(); stack = []; tab = 'train'; render(0); toast('Backup restored.');
  }, !linked);
};
window.onLinkCode = code => { const pc = readCode(code); if (pc) askLink(pc); else toast('That is not a code from Gym or Home.'); };
document.addEventListener('visibilitychange', () => { if (!bridge) document.hidden ? window.onNativePause() : window.onNativeResume(); });

loadDb();
if (db.active && db.rest && db.rest.end > Date.now()) { rest = { ...db.rest }; wakeAudio(); } else db.rest = null;
render(0);
if (loadProblem) showLocked();
syncNow();
