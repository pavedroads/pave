// Asks that change one of our own files: a partner, an exception, a team, its people, the owner of an app, and its end.
// Each is a pull request that Pave opens for whoever asked. `pave-approval` knows who has to agree.
import { Document, parseDocument, stringify } from 'yaml'
import { bring, type Change } from './changes.ts'
import { listOf, withLine, withNews } from './apps.ts'
import { request } from './halt.ts'
import { late } from './image.ts'
import { limit, notThere, wrong } from './no.ts'
import { orderId } from './orders.ts'
import { PLACES, cellPath, type Pave } from './pave.ts'
import { findingsOf } from './porthos.ts'
import { called, list, type Org } from './rights.ts'
import { End, type Handler, type Job } from './steps.ts'
import { calls, tooPrivate } from './words.ts'

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, PERSON = /^[a-z0-9]+(-[a-z0-9]+)*$/, HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, DAY = /^\d{4}-\d{2}-\d{2}$/
export const dayIn = (days: number): string => new Date(Date.now() + days * 24 * 3600_000).toISOString().slice(0, 10)
/** Letters that nobody sees, and that steer a terminal or turn a line around. With them somebody could say yes to other words than those that stand there. */
const UNSEEN = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u
const real = (day: string): boolean => DAY.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().startsWith(day)
/** A typed sentence that goes into a file or a record. What looks private is refused, and written nowhere. */
export function sentence(value: unknown, what: string, most = 200): string {
  if (typeof value !== 'string' || value.trim() === '') throw wrong(`Say ${what}, in one sentence`)
  if (value.length > most || /[\n\r]/.test(value)) throw wrong(`Say ${what} in one line, with at most ${most} letters`)
  if (UNSEEN.test(value)) throw wrong(`Say ${what} without letters that nobody can see`)
  const found = tooPrivate(value)
  if (found) throw wrong(found, '/no/something-private/')
  if (calls(value)) throw wrong('Write the name without @. GitHub would call that person')
  return value.trim()
}
const named = (value: unknown, what: string, form = NAME): string => { if (typeof value !== 'string' || !form.test(value) || value.length > 39) throw wrong(`${what} is a name with small letters, digits and hyphens`); return value }
const endsBy = (value: unknown, most: number, what: string): string => {
  const ends = value === undefined ? dayIn(most) : String(value)
  if (!real(ends)) throw wrong('The last day looks like 2027-01-20')
  if (ends <= dayIn(0)) throw wrong('The last day has to lie ahead')
  if (ends > dayIn(most)) throw limit(`${what} lasts ${most} days at most. Its last day is ${dayIn(most)}`, '/no/not-a-word/', { limit: `${most} days` })
  return ends
}

