// Kills the real program right after each change it makes, and looks at the end whether anything was done twice or not at all.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { afterEachChange, begins, ended, once } from './killing.ts'
import { world } from './world.ts'

test('OpenRiti stops in the middle: killed after each change, refunds is there once, and in staging once', async t => {
  const w = await world(t), life = await w.lives(), { records } = w.pave().pave, killed = afterEachChange(w, life), begun = await begins(w, life)
  await ended(w, records, ['create', 'image'], 2)
  assert.ok(killed.length >= 18, `killed ${killed.length} times: ${killed.join(', ')}`)
  await once(w, records, begun)
})
