// The cell maker as a whole: the real program, against a small stand-in for Kubernetes and Flux.
import { deepEqual, equal, match, ok } from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import type { Cell, State, Thing } from '../cells.ts'
import { kubernetes } from './kubernetes.ts'
import { frozen, refunds, running, shared } from './world.ts'

// The types as platform-archetypes has them, one file each. JSON is YAML too.
const types = Object.fromEntries(Object.entries(shared.types).map(([key, type]) =>
  [`types/${key.replace(' ', '-')}.yaml`, JSON.stringify({ ...type, metadata: { ...type.metadata, annotations: { 'pavedroads.dev/version': key.split(' ')[1] } } })]))
const partner = { 'partners/card-processor.yaml': JSON.stringify({ kind: 'Partner', name: 'card-processor', addresses: { staging: ['test.cards.example'], production: ['cards.example'] } }) }
const small = (app: string): Cell => ({ ...refunds({ components: { api: { type: 'api 3.1.0', objectives: { availability: '99%', within: '1 s' }, copies: 2, size: 'small' } }, resources: undefined }), app })
const at = (cell: Cell) => `apps/${cell.app}/${cell.environment}.yaml`
const files = (...cells: Cell[]) => Object.fromEntries(cells.map(cell => [at(cell), JSON.stringify(cell)]))

async function start(t: TestContext, cells: Record<string, string>, partners: Record<string, string> = partner) {
  const kube = await kubernetes()
  kube.fetched('archetypes', types); kube.fetched('guardrails', partners); kube.fetched('deployments', cells)
  kube.put({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'pave-settings', namespace: 'pave' }, data: { 'clusters.jwks.json': JSON.stringify({ nonprod: { keys: [] }, production: { keys: [{ kid: 'a' }] } }) } })
  let said = ''
  const begin = () => {
    const program = spawn(process.execPath, [fileURLToPath(new URL('../../main.ts', import.meta.url)), 'cells'], { env: { KUBE_URL: kube.address, REGISTRY: 'store.example/pavedroads', EVERY_SECONDS: '0.05', STAFF_DOOR: 'yes' }, stdio: ['ignore', 'pipe', 'pipe'] })
    for (const stream of [program.stdout, program.stderr]) stream.on('data', text => { said += text })
    return program
  }
  let program = begin()
  t.after(() => { program.kill('SIGKILL'); kube.close() })
  return {
    ...kube, said: () => said,
    /** The program ends in the middle of its work, and starts anew. */
    again: () => { program.kill('SIGKILL'); program = begin() },
    /** Tells it to end, and gives the code it ended with, and the milliseconds that took. */
    end: (signal: NodeJS.Signals) => new Promise<{ code: number | null; ms: number }>(done => { const told = Date.now(); program.once('exit', code => done({ code, ms: Date.now() - told })); program.kill(signal) }),
    /** Of 100 calls, how many each line gets at this door. */
    shares: (door: string) => kube.get('openriti.dev/v1alpha1', 'EndpointReleaseBinding', 'pavedroads', door)?.spec.backendOverrides.map((line: Thing & { weight: number }) => line.weight).join(' and '),
    binding: (app: string) => kube.get('openriti.dev/v1alpha1', 'ReleaseBinding', 'pavedroads', `${app}-api-production`),
    map: (name: string) => kube.get('v1', 'ConfigMap', 'pavedroads', name),
    troubles: () => JSON.parse(kube.get('v1', 'ConfigMap', 'pavedroads', 'pave-cells')?.data.troubles ?? '{}') as Record<string, string>,
    /** The release controller says that this version runs and is open. */
    runs: (cell: Cell, more: Partial<State> = {}) => kube.put({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: `pave-release-${cell.app}-production`, namespace: 'pavedroads', labels: { 'pavedroads.dev/release': 'yes', 'pavedroads.dev/app': cell.app } }, data: { ...kube.get('v1', 'ConfigMap', 'pavedroads', `pave-release-${cell.app}-production`)?.data, state: JSON.stringify({ ...running(cell), ...more }) } }),
    async until(what: string, true_: () => unknown) {
      for (let i = 0; i < 400; i++) { if (true_()) return; await new Promise(done => setTimeout(done, 25)) }
      throw new Error(`waited ten seconds: ${what}\n${said}`)
    }
  }
}

