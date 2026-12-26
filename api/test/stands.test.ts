// What people read while a version goes to every customer, and while one goes back. The release controller itself takes every step here,
// and four places say it: the page of the app, the page of its team, `pave app status` and the tab Releases. Each row of the tables is one step.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test, type TestContext } from 'node:test'
import { firstState, type Cell, type Release, type State } from '../../cells/cells.ts'
import { statusLines } from '../../command/do/app.ts'
import { cellNamespace } from '../../cells/names.ts'
import { ask, elsewhere, production, type Calls, type Facts } from '../../releases/releases.ts'
import { cellOf, cellText, readApp } from '../cell.ts'
import { nameOf } from '../maps.ts'
import { clock, runsNow } from '../stands.ts'
import { StandInStore } from './figures-store.ts'
import { appFile, world } from './world.ts'

const image = (letter: string) => `sha256:${letter.repeat(64)}`, MINUTE = 60_000
const count = (all: number, bad: number, slow = 0.1) => ({ all, bad, slow })
const WELL: Calls = { api: { old: count(1350, 2), fresh: count(250, 0), goal: 0.5 } }, WORSE: Calls = { api: { old: count(1350, 2), fresh: count(150, 6), goal: 0.5 } }
const seen = new Set<string>()

/** refunds in one place, with the real release controller. Its clock ends at this moment, so what it wrote ten minutes ago is ten minutes old. */
async function scene(t: TestContext, environment: 'production' | 'staging' = 'production', figures?: string) {
  const w = await world(t), cell = (version: string, letter: string): Cell => cellOf({ app: readApp(appFile('refunds', 'checkout', '    openTo: [public]\n')), environment, version, image: image(letter), record: 'R-1', versions: { api: '3.1.0' } } as any)
  const v100 = cell('v1.0.0', 'a'), v110 = cell('v1.1.0', 'b'), page = (version: string, letter: string, prerelease: boolean) => ({ id: ++w.github.count, tag_name: version, name: version, body: `A change\n\nImage: ghcr.io/pavedroads/refunds@${image(letter)}\nCommit: ${w.github.main('product-api-refunds').sha}\nRun record: R-1\n`, draft: false, prerelease, target_commitish: 'main', published_at: '2026-12-25T05:00:00Z' })
  if (figures) w.parts.figures = figures
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() }); w.github.addRepo('product-api-payments', {}); w.github.addRepo('product-api-payouts', {})
  const old = page('v1.0.0', 'a', false)
  w.github.commit('product-api-refunds', { 'src/more.ts': 'later' }, 'A change')
  w.github.repo('product-api-refunds').releases.push(page('v1.1.0', 'b', true), old)
  const program = await w.start(), map = () => w.kube.maps.get(nameOf('refunds', environment))!.data
  let state = firstState(new Date(Date.now()).toISOString()), now = Date.now(), facts: Partial<Facts> = {}
  const it = {
    w, program,
    /** Git names this version. Its component that answers calls changes with it, as in every real release. */
    wish: (which: Cell) => {
      w.github.commit('platform-deployments', { [`apps/refunds/${environment}.yaml`]: cellText(which) }); w.kube.wish(which)
      const wish = JSON.parse(map().wish!)
      wish.release.parts.api = { ...wish.release.parts.api, kind: 'answers', main: `api-${which.version}`, next: `api-next-${which.version}` }
      map().wish = JSON.stringify(wish)
    },
    v100, v110,
    /** The controller looks `minutes` later, and finds this. What it found before stays true. */
    look: (more: Partial<Facts> = {}, minutes = 0) => {
      now += Math.max(5000, minutes * MINUTE); facts = { ...facts, ...more }
      const wish: Release = JSON.parse(map().wish!).release, all: Facts = { now: new Date(now), figures: true, engine: true, mainReady: true, nextReady: true, shared: true, runs: {}, before: [], calls: WELL, ...facts }
      it.keep((environment === 'production' ? production : elsewhere)(state, wish, all))
    },
    asks: (what: 'rollback' | 'pause' | 'resume' | 'retire', part?: string) => { now += 5000; it.keep(ask(state, { id: `R-${now}`, do: what, by: 'chloe-dubois', ...(part ? { part } : {}) }, { now: new Date(now) } as Facts)) },
    keep: ({ state: next, say }: { state: State; say?: string }) => {
      state = next; seen.add(next.step)
      const late = Date.now() - now, moved = (at: string) => (at ? new Date(Date.parse(at) + late).toISOString() : at)
      w.kube.state('refunds', environment, { ...state, since: moved(state.since), ill: moved(state.ill) }, say)
    },
    call: async (path: string) => (await w.call(program, 'leila-haddad', 'GET', path)).body,
    /** The four places, as short as they can be said. */
    read: async (): Promise<{ app: string[]; team: string; status: string[]; releases: string }> => {
      const [app, team, releases] = await Promise.all(['/v1/apps/refunds', '/v1/teams/checkout', '/v1/apps/refunds/releases'].map(it.call)), here = { ...app, promise: undefined, cost: undefined, runs: { places: app.runs.places.filter((one: any) => one.environment === environment) } }
      const word = ({ version, share, healthy, says, waitsFor }: any) => [version, share, healthy === undefined ? undefined : healthy ? 'well' : 'ILL', waitsFor && `waits for ${waitsFor}`, says && `"${says}"`].filter(one => one !== undefined).join(' ')
      return { app: here.runs.places.map(word), team: word(team.apps.find((one: any) => one.name === 'refunds')), status: statusLines({ ...here, lastChange: undefined, open: [] }).map(line => line.replace(new RegExp(`^${environment} +`), '')), releases: releases.versions.map((one: any) => `${one.version} ${one.word} ${one.share}`).join(', ') }
    },
  }
  return it
}
const TAB = (fresh: number, old: number) => `v1.1.0 Pre-release ${fresh}, v1.0.0 Latest ${old}`

