import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'
import { checkFile } from '@pavedroads/specs/check'
import { withLine } from '../apps.ts'
import { newApp, starter } from '../create.ts'
import { untar } from '../org.ts'
import { ARCHETYPES } from './company.ts'
import { world, type World } from './world.ts'

const refunds = { name: 'refunds', team: 'checkout', type: 'api', language: 'node', purpose: 'Gives a customer their money back', tier: 'critical', data: 'confidential' }
const turn = (w: World) => () => { w.approve(); w.people(); w.deploy(); w.porthos() }

test('refunds starts: one line in company-org, one commit of starter code, and it runs in development', async t => {
  const w = await world(t), program = await w.start()
  const said = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', refunds)
  assert.deepEqual([said.status, said.body.record, said.body.page], [202, 'R-1001', 'http://portal.pavedroads.localhost:7080/records/R-1001'], JSON.stringify(said.body))
  // The command says "Look again: pave app status refunds". That has to work from the first second, before company-org has the line.
  const early = await w.call(program, 'leila-haddad', 'GET', '/v1/apps/refunds')
  assert.deepEqual([early.status, early.body.team, early.body.purpose, early.body.open?.map((one: any) => [one.record, one.usually])], [200, 'checkout', refunds.purpose, [['R-1001', '10 minutes']]], JSON.stringify(early.body))
  assert.equal((await w.call(program, 'leila-haddad', 'GET', '/v1/apps/refund')).status, 404)
  await w.until('the first files', () => w.github.repos.has('product-api-refunds') && w.github.file('product-api-refunds', 'app.yaml'), turn(w))
  const repo = w.github.repo('product-api-refunds'), first = w.github.main('product-api-refunds')
  assert.match(w.github.file('company-org', 'repositories.yaml')!, /^product-api-refunds: checkout$/m)
  assert.deepEqual([...first.tree.keys()].sort(), ['.github/workflows/ci.yml', 'README.md', 'app.yaml', 'package.json', 'src/main.ts'])
  assert.deepEqual(parse(first.tree.get('app.yaml')!), { apiVersion: 'pavedroads.dev/v1', kind: 'App', name: 'refunds', owner: 'checkout', purpose: refunds.purpose, tier: 'critical', data: 'confidential', components: { api: { type: 'api' } } })
  assert.equal(repo.commits.get(first.parents[0]!)!.parents.length, 0, 'one commit after the first one of GitHub')
  w.build('refunds', 'v1.0.0', { by: 'pavedroads-pave[bot]' })
  await w.until('the ask ends', async () => (await program.pave.records.row('R-1001'))!.state === 'done', turn(w))
  const read = await w.call(program, 'leila-haddad', 'GET', '/v1/records/R-1001')
  assert.equal(read.body.address, 'http://refunds.development.pavedroads.localhost:7080')
  assert.deepEqual(read.body.entries.map((entry: any) => entry.what), ['asked', 'name-is-yours', 'repository-ready', 'first-files', 'runs', 'done'])
  assert.deepEqual(read.body.entries.slice(1, -1).map((entry: any) => entry.data.says), ['the name is yours', 'repository ready: https://github.com/pavedroads/product-api-refunds', 'first files are in it, and the first build begins', 'v1.0.0 runs in development'])
  const [image] = await program.pave.records.sql<any[]>`select person from records where ask = 'image'`
  assert.equal(image.person, 'leila-haddad', 'behind the first commit of Pave stands whoever asked')
})

test('A worker answers no calls: its plan promises no address, and neither does the answer', async t => {
  const w = await world(t), program = await w.start(), ask = (more: string) => w.call(program, 'leila-haddad', 'POST', `/v1/apps${more}`, { ...refunds, name: 'sender', type: 'worker' })
  assert.equal((await ask('?plan=yes')).body.would[3], 'runs in development. It has no address, because it answers no calls')
  const { status, body } = await ask('')
  assert.deepEqual([status, body.address], [202, undefined])
})

