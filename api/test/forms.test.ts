import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import { checkFile } from '@pavedroads/specs/check'
import { cellOf, cellText, readApp } from '../cell.ts'
import { PARTNER_ENDS, VERSIONS, appFile } from './company.ts'
import { world, type World } from './world.ts'

const day = (days: number) => new Date(Date.now() + days * 24 * 3600_000).toISOString().slice(0, 10)
const app = (name: string, owner: string, calls: string[] = []) => `apiVersion: pavedroads.dev/v1\nkind: App\nname: ${name}\nowner: ${owner}\npurpose: Does its work\ntier: standard\ndata: internal\ncomponents:\n  api:\n    type: api\n${calls.length ? `    calls: [${calls.join(', ')}]\n` : ''}${name === 'fees' ? '    uses: [db]\nresources:\n  db: {type: database, purpose: Remembers every fee, keep: 5 years}\n' : ''}`
async function scene(t: TestContext) {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-fees: settlement\nproduct-api-practice-owen: checkout\nproduct-api-refunds: checkout\n` })
  const put = (name: string, text: string, environment = 'production') => { if (!w.github.repos.has(`product-api-${name}`)) w.github.addRepo(`product-api-${name}`, { 'app.yaml': text }); w.github.commit('platform-deployments', { [`apps/${name}/${environment}.yaml`]: cellText(cellOf({ app: readApp(text), environment, version: 'v1.0.0', image: `sha256:${'1'.repeat(64)}`, record: 'R-900', versions: parse(VERSIONS)['v1.3.0'] })) }) }
  put('payouts', app('payouts', 'settlement', ['fees'])); put('fees', app('fees', 'settlement')); put('practice-owen', app('practice-owen', 'checkout'), 'development')
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() })
  w.deploy()
  const program = await w.start(), ended = (record: string, turn: () => void = () => w.approve()) => w.until(`${record} ends`, async () => { const { state } = (await program.pave.records.row(record))!; return state !== 'open' && state }, turn)
  return { w, program, ended }
}
/** The program of `company-specs` reads the file that Pave wrote, as the check on a pull request does. */
/** What Pave writes is right for the check of `company-org` too. */
const fits = (w: World, repository: string, path: string) => { const said = checkFile(`${repository}/${path}`, w.github.file(repository, path)!); assert.deepEqual(said.problems.filter(one => !/There is no (app|partner|team)/.test(one.message)), [], w.github.file(repository, path)) }

test('refunds wants the card processor: one line in security-guardrails, with what leaves us and until when', async t => {
  const { w, program, ended } = await scene(t), said = await w.call(program, 'leila-haddad', 'POST', '/v1/partners', { partner: 'card-processor', app: 'refunds', reason: 'Give the money back', sends: ['amount', 'token'] })
  assert.deepEqual([said.status, said.body.record, said.body.waitsFor], [202, 'P-101', 'a yes from Security'], JSON.stringify(said.body))
  assert.equal(await ended('P-101'), 'done')
  assert.deepEqual(parse(w.github.file('security-guardrails', 'partners/card-processor.yaml')!).openTo, { payments: { sends: ['amount', 'token'], ends: PARTNER_ENDS, record: 'P-3' }, refunds: { sends: ['amount', 'token'], ends: day(364), record: 'P-101' } })
  fits(w, 'security-guardrails', 'partners/card-processor.yaml')
  assert.equal(parse(w.github.file('security-guardrails', 'partners/card-processor.yaml')!).calls, undefined, 'nobody asked that it may call us')
  const back = { partner: 'card-processor', app: 'refunds', reason: 'It says how a refund ended', sends: ['amount', 'token'], answers: true }
  assert.deepEqual((await w.call(program, 'leila-haddad', 'POST', '/v1/partners?plan=yes', back)).body.would, [`refunds may call card-processor until ${day(364)}`, 'amount and token leave us', 'card-processor may call refunds back, each time with a signed call', 'needs a yes from Security'])
  assert.equal(await ended((await w.call(program, 'leila-haddad', 'POST', '/v1/partners', back)).body.record), 'done')
  assert.deepEqual(parse(w.github.file('security-guardrails', 'partners/card-processor.yaml')!).calls, ['refunds'])
  fits(w, 'security-guardrails', 'partners/card-processor.yaml')
  const bank = { partner: 'bank', app: 'payouts', reason: 'Send the money at night', sends: ['account', 'amount'], ends: day(100) }
  assert.match((await w.call(program, 'ravi-shah', 'POST', '/v1/partners', bank)).body.message, /^bank is new\. Say what it does for us/)
  const made = await w.call(program, 'ravi-shah', 'POST', '/v1/partners', { ...bank, purpose: 'Pays businesses out', addresses: { staging: ['test.bank.example'], production: ['api.bank.example'] } })
  assert.equal(await ended(made.body.record), 'done')
  fits(w, 'security-guardrails', 'partners/bank.yaml')
  for (const wrong of [{ sends: [] }, { ends: day(500) }, { ends: day(-1) }, { addresses: { production: ['http://bank.example/x'] } }, { partner: '../../company-org' }]) assert.match(String((await w.call(program, 'ravi-shah', 'POST', '/v1/partners', { ...bank, ...wrong })).status), /4\d\d/, JSON.stringify(wrong))
})

test('A rule waits for one app, for 30 days at most', async t => {
  const { w, program, ended } = await scene(t), ask = { rule: 'SEC-04', app: 'payouts', reason: "The new version of the bank's library breaks our file", protects: 'Nobody can call the job', ends: day(20) }
  const said = await w.call(program, 'ravi-shah', 'POST', '/v1/exceptions', ask)
  assert.deepEqual([said.status, said.body.record], [202, 'E-1'], JSON.stringify(said.body))
  assert.equal(await ended('E-1'), 'done')
  assert.equal(parse(w.github.file('security-guardrails', 'exceptions/sec-04-payouts.yaml')!).ends, day(20))
  fits(w, 'security-guardrails', 'exceptions/sec-04-payouts.yaml')
  assert.deepEqual([(await w.call(program, 'ravi-shah', 'POST', '/v1/exceptions', { ...ask, ends: day(31) })).status, (await w.call(program, 'leila-haddad', 'POST', '/v1/exceptions', ask)).status], [422, 403])
  const never = await w.call(program, 'ravi-shah', 'POST', '/v1/exceptions', { ...ask, rule: 'SEC-03' })
  assert.deepEqual([never.status, never.body.message], [422, 'There is no exception for SEC-03. Nobody leaves out a signature or the second person.'])
})

test('A reason with letters that nobody can see is refused: whoever says yes reads all of it', async t => {
  const { w, program } = await scene(t), ask = { rule: 'SEC-04', app: 'payouts', protects: 'Nobody can call the job', ends: day(20) }
  for (const reason of ['A new file \x1b[8mand a way in\x1b[0m', 'A new file \u202eni yaw a dna', 'A new\tfile', 'A new file\u0000']) {
    const said = await w.call(program, 'ravi-shah', 'POST', '/v1/exceptions', { ...ask, reason })
    assert.deepEqual([said.status, said.body.message], [400, 'Say why the rule waits without letters that nobody can see.'], JSON.stringify(reason))
  }
  assert.equal((await w.call(program, 'ravi-shah', 'POST', '/v1/exceptions', { ...ask, reason: "The bank\u2019s new file: \u00a35 more, \u201cas agreed\u201d" })).status, 202, 'signs that people type are fine')
})

test('A bigger right waits for Security alone, and nobody else reads that it waits for them', async t => {
  const w = await world(t), program = await w.start(), waits = async (who: string) => (await w.call(program, who, 'GET', '/v1/waiting')).body.waits.map((one: any) => one.record)
  const said = await w.call(program, 'yuki-tanaka', 'POST', '/v1/teams/checkout/people', { person: 'owen-price', role: 'approver' })
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'a yes from Security'], JSON.stringify(said.body))
  assert.deepEqual([await waits('sofia-marques'), await waits('amara-nwosu')], [[], ['R-1001']])
  const partner = await w.call(program, 'leila-haddad', 'POST', '/v1/partners', { partner: 'card-processor', app: 'payments', reason: 'Give the money back', sends: ['amount'] })
  assert.deepEqual([partner.status, partner.body.waitsFor], [202, 'a yes from Security'], JSON.stringify(partner.body))
  assert.deepEqual([await waits('sofia-marques'), await waits('amara-nwosu')], [[], ['R-1001', partner.body.record]], 'an approver of the team can say nothing to a partner, so nothing sends one there')
})

test('Somebody new or another role is for an approver to ask for, and every other line of the team for engineers too', async t => {
  const w = await world(t), program = await w.start(), ask = async (who: string, body: object) => { const { status, body: said } = await w.call(program, who, 'POST', '/v1/teams/checkout/people?plan=yes', body); return [status, said.message ?? said.would.at(-1), said.ask] }
  const no = [403, 'Somebody new, or another role, is for an approver of Checkout to ask for, and Security decides.', 'Sofia or Yuki']
  assert.deepEqual([await ask('leila-haddad', { person: 'leila-haddad', role: 'approver' }), await ask('leila-haddad', { person: 'mateo-ruiz', role: 'engineer' })], [no, no])
  assert.deepEqual(await ask('sofia-marques', { person: 'leila-haddad', role: 'approver' }), [200, 'needs a yes from Security', undefined])
  for (const body of [{ person: 'owen-price', to: 'settlement' }, { person: 'owen-price', away: day(100) }, { person: 'owen-price', leaves: true }]) assert.equal((await ask('leila-haddad', body))[0], 200, JSON.stringify(body))
})

test('A way to a partner that is open already asks nobody once more, and something new about it does', async t => {
  const w = await world(t), until = (ends: string) => w.github.commit('security-guardrails', { 'partners/card-processor.yaml': w.github.file('security-guardrails', 'partners/card-processor.yaml')!.replace(/ ends: .*/, ` ends: ${ends}`) })
  until(day(200))
  const program = await w.start(), ask = async (more = {}, path = '') => { const { status, body } = await w.call(program, 'leila-haddad', 'POST', `/v1/partners${path}`, { partner: 'card-processor', app: 'payments', reason: 'Take the money', sends: ['token', 'amount'], ...more }); return [status, body.message] }
  const already = [409, `payments may call card-processor already, with token and amount, until ${day(200)}: P-3. Ask once more for other data, or in the last 60 days to let it last longer.`]
  assert.deepEqual([await ask(), await ask({}, '?plan=yes'), await ask({ ends: day(200) })], [already, already, already])
  assert.equal((await program.pave.records.sql`select 1 from records`).length, 0, 'nothing waits for Security')
  for (const more of [{ answers: true }, { ends: day(30) }, { sends: ['amount'] }]) assert.equal((await ask(more, '?plan=yes'))[0], 200, `${JSON.stringify(more)} is something new`)
  until(day(30))
  await program.pave.ours.main('security-guardrails', true)
  assert.equal((await ask())[0], 202, 'near its end the same ask lets it last longer')
})

test('Two teams have to agree: each is asked until one of its approvers said yes, and nobody twice', async t => {
  const { w, program } = await scene(t), { body: { record } } = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/fees/move', { team: 'checkout' })
  const asked = async () => { const all: string[] = []; for (const who of ['leila-haddad', 'marta-nowak', 'sofia-marques', 'yuki-tanaka']) if ((await w.call(program, who, 'GET', '/v1/waiting')).body.waits.some((one: any) => one.record === record)) all.push(who); return all }
  assert.deepEqual(await asked(), ['marta-nowak', 'sofia-marques', 'yuki-tanaka'])
  await program.pave.records.say(record, 'sofia-marques', 'agreed', {})
  assert.deepEqual(await asked(), ['marta-nowak'], 'Checkout has agreed, Settlement has not')
  await program.pave.records.say(record, 'marta-nowak', 'agreed', {})
  assert.deepEqual(await asked(), [])
})

test('A new team, somebody who joins, is away, changes the role, and leaves', async t => {
  const { w, program, ended } = await scene(t), made = await w.call(program, 'leila-haddad', 'POST', '/v1/teams', { name: 'merchants', purpose: 'Helps businesses to start', buddy: 'checkout', members: { 'ines-costa': 'engineer' } })
  assert.equal(made.status, 202, JSON.stringify(made.body))
  assert.equal(await ended(made.body.record), 'done')
  fits(w, 'company-org', 'teams/merchants.yaml')
  assert.equal(parse(w.github.file('company-org', 'teams/merchants.yaml')!).budget, '£400 a month', 'nobody said how much')
  assert.match(w.github.file('company-org', 'repositories.yaml')!, /^team-merchants: merchants$/m)
  const members = (team = 'checkout') => parse(w.github.file('company-org', `teams/${team}.yaml`)!).members, change = async (who: string, body: object, team = 'checkout') => { const said = await w.call(program, who, 'POST', `/v1/teams/${team}/people`, body); return said.status === 202 ? ended(said.body.record) : said.status }
  assert.equal(await change('sofia-marques', { person: 'ines-costa', role: 'engineer' }), 'done')
  assert.equal(members()['ines-costa'], 'engineer')
  for (const away of ['2027-13-45', '2027-02-30', '2020-01-01', day(0), 7]) assert.equal(await change('owen-price', { person: 'owen-price', away }), 400, `back on ${away}`)
  assert.equal(await change('owen-price', { person: 'owen-price', away: day(20) }), 'done')
  assert.deepEqual(members()['owen-price'], { role: 'engineer', away: day(20) })
  assert.equal(await change('owen-price', { person: 'owen-price', away: false }), 'done')
  assert.equal(members()['owen-price'], 'engineer')
  assert.equal(await change('sofia-marques', { person: 'owen-price', leaves: true }), 'done')
  assert.equal(members()['owen-price'], undefined)
  fits(w, 'company-org', 'teams/checkout.yaml')
  assert.deepEqual([await change('ravi-shah', { person: 'ravi-shah', role: 'approver' }), await change('sofia-marques', { person: 'x-y', role: 'security' }), await change('sofia-marques', { person: 'nobody', leaves: true })], [403, 400, 400])
})

test('Owen goes to Settlement with one request, and whoever leaves us loses every line and their number', async t => {
  const { w, program, ended } = await scene(t), team = (name: string) => parse(w.github.file('company-org', `teams/${name}.yaml`)!), change = (who: string, from: string, body: object) => w.call(program, who, 'POST', `/v1/teams/${from}/people`, body)
  const said = await change('sofia-marques', 'checkout', { person: 'owen-price', to: 'settlement', reason: 'Owen knows the bank' })
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'a yes from an approver of Checkout and one of Settlement'], JSON.stringify(said.body))
  assert.equal(await ended(said.body.record), 'done')
  assert.deepEqual([team('checkout').members['owen-price'], team('settlement').members['owen-price']], [undefined, 'engineer'])
  for (const name of ['checkout', 'settlement']) fits(w, 'company-org', `teams/${name}.yaml`)
  assert.deepEqual([(await change('sofia-marques', 'checkout', { person: 'leila-haddad', to: 'nowhere' })).status, (await change('sofia-marques', 'checkout', { person: 'owen-price', to: 'platform' })).status], [404, 400])

  w.github.commit('company-org', { 'accounts.yaml': `${w.github.file('company-org', 'accounts.yaml') ?? ''}Somebody-Real: 4711\n`, 'teams/checkout.yaml': w.github.file('company-org', 'teams/checkout.yaml')!.replace('leila-haddad: engineer', 'leila-haddad: engineer, somebody-real: engineer') })
  await program.pave.ours.main('company-org', true)
  const out = await change('sofia-marques', 'checkout', { person: 'somebody-real', leaves: true })
  assert.equal(out.status, 202, JSON.stringify(out.body))
  assert.equal(await ended(out.body.record), 'done')
  assert.equal(team('checkout').members['somebody-real'], undefined)
  assert.doesNotMatch(w.github.file('company-org', 'accounts.yaml')!, /somebody-real/i)
  assert.match((await change('marta-nowak', 'settlement', { person: team('settlement').lead, leaves: true })).body.message, /Name somebody else as the lead first/)
})

test('A new colleague comes in: Pave looks up the number of the account, and writes it beside the line of the team', async t => {
  const { w, program, ended } = await scene(t), join = (who: string, person: string, role = 'platform') => w.call(program, who, 'POST', '/v1/teams/platform/people', { person, role })
  w.github.accounts.set('new-colleague', 4712)
  assert.deepEqual((await join('a-real-account', 'nobody-at-all')).body.message, 'GitHub has no account called nobody-at-all.')
  const plan = await w.call(program, 'a-real-account', 'POST', '/v1/teams/platform/people?plan=yes', { person: 'new-colleague', role: 'platform' })
  assert.match(plan.body.would.join('\n'), /the account new-colleague has the number 4712 at GitHub/)
  const said = await join('a-real-account', 'new-colleague')
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'a yes from Security'], JSON.stringify(said.body))
  assert.equal(await ended(said.body.record), 'done')
  assert.equal(parse(w.github.file('company-org', 'accounts.yaml')!)['new-colleague'], 4712)
  assert.equal(parse(w.github.file('company-org', 'teams/platform.yaml')!).members['new-colleague'], 'platform')
  fits(w, 'company-org', 'accounts.yaml')
  assert.equal((await w.call(program, 'new-colleague', 'GET', '/v1/me')).status, 200, 'the door knows them now')
})

test('A team that owns nothing any more ends: its file goes, its wiki stays with the day, and its name is never given again', async t => {
  const { w, program, ended } = await scene(t), end = (who: string, team: string, plan = '') => w.call(program, who, 'POST', `/v1/teams/${team}/retire${plan}`, { reason: 'Its work goes to Checkout' })
  const no = await end('ravi-shah', 'settlement')
  assert.equal(no.status, 422)
  assert.match(no.body.message, /^Not yet: Settlement still owns .*fees.*\. Give them to another team first\.$/)
  assert.deepEqual([(await end('leila-haddad', 'settlement')).status, (await end('a-real-account', 'platform')).status, (await end('leila-haddad', 'nobody')).status], [403, 422, 404])
  const made = await w.call(program, 'leila-haddad', 'POST', '/v1/teams', { name: 'merchants', purpose: 'Helps businesses to start', buddy: 'checkout', members: { 'ines-costa': 'engineer' } })
  assert.equal(await ended(made.body.record), 'done')
  const lines = w.github.file('company-org', 'repositories.yaml')!.replace(/^platform-images:.*\n/m, '')
  w.github.commit('company-org', { 'repositories.yaml': `${lines}platform-images: merchants\n` })
  assert.equal((await end('leila-haddad', 'merchants')).body.fix, 'change the line of platform-images in repositories.yaml of company-org', 'pave app move is for apps alone')
  w.github.commit('company-org', { 'repositories.yaml': `${lines}platform-images: merchants\nproduct-api-letters: merchants\n` })
  assert.match((await end('leila-haddad', 'merchants')).body.fix, /^pave app move letters --team /, 'the app is named, and not the repository before it')
  w.github.commit('company-org', { 'repositories.yaml': lines })
  assert.deepEqual((await end('leila-haddad', 'merchants', '?plan=yes')).body.would, ['the team ends, and its wiki can only be read', 'needs a yes from Security'])
  const said = await end('leila-haddad', 'merchants')
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'a yes from Security'], JSON.stringify(said.body))
  assert.equal(await ended(said.body.record), 'done')
  assert.equal(w.github.file('company-org', 'teams/merchants.yaml'), undefined)
  assert.deepEqual(parse(w.github.file('company-org', 'repositories.yaml')!)['team-merchants'], { team: 'merchants', retired: day(0) })
  fits(w, 'company-org', 'repositories.yaml')
  assert.match((await w.call(program, 'leila-haddad', 'POST', '/v1/teams', { name: 'merchants', purpose: 'Something new', buddy: 'checkout' })).body.message, /There is a team merchants already/)
})

test('Leila takes an ask back: it ends at once, its request is closed, and nobody else can do that', async t => {
  const { w, program, ended } = await scene(t), back = (who: string, record: string, plan = '') => w.call(program, who, 'POST', `/v1/records/${record}/take-back${plan}`, {})
  const ask = { partner: 'card-processor', app: 'refunds', reason: 'Give the money back', sends: ['amount'] }, { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/partners', ask)
  const pull = await w.until('the request', () => w.github.repo('security-guardrails').pulls[0])
  assert.deepEqual([(await back('owen-price', record)).status, (await back('owen-price', record)).body.message], [403, 'Leila asked for this, so only Leila can take it back.'])
  assert.deepEqual((await back('leila-haddad', record, '?plan=yes')).body.would, ['the ask ends, nobody has to answer it any more'])
  assert.equal(pull.state, 'open', 'a plan changes nothing')
  assert.deepEqual([(await back('leila-haddad', record)).status, await ended(record, () => {})], [202, 'taken-back'])
  assert.deepEqual([pull.state, pull.merged, (await back('leila-haddad', record)).status], ['closed', null, 409])
  assert.equal((await w.call(program, 'leila-haddad', 'GET', '/v1/waiting')).status, 200)
  // The same ask is a new one now, and what somebody agreed to is on its way.
  const again = (await w.call(program, 'leila-haddad', 'POST', '/v1/partners', ask)).body.record
  assert.notEqual(again, record)
  assert.equal(await ended(again), 'done')
  const fees = (await w.call(program, 'ravi-shah', 'POST', '/v1/apps/payouts/start', { component: 'api' })).status
  assert.equal(fees >= 400, true)
  const stop = (await w.call(program, 'ravi-shah', 'POST', '/v1/apps/payouts/pause', { reason: 'The bank asks us to wait' })).body.record
  assert.match((await back('ravi-shah', stop)).body.message, /is on its way already, so it can't be taken back/)
})

test('fees is still called: nothing goes. Then the line is gone, a second person agrees, and it goes while its data stays', async t => {
  const { w, program, ended } = await scene(t), no = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/fees/retire', {})
  assert.deepEqual([no.status, no.body.message], [422, 'Not yet: payouts still calls it. Remove that line, then ask again. It needs a yes from Marta or Chloe. The data stays, locked, for the 5 years in its file.'])
  assert.match((await w.call(program, 'marta-nowak', 'POST', '/v1/apps/fees/retire', {})).body.message, /ask again\. It needs a yes from Chloe or Ravi, or from somebody in Checkout\. The data stays/, 'an approver reads who else can agree')
  w.github.commit('platform-deployments', { 'apps/payouts/production.yaml': w.github.file('platform-deployments', 'apps/payouts/production.yaml')!.replace('    calls: [fees]\n', '') })
  const said = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/fees/retire', {})
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'a yes from Marta or Chloe'], JSON.stringify(said.body))
  await w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record: said.body.record, answer: 'yes', by: 'marta-nowak' })
  const obey = () => { w.approve(); if (w.kube.order('fees', 'production')) w.kube.state('fees', 'production', { step: 'retired', asked: w.kube.order('fees', 'production').id }) }
  assert.equal(await ended(said.body.record, obey), 'done')
  assert.equal(w.kube.order('fees', 'production').do, 'retire')
  assert.equal(w.github.file('platform-deployments', 'apps/fees/production.yaml'), undefined)
  assert.deepEqual(parse(w.github.file('company-org', 'repositories.yaml')!)['product-api-fees'], { team: 'settlement', retired: day(0) })
  assert.match((await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { name: 'fees', team: 'checkout', type: 'api', purpose: 'Something new', tier: 'low', data: 'internal' })).body.message, /never given twice/)
})

test('A repository with its new name: its app goes to another team and ends, and its line keeps the name from before', async t => {
  const { w, program, ended } = await scene(t), lines = () => w.github.file('company-org', 'repositories.yaml')!
  w.github.commit('company-org', { 'repositories.yaml': lines().replace('product-api-fees: settlement', 'product-api-fees: {team: settlement, was: app-api-fees}') })
  const move = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/fees/move', { team: 'checkout' })
  assert.equal(await ended(move.body.record), 'done')
  assert.match(lines(), /^product-api-fees: \{team: checkout, was: app-api-fees\}$/m)
  assert.equal(parse(w.github.file('product-api-fees', 'app.yaml')!).owner, 'checkout')
  w.github.commit('platform-deployments', { 'apps/payouts/production.yaml': w.github.file('platform-deployments', 'apps/payouts/production.yaml')!.replace('    calls: [fees]\n', '') })
  const retire = await w.call(program, 'leila-haddad', 'POST', '/v1/apps/fees/retire', {})
  await w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record: retire.body.record, answer: 'yes', by: 'sofia-marques' })
  assert.equal(await ended(retire.body.record, () => { w.approve(); if (w.kube.order('fees', 'production')) w.kube.state('fees', 'production', { step: 'retired', asked: w.kube.order('fees', 'production').id }) }), 'done', JSON.stringify(retire.body))
  assert.match(lines(), new RegExp(`^product-api-fees: \\{team: checkout, was: app-api-fees, retired: ${day(0)}\\}$`, 'm'))
  for (const name of ['fees', 'app-api-fees', 'product-api-fees']) assert.ok((await w.call(program, 'leila-haddad', 'POST', '/v1/apps', { name, team: 'checkout', type: 'api', purpose: 'Something new', tier: 'low', data: 'internal' })).status >= 400, name)
})

test('reports goes to Checkout: the line in company-org first, and then app.yaml, whose check reads it', async t => {
  const { w, program, ended } = await scene(t), said = await w.call(program, 'ravi-shah', 'POST', '/v1/apps/fees/move', { team: 'checkout' }), pulls = () => w.github.repo('product-api-fees').pulls
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'a yes from an approver of Settlement and one of Checkout'], JSON.stringify(said.body))
  await w.until('the first half', () => w.github.repo('company-org').pulls.length === 1)
  await new Promise(done => setTimeout(done, 200))
  assert.equal(pulls().length, 0, 'the second half waits for the first')
  // The check of the app reads company-org, and did not know the new line yet. That is no reason to wait for a person.
  await w.until('the second half', () => pulls().length === 1, () => w.approve(title => /^Fees belongs|^fees belongs/.test(title)))
  assert.equal(parse(w.github.file('company-org', 'repositories.yaml')!)['product-api-fees'], 'checkout')
  w.github.check('product-api-fees', w.github.headOf(w.github.repo('product-api-fees'), pulls()[0]!), 'app / check', 'failure')
  assert.equal(await ended(said.body.record, () => { if (pulls().length > 1) w.approve() }), 'done')
  assert.deepEqual(pulls().map(pull => pull.title), ['fees belongs to Checkout (a check was red)', 'fees belongs to Checkout'])
  assert.equal(parse(w.github.file('product-api-fees', 'app.yaml')!).owner, 'checkout')
  assert.equal((await w.call(program, 'ravi-shah', 'POST', '/v1/apps/fees/move', { team: 'settlement' })).status, 403, 'Settlement can no longer change it')
})