test('Every step of a release: who has the calls, how each version is, and what starts beside it', async t => {
  const s = await scene(t), row = async (step: string, app: string[], team: string, status: string[], releases: string) => assert.deepEqual({ step: s.w.kube.maps.get(nameOf('refunds', 'production')) && JSON.parse(s.w.kube.maps.get(nameOf('refunds', 'production'))!.data.state ?? '{"step":"none"}').step, ...await s.read() }, { step, app, team, status, releases }, step)
  s.wish(s.v100)
  await row('none', ['v1.0.0 "v1.0.0 starts"'], 'v1.0.0 "v1.0.0 starts"', ['v1.0.0 starts'], 'v1.1.0 Pre-release 0, v1.0.0 Older 0')

  s.look({ mainReady: false })
  const starts = 'v1.0.0 starts. Nobody can call it until it was healthy for ten minutes'
  await row('closed', [`v1.0.0 0 "${starts}"`], `v1.0.0 0 "${starts}"`, [`${starts}, 0 of 100 calls`], TAB(0, 0))
  s.look({}, 11)
  await row('closed', [`v1.0.0 0 ILL "${starts}"`], `v1.0.0 0 ILL "${starts}"`, [`v1.0.0 not healthy, 0 of 100 calls. ${starts}`], TAB(0, 0))
  s.look({ mainReady: true })
  const opens = `nobody can call it yet. It opens at ${new Date(Date.now() + 10 * MINUTE).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}, after ten healthy minutes`
  await row('closed', [`v1.0.0 0 well "${opens}"`], `v1.0.0 0 well "${opens}"`, [`v1.0.0 healthy, 0 of 100 calls. N${opens.slice(1)}`], TAB(0, 0))
  s.look({}, 11)
  const alone = ['v1.0.0 100 well', 'v1.0.0 healthy'] as const
  await row('latest', [alone[0]], alone[0], [alone[1]], TAB(0, 100))
  s.look({}, 1)
  await row('latest', [alone[0]], alone[0], [alone[1]], TAB(0, 100))

  // The next version. Whoever looks reads every time that v1.0.0 is well, until it has no calls any more.
  s.wish(s.v110); s.look({ before: ['payments'], nextReady: false })
  await row('latest', ['v1.0.0 100 well "v1.1.0 waits until the release of payments has ended"'], 'v1.0.0 100 well "v1.1.0 waits until the release of payments has ended"', ['v1.0.0 healthy. v1.1.0 waits until the release of payments has ended'], TAB(0, 100))
  s.look({ before: [] })
  await row('starting', [alone[0], 'v1.1.0 0 "v1.1.0 starts beside v1.0.0"'], 'v1.0.0 100 well "v1.1.0 starts beside v1.0.0"', [alone[1], 'v1.1.0 starts beside v1.0.0, 0 of 100 calls'], TAB(0, 100))
  s.look({}, 5)
  await row('starting', [alone[0], 'v1.1.0 0 "v1.1.0 starts beside v1.0.0"'], 'v1.0.0 100 well "v1.1.0 starts beside v1.0.0"', [alone[1], 'v1.1.0 starts beside v1.0.0, 0 of 100 calls'], TAB(0, 100))
  s.look({ nextReady: true }); s.look({ nextReady: false })
  await row('starting', [alone[0], 'v1.1.0 0 ILL "v1.1.0 starts beside v1.0.0"'], 'v1.0.0 100 well "v1.1.0 starts beside v1.0.0"', [alone[1], 'v1.1.0 not healthy, 0 of 100 calls. v1.1.0 starts beside v1.0.0'], TAB(0, 100))
  s.look({ nextReady: true }); s.look()
  await row('ten', ['v1.0.0 90 well', 'v1.1.0 10 well'], 'v1.0.0 90 well "v1.1.0 gets 10 of 100 calls"', ['v1.0.0 healthy, 90 of 100 calls', 'v1.1.0 healthy, 10 of 100 calls'], TAB(10, 90))
  s.look(); s.look({ nextReady: false }, 1)
  await row('ten', ['v1.0.0 90 well', 'v1.1.0 10 ILL'], 'v1.0.0 90 well "v1.1.0 gets 10 of 100 calls, and is not healthy"', ['v1.0.0 healthy, 90 of 100 calls', 'v1.1.0 not healthy, 10 of 100 calls'], TAB(10, 90))
  s.look({ nextReady: true }); s.look({}, 11)
  await row('fifty', ['v1.0.0 50 well', 'v1.1.0 50 well'], 'v1.0.0 50 well "v1.1.0 gets 50 of 100 calls"', ['v1.0.0 healthy, 50 of 100 calls', 'v1.1.0 healthy, 50 of 100 calls'], TAB(50, 50))
  s.look(); s.look({}, 11)
  const over = ['v1.1.0 100 well', 'v1.1.0 healthy'] as const
  for (const step of ['all', 'settling', 'moving']) {
    await row(step, [over[0]], over[0], [over[1]], TAB(100, 0))
    s.look({}, 1); s.look({}, step === 'all' ? 31 : 0)
  }
  s.w.github.repo('product-api-refunds').releases[0]!.prerelease = false
  await row('latest', [over[0]], over[0], [over[1]], 'v1.1.0 Latest 100, v1.0.0 Older 0')
  s.look({ mainReady: false }); s.look({}, 2)
  await row('latest', ['v1.1.0 100 ILL'], 'v1.1.0 100 ILL', ['v1.1.0 not healthy'], 'v1.1.0 Latest 100, v1.0.0 Older 0')
})

