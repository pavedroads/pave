// Every call that asks for something. Each one checks first, writes the ask down with its number, and only then something happens.
import { createHash } from 'node:crypto'
import { parse } from 'yaml'
import { access, answerLook, look, looks, word } from './access.ts'
import { isApp, newRepository, onGitHub } from './apps.ts'
import { alarm } from './clock.ts'
import { costLine, mayCreate, newApp, startsWith } from './create.ts'
import { dayIn, numberFor, readException, readMember, readPartner, readTeam, sentence, stillCalled, wouldBeLost } from './forms.ts'
import { agreed, mustAnswer, somebodyElse, toGoLive, whoIsAsked, whoSaysYes } from './halt.ts'
import { mayStart, missed, target, whereBack } from './orders.ts'
import { BEFORE } from './ends.ts'
import { budgetLeft } from './goals.ts'
import { hurry } from './hurry.ts'
import { limit, No, notThere, notYou, wrong } from './no.ts'
import { versions } from './image.ts'
import { isPractice } from './pave.ts'
import { carry, went } from './papers.ts'
import type { Pave } from './pave.ts'
import { OtherAsk, sorted, type NewAsk, type Plan } from './records.ts'
import { candidate, planOf } from './release.ts'
import { approversOf, approves, called, firstName, list, short, worksFor, type Org } from './rights.ts'
import { answerLetter, letters, numberOf, readSecret, sealOf } from './secrets.ts'
import { path, type Answer, type Call, type Route } from './server.ts'
import { isTool, newVersion, versionAsks } from './tools.ts'
import { meant } from './words.ts'
import { pageOfTask } from './tasks-say.ts'

/** The team of an app, or a no that helps. Our own repositories and the wikis of the teams stand in the same list, and no word about an app is for them. `tools`: this word is for our own tools too, because they have versions. */
export function teamOf(org: Org, app: string, { tools = false } = {}): string {
  const had = org.owned.get(app), counts = (name: string): boolean => isApp(name) || (tools && isTool(name))
  if (had && !counts(app)) throw new No(404, `${app} is no app. It is ${isTool(app) ? 'one of our own tools' : app.startsWith('team-') ? 'the wiki of a team' : 'one of our own repositories'}`, '/no/not-found/', { hint: isTool(app) ? `Its versions: pave release list ${app}` : `It is here: ${onGitHub(org.owned, app)}` })
  if (had?.retired) throw notThere(`${app} was retired on ${had.retired}. Its name is never given again`)
  if (had && !had.team) throw notThere(`company-org has more than one line for ${app}. Until only one is left, nobody can say whose it is, and nothing of it changes`)
  if (had) return had.team
  const close = meant(app, [...org.owned.keys()].filter(counts))
  throw notThere(`There is no app called ${app}.${close ? ` Did you mean ${close}?` : ''}`)
}
const nameOfTeam = (org: Org, name: unknown): string => { if (typeof name !== 'string' || !org.teams.has(name)) throw notThere(`There is no team called ${name}. There is ${list([...org.teams.keys()])}`); return name }

/** Only an engineer or an approver of the team, and whoever is on call where that is said. */
export function mine({ org, who }: Call, team: string, what: string, also: { onCall?: boolean; security?: boolean } = {}): void {
  if (worksFor(who, team) || (also.onCall && who.onCall) || (also.security && who.security)) return
  const names = approversOf(org, team).map(firstName)
  throw notYou(`${what} belongs to ${called(team)}. An engineer or an approver of that team can do it${also.onCall ? ', or whoever is on call' : ''}`, { owner: team, ...(names.length ? { ask: list(names, 'or') } : {}) })
}
/** What changes production wants the second factor once more, after the ask: the first try with this key is noted, and the same ask counts with a younger sign-in. */
export async function again({ pave, who, key, request, signedInAt, plan }: Call, because = 'This changes production'): Promise<void> {
  if (plan) return
  const source = `asked:${who.name}:${key}`, [first] = await pave.records.sql<{ mark: string; at: Date }[]>`select mark, at from seen where source = ${source}`
  if (first && first.mark !== request) throw new OtherAsk('This key was used for another ask. Take a new one')
  if (first && signedInAt + 1000 > first.at.getTime()) return                                  // the sign-in counts whole seconds
  if (!first) await pave.records.sql`insert into seen (source, mark, at) values (${source}, ${request}, ${new Date(Date.now())}) on conflict (source) do nothing`
  throw new No(401, `${because}. Show your second factor once more, then it happens`, '/no/sign-in-again/', { again: true })
}

