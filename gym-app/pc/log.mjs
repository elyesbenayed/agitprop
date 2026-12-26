// The data folder. log.json is the training log; every change goes through change(), one at a time.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { refuse } from './core.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));

/** The file is either the old one or the new one, never half of it. */
export async function writeWhole(file, text) {
  const temp = file + '.tmp', f = await fsp.open(temp, 'w', 0o600);
  try { await f.writeFile(text); await f.sync(); } finally { await f.close(); }
  for (let tries = 0; ; tries++) {
    try { return await fsp.rename(temp, file); }
    catch (e) { if (tries >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; await wait(100); }   // Windows: a virus scanner has it open
  }
}

/** One server per data folder. The system frees the name when the process ends, however it ends. */
async function hold(dir) {
  if (!['win32', 'linux'].includes(process.platform)) return;
  const id = crypto.createHash('sha256').update(fs.realpathSync.native(dir)).digest('hex').slice(0, 24);
  const lock = net.createServer(s => s.destroy());
  await new Promise((ok, no) => {
    lock.once('error', e => no(e.code === 'EADDRINUSE' ? new Error(`Another Gym or Home server is already using ${dir}`) : e));
    lock.listen((process.platform === 'win32' ? '\\\\.\\pipe\\' : '\0') + 'gym-or-home-' + id, ok);
  });
  lock.unref();
}

export async function openLog(dir, rules) {
  fs.mkdirSync(dir, { recursive: true });
  await hold(dir);
  const file = path.join(dir, 'log.json'), add = (name, rows) => fsp.appendFile(path.join(dir, name), rows.map(r => JSON.stringify(r) + '\n').join(''), { mode: 0o600 });
  let read = '', broken = false, phone = null, queue = Promise.resolve();

  /** Read the file again if someone put another one there, for example an older copy. A log we cannot read is never written over. */
  function refresh() {
    let now;
    try { const s = fs.statSync(file); now = s.size + ' ' + s.mtimeMs; } catch (e) { broken = e.code !== 'ENOENT'; }
    if (now && (now !== read || broken)) {
      let raw = null, d = null;
      try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); d = rules.sanitize(raw); } catch { d = null; }
      broken = !d;
      if (d) { rules.db = d; phone = raw.phone?.at > 0 ? raw.phone : null; read = now; }
    }
    if (broken) refuse(503, 'log-unreadable', `The training log cannot be read, so nothing is changed. Repair it, or move it away to start a new one: ${file}`);
  }

  const lists = ['workouts', 'routines'], label = (list, x) => `${list === 'workouts' ? 'session' : 'routine'} "${x.name}"` + (x.start ? ' of ' + rules.isoDay(x.start) : x.day ? ' for ' + x.day : '');
  /** What happened between two versions, for the journal, and full copies of what is gone, for the trash. */
  function compare(before, after, who) {
    const at = new Date().toISOString(), journal = [], trash = [];
    for (const list of lists) {
      const old = new Map(before[list].map(x => [x.id, x])), now = new Map(after[list].map(x => [x.id, x]));
      for (const [id, x] of old) {
        const action = !now.has(id) ? 'deleted' : now.get(id).m !== x.m ? 'changed' : ''; if (!action) continue;
        journal.push({ at, who, action, text: label(list, now.get(id) || x) }); trash.push({ at, who, action, list, item: x });
      }
      for (const [id, x] of now) if (!old.has(id)) journal.push({ at, who, action: 'added', text: label(list, x) });
    }
    const a = before.settings, b = after.settings;
    if (a.m !== b.m) journal.push({ at, who, action: 'changed', text: `settings: ${b.goal} sessions a week, ${b.bar} kg bar` });
    return { journal, trash, any: journal.length > 0 || Object.keys(after.gone).some(id => after.gone[id] !== before.gone[id]) };
  }

  /** work(db) changes a copy. Only once that copy is safely on disk does it become the log. */
  function change(who, work, seenPhone) {
    const run = queue.then(async () => {
      refresh();
      const before = rules.db, after = rules.clone(before); let out;
      rules.db = after; try { out = work(after); } finally { rules.db = before; }
      const { journal, trash, any } = compare(before, after, who);
      if (!any && !seenPhone) return out;
      const lastPhone = seenPhone ? { at: Date.now(), name: seenPhone } : phone;
      try {
        if (trash.length) await add('trash.jsonl', trash);
        await writeWhole(file, JSON.stringify({ ...after, phone: lastPhone }));
      } catch (e) { console.error('Could not save the log:', e.message); refuse(500, 'could-not-save', 'The log could not be saved, so nothing was changed. Is the disk full?'); }
      rules.db = after; phone = lastPhone;
      try { const s = fs.statSync(file); read = s.size + ' ' + s.mtimeMs; } catch { read = ''; }
      if (journal.length) await add('journal.jsonl', journal).catch(e => console.error('Could not write the journal:', e.message));
      return out;
    });
    queue = run.catch(() => {});
    return run;
  }

  return { file, change, refresh, get phone() { return phone; }, idle: () => queue };
}
