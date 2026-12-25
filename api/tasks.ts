// The tasks of our agents. A task may do little, and Pave asks at every step: the card, the switch, and the three limits. Nothing here believes what a task says about itself.
// Its program runs elsewhere and only calls. Its pass is the one of its pod, and the pod has the name of the task: r-1042 for the record R-1042.
import { levelOf, mayChange, mayStep, milliseconds, models, pauseOf, pounds, asPounds } from '@pavedroads/agents'
import { callFor, wrongWithAsk } from '@pavedroads/specs/api'
import { agentsOf, standingOf, stateOf } from './agents.ts'
import { bringUp, checksOf, fileOf, filesOf, handOver, notesOf, sentenceOf, start, tell, type Change } from './hand-over.ts'
import { No, limit, notThere, notYou, ours, wrong } from './no.ts'
import { isPractice, type Pave } from './pave.ts'
import { OtherAsk, type Entry, type Row, type Said } from './records.ts'
import { called, type Somebody } from './rights.ts'
import { path, type Answer, type Call, type Route } from './server.ts'
import { End, type Handler } from './steps.ts'
import { pageOfTask } from './tasks-say.ts'
import type { Caller } from './who-asks.ts'

export type Version = { version: string; day: string; mends?: string }
/** What Pave writes down when something wakes an agent. */
export type Work = {
  agent: string; lead: string; work: string; repository: string; event: { kind: 'flaw-with-a-fix' | 'monthly-round' | 'red-dependabot'; says?: string }
  about: { name: string; version: string; file: string }; pullRequest?: { number: number; by: string; to: string }; versions: Record<string, Version[]>
}
type Tried = { n: number; title: string; files: string[]; pullRequest: number; commit: string; checks: 'unread' | 'green' | 'red'; says: string }
/** `head`: the commit that it reads now. `from`: what Dependabot wrote, or main. `on`: the commit of main below its own one. */
export type Task = { name: string; record: string; row: Row; work: Work; entries: Entry[]; began?: { began: string; until: string }; head?: string; from?: string; on?: string; tries: Tried[]; ended?: Entry }

const MINUTE = 60_000, MOST = 400                                        // lines in one record: far more than any good task needs
export async function taskOf(pave: Pave, record: string): Promise<Task | undefined> {
  const row = await pave.records.row(record)
  if (row?.ask !== 'agent-task') return undefined
  const entries = await pave.records.entries(record), of = (what: string) => entries.filter(entry => entry.what === what), began = of('task-began')[0]?.data as { began: string; until: string; from: string; on: string } | undefined
  // Pave brought the last one onto the new main: then that commit counts, and what the checks said about the old one does not.
  const at = entries.findLastIndex(entry => entry.what === 'brought-up'), up = entries[at]?.data
  const tries = of('handed-over').map(({ data }) => { const mine = up?.try === data.try, said = entries.findLast((one, i) => one.what === 'checks' && one.data.try === data.try && (!mine || i > at))?.data; return { ...data, ...(mine ? { commit: up!.commit } : {}), n: data.try, checks: said?.state === 'green' || said?.state === 'red' ? said.state : 'unread', says: said?.printed ?? '' } as Tried })
  return { name: record.toLowerCase(), record, row, work: entries[0]!.data as Work, entries, tries, ended: of('task-ended')[0], ...(began ? { began, on: up?.on ?? began.on, from: up?.from ?? began.from, head: tries.at(-1)?.commit ?? began.from } : {}) }
}

/** What the model cost so far. Whoever stands in front of the model counts it, never the task. */
async function costOf(pave: Pave, record: string): Promise<number | undefined> { const [row] = await pave.records.sql<{ mark: string }[]>`select mark from seen where source = ${`cost:${record}`}`; return row && JSON.parse(row.mark).millionths }
const costInWords = async (pave: Pave, record: string): Promise<string> => { const cost = await costOf(pave, record); return cost === undefined ? 'Nobody counted what this cost.' : `${asPounds(cost)}.` }