type About = Omit<NewAsk, 'caller' | 'key' | 'person'> & {
  would: string[]; usually: string; yes?: boolean; more?: object; done?: string; notYet?: string
}
/** Writes the ask down, begins, and says what it waits for. */
export async function begin(call: Call, { would, usually, yes, more, done, notYet, ...ask }: About): Promise<Answer> {
  const { pave, who, key, request } = call, answer = { usually, yes, more, done, notYet }
  if (call.plan) return { body: { would } }
  const { record, joined } = await pave.records.begin({ ...ask, person: who.name, caller: `person:${who.name}`, key, request, answer })
  return answered(pave, record, answer, joined)
}
/** The same key again is the same ask, also when the first answer got lost. So nothing is checked again: what was right then is under way by now. */
export const once = (handle: (call: Call) => Promise<Answer>) => async (call: Call): Promise<Answer> => {
  const had = call.plan ? undefined : await call.pave.records.known({ caller: `person:${call.who.name}`, key: call.key })
  if (!had) return handle(call)
  if (had.request !== call.request) throw new OtherAsk('This key was used for another ask. Take a new one')
  return answered(call.pave, had.record, had.answer ?? {}, true)
}
export async function answered(pave: Pave, record: string, { usually, yes, more, done, notYet }: Record<string, any>, joined: boolean): Promise<Answer> {
  await Promise.race([pave.steps.go(record), new Promise(later => setTimeout(later, 4_000).unref())])
  const row = (await pave.records.row(record))!, waits = await pave.steps.waitsFor(record)
  const page = yes && row.state === 'open' ? pave.yesPage(record) : pave.page(record)
  if (row.state === 'refused' || row.state === 'failed') throw new No(422, String((await pave.records.entries(record)).at(-1)?.data.text ?? 'It did not work'), pave.page(record), { record })
  if (waits?.failing) throw new No(503, `${waits.says?.replace(/\. It is not you$/, '')}. It is not you`, '/no/our-turn/', { ...(done ? { done } : {}), ...(notYet ? { notYet } : {}), record })
  return { status: 202, body: { record, page, waitsFor: waits?.for ?? '', usually, ...(joined ? { message: row.state === 'open' ? `${record} goes on by itself.${waits?.for ? ` Waiting for ${waits.for}.` : ''} It is not you` : `${record} has its end: ${row.state}` } : {}), ...more } }
}
/** What somebody gives as the reason stands in the record, and nowhere else. */
const why = (body: any): string | undefined => (body.reason === undefined ? undefined : sentence(body.reason, 'why'))
const steps = (...names: string[]) => (input: Record<string, any> = {}): Plan => names.map(name => ({ name, input }))

