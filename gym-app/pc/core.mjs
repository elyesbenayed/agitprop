// Runs the app's own rules (web/*.js) inside Node, so the PC and the phone can never disagree about them.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export const APP = path.join(import.meta.dirname, '..');
export const WEB = path.join(APP, 'web');

/** The rules share one variable, `db`. Setting it here sets it for them too. */
export function loadRules() {
  const page = vm.createContext({ console, setTimeout, clearTimeout, localStorage: { getItem: () => '' } });
  page.window = page;
  for (const f of ['data.js', 'programs.js', 'store.js', 'plan.js', 'coach.js']) vm.runInContext(fs.readFileSync(path.join(WEB, f), 'utf8'), page, { filename: f });
  return vm.runInContext(`({
    get db() { return db; }, set db(d) { db = d; },
    EXERCISES, EX, GYM_PROGRAMS, HOME_PROGRAMS, DAY,
    ex, isAssist, uid, clone, stamp, sanitize, merge, drop, prefsOf, midnight, weekStart, minutesOf, setText, metricText, kgLabel, progress, records,
    gymMinutes, homeMinutes, isoDay, daysSince, muscles, streak, isPlan, plans, nextUp, lazyFor, advice, myPlan, gymPrograms, homePrograms, volume, AIMS, LEVELS, PAINS,
  })`, page);
}

/** Stop a request with an answer the caller can act on. */
export function refuse(status, code, detail) { throw Object.assign(new Error(detail), { status, code }); }
