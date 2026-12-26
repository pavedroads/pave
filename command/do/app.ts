// The commands about an app that ask Pave.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { ownName } from '../../api/apps.ts'
import { addressOf, github } from '../address.ts'
import { appName } from '../app-file.ts'
import type { Input, Output } from '../commands.ts'
import { End, no, yours } from '../ends.ts'
import { acceptedLines, facts, follow, type RunRecord } from '../follow.ts'
import { readable } from '../lines.ts'
import { change, get, type Accepted } from '../pave.ts'
import { line, need, yes } from '../questions.ts'
import { bold, clock, columns, day, dim, green, moment, pounds, red, title, took, yellow } from '../say.ts'
import { remember } from '../seen.ts'
import { noBrowser, open as openPage, pass, rolesOf, signedIn } from '../sign-in.ts'
import { whichType } from './add.ts'

type Plan = { would: string[] }

/** What would happen, for --plan. */
export async function planned(path: string, body: object, matters = (_step: string) => true): Promise<Output> {
  const { body: { would } } = await change<Plan>(path, body, { plan: true }), steps = would.filter(matters)
  return { body: { would: steps }, lines: [...steps.map(step => `+ ${step}`), 'Nothing was changed.'] }
}

/** Asks, and with --wait stays until it is over. */
export async function asked(input: Input, path: string, body: object, words: { again: string | ((said: Accepted) => string), done: (record: RunRecord) => string[], now?: (said: Accepted) => string[], wait?: boolean }): Promise<Output> {
  if (input.plan) return planned(path, body)
  const { ready, body: said } = await change(path, body)
  if (ready && !said.record) return { body: said, lines: [said.message ?? 'Done.'] }
  for (const text of words.now?.(said) ?? []) input.say(text)
  if (!input.wait && !words.wait) return ready ? { body: said, lines: words.now ? [] : ['Done.'] } : { body: said, lines: acceptedLines(said, typeof words.again === 'string' ? words.again : words.again(said)), exit: 10 }
  const record = await follow(said, input.say)
  return { body: record, lines: words.done(facts(record)) }
}

/** The team of the person, when there is only one. */
export async function myTeam(input: Input): Promise<string> {
  if (input.flags.team) return input.flags.team
  await pass() // Whoever is not signed in reads that, and not that they are in no team.
  const teams = Object.keys(rolesOf(signedIn()?.groups ?? []))
  if (teams.length === 1) return teams[0]
  if (!teams.length) throw new End(5, { message: 'You are in no team yet.', hint: 'Begin one: pave team create NAME. Or a team lead adds you: pave team add' })
  return need(input, 'team', 'Which team owns it?', teams)
}

export async function create(input: Input): Promise<Output> {
  const { args, flags, asks, say } = input
  const name = args.name ?? (asks ? await line('What is its name?') : undefined)
  if (!name) throw yours('What is its name?', 'For example: pave app create refunds --type api')
  const body = {
    name, type: await whichType(input), ...(flags.language ? { language: flags.language } : {}), team: await myTeam(input),
    purpose: await need(input, 'purpose', 'What is it for?'),
    tier: await need(input, 'tier', 'How much does it matter?', ['critical', 'standard', 'low']),
    data: await need(input, 'data', 'What data does it hold?', ['confidential', 'internal', 'public']),
    ...(flags.reason ? { reason: flags.reason } : {}),
  }
  const { body: plan } = await change<Plan>('/v1/apps', body, { plan: true })
  if (input.plan || asks) {
    if (!input.plan) say('')
    say('Plan, from the path "start an app":')
    for (const step of plan.would) say(`${green('+')} ${step}`)
    if (input.plan) return { body: plan, lines: ['Nothing was made.'] }
    if (!await yes('Create it?')) return { body: { made: false }, lines: ['Nothing was made.'] }
  }
  const { body: said } = await change('/v1/apps', body)
  // At a terminal somebody waits for the address. A script says so with --wait.
  if (!asks && !input.wait) return { body: said, lines: acceptedLines(said, `pave app status ${name} --wait`), exit: 10 }
  const start = Date.now()
  let repository: unknown, copied: string | undefined
  const record = await follow(said, (text, entry) => {
    repository ??= entry?.data?.repository
    // Not before the first files are in it: a copy of an empty repository has no app.yaml, and the next command would find none.
    if (entry?.what === 'first-files') copied = copy(repository)
    say(copied && entry?.what === 'first-files' ? `${text}. Copied to ./${copied}` : text)
  })
  // A job opens no door, so there is no address to look at. Its lines say what it did.
  const address = facts(record).address ?? said.address
  const ended = record.entries.at(-1), asked = Date.parse(record.asked.at)
  return {
    body: record,
    lines: [
      `Running in development after ${took((ended ? Date.parse(ended.at) : start) - asked)}`, address ? bold(address) : `Its lines: ${bold(`pave app logs ${name}`)}`, '',
      `Next: ${copied ? `cd ${copied} && ` : ''}pave app check`,
      dim(`Its page: pave app open ${name}. When customers may have it: pave release promote ${name}`),
    ],
  }
}