test('Every step of going back: who has the calls, and what was taken back', async t => {
  const s = await scene(t), step = () => JSON.parse(s.w.kube.maps.get(nameOf('refunds', 'production'))!.data.state!).step as string
  const row = async (what: string, app: string[], team: string, status: string[], releases: string) => assert.deepEqual({ step: step(), ...await s.read() }, { step: what, app, team, status, releases }, what)
  const latest = (version: Cell) => { s.wish(version); for (const minutes of [0, 0, 0, 11, 0, 11, 0, 11, 0, 31, 0, 0, 0, 0]) s.look({}, minutes); assert.equal(step(), 'latest') }
  latest(s.v100)

  // By itself. The sentence of the controller names the reason, and stays until Git names v1.0.0 again.
  s.wish(s.v110); s.look(); s.look(); s.look(); s.look({ calls: WORSE }, 1)
  const why = 'every call goes back to v1.0.0, because api failed 6 of 150 calls, and the old one 2 of 1350 (v1.1.0)', gone = [`v1.0.0 100 well "${why}"`, `v1.0.0 healthy. E${why.slice(1)}`] as const
  await row('back', [gone[0]], gone[0], [gone[1]], TAB(0, 100))
  s.look({ calls: WELL }); s.look()
  await row('latest', [gone[0]], gone[0], [gone[1]], TAB(0, 100))
  s.wish(s.v100); s.look()
  await row('latest', ['v1.0.0 100 well'], 'v1.0.0 100 well', ['v1.0.0 healthy'], TAB(0, 100))

  // Without figures nobody can see how the new one does.
  s.wish(s.v110); s.look(); s.look(); s.look(); s.look({ figures: false })
  await row('silent', ['v1.0.0 100 well', 'v1.1.0 0 "no figures for five minutes, so every call goes to v1.0.0"'], 'v1.0.0 100 well "no figures for five minutes, so every call goes to v1.0.0"', ['v1.0.0 healthy', 'v1.1.0: no figures for five minutes, so every call goes to v1.0.0, 0 of 100 calls'], TAB(0, 100))
  s.look({ figures: true })
  assert.equal(step(), 'ten')
  s.asks('rollback')
  const person = 'every call goes back to v1.0.0, because a person asked for it (v1.1.0)'
  await row('back', [`v1.0.0 100 well "${person}"`], `v1.0.0 100 well "${person}"`, [`v1.0.0 healthy. E${person.slice(1)}`], TAB(0, 100))
  s.look({ shared: false }, 6)
  const stuck = 'every call should be with v1.0.0, and its programs or its doors do not follow'
  await row('back', [`v1.0.0 100 ILL "${stuck}"`], `v1.0.0 100 ILL "${stuck}"`, [`v1.0.0 not healthy. E${stuck.slice(1)}`], TAB(0, 100))
  s.look({ shared: true }); s.wish(s.v100); s.look()

  // Hours after the release had ended. The handbook sends whoever is on call to exactly these pages.
  latest(s.v110); s.w.github.repo('product-api-refunds').releases[0]!.prerelease = false
  s.asks('rollback')
  const begins = 'v1.0.0 starts beside v1.1.0, then every call goes to it (chloe-dubois)'
  await row('returning', ['v1.1.0 100', `v1.0.0 0 "${begins}"`], `v1.1.0 100 "${begins}"`, ['v1.1.0 has every call', `${begins}, 0 of 100 calls`], 'v1.1.0 Latest 100, v1.0.0 Older 0')
  s.look(); s.look()
  const again = 'every call goes to v1.0.0 again, and v1.1.0 was taken back', back = [`v1.0.0 100 well "${again}"`, `v1.0.0 healthy. E${again.slice(1)}`] as const
  for (const what of ['returned', 'settling', 'moving']) {
    await row(what, [back[0]], back[0], [back[1]], 'v1.1.0 Older 0, v1.0.0 Latest 100')
    s.look({}, 2)
  }
  await row('latest', ['v1.0.0 100 well "v1.1.0 was taken back"'], 'v1.0.0 100 well "v1.1.0 was taken back"', ['v1.0.0 healthy. v1.1.0 was taken back'], 'v1.1.0 Older 0, v1.0.0 Latest 100')
  s.wish(s.v100); s.look()
  await row('latest', ['v1.0.0 100 well'], 'v1.0.0 100 well', ['v1.0.0 healthy'], 'v1.1.0 Older 0, v1.0.0 Latest 100')

  s.asks('pause')
  await row('latest', ['v1.0.0 0 ILL waits for somebody to let it go on'], 'v1.0.0 0 ILL waits for somebody to let it go on', ['v1.0.0 waits for somebody to let it go on'], 'v1.1.0 Older 0, v1.0.0 Latest 0')
  s.asks('resume'); s.look(); s.asks('pause', 'api')
  await row('latest', ['v1.0.0 100 well waits for somebody to let api go on'], 'v1.0.0 100 well waits for somebody to let api go on', ['v1.0.0 healthy, waits for somebody to let api go on'], 'v1.1.0 Older 0, v1.0.0 Latest 100')
  s.asks('retire')
  await row('retired', ['v1.0.0 0 "the app is closed and stopped, and its data is kept (chloe-dubois)"'], 'v1.0.0 0 "the app is closed and stopped, and its data is kept (chloe-dubois)"', ['v1.0.0: the app is closed and stopped, and its data is kept (chloe-dubois), 0 of 100 calls'], 'v1.1.0 Older 0, v1.0.0 Latest 0')
})