test('A job opens no door, so nobody is sent to an address where nobody answers', async t => {
  const w = await world(t), program = await w.start(), said = await w.call(program, 'leila-haddad', 'POST', '/v1/apps?plan=yes', { ...refunds, name: 'nightly', type: 'job' })
  assert.match(said.body.would.join('\n'), /runs twice for each new version/)
  assert.doesNotMatch(JSON.stringify(said.body), /nightly\.development/)
  const { body: { record, address } } = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { ...refunds, name: 'nightly', type: 'job' })
  assert.equal(address, undefined)
  await w.until('the first files', () => w.github.repos.has('product-job-nightly') && w.github.file('product-job-nightly', 'app.yaml'), turn(w))
  w.build('nightly', 'v1.0.0', { by: 'pavedroads-pave[bot]' })
  await w.until('the ask ends', async () => (await program.pave.records.row(record))!.state === 'done', turn(w))
  assert.equal((await w.call(program, 'leila-haddad', 'GET', `/v1/records/${record}`)).body.address, undefined)
})

test('Limits come first: a taken name, a clash, a wrong word, a full budget and somebody of another team, and nothing is made', async t => {
  const w = await world(t), program = await w.start(), ask = async (who: string, change: object) => { const { status, body } = await w.call(program, who, 'POST', '/v1/apps', { ...refunds, ...change }); return [status, body.message, body.page?.replace('https://handbook', '')] }
  assert.deepEqual(await ask('leila-haddad', { name: 'payments' }), [409, 'payments belongs to Checkout. A name is never given twice.', '/no/name-is-taken/'])
  assert.deepEqual(await ask('leila-haddad', { name: 'old-app' }), [409, 'old-app belongs to Checkout. A name is never given twice.', '/no/name-is-taken/'])
  assert.deepEqual((await ask('leila-haddad', { name: 'payments-two' }))[0], 409)
  // An app's name is given once, whatever the type, and also the name that its repository had before.
  w.github.commit('company-org', { 'repositories.yaml': w.github.file('company-org', 'repositories.yaml')!.replace('product-api-payments: checkout', 'product-api-payments: {team: checkout, was: app-api-payments}') })
  for (const type of ['api', 'web', 'worker']) assert.deepEqual(await ask('leila-haddad', { name: 'payments', type }), [409, 'payments belongs to Checkout. A name is never given twice.', '/no/name-is-taken/'], type)
  assert.equal((await ask('leila-haddad', { type: 'custom' }))[1], 'The type custom, with a Dockerfile of your own, is not built yet. Until then an app begins with api, web, worker or job.')
  assert.deepEqual(await ask('leila-haddad', { name: 'a-name-that-is-far-too-long' }), [400, 'name: use lower case, digits and hyphens, at most 20.', '/no/not-a-word/'])
  // `people` and `portal` are programs of ours: in our own store the image of such an app would lie in their place.
  for (const name of ['Refunds', 'staging', 'refunds-next', 'team-x', 'company-x', 'org', 'people', 'portal', '../company-org', 'a--b', '']) assert.equal((await ask('leila-haddad', { name }))[0], 400, name)
  for (const change of [{ type: 'service' }, { language: 'cobol' }, { tier: 'high' }, { data: 'secret' }, { purpose: '' }, { purpose: 'a\nb: c' }, { purpose: 'Built for @somebody and their team' }, { purpose: 'The token: abcdef123456' }, { type: 'web', language: 'java' }]) assert.equal((await ask('leila-haddad', change))[0], 400, JSON.stringify(change))
  assert.equal((await ask('leila-haddad', { team: 'nobody' }))[0], 404)
  assert.deepEqual(await ask('ravi-shah', {}), [403, 'A new app of Checkout belongs to Checkout. An engineer or an approver of that team can do it.', '/no/not-your-role/'])
  assert.equal((await ask('ben-whitfield', {}))[0], 403, 'product')
  assert.equal((await ask('nobody-here', {}))[0], 403)
  w.github.commit('company-org', { 'teams/settlement.yaml': w.github.file('company-org', 'teams/settlement.yaml')!.replace('£400', '£8') })
  const over = await w.call(program, 'ravi-shah', 'POST', '/v1/apps', { ...refunds, name: 'fees', team: 'settlement', tier: 'standard' })
  assert.deepEqual([over.status, over.body.message], [422, 'Settlement has £8 left, and fees costs about £14 a month. Ask for more in company-org/teams/settlement.yaml.'])
  assert.deepEqual([...await program.pave.records.sql`select * from records`], [])
  assert.equal(w.github.repo('company-org').pulls.length, 0)
})

