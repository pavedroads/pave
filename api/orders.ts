// What one person may do alone and at once: stop, start and go back. The order goes to the release controller first, Git follows.
import { parse } from 'yaml'
import { former } from '../cells/cells.ts'
import type { Cell } from '../cells/cells.ts'
import { canEnd, returns, type Ask } from '../releases/releases.ts'
import { bring, close, isMerged, type Change } from './changes.ts'
import { cellText } from './cell.ts'
import { dueBetween } from './clock.ts'
import { late, versions } from './image.ts'
import type { Stand } from './maps.ts'
import { limit, No, notThere, notYou, wrong } from './no.ts'
import { cellPath, type Pave } from './pave.ts'
import { goBack, wentBack } from './release.ts'
import { full } from './rights.ts'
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

/** The record of the way back that this app took last, when nothing newer has come out since. */
async function wentLast(pave: Pave, app: string): Promise<string | undefined> {
  const [last] = await pave.records.sql<{ record: string; ask: string; state: string }[]>`select record, ask, state from records where app = ${app} and ((ask = 'rollback' and state in ('open', 'done')) or (ask = 'release' and state in ('open', 'done', 'gone-back'))) order by asked_at desc limit 1`
  return last && !(last.ask === 'release' && last.state === 'done') ? last.record : undefined
}
/** Which version going back leads to. */
export async function whereBack(pave: Pave, app: string, stand: Stand, wanted?: string): Promise<{ from: string; to: { version: string; image: string; record: string } }> {
  const { state } = stand, ends = !!state && canEnd(state), to = ends ? state!.main : state && former(state), from = ends ? state!.next!.version : state?.main?.version
  // Whoever is called and types the way back may be the second one, or Pave went back by itself. They read what is true, and nobody is told to stop an app that is just being saved.
  const back = state && !ends && (state.step === 'back' ? state.main : returns(state) ? state.next : !to ? state.main : undefined), did = back && await wentLast(pave, app)
  if (back && (did || state!.step !== 'latest')) throw new No(409, `${app} ${state!.step === 'latest' ? 'is back at' : 'goes back to'} ${back.version} already${did ? `: ${did}` : ''}. Is ${back.version} ill too? There is no older version to go to, so stop the app then`, '/no/already-under-way/', { ...(did ? { record: did } : {}), fix: `pave app pause ${app}` })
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
  /** At once. The ConfigMap holds one order, and the release controller looks every five seconds. So an order waits until the one before it was read: over it, and nobody would do that one. */
  const order: Handler = async job => {
    const { environment } = job.input, app = job.row.app!, { looks = 0 } = job.kept ?? {}, stand = await pave.maps.read(app, environment), there = stand?.ask?.id
    const [before] = await pave.records.sql`
      select 1 from records r join lateral (select name, input from steps where record = r.record and state in ('waiting', 'running') order by n limit 1) s on true
      where r.app = ${app} and r.state = 'open' and s.name = 'order' and s.input->>'environment' = ${environment} and (r.asked_at, r.record) < (${job.row.asked_at}, ${job.record})`
    if (looks < 20 && (before || (there && there !== orderId(job) && there !== stand.state?.asked))) return { wait: 1, for: 'the release controller, which does another order first', keep: { looks: looks + 1 } }
    await give(job, job.input.do)
    return { done: { id: orderId(job) } }
  }

  /** The line `paused: R-1101` in the cell file: it keeps a new version from starting what somebody stopped. */
  const line: Handler = async job => {
    const { environment, part, do: what } = job.input, app = job.row.app!, thing = part ? `${app}/${part}` : app, who = full(await pave.org(), job.row.person)
    // The clusters did each order at once, and here the lines follow one after the other. So the last word is what stays in Git.
    const [before] = await pave.records.sql`
      select 1 from records r join steps s on s.record = r.record and s.name = 'paused-line' and s.state in ('waiting', 'running')
      where r.app = ${app} and r.state = 'open' and s.input->>'environment' = ${environment} and (r.asked_at, r.record) < (${job.row.asked_at}, ${job.record}) limit 1`
    if (before) return { wait: 2, for: 'the line of the order before it' }
    const change: Change = {
      repository: 'platform-deployments', title: `${what === 'pause' ? 'Pause' : 'Resume'} ${thing} in ${environment}`, waits: 'the check of pave-approval',
      text: [`${who} ${what === 'pause' ? 'stopped' : 'started'} ${thing} in ${environment}.`],
      files: async main => {
        const path = cellPath(app, environment), text = await main(path)
        if (text === undefined) return {}
        const cell = parse(text) as Cell, mark = what === 'pause' ? job.record : undefined
        if (part && !cell.components[part]) return {}
        return { [path]: cellText(part ? { ...cell, components: { ...cell.components, [part]: { ...cell.components[part]!, paused: mark } } } : { ...cell, paused: mark, ...(what === 'pause' ? {} : { components: Object.fromEntries(Object.entries(cell.components).map(([name, one]) => [name, { ...one, paused: undefined }])) }) }) }
      },
    }
    // Somebody let it go on before this line was in. It stays out, or the release controller would take it for a new order and stop the app once more.
    const [later] = what !== 'pause' ? [] : await pave.records.sql<{ record: string }[]>`
      select r.record from records r join steps s on s.record = r.record and s.name = 'heard' and s.state = 'done'
      where r.app = ${app} and r.ask = 'resume' and s.input->>'environment' = ${environment} and (s.input->>'part' is null or s.input->>'part' = ${part ?? null}) and (r.asked_at, r.record) > (${job.row.asked_at}, ${job.record}) order by r.asked_at limit 1`
    if (later && !await isMerged(pave.github, job.record, change)) {
      await close(pave.github, job.record, 'platform-deployments', `${later.record} let it go on`)
      job.say('pave', 'goes-on', { environment, with: later.record })
      return { done: { nothing: true } }
    }
    const turn = await bring(pave.github, job, change)
    if ('done' in turn) job.say('pave', what === 'pause' ? 'stays-stopped' : 'goes-on', { environment, ...turn.done })
    return turn
  }

  /** Waits until the release controller did it. */
  const heard: Handler = async job => {
    const { environment } = job.input, app = job.row.app!, stand = await pave.maps.read(app, environment), id = job.results.order?.id
    if (stand && (stand.state?.asked === id || (stand.state && stand.ask?.id !== id))) { job.say('pave-releases', 'done', { environment, ...(stand.says ? { text: stand.says.text } : {}) }); return { done: {} } }
    return late(job, 10, 'the release controller', new End('failed', 'The release controller did not answer for 10 minutes. The way by hand stands in platform-clusters/by-hand'), 2)
  }

  const moved: Handler = async job => {
    const app = job.row.app!, state = (await pave.maps.read(app, 'production'))?.state, { to } = job.input
    const there = !!state && (state.main?.image === to.image || (state.next?.image === to.image && state.share === 100))
    if (!there) return late(job, 15, 'the calls to move', new End('failed', `The calls did not go back in 15 minutes. The way by hand stands in platform-clusters/by-hand`), 2)
    job.say('pave-releases', 'calls-went-back', { from: job.input.from, to: to.version })
    return { done: {} }
  }
  const git: Handler = async job => {
    const { from, to } = job.input, turn = await bring(pave.github, job, await goBack(pave, job.row.app!, to, [`${full(await pave.org(), job.row.person)} took ${job.row.app} back from ${from} to ${to.version}. Why stands in the run record.`]))
    if ('done' in turn) job.say('pave', 'git-names-it', turn.done)
    return turn
  }
  /** The older version is Latest again, and the page of the newer one says when. The reason stays in the record. */
  const pages: Handler = async job => {
    const app = job.row.app!, { from, to } = job.input, older = (await versions(pave, app)).find(one => one.version === to.version && !one.draft)
    if (older) await pave.github.with(app, { contents: 'write' }).patch(`/releases/${older.id}`, { prerelease: false, make_latest: 'true' })
    await wentBack(pave, app, from, job.record)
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

/** What Security stopped, only Security starts again. The line in Git comes a minute later, or as late as GitHub answers, so our own records count from the first second. */
export async function mayStart(pave: Pave, app: string, environment: string, cell: Cell | undefined, part: string | undefined, security: boolean): Promise<void> {
  const lines = [cell?.paused, ...(part ? [cell?.components[part]?.paused] : Object.values(cell?.components ?? {}).map(one => one.paused))].filter((line): line is string => !!line)
  const theirs = await Promise.all([...new Set(lines)].map(async record => !!(await pave.records.entries(record))[0]?.data.security)), stops = new Map<string, boolean>()
  const rows = await pave.records.sql<{ ask: string; data: { part?: string; environment?: string; security?: boolean } }[]>`
    select r.ask, e.data from records r join entries e on e.record = r.record and e.n = 1 where r.app = ${app} and r.ask in ('pause', 'resume') and r.state in ('open', 'done', 'failed') and e.data->>'environment' = ${environment} order by r.asked_at, r.record`
  for (const { ask, data } of rows) if (ask === 'pause') stops.set(data.part ?? '*', !!data.security); else if (data.part) stops.delete(data.part); else stops.clear()
  const now = [...stops].filter(([name]) => !part || name === '*' || name === part).map(([, security]) => security)
  if (!security && [...theirs, ...now].some(Boolean)) throw notYou(`Security stopped ${part ? `${app}/${part}` : app}, and only Security starts it again`, { ask: 'security' })
}