test('In staging a version that starts is not ill, and one that fell is', async t => {
  const s = await scene(t, 'staging'), row = async (what: string, app: string, status: string) => assert.deepEqual([JSON.parse(s.w.kube.maps.get(nameOf('refunds', 'staging'))!.data.state!).step, ...(await s.read()).app, ...(await s.read()).status], [what, app, status])
  s.wish(s.v100); s.look({ mainReady: false })
  await row('checking', 'v1.0.0 "v1.0.0 starts"', 'v1.0.0 starts')
  s.look({ mainReady: true })
  await row('healthy', 'v1.0.0 well', 'v1.0.0 healthy')
  s.look(); s.look({ mainReady: false }); s.look({}, 2)
  await row('checking', 'v1.0.0 ILL "v1.0.0 is not healthy"', 'v1.0.0 not healthy. v1.0.0 is not healthy')
  s.wish(s.v110); s.look()
  await row('checking', 'v1.1.0 "v1.1.0 starts"', 'v1.1.0 starts')
  s.w.kube.state('refunds', 'staging', { step: 'unhealthy' }, 'tidy: run 2 of v1.1.0 did not end well'); seen.add('unhealthy')
  await row('unhealthy', 'v1.1.0 ILL "tidy: run 2 of v1.1.0 did not end well"', 'v1.1.0 not healthy. Tidy: run 2 of v1.1.0 did not end well')
})