/** Why this step is not for it, now. Asked anew each time, so whoever stops the agent stops its next step. */
async function whyNot(pave: Pave, task: Task, step: string, files?: string[]): Promise<No | undefined> {
  const { work, row, began } = task, org = await pave.org(), agent = (await agentsOf(pave)).get(work.agent)
  if (task.ended || row.state !== 'open') return notYou('This task has ended. A person has it now')
  if (!agent) return notYou(`There is no card for ${work.agent} any more`)
  const { card } = agent
  if (began && Date.now() >= Date.parse(began.until)) return notYou(`The ${card.limits.time} of this task are over`, { limit: card.limits.time })
  if ((await costOf(pave, task.record) ?? 0) >= pounds(card.limits.budget)) return notYou(`The ${asPounds(pounds(card.limits.budget))} of this task are used up`, { limit: card.limits.budget })
  if (task.entries.length > MOST) return notYou('This task asks and asks, and comes to no end')
  const may = mayStep(card, step, work.work, row.team ?? '', standingOf(org, agent, await stateOf(pave.records.sql), row.app ?? ''))
  if (!may.ok) return may.exit === 10 ? undefined : may.exit === 6 ? limit(may.message, '/no/not-your-role/') : notYou(may.message)
  if (!files) return undefined
  const change = mayChange(work.repository, files)
  if (!change.ok) return limit(change.message, '/no/not-your-role/')
  return task.tries.length >= Number(card.limits.tries) ? limit(`All ${card.limits.tries} tries are used up`, '/no/not-your-role/', { limit: `${card.limits.tries} tries` }) : undefined
}
/** A no stands in the record too, so a person can see what the agent wanted. */
async function may(pave: Pave, task: Task, step: string, files?: string[]): Promise<void> {
  const no = task.began || step === 'begin' ? await whyNot(pave, task, step === 'begin' ? 'read-code' : step, files) : notYou('This task has not begun')
  if (no) { await refused(pave, task, step, no.message); throw no }
}
async function refused(pave: Pave, task: Task, step: string, text: string): Promise<void> {
  if (!task.ended && task.entries.length <= MOST) await pave.records.say(task.record, task.work.agent, 'step-refused', { step, text })
}

/** Only the pod of exactly this task, from the one place where nothing else runs. */
async function mine({ pave, params }: Call, caller: Caller): Promise<Task> {
  if (caller.kind !== 'program' || caller.cluster !== 'platform' || caller.namespace !== 'agent-tasks') throw notYou('This address is for the program of this one task')
  const [name = ''] = params, task = caller.pod === name && /^r-[1-9]\d*$/.test(name) ? await taskOf(pave, name.toUpperCase()) : undefined
  if (!task || task.work.agent !== caller.name) throw notThere('There is no such task for you')
  return task
}
const ourProgram = (caller: Caller, ...names: string[]): void => { if (caller.kind !== 'program' || caller.cluster !== 'platform' || caller.namespace !== 'agents' || !names.includes(caller.name)) throw notYou('This address is for one of our programs') }

const busy = new Set<string>()
/** One thing at a time for each task, also while two of us run side by side. Nobody waits for the other: the program of the task asks again by itself. */
async function alone<T>(pave: Pave, record: string, work: () => Promise<T>): Promise<T> {
  if (busy.has(record)) throw ours('Pave is still at your last ask')
  busy.add(record)
  try {
    const held = await pave.records.sql.reserve()
    try {
      const [row] = await held<{ mine: boolean }[]>`select pg_try_advisory_lock(hashtextextended(${record}, 5)) as mine`
      if (!row?.mine) throw ours('Pave is still at your last ask')
      try { return await work() } finally { await held`select pg_advisory_unlock(hashtextextended(${record}, 5))` }
    } finally { held.release() }
  } finally { busy.delete(record) }
}

type Done = { body: Record<string, any>; status?: number; said?: Said }
type Do = (call: Call, task: Task) => Promise<Done>
/** A step that only reads. */
const looks = (work: Do): Route[3] => async (call, caller) => {
  const task = await mine(call, caller), { body, said } = await work(call, task)
  if (said) await call.pave.records.say(task.record, ...said)
  return { body }
}
/** A step that changes something: the same ask with the same key is done once, and gets the same answer. The line in the record and the answer are written together. */
const does = (name: string, work: Do): Route[3] => async (call, caller) => {
  const { pave, key, request, body } = call, { record } = await mine(call, caller), who = `task:${record}`, wrongs = wrongWithAsk(callFor('POST', `/v1/tasks/r-1/${name}`)!.call, body)
  if (!/^[\w.:-]{8,100}$/.test(key)) throw wrong('Each ask needs a key of its own in the header Idempotency-Key')
  if (wrongs.length) throw wrong(wrongs.slice(0, 2).join(' '))
  return alone(pave, record, async () => {
    const had = await pave.records.known({ caller: who, key })
    if (had && had.request !== request) throw new OtherAsk('This key was used for another ask. Take a new one')
    if (had) return had.answer as Answer
    const { said, ...answer } = await work(call, (await taskOf(pave, record))!)
    await pave.records.together(record, said ? [said] : [], sql => sql`insert into keys ${sql({ caller: who, key, ask_digest: who, record, request, answer: sql.json(JSON.parse(JSON.stringify(answer))) })}`)
    return answer
  })
}