async function createApp(call: Call): Promise<Answer> {
  const { pave, org } = call, app = newApp(call.body), team = nameOfTeam(org, app.team)
  mine(call, team, `A new app of ${called(team)}`)
  const [open] = await pave.records.sql<{ record: string; person: string; data: object }[]>`select r.record, r.person, e.data - 'reason' as data from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'create' and r.app = ${app.name} and r.state = 'open'`
  if (open && sorted(open.data) !== sorted(app)) throw new No(409, `${app.name} is on its way already, with other answers: ${open.record}`, '/no/already-under-way/', { owner: called(open.person), record: open.record })
  const { pounds, keeps } = open ? { pounds: 0, keeps: {} } : await mayCreate(pave, org, app), [address] = pave.opensAt({ app: app.name, environment: 'development', components: { [app.type]: { type: app.type } } })      // the starter code names its one component after its type
  return begin(call, {
    ask: 'create', app: app.name, team, what: app, reason: why(call.body) ?? app.purpose, steps: steps('owner-line', 'repository', 'first-files', 'first-version')(app), usually: '10 minutes', done: 'name, budget', notYet: 'the repository',
    would: [`repository pavedroads/${newRepository(app)}`, `owner ${team} (approvers: ${list(approversOf(org, team).map(firstName))})`, `starter code in ${app.language === 'node' ? 'Node' : 'Java'}, with ${startsWith(app.type, keeps)}`, app.type === 'job' ? 'runs twice for each new version, to see that a second run does no harm, and then by its clock' : address ? `runs at ${address}` : 'runs in development. It has no address, because it answers no calls', costLine(pounds)],
    more: address ? { address } : {},
    // Two teams can take the same name in the same second. With this lock one after the other looks once more, while the ask is written, and only the first one is.
    also: async (sql, record) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${`the name ${app.name}`}, 2))`
      const [first] = await sql<{ record: string; person: string; team: string }[]>`select record, person, team from records where ask = 'create' and app = ${app.name} and state = 'open' and record <> ${record} limit 1`
      if (first) throw new No(409, `${app.name} belongs to ${called(first.team)} since a moment ago: ${first.record}. Take another name`, '/no/name-is-taken/', { owner: called(first.person), record: first.record })
    },
  })
}

/** pause, resume, start, stop: one person, at once. */
const orderCall = (what: 'pause' | 'resume' | 'start' | 'stop') => async (call: Call): Promise<Answer> => {
  const { pave, org, body, who } = call, [app = ''] = call.params, team = teamOf(org, app), environment = String(body.environment ?? 'production')
  if (!['development', 'staging', 'production'].includes(environment)) throw wrong(`There is no environment ${environment}`)
  const stops = what === 'pause' || what === 'stop', part: string | undefined = body.component === undefined ? undefined : String(body.component)
  mine(call, team, app, { onCall: true, security: true })
  const { stand, cell } = await target(pave, app, environment, part), reason = body.reason === undefined && !stops ? undefined : sentence(body.reason, 'why')
  // Security stops every app and lets it go on. What stands still for nobody is started by the team, or by whoever is on call.
  const stopped = [...stand.wish.paused, ...stand.state?.paused ?? []].some(one => !part || one === '*' || one === part)
  if (what === 'start' && !stopped) mine(call, team, app, { onCall: true })
  if (environment === 'production') await again(call)
  const thing = part ? `${app}/${part}` : app, isJob = !!part && stand.wish.release.parts[part]?.kind === 'job'
  if (what === 'start' && isJob && !stand.wish.paused.includes(part!) && !stand.state?.paused.includes(part!)) {
    const last = stand.state?.runs[part!], extra = environment === 'production' && !await missed(pave, app, environment, part!, cell?.components[part!]?.schedule)
    if (last?.once) throw new No(409, `${thing} runs by hand already`, '/no/already-under-way/')
    const waits = somebodyElse(org, team, who.name), input = { do: 'run', environment, part, ...(extra ? { waits } : {}), kind: 'run' }
    return begin(call, { ask: 'start', app, team, reason, what: { part, environment }, steps: steps(...(extra ? ['yes'] : []), 'order', 'heard')(input), usually: '3 minutes', yes: extra, would: [`one run of ${thing} in ${environment}`, ...(extra ? [`needs ${waits}`] : [])] })
  }
  if (!stops) await mayStart(pave, app, environment, cell, part, who.security)
  const already = stand.state?.paused.includes(part ?? '*')
  if (stops && already) throw new No(409, `${thing} is stopped already`, '/no/already-under-way/')
  if (!stops && !stand.state?.paused.length && !stand.wish.paused.length) throw new No(409, `${thing} is not stopped`, '/no/already-under-way/')
  const input = { do: stops ? 'pause' : 'resume', environment, ...(part ? { part } : {}) }
  // The same order again is the same ask only while nothing came between. Else a second stop would join the first one, which is done, and stop nothing.
  const [between] = await pave.records.sql<{ record: string }[]>`select record from records where app = ${app} and ask = ${stops ? 'resume' : 'pause'} and state = 'open' order by asked_at desc, record desc limit 1`
  return begin(call, {
    ask: stops ? 'pause' : 'resume', app, team, reason, what: { part, environment, ...(between ? { after: between.record } : {}), ...(stops && who.security ? { security: true } : {}) }, steps: steps('order', 'heard', 'tell', 'paused-line')(input), usually: '1 minute',
    done: 'your ask is written down', notYet: 'the order', would: [`${thing} ${stops ? 'stops' : 'goes on'} in ${environment}, and its data stays`, ...(stops ? ['it stays stopped, also in a new version'] : [])],
  })
}

/** Somebody stopped the whole app, and now somebody types start, because that sounds like the way back. */
async function meantResume({ pave, body, params: [app = ''] }: Call): Promise<No | undefined> {
  const { environment = 'production', component } = body ?? {}
  if (component !== undefined || !['development', 'staging', 'production'].includes(environment)) return undefined
  const stand = await pave.maps.read(app, environment).catch(() => undefined)
  if (![...stand?.wish.paused ?? [], ...stand?.state?.paused ?? []].includes('*')) return undefined
  return wrong(`${app} is stopped, and the word that lets it go on is resume. With start one job runs by hand`, '/no/not-a-word/', { fix: `pave app resume ${app}${environment === 'production' ? '' : ` --env ${environment}`}` })
}

async function rollback(call: Call): Promise<Answer> {
  const { pave, org, body } = call, [app = ''] = call.params, team = teamOf(org, app, { tools: true })
  mine(call, team, app, { onCall: true })
  // What others installed can't be taken away from them. They name the version before again, and Pave has nothing to do.
  if (isTool(app)) throw limit(`What came out of ${app} stays, and Pave runs none of it`, '/no/too-old-to-go-back-to/', { fix: 'name the version before again where you use it. A newer version mends it', owner: team })
  const reason = sentence(body.reason, 'why, such as INC-209'), { stand } = await target(pave, app, 'production'), { from, to } = await whereBack(pave, app, stand, body.version)
  await again(call)
  const input = { do: 'rollback', environment: 'production', from, to: { version: to.version, image: to.image, record: to.record } }
  return begin(call, {
    ask: 'rollback', app, team, reason, what: { from, to: to.version }, steps: steps('order', 'calls-back', 'tell', 'git-back', 'pages')(input), usually: 'under 5 minutes', more: { from, to: to.version }, done: 'your ask is written down', notYet: 'the calls',
    would: [`every call of ${app} goes from ${from} back to ${to.version}`, 'the database stays as it is'],
  })
}

async function promote(call: Call): Promise<Answer> {
  const { pave, org, who } = call, app = String(call.body.app ?? ''), team = teamOf(org, app, { tools: true })
  mine(call, team, app)
  if (isTool(app)) return begin(call, { reason: why(call.body), ...await newVersion(pave, org, app, who.name) })
  const [open] = await pave.records.sql<{ record: string; person: string }[]>`select record, person from records where ask = 'release' and app = ${app} and state = 'open'`, state = (await pave.maps.read(app, 'production'))?.state
  let never: string | undefined
  if (open) {
    const [newest] = await versions(pave, app), had = await pave.records.known({ record: open.record })
    if (had?.answer?.more?.version === newest?.version && !call.plan) return answered(pave, open.record, had!.answer!, true)
    // A first version that never came up had no customer. The next one takes its place.
    if (state?.step !== 'closed' || !state.ill || !newest || had?.answer?.more?.version === newest.version) throw new No(409, `${open.record} is on its way already. The next release waits for it`, '/no/already-under-way/', { owner: called(open.person) })
    never = had?.answer?.more?.version
  }
  const one = await candidate(pave, org, app, call.plan), waits = isPractice(app) ? 'the check of pave-approval' : toGoLive(org, team), plan = planOf(org, app, team, who.name, one), left = await budgetLeft(pave, app, one.live)
  if (never && !call.plan) await pave.records.end(open!.record, 'taken-back', who.name, { text: `${never} never came up in production, and no customer had it. ${one.version} takes its place` })
  return begin(call, {
    ask: 'release', app, team, reason: why(call.body), what: { version: one.version, image: one.image, commit: one.commit, wrote: one.people, read: one.read }, yes: true, usually: one.live && state?.step !== 'closed' ? '53 minutes after the yes' : '15 minutes after the yes', would: [...plan, ...(left ? [left] : [])],
    steps: steps('look-once-more', 'freeze', 'production', 'publish', 'calls', 'latest', 'tell')({ again: one.again, image: one.image, version: one.version, commit: one.commit, build: one.build, draft: one.draft.id, changes: one.changes, money: one.money, people: one.people, ready: one.ready, waits }),
    more: { version: one.version, changes: [...one.changes, one.money, ...(one.people.length ? [`written by ${list(one.people.map(name => short(org, name)))}`] : []), ...(left ? [left] : [])], asked: whoIsAsked(org, team, who.name) },
  })
}

async function goOn(call: Call): Promise<Answer> {
  const { pave, org, who } = call, [app = ''] = call.params, team = teamOf(org, app)
  mine(call, team, app)
  const { stand } = await target(pave, app, 'production')
  if (!['ten', 'fifty'].includes(stand.state?.step ?? '')) throw limit(`No release of ${app} waits for calls`, '/no/not-found/')
  const waits = whoSaysYes(org, team, who.name)
  return begin(call, { ask: 'go-on', app, team, reason: why(call.body), what: { version: stand.state!.next?.version }, steps: steps('yes', 'order', 'heard')({ do: 'go-on', environment: 'production', waits, kind: 'go-on' }), usually: 'as long as the yes takes', yes: true, would: [`${stand.state!.next?.version} goes on with few calls`, `needs ${waits}`] })
}

async function retire(call: Call): Promise<Answer> {
  const { pave, org, who } = call, [app = ''] = call.params, team = teamOf(org, app)
  mine(call, team, app)
  // Two people, one of them an approver (`lost` in security-guardrails/approval/judge.ts): when an approver asks, anybody who works on the code may be the other one.
  const lost = await wouldBeLost(pave, app), callers = await stillCalled(pave, app), practice = isPractice(app)
  const waits = practice ? 'the check of pave-approval' : approversOf(org, team).includes(who.name) ? somebodyElse(org, team, who.name) : whoSaysYes(org, team, who.name)
  if (callers.length) throw limit(`Not yet: ${list(callers)} still ${callers.length > 1 ? 'call' : 'calls'} it. Remove that line, then ask again. It needs ${waits}. ${lost.filter(line => line.startsWith('the data')).map(line => line.replace(/^the data in \S+/, 'The data')).join('. ') || 'It keeps no data'}`, '/no/still-called/', { ask: list(callers) })
  return begin(call, { ask: 'retire', app, team, reason: why(call.body), what: {}, steps: steps(...(practice ? [] : ['yes']), 'close', 'cells-out', 'retired-line')({ waits, kind: 'retire', text: lost.join('. ') }), usually: '10 minutes after the yes', yes: !practice, would: [...lost, ...(practice ? [] : [`needs ${waits}`])], more: { lost } })
}

async function move(call: Call): Promise<Answer> {
  const { org } = call, [app = ''] = call.params, from = teamOf(org, app), to = nameOfTeam(org, call.body.team)
  mine(call, from, app)
  if (to === from) throw wrong(`${app} belongs to ${called(to)} already`)
  const waits = `a yes from an approver of ${called(from)} and one of ${called(to)}`
  return begin(call, { ask: 'move', app, team: from, reason: why(call.body), what: { from, to }, steps: steps('move')({ from, to, waits }), usually: 'as long as the two yeses take', yes: true, would: [`${app} goes from ${called(from)} to ${called(to)}`, 'rights, alarms and costs follow', `needs ${waits}`] })
}

async function partner(call: Call): Promise<Answer> {
  const { pave, org } = call, ask = readPartner(call.body), team = teamOf(org, ask.app)
  mine(call, team, ask.app)
  const text = (await pave.guardrails()).files.get(`partners/${ask.partner}.yaml`), there = text === undefined ? undefined : parse(text), open = there?.openTo?.[ask.app]
  if (!there && (!ask.purpose || !ask.addresses)) throw wrong(`${ask.partner} is new. Say what it does for us, and its address in each environment`, '/paths/connect-a-partner/')
  // The same way once more would cost Security a look and change nothing. Other data, an address, a way back or another last day is something new, and near its end the same ask lets it last longer.
  const same = open && open.ends > dayIn(BEFORE.partner) && sorted([...open.sends].sort()) === sorted([...ask.sends].sort()) && (call.body.ends === undefined || open.ends === ask.ends) && !ask.addresses && (!ask.answers || there.calls?.includes(ask.app))
  if (same) throw new No(409, `${ask.app} may call ${ask.partner} already, with ${list(ask.sends)}, until ${open.ends}: ${open.record}. Ask once more for other data, or in the last ${BEFORE.partner} days to let it last longer`, '/no/already-under-way/')
  const waits = 'a yes from Security'
  return begin(call, { prefix: 'P', ask: 'partner', app: ask.app, team, reason: why(call.body), what: ask, steps: steps('partner')({ ...ask, waits }), usually: '1 working day', yes: true, would: [`${ask.app} may call ${ask.partner} until ${ask.ends}`, `${list(ask.sends)} ${ask.sends.length > 1 ? 'leave' : 'leaves'} us`, ...(ask.answers ? [`${ask.partner} may call ${ask.app} back, each time with a signed call`] : []), `needs ${waits}`] })
}
async function exception(call: Call): Promise<Answer> {
  const { org } = call, ask = readException(call.body), team = teamOf(org, ask.app), waits = 'a yes from Security'
  mine(call, team, ask.app)
  return begin(call, { prefix: 'E', ask: 'exception', app: ask.app, team, reason: ask.reason, what: ask, steps: steps('exception', ...(ask.rule === 'SEC-04' ? ['look-again'] : []))({ ...ask, waits }), usually: '1 working day', yes: true, would: [`${ask.rule} waits for ${ask.app} until ${ask.ends}`, `needs ${waits}`] })
}
async function team(call: Call): Promise<Answer> {
  const { org, who } = call, ask = readTeam(org, call.body, who.name), waits = 'a yes from Security', invented = !!org.people.get(who.name)?.invented
  return begin(call, { ask: 'team', team: ask.name, reason: why(call.body), what: ask, steps: steps('team')({ ...ask, waits, invented }), usually: '1 working day', yes: true, would: [`the team ${ask.name}, with ${list(Object.keys(ask.members).map(called))}`, `a wiki at team-${ask.name}`, `a budget of ${ask.budget}`, `needs ${waits}`] })
}
/** Ends a team that owns nothing any more. Its name is never given again, so the line of its wiki stays. */
async function endTeam(call: Call): Promise<Answer> {
  const { org } = call, team = nameOfTeam(org, call.params[0]), wiki = `team-${team}`
  mine(call, team, called(team))
  if (['platform', 'security'].includes(team)) throw limit(`${called(team)} can't end. Without it nobody could say yes any more`, '/no/not-your-role/')
  const owns = [...org.owned].filter(([name, line]) => line.team === team && !line.retired && name !== wiki).map(([name]) => name), other = [...org.teams.values()]
  const buddies = other.filter(one => one.buddy === team).map(one => one.name), alone = Object.keys(org.teams.get(team)!.members).filter(name => org.accounts.has(name) && !other.some(one => one.name !== team && one.members[name]))
  if (owns.length) throw limit(`Not yet: ${called(team)} still owns ${list(owns)}. Give ${owns.length > 1 ? 'them' : 'it'} to another team first`, '/no/still-called/', { fix: owns.some(isApp) ? `pave app move ${owns.find(isApp)} --team ${org.teams.get(team)!.buddy ?? 'platform'}` : `change the line of ${owns[0]} in repositories.yaml of company-org` })
  if (buddies.length) throw limit(`Not yet: ${list(buddies.map(called))} ${buddies.length > 1 ? 'have' : 'has'} ${called(team)} as the buddy. Write another one into the file of that team first`, '/no/still-called/')
  if (alone.length) throw limit(`Not yet: ${list(alone.map(name => short(org, name)))} would be in no team. Say first where they go`, '/no/still-called/')
  return begin(call, { ask: 'end-team', team, reason: why(call.body), what: {}, steps: steps('end-team')({ waits: 'a yes from Security' }), usually: '1 working day', yes: true, would: ['the team ends, and its wiki can only be read', 'needs a yes from Security'] })
}
async function people(call: Call): Promise<Answer> {
  const { pave, org, who } = call, team = nameOfTeam(org, call.params[0]), ask = readMember(org, team, call.body), self = ask.person === who.name
  if (!(self && ask.away !== undefined && ask.role === undefined)) mine(call, team, called(team))
  // A new approver can put things live, so this ask is not for everybody who writes code.
  if (ask.role && !ask.to && !approves(who, team)) throw notYou(`Somebody new, or another role, is for an approver of ${called(team)} to ask for, and Security decides`, { owner: team, ask: list(approversOf(org, team).map(firstName), 'or') })
  const number = ask.role && !ask.to ? await numberFor(pave, org, ask.person, who.name) : undefined
  if (number) ask.number = number
  // As `teamFile` in security-guardrails/approval/table.ts has it: a new account and another role are for Security alone, everything else for the team.
  const waits = self && ask.away !== undefined ? 'the check of pave-approval' : ask.to ? `a yes from an approver of ${called(team)} and one of ${called(ask.to)}` : ask.role ? 'a yes from Security' : whoSaysYes(org, team, who.name)
  const what = ask.leaves ? 'leaves us, and' : ask.to ? `goes to ${called(ask.to)} from` : ask.away ? `is away until ${ask.away} in` : ask.role ? `becomes ${ask.role} in` : 'is back in'
  return begin(call, { ask: 'person', team, reason: why(call.body), what: ask, steps: steps('person')({ ...ask, waits }), usually: 'as long as the yes takes', yes: true, would: [`${called(ask.person)} ${what} ${called(team)}`, ...(number ? [`the account ${ask.person} has the number ${number} at GitHub, and only this one can sign in`] : []), `needs ${waits}`] })
}

