// A stand-in for Pave's API: it gives the answers that our pages need, at one of seven moments. Six belong to the story on the slides.
// http://api.pavedroads.localhost:PORT/stand-in shows the moments and changes them. The real API has no such page.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Accepted, App, Apps, Card, Cost, Goal, Images, Me, Morning, Objectives, Point, Refusal, Releases, Security, Team, Version, Waiting, Why } from '../plugin/src/answers.ts'
import { company, images, map, refundsV12, rules, teams } from './company.ts'
import { firstDay } from './first-day.ts'
import { people } from './people.ts'
import { runRecords } from './records.ts'
import type { Pass } from './sign-in.ts'

const moments = {
  'first-minutes': ['2027-03-04T09:08:00Z', 'refunds is eight minutes old'],
  morning: ['2027-09-14T08:00:00Z', 'v1.2.0 of refunds went live yesterday'],
  'after-the-night': ['2027-09-15T08:00:00Z', 'Chloe went back to v1.1.0 at 03:12'],
  'half-way': ['2027-09-15T15:45:00Z', 'v1.2.1 gets half of the calls'],
  'figures-stop': ['2027-09-20T13:20:00Z', 'no figures since 14:05'],
  down: ['2027-09-20T13:20:00Z', 'OpenRiti does not answer'],
  'first-day': ['2027-09-14T08:00:00Z', 'Pave runs since today, and knows no figures yet'],
} as const
type Moment = keyof typeof moments

const port = process.env.PORT ?? '7080'
const approve = (record: string) => `http://approve.pavedroads.localhost:${port}/requests/${record}`
const lookedAt = (asOf: string) => `${asOf.slice(0, 10)}T05:00:00Z`
const back = { at: '2027-09-15T02:12:00Z', by: 'Chloe Dubois', incident: 'INC-209', record: 'R-1093' }
const fix: Version = {
  version: 'v1.2.1', word: 'Latest', label: 'patch', what: 'Each database connection is given back', wrote: 'Leila Haddad', read: 'Owen Price',
  asked: 'Leila Haddad', agreed: 'Sofia Marques', live: '2027-09-15T15:30:00Z', share: 100, record: 'R-1096',
}
const book = runRecords(approve, [['refunds', fix]])
const silent = { at: '2027-09-20T13:05:00Z', silent: { turn: 'Platform', incident: 'INC-214' } }

/** 48 half hours: quiet at night, most at one in the afternoon. The last point is `now`. */
function day(asOf: string, perDay: number, now: number, failed: number): Point[] {
  const end = Math.floor(Date.parse(asOf) / 1_800_000) * 1_800_000
  const shape = Array.from({ length: 48 }, (_, n) => {
    const at = new Date(end - (47 - n) * 1_800_000)
    const hour = at.getUTCHours() + 1 + at.getUTCMinutes() / 60
    return { at: at.toISOString(), weight: 0.35 + 0.9 * Math.exp(-(((hour - 13.5) / 4) ** 2)) + 0.05 * Math.sin(n * 2.4) }
  })
  const all = shape.reduce((sum, p) => sum + p.weight, 0)
  const bad = new Set([5, 14, 23, 33, 41])
  return shape.map((p, n) => ({ at: p.at, perMinute: n === 47 ? now : Math.round((p.weight / all) * (perDay / 30)), failed: bad.has(n) ? Math.round(failed / bad.size) : 0 }))
}

