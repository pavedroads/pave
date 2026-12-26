// Every call that only reads. The fields are those of the portal and the command: `answers.ts` in `portal/`.
// A figure that is not there says what it waits for. Nothing here is made up.
import { parse } from 'yaml'
import type { Cell } from '../cells/cells.ts'
import { isApp, newRepository, onGitHub } from './apps.ts'
import { callsOf as callsOfBoth } from '../releases/facts.ts'
import { alarmsKept, alarmsOf } from './alarms.ts'
import { teamOf } from './calls.ts'
import { changesOf, names } from './changed.ts'
import { costOf, teamCost } from './costs.ts'
import type { Does } from './figures.ts'
import { callsOf, doesOf, firstOf, goalsOf, kept, old, partsOf, promiseOf } from './goals.ts'
import { versions, type Draft } from './image.ts'
import { imagesOf } from './images.ts'
import { askedFor } from './halt.ts'
import { HIDDEN, linesOf } from './logs.ts'
import { isMissing, Silent } from './github.ts'
import type { Stand } from './maps.ts'
import { morningOf, yesFrom } from './morning.ts'
import { notThere, notYou } from './no.ts'
import { PLACES, type Pave } from './pave.ts'
import { findingsOf, inWords, ruleOf, saidOf } from './porthos.ts'
import { healthyFor } from './maps.ts'
import { nobodyCalls } from './reach.ts'
import type { Entry, Row } from './records.ts'
import { called, full, worksFor, type Org, type Somebody } from './rights.ts'
import { secretsOf } from './secrets.ts'
import { NOBODY_KNOWS, clock, latestOf, runsInShort, runsNow, sharesOf, whatComes } from './stands.ts'
import { path, type Answer, type Call, type Route } from './server.ts'
import { agentSays, agentsWait, usesAgent } from './agents.ts'
import { tasksWait } from './tasks.ts'
import { isTool, newest } from './tools.ts'

const now = () => new Date(Date.now()).toISOString(), SILENT = 'GitHub, which does not answer'

async function me({ who, org }: Call): Promise<Answer> {
  return { body: { account: who.name, name: full(org, who.name), teams: who.teams, onCall: who.onCall, ...(who.guest ? { guest: who.guest } : {}), ...(org.people.get(who.name)?.invented ? { invented: true } : {}) } }
}

/** What waits for this person: asks of their teams that somebody else began. */
/** The steps after the yes carry the same words, "a yes from Sofia", so the answers count. Whoever said yes is not asked again. */
const stillAsks = ({ records: { sql } }: Pave) => sql`(select count(*) from entries e where e.record = r.record and e.what = 'agreed') < case when s.input->>'waits' like '% and one of %' then 2 else 1 end`
async function waiting({ pave, org, who }: Call): Promise<Answer> {
  const rows = await pave.records.sql<(Row & { step: string; input: any; said: string[] })[]>`
    select r.*, s.name as step, s.input, array(select e.who from entries e where e.record = r.record and e.what = 'agreed') as said from records r join lateral (select name, input from steps where record = r.record and state in ('waiting', 'running') order by n limit 1) s on true
    where r.state = 'open' and s.input ? 'waits' and r.person <> ${who.name} and ${stillAsks(pave)} order by r.asked_at`
  // Two teams have to agree: each is asked until one of its approvers has said yes.
  const saidYes = (row: { said: string[] }, team: string) => row.said.some(name => ['approver', team].includes(org.teams.get(team)?.members[name]?.role ?? ''))
  const mine = rows.filter(row => /a yes/.test(row.input.waits) && (['look', 'secret', 'run'].includes(row.input.kind) ? askedFor(org, row.team ?? '', row.person).includes(who.name)
    : (row.input.waits !== 'a yes from Security' && who.teams.some(t => t.team === row.team && ['approver', t.team].includes(t.role) && !saidYes(row, t.team))) || (/Security/.test(row.input.waits) && who.security) || (row.input.to && who.teams.some(t => t.team === row.input.to && t.role === 'approver' && !saidYes(row, t.team)))))
  return { body: { waits: [...mine.map(row => ({ record: row.record, what: sentenceOf(org, row), app: row.app ?? undefined, since: row.asked_at.toISOString(), page: pave.yesPage(row.record) })), ...await agentsWait({ pave, org, who }), ...await tasksWait(pave, who)] } }
}
export function sentenceOf(org: Org, row: Row & { input?: any }): string {
  const who = full(org, row.person), app = row.app ?? '', input = row.input ?? {}
  if (row.ask.startsWith('agent-')) return agentSays(row.ask, who, input)
  const say: Record<string, string> = {
    create: `${who} starts ${app}`, release: `${who} asks to give ${app} ${input.version ?? ''} to every customer`, rollback: `${who} took ${app} back`, pause: `${who} stopped ${app}`, resume: `${who} let ${app} go on`, start: `${who} asks for a run of ${app}/${input.part ?? ''}`,
    'go-on': `${who} asks to go on with few calls to ${app}`, retire: `${who} asks to retire ${app}`, move: `${who} asks to give ${app} to ${called(input.to ?? '')}`, partner: `${who} asks that ${app} may call ${input.partner ?? 'a partner'}`, exception: `${who} asks that ${input.rule ?? 'a rule'} waits for ${app}`,
    team: `${who} starts the team ${row.team}`, 'end-team': `${who} asks to end the team ${row.team}`, person: `${who} changes who is in ${called(row.team ?? '')}`, secret: `${who} sets a secret of ${app}`, access: `${who} asks to look into ${app}${input.environment ? ` in ${input.environment}` : ''}${input.minutes ? ` for ${input.minutes} minutes` : ''}`, image: `${app} was built from main`, block: 'An image is blocked until Security has read it', alarm: `Alarm: ${input.text ?? app}`,
    version: `${who} asks to bring out ${app} ${input.version ?? ''}`, 'take-version': `${input.repository ?? 'We'} may take ${app} ${input.version ?? ''}`,
  }
  return (say[row.ask] ?? `${who} asked: ${row.ask}`).trim()
}

