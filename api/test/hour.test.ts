// GitHub answers an App only so often in an hour. What did not change is free, comfort waits when little is left, and Platform hears of it before Pave stands still.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { askedBy } from '../github.ts'
import { sayHour, watchTheHour } from '../hour.ts'
import { world } from './world.ts'

const quiet = (seconds: number) => new Promise(done => setTimeout(done, seconds * 1000))

test('Two hundred looks at a world in which nothing happens cost nothing', async t => {
  const w = await world(t), program = await w.start(), read = { contents: 'read', pull_requests: 'read' } as const
  const counted = () => w.github.asked.filter(one => one.status !== 304 && !one.path.startsWith('/app'))
  for (let before = -1, i = 0; before !== counted().length && i < 30; i++) { before = counted().length; await quiet(1) }          // until each loop has seen everything once
  const { github } = program.pave, one = github.with('org', read), other = github.with('org', { contents: 'read' }), looks = async () => {
    await one.get('/git/ref/heads/main'); await other.get('/git/ref/heads/main')          // two askers with other rights have two tokens, and each token has marks of its own
    await one.all('/pulls?state=all&per_page=100'); await one.file('repositories.yaml'); await one.news('/pulls?state=open&per_page=100')
  }
  await looks()
  const left = w.github.left, asked = w.github.asked.length, had = counted().length
  for (let i = 0; i < 40; i++) await looks()
  await quiet(2)
  assert.ok(w.github.asked.length - asked >= 200, `${w.github.asked.length - asked} questions`)
  assert.equal(left - w.github.left, 0, counted().slice(had).map(one => `${one.status} ${one.method} ${one.path}`).join('\n'))
  // Somebody changes a file: the next look sees it, and only that one is counted.
  w.github.commit('org', { 'note.md': 'new' }, 'A note')
  assert.equal((await other.get('/git/ref/heads/main')).object.sha, w.github.main('org').sha)
  // What hangs on an exact commit is asked once and never again.
  const { sha } = w.github.main('org')
  assert.deepEqual([await one.file('note.md', sha), await one.file('note.md', sha)], ['new', 'new'])
  assert.equal(w.github.asked.filter(ask => ask.path.includes('note.md') && ask.path.includes(sha)).length, 1)
})

test('Whoever changes an answer changes only their own copy', async t => {
  const w = await world(t), program = await w.start(), repo = program.pave.github.with('org', { contents: 'read' })
  for (const text of ['one', 'two', 'three']) w.github.commit('org', { 'note.md': text }, text)
  const first = await repo.get('/commits?per_page=3'), words = first.map((one: any) => one.commit.message)
  first.reverse()
  assert.deepEqual((await repo.get('/commits?per_page=3')).map((one: any) => one.commit.message), words)
})

test('Little is left of the hour: comfort waits, a release does not, and Platform hears of it once', async t => {
  const w = await world(t), program = await w.start(), { pave } = program, repo = pave.github.with('org', { contents: 'read' }), look = watchTheHour(pave)
  const open = async () => (await pave.records.sql<any[]>`select r.state, e.data from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'alarm' and e.data->>'text' like '%questions to GitHub%'`).map(row => row.state)
  w.github.left = 1400
  await repo.get('/git/ref/heads/main?one')
  await assert.rejects(askedBy('boards', () => repo.get('/git/ref/heads/main')), { status: 503, message: /^Little is left of GitHub's hour, so this waits until \d\d:\d\d$/ })
  assert.ok((await askedBy('step production', () => repo.get('/git/ref/heads/main'))).object.sha)
  await look()
  assert.deepEqual(await open(), [], 'a quarter is still there')
  w.github.left = 400; w.github.commit('org', { 'note.md': 'new' }, 'A note')
  await askedBy('step production', () => repo.get('/git/ref/heads/main'))
  await look(); await look()
  assert.deepEqual(await open(), ['open'])
  assert.match(sayHour(pave.github.hour!), /^GitHub counted \d+ questions of this program and \d+ were free, because nothing had changed\. \d+ of 5000 are left until \d\d:\d\d\. Most came from: .*step production 2/)
  // The next hour begins.
  w.github.left = 5000; w.github.until += 3600_000; w.github.commit('org', { 'note.md': 'newer' }, 'A note')
  await askedBy('step production', () => repo.get('/git/ref/heads/main'))
  assert.ok((await askedBy('boards', () => repo.get('/git/ref/heads/main'))).object.sha, 'comfort goes on')
  await look()
  await w.until('it is over', async () => (await open())[0] !== 'open')
})

// Seen on the first day: "The hour is over", 25 minutes before it was, and from then on only every other answer counted.
test('GitHub names the end of one hour a few seconds earlier or later: it stays the same hour, and every answer counts', async t => {
  const w = await world(t), program = await w.start(), { github } = program.pave, repo = github.with('org', { contents: 'read' }), end = w.github.until
  let n = 0
  const ask = (until: number, left: number) => { w.github.until = until; w.github.left = left; return askedBy('step production', () => repo.get(`/git/ref/heads/main?${++n}`)) }
  await ask(end, 3000)
  const { hour } = github
  await ask(end + 3000, 2000); await ask(end, 1000)
  assert.equal(github.hour, hour, 'one hour')
  assert.ok(hour!.left < 1001, `${hour!.left} left`)
  await ask(end + 3600_000, 5000)
  assert.notEqual(github.hour, hour)
  const next = github.hour
  await ask(end, 7)
  assert.equal(github.hour, next); assert.ok(next!.left > 4900, 'a late answer of the hour before changes nothing')
})
