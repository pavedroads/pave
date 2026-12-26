import assert from 'node:assert/strict'
import { createCipheriv, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { News } from '../news.ts'
import { keepBoards, takeNews, unlock } from '../org-news.ts'
import { Bucket } from '../outside.ts'
import { standInStore } from './store.ts'
import { world } from './world.ts'

/** As `programs/news.ts` of company-org locks it. */
function lock(text: string, forWhom: KeyObject, bound: string): string {
  const fresh = generateKeyPairSync('x25519'), iv = randomBytes(12), raw = fresh.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey: fresh.privateKey, publicKey: forWhom }), raw, bound, 32)), iv).setAAD(Buffer.from(bound))
  return Buffer.concat([raw, iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url')
}
const pair = generateKeyPairSync('x25519'), PRIVATE = 'somebody-else was in checkout without a line'
const seen = (key = pair.publicKey) => ({ 'pave-request': { 'pave-request.json': JSON.stringify({ apiVersion: 'pavedroads.dev/v1', kind: 'Request', ask: 'news', sealed: lock(JSON.stringify({ from: 'people.yml', at: '2026-12-28T02:00:09.000Z', details: [PRIVATE] }), key, 'company-org/news') }) } })
async function scene(t: TestContext) {
  const w = await world(t), { pave } = w.pave(), news = new News(pave, { news: takeNews(pave, pair.privateKey) })
  w.github.addRepo('platform-clusters')
  return { w, pave, look: async () => { await news.one('company-org', await pave.org()); await Promise.all(pave.steps.busy.values()) }, cards: () => w.github.repo('company-org').issues }
}

test('Somebody was in a team without a line: Security has one card, and what it is stands only where Security reads it', async t => {
  const { w, pave, look, cards } = await scene(t), PEOPLE = { path: '.github/workflows/people.yml', shared: [], event: 'repository_dispatch' }
  w.github.run('company-org', { ...PEOPLE, artifacts: seen() })
  await look(); await look()
  assert.deepEqual(cards().map(({ title, by, labels }) => [title, by, labels]), [['people.yml saw one thing that only Security may read', 'pavedroads-pave[bot]', []]])
  assert.doesNotMatch(JSON.stringify(cards()), /somebody-else/, 'the card is public')
  const [row] = await pave.records.sql<any[]>`select record, team, state from records`, entries = await pave.records.entries(row.record)
  assert.deepEqual([row.team, row.state, entries[0]!.data.details], ['security', 'done', [PRIVATE]])
  const program = await w.start(), read = async (who: string) => (await w.call(program, who, 'GET', `/v1/records/${row.record}`))
  assert.match(JSON.stringify((await read('daniel-okafor')).body), /somebody-else/)
  assert.doesNotMatch(JSON.stringify((await read('leila-haddad')).body), /somebody-else/)
  assert.equal((await read('leila-haddad')).body.message, `${row.record} is for Security, and for whoever stands in it.`)
})

test('Something that Pave cannot open stops nothing: Platform hears of it once', async t => {
  const { w, pave, look } = await scene(t), PEOPLE = { path: '.github/workflows/people.yml', shared: [], event: 'repository_dispatch' }
  for (let i = 0; i < 3; i++) { w.github.run('company-org', { ...PEOPLE, artifacts: seen(generateKeyPairSync('x25519').publicKey) }); await look() }
  assert.deepEqual((await pave.records.sql<any[]>`select ask, team from records`).map(row => [row.ask, row.team]), [['alarm', 'platform']])
  w.github.run('company-org', { ...PEOPLE, artifacts: seen() })
  await look()
  assert.equal((await pave.records.sql<any[]>`select 1 from records where ask = 'card'`).length, 1, 'the next good one arrives')
})

test('An owner deletes a board: the copy of last night lies where the records go, and nobody can change it', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-28T00:20:00Z') })
  const { w, pave } = await scene(t), store = await standInStore(t), bucket = new Bucket(store.settings), boards = [{ number: 8, title: 'Checkout', cards: [{ title: 'Refunds up to 120 days' }] }]
  const night = (day: string, about = {}, bound = 'company-org/copy') => w.github.run('company-org', { path: '.github/workflows/people.yml', shared: [], event: 'repository_dispatch', updated: `${day}T00:03:00.000Z`, artifacts: { boards: { 'boards.locked': lock(JSON.stringify({ at: `${day}T00:03:00.000Z`, boards }), pair.publicKey, bound) } }, ...about })
  night('2026-12-27'); night('2026-12-28'); night('2026-12-26', { event: 'pull_request', branch: 'somebody' })
  assert.deepEqual((await keepBoards(pave, bucket, pair.privateKey)).sort(), ['boards/2026-12-27.json', 'boards/2026-12-28.json'], 'also the night that Pave missed, and nothing of a branch')
  assert.deepEqual(await keepBoards(pave, bucket, pair.privateKey), [])
  assert.deepEqual(JSON.parse(store.objects.get('boards/2026-12-28.json')!).boards, boards)
  await bucket.add('boards/2026-12-28.json', '{}')
  assert.match(store.objects.get('boards/2026-12-28.json')!, /Refunds up to 120 days/)
  assert.equal((await pave.records.sql`select 1 from records`).length, 0)
  t.mock.timers.setTime(Date.parse('2026-12-29T18:00:00Z'))
  await keepBoards(pave, bucket, pair.privateKey)
  assert.equal((await pave.records.entries('INC-1'))[0]!.data.text, 'There is no copy of the boards from last night')
  assert.throws(() => unlock(lock('{}', pair.publicKey, 'company-org/copy'), pair.privateKey, 'company-org/news'), 'a copy never passes for news')
})
