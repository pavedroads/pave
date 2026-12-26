// Our agents, and the one switch that stops them. What an agent may do stands on its card, on `main` of `platform-agents`, and that repository also says how a card is read.
// Everybody of ours may stop one or all, alone and at once. Starting again takes two, and one of them knows its work.
import { createHash } from 'node:crypto'
import { aboutAgent, pause, pauseOf, resume, seriousMistake, type Card, type Person, type Standing, type Switch, type Tests } from '@pavedroads/agents'
import { parse } from 'yaml'
import { again, answered, once } from './calls.ts'
import { alarm, fineAgain } from './clock.ts'
import { sentence } from './forms.ts'
import { halted } from './halt.ts'
import { No, notThere, notYou, wrong } from './no.ts'
import { isPractice, type Pave } from './pave.ts'
import { OtherAsk, type Inside, type Sql } from './records.ts'
import { called, list, somebody, type Org, type Somebody } from './rights.ts'
import { path, type Answer, type Call, type Route } from './server.ts'
import { End, type Handler } from './steps.ts'
import { works } from './tasks.ts'

/** One agent as `main` of `platform-agents` has it. */
export type Agent = { card: Card; tests: Tests[]; digest?: string }
export async function agentsOf(pave: Pave): Promise<Map<string, Agent>> {
  const { files } = await pave.ours.main('platform-agents'), all = new Map<string, Agent>()
  for (const [file, text] of files) {
    const name = /^([a-z][a-z0-9-]*)\/agent\.yaml$/.exec(file)?.[1]
    if (!name) continue
    const card = parse(text) as Card, told = files.get(`${name}/instructions/${card.model.instructions}.md`)
    if (card.name !== name) continue                                                              // a card counts under its own name only
    const tests = [...files].filter(([one]) => one.startsWith(`${name}/tests/results/`) && one.endsWith('.json')).map(([, one]) => JSON.parse(one) as Tests)
    all.set(name, { card, tests, ...(told === undefined ? {} : { digest: `sha256:${createHash('sha256').update(told).digest('hex')}` }) })
  }
  return all
}

/** The switch, and the serious mistakes of each agent. One row holds both, so two people who stop at the same moment both count. */
export type State = { now: Switch; mistakes: Record<string, { work: string; record: string }[]> }
const ROW = 'agents', read = (mark: string | undefined): State => ({ now: {}, mistakes: {}, ...(mark ? JSON.parse(mark) : {}) })
export async function stateOf(sql: Sql | Inside): Promise<State> { return read((await sql<{ mark: string }[]>`select mark from seen where source = ${ROW}`)[0]?.mark) }
/** Reads the row and writes it, and nobody comes between. */
async function turn(sql: Inside, change: (had: State) => State): Promise<void> {
  await sql`insert into seen (source, mark) values (${ROW}, '{}') on conflict (source) do nothing`
  const [row] = await sql<{ mark: string }[]>`select mark from seen where source = ${ROW} for update`
  await sql`update seen set mark = ${JSON.stringify(change(read(row!.mark)))}, at = ${new Date(Date.now())} where source = ${ROW}`
}

/** A serious mistake holds an agent at 0 at once, before its card says so. When the card on main says 0 for this work in every team, the card alone counts again, and from there it climbs step by step. */
export async function cardSaysSo(pave: Pave, agents: Agent[]): Promise<void> {
  const cards = new Map(agents.map(({ card }) => [card.name, card])), counts = (name: string, work: string): boolean => { const teams = cards.get(name)?.levels[work]; return !teams || Object.values(teams).some(level => Number(level) > 0) }
  const left = ({ mistakes }: State): State['mistakes'] => Object.fromEntries(Object.entries(mistakes).map(([name, all]) => [name, all.filter(one => counts(name, one.work))] as const).filter(([, all]) => all.length))
  const { mistakes } = await stateOf(pave.records.sql)
  if (JSON.stringify(left({ now: {}, mistakes })) === JSON.stringify(mistakes)) return
  await pave.records.sql.begin(sql => turn(sql, had => ({ ...had, mistakes: left(had) })))
  pave.log({ level: 'info', text: `the card says 0 after a serious mistake, so it alone counts again: ${Object.keys(mistakes).join(', ')}` })
}