test('When a cluster does not answer, every page says so, and none of them says "the first release" or a zero', async t => {
  const s = await scene(t)
  s.wish(s.v100); for (const minutes of [0, 0, 11, 0]) s.look({}, minutes)
  s.wish(s.v110); s.look(); s.look(); s.look()
  // The cluster of production: OpenRiti hears nothing from it.
  s.look({ engine: false, nextReady: false, mainReady: false })
  const quiet = 'nobody can say how it is, because OpenRiti hears nothing from its cluster. The calls stay where they are'
  assert.deepEqual((await s.read()).app, ['v1.0.0 90', `v1.1.0 10 "${quiet}"`])
  // The cluster of Pave: its own card waits, and all the others stay.
  s.w.kube.mood = 'off'
  const app = await s.call('/v1/apps/refunds'), team = (await s.call('/v1/teams/checkout')).apps.find((one: any) => one.name === 'refunds')
  assert.deepEqual([app.runs, app.cost.total, app.purpose], [{ waitsFor: 'the platform cluster, which does not answer' }, 15, 'Gives a customer their money back'])
  assert.deepEqual([team.version, team.waitsFor], [undefined, 'the platform cluster, which does not answer'])
  assert.match(statusLines(app).join('\n'), /^runs now +waits for the platform cluster, which does not answer$/m)
  const { status, body } = await s.w.call(s.program, 'leila-haddad', 'GET', '/v1/apps/refunds/releases')
  assert.deepEqual([status, body.message], [503, 'The platform cluster does not answer. It is not you.'])
})

test('Non-production is off: no page says that a version is healthy there', async t => {
  const s = await scene(t, 'staging'), read = async () => { const { app, status } = await s.read(); return [...app, ...status] }
  s.wish(s.v100); s.look(); s.look({}, 31)
  assert.deepEqual(await read(), ['v1.0.0 well', 'v1.0.0 healthy'])
  s.look({ engine: false, mainReady: false })
  assert.deepEqual(await read(), ['v1.0.0 well', 'v1.0.0 healthy'], 'new doors look like that for some seconds')
  s.look({}, 2)
  const quiet = 'nobody can say how it is, because OpenRiti hears nothing from its cluster'
  assert.deepEqual(await read(), [`v1.0.0 "${quiet}"`, `v1.0.0: ${quiet}`])
  s.look({ engine: true, mainReady: true }); s.look()
  assert.deepEqual(await read(), ['v1.0.0 well', 'v1.0.0 healthy'])
})

