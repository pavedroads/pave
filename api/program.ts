// Puts the pieces together: the door for calls, and the loops that go on by themselves. `main.ts` starts it with the real addresses, the tests with stand-ins.
import type { Server } from 'node:http'
import { lookSteps } from './access.ts'
import { afterTheKey } from './by-key.ts'
import { alarmNumberSteps, numberAlarms } from './alarms.ts'
import { routes } from './calls.ts'
import { alarm, alarmSteps, lookAtTroubles, turnClock } from './clock.ts'
import { createSteps } from './create.ts'
import { looksAtCopies, takeCopy } from './dependabot.ts'
import { formSteps } from './forms.ts'
import { Figures } from './figures.ts'
import { askedBy, GitHub, type Sign } from './github.ts'
import { blockSteps } from './block.ts'
import { watchTheHour } from './hour.ts'
import { imageSteps, takeImage } from './image.ts'
import type { Store as Lines } from './logs.ts'
import { lookForLeft } from './left.ts'
import { Maps } from './maps.ts'
import { News } from './news.ts'
import { orderSteps } from './orders.ts'
import { Ours, keptIn } from './ours.ts'
import { Bucket, compare, pastTheCopy, sendOutside, type Store } from './outside.ts'
import { Pave, type Settings } from './pave.ts'
import { tellEnds } from './ends.ts'
import { keepBoards } from './org-news.ts'
import { carry, tellLate } from './papers.ts'
import { comparePreviews, previewSteps, takePreview } from './preview.ts'
import type { Checker } from './proofs.ts'
import { reading } from './read.ts'
import { Records, openDatabase } from './records.ts'
import { Registry } from './registry.ts'
import { releaseSteps } from './release.ts'
import { secretSteps } from './secrets.ts'
import { door } from './server.ts'
import { Steps, onlyOne, type Handler } from './steps.ts'
import { whereItRuns } from './where.ts'
import { takeVersion, toolSteps } from './tools.ts'
import { userSteps } from './tool-users.ts'
import { whoAsks, type Settings as SignIn } from './who-asks.ts'
import { agentRoutes, agentSteps, wakeAgents } from './agents-join.ts'

export type Parts = {
  settings: Settings; database: string; github: { app: number; url?: string; sign: Sign; patience?: { long: number; short: number } }; maps: Maps; registry: Registry; proofs: Checker; signIn: SignIn; port: number
  host?: string                                                                 // the one address that answers. Without it every one does, as a cluster needs it
  outside?: Store; figures?: string; lines?: Lines; fresh?: number; log?: (line: object) => void; pace?: number          // pace: how fast the loops turn, for tests
}
export type Program = { pave: Pave; news: News; server: Server; port: number; stop: () => Promise<void> }

/** A step is found by its name, so no name may stand there twice. */
function together(...all: Record<string, Handler>[]): Record<string, Handler> {
  const names = all.flatMap(one => Object.keys(one)), twice = names.find((name, i) => names.indexOf(name) !== i)
  if (twice) throw new Error(`two steps are called ${twice}`)
  return Object.assign({}, ...all)
}

/** Everything a Pave needs, without the loops. */
export function putTogether(parts: Parts): { pave: Pave; news: News } {
  const github = new GitHub(parts.github), records = new Records(openDatabase(parts.database)), pave = new Pave({ settings: parts.settings, records, github, maps: parts.maps, registry: parts.registry, proofs: parts.proofs, ours: new Ours(github, parts.fresh, keptIn(records.sql)), figures: parts.figures ? new Figures(parts.figures, parts.fresh) : undefined, lines: parts.lines, log: parts.log })
  pave.steps = new Steps(pave.records, together(imageSteps(pave), createSteps(pave), releaseSteps(pave), orderSteps(pave), formSteps(pave), secretSteps(pave), lookSteps(pave), blockSteps(pave), alarmSteps(pave), alarmNumberSteps(pave), previewSteps(pave)), line => pave.log(line), parts.pace)
  Object.assign(pave.steps.handlers, together(pave.steps.handlers, agentSteps(pave), toolSteps(pave), userSteps(pave)))
  return { pave, news: new News(pave, { image: takeImage(pave), preview: takePreview(pave), copy: takeCopy(pave), version: takeVersion(pave) }, parts.pace) }
}

