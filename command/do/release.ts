// The way to customers, and back.
import { appName } from '../app-file.ts'
import type { Input, Output } from '../commands.ts'
import { follow } from '../follow.ts'
import { get, type Accepted } from '../pave.ts'
import { need } from '../questions.ts'
import { bold, columns, day, dim, list as listed, title } from '../say.ts'
import { asked } from './app.ts'

type Version = { version: string, word: string, what: string, wrote: string, read?: string, asked: string, agreed?: string, live: string, share: number, record: string, back?: { at: string, by: string, incident?: string } }
type Releases = { next?: { version: string, says: string, record?: string, yes?: string, changes?: { what: string, wrote: string }[] }, versions: Version[] }

export async function promote(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave release promote refunds')
  if (input.flags['few-calls'] !== undefined) {
    const reason = await need(input, 'reason', 'Why? Such as: a quiet Sunday')
    return asked(input, `/v1/apps/${app}/go-on`, { reason }, {
      again: `pave release status ${app}`,
      now: said => said.asked?.length ? [`${listed(said.asked)} ${said.asked.length > 1 ? 'are' : 'is'} asked.`] : [],
      done: () => [`${bold(app)} goes on with the calls it got. See how far it is: pave release status ${app}`],
    })
  }
  return asked(input, '/v1/releases', { app, ...(input.flags.reason ? { reason: input.flags.reason } : {}) }, {
    again: `pave release status ${app}`,
    now: (said: Accepted) => said.changes?.length ? [said.changes.join(', '), ...(said.asked?.length ? [`${listed(said.asked)} ${said.asked.length > 1 ? 'are' : 'is'} asked.`] : [])] : [],
    done: record => [`${bold(app)}: every customer has ${record.version ?? 'the new version'}.`],
  })
}

/** The versions that have calls right now. While a release moves there are two, and after going back it is the older one. */
function having(app: string, versions: Version[]): string[] {
  const some = versions.filter(v => v.share > 0)
  if (!some.length) return [versions.length > 1 ? `No call gets to ${app} right now. See why: pave app status ${app}` : `No customer has ${app} yet.`]
  return some.map(v => `${v.version} ${v.share === 100 ? 'has every call' : `gets ${v.share} of 100 calls`}${v.word === 'Latest' && v.share === 100 ? `, since ${day(v.live)}` : ''}`)
}

export async function status(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave release status refunds')
  let said = await get<Releases>(`/v1/apps/${app}/releases`)
  if (input.wait) while (said.next?.record) {
    await follow({ record: said.next.record }, input.say)
    said = await get<Releases>(`/v1/apps/${app}/releases`)
  }
  const { next } = said
  return {
    body: said,
    lines: [
      ...having(app, said.versions),
      ...(next ? [`${next.version}: ${next.says}`] : []),
      ...(next && /waits for calls|fewer than \d+ calls/.test(next.says) ? [`Too few call it? Another approver of your team can let it go on: pave release promote ${app} --few-calls`] : []),
      ...(next?.record ? [`Run record ${next.record}${next.yes ? `, decide at ${next.yes}` : ''}`, `Wait here: pave release status ${app} --wait`] : []),
    ],
    exit: next?.record ? 10 : 0,
  }
}

export async function list(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave release list refunds')
  const said = await get<Releases>(`/v1/apps/${app}/releases`)
  const rows = said.versions.map(v => [bold(v.version), v.word, day(v.live), v.what, dim(`${v.record}${v.back ? `, went back ${day(v.back.at)}${v.back.incident ? `, ${v.back.incident}` : ''}` : v.agreed ? `, ${v.agreed} said yes` : ''}`)])
  return { body: said, lines: rows.length ? columns(rows) : [`No version of ${app} went to customers yet.`] }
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