function overview(name: string, moment: Moment, asOf: string): App {
  const app = company[name]
  const now = Math.round(app.perDay / 1440) + (name === 'refunds' ? 1 : 0)
  const version = app.versions[0].version
  const answer: App = {
    asOf, name, team: app.team, tier: app.tier, purpose: app.purpose,
    runs: { places: ['production', 'staging', 'development'].map(environment => ({ environment, version, healthy: true, since: app.versions[0].live })) },
    promise: { days: 30, goals: app.goals },
    calls: { perMinute: now, answered: app.perDay, failed: app.failed, points: day(asOf, app.perDay, now, app.failed) },
    parts: app.parts.map(p => ({ name: p.name, type: p.type, copies: p.copies, size: p.size, healthy: true, cost: p.pounds, goals: p.goals })),
    cost: { total: app.bill.reduce((sum, line) => sum + line.pounds, 0), estimated: true, lines: app.bill },
    lastChange: { version, at: app.versions[0].live, record: app.versions[0].record, asked: app.versions[0].asked, agreed: app.versions[0].agreed },
    porthos: { ready: true, looked: lookedAt(asOf), open: app.findings.length },
    partners: app.partners,
    links: {
      board: `https://github.com/orgs/pavedroads/projects?query=${app.team}`, wiki: `https://github.com/pavedroads/${app.team}/wiki`,
      runbook: `https://github.com/pavedroads/${name}/blob/main/docs/when-it-fails.md`, code: `https://github.com/pavedroads/${name}`,
    },
  }
  if (name === 'payouts') answer.runs = { places: [{ environment: 'production', version, healthy: true }, { environment: 'staging', version: 'v1.4.0', healthy: true }, { environment: 'development', version: 'v1.4.0', healthy: true }] }
  if (name === 'refunds') refundsAt(moment, answer)
  if (moment === 'figures-stop') {
    answer.calls = { ...answer.calls, ...silent } as App['calls']
    answer.promise = { ...answer.promise, ...silent } as App['promise']
  }
  return answer
}

function refundsAt(moment: Moment, answer: App) {
  const places = (production: string, others: string) => [{ environment: 'production', version: production, healthy: true }, { environment: 'staging', version: others, healthy: true }, { environment: 'development', version: others, healthy: true }]
  if (moment === 'first-minutes') {
    answer.runs = { places: [
      { environment: 'production', waitsFor: 'the first release' },
      { environment: 'staging', waitsFor: 'a few test calls' },
      { environment: 'development', version: 'v1.0.0', healthy: true },
    ] }
    answer.calls = { waitsFor: 'the first call' }
    answer.promise = { days: 30, goals: [{ what: 'answered', goal: 99.9 }, { what: 'slowest', goal: 500 }] }
    answer.parts = [{ name: 'api', type: 'api', copies: 1, size: 'small', healthy: true, cost: 8 }]
    answer.cost = { total: 14, estimated: true, lines: [{ what: 'running', pounds: 8 }, { what: 'shared', pounds: 6 }] }
    answer.lastChange = { at: company.refunds.made, record: 'R-1042', asked: 'Leila Haddad' }
    answer.porthos = { waitsFor: 'the first version in staging' }
    answer.partners = []
  }
  if (moment === 'after-the-night') {
    answer.runs = { places: places('v1.1.0', 'v1.2.0') }
    answer.lastChange = { version: 'v1.2.0', at: back.at, record: back.record, asked: 'Chloe Dubois', back }
    const calls = answer.calls as { points: Point[]; failed: number }
    calls.failed = 31
    for (const p of calls.points) if (p.at.endsWith('T01:30:00.000Z') || p.at.endsWith('T02:00:00.000Z')) p.failed = p.at.includes('T01') ? 13 : 8
    answer.promise = { days: 30, goals: company.refunds.goals.map(withTheNight) }
  }
  if (moment === 'half-way') {
    answer.runs = { places: [{ environment: 'production', version: 'v1.1.0', healthy: true, share: 50 }, { environment: 'production', version: 'v1.2.1', healthy: true, share: 50 }, ...places('', 'v1.2.1').slice(1)] }
    answer.lastChange = { version: 'v1.2.1', at: fix.live, record: fix.record, asked: fix.asked, agreed: fix.agreed }
    answer.open = [{ record: fix.record, waitsFor: '10 minutes of real calls', since: '2027-09-15T15:42:00Z', usually: '53 minutes after the yes' }]
  }
  if (moment === 'figures-stop') {
    answer.runs = { places: places('v1.2.1', 'v1.2.1') }
    answer.lastChange = { version: 'v1.2.1', at: fix.live, record: fix.record, asked: fix.asked, agreed: fix.agreed }
  }
}

