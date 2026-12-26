// The team hears it at once when its app goes live, goes back, is refused, stops or goes on: a comment on the pull request that brought the version there, and a line on the page of the version.
// Strangers read both. So a typed reason stays in the run record, and an invented person is named without an at sign. Whoever plays them is a real person, and gets one.
import { former } from '../cells/cells.ts'
import { pullsOf } from './changes.ts'
import { teamCost } from './costs.ts'
import { versions } from './image.ts'
import type { Pave } from './pave.ts'
import type { Row } from './records.ts'
import { approversOf, called, full, list, type Org } from './rights.ts'
import type { End, Handler, Job } from './steps.ts'

export type Word = {
  title: string
  what: string; why: string; now: string; todo: string
  more?: string[]
  also?: string[]                                  // who hears it besides those who asked, wrote, read and agreed
  pull: { record: string; title: { test: (title: string) => boolean } }          // the pull request that was opened for this record
  repository?: string                              // where that is: `platform-deployments`, unless said
  page?: { version: string; line: string }         // the version whose page says it too. A draft never does: its text becomes the notes of a version
  data?: Record<string, unknown>                   // what else the record keeps
  part?: string                                    // a word of its own, when the same record tells something later too
}

const london = (about: Intl.DateTimeFormatOptions) => (at: string | number = Date.now()): string => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', ...about }).format(new Date(at))
const time = london({ hour: '2-digit', minute: '2-digit' }), day = london({ day: 'numeric', month: 'long', year: 'numeric' })
const REASON = 'the reason stands in the run record, not here'
/** Who did it. When nobody knows whose key it was, Pave wrote the record in its own name. Never with an at sign: that stands in the last line only. */
const whoOf = (org: Org, person: string): string => (person === 'pave' ? 'Somebody' : full(org, person))
/** What the record of a release says once a person took its version back. Why they did stands in their own record. */
export const tookBack = (org: Org, { person, record }: Pick<Row, 'person' | 'record'>, to: string): string => `${whoOf(org, person)} took it back to ${to}. Why stands in ${record}`

/** Leila Haddad, or "Sofia Marques (played by @a-real-account)", or a real account by its name, with an at sign only when it has a place in this team. Each account gets one at sign: a second one would call the same person again. */
export function people(org: Org, team: string | undefined, names: string[]): string {
  const members = org.teams.get(team ?? '')?.members ?? {}, seen = new Set<string>()
  const at = (account: string): string => (seen.has(account) ? account : (seen.add(account), `@${account}`))
  return list([...new Set(names)].map(name => {
    const player = members[name]?.playedBy
    if (org.accounts.has(name)) return name in members || Object.values(members).some(one => one.playedBy === name) ? at(name) : name
    return `${called(name)}${player ? ` (played by ${at(player)})` : ''}`
  }))
}

/** Tells it once for each run record, and the record says where. Telling never holds anything up: when GitHub says no, the record says that nobody was told, and the work goes on. */
export async function tell(pave: Pave, job: Job, about: () => Promise<Word>): Promise<void> {
  const where: string[] = [], not: string[] = [], failed = (what: string, error: any) => {
    if (error?.status === 503) throw error                       // silent, so the step looks again
    pave.log({ level: 'error', record: job.record, text: `${what}: ${error?.stack ?? error}` }); not.push(`${what}: ${error?.message ?? error}`)
  }
  try {
    const word = await about(), { app, team } = job.row, org = await pave.org(), repository = word.repository ?? 'platform-deployments', address = pave.page(job.record), mark = `<!-- ${job.record}${word.part ? ` ${word.part}` : ''} -->`
    const read = await Promise.all([...new Set([word.pull.record, job.record])].map(record => pave.records.read(record)))
    const who = [...new Set([...read.flatMap(one => (one ? [one.asked, ...one.wrote, ...one.read, ...one.agreed].map((person: any) => String(person.person)) : [])), ...(word.also ?? [])])].filter(name => org.people.has(name) || org.accounts.has(name))
    const text = [
      `**${word.title}**`, '', `- What: ${word.what}`, `- Why: ${word.why}`, `- Runs now: ${word.now}`, `- To do: ${word.todo}`, ...(word.more ?? []).map(line => `- ${line}`), '',
      `${team ? `For ${called(team)}` : 'For'}: ${people(org, team ?? undefined, who)}. All of it stands in the run record [${job.record}](${address}).`, mark,
    ].join('\n')
    try {
      const pull = (await pullsOf(pave.github.with(repository, { contents: 'write', pull_requests: 'write', checks: 'read' }), `pave/${word.pull.record}`)).find(one => word.pull.title.test(one.title))
      if (pull) {
        const repo = pave.github.with(repository, { pull_requests: 'write' }), had = await repo.all(`/issues/${pull.number}/comments?per_page=100`)
        if (!had.some(one => one.body?.includes(mark))) await repo.post(`/issues/${pull.number}/comments`, { body: text })
        where.push(pull.html_url ?? await pave.onGitHub(repository, `/pull/${pull.number}`))
      } else not.push(`no pull request in ${repository} brought it there`)
    } catch (error) { failed(`The pull request in ${repository}`, error) }
    if (word.page && app) {
      const { version, line } = word.page
      try {
        const one = (await versions(pave, app)).find(one => one.version === version && !one.draft)
        if (one && !one.body.includes(address)) await pave.github.with(app, { contents: 'write' }).patch(`/releases/${one.id}`, { body: `${one.body.trimEnd()}\n\n${line}: ${address}` })
        if (one) where.push(one.page)
      } catch (error) { failed(`The page of ${version}`, error) }
    }
    if (where.length > 0) { job.say('pave', 'told', { says: `${team ? called(team) : 'Whoever asked'} was told`, where, who, ...word.data }); return }
  } catch (error) { failed('What to tell', error) }
  job.say('pave', 'not-told', { says: `Nobody was told: ${not.join('. ')}` })
}