async function secret(call: Call): Promise<Answer> {
  const { pave, org, who, plan } = call, app = String(call.body.app ?? ''), team = teamOf(org, app)
  mine(call, team, app)
  const file = await pave.appFile(app, 'main')
  if (!file) throw notThere(`${app} has no app.yaml on main yet`)
  const ask = readSecret(app, file, call.body, plan), seal = sealOf(ask.sealed), live = ask.environment === 'production', waits = somebodyElse(org, team, who.name), thing = `${ask.component}/${ask.name}`
  if (live) mustAnswer(pave, app)
  const { sealed, ...open } = ask, what = { ...open, sealed: seal }
  const text = `${called(who.name)} sets ${ask.name} of ${app}/${ask.component} in ${ask.environment}. The number of the seal is ${numberOf(seal)}`
  return begin(call, {
    ask: 'secret', app, team, reason: why(call.body), what, steps: steps(...(live ? ['yes'] : []), 'letter')({ environment: ask.environment, waits, kind: 'secret', text }),
    // The sealed text never goes into the record. It lies in the box, and is gone once the letterbox took it.
    also: (sql, record) => sql`insert into letters ${sql({ record, environment: ask.environment, app, component: ask.component, name: ask.name, sealed, digest: seal })}`,
    usually: live ? 'as long as the yes takes' : '1 minute', yes: live, more: { seal: numberOf(seal) }, would: [`${thing} gets a new value in ${ask.environment}`, ...(ask.sealed ? [`the number of the seal is ${numberOf(seal)}`] : []), ...(live ? [`needs ${waits}`] : [])],
  })
}