function cost(name: string, moment: Moment, asOf: string): Cost {
  const app = company[name]
  const fresh = name === 'refunds' && moment === 'first-minutes'
  const total = (of: string) => company[of].bill.reduce((sum, line) => sum + line.pounds, 0)
  const team = Object.keys(company).filter(other => company[other].team === app.team)
  return {
    asOf,
    bill: overview(name, moment, asOf).cost,
    places: fresh ? [{ environment: 'development', pounds: 14 }] : app.elsewhere,
    parts: fresh ? [{ name: 'api', what: '1 copy, small', pounds: 8 }] : app.parts.map(p => ({ name: p.name, what: p.asks, pounds: p.pounds })),
    months: fresh ? [] : app.months,
    partners: fresh ? [] : app.partners.map(p => ({ name: p.name, pounds: p.cost! })),
    agents: app.agents && !fresh ? app.agents : { runs: 0, pounds: 0, minutes: 0 },
    budget: { team: app.team, limit: teams[app.team as keyof typeof teams].budget, used: team.reduce((sum, other) => sum + (fresh && other === name ? 14 : total(other)), 0) },
  }
}

const calledWhen: Record<string, string> = {
  api: "at this pace a month's allowed failures are used up in 5 days, or no copy is ready",
  web: "at this pace a month's allowed failures are used up in 5 days, or it does not open from two places outside",
  worker: 'the oldest message waits longer than the goal',
  job: 'it has no good end by its time',
}

const nextMonday = (asOf: string) => {
  const day = new Date(asOf)
  day.setUTCDate(day.getUTCDate() + ((8 - day.getUTCDay()) % 7 || 7))
  return `${day.toISOString().slice(0, 10)}T0${asOf < '2027-03-28' ? 9 : 8}:00:00Z`
}

/** The 21 calls that failed in the night of INC-209 count in the promise. */
const withTheNight = (goal: Goal): Goal => (goal.what === 'answered' ? { ...goal, used: goal.used! + 21, is: 99.981 } : goal)

function objectives(name: string, moment: Moment, asOf: string, who: { team: string }): Objectives {
  const fresh = name === 'refunds' && moment === 'first-minutes'
  const working = company[name].parts.filter(p => p.goals && !(fresh && p.name !== 'api'))
  return {
    asOf, days: 30,
    parts: working.map(p => ({
      name: p.name, type: p.type, calledWhen: calledWhen[p.type],
      goals: { goals: p.goals!.map(g => (fresh ? { what: g.what, goal: g.goal } : name === 'refunds' && moment === 'after-the-night' ? withTheNight(g) : g)), ...(moment === 'figures-stop' && silent) } as Card<{ goals: NonNullable<typeof p.goals> }>,
    })),
    onCall: { name: 'Chloe Dubois', until: nextMonday(asOf) },
    alarms: name === 'refunds' && asOf > back.at ? [{ at: '2027-09-15T01:58:00Z', what: '4 in 100 calls failed since 02:36', incident: 'INC-209', over: back.at }]
      : name === 'payouts' && asOf > '2027-09' ? [{ at: '2027-09-07T10:12:00Z', what: who.team === 'security' ? 'the key for the bank was read from an unknown place' : 'This alarm is for Security', incident: 'INC-203', over: '2027-09-07T11:40:00Z' }]
      : [],
  }
}

function releases(name: string, moment: Moment, asOf: string): Releases {
  const { versions } = company[name]
  const github = `https://github.com/pavedroads/${name}/pull`
  if (name === 'payouts') {
    return { asOf, versions, next: {
      version: 'v1.4.0', label: 'minor', says: 'Waits for a yes from Marta Nowak or Ravi Shah', record: 'R-1090', yes: approve('R-1090'),
      changes: [{ what: 'A business can ask for its money on the same day', wrote: 'Chloe Dubois', read: 'Ravi Shah', change: `${github}/46` }],
    } }
  }
  if (name !== 'refunds') return { asOf, versions }
  const changes = [{ what: fix.what, wrote: fix.wrote, read: fix.read, change: `${github}/58` }]
  const older = versions.slice(1)
  const taken: Version = { ...refundsV12, word: 'Pre-release', back }
  if (moment === 'first-minutes') return { asOf, versions: [], next: { version: 'v1.0.0', label: 'major', says: 'Runs in development. Staging comes next, by itself', changes: [{ what: 'The first version', wrote: 'Leila Haddad', read: 'Sofia Marques', change: `${github}/1` }] } }
  if (moment === 'after-the-night') return { asOf, versions: [taken, { ...older[0], word: 'Latest' }, older[1]] }
  if (moment === 'half-way') return { asOf, versions: [taken, { ...older[0], word: 'Latest' }, older[1]], next: { version: 'v1.2.1', label: 'patch', says: 'On its way: half of the calls since 16:42', record: fix.record, changes } }
  if (moment === 'figures-stop') return { asOf, versions: [fix, taken, ...older] }
  return { asOf, versions }
}