test('One broken, one missing', async t => {
  const [one, two, three] = ['refunds', 'payouts', 'ledger'].map(small)
  const world = await start(t, { [at(one)]: JSON.stringify(one), [at(two)]: JSON.stringify(two) })
  await world.until('both are written', () => world.map('pave-release-refunds-production') && world.map('pave-release-payouts-production'))
  world.runs(one); world.runs(two)
  await world.until('both run', () => world.binding('refunds') && world.binding('payouts'))
  const before = [world.binding('refunds'), world.binding('payouts')]

  world.fetched('deployments', { [at(one)]: 'app: [refunds', [at(three)]: JSON.stringify(three) })
  await world.until('ledger is written', () => world.map('pave-release-ledger-production'))
  await world.until('both troubles are told', () => world.troubles()[at(one)] && world.troubles()[at(two)])
  equal(world.troubles()[at(two)], 'the file is gone. The app runs on')
  equal(world.troubles()[at(three)], undefined)
  deepEqual([world.binding('refunds'), world.binding('payouts')], before)

  world.fetched('deployments', { [at(one)]: JSON.stringify(one), [at(two)]: JSON.stringify(two), [at(three)]: JSON.stringify(three) })
  await world.until('all is fine again', () => Object.keys(world.troubles()).length === 0)
})

test('An empty answer from Git stops nothing', async t => {
  const cell = small('refunds'), world = await start(t, { [at(cell)]: JSON.stringify(cell) })
  await world.until('it is written', () => world.map('pave-release-refunds-production'))
  world.runs(cell)
  await world.until('it runs', () => world.binding('refunds'))
  const before = world.binding('refunds')
  world.put({ apiVersion: 'source.toolkit.fluxcd.io/v1', kind: 'GitRepository', metadata: { name: 'deployments', namespace: 'flux-system' } })
  await new Promise(done => setTimeout(done, 300))
  deepEqual(world.troubles(), {})                                             // Flux has nothing any more: the last good files count
  world.fetched('deployments', {})
  await world.until('the trouble is told', () => world.troubles()[at(cell)])
  deepEqual(world.binding('refunds'), before)
})

test('The keys to check who calls stay, also when they are gone from the settings', async t => {
  const cell = { ...small('payments'), components: { api: { type: 'api 3.1.0', openTo: { refunds: ['read'] }, objectives: { availability: '99%', within: '1 s' }, copies: 2, size: 'small' } } }
  const world = await start(t, { [at(cell)]: JSON.stringify(cell) })
  await world.until('it is written', () => world.map('pave-release-payments-production'))
  world.runs(cell)
  const keys = () => world.binding('payments')?.spec.componentTypeEnvironmentConfigs.keys
  await world.until('it has the keys', keys)
  equal(keys(), '{"keys":[{"kid":"a"}]}')
  world.put({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'pave-settings', namespace: 'pave' }, data: {} })
  await world.until('the trouble is told', () => world.troubles()['pave-settings'])
  match(world.troubles()['pave-settings'], /The last ones stay/)
  ok(keys())
})

test('One broken partner, or one empty type, stops nobody', async t => {
  const cell = small('refunds'), world = await start(t, { [at(cell)]: JSON.stringify(cell) })
  await world.until('it is written', () => world.map('pave-release-refunds-production'))
  world.runs(cell)
  await world.until('it runs', () => world.binding('refunds'))
  const copies = () => world.binding('refunds')?.spec.componentTypeEnvironmentConfigs.copies
  const ask = (number: number) => { cell.components.api.copies = number; world.fetched('deployments', { [at(cell)]: JSON.stringify(cell) }) }

  world.fetched('guardrails', { 'partners/card-processor.yaml': 'name: [card-processor' }); ask(3)
  await world.until('refunds goes on', () => copies() === 3)
  await world.until('the file is named', () => /card-processor\.yaml/.test(world.troubles()['types and partners'] ?? ''))
  world.fetched('guardrails', partner); world.fetched('archetypes', { ...types, [Object.keys(types)[0]]: '' }); ask(4)
  await world.until('refunds goes on', () => copies() === 4)
  await world.until('the type is named', () => world.troubles()['types and partners']?.includes(Object.keys(types)[0]))
  world.fetched('archetypes', types)
  await world.until('all is fine again', () => Object.keys(world.troubles()).length === 0)
})

test('A spoiled wish of one app stops nobody', async t => {
  const [one, two] = ['refunds', 'payouts'].map(small)
  const world = await start(t, { [at(one)]: JSON.stringify(one), [at(two)]: JSON.stringify(two) })
  await world.until('both are written', () => world.map('pave-release-refunds-production') && world.map('pave-release-payouts-production'))
  world.runs(one)
  const map = world.map('pave-release-payouts-production')!
  world.put({ ...map, data: { wish: '{"app": ' } })
  await world.until('refunds runs', () => world.binding('refunds'))
})

const page = { type: 'web 3.1.0', openTo: ['team/settlement'], objectives: { availability: '99%', within: '1 s' }, copies: 2, size: 'small' }
const copies = (world: Awaited<ReturnType<typeof start>>, app: string) => world.binding(app)?.spec.componentTypeEnvironmentConfigs.copies

