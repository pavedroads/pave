// pave app run: the app on this laptop, with a small database of its own and made-up secrets (decisions 157, 211, 223 and 226).
import { randomBytes } from 'node:crypto'
import { rmSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { appHere, type App, type Component } from '../app-file.ts'
import type { Input, Output } from '../commands.ts'
import { compared } from './check.ts'
import { onLaptop } from '../ends.ts'
import { home, writeAlone } from '../kept.ts'
import { front, type Front } from '../run/front.ts'
import { build, dockerfileOf, start, startCommand, type Running } from '../run/program.ts'
import { endPrograms, writeDown } from '../run/leftovers.ts'
import * as stores from '../run/stores.ts'
import { adding, callers, cluster, forOurPeople, personLine, play } from '../run/ways.ts'
import { bold, dim, green, list, plain, red } from '../say.ts'
import { signedIn } from '../sign-in.ts'

type Ends = (() => unknown)[]
type Say = (line: string) => void

export async function run({ flags, say }: Input): Promise<Output> {
  const { folder, text, app } = appHere()
  if (flags.stop) return { body: { stopped: await endPrograms(app.name, { all: true }) + stores.stopAll(app.name) }, lines: ['Nothing of this app runs here now. Its data stays for the next time.'] }
  // What a run left behind that was killed.
  await endPrograms(app.name, { all: false })
  // A mistake in the file is said in the words of pave app check, before anything starts.
  const [wrong] = compared({ folder, text }, undefined).body.problems
  if (wrong) throw onLaptop(`${wrong.file} line ${wrong.line}: ${wrong.message}`, 'pave app check says all that is wrong.')
  const chosen = choose(app, flags.component), onlyJobs = chosen.every(([, c]) => c.type === 'job')
  const command = startCommand(dockerfileOf(folder))
  const ends: Ends = []
  let over = false
  const stopped = new Promise<number>(done => { for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => { over = true; done(0) }) })
  try {
    build(folder, line => say(dim(line)))
    const kept = await theStores(app, chosen, !!flags.fresh, say, ends)
    const ways = await theWays(folder, chosen, say, ends)
    const { keys, pass } = cluster()
    const running: Running[] = [], fronts: Front[] = [], written: (() => void)[] = []
    ends.push(async () => { await Promise.all(running.map(it => it.stop())); for (const it of [...fronts.map(it => it.close), ...written]) it() })
    // Without a sign-in it is one of our invented people, so the page can be tried all the same.
    const person = signedIn()?.account ?? 'leila-haddad'
    for (const [name, component] of chosen) {
      const it = fronts[fronts.push(await front(8080 + fronts.length)) - 1]
      if (forOurPeople(component.openTo)) {
        const door = await adding(it.behind, theirs => ({ ...theirs, [personLine]: person }))
        ends.push(door.stop)
        it.to = door.port
      }
      if (usedInside(app, name)) {
        const way = await adding(it.behind, theirs => ({ authorization: `Bearer ${pass(app.name, app.name)}`, ...theirs }))
        ends.push(way.stop)
        ways.set(name, `http://127.0.0.1:${way.port}`)
      }
    }
    let waiting = flags.component ? [] : kept
    for (const [name, component] of chosen) {
      const { port, behind } = fronts[running.length]
      const it = start(folder, name, [...command, name], {
        PORT: String(behind), LISTEN_ON: '127.0.0.1', ...addresses(app.name, name, component, kept, ways), ...component.settings, ...component.environments?.development?.settings, ...madeUp(component),
        ...(callers(component.openTo).length || usedInside(app, name) ? { CALLER_KEYS: keys } : {}),
      }, line => say(`${dim(name)} ${readable(line)}`))
      running.push(it)
      if (it.child.pid) written.push(writeDown(app.name, name, it.child.pid))
      if (component.type === 'job') continue
      if (!await well(behind, it, () => over)) break
      say(`${green('running')} ${name} ${answers(component) ? bold(`http://localhost:${port}`) : ''}`.trim())
      if (forOurPeople(component.openTo)) say(`  you are ${person} there`)
      readyCalls(app, component, port, pass, say, ends)
      // Whoever uses a database has made its tables by now.
      const theirs = waiting.filter(store => component.uses?.includes(store.name))
      for (const store of theirs) if (stores.testData(folder, store)) say(dim(`test data from tables/test-data.sql is in ${store.name}`))
      waiting = waiting.filter(store => !theirs.includes(store))
    }
    // Everything ends when one component does, or when somebody stops it. Jobs end by themselves.
    const ended = onlyJobs ? Promise.all(running.map(it => it.ended)).then(codes => Math.max(...codes)) : Promise.race(running.map(it => it.ended.then(code => code || 1)))
    if (!onlyJobs && !over && running.every(it => it.child.exitCode === null)) say(dim('Stop it with Ctrl+C. The data stays for the next time.'))
    if (await Promise.race([stopped, ended]) !== 0 && !over) throw onLaptop(`${list(running.filter(it => it.child.exitCode !== null).map(it => it.name))} stopped by itself.`, 'Its last lines above say why.')
  } finally { for (const end of ends.reverse()) await end() }
  return { body: { stopped: true }, lines: [onlyJobs ? 'Done.' : 'Stopped.'] }
}

/** The components to start: those that answer first, because they make the tables. A job runs only when somebody names it. */
function choose(app: App, name: string | undefined): [string, Component][] {
  const all = Object.entries(app.components ?? {})
  const named = all.filter(([known]) => known === name)
  if (name && !named.length) throw onLaptop(`${app.name} has no component called ${name}.`, `It has ${list(all.map(([known]) => known))}.`)
  if (name) return named
  const now = all.filter(([, c]) => c.type !== 'job').sort(([, a], [, b]) => Number(answers(b)) - Number(answers(a)))
  if (!now.length) throw onLaptop(`${app.name} has only jobs.`, `Start one: pave app run --component ${all[0]?.[0]}`)
  return now
}
const answers = (component: Component) => component.type !== 'worker'
/** Does another component of this app use this one? */
const usedInside = (app: App, name: string) => Object.values(app.components).some(other => other.uses?.includes(name))

async function theStores(app: App, chosen: [string, Component][], fresh: boolean, say: Say, ends: Ends): Promise<stores.Store[]> {
  const names = [...new Set(chosen.flatMap(([, c]) => c.uses ?? []))].filter(name => app.resources?.[name])
  if (!names.length) return []
  stores.needsDocker()
  if (fresh) stores.forget(app)
  const started: stores.Store[] = []
  ends.push(() => stores.stop(started.map(store => store.container)))
  for (const name of names) {
    const store = await stores.start(app, name, say)
    started.push(store)
    say(`${green('running')} ${name}, ${store.type === 'files' ? 'files' : `a ${store.type}`} of your own${store.fresh ? '' : ', with the data of last time'}`)
  }
  return started
}

/** An address for every app and partner that these components call. The team plays them. */
async function theWays(folder: string, chosen: [string, Component][], say: Say, ends: Ends): Promise<Map<string, string>> {
  const ways = new Map<string, string>()
  for (const called of new Set(chosen.flatMap(([, c]) => c.calls ?? []))) {
    const name = called.replace(/^partner\//, ''), way = await play(folder, name)
    ends.push(way.stop)
    ways.set(called, way.url)
    say(dim(way.played ? `tests/stand-ins/${name}.json plays ${name}` : `nobody plays ${name} yet, so calls to it fail. Write its answers into tests/stand-ins/${name}.json`))
  }
  return ways
}

/** Puts a pass for each app that may call into a file of its own, and says how to call with it. */
function readyCalls(app: App, component: Component, port: number, pass: (caller: string, called: string) => string, say: Say, ends: Ends): void {
  for (const caller of callers(component.openTo)) {
    const file = join(home(), 'run', app.name, caller)
    writeAlone(file, `Authorization: Bearer ${pass(caller, app.name)}\n`)
    ends.push(() => rmSync(file, { force: true }))
    say(`  as ${caller}: curl -H @${file} http://localhost:${port}/`)
  }
}

const capitals = (name: string) => name.replaceAll('-', '_').toUpperCase()
const addresses = (app: string, part: string, component: Component, kept: stores.Store[], ways: Map<string, string>) => Object.fromEntries([
  ...(component.uses ?? []).map(name => [name, ways.get(name) ?? stores.addressFor(kept.find(store => store.name === name), `${app}-${part}`)]),
  ...(component.calls ?? []).map(name => [name.replace(/^partner\//, ''), ways.get(name)]),
].filter(([, url]) => url).map(([name, url]) => [`${capitals(name!)}_URL`, url!]))

/** No key of ours is on a laptop. The word says so to whoever finds it in a log. One name has one value in all components. */
const values = new Map<string, string>()
const madeUp = (component: Component) => Object.fromEntries((component.secrets ?? []).map(name => {
  if (!values.has(name)) values.set(name, `made-up-${randomBytes(12).toString('hex')}`)
  return [name, values.get(name)]
}))

/** Asks /health until the app says it is well, as our clusters do. */
async function well(port: number, it: Running, over: () => boolean): Promise<boolean> {
  for (const end = Date.now() + 60_000; Date.now() < end;) {
    if (over() || it.child.exitCode !== null || it.child.signalCode) return false
    if (await new Promise<boolean>(done => request({ host: '127.0.0.1', port, path: '/health', timeout: 2000 }, answer => { answer.resume(); done(answer.statusCode === 200) }).on('error', () => done(false)).end())) return true
    await new Promise(done => setTimeout(done, 200))
  }
  throw onLaptop(`${it.name} did not answer at /health within a minute.`, 'Its lines above say why. Our clusters ask the same address before anybody is sent to a new version.')
}

/** The lines of our starter code are JSON. A person reads: call, method GET, route /refunds/:id, status 200, ms 3. The port is the one behind ours, so nobody needs it. */
export function readable(line: string): string {
  let said: Record<string, unknown>
  try { said = JSON.parse(line) } catch { return line }
  if (typeof said?.event !== 'string') return line
  const { event, level, time: _time, component: _component, trace: _trace, span: _span, port: _port, ...rest } = said
  const text = plain([event, ...Object.entries(rest).map(([name, value]) => `${name} ${value}`)].join(', '))
  return level === 'error' ? red(text) : text
}