function security(name: string, moment: Moment, asOf: string, who: { team: string }): Security {
  const app = company[name]
  const mayRead = [app.team, 'security', 'guest'].includes(who.team)
  const never = { waitsFor: 'the first look of Porthos' }
  const fresh = name === 'refunds' && moment === 'first-minutes'
  const looked = lookedAt(asOf)
  const version = releases(name, moment, asOf).versions.find(v => v.word === 'Latest')?.version ?? ''
  return {
    asOf,
    porthos: fresh ? { waitsFor: 'the first version in staging' } : { ready: true, version, looked, until: new Date(Date.parse(looked) + 48 * 3_600_000).toISOString() },
    findings: fresh ? never : mayRead ? { list: app.findings } : { no: `What is open in ${name} is for ${teamName(app.team)} and Security` },
    exceptions: name === 'payouts' && asOf < '2027-04-03' ? [{
      rule: 'SEC-04', record: 'E-12', reason: "The new version of the bank's library breaks our file", protects: 'Only payout-file runs this code, and nobody can call a job', ends: '2027-04-03',
    }] : [],
    rules: fresh ? never : { list: rules.map(([rule, says]) => ({ rule, says, answer: mayRead && app.findings.some(f => f.rule === rule) ? 'open' : 'passed' })) },
  }
}

function why(name: string, part: string | undefined, moment: Moment, asOf: string): Why {
  const fresh = name === 'refunds' && moment === 'first-minutes'
  const reasons = company[name].why.filter(r => !part || r.name === part)
  if (!fresh) return { asOf, parts: reasons }
  return { asOf, parts: reasons.slice(0, 2).map(r => ({ name: r.name, what: r.name === 'api' ? 'Answers calls, 1 copy' : r.what, why: r.why, since: r.asked.at, asked: r.asked, cost: r.name === 'api' ? 8 : 14, records: ['R-1042'] })) }
}

const teamName = (team: string) => team.charAt(0).toUpperCase() + team.slice(1)

function teamPage(name: keyof typeof teams, moment: Moment, asOf: string, who: { team: string }): Team {
  const team = teams[name]
  const own = Object.keys(company).filter(app => company[app].team === name)
  const spent = own.reduce((sum, app) => sum + (cost(app, moment, asOf).bill as { total: number }).total, 0)
  const mine = [name, 'security', 'guest'].includes(who.team)
  const pull = (app: string, n: number) => `https://github.com/pavedroads/${app}/pull/${n}`
  const lists: Record<string, Morning[]> = {
    checkout: [
      { kind: 'put-aside', app: 'refunds', what: 'a message in refund-asked failed five times', message: 'refunds-refund-asked-12' },
      { kind: 'merged', app: 'payments', what: '3 small updates', link: pull('payments', 88) },
    ],
    settlement: [
      { kind: 'alarm', app: 'ledger', what: 'its disk is 70% full' },
      { kind: 'put-aside', app: 'ledger', what: 'a message failed five times', message: 'ledger-41' },
      { kind: 'update', app: 'ledger', what: 'an update waited 14 days', link: pull('ledger', 73) },
      { kind: 'finding', app: 'payouts', what: 'SEC-04, last day 17 September 2027', link: pull('payouts', 41) },
      { kind: 'merged', app: 'payouts', what: '2 small updates', link: pull('payouts', 44) },
    ],
  }
  const others = { platform: 1_180, security: 240 } as Record<string, number>
  return {
    asOf, name, purpose: team.purpose, buddy: team.buddy,
    people: Object.entries(people).filter(([, p]) => p.team === name).map(([id, p]) => ({ name: p.name, role: p.role, lead: id === team.lead || undefined, onCall: id === 'chloe-dubois' || undefined })),
    budget: { used: spent + (others[name] ?? 0), limit: team.budget },
    apps: own.map(app => {
      const now = overview(app, moment, asOf)
      const place = 'places' in now.runs ? now.runs.places[0] : undefined
      const goals = 'goals' in now.promise ? now.promise.goals : undefined
      return {
        name: app, version: place?.version, healthy: place?.healthy, waitsFor: place?.waitsFor, cost: 'total' in now.cost ? now.cost.total : undefined,
        keepsPromise: goals?.every(g => g.is !== undefined) ? goals.every(g => (g.what === 'answered' ? g.is! >= g.goal : g.is! <= g.goal)) : undefined,
      }
    }),
    waits: mine
      ? { list: name === 'settlement' ? [{ what: 'payouts v1.4.0', since: '2027-09-13T15:20:00Z', who: ['Marta Nowak', 'Ravi Shah'], record: 'R-1090', yes: approve('R-1090') }] : [] }
      : { no: `Only ${teamName(name)} sees what waits for its yes` },
    morning: mine
      ? moment === 'first-minutes' ? { waitsFor: 'its first morning, at 09:00' } : { list: lists[name] ?? [] }
      : { no: `Only ${teamName(name)} sees its morning list` },
    links: { board: 'https://github.com/orgs/pavedroads/projects', wiki: `https://github.com/pavedroads/${name}/wiki` },
  }
}

