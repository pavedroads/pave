// pave app run: the app on this laptop, with a small database of its own and made-up secrets (decisions 157 and 211).
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { appHere, type App, type Component } from '../app-file.ts'
import type { Input, Output } from '../commands.ts'
import { yours } from '../ends.ts'
import { build, dockerfileOf, start, startCommand, type Running } from '../run/program.ts'
import * as stores from '../run/stores.ts'
import { toDevelopment, toNobody } from '../run/ways.ts'
import { bold, dim, green, list } from '../say.ts'
import { signedIn } from '../sign-in.ts'

export async function run({ flags, say }: Input): Promise<Output> {
  const { folder, app } = appHere()
  if (flags.stop) {
    const there = stores.running(app.name)
    stores.stop(there)
    return { body: { stopped: there.length }, lines: [there.length ? 'Stopped. The data stays for the next time.' : 'Nothing runs here.'] }
  }
  const chosen = choose(app, flags.component)
  const command = startCommand(dockerfileOf(folder))
  const ends: (() => void)[] = []
  const stopped = new Promise<void>(done => { for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => done()) })
  try {
    build(folder, line => say(dim(line)))
    const kept = await theStores(app, chosen, !!flags.fresh, say, ends)
    const ways = await theWays(folder, chosen, say, ends)
    const running: Running[] = []
    ends.push(() => { for (const { child } of running) child.kill() })
    let waiting = kept.filter(store => store.fresh)
    for (const [name, component] of chosen) {
      const port = await freePort(8080 + running.length)
      const env = { PORT: String(port), ...addresses(component, kept, ways), ...component.settings, ...component.environments?.development?.settings, ...madeUp(component) }
      const it = start(folder, name, [...command, name], env, line => say(`${dim(name)} ${line}`))
      running.push(it)
      if (component.type === 'job') continue
      if (!await well(port, it, stopped)) break
      say(`${green('running')} ${name} ${answers(component) ? bold(`http://localhost:${port}`) : ''}`.trim())
      for (const store of waiting) if (stores.testData(folder, store)) say(dim(`test data from tables/test-data.sql is in ${store.name}`))
      waiting = []
    }
    if (running.some(it => it.child.exitCode === null)) say(dim('Stop it with Ctrl+C. The data stays for the next time.'))
    const code = await Promise.race([stopped.then(() => 0), Promise.all(running.map(it => it.ended)).then(codes => Math.max(...codes)), ...running.filter((_, k) => chosen[k][1].type !== 'job').map(it => it.ended.then(code => code || 1))])
    if (code !== 0) throw yours(`${list(running.filter(it => it.child.exitCode).map(it => it.name)) || 'The app'} stopped by itself.`, 'Its last lines above say why.')
    return { body: { stopped: true }, lines: [chosen.every(([, c]) => c.type === 'job') ? 'Done.' : 'Stopped.'] }
  } finally { for (const end of ends.reverse()) end() }
}

/** The components to start: those that answer first, because they make the tables. A job runs only when somebody names it. */
function choose(app: App, name: string | undefined): [string, Component][] {
  const all = Object.entries(app.components ?? {})
  if (name) return all.filter(([known]) => known === name).length ? all.filter(([known]) => known === name) : (() => { throw yours(`${app.name} has no component called ${name}.`, `It has ${list(all.map(([known]) => known))}.`) })()
  const now = all.filter(([, c]) => c.type !== 'job').sort(([, a], [, b]) => Number(answers(b)) - Number(answers(a)))
  if (!now.length) throw yours(`${app.name} has only jobs.`, `Start one: pave app run --component ${all[0]?.[0]}`)
  return now
}
const answers = (component: Component) => component.type !== 'worker'

