import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Records, openDatabase } from '../records.ts'
import { End, Steps, onlyOne, type Handler, whoIsSilent } from '../steps.ts'
import { database } from './database.ts'

async function scene(t: TestContext, handlers: Record<string, Handler>, steps = Object.keys(handlers)) {
  const { url } = await database(t), sql = openDatabase(url), records = new Records(sql)
  t.after(() => sql.end())
  const { record } = await records.begin({ ask: 'practice', person: 'leila-haddad', what: {}, caller: 'test', key: 'one', steps: steps.map(name => ({ name })) })
  return { url, sql, records, record, steps: new Steps(records, handlers), row: () => records.row(record) }
}
const silent = () => Object.assign(new Error('GitHub does not answer'), { status: 503 })

test('steps run one after the other, and each sees what the ones before gave', async t => {
  const seen: any[] = []
  const s = await scene(t, { first: async () => ({ done: { number: 41 } }), second: async job => { seen.push(job.results.first.number); return { done: {} } } })
  await s.steps.go(s.record)
  assert.deepEqual(seen, [41])
  assert.equal((await s.row())!.state, 'done')
})

test('something takes its time: nothing is lost, and the record says what it waits for', async t => {
  let ready = false, looks = 0
  const s = await scene(t, { line: async job => { looks++; return ready ? { done: job.kept } : { wait: 60, for: 'the yes of Sofia', keep: { number: 7 } } } })
  await s.steps.go(s.record)
  assert.deepEqual({ ...(await s.steps.waitsFor(s.record)), since: '' }, { step: 'line', for: 'the yes of Sofia', since: '' })
  await s.steps.look(); await s.steps.go(s.record)
  assert.equal(looks, 1, 'its time has not come')
  ready = true
  await s.steps.go(s.record, true)
  assert.equal((await s.row())!.state, 'done')
  assert.deepEqual((await s.sql`select result from steps`)[0]!.result, { number: 7 })
})

test('somebody is silent: again after 5 s, 30 s, 2 min and 5 min, and then the record says so once', async t => {
  let tries = 0
  const s = await scene(t, { line: async () => { tries++; throw silent() } }), waits: number[] = []
  for (let i = 0; i < 6; i++) {
    const before = Date.now()
    await s.steps.go(s.record, true)
    waits.push(Math.round(((await s.sql<{ not_before: Date }[]>`select not_before from steps`)[0]!.not_before.getTime() - before) / 1000))
  }
  assert.deepEqual(waits, [5, 30, 120, 300, 300, 300])
  assert.equal(tries, 6)
  assert.deepEqual((await s.records.entries(s.record)).filter(e => e.what === 'waits').map(e => e.data.for), ['GitHub, which does not answer'])
  assert.equal((await s.row())!.state, 'open')
})

// On 25 December 2026 GitHub took no questions for seven minutes, and after it a partner that had waited since 04:10 "waited since 06:39".
test('a silence only interrupts a wait: it goes on from its first minute, and a new wait begins with its own', async t => {
  let turn: () => any = () => ({ wait: 5, for: 'the approval page' })
  const s = await scene(t, { line: async () => turn() }), now = async (): Promise<{ for: string; since: string }> => { await s.steps.go(s.record, true); return (await s.sql<{ result: any }[]>`select result from steps`)[0]!.result }
  const first = await now()
  turn = () => { throw silent() }
  const quiet = await now(); await now()
  assert.notEqual(quiet.for, first.for)
  turn = () => ({ wait: 5, for: 'the approval page' })
  assert.deepEqual([(await now()).since, (await now()).since], [first.since, first.since])
  turn = () => { throw silent() }; await now()
  turn = () => ({ wait: 5, for: 'the build' })
  assert.ok((await now()).since > first.since)
})

test('a step can end the ask, and what was still to do is left', async t => {
  let later = 0
  const s = await scene(t, { line: async () => { throw new End('refused', 'Not now', { reason: 'Friday' }, 'sofia-marques') }, files: async () => { later++; return { done: {} } } })
  await s.steps.go(s.record); await s.steps.look()
  const said = (await s.records.read(s.record))!
  assert.deepEqual([said.state, said.entries.at(-1).who, said.entries.at(-1).data.reason, later], ['refused', 'sofia-marques', 'Friday', 0])
})

test('a restart in the middle: a new program goes on where the old one stopped, and only one works at a time', async t => {
  const did: string[] = []
  let hold = () => {}
  const handlers: Record<string, Handler> = { one: async () => { did.push('one'); return { done: {} } }, two: async () => { did.push('two'); await new Promise<void>(done => { hold = done }); return { done: {} } }, three: async () => { did.push('three'); return { done: {} } } }
  const s = await scene(t, handlers), first = await onlyOne(s.sql)
  assert.equal(first.mine, true)
  const work = s.steps.go(s.record)
  while (did.length < 2) await new Promise(done => setTimeout(done, 5))
  s.steps.stopped = true; hold(); await work                       // killed in the middle of the second step, before it was written down
  const other = openDatabase(s.url), again = new Steps(new Records(other), { ...handlers, two: async () => { did.push('two again'); return { done: {} } } })
  t.after(() => other.end())
  assert.equal((await onlyOne(other)).mine, false)
  await first.release()
  const second = await onlyOne(other)
  assert.equal(second.mine, true)
  await again.look()
  await again.go(s.record)
  assert.deepEqual(did, ['one', 'two', 'two again', 'three'])
  assert.equal((await s.row())!.state, 'done')
  await second.release()
})

test('After "Waits for" stands a thing, and no sentence', () => {
  for (const [says, thing] of [
    ['GitHub does not answer', 'GitHub, which does not answer'], ['GitHub asks us to wait until 06:39', 'GitHub, which answers us again at 06:39'], ['GitHub answers 502', 'GitHub, which answers 502'],
    ['The platform cluster says 500', 'the platform cluster, which says 500'], ['Our key service gives no signature (500)', 'our key service, which gives no signature (500)'], ["GitHub's store for images does not answer", "GitHub's store for images, which does not answer"],
    ['refunds has no main yet', 'refunds, which has no main yet'], ['Something of ours does not work. It is not you', 'something of ours, which does not work. It is not you'], ['a yes from Sofia', 'a yes from Sofia'],
  ]) assert.equal(whoIsSilent(says!), thing)
})
