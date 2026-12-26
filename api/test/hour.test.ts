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
  // Until each loop has seen everything once. The clock comes last, and on a busy computer more than a second later.
  await w.until('the first turn of the clock', () => counted().some(one => one.path.includes('/nobody-looks.yml/')))
  for (let before = -1, i = 0; before !== counted().length && i < 30; i++) { before = counted().length; await quiet(1) }
  const { github } = program.pave, one = github.with('company-org', read), other = github.with('company-org', { contents: 'read' }), looks = async () => {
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
  w.github.commit('company-org', { 'note.md': 'new' }, 'A note')
  assert.equal((await other.get('/git/ref/heads/main')).object.sha, w.github.main('company-org').sha)
  // What hangs on an exact commit is asked once and never again.
  const { sha } = w.github.main('company-org')
  assert.deepEqual([await one.file('note.md', sha), await one.file('note.md', sha)], ['new', 'new'])
  assert.equal(w.github.asked.filter(ask => ask.path.includes('note.md') && ask.path.includes(sha)).length, 1)
})

test('Whoever changes an answer changes only their own copy', async t => {
  const w = await world(t), program = await w.start(), repo = program.pave.github.with('company-org', { contents: 'read' })
  for (const text of ['one', 'two', 'three']) w.github.commit('company-org', { 'note.md': text }, text)
  const first = await repo.get('/commits?per_page=3'), words = first.map((one: any) => one.commit.message)
  first.reverse()
  assert.deepEqual((await repo.get('/commits?per_page=3')).map((one: any) => one.commit.message), words)
})

// Without the loops of the program: an answer of theirs that is still on its way names the hour that the test has just ended.
test('Little is left of the hour: comfort waits, a release does not, and Platform hears of it once', async t => {
  const w = await world(t), { pave } = w.pave(), repo = pave.github.with('company-org', { contents: 'read' }), look = watchTheHour(pave)
  const open = async () => (await pave.records.sql<any[]>`select r.state, e.data from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'alarm' and e.data->>'text' like '%questions to GitHub%'`).map(row => row.state)
  w.github.left = 1400
  await repo.get('/git/ref/heads/main?one')
  await assert.rejects(askedBy('boards', () => repo.get('/git/ref/heads/main')), { status: 503, message: /^Little is left of GitHub's hour, so this waits until \d\d:\d\d$/ })
  assert.ok((await askedBy('step production', () => repo.get('/git/ref/heads/main'))).object.sha)
  await look()
  assert.deepEqual(await open(), [], 'a quarter is still there')
  w.github.left = 400; w.github.commit('company-org', { 'note.md': 'new' }, 'A note')
  await askedBy('step production', () => repo.get('/git/ref/heads/main'))
  await look(); await look()
  assert.deepEqual(await open(), ['open'])
  assert.match(sayHour(pave.github.hour!), /^GitHub counted \d+ questions of this program and \d+ were free, because nothing had changed\. \d+ of 5000 are left until \d\d:\d\d\. Most came from: .*step production 2/)
  // The next hour begins.
  for (const one of pave.github.hours) one.until = 0
  w.github.left = 5000; w.github.until += 3600_000; w.github.commit('company-org', { 'note.md': 'newer' }, 'A note')
  await askedBy('step production', () => repo.get('/git/ref/heads/main'))
  assert.ok((await askedBy('boards', () => repo.get('/git/ref/heads/main'))).object.sha, 'comfort goes on')
  await look()
  await w.until('it is over', async () => (await open())[0] !== 'open')
})

// Seen on the first day: what stands in Git has an hour of its own at GitHub, under the same name. Its answers hid that the other hour ran dry.
test('GitHub keeps two counts with one name: each answer counts in its own, and the one with less left decides', async t => {
  const w = await world(t), { pave: { github } } = w.pave(), soon = Date.now() + 600_000, later = soon + 2_040_000, said: string[] = []
  github.hours = []
  const hears = (until: number, left: number, status = 200) => askedBy('step production', async () => github.count(new Response(null, { status, headers: { 'x-ratelimit-reset': String(Math.floor(until / 1000)), 'x-ratelimit-remaining': String(left), 'x-ratelimit-limit': '5300' } })))
  await hears(soon, 1700); await hears(later, 5200); await hears(soon, 1400); await hears(soon + 3000, 1300); await hears(later, 5199, 304)
  assert.deepEqual(github.hours.map(({ left, free, most }) => [left, free, most.get('step production')]), [[1300, 0, 3], [5199, 1, 1]], 'its end is named three seconds later now and then, and it stays the same hour')
  assert.equal(github.hour!.left, 1300)
  await assert.rejects(askedBy('boards', async () => github.spare()), /Little is left/)
  const look = watchTheHour({ github, log: ({ text }: any) => said.push(text), records: { sql: async () => [] } } as any)
  await look()
  assert.deepEqual(said.map(text => /(\d+) of 5300 are left/.exec(text)?.[1]), ['1300', '5199'])
  github.hours[0]!.until = Date.now() - 1
  await hears(soon - 3600_000, 7)
  assert.deepEqual([github.hour!.left, github.hours.length], [5199, 2], 'an answer of an hour that is over changes nothing')
  await askedBy('boards', async () => github.spare())
  await look()
  assert.match(said.at(-1)!, /^The hour is over\. .*1300 of 5300/)
})
