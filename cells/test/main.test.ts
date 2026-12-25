// The cell maker as a whole: the real program, against a small stand-in for Kubernetes and Flux.
import { deepEqual, equal, match, ok } from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import type { Cell } from '../cells.ts'
import { kubernetes } from './kubernetes.ts'
import { refunds, running, shared } from './world.ts'

// The types as golden-paths has them, one file each. JSON is YAML too.
const types = Object.fromEntries(Object.entries(shared.types).map(([key, type]) =>
  [`types/${key.replace(' ', '-')}.yaml`, JSON.stringify({ ...type, metadata: { ...type.metadata, annotations: { 'pavedroads.dev/version': key.split(' ')[1] } } })]))
const partner = { 'partners/card-processor.yaml': JSON.stringify({ kind: 'Partner', name: 'card-processor', addresses: { staging: ['test.cards.example'], production: ['cards.example'] } }) }
const small = (app: string): Cell => ({ ...refunds({ components: { api: { type: 'api 3.1.0', objectives: { availability: '99%', within: '1 s' }, copies: 2, size: 'small' } }, resources: undefined }), app })
const at = (cell: Cell) => `apps/${cell.app}/${cell.environment}.yaml`

async function start(t: TestContext, cells: Record<string, string>) {
  const kube = await kubernetes()
  kube.fetched('golden-paths', types); kube.fetched('guardrails', partner); kube.fetched('deployments', cells)
  kube.put({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'pave-settings', namespace: 'pave' }, data: { 'clusters.jwks.json': JSON.stringify({ nonprod: { keys: [] }, production: { keys: [{ kid: 'a' }] } }) } })
  const program = spawn(process.execPath, [fileURLToPath(new URL('../../main.ts', import.meta.url)), 'cells'], { env: { KUBE_URL: kube.address, REGISTRY: 'store.example/pavedroads', EVERY_SECONDS: '0.05' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  for (const stream of [program.stdout, program.stderr]) stream.on('data', text => { said += text })
  t.after(() => { program.kill(); kube.close() })
  return {
    ...kube, said: () => said,
    binding: (app: string) => kube.get('openriti.dev/v1alpha1', 'ReleaseBinding', 'pavedroads', `${app}-api-production`),
    map: (name: string) => kube.get('v1', 'ConfigMap', 'pavedroads', name),
    troubles: () => JSON.parse(kube.get('v1', 'ConfigMap', 'pavedroads', 'pave-cells')?.data.troubles ?? '{}') as Record<string, string>,
    /** The release controller says that this version runs and is open. */
    runs: (cell: Cell) => kube.put({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: `pave-release-${cell.app}-production`, namespace: 'pavedroads', labels: { 'pavedroads.dev/release': 'yes', 'pavedroads.dev/app': cell.app } }, data: { ...kube.get('v1', 'ConfigMap', 'pavedroads', `pave-release-${cell.app}-production`)?.data, state: JSON.stringify(running(cell)) } }),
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
  world.fetched('guardrails', partner); world.fetched('golden-paths', { ...types, [Object.keys(types)[0]]: '' }); ask(4)
  await world.until('refunds goes on', () => copies() === 4)
  await world.until('the type is named', () => world.troubles()['types and partners']?.includes(Object.keys(types)[0]))
  world.fetched('golden-paths', types)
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
