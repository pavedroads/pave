// The release controller as a whole: the real program, against a small stand-in for Kubernetes, and one for Prometheus that knows no call.
import { deepEqual, equal, match, rejects } from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { firstState, placeOf, wishOf } from '../../cells/cells.ts'
import type { Cell, State } from '../../cells/cells.ts'
import { kubernetes } from '../../cells/test/kubernetes.ts'
import { frozen, refunds, running } from '../../cells/test/world.ts'

const listen = (server: Server) => new Promise<number>(done => server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port)))

/** `prometheus` answers one question with one number, with nothing (null), or refuses it (undefined). */
async function start(t: TestContext, env: Record<string, string> = {}, prometheus: (query: string) => number | null | undefined = () => null) {
  const kube = await kubernetes()
  let uses: object[] = []
  const figures = createServer(async (request, reply) => {
    if (request.url === '/v1/uses') return reply.end(JSON.stringify({ uses, refused: [] }))
    let text = ''
    for await (const part of request) text += part
    const value = prometheus(new URLSearchParams(text).get('query') ?? '')
    if (value === undefined) return reply.writeHead(503).end()
    reply.end(JSON.stringify({ data: { result: value === null ? [] : [{ metric: {}, value: [0, String(value)] }] } }))
  }), port = await listen(figures), free = createServer(), shown = await listen(free)
  await new Promise(done => free.close(done))
  const program = spawn(process.execPath, [fileURLToPath(new URL('../../main.ts', import.meta.url)), 'releases'], { env: { KUBE_URL: kube.address, PROMETHEUS_URL: `http://127.0.0.1:${port}`, EVERY_SECONDS: '0.05', FIGURES_PORT: String(shown), LISTEN_ON: '127.0.0.1', USES_OF_THE_KEY: `http://127.0.0.1:${port}/v1/uses`, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  for (const stream of [program.stdout, program.stderr]) stream.on('data', text => { said += text })
  t.after(() => { program.kill(); kube.close(); figures.close() })
  const name = (app: string) => `pave-release-${app}-production`, data = (app: string) => kube.get('v1', 'ConfigMap', 'pavedroads', name(app))?.data ?? {}
  return {
    said: () => said, data, kube,
    /** What the emergency key says about its last use for each app. */
    key: (...said: object[]) => { uses = said },
    metrics: async (at = '127.0.0.1') => (await fetch(`http://${at}:${shown}/metrics`)).text(),
    state: (app: string) => JSON.parse(data(app).state ?? '{}') as State,
    says: (app: string) => (JSON.parse(data(app).says ?? '{}') as { text?: string }).text ?? '',
    /** What the cell maker writes, and what Pave asks. */
    put: (cell: Cell, more: Record<string, string> = {}) => kube.put({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: name(cell.app), namespace: 'pavedroads', labels: { 'pavedroads.dev/release': 'yes' } }, data: { ...data(cell.app), wish: JSON.stringify(wishOf(cell, frozen(cell), placeOf(cell))), ...more } }),
    async until(what: string, true_: () => unknown) {
      for (let i = 0; i < 400; i++) { if (true_()) return; await new Promise(done => setTimeout(done, 25)) }
      throw new Error(`waited ten seconds: ${what}\n${said}`)
    }
  }
}

test('One person goes back in the middle of a release, and is heard once', async t => {
  const world = await start(t), old = refunds({}, '1'), cell = refunds({}, '2')
  const state: State = { ...running(old), next: frozen(cell), step: 'ten', share: 10, workers: 'one', since: new Date().toISOString() }
  world.put(cell, { state: JSON.stringify(state), ask: JSON.stringify({ id: 'a1', do: 'rollback', by: 'yuki-tanaka' }) })
  await world.until('it goes back', () => world.state('refunds').step === 'back')
  const { share, held, refused, asked, since } = world.state('refunds')
  equal(share, 0); equal(held, true); equal(refused.at(-1), frozen(cell).id); equal(asked, 'a1')
  await new Promise(done => setTimeout(done, 300))
  equal(world.state('refunds').since, since)
  match(world.says('refunds'), /every call goes back to .*, because a person asked for it/)      // the same ask is not heard a second time, so this is still the last word
  equal(world.said().split('\n').filter(Boolean).length, 1, world.said())
})

test('An app whose state nobody can read stops no other', async t => {
  const world = await start(t), broken = refunds(), other = { ...refunds(), app: 'payouts' }
  world.put(broken, { state: '{' })
  world.put(other)
  await world.until('the other one starts', () => world.state('payouts').step === 'closed')
  await world.until('the trouble is told', () => world.said().includes('pave-release-refunds-production: '))
  equal(world.data('refunds').state, '{')                                     // nothing is written over it
  equal(world.state('payouts').main!.id, frozen(other).id)
})

test('The alarms compare with what the app file promises, and with nothing that it does not', async t => {
  const world = await start(t), { components } = refunds()
  world.put(refunds({ components: { ...components, silent: { ...components.sender, objectives: undefined } } }))
  world.put({ ...refunds(), app: 'payouts' }, { wish: '{' })
  await world.until('it starts', () => world.state('refunds').step === 'closed')
  deepEqual((await world.metrics()).split('\n').filter(line => line && !line.startsWith('#')), [
    'pave_goal_seconds{app="refunds",component="refunds-api",environment="production"} 0.5',
    'pave_goal_seconds{app="refunds",component="refunds-sender",environment="production"} 300',
    'pave_goal_availability{app="refunds",component="refunds-api",environment="production"} 0.999'
  ])
  await rejects(world.metrics('127.0.0.2'), 'LISTEN_ON names the one address that answers')
})

test('Yuki went back with the emergency key while Pave was off: Pave takes it over, and no call moves twice', async t => {
  const world = await start(t), old = refunds({}, '1'), cell = refunds({}, '2'), hour = (ago: number) => new Date(Date.now() - ago * 3600_000).toISOString()
  const state: State = { ...running(cell), healthy: [frozen(cell), frozen(old)], since: hour(2), asked: 'a1' }
  world.key({ app: 'refunds', do: 'back', who: 'yuki-tanaka', at: hour(1), state: 'at work' })
  world.put(cell, { state: JSON.stringify(state), ask: JSON.stringify({ id: 'a1', do: 'rollback', by: 'chloe-dubois' }) })
  await new Promise(done => setTimeout(done, 300))
  equal(world.state('refunds').step, 'latest')                                // it is not done yet
  world.key({ app: 'refunds', do: 'back', who: 'yuki-tanaka', at: hour(1), state: 'back at the version before' })
  await world.until('it is taken over', () => world.state('refunds').step === 'returned')
  const { share, next, held, refused, asked, since } = world.state('refunds')
  deepEqual([share, next!.id, held, refused, asked], [100, frozen(old).id, true, [frozen(cell).id], 'a1'])
  match(world.says('refunds'), /every call went to .* by hand \(yuki-tanaka\)/)
  await new Promise(done => setTimeout(done, 300))
  equal(world.state('refunds').since, since)
})

test('A use of the emergency key counts once: what was stopped starts again when a person says so', async t => {
  const world = await start(t), hour = (ago: number) => new Date(Date.now() - ago * 3600_000).toISOString()
  const [stopped, later, first] = ['refunds', 'payouts', 'ledger'].map(app => ({ ...refunds(), app }))
  world.key(
    { app: 'refunds', do: 'stop', who: 'yuki-tanaka', at: hour(1), state: 'stopped. Its data stays' },
    { app: 'payouts', do: 'back', who: 'yuki-tanaka', at: hour(3), state: 'back at the version before' },
    { app: 'ledger', do: 'back', who: 'yuki-tanaka', at: hour(1), state: 'back at the version before' })
  world.put(stopped, { state: JSON.stringify({ ...running(stopped), since: hour(2) }) })
  world.put(later, { state: JSON.stringify({ ...running(later), healthy: [frozen(later), frozen(refunds({}, '1'))], since: hour(2) }) })
  world.put(first, { state: JSON.stringify({ ...running(first), since: hour(2) }) })
  await world.until('it is stopped', () => world.state('refunds').paused.includes('*'))
  await world.until('nothing is there to go back to', () => /no earlier healthy version/.test(world.says('ledger')))
  world.put(stopped, { ask: JSON.stringify({ id: 'r1', do: 'resume', by: 'yuki-tanaka' }) })
  world.put(first, { ask: JSON.stringify({ id: 'l1', do: 'pause', by: 'chloe-dubois' }) })
  await world.until('both orders are heard', () => world.state('refunds').asked === 'r1' && world.state('ledger').asked === 'l1')
  await new Promise(done => setTimeout(done, 300))
  deepEqual([world.state('refunds').paused, world.state('ledger').paused], [[], ['*']])
  equal(world.state('payouts').step, 'latest')                                // that use is older than its last release
})

test('The clusters carry one release at a time: the next one waits, says for whom, and then starts', async t => {
  const world = await start(t, { MOST_AT_ONCE: '1' }), cells = ['refunds', 'payouts', 'ledger'].map(app => (mark: string) => ({ ...refunds({}, mark), app }))
  for (const cell of cells) world.put(cell('2'), { state: JSON.stringify(running(cell('1'))) })
  const under = () => ['refunds', 'payouts', 'ledger'].filter(app => world.state(app).step === 'starting')
  await world.until('one starts', () => under().length > 0)
  await new Promise(done => setTimeout(done, 300))
  equal(under().length, 1)
  const [first] = under(), others = ['refunds', 'payouts', 'ledger'].filter(app => app !== first)
  for (const app of others) match(world.says(app), new RegExp(`waits until the release of ${first} has ended`))
  const { next, ...rest } = world.state(first)
  world.put(cells[['refunds', 'payouts', 'ledger'].indexOf(first)]('2'), { state: JSON.stringify({ ...rest, main: next, next: null, step: 'latest' }) })
  await world.until('the next one starts', () => others.some(app => world.state(app).step === 'starting'))
  await new Promise(done => setTimeout(done, 300))
  equal(under().length, 1)
})

/** In the middle of a release from v1.1.0 to v1.2.0. */
const halfway = (app: string): [Cell, State] => {
  const [old, cell] = ['1', '2'].map(digit => ({ ...refunds({}, digit), app }))
  return [cell, { ...running(old), next: frozen(cell), step: 'ten', share: 10, workers: 'one', since: new Date(Date.now() - 120_000).toISOString() }]
}

test('Prometheus says that figures come and refuses every bigger question: who goes back is heard at once, and without an order it goes back by itself', async t => {
  const world = await start(t, { PATIENCE_SECONDS: '1' }, query => (query.includes('hubble-metrics') ? 1 : undefined))
  const [cell, state] = halfway('refunds'), [other, its] = halfway('payouts')
  world.put(cell, { state: JSON.stringify(state), ask: JSON.stringify({ id: 'R-1101-1', do: 'rollback', by: 'chloe-dubois' }) })
  world.put(other, { state: JSON.stringify(its) })
  await world.until('the order is heard', () => world.state('refunds').step === 'back')
  await world.until('no answer counts like no figures', () => world.state('payouts').step === 'silent')
  equal(world.state('payouts').share, 0)
  match(world.says('payouts'), /no figures for five minutes, so every call goes to v1.1.0/)
  equal(world.said().split('Prometheus answers 503').length, 2)                 // said once, and not every five seconds
})

test('An entry of the emergency key without a state holds up no order', async t => {
  const world = await start(t), [cell, state] = halfway('refunds')
  world.key({ app: 'refunds', do: 'back', who: 'yuki-tanaka', at: new Date().toISOString() })
  world.put(cell, { state: JSON.stringify(state), ask: JSON.stringify({ id: 'R-1101-1', do: 'rollback', by: 'chloe-dubois' }) })
  await world.until('the order is heard', () => world.state('refunds').asked === 'R-1101-1')
})

test('The state is lost in the middle of a release: it says which version Git has to name, and begins anew with that', async t => {
  const world = await start(t), old = refunds({}, '1'), API = 'openriti.dev/v1alpha1'
  for (const [name, { main }] of Object.entries(frozen(old).parts)) {
    world.kube.put({ apiVersion: API, kind: 'ReleaseBinding', metadata: { name: `refunds-${name}-production`, namespace: 'pavedroads' }, spec: { releaseName: main } })
    world.kube.put({ apiVersion: API, kind: 'ComponentRelease', metadata: { name: main, namespace: 'pavedroads', annotations: { 'pavedroads.dev/version': 'v1.1.0' } } })
  }
  world.put(refunds({}, '2'))
  await world.until('a person reads what to do', () => /The first line runs v1.1.0\. As soon as the cell file in Git names that one/.test(world.says('refunds')))
  equal(world.data('refunds').state, undefined)
  world.put(old)
  await world.until('it begins anew', () => world.state('refunds').step === 'latest')
  deepEqual([world.state('refunds').main!.version, world.state('refunds').open], ['v1.1.0', true])
})
