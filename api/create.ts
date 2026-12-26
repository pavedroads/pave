// A new app: one line in `company-org`, a repository, one commit with starter code, and the first version runs.
import { isTakenForApps, longestName, takenEndings } from '@pavedroads/specs/words'
import { parse } from 'yaml'
import { KEY } from '../cells/cells.ts'
import { listOf, meantFor, newRepository, withLine, type Owned } from './apps.ts'
import type { AppFile } from './cell.ts'
import { alarm, fineAgain } from './clock.ts'
import { costOfNew, teamCost } from './costs.ts'
import { dependabotSteps, withCopy } from './dependabot.ts'
import { Refused } from './github.ts'
import { request } from './halt.ts'
import { late } from './image.ts'
import { limit, No, wrong } from './no.ts'
import type { Pave } from './pave.ts'
import { called, list, type Org } from './rights.ts'
import { sentence } from './forms.ts'
import { End, type Handler } from './steps.ts'
import { reservedIn } from './words.ts'

export type NewApp = { name: string; team: string; type: string; language: string; purpose: string; tier: 'critical' | 'standard' | 'low'; data: string }
const TYPES = ['api', 'web', 'worker', 'job'], LANGUAGES = ['node', 'java'], TIERS = ['critical', 'standard', 'low'], DATA = ['public', 'internal', 'confidential']

/** Reads what the command sent, and says in one sentence what does not fit. */
export function newApp(body: any): NewApp {
  const { name, team, type, language = 'node', purpose, tier, data } = body ?? {}, one = (what: string, value: unknown, list: string[]) => {
    if (!list.includes(String(value))) throw wrong(`${what} is ${list.slice(0, -1).join(', ')} or ${list.at(-1)}`)
  }
  checkName(name)
  if (type === 'custom') throw wrong('The type custom, with a Dockerfile of your own, is not built yet. Until then an app begins with api, web, worker or job')
  one('The type', type, TYPES); one('The language', language, LANGUAGES); one('The tier', tier, TIERS); one('The data', data, DATA)
  if (type === 'web' && language === 'java') throw wrong('There are no pages (web) in Java. Take Node for them')
  const why = sentence(purpose, 'why the app exists', 100)
  if (typeof team !== 'string') throw wrong('Say which team it belongs to')
  return { name, team, type, language, purpose: why, tier, data }
}
export function checkName(name: unknown): asserts name is string {
  if (typeof name !== 'string' || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) throw wrong('A name has small letters, digits and single hyphens, and begins with a letter', '/no/name-does-not-fit/')
  if (name.length > longestName) throw wrong(`${name} has ${name.length} letters. A name has at most ${longestName}`, '/no/name-does-not-fit/')
  const own = meantFor(name)
  if (own !== undefined) throw wrong(`An app has a name without product- in front. Take ${own || 'another one'}: its repository gets product- and the type by itself`, '/no/name-does-not-fit/')
  if (isTakenForApps(name) || name === KEY || takenEndings.some(end => name.endsWith(end)) || /-(development|staging|production|preview|pr-\d+)$/.test(name)) throw wrong(`${name} would clash with a word we use ourselves. Take another name`, '/no/name-does-not-fit/')
}

type Keeps = NonNullable<AppFile['resources']>
/** What the starter code keeps besides its one component: a job and a worker bring a database. While GitHub is silent nobody knows it, and the step `line` counts once more. */
async function comesWith(pave: Pave): Promise<(app: NewApp) => Keeps> {
  const start = await pave.ours.main('platform-archetypes').catch(() => undefined)
  return app => (start && parse(starter(start.files, app).get('app.yaml')!).resources) ?? {}
}

/** Does it fit into the budget? What was asked for before and stands in no cell file yet counts too, so two asks can't both take the last pounds. `record`: only the asks before this one. */
async function fits(pave: Pave, org: Org, app: NewApp, record?: string): Promise<{ pounds: number; keeps: Keeps }> {
  const keeps = await comesWith(pave), costs = (one: NewApp) => costOfNew(one.type, one.tier, keeps(one)), pounds = costs(app), { budget } = org.teams.get(app.team)!, { total, apps } = await teamCost(pave, org, app.team), number = (one: string) => Number(one.slice(2))
  const asked = await pave.records.sql<{ record: string; data: NewApp }[]>`select r.record, e.data from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'create' and r.state = 'open' and r.team = ${app.team}`
  const coming = asked.filter(one => one.data.name !== app.name && !apps.has(one.data.name) && (!record || number(one.record) < number(record))).reduce((all, { data }) => all + costs(data), 0)
  if (total + coming + pounds > budget) {
    const left = Math.max(0, budget - total - coming)
    throw limit(`${called(app.team)} has £${left} left${coming ? `, after £${coming} for what is on its way` : ''}, and ${app.name} costs about £${pounds} a month. Ask for more in company-org/teams/${app.team}.yaml`, '/no/over-the-budget/', { limit: `£${budget} a month`, fix: `company-org/teams/${app.team}.yaml`, owner: app.team })
  }
  return { pounds, keeps: keeps(app) }
}