test('A name with product- in front: Pave says which name to take, and nothing is made', async t => {
  const w = await world(t), program = await w.start()
  for (const [name, take] of [['product-api-loyalty', 'loyalty'], ['product-web-payments', 'payments'], ['product-loyalty', 'loyalty'], ['product-api', 'api']]) {
    const { status, body } = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { ...refunds, name })
    assert.deepEqual([status, body.message, body.page], [400, `An app has a name without product- in front. Take ${take}: its repository gets product- and the type by itself.`, 'https://handbook/no/name-does-not-fit/'], name)
  }
  assert.deepEqual([...await program.pave.records.sql`select * from records`], [])
  assert.equal(w.github.repo('company-org').pulls.length, 0)
})

test('What is on its way counts: two new apps do not both take the last pounds of a team, also not in the same second', async t => {
  const w = await world(t)
  w.github.commit('company-org', { 'teams/settlement.yaml': w.github.file('company-org', 'teams/settlement.yaml')!.replace('£400', '£20') })
  const program = await w.start(), ask = (who: string, name: string) => w.call(program, who, 'POST', '/v1/apps', { ...refunds, name, team: 'settlement', tier: 'standard' }), no = (name: string) => `Settlement has £6 left, after £14 for what is on its way, and ${name} costs about £14 a month. Ask for more in company-org/teams/settlement.yaml.`
  const both = await Promise.all([ask('ravi-shah', 'fees'), ask('marta-nowak', 'tariffs')]), [first] = both.filter(one => one.status === 202), [second] = both.filter(one => one.status === 422)
  assert.ok(first && second, JSON.stringify(both.map(one => [one.status, one.body.message])))
  const name = both.indexOf(first) === 0 ? 'tariffs' : 'fees'
  assert.equal(second.body.message, no(name))
  assert.deepEqual([...await program.pave.records.sql`select app from records where ask = 'create' and state = 'open'`].length, 1)
  assert.equal((await ask('chloe-dubois', 'charges')).body.message, no('charges'))
  assert.deepEqual(w.github.repo('company-org').pulls.map(pull => pull.title), [`${name === 'fees' ? 'tariffs' : 'fees'} belongs to settlement`], 'nothing was made for the others')
  assert.equal((await ask(name === 'fees' ? 'marta-nowak' : 'ravi-shah', name === 'fees' ? 'tariffs' : 'fees')).status, 202, 'the same ask again is the same one')
})

test('desk-payouts is the address of a page that runs: whoever wants that name for an app hears it before anything is made', async t => {
  const w = await world(t), program = await w.start(), ask = async (name: string) => { const { status, body } = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { ...refunds, name }); return [status, body.message, body.page?.replace('https://handbook', '')] }
  const part = { type: 'web 3.1.0', openTo: { 'team/settlement': ['see'] }, objectives: { availability: '99%', within: '1 s' }, size: 'small' }
  w.kube.wish({ apiVersion: 'pavedroads.dev/v1', kind: 'Cell', app: 'payouts', environment: 'development', version: 'v1.0.0', image: `sha256:${'a'.repeat(64)}`, record: 'R-1', owner: 'settlement', tier: 'standard', data: 'internal', components: { web: part, desk: part } } as any)
  assert.deepEqual(await ask('desk-payouts'), [409, 'payouts answers at the address desk-payouts already. Take another name.', '/no/name-is-taken/'])
  assert.deepEqual((await ask('by-hand'))[0], 400, 'there the emergency key answers')
  assert.equal(w.github.repo('company-org').pulls.length, 0)
})