/** The new repository, on this laptop, in a folder with the name that Pave says: ./product-api-refunds. When that does not work, nothing is lost. */
function copy(address: unknown): string | undefined {
  const [, name] = /^https:\/\/github\.com\/pavedroads\/([a-z0-9][a-z0-9-]*)$/.exec(String(address)) ?? []
  if (!name || existsSync(name)) return undefined
  return spawnSync('git', ['clone', '--quiet', `${github}/${name}.git`, name], { stdio: 'ignore', timeout: 60_000 }).status === 0 ? name : undefined
}

type Apps = { apps: { name: string, team: string, purpose: string }[] }
export async function list({ flags }: Input): Promise<Output> {
  const { apps } = await get<Apps>('/v1/apps')
  remember('apps', apps.map(app => app.name))
  const mine = apps.filter(app => !flags.team || app.team === flags.team)
  return { body: { apps: mine }, lines: mine.length ? columns(mine.map(app => [bold(app.name), app.team, app.purpose])) : [flags.team ? `${title(flags.team)} has no app yet.` : 'There is no app yet. Begin one: pave app create'] }
}

type Goal = { what: string, goal: number, is?: number, allowed?: number, used?: number }
type Waits = { record: string, ask?: string, waitsFor: string, asked?: string, since: string, usually?: string }
type Place = { environment: string, version?: string, commit?: string, healthy?: boolean, waitsFor?: string, says?: string, share?: number }
export type Status = {
  name: string, team: string
  runs?: { places?: Place[], waitsFor?: string }
  promise?: { goals?: Goal[] }
  cost?: { total?: number, lines?: { what: string, pounds: number }[] }
  lastChange?: { version?: string, at?: string, asked?: string, record?: string }
  parts?: { name: string, copied?: { at?: string, waitsFor?: string } }[]
  addresses?: Record<string, string[]>
  open?: Waits[]
}
export async function status(input: Input): Promise<Output> {
  const name = appName(input.args.app, 'pave app status refunds')
  let app = await get<Status>(`/v1/apps/${name}`)
  if (input.wait) for (let next = brings(app); next; next = brings(app)) {
    await follow({ record: next.record }, input.say)
    app = await get<Status>(`/v1/apps/${name}`)
  }
  const waits = brings(app), beside = app.open?.filter(one => !BRINGS.includes(one.ask ?? 'image')) ?? []
  return {
    body: app, exit: waits ? 10 : 0,
    lines: [...statusLines(app), ...(waits ? waitingLines(waits, `pave app status ${name} --wait`) : []), ...beside.map(one => dim(`Also open: ${one.record} waits for ${one.waitsFor.replace(/\.$/, '')}. The app does not wait for it.`))],
  }
}
/** These bring something to run. An app is as ready as it can be while somebody looks inside, or Security reads an ask for a partner. */
const BRINGS = ['create', 'image', 'release', 'rollback', 'start', 'pause', 'resume', 'go-on']
const brings = (app: Status): Waits | undefined => app.open?.find(one => BRINGS.includes(one.ask ?? 'image'))