const taken = (name: string, { team }: Pick<Owned, 'team'>): No => new No(409, `${name} ${team ? `belongs to ${called(team)}` : 'has a line in company-org already'}. A name is never given twice`, '/no/name-is-taken/', team ? { owner: team } : {})

/** Limits come first: when one says no, nothing is made. */
export async function mayCreate(pave: Pave, org: Org, app: NewApp): Promise<{ pounds: number; keeps: Keeps }> {
  const had = org.owned.get(app.name)
  if (had) throw taken(app.name, had)
  const clash = reservedIn(app.name, [...org.owned.keys()])
  if (clash) throw new No(409, `${app.name} is too close to ${clash}: inside OpenRiti the two would share a name`, '/no/name-does-not-fit/')
  // A second page or api of an app answers at <component>-<app>, such as desk-payouts. The cell maker refuses whoever comes later, and by then a repository would be there and the name used up.
  const there = (await pave.maps.all().catch(() => [])).find(({ app: other, wish }) => other !== app.name && wish.hosts?.includes(app.name))
  if (there) throw new No(409, `${there.app} answers at the address ${app.name} already. Take another name`, '/no/name-is-taken/', { owner: org.owned.get(there.app)?.team ?? there.app })
  // A repository with code in it takes no starter code. Whoever hears that only after the line is in `company-org` has used up the name.
  const repository = newRepository(app), code = pave.github.with(repository, { contents: 'read' })
  try {
    const top = (await code.get('/git/ref/heads/main')).object.sha
    if ((await code.get(`/git/commits/${top}`)).parents.length > 0) throw new No(409, `There is code in pavedroads/${repository} already, and Pave writes only into an empty repository. Take another name`, '/no/name-is-taken/')
  } catch (error) { if (error instanceof No) throw error }                              // there is no such repository, as it should be. While GitHub is silent the ask is written down, and the step `repository` looks
  return fits(pave, org, app)
}

/** "one component job and a database" */
export const startsWith = (type: string, keeps: Keeps): string => list([`one component ${type}`, ...Object.values(keeps).map(one => (one.type === 'files' ? 'files' : `a ${one.type}`))])
export const costLine = (pounds: number): string => `cost about £${pounds} a month`