const toProduction = / to production$/
const wentBackLine = (to: string): string => `Every customer has ${to} again. Why, and what to do`
const mend = (from: string): string => `look at what ${from} changed, mend it, and merge. The data stays as it is`

/** A release did worse than the version before, and every call went back by itself. */
export const tellBack = (pave: Pave, job: Job, version: string, to: string, since: string, says = ''): Promise<void> => tell(pave, job, async () => ({
  title: `${job.row.app} went back to ${to}, by itself`, what: `every call goes to ${to} again, since ${time(since)}. ${version} gets none`,
  why: /because (.+?)(?: \(v[\d.]+\))?$/.exec(says)?.[1] ?? `${version} did worse than ${to}`, now: `${to} in production`, todo: mend(version),
  pull: { record: job.record, title: toProduction }, page: { version, line: wentBackLine(to) }, data: { version, runs: to },
}))

/** A whole day went by, and too few called the new version to compare it. Only an approver can let it go on, so each of them hears it, once in each step. */
export const tellFew = (pave: Pave, job: Job, version: string, old: string, step: string, says: string): Promise<void> => tell(pave, job, async () => ({
  title: `${job.row.app} ${version} waits for an approver`, what: says, why: `Pave compares ${version} with ${old} by their calls, and these were too few to see a difference`, now: `${old} and ${version} in production, side by side`,
  todo: `one of the approvers decides. \`pave release promote ${job.row.app} --few-calls\` lets it go on, and \`pave release rollback ${job.row.app}\` takes it back`,
  pull: { record: job.record, title: toProduction }, also: approversOf(await pave.org(), job.row.team ?? ''), data: { version }, part: `few-calls-${step}`,
}))