/** Accepted is not ready: since when, for what, and how long that usually takes. */
export const waitingLines = (waits: Waits, wait: string) => [
  yellow(`Accepted ${took(Date.now() - Date.parse(waits.asked ?? waits.since))} ago, not ready.`),
  `Waiting for: ${waits.waitsFor}`, ...(waits.usually ? [`Usually takes: ${waits.usually}`] : []), `Or wait here: ${wait}`,
]

/** What a version does right now, and how many calls it has. `says` is a whole sentence. While nobody knows whether it is well, the sentence stands alone. */
function doing({ version: number, commit, healthy, waitsFor, says, share }: Place): string {
  const version = commit ? `${number} (${commit})` : number
  const some = share !== undefined && share < 100 && !waitsFor ? `, ${share} of 100 calls` : '', waits = waitsFor && waitsFor !== says ? `waits for ${waitsFor}` : ''
  if (healthy === undefined) return says ? `${says.includes(number!) ? says.replace(number!, version!) : `${version}: ${says}`}${some}` : `${version} ${waits || (share === 100 ? 'has every call' : 'starts')}${some}`
  return `${version} ${waits && !healthy ? waits : `${healthy ? green('healthy') : red('not healthy')}${waits && `, ${waits}`}`}${some}${says ? `. ${/^v\d/.test(says) ? says : title(says)}` : ''}`
}

const order = ['production', 'staging', 'development']
export function statusLines(app: Status): string[] {
  const places = [...app.runs?.places ?? []].sort((a, b) => order.indexOf(a.environment) - order.indexOf(b.environment))
  const answered = app.promise?.goals?.find(goal => goal.what === 'answered' && goal.allowed)
  const left = answered && Math.max(0, Math.round(100 * (1 - (answered.used ?? 0) / answered.allowed!)))
  const shared = app.cost?.lines?.find(l => l.what === 'shared')?.pounds
  const rows = [
    ...(app.runs?.waitsFor ? [['runs now', dim(`waits for ${app.runs.waitsFor}`)]] : []),
    ...places.map(p => [p.environment, p.version ? doing(p) : dim(p.waitsFor ? `waits for ${p.waitsFor}` : 'not here yet')]),
    ...(left === undefined ? [] : [['error budget', `${left}% left`]]),
    ...(app.cost?.total === undefined ? [] : [['cost', `${pounds(app.cost.total)} a month${shared ? `, ${pounds(shared)} shared` : ''}`]]),
    ...(app.parts ?? []).flatMap(part => (part.copied ? [[`copies of ${part.name}`, part.copied.at ? `last whole one ${moment(part.copied.at)}` : yellow(`waits for ${part.copied.waitsFor}`)]] : [])),
    ...(app.lastChange?.at ? [['last change', `${app.lastChange.asked?.split(' ')[0] ?? ''}, ${day(app.lastChange.at)}`]] : []),
  ]
  return columns(rows)
}

type Line = { at: string, component?: string, text: string }
export async function logs({ args, flags }: Input): Promise<Output> {
  const { app: name, component = flags.component } = parted(args.app, 'pave app logs payouts')
  const ask = new URLSearchParams(Object.entries({ environment: flags.env, component, since: flags.since, text: flags.text }).filter((pair): pair is [string, string] => !!pair[1]))
  const said = await get<{ lines: Line[], hidden?: string }>(`/v1/apps/${name}/logs${ask.size ? `?${ask}` : ''}`)
  const rows = said.lines.map(l => [dim(clock(l.at)), l.component ?? '', readable(l.text, { trace: true })])
  return { body: said, lines: rows.length ? [...columns(rows), dim(said.hidden ?? 'names and accounts are hidden')] : ['No lines in this time. Look further back: --since 1d'] }
}

