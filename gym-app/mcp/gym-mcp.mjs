// MCP connector: lets an assistant read the training log and prepare sessions, through the server's HTTP API only.
// One JSON-RPC message per line on stdin and stdout, so nothing else may be printed there.
const SERVER = (process.env.GYM_URL || 'http://127.0.0.1:4192').replace(/\/+$/, '');

async function call(path, body) {
  let r, data;
  try {
    r = await fetch(SERVER + path, { ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), redirect: 'error', signal: AbortSignal.timeout(15000) });
    data = await r.json();
  } catch (e) {
    if (e.cause?.code === 'ECONNREFUSED') throw new Error(`Gym or Home is not running on this PC (nothing answers at ${SERVER}). Nothing was changed. Its server has to be started first.`);
    throw new Error(body ? 'Gym or Home did not answer properly, so it is unknown whether this was saved. Do not simply repeat it: look with training_summary or training_history first.' : `Gym or Home did not answer in time at ${SERVER}.`);
  }
  if (!r.ok) throw new Error(data.detail || `Gym or Home refused this (${data.error || r.status}).`);
  return data;
}
const get = (path, args = {}) => call(`${path}?${new URLSearchParams(Object.entries(args).filter(([, v]) => v != null && v !== ''))}`);

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const daysAgo = n => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
const lines = (...l) => l.flat().filter(Boolean).join('\n');
const amount = i => (i.work ? `${i.work} s work, ${i.rest} s rest` : `${plural(i.sets, 'set')} of ${i.reps ? `${i.reps}${i.repsHi > i.reps ? '-' + i.repsHi : ''} reps` : `${i.secs} s`}, ${i.rest} s rest`);
const itemLine = i => `  - ${i.name} [${i.ex}]: ${amount(i)}`;
const planLine = p => `- "${p.name}" [plan id ${p.id}], ${p.day ? `for ${p.day}${p.today ? ' (today)' : ''}` : 'no fixed day'}, ${plural(p.exercises, 'exercise')}, about ${p.minutes} min`;
const sessionText = s => lines(`${s.day} ${s.time}, ${s.type}: ${s.name}, ${s.minutes} min`, s.items.map(i => `  - ${i.name} [${i.exercise}]: ${i.sets.join(', ')}`), s.note && `  Note: ${s.note}`);

