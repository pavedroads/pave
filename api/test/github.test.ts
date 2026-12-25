import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { StandInGitHub, standInKeyService } from '../../test/github.ts'
import { GitHub, Refused, Silent, askedBy, keyService, type Rights } from '../github.ts'

async function scene(t: TestContext, patience?: { long: number; short: number }) {
  const world = await new StandInGitHub().listen()
  const app = world.addApp(6385407, 'pavedroads-pave', { contents: 'write', pull_requests: 'write', workflows: 'write', issues: 'write', deployments: 'write', checks: 'read', actions: 'read', attestations: 'read' })
  world.addRepo('deployments', { 'README.md': 'cells' }); world.addRepo('refunds')
  const keys = await standInKeyService(app)
  t.after(() => Promise.all([world.close(), keys.close()]))
  const github = new GitHub({ app: app.number, sign: keyService(keys.url, 'pave', async () => 'let-me-sign'), url: world.url, ...(patience ? { patience } : {}) })
  return { world, keys, app, github, asked: (method: string, path: RegExp) => world.asked.filter(a => a.method === method && path.test(a.path)) }
}
const read: Rights = { contents: 'read' }, write: Rights = { contents: 'write', pull_requests: 'write' }

test('A stolen token', async t => {
  const { world, github } = await scene(t)
  const token = await github.token('deployments', write)
  const ask = (path: string, method = 'GET') => fetch(`${world.url}/repos/pavedroads/${path}`, { method, headers: { authorization: `Bearer ${token}` }, ...(method === 'GET' ? {} : { body: '{}' }) }).then(a => a.status)
  assert.equal(await ask('deployments'), 200)
  assert.equal(await ask('refunds'), 404, 'it opens no other repository')
  assert.equal(await ask('deployments/check-runs', 'POST'), 403, 'it gives no yes')
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3_601_000 })
  assert.equal(await ask('deployments'), 401, 'it ends after an hour')
})

test('one token serves the steps with the same repository and rights, until shortly before its end', async t => {
  const { github, asked } = await scene(t), repo = github.with('deployments', read)
  assert.deepEqual(await Promise.all([repo.file('README.md'), repo.file('README.md'), repo.file('nothing.md')]), ['cells', 'cells', undefined])
  assert.equal(asked('POST', /access_tokens/).length, 1)
  await github.with('refunds', read).get('')
  await github.with('deployments', write).get('')
  assert.equal(asked('POST', /access_tokens/).length, 3)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 56 * 60_000 })
  await repo.get('')
  assert.equal(asked('POST', /access_tokens/).length, 4)
})

test('a token that GitHub took back is replaced once', async t => {
  const { world, github, asked } = await scene(t), repo = github.with('deployments', read)
  await repo.get('')
  world.tokens.clear()
  assert.equal((await repo.get('')).name, 'deployments')
  assert.equal(asked('POST', /access_tokens/).length, 2)
})

test('a right that the App does not have is refused, and so is a repository that is not there yet', async t => {
  const { github } = await scene(t)
  await assert.rejects(github.with('deployments', { checks: 'write' }).get(''), (e: any) => e instanceof Refused && e.status === 422 && /not granted/.test(e.message))
  await assert.rejects(github.with('fees', read).get(''), (e: any) => e instanceof Refused && e.status === 422 && /does not exist/.test(e.message))
  await assert.rejects(github.with('deployments', read).post('/pulls', {}), (e: any) => e instanceof Refused && e.status === 403)
})

test('only what is new counts', async t => {
  const { world, github } = await scene(t), repo = github.with('deployments', { pull_requests: 'read', contents: 'read' }), list = '/pulls?state=all'
  assert.equal((await repo.news(list)).changed, true)
  assert.equal((await repo.news(list)).changed, false)
  assert.equal(world.asked.at(-1)!.status, 304)
  world.commit('deployments', { 'apps/refunds/staging.yaml': 'a cell' }, 'A cell', { branch: 'pave/R-1001' })
  world.open('deployments', { title: 'refunds in staging', head: 'pave/R-1001' })
  const found = await repo.news(list)
  assert.equal(found.changed, true)
  assert.equal(found.data[0].number, 1)
})