/** With a place: the app itself. Only Pave knows where it opens there, so the command asks and never makes up an address. */
export async function open(input: Input): Promise<Output> {
  const { args, flags: { env } } = input, name = appName(args.app, 'pave app open refunds'), page = `${addressOf('portal')}/apps/${name}`
  if (!env) return show(page, input)
  const { addresses } = await get<Status>(`/v1/apps/${name}`), here = addresses?.[env]
  if (!addresses) {
    const message = `This Pave can't say yet where ${name} opens in ${env}. Here is its page in the portal.`
    input.say(message)
    return { ...show(page, input), body: { message, address: page } }
  }
  if (!here) throw yours(`${name} does not run in ${env} yet.`, `See how far it is: pave app status ${name}`, no('not-found'))
  if (!here.length) throw yours(`${name} has no page of its own in ${env}: its app.yaml opens nothing to people.`, `See how it is: pave app status ${name}. Its page in the portal: pave app open ${name}`)
  return { ...show(here[0], input), body: { address: here[0], addresses: here }, lines: here }
}

/** Opens a page here. A script and a computer without a browser get its address. */
export function show(address: string, { json }: Input): Output {
  if (!json && !noBrowser()) openPage(address)
  return { body: { address }, lines: [address] }
}

/** payouts/payout-file is one part of payouts. */
function parted(typed: string | undefined, forExample: string): { app: string, component?: string } {
  const [name, component, more] = (typed === undefined ? appName(undefined, forExample) : ownName(typed)).split('/')
  if (!name || more !== undefined) throw yours(`${typed} is no app and no part of one.`, `For example: ${forExample}`, no('not-found'))
  return { app: name, ...(component ? { component } : {}) }
}

const simple = (verb: string, forExample: string, done: (what: string, typed: string) => string) => async (input: Input): Promise<Output> => {
  const { app, component } = parted(input.args.app, forExample)
  const what = component ? `${app}/${component}` : app
  const reason = verb === 'pause' ? await need(input, 'reason', 'Why?') : input.flags.reason, environment = input.flags.env, place = environment === 'production' ? undefined : environment
  return asked(input, `/v1/apps/${app}/${verb}`, { ...(component ? { component } : {}), ...(environment ? { environment } : {}), ...(reason ? { reason } : {}) }, { again: `pave app status ${app}`, done: () => [place ? done(`${what} in ${place}`, `${what} --env ${place}`) : done(what, what)] })
}
export const start = simple('start', 'pave app start payouts/payout-file', what => `${what} was started.`)
export const pause = simple('pause', 'pave app pause payouts/payout-file', (what, typed) => `${what} is stopped, and keeps all it has. Go on with: pave app resume ${typed}`)
export const resume = simple('resume', 'pave app resume payouts/payout-file', what => `${what} goes on.`)

export async function move(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave app move reports --team checkout')
  const team = await need(input, 'team', 'Which team gets it?')
  return asked(input, `/v1/apps/${app}/move`, { team, reason: input.flags.reason }, { again: `pave app status ${app}`, done: () => [`${app} belongs to ${title(team)} now.`] })
}

export async function retire(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave app retire fees')
  const path = `/v1/apps/${app}/retire`, body = { reason: input.flags.reason }
  if (!input.plan && input.asks) {
    const { body: plan } = await change<Plan>(path, body, { plan: true })
    for (const lost of plan.would) input.say(`${red('-')} ${lost}`)
    if (ownName(await line(`To end it, type its name:`)) !== app) return { body: { retired: false }, lines: ['Nothing was changed.'] }
  }
  return asked(input, path, body, { again: `pave app status ${app}`, done: () => [`${app} has ended. Its data stays, locked, for as long as its file asks for.`] })
}