async function apps({ pave, org }: Call): Promise<Answer> {
  const files = await pave.guardrails(), cells = new Map<string, Cell>()
  for (const place of [...PLACES].reverse()) for (const cell of await pave.cells(place)) if (!cells.has(cell.app)) cells.set(cell.app, cell)
  const partners = [...files.files].filter(([path]) => path.startsWith('partners/')).map(([, text]) => parse(text)), list = [...org.owned].filter(([app, { team, retired }]) => team && !retired && (cells.has(app) || isApp(app)))
  const ways = [...cells.values()].flatMap(cell => [...new Set(Object.values(cell.components).flatMap(part => part.calls ?? []))].map(to => ({ from: cell.app, to }))).filter(({ from, to }) => {
    const partner = /^partner\/(.+)$/.exec(to)?.[1]
    if (partner) return partners.some(one => one.name === partner && Object.hasOwn(one.openTo ?? {}, from))
    return Object.values(cells.get(to)?.components ?? {}).some(part => (Array.isArray(part.openTo) ? part.openTo : Object.keys(part.openTo ?? {})).includes(from))
  })
  const purposes = new Map(await Promise.all(list.map(async ([app]) => [app, (await pave.appFile(app, 'main').catch(() => undefined))?.purpose ?? ''] as const)))
  return { body: {
    asOf: now(), apps: list.map(([app, { team }]) => ({ name: app, team, purpose: purposes.get(app) })), partners: partners.map(one => ({ name: `partner/${one.name}`, purpose: one.purpose })),
    teams: [...org.teams.values()].map(team => ({ name: team.name, purpose: team.purpose, lead: team.lead && full(org, team.lead) })), ways,
  } }
}

/** One silent source takes only its own card away. */
const unlessSilent = async <T>(answer: Promise<T>): Promise<T | undefined> => answer.catch(error => { if (error instanceof Silent) return undefined; throw error })
/** Old figures say nothing about now. */
const firstLine = (does?: Does): Map<string, number> | undefined => (does?.silent ? undefined : does?.first)
const liveOnly = (cell?: Cell, does?: Does): [Does?, Cell?] => (cell?.environment === 'production' ? [does, cell] : [])
/** `cell` is that of production. Healthy is not enough there: somebody has to be able to call it. */
const placesOf = (stands: Map<string, Stand>, does?: Does, cell?: Cell): object[] => [...PLACES].reverse().flatMap((environment): object[] => {
  const stand = stands.get(environment), live = environment === 'production', alone = live && cell && nobodyCalls(cell)
  return stand ? runsNow(stand, live ? firstLine(does) : undefined).map(one => ({ environment, ...one, ...(alone && one.share === 100 && one.healthy && !one.says && !one.waitsFor ? { says: alone } : {}) })) : [{ environment, waitsFor: live ? 'the first release' : 'the first version' }]
})

/** The next build of a version that was never in production keeps its number. Two places can have one number and two builds then, and the commit says which is which. */
async function apart(pave: Pave, app: string, stands: Map<string, Stand>, places: object[]): Promise<object[]> {
  const had = (places as { environment: string; version?: string }[]).map(place => { const { state, wish } = stands.get(place.environment) ?? {}; return { place, image: [state?.main, state?.next, wish?.release].find(one => place.version && one?.version === place.version)?.image } })
  const twice = had.filter(({ place, image }) => image && had.some(two => two.image && two.image !== image && two.place.version === place.version))
  if (!twice.length) return places
  const built = new Map((await pave.records.sql<{ image: string; commit: string }[]>`select e.data->>'image' as image, e.data->>'commit' as commit from records r join entries e on e.record = r.record and e.n = 1 where r.app = ${app} and r.ask = 'image'`).map(({ image, commit }) => [image, commit]))
  return had.map(({ place, image }) => { const commit = twice.some(one => one.place === place) && built.get(image!); return commit ? { ...place, commit: commit.slice(0, 7) } : place })
}