/** What Pave knows about an agent beside its card. Work in a practice app is practice: nothing there is real. */
export function standingOf(org: Org, { card, tests, digest }: Agent, state: State, app = ''): Standing {
  return {
    today: new Date(Date.now()).toISOString().slice(0, 10), lead: !!org.teams.get(card.owner)?.members[card.lead], tests, ...(digest ? { digest } : {}),
    paused: pauseOf(state.now, card.name), mistakes: state.mistakes[card.name] ?? [], ...(isPractice(app) ? { practice: true } : {}),
  }
}

type Stop = { by: string; reason: string; at: string; record?: string }
const newest = (now: Switch, agent: string): Stop | undefined => { const had = Object.hasOwn(now, agent) ? now[agent] : undefined; return had && (had.more?.at(-1) ?? had) as Stop }
const it = (agent: string): string => (agent === 'all' ? 'every agent' : agent), big = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
/** Another stop can still hold it, the one for all of them or its own. Then "goes on" alone would not be true. */
function goesOn(now: Switch, agent: string): string {
  if (agent !== 'all') { const all = newest(now, 'all'); return all ? `${agent} goes on as soon as every agent may: ${called(all.by)} stopped all of them (${all.record})` : `${agent} goes on` }
  const still = Object.keys(now).filter(name => name !== 'all' && newest(now, name)).map(name => `${name}, which ${called(newest(now, name)!.by)} stopped by itself (${newest(now, name)!.record})`)
  return `every agent goes on${still.length ? `, but not ${list(still)}` : ''}`
}
/** What the team of the card hears after `--serious`. It is over when the agent goes on. */
const mistakeOf = (agent: string): string => `${agent} made a serious mistake`
/** Whoever has a line in `company-org` is one of ours, also without a team. A guest never comes this far. */
const personOf = ({ name, teams, security, platform }: Somebody): Person => { const all = [...new Set([...teams.map(one => one.team), ...(security ? ['security'] : []), ...(platform ? ['platform'] : [])])]; return { name, teams: all.length ? all : ['everyone'] } }
/** Two accounts of one person are one person. */
const same = (org: Org, name: string): string => org.accounts.get(name.toLowerCase()) ?? name

async function one(pave: Pave, name: string): Promise<{ all: Map<string, Agent>; agent?: Agent }> {
  const all = await agentsOf(pave), agent = all.get(name)
  if (name !== 'all' && !agent) throw notThere(`There is no agent called ${name}. ${all.size ? `There is ${list([...all.keys()])}` : 'There is none yet'}`)
  return { all, ...(agent ? { agent } : {}) }
}

async function agents({ pave, org }: Call): Promise<Answer> {
  const state = await stateOf(pave.records.sql)
  return { body: { agents: [...(await agentsOf(pave)).values()].map(agent => aboutAgent(agent.card, standingOf(org, agent, state), (pauseOf(state.now, agent.card.name) as Stop | null)?.record)) } }
}

export async function stop(call: Call): Promise<Answer> {
  const { pave, who, body, key } = call, [name = ''] = call.params, reason = sentence(body.reason, 'why, such as INC-231'), serious = body.serious === true, person = personOf(who)
  if (serious && name === 'all') throw wrong('--serious is about one agent. Name it')
  // To stop all of them nobody has to read a card, so it also works while GitHub is silent.
  const card = name === 'all' ? undefined : (await one(pave, name)).agent!.card, works = serious ? Object.keys(card!.levels) : []
  for (const work of works) { const { answer } = seriousMistake(card!, work, '', person); if (!answer.ok) throw notYou(`Only a team that uses ${name}, or Security, can call this serious`, { hint: 'Leave --serious out, and it stops at once all the same.', ask: 'Security' }) }
  if (call.plan) return { body: { would: name === 'all' ? ['no agent takes another step', 'apps, releases and Dependabot go on'] : [`${name} takes no other step`, ...(serious ? ['it is at 0 for this work in every team, before its card says so'] : [])] } }
  const answer = { usually: '1 minute', done: `${it(name)} is stopped` }
  const { record, joined } = await pave.records.begin({
    // The key makes each stop one of its own: the same words an hour later stop it once more.
    ask: 'agent-pause', team: card?.owner ?? 'platform', person: who.name, reason, what: { agent: name, ...(card ? { lead: card.lead } : {}), ...(serious ? { serious } : {}), key }, caller: `person:${who.name}`, key, request: call.request, answer,
    steps: [{ name: 'agent-rests', input: { agent: name, ...(serious ? { mistake: { lead: card!.lead, team: card!.owner } } : {}) } }],
    // Written together with the record, so it is stopped as soon as there is a number.
    also: (sql, record) => turn(sql, had => {
      const { now } = pause(had.now, name, person, reason, new Date(Date.now()).toISOString()), last = newest(now, name)!
      last.record = record
      return { now, mistakes: works.length ? { ...had.mistakes, [name]: [...had.mistakes[name] ?? [], ...works.map(work => ({ work, record }))] } : had.mistakes }
    }),
  })
  return answered(pave, record, answer, joined)
}

