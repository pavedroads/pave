import assert from 'node:assert/strict'
import { test } from 'node:test'
import postgres from 'postgres'
import { OtherAsk, Records, broken, digestOf, openDatabase, type NewAsk } from '../records.ts'
import { database } from './database.ts'

const create = (key: string, more: Partial<NewAsk> = {}): NewAsk => ({ ask: 'create', app: 'refunds', team: 'checkout', person: 'leila-haddad', what: { type: 'api' }, caller: 'leila-haddad', key, steps: [{ name: 'line' }, { name: 'files', input: { language: 'node' } }], ...more })

test('An ask gets its number once: the same key, and the same ask while the first is open', async t => {
  const { url } = await database(t), sql = openDatabase(url), records = new Records(sql)
  t.after(() => sql.end())
  const first = await records.begin(create('one'))
  assert.deepEqual(first, { record: 'R-1001', joined: false })
  assert.deepEqual(await records.begin(create('one')), { record: 'R-1001', joined: true })
  assert.deepEqual(await records.begin(create('two')), { record: 'R-1001', joined: true }, 'the same ask under a new key joins the first')
  await assert.rejects(records.begin(create('one', { app: 'fees' })), OtherAsk)
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => records.begin(create(`many-${i}`, { app: 'fees' }))))
  assert.equal(new Set(many.map(m => m.record)).size, 1, 'twelve at the same moment are one')
  assert.equal(many.filter(m => !m.joined).length, 1)
  await records.end('R-1001', 'refused', 'sofia-marques', { reason: 'not now' })
  assert.deepEqual(await records.begin(create('three')), { record: 'R-1003', joined: false }, 'a refused ask keeps its number, and a new one gets its own')
  assert.equal((await records.begin(create('p', { prefix: 'P', ask: 'partner' }))).record, 'P-101', 'the numbers before that stand in security-guardrails already')
})

test('Somebody changes the past', async t => {
  const { url, admin } = await database(t), sql = openDatabase(url), records = new Records(sql), root = postgres(admin, { max: 1, onnotice: () => {} })
  t.after(() => Promise.all([sql.end(), root.end()]))
  const { record } = await records.begin(create('one'))
  await Promise.all(['a', 'b', 'c', 'd'].map(what => records.say(record, 'pave', what, { b: 1, a: [{ d: 2, c: null }] })))
  const entries = await records.entries(record)
  assert.deepEqual(entries.map(e => e.n), [1, 2, 3, 4, 5])
  assert.equal(broken(entries), undefined)
  const { digest, ...rest } = entries[2]!
  assert.equal(digestOf(rest), digest)
  await assert.rejects(sql`update entries set who = 'evil' where n = 3`, /permission denied/)
  await assert.rejects(sql`delete from entries where n = 3`, /permission denied/)
  await assert.rejects(sql`drop table entries cascade`, /must be owner/, 'also the owner of the database takes no table away')
  await assert.rejects(sql`drop function never_changes() cascade`, /must be owner/)
  await assert.rejects(root`update entries set who = 'evil' where n = 3`, /never changed/)
  await root`alter table entries disable trigger all`
  await root`update entries set who = 'evil' where n = 3`
  assert.equal(broken(await records.entries(record)), 3)
  await root`delete from entries where n = 3`
  assert.equal(broken(await records.entries(record)), 3)
})

test('A record tells who asked, who agreed and what came out', async t => {
  const { url } = await database(t), sql = openDatabase(url), records = new Records(sql)
  t.after(() => sql.end())
  const { record } = await records.begin(create('one', { ask: 'release', reason: 'Refunds up to 120 days', what: { version: 'v1.1.0' } }))
  await records.say(record, 'pave', 'checked', { wrote: ['leila-haddad'], read: ['sofia-marques'] })
  await records.say(record, 'sofia-marques', 'agreed', { note: 'rehearsal' })
  assert.equal(await records.end(record, 'done', 'pave'), true)
  assert.equal(await records.end(record, 'failed', 'pave'), false, 'an end is an end')
  const said = (await records.read(record))!
  assert.deepEqual([said.state, said.asked.person, said.reason, said.app], ['done', 'leila-haddad', 'Refunds up to 120 days', 'refunds'])
  assert.deepEqual([said.wrote, said.read], [[{ person: 'leila-haddad' }], [{ person: 'sofia-marques' }]])
  assert.deepEqual(said.agreed.map((a: any) => [a.person, a.note]), [['sofia-marques', 'rehearsal']])
  assert.equal(said.entries.length, 4)
})