test('GitHub starts nothing for half an hour: Platform hears of it, and the app goes on by itself when its repository comes', async t => {
  const w = await world(t), program = await w.start(), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', refunds), waits = async () => (await program.pave.steps.waitsFor(record))?.for ?? '', { sql } = program.pave.records
  await w.until('it waits for the repository', async () => await waits() === 'the repository', () => w.approve())
  await sql`update steps set result = jsonb_set(result, '{keep,since}', to_jsonb(${Date.now() - 31 * 60_000}::bigint)) where record = ${record} and name = 'repository'`
  await w.until('it says so', async () => await waits() === 'the repository, which is late. Platform is on it')
  const alarms = () => sql<{ text: string; state: string }[]>`select s.input->>'text' as text, r.state from records r join steps s using (record) where r.ask = 'alarm' and s.name = 'alarm'`
  assert.deepEqual([...await alarms()], [{ text: 'The repository product-api-refunds does not come', state: 'open' }])
  await w.until('it goes on by itself', async () => w.github.repos.has('product-api-refunds') && w.github.file('product-api-refunds', 'app.yaml'), turn(w), 20)
  assert.deepEqual([(await alarms())[0]!.state, (await program.pave.records.row(record))!.state === 'failed'], ['done', false])
})

test('--plan says what would happen and writes nothing', async t => {
  const w = await world(t), program = await w.start(), said = await w.call(program, 'leila-haddad', 'POST', '/v1/apps?plan=yes', refunds)
  assert.deepEqual([said.status, said.body.would], [200, ['repository pavedroads/product-api-refunds', 'owner checkout (approvers: Sofia and Yuki)', 'starter code in Node, with one component api', 'runs at http://refunds.development.pavedroads.localhost:7080', 'cost about £15 a month']])
  assert.deepEqual([...await program.pave.records.sql`select * from records`], [])
})

test('The plan of a job names the database that its starter code brings, with its price, and the budget counts it too', async t => {
  const w = await world(t)
  w.github.commit('company-org', { 'teams/settlement.yaml': w.github.file('company-org', 'teams/settlement.yaml')!.replace('£400', '£20') })
  const program = await w.start(), job = (name: string, more = '') => w.call(program, 'ravi-shah', 'POST', `/v1/apps${more}`, { ...refunds, name, team: 'settlement', type: 'job' }), would = (await job('nightly', '?plan=yes')).body.would
  assert.deepEqual([would[2], would.at(-1)], ['starter code in Node, with one component job and a database', 'cost about £12 a month'])
  assert.equal((await job('nightly')).status, 202)
  assert.equal((await job('weekly')).body.message, 'Settlement has £8 left, after £12 for what is on its way, and weekly costs about £12 a month. Ask for more in company-org/teams/settlement.yaml.')
})

test('Ravi starts an app while GitHub does not answer, and there is one repository when it is back', async t => {
  const w = await world(t), program = await w.start()
  await w.call(program, 'ravi-shah', 'GET', '/v1/me')
  await w.until('Pave knows the company', async () => { await program.pave.guardrails(); await program.pave.cells('staging'); return true })
  w.github.mood = 'off'
  const ask = { ...refunds, name: 'fees', team: 'settlement' }, said = await w.call(program, 'ravi-shah', 'POST', '/v1/apps', ask)
  assert.deepEqual([said.status, said.body.message, said.body.done, said.body.notYet], [503, 'GitHub does not answer. It is not you.', 'name, budget', 'the repository'], JSON.stringify(said.body))
  const again = await w.call(program, 'ravi-shah', 'POST', '/v1/apps', ask)
  assert.equal(again.body.record, said.body.record, 'the same ask joins the first')
  w.github.mood = 'well'
  await w.until('one repository', () => w.github.repos.has('product-api-fees') && w.github.file('product-api-fees', 'app.yaml'), turn(w))
  assert.equal(w.github.repo('company-org').pulls.length, 1)
})