/** The open asks of an app: "Accepted 1 min 20 s ago, not ready. Waiting for: the database." `since` is when it began to wait for this one thing, and a release waits for many, one after the other. */
async function openAsks(pave: Pave, app: string): Promise<object[]> {
  const rows = await pave.records.sql<Row[]>`select * from records where app = ${app} and state = 'open' and ask <> 'alarm' order by asked_at desc limit 20`
  return Promise.all(rows.map(async row => { const waits = await pave.steps.waitsFor(row.record); return { record: row.record, ask: row.ask, waitsFor: waits?.for ?? '', asked: row.asked_at.toISOString(), since: waits?.since ?? row.asked_at.toISOString(), usually: waits?.failing ? '' : await usually(pave, row, waits?.for), page: pave.page(row.record) } }))
}
/** What the person was told when they asked. While something is silent nobody knows how long it takes, so no usual time stands there. The first version of an app goes live faster than a later one, and an open look waits for no yes any more. */
const usually = async (pave: Pave, row: Row, waits = ''): Promise<string> =>
  /^the end of the look/.test(waits) ? '5 to 60 minutes' : (await pave.records.known({ record: row.record }))?.answer?.usually ?? USUALLY[row.ask] ?? ''
const USUALLY: Record<string, string> = { create: '10 minutes', image: '10 minutes', release: '53 minutes after the yes', rollback: 'under 5 minutes', pause: '1 minute', resume: '1 minute', partner: '1 working day', exception: '1 working day', secret: '1 minute', access: 'as long as the yes takes', alarm: 'as long as the trouble lasts', 'agent-task': 'as long as its card says, and then as long as the reading takes', 'agent-pause': '1 minute', 'agent-resume': 'as long as the yes takes', version: '10 minutes, and then as long as the yes takes' }

/** Asked for, and its line in `company-org` is not on main yet: in its first minutes an app is known by its open ask. */
async function begun(pave: Pave, org: Org, app: string): Promise<{ name: string; type: string; team: string; purpose: string; tier: string } | undefined> {
  if (org.owned.has(app)) return undefined
  const [row] = await pave.records.sql<{ data: { name: string; type: string; team: string; purpose: string; tier: string } }[]>`select e.data from records r join entries e on e.record = r.record and e.n = 1 where r.app = ${app} and r.ask = 'create' and r.state = 'open'`
  return row?.data
}

async function app(call: Call): Promise<Answer> {
  const { pave, org, params } = call, app = params[0]!, first = await begun(pave, org, app), team = first?.team ?? teamOf(org, app), [file, stands, cell] = await Promise.all([pave.appFile(app, 'main').catch(() => undefined), unlessSilent(standsOf(pave, app)), cellOf(pave, app)])
  const last = await lastOf(pave, app, cell?.environment === 'production'), bill = cell && costOf(cell), does = cell && await doesOf(pave, app, cell.environment), at = (path = '') => onGitHub(org.owned, first ? newRepository(first) : app, path)
  return { body: {
    asOf: now(), name: app, team, tier: file?.tier ?? cell?.tier ?? first?.tier ?? 'standard', purpose: file?.purpose ?? first?.purpose ?? '', runs: stands ? { places: await apart(pave, app, stands, placesOf(stands, ...liveOnly(cell, does))) } : { waitsFor: NOBODY_KNOWS },
    promise: await promiseOf(pave, cell, does), calls: await callsOf(pave, cell, does), parts: partsOf(cell, file, bill, does),
    cost: bill ? { total: bill.total, estimated: true, lines: bill.lines } : { waitsFor: 'the first version' },
    lastChange: last ? await changeOf(pave, org, last) : { waitsFor: 'the first release' },
    porthos: await porthosOn(pave, app),
    partners: [...new Set(Object.values(cell?.components ?? {}).flatMap(part => part.calls ?? []))].filter(to => to.startsWith('partner/')).map(to => ({ name: to })), addresses: await addressesOf(pave, app),
    links: { code: at(), wiki: `https://github.com/pavedroads/team-${team}`, runbook: at('/blob/main/docs/when-it-fails.md') }, open: await openAsks(pave, app),
    ...(mayReadLogs(call, team) ? {} : { logs: { no: notForYou(call, app, team) } }),
  } }
}
/** As the contract says: an engineer or an approver of the team, and whoever is on call. Somebody from Product has the pages, and no line. */
const mayReadLogs = ({ who }: { who: Somebody }, team: string): boolean => who.onCall || worksFor(who, team)
const notForYou = ({ who }: { who: Somebody }, app: string, team: string): string => `Logs of ${app} are for ${who.teams.some(t => t.team === team) ? 'the engineers and approvers of ' : ''}${called(team)} and who is on call`
async function logs(call: Call): Promise<Answer> {
  const { pave, org, params, query } = call, app = params[0]!, team = teamOf(org, app), ask = (name: string) => query.get(name) || undefined, environment = ask('environment') ?? 'production', text = ask('text')
  if (!mayReadLogs(call, team)) throw notYou(notForYou(call, app, team), { ask: team })
  if (!PLACES.includes(environment as typeof PLACES[number])) throw notThere(`There is no environment called ${environment}. We have ${PLACES.join(', ')}`)
  if (text && text.length > 200) throw notThere('A text to look for has at most 200 letters')
  const cell = await pave.cell(app, environment)
  if (!cell) throw notThere(`${app} does not run in ${environment} yet`)
  return { body: { lines: await linesOf(pave.lines, cell, { environment, component: ask('component'), since: ask('since'), text }), hidden: HIDDEN } }
}
const standsOf = async (pave: Pave, app: string): Promise<Map<string, Stand>> => new Map((await Promise.all(PLACES.map(async place => [place, await pave.maps.read(app, place)] as const))).filter((one): one is [typeof one[0], Stand] => one[1] !== undefined))
/** Where a person can open the app, in each environment that has a version of it. An empty list: it has no page there. */
const addressesOf = async (pave: Pave, app: string): Promise<Record<string, string[]>> => Object.fromEntries((await Promise.all([...PLACES].reverse().map(async place => { const cell = await pave.cell(app, place); return cell ? [[place, pave.opensAt(cell)] as const] : [] }))).flat())
async function cellOf(pave: Pave, app: string): Promise<Cell | undefined> { for (const place of [...PLACES].reverse()) { const cell = await pave.cell(app, place); if (cell) return cell } return undefined }

