// What one person may do alone and at once: stop, start and go back. The order goes to the release controller first, Git follows.
import { parse } from 'yaml'
import { former } from '../cells/cells.ts'
import type { Cell } from '../cells/cells.ts'
import type { Ask } from '../releases/releases.ts'
import { bring } from './changes.ts'
import { cellText } from './cell.ts'
import { dueBetween } from './clock.ts'
import { late, versions } from './image.ts'
import type { Stand } from './maps.ts'
import { limit, notThere, notYou, wrong } from './no.ts'
import { cellPath, type Pave } from './pave.ts'
import { goBack } from './release.ts'
import { called } from './rights.ts'
import { End, type Handler, type Job } from './steps.ts'

export const orderId = (job: Job): string => `${job.record}-${job.n}`

/** Finds what `app` or `app/part` names, where it runs. */
export async function target(pave: Pave, app: string, environment: string, part?: string): Promise<{ stand: Stand; cell?: Cell }> {
  const stand = await pave.maps.read(app, environment), cell = await pave.cell(app, environment).catch(error => { if (error.status === 503) return undefined; throw error })
  if (!stand) throw notThere(`${app} does not run in ${environment}`)
  const parts = Object.keys(stand.wish.release.parts)
  if (part && !parts.includes(part)) throw wrong(`${app} has no component called ${part}. It has ${parts.join(', ')}`, '/no/not-found/')
  return { stand, cell }
}

/** Which version going back leads to. */
export async function whereBack(pave: Pave, app: string, stand: Stand, wanted?: string): Promise<{ from: string; to: { version: string; image: string; record: string } }> {
  const { state } = stand, under = state?.next && ['starting', 'ten', 'fifty', 'all', 'silent'].includes(state.step), to = under ? state!.main : state && former(state), from = under ? state!.next!.version : state?.main?.version
  if (!to || !from) throw limit(`${app} has no earlier healthy version to go back to`, '/no/too-old-to-go-back-to/', { fix: `pave app pause ${app}` })
  if (wanted && wanted !== to.version) throw limit(`Only the last two healthy versions can come back at once. That is ${to.version}`, '/no/too-old-to-go-back-to/', { fix: `pave release rollback ${app}` })
  const known = await pave.guardrails().catch(error => { if (error.status === 503) return undefined; throw error })
  if (known?.blocked.has(to.image)) throw limit(`${to.version} is blocked, so nothing goes back to it`, '/no/too-old-to-go-back-to/', { ask: 'security', fix: `pave app pause ${app}` })
  return { from, to }
}