function meOf(account: string): Me {
  const { name, team, role } = people[account]
  return { account, name, teams: team === 'guest' ? [] : [{ team, role }], onCall: account === 'chloe-dubois', ...(team === 'guest' && { guest: { reason: 'yearly audit', until: '2027-10-01' } }) }
}
/** Marta and Ravi may say yes to the release of payouts. Nobody else is asked for anything. */
const waitingOf = (account: string): Waiting => ({
  waits: ['marta-nowak', 'ravi-shah'].includes(account) ? [{ record: 'R-1090', what: 'Chloe Dubois asks to give payouts v1.4.0 to every customer', app: 'payouts', since: '2027-09-13T15:20:00Z', page: approve('R-1090') }] : [],
})

/** Asked for a minute ago: Pave knows it, and OpenRiti does not, because it runs nowhere. */
const letters = { name: 'letters', team: 'checkout', purpose: 'Writes to customers' }
const begun = (asOf: string): App => ({
  asOf, ...letters, tier: 'standard',
  runs: { places: [{ environment: 'production', waitsFor: 'the first release' }, { environment: 'staging', waitsFor: 'the first version' }, { environment: 'development', waitsFor: 'the first version' }] },
  promise: { waitsFor: 'the first version' }, calls: { waitsFor: 'the first call' }, cost: { waitsFor: 'the first version' }, lastChange: { waitsFor: 'the first release' }, porthos: { waitsFor: 'the first version in staging' },
  parts: [], partners: [], links: { code: 'https://github.com/pavedroads/letters' },
  open: [{ record: 'R-1043', ask: 'create', waitsFor: 'the repository', since: '2027-03-04T09:07:00Z', usually: '10 minutes' }],
})