/** Who asked, who agreed, and what is to be said about that. */
const yesOf = (org: Org, row: Row, entries: Entry[]): { asked: string; agreed?: string; note?: string } => {
  const yes = entries.find(entry => entry.what === 'agreed')
  return { asked: full(org, row.person), ...(yes ? { agreed: full(org, yes.who), ...(yes.data.note ? { note: yes.data.note } : {}) } : {}) }
}
/** Taken back: when, by whom, and with which record. By itself: by Pave. */
const backOf = (org: Org, at: string, row: Row, record = row.record): object => ({ at, by: row.ask === 'rollback' ? full(org, row.person) : 'Pave', record, ...(/INC-\d+/.test(row.reason ?? '') ? { incident: /INC-\d+/.exec(row.reason!)![0] } : {}) })
/** What changed last in the place where people meet it. A release counts from the minute in which its version goes there, not from its end an hour later. Before production it is the newest version in staging or development. */
async function lastOf(pave: Pave, app: string, live: boolean): Promise<Row & { happened?: Date; brought?: string } | undefined> {
  const [last] = await pave.records.sql<(Row & { happened?: Date; brought?: string })[]>`select r.*, e.at as happened, e.data->>'version' as brought from records r
    left join lateral (select at, data from entries where record = r.record and what in ('published', 'healthy') order by n desc limit 1) e on true
    where r.app = ${app} and ((r.ask in ('release', 'rollback', 'create') and r.state in ('done', 'gone-back')) or (r.ask = 'release' and r.state = 'open' and e.at is not null) or (r.ask = 'image' and not ${live} and e.at is not null))
    order by coalesce(r.ended_at, e.at) desc limit 1`
  return last
}
async function changeOf(pave: Pave, org: Org, row: Row & { happened?: Date; brought?: string }): Promise<object> {
  const entries = await pave.records.entries(row.record), first = entries[0]!.data, back = entries.find(entry => ['gone-back', 'calls-went-back'].includes(entry.what))
  return {
    ...(first.version ?? first.from ?? row.brought ? { version: first.version ?? first.from ?? row.brought } : {}), at: ((row.ask === 'image' ? row.happened : row.ended_at ?? row.happened) ?? row.asked_at).toISOString(), record: row.record, ...yesOf(org, row, entries),
    ...(back ? { back: backOf(org, back.data.since ?? back.at, row, back.data.record) } : {}),
  }
}

/** Is somebody asked for a yes right now? After it no page offers that door any more. */
async function asksForYes(pave: Pave, record: string, entries: Entry[]): Promise<boolean> {
  const [step] = await pave.records.sql<{ waits: string | null }[]>`select input->>'waits' as waits from steps where record = ${record} and state in ('waiting', 'running') order by n limit 1`, waits = step?.waits ?? ''
  return /a yes/.test(waits) && entries.filter(entry => entry.what === 'agreed').length < (/ and one of /.test(waits) ? 2 : 1)
}
/** What the release controller says is a sentence already. Everything else is a thing to wait for. */
const sentence = (waits?: { step: string; for: string; failing?: true }): string => (waits?.step === 'calls' && !waits.failing && waits.for !== 'OpenRiti' ? waits.for : `Waits for ${waits?.for || 'Pave'}`)

/** The calls went back, and the ask is still open until Git names the old version again. Why it happened comes first, and not only the check that Git waits for. */
function wentBack({ state, says }: Stand, version: string): string | undefined {
  const [, why, which] = /^every call goes back to \S+, because (.+) \((v[\d.]+)\)$/.exec(says?.text ?? '') ?? []
  return state?.held && state.main && which === version ? `${version} went back, because ${why}. Git gets ${state.main.version} again now` : undefined
}

