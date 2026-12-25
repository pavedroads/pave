// Kills the real program at moments that nobody chose.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { begins, ended, once } from './killing.ts'
import { world } from './world.ts'

test('Killed at any moment, again and again: it goes on where it was', async t => {
  const w = await world(t), life = await w.lives(), { records } = w.pave().pave, waits: number[] = []
  let over = false
  const killer = (async () => { while (!over && life.kills < 25) { if (life.port) { const wait = Math.floor(Math.random() * 260); waits.push(wait); await new Promise(done => setTimeout(done, wait)); if (!over) life.kill() } await new Promise(done => setTimeout(done, 5)) } })()
  try {
    const begun = await begins(w, life)
    await ended(w, records, ['create', 'image'], 2)
    over = true
    await once(w, records, begun)
    assert.ok(life.kills >= 5, `killed ${life.kills} times`)
  } catch (error) { console.error(`the moments of this run, in ms: ${waits.join(' ')}`); throw error } finally { over = true; await killer }
})