async function theStores(app: App, chosen: [string, Component][], fresh: boolean, say: (line: string) => void, ends: (() => void)[]): Promise<stores.Store[]> {
  const names = [...new Set(chosen.flatMap(([, c]) => c.uses ?? []))].filter(name => app.resources?.[name])
  if (!names.length) return []
  stores.needsDocker()
  if (fresh) stores.forget(app)
  const started: stores.Store[] = []
  ends.push(() => stores.stop(started.map(store => store.container)))
  for (const name of names) {
    const store = await stores.start(app, name, say)
    started.push(store)
    say(`${green('running')} ${name}, a ${app.resources![name].type} of your own${store.fresh ? '' : ', with the data of last time'}`)
  }
  return started
}

/** An address for every app and partner that these components call. */
async function theWays(folder: string, chosen: [string, Component][], say: (line: string) => void, ends: (() => void)[]): Promise<Map<string, string>> {
  const ways = new Map<string, string>()
  const person = signedIn()?.account
  for (const called of new Set(chosen.flatMap(([, c]) => c.calls ?? []))) {
    if (called.startsWith('partner/')) ways.set(called, await partner(folder, called.slice(8), say, ends))
    else {
      const way = await toDevelopment(called, person ?? 'somebody')
      ends.push(way.stop)
      ways.set(called, way.url)
      say(dim(`calls to ${called} go to development${person ? `, as ${person}` : '. Sign in first, so that it knows who calls: pave login'}`))
    }
  }
  return ways
}

/** A partner is played by a small program of the app, or by nobody. */
async function partner(folder: string, name: string, say: (line: string) => void, ends: (() => void)[]): Promise<string> {
  const file = [`stand-ins/${name}.ts`, `stand-ins/${name}.js`].find(path => existsSync(join(folder, path)))
  if (!file) {
    const way = await toNobody(name)
    ends.push(way.stop)
    say(dim(`calls to ${name} fail: no laptop reaches a partner. Your own stand-in goes into stand-ins/${name}.ts`))
    return way.url
  }
  const port = await freePort(8180)
  const it = start(folder, name, ['node', file], { PORT: String(port) }, line => say(`${dim(name)} ${line}`))
  ends.push(() => it.child.kill())
  say(dim(`${file} plays ${name}`))
  return `http://127.0.0.1:${port}`
}

const capitals = (name: string) => name.replaceAll('-', '_').toUpperCase()
const addresses = (component: Component, kept: stores.Store[], ways: Map<string, string>) => Object.fromEntries([
  ...(component.uses ?? []).map(name => [name, kept.find(store => store.name === name)?.url]),
  ...(component.calls ?? []).map(name => [name.replace(/^partner\//, ''), ways.get(name)]),
].filter(([, url]) => url).map(([name, url]) => [`${capitals(name!)}_URL`, url!]))

/** No key of ours is on a laptop. The word says so to whoever finds it in a log. */
const madeUp = (component: Component) => Object.fromEntries((component.secrets ?? []).map(name => [name, `made-up-${randomBytes(12).toString('hex')}`]))

/** The first free port from this one on, so that the address is the same each day. */
function freePort(from: number): Promise<number> {
  return new Promise(done => {
    const server = createServer().once('error', () => done(freePort(from + 1)))
    server.listen(from, '127.0.0.1', () => server.close(() => done(from)))
  })
}

/** Asks /health until the app says it is well, as our clusters do. */
async function well(port: number, it: Running, stopped: Promise<void>): Promise<boolean> {
  let over = false
  void Promise.race([stopped, it.ended]).then(() => { over = true })
  for (const end = Date.now() + 60_000; Date.now() < end && !over;) {
    if (await new Promise<boolean>(done => request({ host: '127.0.0.1', port, path: '/health', timeout: 2000 }, answer => { answer.resume(); done(answer.statusCode === 200) }).on('error', () => done(false)).end())) return true
    await new Promise(done => setTimeout(done, 200))
  }
  if (over) return false
  throw yours(`${it.name} did not answer at /health within a minute.`, 'Its lines above say why. Our clusters ask the same address before anybody is sent to a new version.')
}