/** Somebody said no, took it back, or says that it was not them. */
export const refused = (pave: Pave, job: Job, end: End, change: { repository: string; title: string }): Promise<void> => tell(pave, job, async () => {
  const { app, ask } = job.row, release = ask === 'release', live = release ? await pave.cell(app!, 'production') : undefined, back = end.state === 'taken-back'
  return {
    title: `${change.title}: ${back ? 'taken back' : 'refused'}`, what: `${end.message}. Nothing changed`, why: end.data.reason ? REASON : 'nobody typed a reason',
    now: !release ? 'what stood there before' : live ? `${live.version} in production` : `${app} does not run in production yet`,
    todo: back ? 'nothing' : `change what it needs, and ask again${release ? `: \`pave release promote ${app}\`` : ''}`,
    repository: change.repository, pull: { record: job.record, title: { test: title => title === change.title } },
  }
})

/** The step `tell`, for what went as it was asked: live, back by hand, stopped, and going on. */
export function tellSteps(pave: Pave): Record<string, Handler> {
  const live = async (job: Job): Promise<Word> => {
    const app = job.row.app!, { version, money } = job.input, org = await pave.org(), team = org.teams.get(job.row.team ?? '')
    const { wrote, read, agreed: [yes] } = (await pave.records.read(job.record))!, state = (await pave.maps.read(app, 'production'))?.state, { person } = job.row
    const by = (all: { person: string; note?: string }[]): string => list(all.map(one => `${full(org, one.person)}${one.note ? ` (${one.note})` : ''}`)), agreed = yes && `said yes${yes.note ? ` (${yes.note})` : ''}`
    // One person may ask and say yes. Then only the second sentence shows that somebody else has looked.
    const why = [`${full(org, person)} asked for it${!yes ? '' : yes.person === person ? ` and ${agreed}` : `, and ${full(org, yes.person)} ${agreed}`}`, ...(read.length ? [`${wrote.length ? `Written by ${by(wrote)}, read` : 'Read'} by ${by(read)}`] : [])].join('. ')
    const since = state?.step === 'latest' && state.main?.version === version ? state.since : undefined          // as the cluster says it. Pave may hear of it later
    const over = team && / more$/.test(money ?? '') ? (await teamCost(pave, org, team.name)).total - team.budget : 0
    return {
      title: `${app} ${version} is live`, what: `every call goes to it, since ${time(since)}`, why, now: `${version} in production`,
      todo: state && former(state) ? `nothing. If something is wrong, each of you can go back alone: \`pave release rollback ${app}\`` : `nothing. If something is wrong, each of you can stop it alone: \`pave app pause ${app}\``,
      ...(over > 0 ? { more: [`Money: ${called(team!.name)} is £${over} over its budget of £${team!.budget} a month.${team!.lead ? ` ${called(team!.lead)} leads the team, and can ask for more in \`company-org/teams/${team!.name}.yaml\`` : ''}`], also: team!.lead ? [team!.lead] : [] } : {}),
      pull: { record: job.record, title: toProduction }, page: { version, line: `Every customer has it since ${day(since)}, ${time(since)}. Who asked and who agreed` }, data: { version, ...(over > 0 ? { over, budget: team!.budget, lead: team!.lead } : {}) },
    }
  }
  /** Who did it and when. With the emergency key Pave only hears of it afterwards. */
  const doer = async (job: Job): Promise<{ who: string; at: string | undefined; security: boolean }> => {
    const [first] = await pave.records.entries(job.record), { key, security } = first?.data ?? {}, { person } = job.row
    return { who: `${whoOf(await pave.org(), person)}${key ? ', with the emergency key,' : ''}`, at: key, security: security === true }
  }
  const byHand = async (job: Job): Promise<Word> => {
    const { who, at } = await doer(job), { from, to } = job.input, app = job.row.app!, [brought] = await pave.records.sql<{ record: string }[]>`select r.record from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'release' and r.app = ${app} and e.data->>'version' = ${from} order by r.asked_at desc limit 1`
    return {
      title: `${app} went back to ${to.version}`, what: `${who} took it back at ${time(at)}. Every call goes to ${to.version} again`, why: REASON, now: `${to.version} in production`, todo: mend(from),
      pull: { record: brought?.record ?? job.record, title: toProduction }, page: { version: from, line: wentBackLine(to.version) }, data: { version: from, runs: to.version },
    }
  }
  const stopped = async (job: Job): Promise<Word> => {
    const { environment, part } = job.input, app = job.row.app!, thing = part ? `${app}/${part}` : app, stops = job.row.ask === 'pause', runs = (await pave.maps.read(app, environment))?.state?.main, { who, at, security } = await doer(job)
    return {
      title: `${thing} ${stops ? 'is stopped' : 'goes on'} in ${environment}`, what: `${who} ${stops ? 'stopped' : 'started'} it at ${time(at)}${stops ? '. Its data stays' : ''}`, why: job.row.reason ? REASON : `${who} asked for it`,
      now: !stops ? `${runs?.version ?? app} in ${environment}` : part ? `everything of ${app} but ${part}` : `nothing of ${app}`,
      todo: !stops ? 'nothing' : security ? 'wait for Security, which stopped it. Only Security starts it again' : `${environment === 'production' ? `when the trouble is over: \`pave app resume ${thing}\`` : 'let it go on when the trouble is over'}. It stays stopped until then, also in a new version`,
      pull: { record: runs?.record ?? job.record, title: new RegExp(` to ${environment}$`) }, ...(runs && environment === 'production' ? { page: { version: runs.version, line: `${thing} ${stops ? 'is stopped' : 'goes on'} since ${day(at)}, ${time(at)}. Why, and who did it` } } : {}),
    }
  }
  /** The release had ended when somebody took its version back, so its record gets one line more. One that is still open ends with this line (`release.ts`). */
  const later = async (job: Job): Promise<void> => {
    const { from, to } = job.input, [brought] = await pave.records.sql<{ record: string }[]>`
      select r.record from records r join entries e on e.record = r.record and e.n = 1 join steps s on s.record = r.record and s.name = 'calls' and s.state = 'done'
      where r.ask = 'release' and r.app = ${job.row.app} and e.data->>'version' = ${from} order by r.asked_at desc limit 1`
    if (brought) await pave.records.once(brought.record, 'pave', 'went-back-later', { says: tookBack(await pave.org(), job.row, to.version), record: job.record, to: to.version })
  }
  const words: Record<string, (job: Job) => Promise<Word>> = { release: live, rollback: byHand, pause: stopped, resume: stopped }
  return { tell: async job => { if (job.row.ask === 'rollback') await later(job); await tell(pave, job, () => words[job.row.ask]!(job)); return { done: {} } } }
}