/** Security hears of a record that is missing or was changed, at once. */
export async function nightly(pave: Pave, bucket: Bucket): Promise<void> {
  await sendOutside(pave, bucket)
  const wrong = await compare(pave, bucket)
  if (wrong.length > 0) await alarm(pave, 'Our run records and their copy outside differ', 'security', { soon: true, lines: wrong.slice(0, 20) })
}

export async function start(parts: Parts): Promise<Program> {
  const { pave, news } = putTogether(parts), { pace = 1 } = parts, server = door(pave, whoAsks(parts.signIn), [...routes, ...reading, ...agentRoutes])
  // Before the first ask gets a number. A silent copy holds nobody up.
  if (parts.outside) await Promise.race([pastTheCopy(pave, new Bucket(parts.outside)), new Promise<void>((_, late) => setTimeout(() => late(new Error('The copy of the records takes too long')), 15_000).unref())]).catch(error => pave.log({ level: 'warn', text: error.message }))
  await new Promise<void>(done => server.listen(parts.port, parts.host, done))
  let stopped = false
  const waiting = new Set<() => void>(), wait = (seconds: number) => new Promise<void>(done => {
    const end = () => { clearTimeout(timer); waiting.delete(end); done() }, timer = setTimeout(end, stopped ? 0 : seconds * 1000 * pace)
    waiting.add(end)
  })
  const loop = async (name: string, seconds: number, work: () => Promise<unknown>) => {
    while (!stopped) {
      try { await askedBy(name, work); if (name !== 'github') await pave.heard(name) } catch (error: any) { if (!stopped) pave.log({ level: 'warn', loop: name, text: error.message }) }
      await wait(seconds)
    }
  }

  // Two of us may run side by side while a new version starts. Both answer calls, and only one works on steps.
  const works = (async () => {
    let lock = await onlyOne(pave.records.sql)
    while (!lock.mine && !stopped) { await wait(5); lock = await onlyOne(pave.records.sql) }
    if (stopped) return lock.release()
    pave.log({ level: 'info', text: 'works on steps' })
    const bucket = parts.outside && new Bucket(parts.outside)
    await Promise.all([
      loop('steps', 2, async () => { await lock.alive(); await pave.steps.look() }), loop('agents', 60, () => wakeAgents(pave)),
      loop('where', 5, whereItRuns(pave, pace)),
      loop('github', 5, () => news.look()),
      loop('releases', 5, async () => afterTheKey(pave, await pave.maps.all())),
      loop('troubles', 60, () => lookAtTroubles(pave)),
      loop('alarms', 60, () => numberAlarms(pave)),
      loop('left', 60, () => lookForLeft(pave)),
      loop('papers', 5, () => carry(pave)),
      loop('late orders', 20, () => tellLate(pave)),
      loop('previews', 60, () => comparePreviews(pave)),
      loop('dependabot', 300, looksAtCopies(pave)),
      ...(bucket ? [loop('outside', 5, () => sendOutside(pave, bucket)), loop('boards', 900, () => keepBoards(pave, bucket))] : []),
      loop('hour', 60, watchTheHour(pave)),
      loop('clock', 60, () => turnClock(pave, [...(bucket ? [{ name: 'records', at: '02:00', work: () => nightly(pave, bucket) }] : []), { name: 'ends', at: '08:00', work: () => tellEnds(pave) }])),
    ])
    await lock.release()
  })()

  const stop = async () => {
    if (stopped) return
    stopped = true
    for (const end of waiting) end()
    server.closeAllConnections()
    await new Promise<void>(done => server.close(() => done()))
    await Promise.all([pave.steps.stop(), works])
    await pave.records.sql.end({ timeout: 2 })
  }
  return { pave, news, server, port: (server.address() as { port: number }).port, stop }
}