export function pave(check: (pass: string) => Pass | undefined) {
  let moment: Moment = 'morning'
  /** What was done with a message, by the key of the ask: the same key twice does it once. */
  const done = new Map<string, Accepted>()
  return (request: IncomingMessage, response: ServerResponse, url: URL) => {
    const answer = (status: number, body: object) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    const no = (status: number, refusal: Refusal) => answer(status, refusal)
    const say = <Kind extends keyof typeof firstDay>(kind: Kind, body: Parameters<(typeof firstDay)[Kind]>[0]) =>
      answer(200, moment === 'first-day' ? firstDay[kind](body as never) : body)

    if (url.pathname === '/stand-in') {
      const chosen = url.searchParams.get('moment')
      if (chosen && Object.hasOwn(moments, chosen)) moment = chosen as Moment
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return response.end(`<!doctype html><title>Stand-in for Pave</title><h1>It is ${moment}</h1>${Object.entries(moments).map(([name, [at, says]]) => `<p><a href="?moment=${name}">${name}</a>: ${says} (${at})</p>`).join('')}`)
    }

    const pass = check((request.headers.authorization ?? '').replace(/^Bearer /, ''))
    if (!pass) return no(401, { message: 'Your sign-in has ended.', hint: 'Sign in again.' })
    const who = people[pass.preferred_username]
    if (!who) return no(403, { message: 'Pave knows no person with this sign-in.' })
    if (moment === 'down') return no(503, { message: 'OpenRiti does not answer. It is not you.', incident: 'INC-212', done: 'your sign-in, your role', notYet: 'the figures of your apps' })

    const asOf = moments[moment][0]
    const [, version, kind, name = '', tab] = url.pathname.split('/')
    if (version !== 'v1') return no(404, { message: 'There is no such page in Pave.' })
    if (kind === 'messages' && request.method === 'POST') {
      const team = company[Object.keys(company).find(app => name.startsWith(`${app}-`)) ?? '']?.team
      if (!team || !['again', 'drop'].includes(tab)) return no(404, { message: 'Pave knows no such message.' })
      if (who.team !== team && pass.preferred_username !== 'chloe-dubois') return no(403, { message: `Only ${teamName(team)} and who is on call may do that` })
      const key = String(request.headers['idempotency-key'] ?? '')
      if (!key) return no(400, { message: 'An ask needs an Idempotency-Key.' })
      if (!done.has(key)) done.set(key, { record: `R-${1101 + done.size}` })
      return answer(202, done.get(key)!)
    }
    if (request.method !== 'GET') return no(404, { message: 'The portal asks for nothing like this.' })
    if (kind === 'me') return answer(200, meOf(pass.preferred_username))
    if (kind === 'waiting') return answer(200, waitingOf(pass.preferred_username))
    if (kind === 'images') return answer(200, { asOf, ...images } satisfies Images)
    if (kind === 'records' && name) {
      if (!Object.hasOwn(book, name)) return no(404, { message: `Pave knows no run record ${name}.` })
      const { team, incident } = book[name]
      const onCall = pass.preferred_username === 'chloe-dubois' && (name.startsWith('INC-') || incident)
      if (![team, 'security', 'guest'].includes(who.team) && !onCall) return no(403, { message: `Only ${teamName(team!)}, Security and the auditor read ${name}.` })
      return say('record', book[name])
    }
    if (kind === 'records') {
      const [app, part] = (url.searchParams.get('about') ?? '').split('/')
      return Object.hasOwn(company, app) ? say('why', why(app, part, moment, asOf)) : no(404, { message: `Pave knows no app called ${app}.` })
    }
    if (kind === 'apps' && !name) {
      return say('apps', {
        asOf, ...map,
        apps: [...Object.entries(company).map(([app, a]) => ({ name: app, team: a.team, purpose: a.purpose })), ...(moment === 'first-minutes' ? [letters] : [])],
        // Two programs that somebody put into the cluster by hand. Pave sees their opening, and has no line for them.
        ways: [...map.ways, ...(moment === 'first-minutes' ? [{ from: 'practice-caller', to: 'practice-app' }] : [])],
        teams: Object.entries(teams).map(([team, t]) => ({ name: team, purpose: t.purpose, lead: people[t.lead].name })),
      })
    }
    if (kind === 'teams') {
      if (!Object.hasOwn(teams, name)) return no(404, { message: `Pave knows no team called ${name}.` })
      return say('team', teamPage(name as keyof typeof teams, moment, asOf, who))
    }
    if (name === letters.name && !tab && moment === 'first-minutes') return answer(200, begun(asOf))
    if (kind !== 'apps' || !Object.hasOwn(company, name)) return no(404, { message: `Pave knows no app called ${name}.` })
    if (tab === 'cost') return say('cost', cost(name, moment, asOf))
    if (tab === 'objectives') return say('objectives', objectives(name, moment, asOf, who))
    if (tab === 'releases') return say('releases', releases(name, moment, asOf))
    if (tab === 'security') return say('security', security(name, moment, asOf, who))
    if (tab) return no(404, { message: 'There is no such page in Pave.' })
    const mayReadLogs = who.team === company[name].team || pass.preferred_username === 'chloe-dubois'
    return say('app', { ...overview(name, moment, asOf), logs: mayReadLogs ? undefined : { no: `Logs of ${name} are for ${teamName(company[name].team)} and who is on call` } })
  }
}
