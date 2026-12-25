// What wakes an agent: a red pull request of Dependabot, a flaw with a fix that Porthos found, and the round once a month. Only Pave wakes one, and never because somebody wrote something.
// Each event makes one task, once. Its key says which event it was, so a second look finds the record of the first.
import { mayStep } from '@pavedroads/agents'
import { agentsOf, cardSaysSo, standingOf, stateOf, type Agent } from './agents.ts'
import { APPROVAL } from './changes.ts'
import type { Pave } from './pave.ts'
import { findingsOf } from './porthos.ts'
import { isApp } from './apps.ts'
import { TASK_STEPS, type Version, type Work } from './tasks.ts'
import { whyOf } from './tasks-say.ts'

const WORK = 'update-dependencies', DEPENDABOT = 'dependabot[bot]', GOOD = ['success', 'neutral', 'skipped']
type Woken = Pick<Work, 'event' | 'about' | 'versions' | 'pullRequest'> & { key: string }
type Move = { name: string; from: string; to: string }

/** One look at every app whose team lets an agent work there. Where the level is 0 a person does it, so nobody is woken. */
export async function wakeAgents(pave: Pave): Promise<string[]> {
  const agents = [...(await agentsOf(pave)).values()].filter(({ card }) => WORK in card.levels)
  if (!agents.length) return []
  await cardSaysSo(pave, agents)
  const org = await pave.org(), state = await stateOf(pave.records.sql), made: string[] = []
  for (const agent of agents) for (const [app, { team, retired }] of org.owned) {
    if (retired || !isApp(app) || !mayStep(agent.card, 'read-code', WORK, team, standingOf(org, agent, state, app)).ok) continue
    try {
      const dependabot = await pullsOf(pave, app)
      for (const one of [...await red(pave, app, dependabot), ...await flaws(pave, app, dependabot), ...await round(pave, app, dependabot)]) made.push(await wake(pave, agent, app, team, one))
    } catch (error: any) { pave.log({ level: 'warn', app, text: `no look for ${agent.card.name}: ${error.message}` }) }
  }
  return made
}

/** The record of this event, or the key for a new one. A task that never began left nothing to read: somebody had stopped the agent, or no place was free. So its event may wake the agent once more. */
async function known(pave: Pave, event: string): Promise<{ record: string } | { key: string }> {
  for (let n = 1, key = event; ; key = `${event} ${++n}`) {
    const had = await pave.records.known({ caller: 'pave:wakes', key })
    if (!had) return { key }
    if ((await pave.records.row(had.record))?.state === 'open' || (await pave.records.entries(had.record)).some(one => one.what === 'task-began')) return { record: had.record }
  }
}
async function wake(pave: Pave, { card }: Agent, app: string, team: string, { key: event, ...about }: Woken): Promise<string> {
  const what: Work = { agent: card.name, lead: card.lead, work: WORK, repository: app, ...about }, had = await known(pave, event)
  if ('record' in had) return had.record
  const { key } = had, { record } = await pave.records.begin({ ask: 'agent-task', app, team, person: 'pave', reason: whyOf(what), what: { ...what, key }, caller: 'pave:wakes', key, steps: TASK_STEPS.map(name => ({ name, input: { agent: card.name } })) })
  void pave.steps.go(record)
  return record
}