test('Our key service stops, before the pull request and once more while it waits: the answer says what is done, and there is one request in the end', async t => {
  const w = await world(t), program = await w.start(), off = (silent: boolean) => { w.keys.silent = silent; if (silent) program.pave.github.tokens.clear() }
  await w.call(program, 'ravi-shah', 'GET', '/v1/me')
  await w.until('Pave knows the company', async () => { await program.pave.guardrails(); await program.pave.cells('staging'); return true })
  off(true)
  const said = await w.call(program, 'ravi-shah', 'POST', '/v1/apps', { ...refunds, name: 'fees', team: 'settlement' })
  assert.deepEqual([said.status, said.body.message, said.body.done, said.body.notYet], [503, 'Our key service does not answer. It is not you.', 'name, budget', 'the repository'], JSON.stringify(said.body))
  off(false)
  await w.until('the request', () => w.github.repo('company-org').pulls.length === 1)
  off(true)
  w.approve()
  await new Promise(done => setTimeout(done, 300))
  assert.ok(!w.github.repo('company-org').pulls[0]!.merged, 'nothing goes on without a key')
  off(false)
  await w.until('one repository', () => w.github.repos.has('product-api-fees') && w.github.file('product-api-fees', 'app.yaml'), turn(w))
  assert.equal(w.github.repo('company-org').pulls.length, 1)
})

test('OpenRiti stops in the middle, and Leila asks again: the same number, and what it waits for', async t => {
  const w = await world(t), program = await w.start(), first = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', refunds)
  await w.until('it waits for the build', async () => (await program.pave.steps.waitsFor('R-1001'))?.for === 'the first build', turn(w))
  const second = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', refunds)
  assert.deepEqual([first.body.record, second.body.record, second.body.message], ['R-1001', 'R-1001', 'R-1001 goes on by itself. Waiting for the first build. It is not you'])
})

test('The same name with other answers while the first is under way: it says so, and nothing is mixed', async t => {
  const w = await world(t), program = await w.start(), first = await w.call(program, 'leila-haddad', 'POST', '/v1/apps', refunds)
  const other = await w.call(program, 'owen-price', 'POST', '/v1/apps', { ...refunds, tier: 'low' })
  assert.deepEqual([other.status, other.body.message, other.body.owner], [409, `refunds is on its way already, with other answers: ${first.body.record}.`, 'Leila Haddad'])
  assert.equal((await w.call(program, 'owen-price', 'POST', '/v1/apps', refunds)).body.record, first.body.record)
})

test('The files of a new app are those of platform-archetypes, letter for letter, in every type and language', async t => {
  const commit = '410860ab362d8f84469f5cf7c027a727a35e2434', folder = join(import.meta.dirname, `../../node_modules/.cache/archetypes-api-${commit}`), packed = join(folder, 'packed.tgz')
  if (!existsSync(packed)) {
    const got = await fetch(`https://codeload.github.com/pavedroads/platform-archetypes/tar.gz/${commit}`).then(async answer => (answer.ok ? Buffer.from(await answer.arrayBuffer()) : undefined), () => undefined)
    if (!got) return t.skip('platform-archetypes does not answer')
    for (const [path, text] of untar(got)) if (path.startsWith('start/')) { mkdirSync(dirname(join(folder, path)), { recursive: true }); writeFileSync(join(folder, path), text) }
    writeFileSync(packed, got)
  }
  const files = untar(readFileSync(packed)), { make } = await import(join(folder, 'start/make.js'))
  for (const [language, type] of [['node', 'api'], ['node', 'web'], ['node', 'worker'], ['node', 'job'], ['java', 'api'], ['java', 'worker'], ['java', 'job']]) for (const purpose of ['Works out what we charge', 'Works out "our" part: 1% # of each payment']) {
    const app = newApp({ ...refunds, name: 'fees', team: 'settlement', language, type, purpose }), made = starter(files, app)
    assert.deepEqual([...made].sort(), [...make({ name: 'fees', owner: 'settlement', purpose, tier: app.tier, data: app.data, language, type })].sort(), `${language} ${type}`)
    assert.deepEqual(checkFile('fees/app.yaml', made.get('app.yaml')!).problems, [], `${language} ${type}`)
  }
})