const begin: Do = async ({ pave }, task) => {
  await may(pave, task, 'begin')
  const { work, row, tries } = task, its = (await agentsOf(pave)).get(work.agent)!, { card } = its, { agent, lead, repository, event, about, pullRequest } = work, began = task.began?.began ?? new Date(Date.now()).toISOString()
  const where = task.began ? {} : await start(pave, task)
  if (!where) {                                                                                  // somebody was faster: nobody waits for this one, and nobody gets a page about it
    const text = `Pull request ${pullRequest!.number} is closed already, so nothing was to do`
    await pave.records.end(task.record, 'done', 'pave', { text })
    throw notYou(text)
  }
  // Who did it, how far it may go here, and what stands behind it: from the card and never from the agent.
  const practice = isPractice(row.app ?? ''), { name: model, instructions } = card.model
  const { level } = levelOf(card, work.work, row.team ?? '', { ...standingOf(await pave.org(), its, await stateOf(pave.records.sql)), practice: false })
  const said: Said = task.began ? [work.agent, 'task-began-again', {}] : [work.agent, 'task-began', { began, until: new Date(Date.parse(began) + milliseconds(card.limits.time)).toISOString(), ...where, level, ...(practice ? { practice } : {}), model, instructions, ...(models[model]?.standIn ? { standIn: true } : {}) }]
  const before = tries.map(({ title, files, checks, says }) => ({ title, files, checks, says }))
  return { body: { task: task.name, agent, lead, work: work.work, app: row.app, team: row.team, repository: await pave.repositoryOf(repository), event, about, ...(pullRequest ? { pullRequest } : {}), tries: Number(card.limits.tries), began, ...(task.began ? { before } : {}) }, said }
}
const text = (query: URLSearchParams, name: string): string => { const value = query.get(name) ?? ''; if (!value || value.length > 200) throw wrong(`Say which ${name}`); return value }
const files: Do = async ({ pave }, task) => { await may(pave, task, 'read-code'); return { body: { files: await filesOf(pave, task) }, said: [task.work.agent, 'looked', { at: 'the names of the files' }] } }
const file: Do = async ({ pave, query }, task) => { const path = text(query, 'path'); await may(pave, task, 'read-code'); return { body: { text: await fileOf(pave, task, path) }, said: [task.work.agent, 'looked', { at: path }] } }
const versionsOf = (task: Task, name: string): Version[] => { const all = Object.hasOwn(task.work.versions, name) ? task.work.versions[name] : undefined; if (!all) throw notThere(`This task is about ${task.work.about.name}`); return all }
const versions: Do = async ({ pave, query }, task) => { const name = text(query, 'name'); await may(pave, task, 'read-code'); return { body: { versions: versionsOf(task, name) }, said: [task.work.agent, 'looked', { at: `the versions of ${name}` }] } }
const notes: Do = async ({ pave, query }, task) => {
  const name = text(query, 'name'), version = text(query, 'version')
  await may(pave, task, 'read-code')
  if (!versionsOf(task, name).some(one => one.version === version)) throw notThere('There are no notes for it')
  return { body: { text: await notesOf(pave, task, version) }, said: [task.work.agent, 'looked', { at: `the notes of ${name} ${version}` }] }
}
const change: Do = async ({ pave, body, key }, task) => {
  const { title, files } = body as { title: string; files: Change[] }, paths = files.map(one => one.path), n = task.tries.length + 1
  await may(pave, task, 'open-pull-request', paths)
  if (new Set(paths).size < paths.length) throw wrong('One file stands there twice. Nothing was taken')
  try {
    const made = await handOver(pave, task, n, key, title, files)
    return { body: { pullRequest: made.pullRequest, try: n }, said: [task.work.agent, 'handed-over', { try: n, title: title.slice(0, 200), files: paths, ...made }] }
  } catch (error) { if (error instanceof No && error.status !== 503) await refused(pave, task, 'open-pull-request', error.message); throw error }
}
const checks: Do = async ({ pave }, task) => {
  await may(pave, task, 'run-checks')
  const { up, ...said } = await checksOf(pave, task), n = task.tries.length, last = task.entries.findLast(entry => entry.what === 'checks')
  if (up) return { body: said, said: ['pave', 'brought-up', up] }
  return { body: said, ...(last?.data.try === n && last.data.state === said.state ? {} : { said: ['pave', 'checks', { try: n, state: said.state, ...(said.says ? { printed: said.says } : {}) }] as Said }) }
}
/** No agent has earned level 3, so a person reads everything. */
const merge: Do = async ({ pave }, task) => {
  await may(pave, task, 'merge')
  const waitsFor = `two people of ${called(task.row.team ?? '')}`
  return { status: 202, body: { message: `An agent wrote this, so ${waitsFor} read it.`, waitsFor }, said: [task.work.agent, 'work-is-done', { pullRequest: task.tries.at(-1)?.pullRequest }] }
}
const other: Do = async ({ pave, body }, task) => {
  await may(pave, task, String(body.step))
  const text = `${body.step} is no step that goes through here`
  await refused(pave, task, body.step, text)
  throw notYou(text)
}
/** To hand over is always allowed, also while everything stands still: a person has to get what is there. */
const end: Do = async ({ pave, body }, task) => {
  if (task.ended) throw new No(409, 'This task has ended', '/no/already-under-way/')
  setImmediate(() => void pave.steps.go(task.record, true))
  const { how, because, minutes, model, instructions, standIn, found } = body
  return { body: { to: called(task.row.team ?? '') }, said: [task.work.agent, 'task-ended', { how, because, text: String(body.says).slice(0, 2000), page: String(body.page).slice(0, 12_000), found, minutes, model, instructions, standIn }] }
}