/** "v1.1.0 gets 10 of 100 calls since 05:53. It failed 0 of 46 calls, and v1.0.0 0 of 404. 50 of 100 from 06:03 on at the earliest, if it does no worse than v1.0.0". Both are counted by the question with which the release controller judges them. */
async function howItGoes(pave: Pave, { state, wish }: Stand, said: string): Promise<string> {
  if (!state?.main || !state.next || !['ten', 'fifty', 'all'].includes(state.step)) return said
  const { figures } = pave, at = Date.now(), calls = figures && await unlessSilent(callsOfBoth(state, wish, new Date(at), async query => (await figures.ask(query, at)).map(({ labels, points }) => ({ labels, value: points.at(-1)![1] }))))
  const told = (line: 'fresh' | 'old'): string | undefined => {
    const [all, bad] = (['all', 'bad'] as const).map(what => Math.round(Object.values(calls ?? {}).reduce((so, one) => so + one[line][what], 0)).toLocaleString('en-GB'))
    return all === '0' ? undefined : `${bad} of ${all}`
  }
  // With every call at the new version, only a few late ones are left for the old one. They say nothing.
  const fresh = told('fresh'), old = state.step === 'all' ? undefined : told('old'), comes = whatComes(state)
  return [`${said}${/ calls?$/.test(said) ? ` since ${clock(Date.parse(state.since))}` : ''}`, ...(fresh ? [`It failed ${fresh} calls${old ? `, and ${state.main.version} ${old}` : ''}`] : []), ...(comes ? [`${comes} at the earliest, if it does no worse than ${state.main.version}`] : [])].join('. ')
}

