import assert from 'node:assert/strict'
import { test } from 'node:test'
import { world } from './world.ts'

const asks = (ask: string, more = {}) => ({ 'pave-request': { 'pave-request.json': JSON.stringify({ apiVersion: 'pavedroads.dev/v1', kind: 'Request', ask, ...more }) } })

test('Ben changes "How we work" in the wiki of Checkout: the site is built again, once, and the ask ends when it is online', async t => {
  const w = await world(t), WIKI = { path: '.github/workflows/site.yml', shared: [] }
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}company-handbook: platform\nteam-checkout: checkout\n` })
  w.github.addRepo('company-handbook'); w.github.addRepo('team-checkout', { 'how-we-work.md': 'We read each change before noon' })
  const { pave, news } = w.pave(), builds = () => w.github.repo('company-handbook').events, rows = () => pave.records.sql<any[]>`select record, team, state from records order by asked_at`
  const look = async () => { await news.one('team-checkout', await pave.org()); await pave.steps.look(); await Promise.all(pave.steps.busy.values()); await pave.records.sql`update steps set not_before = now() - interval '1 hour' where state <> 'done'` }

  w.github.run('team-checkout', { ...WIKI, branch: 'an-idea', event: 'pull_request', artifacts: asks('site') })
  w.github.run('team-checkout', { ...WIKI, artifacts: asks('image', { image: `sha256:${'1'.repeat(64)}` }) })
  await look()
  assert.deepEqual([builds().length, (await rows()).length], [0, 0], 'a branch gets nothing, and a wiki can ask for the site only')

  const run = w.github.run('team-checkout', { ...WIKI, artifacts: asks('site') })
  await look(); await look()
  const { record, team } = (await rows())[0]
  assert.deepEqual([team, builds().map(({ type, payload, by }) => [type, payload, by])], ['checkout', [['site', { startedBy: 'pave', record }, 'pavedroads-pave[bot]']]])
  run.attempt = 2; run.updated = new Date(Date.now() + 1000).toISOString()
  const build = w.github.run('company-handbook', { path: '.github/workflows/site.yml', event: 'repository_dispatch', status: 'in_progress', conclusion: null })
  await look()
  assert.deepEqual([(await rows())[0].state, (await pave.steps.waitsFor(record))?.for], ['open', 'the build of the site'])
  Object.assign(build, { status: 'completed', conclusion: 'success' })
  await look()
  assert.deepEqual([(await rows()).map(row => row.state), builds().length], [['done'], 1])
  assert.match((await pave.records.entries(record)).find(entry => entry.what === 'online')!.data.run, /\/company-handbook\/actions\/runs\/\d+/)
})

test('Pave dies right after it asked for the site: there is no second build', async t => {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}company-handbook: platform\nteam-checkout: checkout\n` })
  w.github.addRepo('company-handbook'); w.github.addRepo('team-checkout')
  w.github.run('team-checkout', { path: '.github/workflows/site.yml', shared: [], artifacts: asks('site') })
  const { pave, news } = w.pave(), builds = () => w.github.repo('company-handbook').events
  w.github.loses = { method: 'POST', path: /\/company-handbook\/dispatches$/ }
  await news.one('team-checkout', await pave.org()); await Promise.all(pave.steps.busy.values())
  assert.equal(builds().length, 1)
  w.github.run('company-handbook', { path: '.github/workflows/site.yml', event: 'repository_dispatch' })          // GitHub had heard it
  await pave.records.sql`update steps set not_before = now() - interval '1 hour' where state <> 'done'`
  await pave.steps.look(); await Promise.all(pave.steps.busy.values())
  assert.deepEqual([builds().length, (await pave.records.sql<any[]>`select state from records`)[0].state], [1, 'done'])
})