/** `shown`: they touched their key on the approval page for exactly this, so nobody asks for it once more. */
export async function goOn(call: Call, { shown = false } = {}): Promise<Answer> {
  const { pave, org, who, body, key } = call, [name = ''] = call.params, { all, agent } = await one(pave, name), reason = body.reason === undefined ? undefined : sentence(body.reason, 'why'), { now } = await stateOf(pave.records.sql), had = newest(now, name)
  const before = call.plan ? undefined : await pave.records.known({ caller: `person:${who.name}`, key })
  if (before && before.request !== call.request) throw new OtherAsk('This key was used for another ask. Take a new one')
  if (!had && !before) throw new No(409, name !== 'all' && newest(now, 'all') ? 'Every agent is paused. Type: pave agent resume all' : `${big(it(name))} is not paused`, '/no/already-under-way/')
  if (call.plan) {
    const [open] = await pave.records.sql<{ person: string }[]>`select r.person from records r join steps s using (record) where r.ask = 'agent-resume' and r.state = 'open' and s.input->>'agent' = ${name} and s.input->>'stop' = ${had!.record ?? ''}`
    const waits = whoIsMissing(name, all, had!, [...open ? [known(org, open.person)] : [], personOf(who)], org)
    return { body: { would: waits ? ['a second person is asked', `${it(name)} takes its next task after that yes`] : [`${it(name)} takes its next task`] } }
  }
  // Both of them show their second factor now, so no program on somebody's laptop starts an agent.
  if (!shown) await again(call, `${big(it(name))} is about to go on`)
  const answer = { usually: 'as long as the yes takes' }
  // Whoever asks for the same after the same stop joins the first one, and is the second person.
  const { record, joined } = before ? { record: before.record, joined: true } : await pave.records.begin({
    ask: 'agent-resume', team: agent?.card.owner ?? 'platform', person: who.name, ...(reason ? { reason } : {}), what: { agent: name, stop: had!.record, ...(agent ? { lead: agent.card.lead } : {}) },
    caller: `person:${who.name}`, key, request: call.request, answer, steps: [{ name: 'agent-again', input: { agent: name, stop: had!.record } }],
  })
  const row = (await pave.records.row(record))!, entries = await pave.records.entries(record)
  if (row.state === 'open' && same(org, row.person) !== same(org, who.name) && !entries.some(entry => entry.what === 'agreed' && entry.who === who.name)) await pave.records.say(record, who.name, 'agreed', reason ? { reason } : {})
  await pave.steps.go(record, true)
  return answered(pave, record, answer, joined && row.person === who.name)
}
const cardsOf = (all: Map<string, Agent>): Card[] => [...all.values()].map(({ card }) => card)
/** As `company-org` knows them now: whoever left since they asked no longer counts. */
const known = (org: Org, name: string): Person => { const who = somebody(org, name); return who && !who.guest ? personOf(who) : { name, teams: [] } }
/** Empty when these people are enough. The rule itself stands in `platform-agents`. */
function whoIsMissing(name: string, all: Map<string, Agent>, { by, reason, at }: Stop, people: Person[], org: Org): string {
  let now: Switch = { [name]: { by, reason, at } }, waits = 'a second person'
  for (const person of people) { const said = resume(now, name, cardsOf(all), { ...person, name: same(org, person.name) }); now = said.now; waits = said.answer.ok ? '' : said.answer.waitsFor ?? said.answer.message }
  return waits
}

/** One line about a record of an agent, for lists. */
export function agentSays(ask: string, who: string, { agent = '', lead }: { agent?: string; lead?: string }): string {
  if (ask === 'agent-task') return `A task for ${agent}${lead ? `, which ${called(lead)} answers for` : ''}`
  return ask === 'agent-pause' ? `${who} stopped ${it(agent)}` : `${who} asks that ${it(agent)} goes on. Agree with: pave agent resume ${agent}`
}

