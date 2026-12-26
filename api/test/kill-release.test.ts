// Kills the real program while a version goes to every customer, and while it comes back.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from 'yaml'
import { cellOf, cellText, readApp } from '../cell.ts'
import { VERSIONS, appFile } from './company.ts'
import { afterEachChange, ask, ended, titles, what } from './killing.ts'
import { world } from './world.ts'

test('A release and the way back, killed after each change: one request, one tag, one page, one order, and the old version is there', async t => {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() })
  const life = await w.lives(), { records } = w.pave().pave, production = () => parse(w.github.file('platform-deployments', 'apps/refunds/production.yaml') ?? 'null'), killed: string[] = []
  const goes = async (version: string, kill: boolean): Promise<{ record: string; image: string }> => {
    w.github.changed = w.kube.changed = undefined
    const { image } = w.build('refunds', version)
    await ended(w, records, ['image'], version === 'v1.0.0' ? 1 : 2)
    w.kube.healthy('refunds', 'staging', 31)
    const seen = kill ? afterEachChange(w, life) : []
    const { body: { record } } = await ask(w, life, 'leila-haddad', '/v1/releases', { app: 'refunds' })
    await w.until('the request', () => titles(w, 'platform-deployments').some(title => title.startsWith(`Release refunds ${version} to production`)), undefined, 25)
    w.approve()
    await ask(w, life, 'pave-approval', '/v1/approval/answers', { record, answer: 'yes', by: 'sofia-marques', note: 'rehearsal' })
    await w.until('Git names it', () => production()?.image === image, () => w.approve(), 25)
    w.deploy(); w.kube.healthy('refunds', 'production')
    await w.until('Latest', async () => (await records.row(record))!.state === 'done', () => w.approve(), 25)
    killed.push(...seen)
    return { record, image }
  }
  const one = await goes('v1.0.0', false)
  w.github.commit('product-api-refunds', { 'app.yaml': appFile('refunds', 'checkout', '    settings: {REFUND_WINDOW_DAYS: 120}\n') }, 'Refunds up to 120 days')
  const two = await goes('v1.1.0', true), repo = w.github.repo('product-api-refunds')
  assert.deepEqual(await what(records, two.record), ['asked', 'agreed', 'agreed-and-merged', 'published', 'calls', 'latest', 'told', 'done'])
  assert.match(w.github.main('platform-deployments').message, new RegExp(`Read and approved by Sofia Marques \\(rehearsal\\)[^]*Run record ${two.record}`))

  const onTheWay = afterEachChange(w, life)
  const back = (await ask(w, life, 'chloe-dubois', '/v1/apps/refunds/rollback', { reason: 'INC-209' })).body.record
  await w.until('the order', () => w.kube.order('refunds', 'production')?.id === `${back}-1`, undefined, 25)
  w.kube.state('refunds', 'production', state => ({ main: state.healthy[1]!, next: null, step: 'returned', held: true, asked: `${back}-1`, healthy: [...state.healthy].reverse() }))
  await w.until('it ends', async () => (await records.row(back))!.state === 'done', () => w.approve(), 25)
  assert.deepEqual(await what(records, back), ['asked', 'ordered', 'calls-went-back', 'told', 'git-names-it', 'latest', 'done'])
  assert.deepEqual((await what(records, two.record)).slice(-2), ['done', 'went-back-later'], 'the record of the release says it once')
  assert.deepEqual([production().version, production().image, production().record], ['v1.0.0', one.image, one.record])
  assert.deepEqual(titles(w, 'platform-deployments').filter(title => /production/.test(title)), ['Release refunds v1.0.0 to production', 'Release refunds v1.1.0 to production', 'Go back to refunds v1.0.0 in production'])
  assert.deepEqual([...repo.refs.keys()].filter(ref => ref.startsWith('tags/')), ['tags/v1.0.0', 'tags/v1.1.0'])
  assert.deepEqual(repo.releases.map(page => [page.tag_name, page.draft, page.prerelease]), [['v1.1.0', false, true], ['v1.0.0', false, false]])
  assert.equal(repo.releases[0]!.body.match(/^Went back: /gm)!.length, 1)
  const { number } = w.github.repo('platform-deployments').pulls.find(pull => pull.title === 'Release refunds v1.1.0 to production')!
  assert.deepEqual(w.github.repo('platform-deployments').issues.find(issue => issue.number === number)!.comments.map(comment => comment.body.split('\n')[0]), ['**refunds v1.1.0 is live**', '**refunds went back to v1.0.0**'], 'the team hears each thing once')
  const shown = () => repo.deployments.filter(one => one.environment === 'production').map(one => `${one.description} ${one.statuses[0]?.state}`)
  await w.until('GitHub shows what runs', () => shown()[0] === 'v1.0.0 success', undefined, 25)
  assert.deepEqual(shown(), ['v1.0.0 success', 'v1.1.0 failure', 'v1.0.0 inactive'], 'the page of refunds shows each version once, and the one that runs on top')
  killed.push(...onTheWay)
  assert.ok(killed.length >= 20 && killed.some(change => change.startsWith('PATCH pave-release-refunds-production')), `killed ${killed.length} times: ${killed.join(', ')}`)
})

test('Pave starts anew while GitHub is silent: Chloe still goes back, because what it needs is written down', async t => {
  const w = await world(t), cell = (version: string, digit: string) => cellText(cellOf({ app: readApp(appFile()), environment: 'production', version, image: `sha256:${digit.repeat(64)}`, record: 'R-900', versions: parse(VERSIONS)['v1.3.0'] }))
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  for (const [version, digit] of [['v1.0.0', '1'], ['v1.1.0', '2']] as const) { w.github.commit('platform-deployments', { 'apps/refunds/production.yaml': cell(version, digit) }); w.deploy(); w.kube.healthy('refunds', 'production') }
  const life = await w.lives(), plan = await w.call(life, 'chloe-dubois', 'POST', '/v1/apps/refunds/rollback?plan=yes', { reason: 'INC-209' })
  assert.deepEqual(plan.body.would, ['every call of refunds goes from v1.1.0 back to v1.0.0', 'the database stays as it is'], JSON.stringify(plan.body))
  w.github.mood = 'off'
  life.kill()
  const back = await ask(w, life, 'chloe-dubois', '/v1/apps/refunds/rollback', { reason: 'INC-209' })
  assert.deepEqual([back.status, back.body.from, back.body.to, w.kube.order('refunds', 'production').do], [202, 'v1.1.0', 'v1.0.0', 'rollback'], JSON.stringify(back.body))
  assert.equal((await w.call(life, 'ravi-shah', 'POST', '/v1/apps/refunds/rollback', { reason: 'INC-209' })).status, 403, 'who may do what is known too')
})
