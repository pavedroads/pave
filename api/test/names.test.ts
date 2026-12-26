// An app keeps its one name when its repository gets another one. These are the scenarios of `apps` and `github-link` about it.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import { isApp, listOf, meantFor, namesOf, newRepository, onGitHub, ownName, withLine, withNews } from '../apps.ts'
import { appFile } from './company.ts'
import { world } from './world.ts'

const LINES = `# who owns what
.github: {team: platform, visibility: public}
company-org: platform
product-api-loyalty: merchants
product-api-old-one: {team: checkout, retired: 2026-11-01}
product-api-payments: {team: checkout, was: app-api-payments}
product-job-payouts: settlement
team-checkout: checkout
`

test('One list says which repository belongs to which app, by the name of the app', () => {
  const list = listOf(LINES)
  assert.deepEqual([...list], [
    ['.github', { team: 'platform', repository: '.github' }], ['company-org', { team: 'platform', repository: 'company-org' }], ['loyalty', { team: 'merchants', repository: 'product-api-loyalty' }], ['old-one', { team: 'checkout', repository: 'product-api-old-one', retired: '2026-11-01' }],
    ['payments', { team: 'checkout', repository: 'product-api-payments' }], ['payouts', { team: 'settlement', repository: 'product-job-payouts' }], ['team-checkout', { team: 'checkout', repository: 'team-checkout' }],
  ])
  // What an image from before carries: the front of before, and before that none.
  const payments = [['product', 'api', 'payments'], ['app', 'api', 'payments'], ['payments']].map(words => words.join('-'))
  assert.deepEqual(['payments', ...payments, 'company-org', 'practice-app'].map(name => namesOf(list, name)), [payments, payments, payments, payments, ['company-org'], ['practice-app']])
  assert.equal(namesOf(list, 'payouts')[0], 'product-job-payouts')
  assert.equal(onGitHub(list, 'payments', '/pull/3'), 'https://github.com/pavedroads/product-api-payments/pull/3')
  assert.equal(newRepository({ type: 'web', name: 'desk' }), 'product-web-desk')
  assert.deepEqual(['product-api-payouts/payout-file', 'payouts/payout-file', 'refunds', 'company-org', 'team-checkout', 'product-api-pave'].map(ownName), ['payouts/payout-file', 'payouts/payout-file', 'refunds', 'company-org', 'team-checkout', 'product-api-pave'])
  assert.deepEqual(['payments', 'product-api-payments', 'company-org', 'team-checkout', '.github'].map(isApp), [true, true, false, false, false])
  assert.deepEqual(['product-api-loyalty', 'product-loyalty', 'loyalty'].map(meantFor), ['loyalty', 'loyalty', undefined])
})

test('No other name ever counts: a line can not take the images of another app, and two lines for one app count for nobody', () => {
  for (const was of ['payments', 'company-org', '[payments]', '{payments: checkout}', '7', 'null']) assert.deepEqual(namesOf(listOf(`product-api-fees: {team: settlement, was: ${was}}\npayments: checkout\n`), 'fees').filter(name => !name.endsWith('fees')), [], `was: ${was}`)
  for (const two of [
    'payments: checkout\nproduct-web-payments: merchants\n', 'product-web-payments: merchants\npayments: checkout\n', 'app-api-payments: checkout\nproduct-api-payments: {team: checkout, was: app-api-payments}\n',
    'product-api-payments: checkout\nproduct-web-payments: merchants\n', 'product-api-payments: merchants\npayments: merchants\nproduct-web-payments: {team: checkout, was: payments}\n',
  ]) assert.deepEqual([...listOf(`${two}product-api-ledger: settlement\n`)], [['payments', { team: '', repository: '' }], ['ledger', { team: 'settlement', repository: 'product-api-ledger' }]], two)
  assert.deepEqual([...listOf(undefined)], [])
  assert.deepEqual(listOf('payments:\n').get('payments'), { team: undefined, repository: 'payments' }, 'a line without a team stops nobody else')
})