/** The open tasks that need a place, the oldest first. */
async function open({ pave }: Call, caller: Caller): Promise<Answer> {
  ourProgram(caller, 'place')
  const rows = await pave.records.sql<{ record: string; agent: string; began: string | null; until: string | null }[]>`
    select r.record, s.input->>'agent' as agent, b.data->>'began' as began, b.data->>'until' as until from records r join steps s on s.record = r.record and s.name = 'agent-works' and s.state <> 'done'
    left join entries b on b.record = r.record and b.what = 'task-began' where r.ask = 'agent-task' and r.state = 'open' and not exists (select 1 from entries e where e.record = r.record and e.what = 'task-ended') order by r.asked_at limit 50`
  return { body: { tasks: rows.map(({ record, agent, began, until }) => ({ task: record.toLowerCase(), agent, began, until })) } }
}
/** The sum until now. The highest one counts, so an ask that comes twice or late does no harm. */
async function cost({ pave, params, body }: Call, caller: Caller): Promise<Answer> {
  ourProgram(caller, 'model-door', 'place')
  const wrongs = wrongWithAsk(callFor('POST', '/v1/tasks/r-1/cost')!.call, body), record = params[0]!.toUpperCase(), row = await pave.records.row(record)
  if (wrongs.length) throw wrong(wrongs.join(' '))
  if (row?.ask !== 'agent-task') throw notThere('There is no such task')
  const { millionths, calls } = body as { millionths: number; calls: number }, mark = JSON.stringify({ millionths, calls })
  await pave.records.sql`insert into seen (source, mark) values (${`cost:${record}`}, ${mark}) on conflict (source) do update set mark = excluded.mark, at = now() where (seen.mark::jsonb->>'millionths')::bigint < ${millionths}`
  return { body: { record } }
}

/** For `pave todo`: what an agent left for a person of the app's team. */
export async function tasksWait(pave: Pave, who: Somebody): Promise<{ record: string; what: string; app?: string; since: string; page: string }[]> {
  const teams = who.teams.filter(one => ['engineer', 'approver'].includes(one.role)).map(one => one.team)
  const rows = await pave.records.sql<{ record: string; at: Date }[]>`select r.record, e.at from records r join steps s on s.record = r.record and s.name = 'agent-is-read' and s.state in ('waiting', 'running') join entries e on e.record = r.record and e.what = 'task-ended' where r.ask = 'agent-task' and r.state = 'open' and r.team = any(${teams}) and exists (select 1 from steps w where w.record = r.record and w.name = 'agent-works' and w.state = 'done') order by e.at limit 50`
  const all = await Promise.all(rows.map(async ({ record, at }) => { const task = (await taskOf(pave, record))!; return { record, what: `${task.work.agent} in ${task.row.app}: ${sentenceOf(task, { ...task.ended!.data, says: task.ended!.data.text })}`, app: task.row.app ?? undefined, since: at.toISOString(), page: await pageOfTask(pave, task.row, task.entries) } }))
  return all.filter((one, i) => all.findIndex(other => other.record === one.record) === i)
}

