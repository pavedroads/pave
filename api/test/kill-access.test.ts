// Kills the real program in the middle of a look, at moments that nobody chose.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { appFile } from './company.ts'
import { what } from './killing.ts'
import { world } from './world.ts'

test("Killed in the middle of a look: every word stands in the record once, and the look has one end", async t => {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() })
  w.kube.wish({ apiVersion: 'pavedroads.dev/v1', kind: 'Cell', app: 'refunds', environment: 'production', version: 'v1.4.0', image: `sha256:${'a'.repeat(64)}`, record: 'R-1', components: { api: { type: 'api' } } } as any); w.kube.healthy('refunds', 'production')
  const life = await w.lives(), { records } = w.pave().pave
  /** One call with the same key, until it has an answer. */
  const call = async (who: string, method: string, path: string, body?: object): Promise<any> => {
    for (const key = randomUUID(), end = Date.now() + 40_000; ;) {
      const said = life.port ? await w.call(life, who, method, path, body, { key }).catch(error => { if (Date.now() > end) throw error }) : undefined
      if (said && said.status !== 503) return said.body
      await new Promise(done => setTimeout(done, 25))
    }
  }
  let over = false
  const killer = (async () => { while (!over && life.kills < 20) { if (life.port) { await new Promise(done => setTimeout(done, Math.random() * 220)); if (!over) life.kill() } await new Promise(done => setTimeout(done, 5)) } })()
  try {
    const { record } = await call('yuki-tanaka', 'POST', '/v1/access', { app: 'refunds', reason: 'INC-209' })
    await call('pave-approval', 'POST', '/v1/approval/answers', { record, answer: 'yes', by: ['sofia-marques'], permit: { a: 1 } })
    await w.until('the look', async () => (await call('look-door-production', 'GET', '/v1/looks')).length, undefined, 30)
    await call('look-door-production', 'POST', `/v1/looks/${record}`, { open: true, until: new Date(Date.now() + 3_600_000).toISOString() })
    for (const word of ['health', 'settings', 'health']) assert.ok((await call('yuki-tanaka', 'POST', `/v1/access/${record}/words`, { word })).number)
    await call('look-door-production', 'POST', `/v1/looks/${record}`, { over: 'end' })
    await w.until('it ends', async () => (await records.row(record))!.state === 'done', undefined, 30)
    over = true
    assert.deepEqual(await what(records, record), ['asked', 'agreed', 'opened', 'typed', 'typed', 'typed', 'closed', 'done'])
    assert.ok(life.kills >= 2, `killed ${life.kills} times`)
  } finally { over = true; await killer }
})