/** What only `pave-approval` may ask and say. */
async function asks({ pave }: Call): Promise<Answer> {
  void pave.heard('approval')
  const rows = await pave.records.sql<any[]>`select r.record, r.app, r.team, r.person, r.reason, s.input from records r join steps s using (record) where r.state = 'open' and s.name = 'yes' and s.state in ('waiting', 'running') order by r.asked_at`
  const seals = await pave.records.sql<{ record: string; digest: string; component: string; name: string; environment: string }[]>`select record, digest, component, name, environment from letters where taken_at is null`
  return { body: [...rows.map(({ input, ...row }) => {
    const seal = seals.find(one => one.record === row.record)
    return { record: row.record, kind: input.kind, app: row.app, team: row.team, person: row.person, text: input.text ?? `${called(row.person)} asks for ${input.kind} of ${row.app}${input.part ? `/${input.part}` : ''}${row.reason ? `: ${row.reason}` : ''}`, ...(seal ? { environment: seal.environment, secret: `${seal.component}/${seal.name}`, sealed: seal.digest } : {}), ...(input.kind === 'look' ? { environment: input.environment, minutes: input.minutes } : {}) }
  }), ...await versionAsks(pave)] }
}
async function recordsSince({ pave, query }: Call): Promise<Answer> {
  const since = new Date(query.get('since') ?? 0)
  if (Number.isNaN(since.getTime())) throw wrong('since is a time, such as 2026-12-25T03:00:00Z')
  const rows = await pave.records.sql<{ record: string }[]>`select record from records where asked_at >= ${since} or ended_at >= ${since} order by asked_at limit 500`
  return { body: await Promise.all(rows.map(async ({ record }) => { const { entries, ...rest } = (await pave.records.read(record))!; return { ...rest, last: entries.at(-1)?.digest } })) }
}
async function approvalAnswers({ pave, body }: Call): Promise<Answer> {
  const row = await pave.records.row(String(body.record ?? ''))
  if (!row) throw notThere(`There is no record ${body.record}`)
  if (!['yes', 'no'].includes(body.answer)) throw wrong('answer is yes or no')
  const by: string[] = [body.by].flat().map(String), what = body.answer === 'yes' ? 'agreed' : by.every(who => who === row.person) ? 'took-back' : 'said-no'
  // The approval machine sends a yes until it hears from us, so the same one can come several times, also at the same moment.
  // Nobody else has to agree to a look outside production, and then the approval machine names nobody.
  if (!by.length && body.answer === 'yes') await pave.records.once(row.record, 'pave-approval', 'let-through', { says: 'nobody else has to agree here', ...(body.permit ? { permit: body.permit } : {}) })
  for (const who of by) await pave.records.once(row.record, who, what, { ...(body.note ? { note: body.note } : {}), ...(body.reason ? { reason: body.reason } : {}), ...(body.commit ? { commit: body.commit } : {}), ...(body.permit ? { permit: body.permit } : {}) })
  void pave.steps.go(row.record, true)
  return { body: { record: row.record, state: row.state } }
}
/** A signed paper for the sign-in. Pave carries it and can't read more into it than what stands there. The same paper once more is no second order: whoever sends it hears how it went. */
async function orders(call: Call): Promise<Answer> {
  const { pave, body } = call
  if (typeof body.paper !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(body.paper)) throw wrong('A paper is one signed line')
  const ours = await hurry(call, notMe)                                                          // not for the sign-in, but for Pave itself
  if (ours) return ours
  const id = createHash('sha256').update(body.paper).digest('hex').slice(0, 32)
  await pave.records.sql`insert into seen (source, mark, at) values (${`paper:${id}`}, ${body.paper}, ${new Date(Date.now())}) on conflict (source) do nothing`
  // Most are done within a second, by us or by the loop. When the sign-in is away or slow, nobody waits here for it: the loop goes on.
  let away = false, how = await went(pave, id)
  void carry(pave).catch(() => { away = true })
  for (const end = Date.now() + 3_000; how.state === 'waits' && !away && Date.now() < end; how = await went(pave, id)) await new Promise(done => setTimeout(done, 100))
  return { status: 202, body: { paper: id, ...how } }
}