export type Partner = { partner: string; app: string; sends: string[]; answers?: true; ends: string; purpose?: string; addresses?: Record<string, string[]> }
export function readPartner(body: any): Partner {
  const partner = named(body?.partner, 'The partner'), app = named(body?.app, 'The app'), sends = [body?.sends ?? []].flat()
  if (sends.length === 0 || !sends.every((one: unknown) => typeof one === 'string' && NAME.test(one))) throw wrong('Say which data leaves us, such as: amount, token')
  const addresses = body.addresses === undefined ? undefined : Object.fromEntries(Object.entries<any>(body.addresses).map(([place, hosts]) => {
    if (!PLACES.includes(place as any)) throw wrong(`There is no environment ${place}. Use ${list(PLACES, 'or')}`)
    if (![hosts].flat().every((host: unknown) => typeof host === 'string' && HOST.test(host))) throw wrong(`An address is the name of a host, such as api.${partner}.example`)
    return [place, [hosts].flat()]
  }))
  if (![undefined, true, false].includes(body.answers)) throw wrong('answers is true when the partner may call this app back')
  return { partner, app, sends, ...(body.answers ? { answers: true } : {}), ends: endsBy(body.ends, 364, 'A partner line'), ...(body.purpose === undefined ? {} : { purpose: sentence(body.purpose, 'what the partner does for us') }), ...(addresses ? { addresses } : {}) }
}
export type Exception = { rule: string; app: string; reason: string; protects: string; ends: string; image?: string }
export function readException(body: any): Exception {
  const rule = String(body?.rule ?? '').toUpperCase()
  if (!/^SEC-\d{2}$/.test(rule)) throw wrong('Name the rule, such as SEC-04')
  if (['SEC-01', 'SEC-03'].includes(rule)) throw limit(`There is no exception for ${rule}. Nobody leaves out a signature or the second person`, `/rules/${rule.toLowerCase()}/`, { rule, owner: 'security' })
  if (rule === 'SEC-10' && !/^sha256:[0-9a-f]{64}$/.test(body.image ?? '')) throw wrong('An exception to SEC-10 is for one image. Name its digest')
  return { rule, app: named(body.app, 'The app'), reason: sentence(body.reason, 'why the rule waits'), protects: sentence(body.protects, 'what keeps us safe until then'), ends: endsBy(body.ends, 30, 'An exception'), ...(rule === 'SEC-10' ? { image: body.image } : {}) }
}
export type Member = { team: string; person: string; role?: string; away?: string | false; leaves?: true; to?: string; teams?: string[]; number?: number }
const ROLES = ['engineer', 'approver', 'product', 'platform', 'security'], OWN = ['platform', 'security']
/** What a new team gets a month when nobody says how much. Security reads it before it says yes. */
const BUDGET = 400
export function readMember(org: Org, team: string, body: any): Member {
  const person = named(body?.person, 'A person', PERSON), had = org.teams.get(team)!.members[person]
  if (body.leaves || body.to !== undefined) {
    if (!had) throw wrong(`${called(person)} is not in ${called(team)}`)
    const leads = [...org.teams.values()].filter(one => one.lead === person && (body.leaves || one.name === team)).map(one => called(one.name))
    if (leads.length) throw limit(`${called(person)} answers for ${list(leads)}. Name somebody else as the lead first, in company-org/teams`, '/no/not-a-word/', { fix: `company-org/teams/${team}.yaml` })
    if (body.leaves) return { team, person, leaves: true, teams: [...org.teams.values()].filter(one => one.members[person]).map(one => one.name) }
    const to = named(body.to, 'A team'), next = org.teams.get(to)
    if (!next) throw notThere(`There is no team called ${to}. There is ${list([...org.teams.keys()])}`)
    if (next.members[person]) throw wrong(`${called(person)} is in ${called(to)} already`)
    // Two teams have a role of their own, and it stays there.
    return { team, person, to, role: OWN.includes(to) ? to : OWN.includes(had.role) ? 'engineer' : had.role }
  }
  if (body.role !== undefined && !ROLES.includes(body.role)) throw wrong(`A role is ${list(ROLES, 'or')}`)
  if (OWN.includes(body.role) && body.role !== team) throw wrong(`The role ${body.role} stands only in the team ${body.role}`)
  if (!had && !body.role) throw wrong(`Say which role ${called(person)} has`)
  if (body.away !== undefined && body.away !== false) {
    if (!real(String(body.away))) throw wrong('Say the first day back, such as 2027-01-04')
    if (body.away <= dayIn(0)) throw wrong('The first day back has to lie ahead')
  }
  return { team, person, ...(body.role ? { role: body.role } : {}), ...(body.away === undefined ? {} : { away: body.away }) }
}
/** The sign-in knows a real person by the number of their account, because a name can be given up and taken by a stranger. Stand-ins have none. */
export async function numberFor(pave: Pave, org: Org, person: string, asker: string): Promise<number | undefined> {
  if (org.accounts.has(person) || org.people.has(person) || !org.accounts.has(asker)) return undefined
  const { github } = pave, found = await github.with('company-org', { contents: 'read' }).get(`${github.settings.url}/users/${person}`)
  if (!found?.id) throw notThere(`GitHub has no account called ${person}`)
  return found.id
}
export type NewTeam = { name: string; purpose: string; lead: string; buddy: string; budget: string; members: Record<string, string> }
export function readTeam(org: Org, body: any, person: string): NewTeam {
  const name = named(body?.name, 'The team'), budget = `£${Math.round(Number(body.budget ?? BUDGET)).toLocaleString('en-GB')} a month`
  if (name.length > 15) throw wrong('A team has a name of at most 15 letters, because its wiki is called team- and that name')
  if (org.teams.has(name) || org.owned.has(`team-${name}`)) throw wrong(`There is a team ${name} already`, '/no/name-is-taken/')
  const buddy = named(body.buddy, 'The buddy'), lead = body.lead === undefined ? person : named(body.lead, 'The lead', PERSON), members: Record<string, string> = { [lead]: 'approver', ...body.members }
  if (!org.teams.has(buddy)) throw wrong(`There is no team ${buddy} to be the buddy`)
  for (const [who, role] of Object.entries(members)) if (!PERSON.test(who) || !['engineer', 'approver', 'product'].includes(role)) throw wrong(`${who} needs a role: engineer, approver or product`)
  return { name, purpose: sentence(body.purpose, 'what the team is for'), lead, buddy, budget, members }
}