/** Is a task of this agent, or of any, still in the middle of a step? */
export async function works(pave: Pave, agent: string): Promise<boolean> {
  const [row] = await pave.records.sql`select 1 from records r join steps s on s.record = r.record and s.name = 'agent-works' and s.state <> 'done' where r.ask = 'agent-task' and r.state = 'open' and (${agent} = 'all' or s.input->>'agent' = ${agent}) limit 1`
  return row !== undefined
}

/** Seconds in which the program of a task may still hand over what is there, after it heard no. */
const GRACE = 120
export function taskSteps(pave: Pave): Record<string, Handler> {
  return {
    /** Waits for the end that the program of the task writes. When none comes, Pave ends it, and a person gets what is there. */
    'agent-works': async job => {
      const task = (await taskOf(pave, job.record))!, now = Date.now(), since = job.kept?.since as number | undefined
      if (task.ended) return { done: {} }
      const no = await whyNot(pave, task, 'read-code'), late = !task.began && now - task.row.asked_at.getTime() > 60 * MINUTE ? 'No place was free for it within an hour' : undefined
      if (!no && !late) return { wait: 5, for: task.began ? `${task.work.agent}, which works on it` : `a place where ${task.work.agent} can work` }
      if (!task.began) return await alone(pave, job.record, async () => {
        if ((await taskOf(pave, job.record))!.began) return { wait: 5, for: `${task.work.agent}, which works on it` }
        throw new End('done', `It never began: ${(no?.message ?? late)!.replace(/\.$/, '')}. Nothing was done, and the same event may wake it once more`)
      })
      if (now - (since ?? now) < GRACE * 1000 * pave.steps.pace) return { wait: 5, for: 'the end of its step', keep: { since: since ?? now } }
      await alone(pave, job.record, async () => {
        if (!(await taskOf(pave, job.record))!.ended) await pave.records.say(job.record, 'pave', 'task-ended', { how: 'stopped', because: !no?.more.limit ? 'refused' : no.more.limit.startsWith('£') ? 'money' : 'time', text: no?.message })
      })
      return { done: {} }
    },
    /** On the pull request, for whoever reads it. */
    'agent-tells': async job => {
      const task = (await taskOf(pave, job.record))!, { text, ...end } = task.ended!.data, cost = await costInWords(pave, job.record), number = await tell(pave, task, { ...end, says: text }, cost)
      job.say('pave', 'task-told', { cost, ...(number ? { pullRequest: number } : {}) })
      return { done: { number } }
    },
    /** It stays in `pave todo` until a person dealt with it. */
    'agent-is-read': async job => {
      const task = (await taskOf(pave, job.record))!, own = task.tries.at(-1)?.pullRequest, number = own ?? task.work.pullRequest?.number, team = called(task.row.team ?? '')
      // Asked once a minute for as long as nobody reads it. What has not changed costs nothing of the questions that GitHub allows us.
      const pull = number && (await pave.github.with(task.work.repository, { pull_requests: 'read' }).news(`/pulls/${number}`)).data
      if (pull?.merged_at) { job.say('pave', 'task-was-read', { pullRequest: number }); return { done: { number } } }
      if (pull?.state === 'closed') throw new End(own ? 'refused' : 'done', `Somebody closed pull request ${number}`)
      // Dependabot brings its own one onto the new main, and Pave lays the agent's files on top. Not while the agent is stopped: then a person looks first.
      const up = own && !pauseOf((await stateOf(pave.records.sql)).now, task.work.agent) ? await bringUp(pave, task, pull) : undefined
      if (up) job.say('pave', 'brought-up', up)
      if (!pull && Date.now() - Date.parse(task.ended!.at) > 7 * 24 * 60 * MINUTE) return { done: {} }
      return { wait: 60, for: own ? `two people of ${team}, who read pull request ${own}` : `${team}, because ${task.work.agent} did not manage it` }
    },
  }
}
export const TASK_STEPS = ['agent-works', 'agent-tells', 'agent-is-read']

const at = (name: string): RegExp => path(`/v1/tasks/{task}/${name}`)
export const taskRoutes: Route[] = [
  ['GET', path('/v1/tasks'), 'program', open], ['POST', at('cost'), 'program', cost],
  ['GET', at('files'), 'program', looks(files)], ['GET', at('file'), 'program', looks(file)], ['GET', at('versions'), 'program', looks(versions)], ['GET', at('notes'), 'program', looks(notes)], ['GET', at('checks'), 'program', looks(checks)],
  ['POST', at('begin'), 'program', does('begin', begin)], ['POST', at('change'), 'program', does('change', change)], ['POST', at('merge'), 'program', does('merge', merge)], ['POST', at('other'), 'program', does('other', other)], ['POST', at('end'), 'program', does('end', end)],
]