/** One of our own tools has no cell and no customers: its newest version is the one that others install, and the next one waits for a person who asks for it. */
async function releases({ pave, org, params }: Call): Promise<Answer> {
  const app = params[0]!, tool = isTool(app), team = teamOf(org, app, { tools: true }), all = await versions(pave, app), rows = await pave.records.sql<Row[]>`select * from records where app = ${app} and ask = ${tool ? 'version' : 'release'} order by asked_at desc limit 50`
  const told = await Promise.all(rows.map(async row => ({ row, entries: await pave.records.entries(row.record) }))), byVersion = (version: string) => told.find(({ entries, row }) => entries[0]!.data.version === version && row.state !== 'refused')
  const out = all.filter(one => !one.draft), stand = tool ? undefined : await pave.maps.read(app, 'production'), live = stand?.state, shares = sharesOf(stand), latest = tool ? newest(all)?.version : latestOf(live), next = all.filter(one => one.draft).sort((a, b) => (a.image === undefined ? 1 : 0) - (b.image === undefined ? 1 : 0))[0], staging = tool ? undefined : await pave.cell(app, 'staging')
  // Somebody went back by hand: that stands in a record of its own, also when the release had ended long before.
  const byHand = await pave.records.sql<(Row & { at: Date; version: string })[]>`select r.*, e.at, e.data->>'from' as version from records r join entries e using (record) where r.app = ${app} and r.ask = 'rollback' and e.what = 'calls-went-back' order by e.at`
  const label = (version: string) => (/\.0\.0$/.test(version) ? 'major' : /\.0$/.test(version) ? 'minor' : 'patch')
  const older = (from: Draft | undefined, to: string | undefined) => (to && (!from || from.commit) ? changesOf(pave, org, app, from?.commit, to) : []), news = new Map(await Promise.all(out.slice(0, 10).map(async (one, i) => [one.version, await older(out[i + 1], one.commit)] as const)))
  const show = (one: Draft) => {
    const had = byVersion(one.version), entries = had?.entries ?? [], row = had?.row, record = one.record ?? row?.record, back = entries.find(entry => entry.what === 'gone-back'), taken = byHand.findLast(back => back.version === one.version)
    return {
      version: one.version, word: one.pre ? 'Pre-release' : latest === one.version ? 'Latest' : 'Older', label: label(one.version), what: one.body.split('\n').find(line => line && !/^(What is new since|Image|Commit|Run record|#)/.test(line))?.replace(/^- /, '').replace(/ \(#\d+(?:;.*)?\)$/, '') ?? '', wrote: names(news.get(one.version) ?? [], 'wrote') || ((entries[0]?.data.wrote ?? []) as string[]).map(one => full(org, one)).join(', '), ...(names(news.get(one.version) ?? [], 'read') ? { read: names(news.get(one.version)!, 'read') } : {}),
      ...(row ? yesOf(org, row, entries) : { asked: '' }), live: one.at ?? '', share: tool ? (latest === one.version ? 100 : 0) : shares.get(one.version) ?? 0, ...(record ? { record } : {}), page: one.page,
      ...(taken ? { back: backOf(org, taken.at.toISOString(), taken) } : back ? { back: backOf(org, back.data.since ?? back.at, row!, back.data.record) } : {}),
    }
  }
  const asked = told.find(({ row }) => row.state === 'open'), version = asked?.entries[0]?.data.version ?? next?.version, runs = all.find(one => one.version === latest), commit = asked?.entries[0]?.data.commit ?? next?.commit
  const step = asked && await pave.steps.waitsFor(asked.row.record)
  /** Where the next version is while nobody asks for it. A tool runs nowhere first, so only the last try has something to say. */
  const waits = async (): Promise<string> => {
    if (!tool && staging?.image !== next?.image) return 'On its way to staging, by itself'
    if (!tool) {
      // Whoever does not know the next command by heart would wait for something that never comes.
      const healthy = Math.floor(healthyFor(await pave.maps.read(app, 'staging'), next!.image!)), long = healthy < 120 ? `${healthy} minute${healthy === 1 ? '' : 's'}` : `${Math.floor(healthy / 60)} hours`
      return healthy === 0 ? 'Runs in staging' : healthy < 30 ? `Healthy in staging for ${long}. It can go live from ${clock(Date.now() + (30 - healthy) * 60_000)} on` : `Healthy in staging for ${long}. Put it live: pave release promote ${app}`
    }
    const tried = told.find(({ entries }) => entries[0]!.data.version === version && entries[0]!.data.commit === commit)
    return tried ? `${tried.entries.at(-1)!.data.text ?? tried.row.state} (${tried.row.record})` : 'Nobody has asked for it yet'
  }
  return { body: { asOf: now(), versions: out.map(show), ...(version ? { next: {
    version, label: label(version), changes: live?.main && !runs ? [] : await older(runs, commit), says: !asked ? await waits() : stand && wentBack(stand, version) || (stand && step?.step === 'calls' && !step.failing && stand.state?.next?.version === version ? await howItGoes(pave, stand, sentence(step)) : sentence(step)),
    ...(asked ? { record: asked.row.record, ...(await asksForYes(pave, asked.row.record, asked.entries) ? { yes: pave.yesPage(asked.row.record) } : {}) } : {}), team,
  } } : {}) } }
}

/** Each place runs programs and databases of its own, so each has its price. The furthest one comes first: that is the one which the bill and the budget count. */
async function cost({ pave, org, params }: Call): Promise<Answer> {
  const app = params[0]!, team = teamOf(org, app), cells = (await Promise.all([...PLACES].reverse().map(place => pave.cell(app, place)))).filter(cell => cell !== undefined), bill = cells[0] && costOf(cells[0]), used = await teamCost(pave, org, team)
  return { body: { asOf: now(), bill: bill ? { total: bill.total, estimated: true, lines: bill.lines } : { waitsFor: 'the first version' }, places: cells.map(cell => ({ environment: cell.environment, pounds: costOf(cell).total })), parts: bill?.parts ?? [], months: [], partners: [], budget: { team, used: used.total, limit: org.teams.get(team)?.budget ?? 0 } } }
}
async function objectives({ pave, org, params }: Call): Promise<Answer> {
  const app = params[0]!, team = teamOf(org, app), cell = await cellOf(pave, app), live = cell?.environment === 'production', does = live ? await doesOf(pave, app, 'production') : undefined, note = await old(pave, does)
  const WHEN: Record<string, string> = { api: "at this pace a month's allowed failures are used up in 5 days, or no copy is ready", web: "at this pace a month's allowed failures are used up in 5 days, or it does not open from outside", worker: 'the oldest message waits longer than the goal', job: 'it has no good end by its time' }
  return { body: {
    asOf: now(), days: 30, alarms: await alarmsOf(pave, app, team).then(all => all.map(({ page, ...one }) => one), error => { if (error instanceof Silent) return alarmsKept(pave, app); if (isMissing(error)) return []; throw error }), onCall: org.first ? { name: full(org, org.first) } : { waitsFor: 'a name in company-org/rota.yaml' },
    parts: Object.entries(cell?.components ?? {}).map(([part, one]) => { const type = one.type.split(' ')[0]!; return { name: part, type, calledWhen: WHEN[type] ?? WHEN.api, goals: live && !does ? { waitsFor: 'the figures of this app' } : { goals: goalsOf(part, one, does), ...note } } }),
  } }
}
async function security({ pave, org, params, who }: Call): Promise<Answer> {
  const app = params[0]!, team = teamOf(org, app), { files } = await pave.guardrails(), today = now().slice(0, 10), may = who.security || who.teams.some(t => t.team === team)
  const exceptions = [...files].filter(([path]) => path.startsWith('exceptions/')).map(([, text]) => parse(text)).filter(one => one.app === app && String(one.ends) >= today)
  const porthos = await porthosOn(pave, app), open = await findingsOf(pave, app).catch(() => undefined), looked = 'looked' in porthos, rules = [...files].filter(([path]) => path.startsWith('rules/')).map(([, text]) => parse(text))
  // Nobody knows whether Porthos looked while GitHub is silent, because its answers lie there.
  const waits = { waitsFor: !open || ('waitsFor' in porthos && porthos.waitsFor === SILENT) ? SILENT : 'the first look of Porthos' }
  const answer = (rule: string) => (open?.some(one => ruleOf(one.kind) === rule && one.holds.length > 0) ? 'open' : exceptions.some(one => one.rule === rule) ? 'exception' : 'passed')
  return { body: {
    asOf: now(), porthos,
    findings: !may ? { no: `What is open in ${app} is for ${called(team)} and Security` } : !open || (!looked && !open.length) ? waits
      : { list: open.map(one => ({ rule: ruleOf(one.kind), what: inWords(one), lastDay: one.lastDay ?? 'no fix yet, so no last day', ...(one.fix ? { fix: `${one.package} ${one.fix}` } : {}), owner: called(team) })) },
    exceptions: exceptions.map(({ rule, record, reason, protects, ends }) => ({ rule, record, reason, protects, ends: String(ends) })),
    rules: !open || !looked ? waits : { list: rules.map(({ name, says }) => ({ rule: String(name).toUpperCase(), says, answer: answer(String(name).toUpperCase()) })) },
  } }
}
/** What Porthos says about the version in staging: its newest answer, or the last yes that stands in a record. */
async function porthosOn(pave: Pave, app: string): Promise<object> {
  const staging = await pave.cell(app, 'staging')
  if (!staging) return { waitsFor: 'the first version in staging' }
  let silent = false
  const said = await saidOf(pave, app, staging.image).catch(error => { silent = error instanceof Silent; return undefined })
  if (said && said.answer !== 'not-looked') return { ready: said.answer === 'ready', version: staging.version, looked: said.looked }
  const [ready] = await pave.records.sql<{ at: Date; data: any }[]>`select e.at, e.data from entries e join records r using (record) join steps s using (record) where r.app = ${app} and e.what = 'ready' and s.name = 'proofs' and s.input->>'image' = ${staging.image} order by e.at desc limit 1`
  return ready ? { ready: Date.parse(ready.data.until) > Date.now(), version: staging.version, looked: ready.at.toISOString(), until: ready.data.until } : { waitsFor: silent ? SILENT : 'the look of Porthos' }
}

/** The day on which a repository was made never changes. So GitHub is asked for it once, and this page stays when GitHub is silent. */
async function madeAt(pave: Pave, app: string): Promise<string> {
  const { sql } = pave.records, source = `made:${app}`, [kept] = await sql<{ mark: string }[]>`select mark from seen where source = ${source}`
  if (kept) return kept.mark
  const { created_at: at } = await pave.github.with(app, { contents: 'read' }).get('')
  if (at) await sql`insert into seen (source, mark) values (${source}, ${at}) on conflict (source) do nothing`
  return String(at)
}
/** Why something is here: who asked and agreed, what it costs, and its run records. */
async function why({ pave, org }: Call, app: string, part?: string): Promise<object> {
  // Our own repositories are no apps, and still have run records: one for each alarm, and a tool one for each version. Nothing else finds them by name.
  const ours = !isApp(app) && org.owned.has(app) && (await pave.records.sql`select 1 from records where app = ${app} limit 1`).length > 0
  if (!ours) teamOf(org, app)
  const [file, cell, rows] = await Promise.all([pave.appFile(app, 'main').catch(() => undefined), cellOf(pave, app), pave.records.sql<Row[]>`select * from records where app = ${app} order by asked_at`])
  const made = rows.find(row => row.ask === 'create'), live = rows.findLast(row => row.ask === 'release' && row.state === 'done'), bill = cell && costOf(cell), entries = live ? await pave.records.entries(live.record) : []
  const asked = made ? { by: full(org, made.person), at: made.asked_at.toISOString() } : { by: 'before Pave', at: await madeAt(pave, app) }
  const all = [
    { name: app, what: ours ? 'One of our own repositories' : 'The app', why: file?.purpose ?? '', cost: bill?.total }, ...Object.entries(file?.components ?? {}).map(([name, one]) => ({ name, what: `A component of the type ${one.type}`, why: file!.purpose, cost: bill?.parts.find(line => line.name === name)?.pounds })),
    ...Object.entries(file?.resources ?? {}).map(([name, one]) => ({ name, what: `${one.type}${one.keep ? `, kept for ${one.keep}` : ''}`, why: one.purpose ?? 'It is called after what happened', cost: bill?.parts.find(line => line.name === name)?.pounds })),
  ]
  if (part && !all.some(one => one.name === part)) throw notThere(`${app} has nothing called ${part}`)
  // A part that main has and production has not yet is not live, however long the app has been.
  const there = (name: string): boolean => name === app || (cell?.environment === 'production' && (name in cell.components || name in (cell.resources ?? {})))
  return { asOf: now(), parts: all.filter(one => !part || one.name === part).map(one => ({ ...one, asked, ...(live && there(one.name) ? { live: { version: entries[0]!.data.version, ...yesOf(org, live, entries) } } : {}), records: rows.map(row => row.record) })) }
}

async function team({ pave, org, params, who }: Call): Promise<Answer> {
  const one = org.teams.get(params[0]!)
  if (!one) throw notThere(`There is no team called ${params[0]}`)
  const { total, apps } = await teamCost(pave, org, one.name), mine = who.security || who.teams.some(t => t.team === one.name), own = [...org.owned].filter(([app, line]) => line.team === one.name && !line.retired && isApp(app)).map(([app]) => app)
  const all = await unlessSilent(pave.maps.all()), figures = new Map(await Promise.all(own.map(async app => { const cell = await pave.cell(app, 'production'); return [app, { first: cell && firstOf(cell), does: cell && await doesOf(pave, app, 'production') }] as const })))
  const keeps = (app: string) => { const { first, does } = figures.get(app)!, is = first && kept(goalsOf(...first, does)); return is === undefined ? {} : { keepsPromise: is } }
  const runs = (app: string) => { const stand = all?.find(one => one.app === app && one.environment === 'production'), { does } = figures.get(app)!; return !all ? { waitsFor: NOBODY_KNOWS } : stand ? runsInShort(stand, firstLine(does)) : { waitsFor: 'the first release' } }
  const open = await pave.records.sql<(Row & { input: any })[]>`select r.*, s.input from records r join lateral (select input from steps where record = r.record and state in ('waiting', 'running') order by n limit 1) s on true where r.team = ${one.name} and r.state = 'open' and s.input ? 'waits' and ${stillAsks(pave)} order by r.asked_at`
  return { body: {
    asOf: now(), name: one.name, purpose: one.purpose, buddy: one.buddy, people: Object.entries(one.members).map(([person, { role, away }]) => ({ name: full(org, person), account: person, role, ...(one.lead === person ? { lead: true } : {}), ...(org.first === person ? { onCall: true } : {}), ...(away ? { away } : {}) })),
    budget: { used: total, limit: one.budget }, apps: own.map(app => ({ name: app, ...runs(app), ...keeps(app), cost: apps.get(app) })),
    waits: mine ? { list: open.filter(row => /a yes/.test(row.input.waits)).map(row => ({ what: sentenceOf(org, row), since: row.asked_at.toISOString(), who: yesFrom(row.input.waits), record: row.record, yes: pave.yesPage(row.record) })) } : { no: `Only ${called(one.name)} sees what waits for its yes` },
    morning: mine ? await morningOf(pave, one.name, own) : { no: `Only ${called(one.name)} sees its morning list` }, links: { board: 'https://github.com/orgs/pavedroads/projects', wiki: `https://github.com/pavedroads/team-${one.name}` },
  } }
}

/** A team reads its own records, whoever is on call also those of incidents. Security and a guest read all. */
function mayRead(org: Org, who: Somebody, row: Row, entries: Entry[]): boolean {
  return who.security || !!who.guest || row.person === who.name || entries.some(entry => entry.who === who.name) || who.teams.some(t => t.team === row.team || t.team === org.owned.get(row.app ?? '')?.team) || (who.onCall && (/^INC-/.test(row.record) || ['rollback', 'pause'].includes(row.ask) || /INC-\d+/.test(row.reason ?? '')))
}
async function record({ pave, org, who, params }: Call): Promise<Answer> {
  const row = await pave.records.row(params[0]!), read = row && await pave.records.read(row.record)
  if (!row || !read) throw notThere(`There is no record ${params[0]}`)
  if (!mayRead(org, who, row, read.entries) && !await usesAgent(pave, who, row.ask, read.entries[0].data.agent)) throw notYou(`${row.record} is for ${row.team && row.team !== 'security' ? `${called(row.team)}, for ` : ''}Security, and for whoever stands in it`)
  const waits = row.state === 'open' ? await pave.steps.waitsFor(row.record) : undefined, address = read.entries.findLast((entry: Entry) => entry.data.address)?.data.address
  // A real account has its number beside it. Without one it is an invented person, and only then a page makes a name out of it.
  const known = (one: { person: string }): object => { const number = org.people.get(one.person)?.number; return number ? { ...one, number } : one }
  return { body: { ...read, asked: known(read.asked), wrote: read.wrote.map(known), read: read.read.map(known), agreed: read.agreed.map(known), page: pave.page(row.record), says: sentenceOf(org, { ...row, input: read.entries[0].data }), ...(waits ? { waitsFor: waits.for, since: waits.since ?? row.asked_at.toISOString(), ...(waits.failing ? {} : { usually: await usually(pave, row, waits.for) }), ...(await asksForYes(pave, row.record, read.entries) ? { yes: pave.yesPage(row.record) } : {}) } : {}), ...(address ? { address } : {}) } }
}

export const reading: Route[] = [
  ['GET', path('/v1/me'), 'guest', me], ['GET', path('/v1/waiting'), 'person', waiting], ['GET', path('/v1/apps'), 'person', apps], ['GET', path('/v1/apps/{app}'), 'person', app],
  ['GET', path('/v1/apps/{app}/logs'), 'person', logs],
  ['GET', path('/v1/apps/{app}/releases'), 'person', releases], ['GET', path('/v1/apps/{app}/cost'), 'person', cost], ['GET', path('/v1/apps/{app}/objectives'), 'person', objectives], ['GET', path('/v1/apps/{app}/security'), 'person', security],
  ['GET', path('/v1/apps/{app}/why'), 'person', async call => ({ body: await why(call, call.params[0]!) })], ['GET', path('/v1/teams/{team}'), 'person', team],
  ['GET', path('/v1/records/{record}'), 'guest', record],
  ['GET', path('/v1/images'), 'person', async ({ pave, org, who }) => ({ body: await imagesOf(pave, who, [...org.owned].filter(([app, { team, retired }]) => team && !retired && isApp(app)).map(([app, { team }]) => ({ app, team }))) })],
  ['GET', path('/v1/records'), 'guest', async call => { const [app = '', part] = (call.query.get('about') ?? '').split('/'); return { body: await why(call, app, part) } }],
  ['GET', path('/v1/secrets'), 'person', async call => {
    const app = call.query.get('app') ?? '', team = teamOf(call.org, app)
    if (!worksFor(call.who, team)) throw notYou(`The list of secrets of ${app} is for the engineers and approvers of ${called(team)}`, { ask: team })
    const file = await call.pave.appFile(app, 'main')
    if (!file) throw notThere(`${app} has no app.yaml on main yet`)
    return { body: { secrets: await secretsOf(call.pave, app, file) } }
  }],
]