export function createSteps(pave: Pave): Record<string, Handler> {
  /** The one line in company-org that says whose it is. */
  const line: Handler = async job => {
    const { name, team } = job.input as NewApp, repository = newRepository(job.input as NewApp)
    // Two asks of the same second did not see each other. So the later one looks once more, before anything is made.
    if (!job.kept?.fits) try { await fits(pave, await pave.org(), job.input, job.record) } catch (error) { if (error instanceof No) throw new End('refused', error.message, { page: error.page }); throw error }
    const turn = await request(pave, job, {
      repository: 'company-org', title: `${name} belongs to ${team}`, text: [`${called(job.row.person)} starts ${name}: ${job.input.purpose}.`, `Its repository is called ${repository}.`], waits: 'the check of pave-approval',
      files: async main => {
        const text = await main('repositories.yaml') ?? '', had = listOf(text).get(name)
        // Somebody wrote a line of their own while this ask was on its way. Then the name is theirs, and what lies in their repository too.
        if (had && (had.team !== team || had.repository !== repository)) { const { message, page } = taken(name, had); throw new End('refused', message, { page }) }
        return { 'repositories.yaml': had ? text : withLine(text, repository, team) }
      },
    })
    if ('done' in turn) { await pave.ours.main('company-org', true); job.say('pave', 'name-is-yours', turn.done); return turn }
    return { ...turn, keep: { ...turn.keep, fits: true } }
  }

  /** org-admin makes the repository. We only see that it is there. When GitHub starts nothing for half an hour, Platform hears of it, and the app goes on by itself as soon as the repository comes. */
  const repository: Handler = async job => {
    const { name } = job.input as NewApp, repo = pave.github.with(name, { contents: 'read' }), since: number = job.kept?.since ?? Date.now(), trouble = `The repository ${await repo.called()} does not come`
    let there
    try { there = await repo.get('/git/ref/heads/main') } catch (error) { if (!(error instanceof Refused)) throw error }
    if (there) { await fineAgain(pave, trouble); job.say('org-admin', 'repository-ready', { repository: await pave.onGitHub(name) }); return { done: { first: there.object.sha } } }
    if (Date.now() - since < 30 * 60_000) return { wait: 5, for: 'the repository', keep: { since } }
    await alarm(pave, trouble, 'platform', { page: pave.page(job.record), lines: ['The run `people` in `company-org` makes it, once the line of the app is on main', `${called(job.row.person)} started ${name}, and it goes on by itself when the repository is there`] })
    return { wait: 30, for: 'the repository, which is late. Platform is on it', keep: { since } }
  }

  /** ONE commit with the starter code. Only a repository that holds nothing but GitHub's first commit gets it. */
  const files: Handler = async job => {
    const app = job.input as NewApp, repo = pave.github.with(app.name, { contents: 'write', workflows: 'write' }), top = (await repo.get('/git/ref/heads/main')).object.sha as string
    if (await repo.file('app.yaml', top) !== undefined) { job.say('pave', 'first-files', { commit: top }); return { done: { commit: top } } }
    const head = await repo.get(`/git/commits/${top}`)
    if (head.parents.length > 0) throw new End('refused', `There is code in ${await repo.called()} already. Pave writes only into an empty repository`)
    const start = await withCopy(pave, app.name, starter(await pave.ours.main('platform-archetypes').then(tree => tree.files), app)), tree = await repo.post('/git/trees', { base_tree: head.tree.sha, tree: [...start].map(([path, content]) => ({ path, mode: modeOf(path, content), type: 'blob', content })) })
    const commit = await repo.post('/git/commits', { message: `Start ${app.name}\n\n${app.purpose}\n\nRun record: ${job.record}`, tree: tree.sha, parents: [top] })
    await repo.patch('/git/refs/heads/main', { sha: commit.sha, force: false })
    job.say('pave', 'first-files', { commit: commit.sha })
    return { done: { commit: commit.sha } }
  }

  const first: Handler = async job => {
    const { name } = job.input as NewApp, [run] = await pave.records.sql<{ record: string; state: string }[]>`select record, state from records where ask = 'image' and app = ${name} order by asked_at desc limit 1`
    const healthy = run && (await pave.records.entries(run.record)).find(entry => entry.what === 'healthy' && entry.data.environment === 'development')
    if (healthy) { job.say('pave', 'runs', { address: healthy.data.address, version: healthy.data.version }); return { done: { address: healthy.data.address } } }
    const what = run ? `the first version (${run.record})` : 'the first build'
    return late(job, 60, what, new End('failed', `${name} is there, and its first version did not run within an hour. Look at the build: ${await pave.onGitHub(name, '/actions')}`))
  }
  return { 'owner-line': line, repository, 'first-files': files, 'first-version': first, ...dependabotSteps(pave) }
}
const modeOf = (path: string, text: string): string => (text.startsWith('#!') ? '100755' : '100644')

/** Starter code from platform-archetypes, with the answers in the place of its words. */
export function starter(files: Map<string, string>, app: NewApp): Map<string, string> {
  const top = `start/${app.language}/`, kind = `${top}types/${app.type}/`, taken = new Map<string, string>()
  for (const from of [top, kind]) for (const [path, text] of files) {
    if (!path.startsWith(from) || (from === top && /^(types|node_modules|build|target)\//.test(path.slice(from.length)))) continue
    taken.set(path.slice(from.length), text)
  }
  if (!taken.has('app.yaml')) throw new Error(`platform-archetypes has no start/${app.language} with an app.yaml for ${app.type}`)
  // As in `start/make.js` of platform-archetypes: all words at once, and in YAML a sentence with a colon, a quote or a # stands in quotes.
  const words: Record<string, string> = { 'starter-app': app.name, 'starter-team': app.team, 'starter-tier': app.tier, 'starter-data': app.data, 'starter-type': app.type, 'Purpose of the app': app.purpose }
  const quoted = /^[A-Za-z][\w ,.;()/'’-]*$/.test(app.purpose) ? app.purpose : JSON.stringify(app.purpose), form = new RegExp(Object.keys(words).join('|'), 'g')
  return new Map([...taken].map(([path, text]) => [path, text.replace(form, word => (word === 'Purpose of the app' && path.endsWith('.yaml') ? quoted : words[word]!))]))
}