test('How a release goes: since when it has its calls, how both versions do, and when it goes on', async t => {
  const store = await new StandInStore().listen(), s = await scene(t, 'production', store.url), { sql } = s.program.pave.records
  t.after(() => store.close())
  s.wish(s.v100); for (const minutes of [0, 0, 11, 0]) s.look({}, minutes)
  s.wish(s.v110); for (const minutes of [0, 0, 0, 0, 4]) s.look({}, minutes)          // its time begins when everything is up
  const { record } = await s.program.pave.records.begin({ ask: 'release', app: 'refunds', team: 'checkout', person: 'leila-haddad', what: { version: 'v1.1.0', image: image('b'), commit: s.w.github.main('product-api-refunds').sha }, caller: 'leila-haddad', key: 'k', steps: [{ name: 'calls', input: {} }] } as any)
  const map = () => s.w.kube.maps.get(nameOf('refunds', 'production'))!.data, state = (): State => JSON.parse(map().state!), at = (minutes: number) => clock(Date.parse(state().since) + minutes * MINUTE)
  const next = async (): Promise<string> => {
    await sql`update steps set state = 'waiting', not_before = now() + interval '1 hour', result = ${sql.json({ for: JSON.parse(map().says!).text })} where record = ${record}`
    return (await s.call('/v1/apps/refunds/releases')).next.says
  }
  /** What Cilium counted at each line: so many calls before the step began, and so many since. */
  let begins = Date.parse(state().since)
  const counted = (line: string, before: number, since: number, status = '200') => store.line('hubble_http_requests_total', { destination_namespace: cellNamespace('refunds', 'production'), destination_pod: `refunds-${line}-7c66975f8f-52gc8`, reporter: 'server', source_namespace: 'openriti-data-plane', status }, { from: begins - (before ? 60 * MINUTE : 0) }, time => (time <= begins + 30_000 ? before : before + since))

  assert.equal(await next(), `v1.1.0 gets 10 of 100 calls since ${at(0)}. 50 of 100 from ${at(10)} on at the earliest, if it does no worse than v1.0.0`, 'nobody counted yet, so nobody says how it does')
  counted('api', 9000, 404); counted('api-next', 0, 45); counted('api-next', 0, 1, '503')
  assert.equal(await next(), `v1.1.0 gets 10 of 100 calls since ${at(0)}. It failed 1 of 46 calls, and v1.0.0 0 of 404. 50 of 100 from ${at(10)} on at the earliest, if it does no worse than v1.0.0`)
  // The moment that the sentence names is the one in which the controller goes on.
  s.look({}, 5.8)
  assert.equal(state().step, 'ten')
  s.look({ calls: { api: { old: count(1080, 0), fresh: count(120, 0), goal: 0.5 } } }, 0.3)
  assert.match(await next(), /^v1\.1\.0 waits for calls: it got 120 of the 200 that a step needs\. It failed 1 of 46 calls, and v1\.0\.0 0 of 404$/, 'nobody knows when it goes on')
  s.look({ calls: WELL }); s.look()
  assert.deepEqual([state().step, await next()], ['fifty', `v1.1.0 gets 50 of 100 calls since ${at(0)}. Every call from ${at(10)} on at the earliest, if it does no worse than v1.0.0`])
  s.look({}, 10); s.look()
  assert.deepEqual([state().step, await next()], ['all', `v1.1.0 gets every call since ${at(0)}. Latest from ${at(30)} on at the earliest, if it does no worse than v1.0.0`])
  s.look({}, 4); begins = Date.parse(state().since)
  store.series.length = 0; counted('api', 9500, 3); counted('api-next', 900, 3103)
  assert.equal(await next(), `v1.1.0 gets every call since ${at(0)}. It failed 0 of 3,103 calls. Latest from ${at(30)} on at the earliest, if it does no worse than v1.0.0`)
  store.mood = 'off'
  assert.equal(await next(), `v1.1.0 gets every call since ${at(0)}. Latest from ${at(30)} on at the earliest, if it does no worse than v1.0.0`, 'without the store of figures only the numbers are missing')
  s.look({}, 25.8)
  assert.equal(state().step, 'all')
  s.look({}, 0.3); for (let looks = 0; looks < 5 && state().step !== 'latest'; looks++) s.look()
  assert.equal(state().step, 'latest', 'half an hour after it got every call, and a few looks')
})

test('An old version that lost its last copy during a release is ill, and one that is counted is not', () => {
  const main = { id: 'a', version: 'v1.0.0', image: '', record: '', parts: { api: { kind: 'answers', main: 'x', next: '', uses: [] }, sender: { kind: 'worker', main: 'x', next: '', uses: [] } } }, next = { ...main, id: 'b', version: 'v1.1.0' }, at = new Date().toISOString()
  const stand = { app: 'refunds', environment: 'production', wish: { release: next } as any, state: { ...firstState(at), step: 'ten', share: 10, main, next, open: true, healthy: [main] } }
  const how = (copies?: Record<string, number>) => runsNow(stand, copies && new Map(Object.entries(copies)))[0]!.healthy
  assert.deepEqual([how(), how({ api: 2, sender: 0 }), how({ api: 0 })], [true, true, false])
})

test('The tables above know every step that the release controller knows', () => {
  const file = readFileSync(new URL('../../releases/releases.ts', import.meta.url), 'utf8'), steps = new Set([...file.matchAll(/case '(\w+)':/g), ...file.matchAll(/\bgo\(state, facts, '(\w+)'/g), ...file.matchAll(/step: '(\w+)'/g)].map(([, step]) => step!))
  assert.ok(steps.size >= 16, `found ${[...steps]}`)
  assert.deepEqual([...steps].filter(step => !seen.has(step) && step !== 'new'), [], 'a step without a row')
})
