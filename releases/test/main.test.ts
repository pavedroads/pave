// The release controller as a whole: the real program, against a small stand-in for Kubernetes, and one for Prometheus that knows no call.
import { equal, match } from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { firstState, placeOf, wishOf } from '../../cells/cells.ts'
import type { Cell, State } from '../../cells/cells.ts'
import { kubernetes } from '../../cells/test/kubernetes.ts'
import { frozen, refunds, running } from '../../cells/test/world.ts'

async function start(t: TestContext) {
  const kube = await kubernetes()
  const figures = createServer((_, reply) => reply.end(JSON.stringify({ data: { result: [] } }))).listen(0, '127.0.0.1')
  await new Promise(done => figures.once('listening', done))
  const program = spawn(process.execPath, [fileURLToPath(new URL('../../main.ts', import.meta.url)), 'releases'], { env: { KUBE_URL: kube.address, PROMETHEUS_URL: `http://127.0.0.1:${(figures.address() as AddressInfo).port}`, EVERY_SECONDS: '0.05' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  for (const stream of [program.stdout, program.stderr]) stream.on('data', text => { said += text })
  t.after(() => { program.kill(); kube.close(); figures.close() })
  const name = (app: string) => `pave-release-${app}-production`, data = (app: string) => kube.get('v1', 'ConfigMap', 'pavedroads', name(app))?.data ?? {}
  return {
    said: () => said, data,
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