test('A newcomer takes no address away from an app that runs, and stops nothing of it', async t => {
  const payouts: Cell = { ...small('payouts'), components: { ...small('payouts').components, desk: page } }, stranger = { ...small('desk-payouts'), environment: 'development' }
  const world = await start(t, files(payouts))
  await world.until('it is written', () => world.map('pave-release-payouts-production'))
  world.runs(payouts)
  await world.until('its page is open', () => world.shares('payouts-desk-staff-production'))
  world.fetched('deployments', files({ ...payouts, paused: 'R-1101' }, stranger))
  await world.until('the newcomer is refused', () => world.troubles()[at(stranger)])
  await world.until('the pause is heard', () => copies(world, 'payouts') === 0)
  deepEqual(world.troubles(), { [at(stranger)]: 'the address "desk-payouts" belongs to the app payouts already. This app needs another name' })
  equal(world.map('pave-release-desk-payouts-development'), undefined)
  equal(world.shares('payouts-desk-staff-production'), '100 and 0')
})

test('An app that runs names an address of another one in its new file: no new version starts, and pause and shares go on', async t => {
  const payouts = small('payouts'), other = small('desk-payouts')
  other.components.api.openTo = { public: ['see'] }
  const world = await start(t, files(payouts, other))
  await world.until('both are written', () => world.map('pave-release-payouts-production') && world.map('pave-release-desk-payouts-production'))
  world.runs(other); world.runs(payouts)
  await world.until('both run', () => world.binding('payouts') && world.shares('desk-payouts-api-public-production'))
  const wish = world.map('pave-release-payouts-production')!.data.wish
  world.fetched('deployments', files({ ...payouts, version: 'v1.2.0', components: { ...payouts.components, desk: page } }, other))
  await world.until('the trouble is told', () => world.troubles()[at(payouts)])
  equal(world.troubles()[at(payouts)], 'the address "desk-payouts" belongs to the app desk-payouts already. Rename desk. Until then the version that runs goes on, and no new one starts')
  world.runs(payouts, { paused: ['*'] })
  await world.until('the pause is heard', () => copies(world, 'payouts') === 0)
  deepEqual([world.map('pave-release-payouts-production')!.data.wish, world.shares('payouts-desk-staff-production'), copies(world, 'desk-payouts')], [wish, undefined, 2])
})

test('It starts anew beside a spoiled partner file: the last good files count, and a release still goes back', async t => {
  const old = small('refunds'), cell = { ...small('refunds'), version: 'v1.2.0', image: `sha256:${'2'.repeat(64)}` }
  const world = await start(t, files(cell)), ten = { next: frozen(cell), step: 'ten', share: 10, workers: 'one' as const }
  await world.until('it is written', () => world.map('pave-release-refunds-production'))
  world.runs(old, ten)
  await world.until('the new version has 10 of 100 calls', () => world.shares('refunds-api-production') === '90 and 10')
  world.fetched('guardrails', { ...partner, 'partners/bank.yaml': 'name: [bank' })
  await world.until('the file is named', () => world.troubles()['types and partners'])
  world.again()
  world.runs(old, { ...ten, step: 'back', share: 0 })
  await world.until('every call is back', () => world.shares('refunds-api-production') === '100 and 0')
  match(world.troubles()['types and partners'], /^partners\/bank\.yaml: /)
})

test('Nothing could be read since the first start: the trouble says that every app waits', async t => {
  const cell = small('refunds'), world = await start(t, files(cell), { 'partners/bank.yaml': 'name: [bank' })
  await world.until('it is told', () => /^partners\/bank\.yaml: .* No app can start, pause or go back before this is mended/s.test(world.troubles()['types and partners'] ?? ''))
  world.put({ apiVersion: 'source.toolkit.fluxcd.io/v1', kind: 'GitRepository', metadata: { name: 'deployments', namespace: 'flux-system' } })
  world.again()
  await world.until('a missing repository is told too', () => world.troubles().deployments === 'Flux has not fetched it yet')
})

test('It ends at once when Kubernetes or a person says so, and after the write that is under way', async t => {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    const cell = small('refunds'), world = await start(t, files(cell))
    await world.until('it works', () => world.map('pave-cells'))
    const held = world.hold()
    world.fetched('deployments', files({ ...cell, version: 'v1.2.0' }))
    await world.until('a write is under way', () => held.waiting() > 0)
    const end = world.end(signal)
    await new Promise(done => setTimeout(done, 200))
    held.go()
    const { code, ms } = await end
    equal(code, 0)
    ok(ms >= 200 && ms < 3_000, `${ms} ms`)
  }
})
