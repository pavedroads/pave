// The way to customers, and back.
import { appName } from '../app-file.ts'
import type { Input, Output } from '../commands.ts'
import { follow } from '../follow.ts'
import { get, type Accepted } from '../pave.ts'
import { need } from '../questions.ts'
import { bold, columns, day, dim, list as listed, title } from '../say.ts'
import { asked, waitingLines } from './app.ts'

type Version = { version: string, word: string, what: string, wrote: string, read?: string, asked: string, agreed?: string, live: string, share: number, record: string, back?: { at: string, by: string, incident?: string } }
type Releases = { next?: { version: string, says: string, record?: string, yes?: string, changes?: { what: string, wrote: string }[] }, versions: Version[], open?: { record: string, waitsFor: string, since: string, usually?: string }[] }

export async function promote(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave release promote refunds')
  return asked(input, '/v1/releases', { app, ...(input.flags.reason ? { reason: input.flags.reason } : {}) }, {
    again: `pave release status ${app}`,
    now: (said: Accepted) => said.changes?.length ? [said.changes.join(', '), ...(said.asked?.length ? [`${listed(said.asked)} ${said.asked.length > 1 ? 'are' : 'is'} asked.`] : [])] : [],
    done: record => [`${bold(app)}: every customer has ${record.version ?? 'the new version'}.`],
  })
}

export async function status(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave release status refunds')
  let said = await get<Releases>(`/v1/apps/${app}/releases`)
  if (input.wait) while (said.open?.length) {
    await follow({ record: said.open[0].record }, input.say)
    said = await get<Releases>(`/v1/apps/${app}/releases`)
  }
  const [now] = said.versions, waits = said.open?.[0]
  return {
    body: said,
    lines: [
      ...(now ? [`${now.version} ${now.word === 'Latest' ? 'has every call' : `gets ${now.share} of 100 calls`}, since ${day(now.live)}`] : [`No customer has ${app} yet.`]),
      ...(said.next ? [`${said.next.version}: ${said.next.says}`, ...(said.next.record ? [`Run record ${said.next.record}${said.next.yes ? `, decide at ${said.next.yes}` : ''}`] : [])] : []),
      ...(waits ? waitingLines(waits, `pave release status ${app} --wait`) : []),
    ],
    exit: waits ? 10 : 0,
  }
}

export async function list(input: Input): Promise<Output> {
  const app = appName(input.args.app, 'pave release list refunds')
  const said = await get<Releases>(`/v1/apps/${app}/releases`)
  const rows = said.versions.map(v => [bold(v.version), v.word, day(v.live), v.what, dim(`${v.record}${v.back ? `, taken back by ${v.back.by}` : v.agreed ? `, ${v.agreed} said yes` : ''}`)])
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
      ...(record.team ? [`${title(record.team)} was told.`] : []),
    ],
  })
}
