// The store of images takes the call and never answers. Whoever waits for it hears that soon, and not after ten minutes.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { registry as ask } from '../image.ts'
import { Registry } from '../registry.ts'

test('A question to the store has ten seconds', async t => {
  const silent = createServer(() => {}).listen(0, '127.0.0.1')
  await new Promise(done => silent.once('listening', done))
  t.after(() => { silent.closeAllConnections(); silent.close() })
  const store = new Registry(`http://127.0.0.1:${(silent.address() as AddressInfo).port}`), began = Date.now()
  assert.equal(store.patience, 10)
  store.patience = 0.2
  await assert.rejects(ask(() => store.document('pavedroads/refunds', 'v1.0.0')), { message: "GitHub's store for images does not answer" })
  assert.ok(Date.now() - began < 5000)
})