test('starter code: the answers stand in the place of its words, and one new line keeps the others as they are', () => {
  const files = starter(new Map(Object.entries(ARCHETYPES)), { ...refunds, name: 'fees', type: 'worker', tier: 'low' } as any)
  assert.deepEqual([...files.keys()].sort(), ['.github/workflows/ci.yml', 'app.yaml', 'package.json', 'src/main.ts'])
  assert.equal(files.get('src/main.ts'), "console.log('fees works')\n")
  assert.throws(() => starter(new Map(Object.entries(ARCHETYPES)), { ...refunds, language: 'java' } as any), /no start\/java/)
  assert.equal(withLine('# ours\ncompany-org: security\n\npayments: checkout\nrefunds: checkout\n', 'payouts', 'settlement'), '# ours\ncompany-org: security\n\npayments: checkout\npayouts: settlement\nrefunds: checkout\n')
})

test('There is code under this name already: Pave says so before the name is used up', async t => {
  const w = await world(t), program = await w.start(), before = w.github.file('company-org', 'repositories.yaml')
  w.github.addRepo('product-api-reports', { 'README.md': 'reports' }); w.github.commit('product-api-reports', { 'src/main.ts': 'years of work' }, 'Our own')
  for (const plan of ['?plan=yes', '']) {
    const { status, body } = await w.call(program, 'leila-haddad', 'POST', `/v1/apps${plan}`, { ...refunds, name: 'reports' })
    assert.deepEqual([status, body.message], [409, 'There is code in pavedroads/product-api-reports already, and Pave writes only into an empty repository. Take another name.'])
  }
  assert.deepEqual([w.github.file('company-org', 'repositories.yaml'), (await program.pave.records.sql`select 1 from records`).length], [before, 0])
})

test('Two teams take the same new name in the same second: one gets it, and the other one hears whose it is', async t => {
  const w = await world(t), program = await w.start(), ask = (who: string, team: string) => w.call(program, who, 'POST', '/v1/apps', { ...refunds, team })
  const both = await Promise.all([ask('leila-haddad', 'checkout'), ask('chloe-dubois', 'settlement')]), [first] = both.filter(one => one.status === 202), [other] = both.filter(one => one.status !== 202)
  assert.deepEqual(both.map(one => one.status).sort(), [202, 409], JSON.stringify(both.map(one => one.body)))
  assert.match(other!.body.message, /^refunds (belongs to (Checkout|Settlement) since a moment ago|is on its way already, with other answers): R-\d+/)
  assert.deepEqual((await program.pave.records.sql<any[]>`select record from records where ask = 'create'`).map(row => row.record), [first!.body.record])
})

const MERCHANTS = 'refunds belongs to Merchants. A name is never given twice', CHECKOUT = 'refunds belongs to Checkout. A name is never given twice'
for (const [line, says] of [
  ['product-api-refunds: merchants', MERCHANTS], ['product-web-refunds: merchants', MERCHANTS], ['refunds: merchants', MERCHANTS], ['product-web-refunds: checkout', CHECKOUT], ['product-api-refunds: checkout', undefined],
] as const) test(`Somebody else gets the name in between, and company-org says ${line}: ${says ? 'the ask of Checkout ends, and nothing goes into that repository' : 'that is the very line of Pave, so the ask goes on'}`, async t => {
  const w = await world(t), program = await w.start(), { records } = program.pave, name = line.split(':')[0]!, org = () => w.github.file('company-org', 'repositories.yaml')!, file = () => w.github.file(name, 'app.yaml')
  const { record } = (await w.call(program, 'leila-haddad', 'POST', '/v1/apps', refunds)).body, now = `${org()}${line}\n`
  w.github.commit('company-org', { 'repositories.yaml': now }); w.github.addRepo(name, { 'README.md': '# refunds' }, 'Initial commit')
  await w.until('it ends, or writes', async () => (await records.row(record))!.state !== 'open' || file(), turn(w))
  assert.equal(org(), now)
  if (says) assert.deepEqual([(await records.row(record))!.state, (await records.entries(record)).at(-1)!.data.text, file()], ['refused', says, undefined])
  else assert.equal(parse(file()!).owner, 'checkout')
})