const write = (doc: Document): string => doc.toString({ lineWidth: 0, flowCollectionPadding: false })
const flow = (doc: Document, value: unknown) => { const node: any = doc.createNode(value); if (node && typeof node === 'object') node.flow = true; return node }

export function formSteps(pave: Pave): Record<string, Handler> {
  const file = (change: (job: Job) => Change): Handler => async job => {
    const turn = await request(pave, job, change(job))
    if ('done' in turn) job.say('pave', 'merged', turn.done)
    return turn
  }
  const partner = file(job => {
    const ask = job.input as Partner, path = `partners/${ask.partner}.yaml`
    return {
      repository: 'security-guardrails', title: `Let ${ask.app} call ${ask.partner}`, waits: job.input.waits,
      text: [`${called(job.row.person)} asks that ${ask.app} may call ${ask.partner} until ${ask.ends}.`, `What leaves us: ${list(ask.sends)}.`, ...(ask.answers ? [`${called(ask.partner)} may call ${ask.app} back, each time with a signed call.`] : [])],
      files: async main => {
        const had = await main(path), line = { sends: ask.sends, ends: ask.ends, record: job.record }
        if (had === undefined) {
          const made = new Document({ apiVersion: 'pavedroads.dev/v1', kind: 'Partner', name: ask.partner, owner: 'security', purpose: ask.purpose, addresses: ask.addresses, openTo: { [ask.app]: line }, ...(ask.answers ? { calls: [ask.app] } : {}) })
          for (const [place, hosts] of Object.entries(ask.addresses ?? {})) made.setIn(['addresses', place], flow(made, hosts))
          made.setIn(['openTo', ask.app, 'sends'], flow(made, ask.sends))
          if (ask.answers) made.set('calls', flow(made, [ask.app]))
          return { [path]: write(made) }
        }
        const doc = parseDocument(had)
        doc.setIn(['openTo', ask.app], doc.createNode(line)); doc.setIn(['openTo', ask.app, 'sends'], flow(doc, ask.sends))
        for (const [place, hosts] of Object.entries(ask.addresses ?? {})) doc.setIn(['addresses', place], flow(doc, hosts))
        const calls: string[] = doc.toJS().calls ?? []
        if (ask.answers && !calls.includes(ask.app)) doc.set('calls', flow(doc, [...calls, ask.app].sort()))
        return { [path]: write(doc) }
      },
    }
  })
  const exception = file(job => {
    const ask = job.input as Exception, name = `${ask.rule.toLowerCase()}-${ask.app}`
    return {
      repository: 'security-guardrails', title: `Let ${ask.rule} wait for ${ask.app}`, waits: job.input.waits, text: [`${called(job.row.person)} asks that ${ask.rule} waits for ${ask.app} until ${ask.ends}.`, `Until then: ${ask.protects}.`],
      files: async () => ({ [`exceptions/${name}.yaml`]: stringify({ apiVersion: 'pavedroads.dev/v1', kind: 'Exception', name, owner: 'security', rule: ask.rule, app: ask.app, ...(ask.image ? { image: ask.image } : {}), reason: ask.reason, protects: ask.protects, ends: ask.ends, record: job.record }, { lineWidth: 0 }) }),
    }
  })
  /** An exception to SEC-04 counts for one finding. Porthos writes it down there, and looks at the image once more. */
  const lookAgain: Handler = async job => {
    const app = job.row.app!, staging = await pave.cell(app, 'staging', true), here = (await findingsOf(pave, app)).filter(one => one.kind === 'flaw' && !one.attacked && one.holds.includes(staging?.image ?? ''))
    if (here.length === 1) await pave.github.with('security-scanning', { contents: 'write' }).post('/dispatches', { event_type: 'look', client_payload: { app, image: staging!.image, exception: { record: job.record, finding: here[0]!.number } } })
    job.say('pave', here.length === 1 ? 'asked-porthos' : 'waits', here.length === 1 ? { exception: job.record } : { for: here.length ? `Security, to say which of ${here.length} findings may wait. An exception counts for one` : 'a finding that it fits' })
    return { done: {} }
  }
  const team = file(job => {
    const ask = job.input as NewTeam
    return {
      repository: 'company-org', title: `Start the team ${ask.name}`, waits: job.input.waits, text: [`${called(job.row.person)} starts the team ${ask.name}: ${ask.purpose}.`],
      files: async main => ({
        [`teams/${ask.name}.yaml`]: stringify({ apiVersion: 'pavedroads.dev/v1', kind: 'Team', name: ask.name, purpose: ask.purpose, lead: ask.lead, buddy: ask.buddy, budget: ask.budget, ...(job.input.invented ? { invented: true } : {}), members: ask.members }, { lineWidth: 0 }),
        'repositories.yaml': withLine(await main('repositories.yaml') ?? '', `team-${ask.name}`, ask.name),
      }),
    }
  })
  const person = file(job => {
    const ask = job.input as Member, path = `teams/${ask.team}.yaml`, what = ask.leaves ? 'leaves' : ask.to ? `goes to ${called(ask.to)}, from` : ask.away === undefined ? `is ${ask.role} in` : ask.away ? `is away until ${ask.away}, in` : 'is back in'
    return {
      repository: 'company-org', title: `${called(ask.person)} ${what} ${called(ask.team)}`, waits: job.input.waits, text: [`${called(job.row.person)} asks for it.`],
      files: async main => {
        const text = await main(path)
        if (text === undefined) throw new End('failed', `There is no team ${ask.team} any more`)
        const doc = parseDocument(text), had = (doc.toJS().members ?? {})[ask.person], old = typeof had === 'string' ? { role: had } : had ?? {}
        if (ask.leaves) return gone(main, ask)
        if (ask.to) {
          const other = `teams/${ask.to}.yaml`, next = parseDocument(await main(other) ?? '')
          doc.deleteIn(['members', ask.person]); next.setIn(['members', ask.person], ask.role)
          return { [path]: write(doc), [other]: write(next) }
        }
        const { away: _, ...kept } = old, next = { ...kept, ...(ask.role ? { role: ask.role } : {}), ...(ask.away ? { away: ask.away } : ask.away === undefined && old.away ? { away: old.away } : {}) }
        doc.setIn(['members', ask.person], Object.keys(next).length === 1 ? next.role : flow(doc, next))
        if (!ask.number) return { [path]: write(doc) }
        const accounts = parseDocument(await main('accounts.yaml') ?? '')
        if (!accounts.has(ask.person)) accounts.set(ask.person, ask.number)
        return { [path]: write(doc), 'accounts.yaml': write(accounts) }
      },
    }
  })

  /** Whoever leaves us goes from every team, and their number goes with them: then no door knows them any more. */
  const gone = async (main: (path: string) => Promise<string | undefined>, { person, teams = [] }: Member): Promise<Record<string, string>> => {
    const files: Record<string, string> = {}
    for (const [path, keys] of [...teams.map(team => [`teams/${team}.yaml`, ['members']] as const), ['accounts.yaml', []] as const]) {
      const text = await main(path)
      if (text === undefined) continue
      const doc = parseDocument(text), all = (keys.length ? doc.toJS()?.members : doc.toJS()) ?? {}, name = Object.keys(all).find(one => one.toLowerCase() === person)
      if (name) { doc.deleteIn([...keys, name]); files[path] = write(doc) }
      // They play nobody any more either.
      for (const [other, line] of Object.entries<any>(keys.length ? all : {})) if (other !== name && String(line?.playedBy ?? '').toLowerCase() === person) {
        const { playedBy: _, ...kept } = line
        doc.setIn([...keys, other], Object.keys(kept).length === 1 && kept.role ? kept.role : flow(doc, kept)); files[path] = write(doc)
      }
    }
    return files
  }

  /** Two people let somebody in again whom Security had put out (`hurry.ts`). Every line that went then is written again as it stood, into the files as they are now. One of Security reads it, as for every new account. */
  const backIn: Handler = async job => {
    const { person, out, people } = job.input, repo = pave.github.with('company-org', { contents: 'read' })
    if ((await pave.records.row(out))?.state === 'open') return { wait: 5, for: `${out} to end` }
    const entries = await pave.records.entries(out), gone = entries.find(entry => entry.what === 'merged')?.data
    if (!gone || gone.nothing) { job.say('pave', 'line-stayed', { person }); return { done: {} } }
    const before = (await repo.get(`/git/commits/${gone.commit}`)).parents[0].sha as string, teams: string[] = entries[0]!.data.teams ?? []
    const turn = await request(pave, job, {
      repository: 'company-org', title: `${called(person)} comes back`, waits: job.input.waits, text: [`Decided on the approval page${people > 1 ? ', by two people' : ''}. Who and why stands in the run record. Each line is as it stood before.`],
      files: async main => {
        const files: Record<string, string> = {}
        for (const [path, keys] of [...teams.map(team => [`teams/${team}.yaml`, ['members']] as const), ['accounts.yaml', []] as const]) {
          const old = await repo.file(path, before), text = await main(path)
          if (old === undefined || text === undefined) continue
          const doc = parseDocument(text), lines = (all: any): Record<string, any> => (keys.length ? all?.members : all) ?? {}, now = lines(doc.toJS())
          for (const [name, line] of Object.entries<any>(lines(parseDocument(old).toJS()))) {
            if (name.toLowerCase() === person && now[name] === undefined) doc.setIn([...keys, name], typeof line === 'object' ? flow(doc, line) : line)
            // Whom they played, they play again, unless somebody else does by now.
            else if (String(line?.playedBy ?? '').toLowerCase() === person && now[name] !== undefined && !now[name].playedBy) doc.setIn([...keys, name], flow(doc, { ...(typeof now[name] === 'string' ? { role: now[name] } : now[name]), playedBy: line.playedBy }))
          }
          files[path] = write(doc)
        }
        return files
      },
    })
    if ('done' in turn) job.say('pave', 'merged', turn.done)
    return turn
  }

  /** One ask, two files. The line in company-org comes first, with a yes from each team. Only then can the check of the app read it, and app.yaml follows by itself. */
  const move: Handler = async job => {
    const { app } = job.row, { from, to, waits } = job.input
    const line = await request(pave, job, {
      repository: 'company-org', title: `${app} goes to ${called(to)}`, waits, text: [`${called(job.row.person)} asks that ${app} moves from ${called(from)} to ${called(to)}. The line in app.yaml follows.`],
      files: async main => ({ 'repositories.yaml': withNews(await main('repositories.yaml') ?? '', app!, { team: to }) }),
    })
    if ('wait' in line) return line
    await pave.ours.main('company-org', true)
    try {
      const file = await bring(pave.github, job, {
        repository: app!, title: `${app} belongs to ${called(to)}`, waits: `the check of ${app}`, reads: 'company-org', text: ['company-org says so already, with a yes from each team. This is the second half.'],
        files: async main => ({ 'app.yaml': (await main('app.yaml') ?? '').replace(/^owner: .*$/m, `owner: ${to}`) }),
      })
      if ('wait' in file) return file
    } catch (error) {
      throw error instanceof End ? new End('failed', `company-org says that ${app} belongs to ${called(to)}, and app.yaml still says ${called(from)}. Somebody of ${called(to)} has to change the line owner there`) : error
    }
    job.say('pave', 'moved', { from, to })
    return { done: {} }
  }

  /** Its calls end first. Its data stays, locked, for as long as its file says. */
  const close: Handler = async job => {
    for (const environment of PLACES) {
      const id = `${orderId(job)}-${environment}`, stand = await pave.maps.read(job.row.app!, environment)
      if (stand && stand.ask?.id !== id && stand.state?.step !== 'retired') await pave.maps.order(job.row.app!, environment, { id, do: 'retire', by: job.row.person })
      if (stand && stand.state?.step !== 'retired') return late(job, 15, `${job.row.app} to stop in ${environment}`, new End('failed', `${job.row.app} does not stop in ${environment}`), 2)
    }
    job.say('pave-releases', 'closed', {})
    return { done: {} }
  }
  const cells: Handler = job => bring(pave.github, job, {
    repository: 'platform-deployments', title: `${job.row.app} ends`, waits: job.input.waits, text: [`${called(job.row.person)} retired ${job.row.app}. Its data stays, locked.`],
    files: async () => Object.fromEntries(PLACES.map(place => [cellPath(job.row.app!, place), null])),
  })
  const mark: Handler = async job => {
    const turn = await bring(pave.github, job, {
      repository: 'company-org', title: `${job.row.app} is retired`, waits: 'a yes from Security', text: [`${called(job.row.person)} retired ${job.row.app}. Its name is never given again.`],
      files: async main => ({ 'repositories.yaml': withNews(await main('repositories.yaml') ?? '', job.row.app!, { team: job.row.team!, retired: job.row.asked_at.toISOString() }) }),
    })
    if ('done' in turn) job.say('pave', 'retired', turn.done)
    return turn
  }
  /** The file goes, and the line of the wiki says since when. GitHub then lets nobody write there any more. */
  const endTeam = file(job => {
    const { team } = job.row, wiki = `team-${team}`
    return {
      repository: 'company-org', title: `${called(team!)} ends`, waits: job.input.waits, text: [`${called(job.row.person)} asks for it. The team owns nothing any more, and its wiki stays readable.`],
      files: async main => {
        const text = await main('repositories.yaml') ?? '', since = job.row.asked_at.toISOString().slice(0, 10)
        return { [`teams/${team}.yaml`]: null, 'repositories.yaml': listOf(text).has(wiki) ? withNews(text, wiki, { retired: since }) : `${text.trimEnd()}\n${wiki}: {team: ${team}, retired: ${since}}\n` }
      },
    }
  })
  return { partner, exception, 'look-again': lookAgain, team, 'end-team': endTeam, person, 'back-in': backIn, move, close, 'cells-out': cells, 'retired-line': mark }
}
/** Who still calls this app, in any environment. */
export async function stillCalled(pave: Pave, app: string): Promise<string[]> {
  const found = new Set<string>()
  for (const place of PLACES) for (const cell of await pave.cells(place)) if (cell.app !== app && Object.values(cell.components).some(part => part.calls?.includes(app))) found.add(cell.app)
  return [...found]
}
/** What would be lost, and what stays: "The data stays, locked, for the 5 years in its file". */
export async function wouldBeLost(pave: Pave, app: string): Promise<string[]> {
  const cell = await pave.cell(app, 'production') ?? await pave.cell(app, 'staging') ?? await pave.cell(app, 'development'), kept = Object.entries(cell?.resources ?? {}).filter(([, store]) => store.keep)
  return [`${app} runs nowhere any more, and nobody can call it`, ...kept.map(([name, { keep }]) => `the data in ${name} stays, locked, for the ${keep} in its file`), `the repository is closed, and the name is never given again`]
}