for (const first of ['app-api-refunds', 'product-api-refunds']) test(`Two lines for one app, ${first} and product-web-refunds: nothing goes into it or out of it, and every other app goes on`, async t => {
  const s = await scene(t), { w } = s, program = await w.start(), get = (path: string) => w.call(program, 'leila-haddad', 'GET', path)
  if (first !== s.before) { s.line(); s.rename() }
  w.github.addRepo('product-web-refunds', { 'app.yaml': appFile() }); w.github.addRepo('payments', { 'app.yaml': appFile('payments', 'checkout') })
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-web-refunds: merchants\n` })
  w.build('product-web-refunds', 'v1.0.0'); w.build(first, 'v1.0.0')
  // Pave asks one repository after the other. Between two builds of payments it asked them all.
  for (const version of ['v1.0.0', 'v1.0.1']) {
    const { image } = w.build('payments', version)
    await w.until('payments goes on', async () => (await program.pave.records.sql`select 1 from entries where what = 'proofs-count' and data->>'image' = ${image}`)[0], () => { w.approve(); w.deploy() })
  }
  assert.deepEqual([...await program.pave.records.sql`select app from records where app <> 'payments'`], [])
  assert.deepEqual((await Promise.all(['/v1/apps', '/v1/teams/checkout', '/v1/waiting'].map(get))).map(said => said.status), [200, 200, 200])
  await assert.rejects(program.pave.github.with('refunds', { contents: 'read' }).get(''), { message: 'company-org has more than one line for refunds', status: 404 }, 'GitHub is not even asked')
  const no = await Promise.all([get('/v1/apps/refunds'), w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' }), w.call(program, 'leila-haddad', 'POST', '/v1/apps', { name: 'refunds', team: 'checkout', type: 'api', language: 'node', purpose: 'Takes a name', tier: 'low', data: 'internal' })])
  const why = 'company-org has more than one line for refunds. Until only one is left, nobody can say whose it is, and nothing of it changes.'
  assert.deepEqual(no.map(said => [said.status, said.body.message]), [[404, why], [404, why], [409, 'refunds has a line in company-org already. A name is never given twice.']])
})

test('One line changes, and the rest of it stays: who owns it, and that it ended', () => {
  assert.equal(withNews(LINES, 'payments', { team: 'settlement' }), LINES.replace('{team: checkout, was: app-api-payments}', '{team: settlement, was: app-api-payments}'))
  assert.equal(withNews(LINES, 'payments', { team: 'checkout', retired: '2026-12-25T09:00:00.000Z' }), LINES.replace('{team: checkout, was: app-api-payments}', '{team: checkout, was: app-api-payments, retired: 2026-12-25}'))
  assert.equal(withNews(LINES, 'loyalty', { team: 'checkout' }), LINES.replace('product-api-loyalty: merchants', 'product-api-loyalty: checkout'))
  assert.equal(withNews(LINES, '.github', { team: 'security' }), LINES.replace('{team: platform, visibility: public}', '{team: security, visibility: public}'))
  assert.throws(() => withNews(LINES, 'fees', { team: 'checkout' }), /fees has no line of its own/)
  assert.throws(() => withNews('payments:\n  team: checkout\n', 'payments', { team: 'settlement' }), /payments has no line of its own/, 'nobody hears that it moved while it stands there as before')
  assert.equal(withLine(LINES, 'product-web-desk', 'settlement'), LINES.replace('team-checkout:', 'product-web-desk: settlement\nteam-checkout:'))
})

/** refunds, while its repository still has the front of before. `line`: company-org says its new name. `rename`: GitHub has it, about a minute later. */
async function scene(t: TestContext) {
  const w = await world(t), before = 'app-api-refunds', org = () => w.github.file('company-org', 'repositories.yaml')!
  w.github.commit('company-org', { 'repositories.yaml': `${org()}${before}: checkout\n` })
  w.github.addRepo(before, { 'app.yaml': appFile() })
  return { w, before, line: () => w.github.commit('company-org', { 'repositories.yaml': org().replace(`${before}: checkout`, `product-api-refunds: {team: checkout, was: ${before}}`) }), rename: () => w.people() }
}
/** The same with everything around it: v1.0.0 has every call, and v1.1.0 is ready in staging since 31 minutes. Its draft waits. */
async function live(t: TestContext) {
  const s = await scene(t), { w } = s, program = await w.start(), { records } = program.pave
  const call = async (who: string, method: string, path: string, body?: object) => { const said = await w.call(program, who, method, path, body); assert.ok(said.status < 300, JSON.stringify(said.body)); return said.body }
  const count = async () => (await records.sql`select 1 from records where ask = 'image' and state = 'done'`).length, state = async (record: string) => (await records.row(record))!.state
  const goes = () => { w.approve(title => /production/.test(title)); w.deploy(); w.porthos() }
  const staged = async (version: string) => { const had = await count(), built = w.build('refunds', version); await w.until(`${version} is in staging`, async () => await count() > had, goes); w.kube.healthy('refunds', 'staging', 31); return built }
  const production = () => parse(w.github.file('platform-deployments', 'apps/refunds/production.yaml') ?? 'null'), page = (version: string) => w.github.repo(w.at('refunds')).releases.find(one => one.tag_name === version)!
  const asks = async (): Promise<string> => (await call('leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).record
  const agrees = async (record: string) => { w.approve(); await call('pave-approval', 'POST', '/v1/approval/answers', { record, answer: 'yes', by: 'sofia-marques', note: 'rehearsal' }) }
  const runs = async (record: string, version: string) => { await w.until(`Git names ${version}`, () => production()?.version === version, () => w.approve()); w.deploy(); w.kube.healthy('refunds', 'production'); await w.until(`${version} is Latest`, async () => await state(record) === 'done') }
  const first = await staged('v1.0.0'), one = await asks()
  await agrees(one); await runs(one, 'v1.0.0')
  w.github.commit(w.at('refunds'), { 'app.yaml': appFile('refunds', 'checkout', '    settings: {REFUND_WINDOW_DAYS: 120}\n') }, 'Refunds up to 120 days')
  const next = await staged('v1.1.0')
  /** Nothing ended badly, nobody was woken, and everything is written down under the one name of the app. */
  const well = async () => {
    const all = await records.sql<{ ask: string; state: string; app: string }[]>`select ask, state, app from records order by asked_at`
    assert.deepEqual(all.filter(row => row.app !== 'refunds' || row.state !== 'done' || row.ask === 'alarm'), [])
    assert.deepEqual([...await records.sql`select source from seen where source like ${'%-api-%'}`], [], 'no mark has the name of a repository')
    return all.map(row => row.ask)
  }
  return { ...s, program, call, state, staged, production, page, asks, agrees, runs, first, next, well }
}

test('loyalty starts: company-org, GitHub and the laptop say product-api-loyalty, everything else says loyalty, from its first line to its customers', async t => {
  const w = await world(t), program = await w.start(), { records } = program.pave, turn = () => { w.approve(title => /production/.test(title)); w.people(); w.deploy(); w.porthos() }, call = (method: string, path: string, body?: object) => w.call(program, 'leila-haddad', method, path, body)
  const app = { name: 'loyalty', team: 'checkout', type: 'api', language: 'node', purpose: 'Remembers who comes back', tier: 'low', data: 'internal' }, plan = await call('POST', '/v1/apps?plan=yes', app), said = await call('POST', '/v1/apps', app)
  assert.equal(plan.body.would[0], 'repository pavedroads/product-api-loyalty')
  assert.equal((await call('GET', '/v1/apps/loyalty')).body.links.code, 'https://github.com/pavedroads/product-api-loyalty', 'also before company-org has the line')
  await w.until('the first files', () => w.github.repos.has('product-api-loyalty') && w.github.file('product-api-loyalty', 'app.yaml'), turn)
  assert.match(w.github.file('company-org', 'repositories.yaml')!, /^product-api-loyalty: checkout$/m)
  assert.deepEqual([parse(w.github.file('product-api-loyalty', 'app.yaml')!).name, w.github.repos.has('loyalty')], ['loyalty', false])
  const { image } = w.build('loyalty')
  await w.until('it runs in staging', async () => (await records.sql`select 1 from records where ask = 'image' and state = 'done'`)[0], turn)
  await w.until('the ask ends', async () => (await records.row(said.body.record))!.state === 'done')
  const entries = (await call('GET', `/v1/records/${said.body.record}`)).body.entries
  assert.deepEqual(entries.slice(1, -1).map((entry: any) => entry.data.says), ['the name is yours', 'repository ready: https://github.com/pavedroads/product-api-loyalty', 'first files are in it, and the first build begins', 'v1.0.0 runs in development'])
  assert.deepEqual([...w.github.main('platform-deployments').tree.keys()].filter(path => path.startsWith('apps/')), ['apps/loyalty/development.yaml', 'apps/loyalty/staging.yaml'])
  assert.deepEqual(w.github.repo('security-scanning').events.filter(event => event.payload.app).map(event => event.payload.app), ['loyalty'])

  w.kube.healthy('loyalty', 'staging', 31)
  const release = (await call('POST', '/v1/releases', { app: 'loyalty' })).body.record
  await w.until('the request', () => w.github.repo('platform-deployments').pulls.at(-1)!.title === 'Release loyalty v1.0.0 to production')
  w.approve(); await w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record: release, answer: 'yes', by: 'sofia-marques' })
  await w.until('Git names it', () => w.github.file('platform-deployments', 'apps/loyalty/production.yaml'))
  w.deploy(); w.kube.healthy('loyalty', 'production')
  await w.until('Latest', async () => (await records.row(release))!.state === 'done')
  assert.deepEqual([parse(w.github.file('platform-deployments', 'apps/loyalty/production.yaml')!).image, w.github.repo('product-api-loyalty').releases[0]!.draft, w.github.repo('product-api-loyalty').refs.has('tags/v1.0.0')], [image, false, true])
  assert.deepEqual([...await records.sql`select app, state from records where app <> 'loyalty' or state <> 'done'`], [])
})

for (const [when, line, rename] of [['before anybody asks for it', 0, 0], ['after Leila asked, and GitHub has it only after the yes', 1, 2], ['after the yes, and GitHub has it only while the calls move', 2, 3], ['while the calls move', 3, 3], ['at GitHub before company-org says so', 2, 1]] as const) test(`A new repository name while a release runs, ${when}: v1.1.0 goes live, Sofia was asked once, and nothing ends as failed`, async t => {
  const s = await live(t), { w, next } = s, at = (moment: number) => { if (moment === line) s.line(); if (moment === rename) { if (moment >= line) s.rename(); else w.github.rename(s.before, 'product-api-refunds') } }
  at(0)
  const record = await s.asks()
  await w.until('the request', () => w.github.repo('platform-deployments').pulls.at(-1)!.title === 'Release refunds v1.1.0 to production')
  at(1)
  await s.agrees(record)
  at(2)
  await w.until('Git names v1.1.0', () => s.production().version === 'v1.1.0', () => w.approve())
  w.deploy()
  w.kube.state('refunds', 'production', (_, wish) => ({ step: 'ten', share: 10, next: wish }), 'v1.1.0 gets 10 of 100 calls')
  at(3)
  await w.until('the tag', () => w.github.repo('product-api-refunds').refs.has('tags/v1.1.0'))
  await s.runs(record, 'v1.1.0')
  assert.deepEqual([w.github.repo('product-api-refunds').refs.get('tags/v1.1.0'), s.page('v1.1.0').draft, s.page('v1.1.0').prerelease, s.page('v1.1.0').make_latest, s.production().image], [next.commit, false, false, 'true', next.image])
  assert.equal(w.github.repo('platform-deployments').pulls.filter(pull => pull.title === 'Release refunds v1.1.0 to production').length, 1, 'nobody was asked twice')
  assert.deepEqual(await s.well(), ['image', 'release', 'image', 'release'])
  const { versions } = await s.call('owen-price', 'GET', '/v1/apps/refunds/releases')
  assert.deepEqual(versions.map((one: any) => [one.version, one.word, one.share]), [['v1.1.0', 'Latest', 100], ['v1.0.0', 'Older', 0]], 'and both can be explained')
  assert.equal((await s.call('owen-price', 'GET', '/v1/apps/refunds')).links.code, 'https://github.com/pavedroads/product-api-refunds')
  assert.deepEqual((await s.call('owen-price', 'GET', '/v1/records?about=refunds/api')).parts[0].records.length, 4)
})

test('Back to a version from before the new name: every call is with the same image as then, and the next build goes on from there', async t => {
  const s = await live(t), { w } = s, record = await s.asks()
  await s.agrees(record); await s.runs(record, 'v1.1.0')
  s.line(); s.rename()
  const back = await s.call('chloe-dubois', 'POST', '/v1/apps/refunds/rollback', { reason: 'INC-209' })
  assert.deepEqual([back.from, back.to], ['v1.1.0', 'v1.0.0'])
  w.kube.state('refunds', 'production', state => ({ step: 'returned', share: 100, next: state.healthy[1], healthy: [state.healthy[1]!], held: true, asked: w.kube.order('refunds', 'production').id }))
  await w.until('it ends', async () => await s.state(back.record) === 'done', () => w.approve())
  assert.deepEqual([s.production().image, s.page('v1.0.0').make_latest, s.page('v1.1.0').prerelease], [s.first.image, 'true', true])
  assert.match(s.page('v1.1.0').body, new RegExp(`\\nWent back: \\d\\d:\\d\\d, ${back.record}$`))
  w.github.commit('product-api-refunds', { 'src/mend.ts': 'mended' }, 'Mend it')
  const mended = await s.staged('v1.1.1'), then = await s.asks()
  await s.agrees(then); await s.runs(then, 'v1.1.1')
  assert.equal(s.production().image, mended.image)
  assert.deepEqual(await s.well(), ['image', 'release', 'image', 'release', 'rollback', 'image', 'release'])
})

test('The build of refunds counts once, whatever its repository is called: a run in product-api-refunds is a build of refunds, and the marks of before count on', async t => {
  const s = await scene(t), { w } = s, { run } = w.build('refunds'), { pave, news } = w.pave(), records = () => pave.records.sql<{ app: string; run: string }[]>`select r.app, e.data->>'run' as run from records r join entries e on e.record = r.record and e.n = 1 order by r.asked_at`
  await news.one('refunds', await pave.org())
  s.line(); s.rename()
  for (const again of [{}, { attempt: 2, updated: new Date(Date.now() + 1000).toISOString() }]) {
    Object.assign(run, again)
    await news.one('refunds', await pave.org(true))
    assert.deepEqual([...await records()], [{ app: 'refunds', run: String(run.id) }])
  }
  w.github.commit('product-api-refunds', { 'src/main.ts': 'more' })
  const next = w.build('refunds', 'v1.0.1')
  await news.one('refunds', await pave.org())
  assert.deepEqual([...await records()], [{ app: 'refunds', run: String(run.id) }, { app: 'refunds', run: String(next.run.id) }])
  assert.deepEqual([...await pave.records.sql`select source from seen where source like ${'%-api-%'}`], [])
})

/** What Pave says about an image that a run in product-api-refunds asks for, minutes after the new name. */
async function verdicts(t: TestContext) {
  const s = await scene(t), { w } = s, program = await w.start(), { records } = program.pave
  s.line(); s.rename()
  return async (version: string, more: object): Promise<string> => {
    const { image } = w.build('refunds', version, more)
    return w.until(`a word about ${version}`, async () => {
      const [row] = await records.sql<{ record: string; state: string }[]>`select r.record, r.state from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'image' and e.data->>'image' = ${image}`
      return row && (row.state === 'refused' ? (await records.entries(row.record)).at(-1)!.data.text : (await records.entries(row.record)).some(entry => entry.what === 'proofs-count') && 'counts')
    })
  }
}
const NO = 'There is no build record that counts for this image'

test('Built while the name changed: an image is one of refunds when its record names the repository of now or of before, and no other name counts', async t => {
  const verdict = await verdicts(t)
  assert.equal(await verdict('v1.0.0', {}), 'counts')
  assert.equal(await verdict('v1.0.1', { began: 'app-api-refunds', signed: 'app-api-refunds' }), 'counts', 'built before')
  assert.equal(await verdict('v1.0.2', { began: 'app-api-refunds', signed: 'product-api-refunds' }), 'counts', 'it began before, and was signed after')
  assert.equal(await verdict('v1.0.3', { began: 'refunds', signed: 'refunds' }), 'counts', 'built when the name had no front at all')
  for (const signed of ['payments', 'product-api-payments', 'product-web-refunds', 'app-web-refunds', 'refund', 'company-org']) assert.equal(await verdict(`v1.1.${signed.length}`, { signed }), NO, signed)
})

for (const name of ['refunds', 'app-api-refunds']) test(`Somebody takes a name of before: what a new repository called ${name} builds never runs as refunds, because GitHub gave it another number`, async t => {
  const verdict = await verdicts(t), before = { began: name, signed: name }
  assert.equal(await verdict('v1.0.0', before), 'counts')
  assert.equal(await verdict('v1.0.1', { ...before, number: '1' }), NO)
})