const exerciseId = { type: 'string', description: 'Exercise id, exactly as given by find_exercises, for example "bench-press".' };
const tools = [
  {
    name: 'training_summary',
    description: 'How training is going right now: sessions done this week against the weekly goal, last session, suggested next gym session and an easier home alternative with the reasons, sessions already planned (with their plan ids), sets per muscle group over the last 7 days, recent records and the latest sessions. Start here for any question about training, and before planning anything.',
    inputSchema: { type: 'object', properties: {} },
    async run() {
      const s = await get('/api/summary'), w = s.week, stale = s.syncedAt && Math.floor((Date.now() - s.syncedAt) / 864e5);
      return lines(
        `This week (since Monday ${w.from}): ${w.done} of ${plural(s.goal, 'session')} done (${w.gym} gym, ${w.home} home). ${w.met ? 'The weekly goal is met.' : `${w.left} to go.`} Weeks in a row with the goal met: ${s.streak}.`,
        s.profile && `The owner's plan: ${s.profile.goal.toLowerCase()}, ${plural(s.profile.daysPerWeek, 'gym day')} a week, lifting experience ${s.profile.experience.toLowerCase()}.${s.profile.hurts.length ? ` Hurts: ${s.profile.hurts.join(', ').toLowerCase()}. Avoid exercises that load it.` : ''}`,
        s.last ? `Last session: ${s.last.name} (${s.last.type}), ${s.last.day}, ${daysAgo(s.last.daysAgo)}, ${s.last.minutes} min.` : 'No session has been logged yet.',
        `Suggested next gym session: ${s.next.name} [${s.next.id}], about ${s.next.minutes} min. ${s.next.why}.`,
        `If staying home: ${s.lazy.name} [${s.lazy.id}], ${s.lazy.minutes} min. ${s.lazy.why}.`,
        s.planned.length ? ['Planned and not done yet:', s.planned.map(planLine)].flat() : 'No session is planned.',
        `Sets in the last 7 days: ${s.muscles.map(m => `${m.group} ${m.sets} (${m.daysSince == null ? 'nothing logged' : 'last ' + daysAgo(m.daysSince)})`).join(', ')}.`,
        s.profile && `Hard sets per muscle in the last 7 days, helpers counted half, against the plan: ${s.hardSets.map(m => `${m.part.toLowerCase()} ${m.sets} of ${Math.round(m.plan)}`).join(', ')}.`,
        s.records.length ? ['Records in the last 14 days:', s.records.map(r => `- ${r.name} [${r.exercise}]: ${r.text}, was ${r.was}, on ${r.day}`)].flat() : '',
        s.recent.length ? ['Latest sessions:', s.recent.map(r => `- ${r.day}: ${r.name} (${r.type}), ${r.minutes} min, ${plural(r.sets, 'set')}${r.note ? `. Note: ${r.note}` : ''}`)].flat() : '',
        s.syncedAt == null ? 'No phone has synced with this PC yet, so sessions logged on a phone are missing here.' : stale >= 1 ? `The phone last synced ${daysAgo(stale)}; anything logged on it since then is missing here.` : '');
    },
  },
  {
    name: 'training_history',
    description: 'Every session of the last so many days, newest first, with each exercise, the weight and reps of each set, and notes. Give an exercise id to see only that exercise. Use exercise_progress instead to follow one exercise over a long time.',
    inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 3650, description: 'How many days back, today included. Default 30.' }, exercise: exerciseId } },
    async run(a) {
      const { sessions } = await get('/api/history', a), shown = sessions.slice(0, 60);
      return lines(sessions.length ? `${plural(sessions.length, 'session')} in the last ${a.days || 30} days:` : `No session${a.exercise ? ' with ' + a.exercise : ''} in the last ${a.days || 30} days.`, shown.map(sessionText),
        sessions.length > shown.length && `Only the newest ${shown.length} are listed. Ask for fewer days or one exercise to see the rest.`);
    },
  },
  {
    name: 'exercise_progress',
    description: 'One exercise in detail: best result, the last sessions with their sets, whether to go up or down in weight next time, and how to do it properly. Needs an exercise id: use find_exercises first if you only know the name.',
    inputSchema: { type: 'object', properties: { exercise: exerciseId }, required: ['exercise'] },
    async run(a) {
      const e = await get('/api/exercise', { id: a.exercise });
      return lines(`${e.name} [${e.id}]: ${e.where}, ${e.group}. Works ${e.muscles.join(', ')}${e.also.length ? `; also ${e.also.join(', ')}` : ''}.`,
        e.unit === 'kg each' && 'Weights are per hand.', e.unit === 'kg help' && 'Weights are the help the machine gives: less is better.',
        e.best ? `Best so far: ${e.best}.` : 'No result has been logged yet.',
        e.sessions.map(s => `- ${s.day}: ${s.sets.join(', ')}`),
        e.advice && `${e.advice.kg == null ? 'Next time' : `Suggested weight next time: ${e.advice.kg} kg`}. ${e.advice.why}.`,
        'How to do it:', e.steps.map((s, i) => `${i + 1}. ${s}`), e.tips.length && `Tips: ${e.tips.join(' ')}`);
    },
  },
  {
    name: 'find_exercises',
    description: 'Search the exercise list by name, muscle or equipment and get the exercise ids that the other tools need. All filters are optional and combine.',
    inputSchema: { type: 'object', properties: {
      query: { type: 'string', description: 'Words that must all match the name, muscles or equipment, for example "row" or "dumbbell chest". In English.' },
      where: { type: 'string', enum: ['gym', 'home'], description: 'gym: needs gym equipment. home: no equipment.' },
      group: { type: 'string', enum: ['chest', 'back', 'shoulders', 'arms', 'legs', 'core', 'cardio', 'stretch'] } } },
    async run(a) {
      const { exercises } = await get('/api/exercises', { q: a.query, where: a.where, group: a.group });
      const how = { w: 'weight and reps', r: 'reps', t: 'timed: plan it with secs' };
      return lines(exercises.length ? exercises.map(e => `- ${e.id}: ${e.name} (${e.where}, ${e.group}; ${e.muscles.join(', ')}; ${how[e.track]})`) : 'No exercise matches. Try a single word, or only a group.');
    },
  },
  {
    name: 'list_programs',
    description: 'The ready-made gym and home sessions and the routines the owner made, with their exercises and program ids. Useful as a starting point for plan_session, and for the program id in log_session.',
    inputSchema: { type: 'object', properties: { type: { type: 'string', enum: ['gym', 'home'], description: 'Only gym or only home sessions.' } } },
    async run(a) {
      const { programs } = await get('/api/programs');
      return lines(programs.filter(p => !a.type || p.type === a.type).map(p => lines(`${p.name} [${p.id}]: ${p.mine ? "owner's own routine, " : ''}${p.type}, about ${p.minutes} min${p.rounds > 1 ? `, ${p.rounds} rounds` : ''}. ${p.blurb}`.trim(), p.items.map(itemLine))));
    },
  },
  {
    name: 'plan_session',
    description: 'Prepare a gym session that then appears in the app on the phone, ready to start. Weights are not planned: the app fills in those of last time and suggests the next step. Look at training_summary first, and take exercise ids from find_exercises or list_programs. For an evening at home, name one of the home programs instead of planning one.',
    inputSchema: { type: 'object', required: ['name', 'items'], properties: {
      name: { type: 'string', maxLength: 40, description: 'Short title shown in the app, for example "Pull, short".' },
      items: { type: 'array', minItems: 1, maxItems: 20, description: 'The exercises in order. 4 to 7 is usual for an hour.', items: { type: 'object', required: ['ex'], properties: {
        ex: exerciseId,
        sets: { type: 'integer', minimum: 1, maximum: 10, description: 'Default 3.' },
        reps: { type: 'integer', minimum: 1, maximum: 100, description: 'Reps per set, or the lower end of the range. Required unless the exercise is timed.' },
        repsHi: { type: 'integer', minimum: 1, maximum: 100, description: 'Upper end of the rep range, for example reps 8 and repsHi 10.' },
        secs: { type: 'integer', minimum: 5, maximum: 7200, description: 'Seconds per set. Required for timed exercises such as planks and cardio, and only for those.' },
        rest: { type: 'integer', minimum: 0, maximum: 600, description: 'Seconds of rest between sets. Default 90.' } } } },
      day: { type: 'string', description: 'Planned day as YYYY-MM-DD, today or later. Leave out for no fixed day.' },
      blurb: { type: 'string', maxLength: 200, description: 'One sentence shown under the title, for example why this session.' },
      id: { type: 'string', description: 'Plan id, only to replace a session that was planned earlier.' } } },
    async run(a) {
      const { plan, created } = await call('/api/plan', a);
      return lines(`${created ? 'Planned' : 'Plan replaced'}. It appears on the phone at the next sync.`, planLine(plan), plan.items.map(itemLine));
    },
  },
  {
    name: 'cancel_plan',
    description: 'Remove a session that was planned with plan_session. The plan ids are in training_summary. The owner\'s own routines cannot be removed this way.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string', description: 'Plan id.' } } },
    async run(a) { return `Cancelled: "${(await call('/api/plan/cancel', a)).cancelled.name}".`; },
  },
  {
    name: 'log_session',
    description: 'Add a session that already took place to the training log, when the owner says they trained without using the app. Only log what they really said: ask for weights and reps rather than guessing. A home program needs only its program id; a gym session needs its items.',
    inputSchema: { type: 'object', required: ['type', 'minutes'], properties: {
      type: { type: 'string', enum: ['gym', 'home'] },
      minutes: { type: 'integer', minimum: 1, maximum: 600, description: 'How long it lasted.' },
      program: { type: 'string', description: 'Program id from list_programs or a plan id, if it was one of those.' },
      name: { type: 'string', maxLength: 40, description: 'Title. Default: the name of the program.' },
      start: { type: 'string', description: 'Local start time, for example 2026-03-09T18:30, or only the date if the hour is not known. Leave out if it has just ended.' },
      note: { type: 'string', maxLength: 500 },
      items: { type: 'array', maxItems: 20, items: { type: 'object', required: ['ex', 'sets'], properties: { ex: exerciseId, sets: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', description: 'One set.', properties: {
        kg: { type: 'number', minimum: 0, maximum: 999, description: 'Weight in kg; per hand for dumbbells.' }, reps: { type: 'integer', minimum: 1 }, secs: { type: 'integer', minimum: 1, description: 'For timed exercises.' } } } } } } } } },
    async run(a) { return lines('Logged:', sessionText((await call('/api/session', a)).session)); },
  },
];