/** For `pave todo`: somebody wants an agent to go on, and this person would be the second one. */
export async function agentsWait({ pave, org, who }: Pick<Call, 'pave' | 'org' | 'who'>): Promise<{ record: string; what: string; since: string; page: string }[]> {
  const rows = await pave.records.sql<{ record: string; person: string; asked_at: Date; agent: string; stop: string }[]>`select r.record, r.person, r.asked_at, s.input->>'agent' as agent, s.input->>'stop' as stop from records r join steps s using (record) where r.ask = 'agent-resume' and r.state = 'open' and s.name = 'agent-again' order by r.asked_at`
  if (!rows.length) return []
  const all = await agentsOf(pave), { now } = await stateOf(pave.records.sql)
  return rows.flatMap(({ record, person, asked_at, agent, stop }) => {
    const last = newest(now, agent)
    if (last?.record !== stop || whoIsMissing(agent, all, last, [known(org, person), personOf(who)], org)) return []
    return [{ record, what: `${called(person)} asks that ${it(agent)} goes on, which ${called(last.by)} stopped: ${last.reason}. Agree with: pave agent resume ${agent}`, since: asked_at.toISOString(), page: pave.page(record) }]
  })
}

/** Why an agent stands still is read by whoever could let it go on: every team that uses it. For all of them, every team that uses any. */
export async function usesAgent(pave: Pave, who: Somebody, ask: string, agent: string): Promise<boolean> {
  if (ask !== 'agent-pause' && ask !== 'agent-resume') return false
  const cards = cardsOf(await agentsOf(pave)).filter(card => agent === 'all' || card.name === agent)
  return who.teams.some(({ team }) => cards.some(card => Object.values(card.levels).some(teams => Object.hasOwn(teams, team))))
}

export function switchSteps(pave: Pave): Record<string, Handler> {
  return {
    /** The switch counts already. This only waits until no task is in the middle of something, so the record can say that it stands still. */
    'agent-rests': async ({ record, input, kept }) => {
      const { agent, mistake } = input as { agent: string; mistake?: { lead: string; team: string } }
      // Whoever answers for it hears of a serious mistake, once.
      if (mistake && !kept?.told) await alarm(pave, mistakeOf(agent), mistake.team, { page: pave.page(record), lines: [`${called(mistake.lead)} answers for ${agent}`, 'It stands still, and it is at 0 for its work in every team', 'What it did stands in the run record'] })
      return await works(pave, agent) ? { wait: 2, for: agent === 'all' ? 'the end of their steps' : 'the end of its step', keep: { told: true } } : { done: {} }
    },
    'agent-again': async job => {
      const no = await halted(pave, job.record), { agent, stop } = job.input as { agent: string; stop: string }, entries = await pave.records.entries(job.record)
      if (no) throw no
      if (entries.some(entry => entry.what === 'agent-goes-on')) { await fineAgain(pave, mistakeOf(agent)); return { done: {} } }
      const all = await agentsOf(pave), org = await pave.org(true), people = [job.row.person, ...entries.filter(entry => entry.what === 'agreed').map(entry => entry.who)].map(name => known(org, name)), { now } = await stateOf(pave.records.sql), last = newest(now, agent)
      const over = (last: Stop | undefined) => new End('refused', last ? `${big(it(agent))} was stopped once more, by ${called(last.by)}: ${last.reason}. Whoever still wants it to go on says so again` : `${big(it(agent))} goes on already`)
      if (last?.record !== stop) throw over(last)
      const waits = whoIsMissing(agent, all, last, people, org)
      if (waits) return { wait: 60, for: waits }
      // The line and the switch are written together or not at all. Did somebody stop it once more in this very moment? Then that counts.
      await pave.records.together(job.record, [['pave', 'agent-goes-on', { says: `${goesOn(now, agent)}. ${list(people.map(person => called(person.name)))} said so` }]], sql => turn(sql, had => {
        const newer = newest(had.now, agent), { [agent]: _, ...now } = had.now
        if (newer?.record !== stop) throw over(newer)
        return { ...had, now }
      }))
      await fineAgain(pave, mistakeOf(agent))
      return { done: {} }
    },
  }
}

export const switchRoutes: Route[] = [
  ['GET', path('/v1/agents'), 'person', agents], ['POST', path('/v1/agents/{agent}/pause'), 'person', once(stop)], ['POST', path('/v1/agents/{agent}/resume'), 'person', call => goOn(call)],
]
