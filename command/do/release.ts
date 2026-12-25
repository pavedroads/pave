// The way to customers, and back. One of our own tools has no customers and no calls: somebody asks for its next version, and others install it.
import { tools } from '@pavedroads/specs/words'
import { appName } from '../app-file.ts'
import type { Input, Output } from '../commands.ts'
import { follow } from '../follow.ts'
import { get, type Accepted } from '../pave.ts'
import { need } from '../questions.ts'
import { bold, columns, day, dim, list as listed, moment, title } from '../say.ts'
import { asked } from './app.ts'

type Version = { version: string, word: string, what: string, wrote: string, read?: string, asked: string, agreed?: string, live: string, share: number, record?: string, back?: { at: string, by: string, incident?: string, record?: string } }
type Releases = { next?: { version: string, says: string, record?: string, yes?: string, changes?: { what: string, wrote: string }[] }, versions: Version[] }

/** "You and Ravi are asked." An approver who asks may say yes to it too. */
const whoIsAsked = (names: string[] = []): string[] => (names.length ? [`${title(listed(names))} ${names.length > 1 || names[0] === 'you' ? 'are' : 'is'} asked.`] : [])
const isTool = (name: string): boolean => (tools as readonly string[]).includes(name)

export async function promote(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave release promote refunds')
  if (input.flags['few-calls'] !== undefined) {
    const reason = await need(input, 'reason', 'Why? Such as: a quiet Sunday')
    return asked(input, `/v1/apps/${app}/go-on`, { reason }, {
      again: `pave release status ${app}`,
      now: said => whoIsAsked(said.asked),
      done: () => [`${bold(app)} goes on with the calls it got. See how far it is: pave release status ${app}`],
    })
  }
  return asked(input, '/v1/releases', { app, ...(input.flags.reason ? { reason: input.flags.reason } : {}) }, {
    again: `pave release status ${app}`,
    now: (said: Accepted) => said.changes?.length ? [...(isTool(app) ? said.changes : [said.changes.join(', ')]), ...whoIsAsked(said.asked)] : [],
    done: record => [isTool(app) ? `${bold(app)} ${record.version ?? ''} is out.` : `${bold(app)}: ${record.reach ?? `every customer has ${record.version ?? 'the new version'}`}.`],
  })
}

/** The versions that have calls right now. While a release moves there are two, and after going back it is the older one. `told`: what the next line says already. */
function having(app: string, versions: Version[], told = ''): string[] {
  const some = versions.filter(v => v.share > 0)
  if (!some.length) return [versions.length > 1 ? `No call gets to ${app} right now. See why: pave app status ${app}` : `No customer has ${app} yet.`]
  return some.filter(v => !['gets', 'has'].some(word => told.startsWith(`${v.version} ${word} `))).map(v => `${v.version} ${v.share === 100 ? 'has every call' : `gets ${v.share} of 100 calls`}${v.word === 'Latest' && v.share === 100 ? `, since ${day(v.live)}` : ''}`)
}

/** The newest version was taken back, and none came after it. When, by whom, and where the reason stands: that is what whoever asks now wants to know. */
const tookBack = ([newest]: Version[]): string[] => (newest?.back?.record ? [`${newest.version} went back at ${moment(newest.back.at)}, by ${newest.back.by}. Why: pave why ${newest.back.record}`] : [])

export async function status(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave release status refunds')
  let said = await get<Releases>(`/v1/apps/${app}/releases`)
  if (input.wait) while (said.next?.record) {
    await follow({ record: said.next.record }, input.say)
    said = await get<Releases>(`/v1/apps/${app}/releases`)
  }
  const { next } = said, tool = isTool(app), now = tool ? said.versions[0] : undefined
  return {
    body: said,
    lines: [
      ...(tool ? [now ? `${now.version} is the newest version, since ${day(now.live)}` : `${app} has no version yet. A person makes the first one by hand.`] : having(app, said.versions, next?.says)),
      // While its own ask is still open, the next line says why already.
      ...(next?.version === said.versions[0]?.version ? [] : tookBack(said.versions)),
      ...(next ? [next.says.startsWith(next.version) ? next.says : `${next.version}: ${next.says}`] : []),
      ...(tool && now && next && !next.record ? [`Ask for it: pave release promote ${app}`] : []),
      ...(next && /waits for calls|fewer than \d+ calls/.test(next.says) ? [`Too few call it? Another approver of your team can let it go on: pave release promote ${app} --few-calls`] : []),
      ...(next?.record ? [`Run record ${next.record}${next.yes ? `, decide at ${next.yes}` : ''}`, `Wait here: pave release status ${app} --wait`] : []),
    ],
    exit: next?.record ? 10 : 0,
  }
}

export async function list(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave release list refunds')
  const said = await get<Releases>(`/v1/apps/${app}/releases`)
  const rows = said.versions.map(v => [bold(v.version), v.word, day(v.live), v.what, dim(`${v.record ?? 'by hand'}${v.back ? `, went back ${day(v.back.at)}${v.back.incident ? `, ${v.back.incident}` : ''}` : v.agreed ? `, ${v.agreed} said yes` : ''}`)])
  return { body: said, lines: rows.length ? columns(rows) : [isTool(app) ? `${app} has no version yet.` : `No version of ${app} went to customers yet.`] }
}

export async function rollback(input: Input): Promise<Output> {
  // "pave release rollback v1.1.0" in the folder of the app
  const [typed, version] = /^v\d/.test(input.args.app ?? '') ? [undefined, input.args.app] : [input.args.app, input.args.version]
  const app = appName(typed, 'pave release rollback refunds')
  const reason = await need(input, 'reason', 'Why? Such as INC-209:'), start = Date.now()
  return asked(input, `/v1/apps/${app}/rollback`, { ...(version ? { version } : {}), reason }, {
    again: `pave release status ${app}`,
    wait: input.asks,
    now: said => said.from && said.to ? [`${said.from} back to ${said.to}`] : [],
    done: record => [
      `Done in ${Math.max(1, Math.round((Date.now() - start) / 1000))} s.`,
      `No approval needed: ${record.to ?? version ?? 'this version'} ran healthy here before.`,
      ...(record.team && record.entries.some(entry => entry.what === 'told') ? [`${title(record.team)} was told.`] : []),
    ],
  })
}