test('half a list counts as none', async t => {
  const { world, github } = await scene(t), repo = github.with('refunds', { issues: 'read' })
  for (let i = 0; i < 5; i++) world.issue('refunds', { title: `Issue ${i}` })
  assert.equal((await repo.all('/issues?per_page=2')).length, 5)
  world.loses = { method: 'GET', path: /issues$/ }
  let pages = 0
  const real = github.send.bind(github)
  github.send = async (...a) => { if (a[1].includes('/issues') && ++pages === 2) world.mood = 'broken'; return real(...a) }
  world.loses = undefined
  await assert.rejects(repo.all('/issues?per_page=2'), Silent)
})

test('GitHub is silent, or our key service: it is nobody\'s fault, and nothing is lost', async t => {
  const { world, keys, github } = await scene(t), repo = github.with('deployments', read)
  keys.silent = true
  await assert.rejects(repo.get(''), (e: any) => e instanceof Silent && /key service/.test(e.message))
  keys.silent = false
  assert.equal((await repo.get('')).name, 'deployments')
  for (const mood of ['off', 'broken'] as const) { world.mood = mood; await assert.rejects(repo.get(''), Silent, mood) }
  world.mood = 'well'
  assert.equal((await repo.get('')).name, 'deployments')
})

test('GitHub takes every question and never answers: the first ones wait, then one at a time finds out whether it is back', async t => {
  const { world, github } = await scene(t, { long: 900, short: 150 }), repo = github.with('deployments', read), took = async (work: () => Promise<unknown>) => { const began = Date.now(); await assert.rejects(work(), Silent); return Date.now() - began }
  await repo.get('')
  world.mood = 'hangs'
  assert.ok(await took(() => askedBy('GET /v1/apps/refunds', () => repo.get(''))) < 500, 'whoever reads for a person does not wait for long')
  const before = world.unheard, waits = await Promise.all(Array.from({ length: 9 }, () => took(() => repo.get(''))))
  assert.equal(world.unheard - before, 1, 'one question goes out')
  assert.deepEqual([waits.filter(ms => ms < 100).length, waits.every(ms => ms < 500)], [8, true], 'and all others hear it at once')
  world.mood = 'well'
  assert.equal((await repo.get('')).name, 'deployments')
  assert.equal((await Promise.all(Array.from({ length: 9 }, () => repo.get('')))).length, 9, 'and everything is as before')
})

test('one that refuses at once costs nobody any time, so everybody goes on asking', async t => {
  const { world, github } = await scene(t), repo = github.with('deployments', read)
  await repo.get('')
  world.mood = 'off'
  const before = world.unheard
  for (const said of await Promise.allSettled(Array.from({ length: 5 }, () => repo.get('')))) assert.equal(said.status, 'rejected')
  assert.equal(world.unheard - before, 5)
})

test('when we asked too often, we wait and do not go on asking', async t => {
  const { world, github } = await scene(t), repo = github.with('deployments', read)
  await repo.get('')
  world.mood = 'limit'
  await assert.rejects(repo.get(''), Silent)
  const before = world.asked.length
  world.mood = 'well'
  await assert.rejects(repo.get(''), Silent)
  assert.equal(world.asked.length, before, 'nothing was asked')
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 61_000 })
  assert.equal((await repo.get('')).name, 'deployments')
})

test('what a run left comes from GitHub\'s store, and our token does not go there', async t => {
  const { world, github } = await scene(t), run = world.run('refunds', { artifacts: { 'pave-request': { 'pave-request.json': '{"ask":"image"}' } } })
  const repo = github.with('refunds', { actions: 'read' }), [left] = await repo.all(`/actions/runs/${run.id}/artifacts`)
  const packed = await repo.bytes(`/actions/artifacts/${left.id}/zip`)
  assert.equal(packed!.subarray(0, 2).toString(), 'PK')
})