async function reply(m) {
  if (m.method === 'initialize') return { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'gym-or-home', version: '1.2' } };
  if (m.method === 'ping') return {};
  if (m.method === 'tools/list') return { tools: tools.map(({ run, ...t }) => t) };
  if (m.method !== 'tools/call') throw Object.assign(new Error('Method not found'), { code: -32601 });
  const tool = tools.find(t => t.name === m.params?.name); if (!tool) throw Object.assign(new Error('Unknown tool'), { code: -32602 });
  try { return { content: [{ type: 'text', text: await tool.run(m.params.arguments || {}) }] }; }
  catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true }; }
}

const say = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
async function read(line) {
  let m; try { m = JSON.parse(line); } catch { return say({ id: null, error: { code: -32700, message: 'Parse error' } }); }
  if (typeof m?.method !== 'string') return say({ id: m?.id ?? null, error: { code: -32600, message: 'Invalid request' } });
  if (m.id == null) return;   // a notification
  await reply(m).then(result => say({ id: m.id, result }), e => say({ id: m.id, error: { code: e.code || -32603, message: e.message } }));
}
let rest = '';
process.stdin.setEncoding('utf8').on('data', text => { const lines = (rest + text).split('\n'); rest = lines.pop(); lines.filter(l => l.trim()).forEach(read); });
process.stdout.on('error', () => process.exit());   // the assistant is gone
