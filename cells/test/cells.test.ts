import { deepEqual, equal, notEqual, ok, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { bind, check, firstState, freeze, hostsOf, placeOf, plates, sharedOf, wishOf } from '../cells.ts'
import type { Cell, State, Thing } from '../cells.ts'
import { cellNamespace } from '../names.ts'
import { frozen, refunds, running, shared } from './world.ts'

const objects = (cell: Cell, state: State) => bind(cell, frozen(cell), state, shared, placeOf(cell))
const one = (things: Thing[], kind: string, name: string) => things.find(t => t.kind === kind && t.metadata.name === name)?.spec
const weights = (things: Thing[], name: string) => one(things, 'EndpointReleaseBinding', name)?.backendOverrides.map((b: any) => b.weight)

test('What can\'t run together is refused', () => {
  throws(() => check(refunds({ resources: {} }), shared), /api uses "db", which is not in this app/)
  throws(() => check(refunds({ resources: { db: { type: 'database 1.6.2' }, 'refund-asked': { type: 'topic 1.2.0' }, api: { type: 'topic 1.2.0' } } }), shared), /api is a component and a resource/)
  const rename = (name: string) => { const { api, ...rest } = refunds().components; return refunds({ components: { ...rest, [name]: api } }) }
  for (const name of ['db-rw', 'api-next']) throws(() => check(rename(name), shared), /take a shorter name that does not end in -next, -rw, -ro or -r/)
  const two = refunds(); two.components['api-card-processor'] = { type: 'web 3.1.0' }
  throws(() => check(two, shared), /two doors would be called refunds-api-card-processor/)
  throws(() => check(refunds({ components: { api: { type: 'api 9.0.0' } } }), shared), /api: there is no type "api 9.0.0"/)
  check(refunds(), shared)
})

test('What goes back with a release, and what stays', () => {
  const id = (change: (cell: Cell) => void) => { const cell = structuredClone(refunds()); change(cell); return frozen(cell).id }
  const now = frozen(refunds()).id
  for (const stays of [
    (c: Cell) => { c.components.api.copies = 9 }, (c: Cell) => { c.components.api.size = 'large' }, (c: Cell) => { c.owner = 'payments' },
    (c: Cell) => { c.components.api.openTo = { ledger: ['see'] } }, (c: Cell) => { c.resources!.db.size = 'large' }
  ]) equal(id(stays), now)
  for (const goes of [
    (c: Cell) => { c.image = `sha256:${'2'.repeat(64)}` }, (c: Cell) => { c.components.api.calls = [] }, (c: Cell) => { c.components.api.uses = ['db'] },
    (c: Cell) => { c.components.api.settings = { REFUND_WINDOW_DAYS: 90 } }, (c: Cell) => { c.components.sender.secrets = [] }
  ]) notEqual(id(goes), now)
})

test('Two versions side by side, with 10 of 100 calls for the new one', () => {
  const old = refunds({}, '1'), cell = refunds({}, '2')
  const all = objects(cell, { ...running(old), next: frozen(cell), step: 'ten', share: 10, workers: 'one' })
  equal(one(all, 'ReleaseBinding', 'refunds-api-production').releaseName, frozen(old).parts.api.main)
  equal(one(all, 'ReleaseBinding', 'refunds-api-next-production').releaseName, frozen(cell).parts.api.next)
  equal(one(all, 'ReleaseBinding', 'refunds-api-next-production').componentTypeEnvironmentConfigs.copies, 3)
  equal(one(all, 'ReleaseBinding', 'refunds-sender-next-production').componentTypeEnvironmentConfigs.copies, 1)
  deepEqual(weights(all, 'refunds-api-production'), [90, 10])
  deepEqual(weights(all, 'refunds-api-card-processor-production'), [90, 10])
})

test('Between two releases the second line does not run', () => {
  const all = objects(refunds(), running(refunds()))
  equal(one(all, 'ReleaseBinding', 'refunds-api-next-production').state, 'Undeploy')
  deepEqual(weights(all, 'refunds-api-production'), [100, 0])
})

test('The version before stays in the cell without a copy, so a person can go back there', () => {
  const old = refunds({}, '1'), cell = refunds({}, '2')
  const all = objects(cell, { ...running(cell), healthy: [frozen(cell), frozen(old)] })
  for (const part of ['api', 'sender']) {
    const line = one(all, 'ReleaseBinding', `refunds-${part}-next-production`)
    deepEqual([line.releaseName, line.state, line.componentTypeEnvironmentConfigs.copies], [frozen(old).parts[part].next, 'Active', 0])
  }
  deepEqual(weights(all, 'refunds-api-production'), [100, 0])
})

test('The cell says which line holds the good version', () => {
  const old = refunds({}, '1'), cell = refunds({}, '2'), fresh = frozen(cell), back = (state: State) => {
    const spec = one(objects(cell, state), 'ProjectReleaseBinding', 'refunds-production')
    return JSON.parse(spec.environmentConfigs.back)
  }
  deepEqual(back(running(old)), {})                                                                          // the first version
  deepEqual(back({ ...running(cell), healthy: [fresh, frozen(old)] }), { api: 'next', sender: 'next' })       // after a release
  const ten: State = { ...running(old), next: fresh, step: 'ten', share: 10, workers: 'one' }
  deepEqual(back(ten), { api: 'main', sender: 'main' })
  const fifty: State = { ...ten, step: 'fifty', share: 50, workers: 'new' }                                   // the main line of the worker is new already
  deepEqual(back(fifty), { api: 'main', sender: 'next' })
  const spare = one(objects(cell, fifty), 'ReleaseBinding', 'refunds-sender-next-production')
  deepEqual([spare.releaseName, spare.componentTypeEnvironmentConfigs.copies], [frozen(old).parts.sender.next, 0])
  deepEqual(back({ ...fifty, step: 'settling', share: 100, mainHasNext: true }), {})
  const returned: State = { ...running(cell), next: frozen(old), healthy: [frozen(old)], step: 'returned', share: 100, workers: 'new' }
  deepEqual(back(returned), { api: 'next', sender: 'main' })
})

test('A first release has no door', () => {
  const cell = refunds(), all = objects(cell, { ...firstState('2026-12-25T01:00:00Z'), main: frozen(cell), step: 'closed' })
  equal(one(all, 'ReleaseBinding', 'refunds-api-production').componentTypeEnvironmentConfigs.open, false)
  deepEqual(all.filter(t => t.kind === 'EndpointReleaseBinding'), [])
})

test('A paused app keeps its data and runs nothing', () => {
  const all = objects(refunds(), { ...running(refunds()), paused: ['*'] })
  equal(one(all, 'ReleaseBinding', 'refunds-api-production').componentTypeEnvironmentConfigs.copies, 0)
  equal(one(all, 'ReleaseBinding', 'refunds-api-production').state, 'Active')
  equal(one(all, 'ResourceReleaseBinding', 'refunds-db-production').retainPolicy, 'Retain')
})

test('The bank asks to wait: a line in the file stops one part, or all', () => {
  const cell = refunds(), stop = (part: string) => ({ ...cell, components: { ...cell.components, [part]: { ...cell.components[part], paused: 'R-1101' } } })
  const copies = (file: Cell, name: string) => one(objects(file, running(file)), 'ReleaseBinding', name).componentTypeEnvironmentConfigs.copies
  deepEqual([copies(stop('sender'), 'refunds-sender-production'), copies(stop('sender'), 'refunds-api-production')], [0, 3])
  deepEqual([copies({ ...cell, paused: 'R-1101' }, 'refunds-sender-production'), copies({ ...cell, paused: 'R-1101' }, 'refunds-api-production')], [0, 0])
  const job = refunds({ components: { ...cell.components, 'payout-file': { type: 'job 1.3.0', schedule: '30 2 * * *', objectives: { within: '45 minutes' }, paused: 'R-1101' } } })
  equal(one(objects(job, running(job)), 'ReleaseBinding', 'refunds-payout-file-production').state, 'Undeploy')                 // no file goes at 02:30
  deepEqual(wishOf(stop('sender'), frozen(cell), placeOf(cell)).paused, ['sender'])
  deepEqual(wishOf({ ...cell, paused: 'R-1101' }, frozen(cell), placeOf(cell)).paused, ['*'])
})

test('Whoever calls shows a pass for that one app, and whoever is called has the keys to check it', () => {
  const cell = refunds(), releases = freeze(cell, shared, placeOf(cell)).objects.map(o => o.spec)
  const parameters = (name: string) => releases.find(r => r.owner.componentName === name).componentProfile.parameters
  deepEqual([parameters('refunds-api').app, parameters('refunds-api').part, parameters('refunds-api').passes], ['refunds', 'api', ['payments']])
  deepEqual(parameters('refunds-sender').passes, ['payments'])                                                                 // none for the partner
  const keys = (file: Cell, name: string, where = file.environment) => one(bind(file, frozen(file), running(file), shared, placeOf(file, 41)), 'ReleaseBinding', `${name}-${where}`).componentTypeEnvironmentConfigs.keys
  deepEqual([keys(cell, 'refunds-api'), keys(refunds({ environment: 'staging' }), 'refunds-api'), keys(cell, 'refunds-sender')], ['keys of production', 'keys of nonprod', undefined])
  equal(keys(refunds({ components: { api: { ...cell.components.api, openTo: ['public'] } } }), 'refunds-api'), '')              // no other app may call it
  const preview = refunds({ environment: 'preview' }), made = freeze(preview, shared, placeOf(preview, 41)).objects[0].spec.componentProfile.parameters
  deepEqual([made.name, made.app, made.passes], ['refunds-pr-41-api', 'refunds', ['payments']])                                  // it calls as refunds
  const text = JSON.stringify({ platform: { issuer: 'x', keys: [] }, production: { issuer: 'x', keys: [{ kid: 'a' }] } })
  deepEqual(sharedOf([], [], 'r', '', text).keys, { platform: '{"keys":[]}', production: '{"keys":[{"kid":"a"}]}' })
})

test('A component may use another one of its own app, and nothing else inside that app', () => {
  const { api, sender } = refunds().components, desk = { type: 'web 3.1.0', uses: ['api'] }, cell = refunds({ components: { api, sender, desk } })
  check(cell, shared)
  const { objects } = freeze(cell, shared, placeOf(cell)), made = objects.find(o => o.spec.owner.componentName === 'refunds-desk')!.spec
  const home = cellNamespace('refunds', 'production'), host = `refunds-api.${home}.svc.cluster.local`
  deepEqual(made.workload.container.env, [{ key: 'API_URL', value: `http://${host}:8080` }])
  deepEqual(made.componentProfile.parameters.reach, [{ host, port: 8080, cell: home, label: 'pavedroads.dev/component', value: 'refunds-api' }])
  deepEqual(made.componentProfile.parameters.passes, ['refunds'])
  const config = (file: Cell, name: string) => one(bind(file, frozen(file), running(file), shared, placeOf(file)), 'ReleaseBinding', `refunds-${name}-production`).componentTypeEnvironmentConfigs
  deepEqual([config(cell, 'api').callers, config(cell, 'desk').callers, config(refunds(), 'api').callers], [['merchant-app', 'refunds'], [], ['merchant-app']])
  equal(config(refunds({ components: { api: { type: 'api 3.1.0' }, desk } }), 'api').keys, 'keys of production')               // so the api can check the pass
  throws(() => check(refunds({ components: { api, sender, desk: { ...desk, uses: ['desk'] } } }), shared), /desk uses "desk", which is not in this app/)
  throws(() => check(refunds({ components: { api, sender, desk: { ...desk, uses: ['sender'] } } }), shared), /desk uses sender, and a worker answers nobody/)
})

test('No app is called k3s, because the clusters take passes for that name', () => {
  throws(() => check({ ...refunds(), app: 'k3s' }, shared), /no app can be called k3s/)
  throws(() => check(refunds({ components: { api: { type: 'api 3.1.0', calls: ['k3s'] } } }), shared), /no app can be called k3s/)
})

test('Before production an app answers at its own address, also when its file opens nothing', () => {
  const doors = (cell: Cell) => plates(cell, shared, placeOf(cell)).filter(t => t.kind === 'Endpoint' && t.spec.parameters?.host).map(t => [t.metadata.name, t.spec.type.name, t.spec.parameters.host])
  const only = (environment: string, components: Cell['components']) => refunds({ environment, components, resources: {} })
  const api = { type: 'api 3.1.0' }, web = { type: 'web 3.1.0' }
  deepEqual(doors(only('development', { api })), [['refunds-api-public', 'paved-public', 'refunds']])
  deepEqual(doors(only('staging', { api, web })), [['refunds-web-public', 'paved-public', 'refunds']])
  deepEqual(doors(only('production', { api })), [])
  deepEqual([hostsOf(only('development', { api }), placeOf(only('development', { api }))), hostsOf(only('production', { api }), placeOf(only('production', { api })))], [['refunds'], []])
  deepEqual(doors(only('development', { web: { ...web, openTo: ['staff'] } })), [['refunds-web-staff', 'paved-staff', 'refunds']])      // the sign-in stands before it
  deepEqual(doors(only('production', { api: { ...api, openTo: ['public'] }, web: { ...web, openTo: ['public'] } })), [['refunds-api-public', 'paved-public', 'api-refunds'], ['refunds-web-public', 'paved-public', 'refunds']])
})

test('A page for two teams opens for both of them, and one that names staff opens for everybody of ours', () => {
  const page = (...openTo: string[]) => refunds({ components: { web: { type: 'web 3.1.0', openTo } }, resources: {} })
  const who = (cell: Cell) => plates(cell, shared, placeOf(cell)).find(t => t.metadata.name === 'refunds-web-staff')?.spec.parameters.who
  deepEqual([who(page('team/settlement')), who(page('team/settlement', 'team/checkout')), who(page('team/settlement', 'staff')), who(page('public'))], ['team-settlement', 'team-checkout.team-settlement', 'staff', undefined])
  check(page('team/settlement', 'team/checkout'), shared)
  throws(() => check(page(...['checkout', 'settlement', 'risk-and-fraud', 'customer-care', 'treasury'].map(team => `team/${team}`)), shared), /openTo names too many teams/)
})

test('A component that left the app is switched off, and only after its last calls', () => {
  const old = refunds({}, '1'), cell = refunds({}, '2')
  delete cell.components.sender
  const during = objects(cell, { ...running(old), next: frozen(cell), step: 'fifty', share: 50, workers: 'old' })
  equal(one(during, 'ReleaseBinding', 'refunds-sender-production').state, 'Active')
  const after = objects(cell, { ...running(old), main: frozen(cell), healthy: [frozen(cell), frozen(old)] })
  equal(one(after, 'ReleaseBinding', 'refunds-sender-production').state, 'Undeploy')
})

test('A login stays until the last version that uses it is gone', () => {
  const old = refunds({}, '1'), cell = refunds({}, '2')
  cell.components.api.uses = ['refund-asked']
  const users = (state: State) => one(objects(cell, state), 'ResourceReleaseBinding', 'refunds-db-production').resourceTypeEnvironmentConfigs.users
  deepEqual(users({ ...running(old), next: frozen(cell), step: 'ten', share: 10 }), ['refunds-api', 'refunds-sender'])
  deepEqual(users(running(cell)), ['refunds-sender'])
})

test('A preview has only made-up secrets, no partner, no public door, and goes for good', () => {
  const cell = refunds({ environment: 'preview' }), place = placeOf(cell, 41), { release, objects: things } = freeze(cell, shared, place)
  const all = [...plates(cell, shared, place), ...things, ...bind(cell, release, { ...firstState(''), main: release, open: true }, shared, place)]
  ok(all.every(t => t.metadata.name.startsWith('refunds-pr-41')))
  const sender = things.find(t => t.kind === 'ComponentRelease' && t.metadata.name.startsWith('refunds-pr-41-sender'))!
  deepEqual(sender.spec.workload.container.env.find((one: any) => one.key === 'CARD_PROCESSOR_KEY'), { key: 'CARD_PROCESSOR_KEY', value: 'made-up-for-a-test-copy' })
  ok(!/secretKeyRef|ExternalSecret/.test(JSON.stringify(all)), 'and nothing leads to a real one')
  deepEqual(all.filter(t => t.kind === 'Endpoint').map(t => t.spec.type.name), ['paved-inside', 'paved-staff'])
  equal(one(all, 'ResourceReleaseBinding', 'refunds-pr-41-db-preview').retainPolicy, 'Delete')
  ok(JSON.stringify(things).includes('payments-api.dp-pavedroads-payments-development-'))
})

test('No door for staff before their entrance asks for a sign-in', () => {
  const cell = refunds(); cell.components.api.openTo = { staff: ['see'], public: ['see'] }
  const doors = (staff: boolean) => plates(cell, shared, { ...placeOf(cell), staff }).filter(t => t.kind === 'Endpoint').map(t => t.metadata.name)
  deepEqual(doors(true), ['refunds-api', 'refunds-api-public', 'refunds-api-staff'])
  deepEqual(doors(false), ['refunds-api', 'refunds-api-public'])
})

test('The same input gives the same objects, letter for letter', () => {
  equal(JSON.stringify(objects(refunds(), running(refunds()))), JSON.stringify(objects(refunds(), running(refunds()))))
})

test('What a release holds does not change by accident', () => {
  // When this mark changes, every app gets a new release, all at the same time. Change it only when you want that, and say so in your pull request.
  equal(frozen(refunds()).id, '59b92800ed')
})

test('No app answers at the address of the emergency key', () => {
  const api = { type: 'api 3.1.0', openTo: { public: ['see'] }, copies: 1 }
  throws(() => check({ ...refunds({ components: { api }, resources: {} }), app: 'by-hand' }, shared), /That is the address of the emergency key/)
  throws(() => check({ ...refunds({ components: { api, by: api }, resources: {} }), app: 'hand' }, shared), /That is the address of the emergency key/)
})