async function yes(call: Call): Promise<Answer> {
  const row = await call.pave.records.row(call.params[0]!)
  if (!row) throw notThere(`There is no record ${call.params[0]}`)
  if (row.state !== 'open') throw new No(409, `${row.record} has ended: ${row.state}`, '/no/already-under-way/')
  // A release takes the yes of whoever asked, when they are an approver: somebody else has read each change by then. Everything else needs a second person.
  if (row.person === call.who.name && !(row.ask === 'release' && approversOf(call.org, row.team ?? '').includes(call.who.name))) throw notYou('You asked for this. Somebody else has to agree')
  // What an agent wrote is read on the approval page, like any other change. An agent goes on when a second person types the same command: that page knows nothing about it.
  if (row.ask === 'agent-task') return { body: { page: await pageOfTask(call.pave, row, await call.pave.records.entries(row.record)) } }
  return { body: { page: row.ask.startsWith('agent-') ? call.pave.page(row.record) : call.pave.yesPage(row.record) } }
}
/** Whoever asked does not want it any more. It ends at once, unless somebody agreed already: then it is on its way. */
async function takeBack(call: Call): Promise<Answer> {
  const { pave, org, who, plan } = call, record = call.params[0]!, row = await pave.records.row(record)
  if (!row) throw notThere(`There is no record ${record}`)
  if (row.person !== who.name) throw new No(403, `${short(org, row.person)} asked for this, so only ${short(org, row.person)} can take it back`, '/no/not-your-role/', { ask: short(org, row.person) })
  if (row.state !== 'open') throw new No(409, `${record} has ended. There is nothing to take back`, '/no/already-under-way/')
  if (await agreed(pave, record) || !BEFORE_THE_YES.includes((await pave.steps.waitsFor(record))?.step ?? '')) throw new No(409, `${record} is on its way already, so it can't be taken back`, '/no/already-under-way/')
  if (plan) return { body: { would: ['the ask ends, nobody has to answer it any more'] } }
  if (!(await pave.records.entries(record)).some(entry => entry.what === 'took-back')) await pave.records.say(record, who.name, 'took-back', {})
  void pave.steps.go(record, true)
  return { status: 202, body: { record, page: pave.page(record), waitsFor: 'nobody', usually: 'at once' } }
}
/** Steps in which nothing has happened yet, because somebody has to agree first. */
const BEFORE_THE_YES = ['yes', 'look-once-more', 'freeze', 'production', 'partner', 'exception', 'team', 'person', 'end-team', 'move', 'hold-draft', 'signed-build', 'compare', 'looked-at', 'yes-to-version']
/** "That was not me": what waits is refused at once, and a release of theirs goes back. */
async function notMe(call: Call, { told = false, rehearsal = false } = {}): Promise<Answer> {
  const { pave, org, who } = call, record = call.params[0]!, row = await pave.records.row(record), entries = await pave.records.entries(record)
  if (!row) throw notThere(`There is no record ${record}`)
  if (row.person !== who.name && !entries.some(entry => entry.who === who.name)) throw notYou(`You do not stand in ${record}`)
  if (call.plan) return { body: { would: [row.state === 'open' ? `${record} is refused` : `${record} has ended, and Security hears`] } }
  if (!entries.some(entry => entry.what === 'not-me' && entry.who === who.name)) await pave.records.say(record, who.name, 'not-me', {})
  const image = entries.find(entry => entry.data.image)?.data.image as string | undefined, stand = row.app && row.ask === 'release' ? await pave.maps.read(row.app, 'production') : undefined
  let back: string | undefined
  if (stand && image && (stand.state?.main?.image === image || stand.state?.next?.image === image)) {
    const { from, to } = await whereBack(pave, row.app!, stand).catch(() => ({ from: '', to: undefined }))
    if (to) {
      back = (await pave.records.begin({ ask: 'rollback', app: row.app!, team: row.team ?? undefined, person: who.name, what: { from, to: to.version, because: record }, caller: 'not-me', key: record, steps: steps('order', 'calls-back', 'tell', 'git-back', 'pages')({ do: 'rollback', environment: 'production', from, to: { version: to.version, image: to.image, record: to.record } }) })).record
      void pave.steps.go(back)
    }
  }
  const block = image && !rehearsal ? (await pave.records.begin({ ask: 'block', app: row.app ?? undefined, team: 'security', person: who.name, what: { image, because: record }, caller: 'not-me', key: `block ${record}`, steps: steps('block')({ image }) })).record : undefined
  if (block) void pave.steps.go(block)
  await pave.records.sql`insert into seen (source, mark, at) values (${`sign-out:${who.name}`}, ${record}, ${new Date(Date.now())}) on conflict (source) do update set mark = excluded.mark, at = excluded.at`
  if (!told) await alarm(pave, `Somebody says ${record} was not them`, 'security', { soon: true, page: pave.page(record) })
  void pave.steps.go(record, true)
  return { status: 202, body: { record, page: pave.page(record), waitsFor: 'Security', usually: 'at once', ...(back ? { back } : {}), ...(block ? { block } : {}), asked: Object.keys(org.teams.get('security')?.members ?? {}).map(firstName) } }
}