export function orderSteps(pave: Pave): Record<string, Handler> {
  const give = async (job: Job, what: Ask['do']): Promise<void> => {
    const { environment, part } = job.input, app = job.row.app!, id = orderId(job), stand = await pave.maps.read(app, environment)
    // After a restart the order may be there already, or a later one of somebody else. An older order never goes over a newer one.
    const there = Number(/^R-(\d+)/.exec(stand?.ask?.id ?? '')?.[1] ?? 0)
    if (stand?.state?.asked !== id && stand?.ask?.id !== id && there <= Number(job.record.slice(2))) await pave.maps.order(app, environment, { id, do: what, by: job.row.person, ...(part ? { part } : {}) })
    job.say('pave', 'ordered', { do: what, environment, ...(part ? { part } : {}) })
  }
  /** The order, at once. */
  const order: Handler = async job => { await give(job, job.input.do); return { done: { id: orderId(job) } } }

  /** The line `paused: R-1101` in the cell file: it keeps a new version from starting what somebody stopped. */
  const line: Handler = async job => {
    const { environment, part, do: what } = job.input, app = job.row.app!, thing = part ? `${app}/${part}` : app
    const turn = await bring(pave.github, job, {
      repository: 'deployments', title: `${what === 'pause' ? 'Pause' : 'Resume'} ${thing} in ${environment}`, waits: 'the check of pave-approval',
      text: [`${called(job.row.person)} ${what === 'pause' ? 'stopped' : 'started'} ${thing} in ${environment}.`],
      files: async main => {
        const path = cellPath(app, environment), text = await main(path)
        if (text === undefined) return {}
        const cell = parse(text) as Cell, mark = what === 'pause' ? job.record : undefined
        if (part && !cell.components[part]) return {}
        return { [path]: cellText(part ? { ...cell, components: { ...cell.components, [part]: { ...cell.components[part]!, paused: mark } } } : { ...cell, paused: mark, ...(what === 'pause' ? {} : { components: Object.fromEntries(Object.entries(cell.components).map(([name, one]) => [name, { ...one, paused: undefined }])) }) }) }
      },
    })
    if ('done' in turn) job.say('pave', what === 'pause' ? 'stays-stopped' : 'goes-on', { environment, ...turn.done })
    return turn
  }

  /** Waits until the release controller did it. */
  const heard: Handler = async job => {
    const { environment } = job.input, app = job.row.app!, stand = await pave.maps.read(app, environment), id = job.results.order?.id
    if (stand && (stand.state?.asked === id || (stand.state && stand.ask?.id !== id))) { job.say('pave-releases', 'done', { environment, ...(stand.says ? { text: stand.says.text } : {}) }); return { done: {} } }
    return late(job, 10, 'the release controller', new End('failed', 'The release controller did not answer for 10 minutes. The way by hand stands in clusters/by-hand'), 2)
  }

  const moved: Handler = async job => {
    const app = job.row.app!, state = (await pave.maps.read(app, 'production'))?.state, { to } = job.input
    const there = !!state && (state.main?.image === to.image || (state.next?.image === to.image && state.share === 100))
    if (!there) return late(job, 15, 'the calls to move', new End('failed', `The calls did not go back in 15 minutes. The way by hand stands in clusters/by-hand`), 2)
    job.say('pave-releases', 'calls-went-back', { from: job.input.from, to: to.version })
    return { done: {} }
  }
  const git: Handler = async job => {
    const { from, to } = job.input, turn = await bring(pave.github, job, await goBack(pave, job.row.app!, to, [`${called(job.row.person)} took ${job.row.app} back from ${from} to ${to.version}. Why stands in the run record.`]))
    if ('done' in turn) job.say('pave', 'git-names-it', turn.done)
    return turn
  }
  /** The older version is Latest again, and the page of the newer one says when. The reason stays in the record. */
  const pages: Handler = async job => {
    const app = job.row.app!, { from, to } = job.input, all = await versions(pave, app), older = all.find(one => one.version === to.version && !one.draft), newer = all.find(one => one.version === from && !one.draft), repo = pave.github.with(app, { contents: 'write' })
    if (older) await repo.patch(`/releases/${older.id}`, { prerelease: false, make_latest: 'true' })
    const said = `Went back to ${to.version}: ${pave.page(job.record)}`
    if (newer && !newer.body.includes(said)) await repo.patch(`/releases/${newer.id}`, { prerelease: true, make_latest: 'false', body: `${newer.body}\n\n${said}` })
    job.say('pave', 'latest', { version: to.version })
    return { done: {} }
  }
  return { order, heard, 'paused-line': line, 'calls-back': moved, 'git-back': git, pages }
}

/** Did a stop swallow the last run of this job, and nobody made up for it? Worked out from our own records and the schedule, never taken from whoever asks. */
export async function missed(pave: Pave, app: string, environment: string, part: string, schedule: string | undefined, now = Date.now()): Promise<boolean> {
  const rows = await pave.records.sql<{ ask: string; at: Date; data: { part?: string; environment?: string } }[]>`
    select r.ask, r.asked_at as at, e.data from records r join entries e on e.record = r.record and e.n = 1 where r.app = ${app} and r.ask in ('pause', 'resume', 'start') and r.state in ('open', 'done') order by r.asked_at`
  let stopped: number | undefined, due: number | undefined, again = 0
  for (const { ask, at, data } of rows) {
    const time = at.getTime()
    if (!schedule || data.environment !== environment || (data.part && data.part !== part)) continue
    if (ask === 'pause') stopped ??= time
    if (ask === 'resume' && stopped) { due = dueBetween(schedule, stopped, time); stopped = undefined; again = time }
    if (ask === 'start' && data.part) due = undefined
  }
  return due !== undefined && dueBetween(schedule!, again, now) === undefined
}

/** What Security stopped, only Security starts again. */
export async function mayStart(pave: Pave, app: string, cell: Cell | undefined, part: string | undefined, security: boolean): Promise<void> {
  const lines = [cell?.paused, ...(part ? [cell?.components[part]?.paused] : Object.values(cell?.components ?? {}).map(one => one.paused))].filter((line): line is string => !!line)
  for (const record of new Set(lines)) {
    const [first] = await pave.records.entries(record)
    if (first?.data.security && !security) throw notYou(`Security stopped ${part ? `${app}/${part}` : app}, and only Security starts it again`, { ask: 'security' })
  }
}