type Pull = { number: number; title: string; body: string | null; created_at: string; head: { sha: string }; user: { login: string } }
const pullsOf = async (pave: Pave, app: string): Promise<Pull[]> => (((await pave.github.with(app, { pull_requests: 'read' }).news('/pulls?state=open&per_page=100')).data ?? []) as Pull[]).filter(one => one.user.login === DEPENDABOT)
/** What Dependabot moves, in its own words: "Bump undici from 7.18.2 to 7.18.3", or one line for each package of a group. */
export function movesOf({ title, body }: Pick<Pull, 'title' | 'body'>): Move[] {
  const one = /\bbump (\S+) from (\S+) to (\S+)/i.exec(title), many = [...(body ?? '').matchAll(/^Updates `([^`\s]+)` from (\S+) to (\S+)/gm)]
  return (one ? [one] : many).map(([, name, from, to]) => ({ name: name!, from: from!, to: to! }))
}

async function red(pave: Pave, app: string, pulls: Pull[]): Promise<Woken[]> {
  const repo = pave.github.with(app, { checks: 'read' }), all: Woken[] = []
  for (const pull of pulls) {
    const runs = (((await repo.news(`/commits/${pull.head.sha}/check-runs?filter=latest&per_page=100`)).data?.check_runs ?? []) as any[]).filter(one => one.app?.id !== APPROVAL.app)
    if (runs.some(one => one.status !== 'completed') || !runs.some(one => !GOOD.includes(one.conclusion))) continue
    const moves = movesOf(pull), [first] = moves
    if (!first) continue
    // Its files matter for a new task only, so whoever is known already costs no question.
    const key = `red-dependabot ${app} ${pull.number}`, files = 'record' in await known(pave, key) ? [] : (await pave.github.with(app, { pull_requests: 'read' }).get(`/pulls/${pull.number}/files?per_page=100`)) as any[] ?? []
    const names = files.map(one => String(one.filename)), day = pull.created_at.slice(0, 10)
    all.push({
      key, about: { name: first.name, version: first.from, file: names.find(one => /(^|\/)(package\.json|Dockerfile|pom\.xml)$/.test(one)) ?? names[0] ?? 'package.json' },
      event: { kind: 'red-dependabot', ...(moves.length > 1 ? { says: `It moves ${moves.length} packages at once: ${moves.map(({ name, from, to }) => `${name} from ${from} to ${to}`).join(', ')}.` } : {}) },
      pullRequest: { number: pull.number, by: 'Dependabot', to: first.to }, versions: Object.fromEntries(moves.map(({ name, to }) => [name, [{ version: to, day }]])),
    })
  }
  return all
}

/** The version of a fix comes from Porthos, and never from the text of a finding. */
async function flaws(pave: Pave, app: string, pulls: Pull[]): Promise<Woken[]> {
  const found = (await findingsOf(pave, app)).filter(one => one.kind === 'flaw' && one.fix && one.package && one.id)
  if (!found.length) return []
  const lock = await pave.github.with(app, { contents: 'read' }).file('package-lock.json'), packages: Record<string, { version?: string }> = lock ? JSON.parse(lock).packages ?? {} : {}
  return found.flatMap(({ id, package: name, fix, number }) => {
    const version = packages[`node_modules/${name}`]?.version
    // Somebody moves it already, or it lies in the image below: then the repository platform-images mends it, and the round brings it here.
    if (!version || pulls.some(pull => movesOf(pull).some(move => move.name === name))) return []
    const file = packages[''] && name! in ({ ...(packages[''] as any).dependencies, ...(packages[''] as any).devDependencies }) ? 'package.json' : 'package-lock.json'
    return [{ key: `flaw-with-a-fix ${app} ${number}`, event: { kind: 'flaw-with-a-fix' as const, says: `Porthos found ${id} in ${name} ${version}. ${fix} mends it.` }, about: { name: name!, version, file }, versions: { [name!]: [{ version: fix!, day: new Date(Date.now()).toISOString().slice(0, 10), mends: id! }] } }]
  })
}

/** Once a month: does the app stand on our newest image? Dependabot looks at our images too, so one update has one pull request. */
async function round(pave: Pave, app: string, pulls: Pull[]): Promise<Woken[]> {
  const month = new Date(Date.now()).toISOString().slice(0, 7), key = `monthly-round ${app} ${month}`
  if ('record' in await known(pave, key)) return []
  const base = `${pave.settings.images}/images/`, text = await pave.github.with(app, { contents: 'read' }).file('Dockerfile') ?? '', from = text.split('\n').find(one => one.startsWith(`FROM ${base}`))?.slice(`FROM ${base}`.length).split(' ')[0]
  const [, name, tag, digest] = /^([a-z0-9-]+):([0-9.]+)@(sha256:[0-9a-f]{64})$/.exec(from ?? '') ?? []
  if (!name || !tag || pulls.some(pull => movesOf(pull).some(move => move.name === name || move.name.endsWith(`/images/${name}`)))) return []
  const repo = `${pave.settings.images.split('/').slice(1).join('/')}/images/${name}`, tags = (await pave.registry.tags(repo)).filter(one => /^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/.test(one) && one > tag).sort().reverse().slice(0, 5)
  if (!tags.length) return []
  const versions: Version[] = await Promise.all(tags.map(async one => ({ version: `${one}@${(await pave.registry.document(repo, one)).digest}`, day: one.slice(0, 10).replaceAll('.', '-') })))
  return [{ key, event: { kind: 'monthly-round' }, about: { name, version: `${tag}@${digest}`, file: 'Dockerfile' }, versions: { [name]: versions } }]
}