/** A letterbox comes with the account that may write its shelf: write-staging (`openbao/` in `platform-clusters`). */
const box = (caller: any): string => {
  const environment = /^write-(development|staging|production)$/.exec(caller.name)?.[1], cluster = environment === 'production' ? 'production' : 'nonprod'
  if (!environment || caller.namespace !== 'openbao' || caller.cluster !== cluster) throw notYou('Only a letterbox in its own cluster asks for letters')
  return environment
}

export const routes: Route[] = [
  ['POST', path('/v1/apps'), 'person', once(createApp)],
  ['POST', path('/v1/apps/{app}/pause'), 'person', once(orderCall('pause'))], ['POST', path('/v1/apps/{app}/resume'), 'person', once(orderCall('resume'))],
  ['POST', path('/v1/apps/{app}/start'), 'person', once(orderCall('start')), meantResume], ['POST', path('/v1/apps/{app}/stop'), 'person', once(orderCall('stop'))],
  ['POST', path('/v1/apps/{app}/rollback'), 'person', once(rollback)], ['POST', path('/v1/releases'), 'person', once(promote)],
  ['POST', path('/v1/apps/{app}/go-on'), 'person', once(goOn)], ['POST', path('/v1/apps/{app}/retire'), 'person', once(retire)], ['POST', path('/v1/apps/{app}/move'), 'person', once(move)],
  ['POST', path('/v1/partners'), 'person', once(partner)], ['POST', path('/v1/exceptions'), 'person', once(exception)], ['POST', path('/v1/teams'), 'person', once(team)], ['POST', path('/v1/teams/{team}/people'), 'person', once(people)], ['POST', path('/v1/teams/{team}/retire'), 'person', once(endTeam)],
  ['POST', path('/v1/secrets'), 'person', once(secret)],
  ['POST', path('/v1/access'), 'person', once(access)], ['GET', path('/v1/access/{record}'), 'person', look], ['POST', path('/v1/access/{record}/words'), 'person', word], ['GET', path('/v1/looks'), 'letterbox', looks], ['POST', path('/v1/looks/{record}'), 'letterbox', answerLook],
  ['POST', path('/v1/records/{record}/yes'), 'person', yes], ['POST', path('/v1/records/{record}/not-me'), 'person', call => notMe(call)], ['POST', path('/v1/records/{record}/take-back'), 'person', takeBack],
  ['GET', path('/v1/approval/asks'), 'approval', asks], ['GET', path('/v1/approval/records'), 'approval', recordsSince], ['POST', path('/v1/approval/answers'), 'approval', approvalAnswers], ['POST', path('/v1/approval/orders'), 'approval', orders],
  ['GET', path('/v1/letters'), 'letterbox', async ({ pave }, caller) => ({ body: await letters(pave, box(caller)) })],
  ['POST', path('/v1/letters/{record}'), 'letterbox', async ({ pave, body, params }, caller) => { await answerLetter(pave, params[0]!, box(caller), body); return { body: { record: params[0] } } }],
]
