import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import type { Program } from '../program.ts'
import { nobodyCalls, reached } from '../reach.ts'
import { clock } from '../stands.ts'
import { appFile } from './company.ts'
import { world, type World } from './world.ts'

/** refunds v1.0.0 runs in production, and v1.1.0 is ready in staging since 31 minutes. */
type Patience = { long: number; short: number }
async function ready(t: TestContext, patience?: Patience) {
  const w = await world(t)
  if (patience) w.parts.github.patience = patience
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() })
  const program = await w.start(), turn = () => { w.approve(title => /production/.test(title)); w.deploy(); w.porthos() }
  const first = w.build('refunds', 'v1.0.0')
  await w.until('v1.0.0 is in staging', async () => (await program.pave.records.sql`select 1 from records where ask = 'image' and state = 'done'`)[0], turn)
  w.kube.healthy('refunds', 'staging', 31)
  return { w, program, turn, first }
}
const NOBODY = 'Nobody can call refunds in production: its app.yaml opens api to nobody. For everybody, write openTo: [public] under api'
const say = (w: World, program: Program, answer: 'yes' | 'no', record: string, by: string, more = {}) => w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record, answer, by, ...more })
/** pave-approval: Sofia agreed. The check first, then the answer, as it does it. */
const sofia = async (w: World, program: Program, record: string) => { w.approve(); await say(w, program, 'yes', record, 'sofia-marques', { note: 'rehearsal' }) }
const production = (w: World) => parse(w.github.file('platform-deployments', 'apps/refunds/production.yaml') ?? 'null')
const page = (w: World, version: string) => w.github.repo('product-api-refunds').releases.find(one => one.tag_name === version)!
/** The record as people read it, line by line. */
const lines = async (program: Program, record: string): Promise<string[]> => (await program.pave.records.entries(record)).map(({ data }) => data.says ?? data.text)

/** Puts v1.0.0 live, then builds v1.1.0 with another setting and brings it to staging. */
async function second(t: TestContext, patience?: Patience) {
  const s = await ready(t, patience), { w, program, turn } = s, one = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await sofia(w, program, one.body.record)
  await w.until('v1.0.0 is on its way', () => production(w), () => { w.approve(); w.deploy() })
  w.deploy(); w.kube.healthy('refunds', 'production')
  await w.until('v1.0.0 is Latest', async () => (await program.pave.records.row(one.body.record))!.state === 'done')
  w.github.commit('product-api-refunds', { 'app.yaml': appFile('refunds', 'checkout', '    settings: {REFUND_WINDOW_DAYS: 120}\n    environments: {production: {copies: 3}}\n') }, 'Refunds up to 120 days')
  const next = w.build('refunds', 'v1.1.0')
  await w.until('v1.1.0 is in staging', async () => Number((await program.pave.records.sql`select count(*) as n from records where ask = 'image' and state = 'done'`)[0]!.n) === 2, turn)
  w.kube.healthy('refunds', 'staging', 31)
  return { ...s, next, old: one.body.record as string }
}

test('Leila asks, Sofia agrees: draft frozen, one line in Git, the tag on what was built, Pre-release, and then Latest', async t => {
  const { w, program, next } = await second(t), said = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  assert.deepEqual([said.status, said.body.changes, said.body.asked, said.body.page], [202, ['api REFUND_WINDOW_DAYS: 90 to 120', 'api secrets: gone, was CARD_PROCESSOR_KEY', 'api copies: 2 to 3', NOBODY, 'It costs about £5 a month more', 'written by a-real-account'], ['Sofia', 'Yuki'], `http://approve.pavedroads.localhost:7080/requests/${said.body.record}`], JSON.stringify(said.body))
  const { record } = said.body, pull = () => w.github.repo('platform-deployments').pulls.at(-1)!
  await w.until('the request', () => pull().title === 'Release refunds v1.1.0 to production')
  assert.match(page(w, 'v1.1.0').body, new RegExp(`^Run record: ${record}$`, 'm'), 'the draft is frozen')
  assert.match(pull().body, new RegExp(`Leila Haddad asks[^]*- api copies: 2 to 3[^]*Run record: ${record}$`))
  assert.equal(production(w).version, 'v1.0.0', 'nothing moves before the yes')
  const todo = async () => [(await w.call(program, 'yuki-tanaka', 'GET', '/v1/waiting')).body.waits, (await w.call(program, 'leila-haddad', 'GET', '/v1/teams/checkout')).body.waits.list].map(list => list.some((one: any) => one.record === record))
  assert.deepEqual(await todo(), [true, true])

  // Something moves after the question: Owen merges, and a thief points the draft to a branch.
  w.github.commit('product-api-refunds', { 'src/more.ts': 'later' }, 'One more')
  page(w, 'v1.1.0').target_commitish = 'main'
  await sofia(w, program, record)
  await w.until('Git names it', () => production(w).version === 'v1.1.0')
  assert.deepEqual([production(w).image, production(w).record, production(w).components.api.copies], [next.image, record, 3])
  assert.match(w.github.main('platform-deployments').message, new RegExp(`Asked by Leila Haddad\\. Read and approved by Sofia Marques \\(rehearsal\\)\\. Image ${next.image}\\. Run record ${record}\\.`))
  await w.until('the tag', () => page(w, 'v1.1.0').draft === false)
  assert.deepEqual([w.github.repo('product-api-refunds').refs.get('tags/v1.1.0'), page(w, 'v1.1.0').prerelease], [next.commit, true], 'the tag stands on what was built')

  // The release program still speaks of the version before. Nobody wants to hear that now.
  w.kube.state('refunds', 'production', {}, 'v1.0.0 was healthy for ten minutes. It is open now')
  await w.until('the first words are about this version', async () => (await program.pave.steps.waitsFor(record))?.for === 'v1.1.0 starts in production')
  w.deploy()
  // It can say a whole sentence. That begins with the version, so no page puts "Waits for" in front of it.
  w.kube.state('refunds', 'production', (_, wish) => ({ step: 'silent', share: 0, next: wish }), 'no figures for five minutes, so every call goes to v1.0.0')
  await w.until('a sentence about this version', async () => (await program.pave.steps.waitsFor(record))?.for === 'v1.1.0: no figures for five minutes, so every call goes to v1.0.0')
  for (const [step, share] of [['ten', 10], ['fifty', 50], ['all', 100]] as const) {
    w.kube.state('refunds', 'production', (_, wish) => ({ step, share, next: wish }), `v1.1.0 gets ${share} of 100 calls`)
    await w.until(`the record knows ${step}`, async () => (await program.pave.records.entries(record)).some(entry => entry.what === 'calls' && entry.data.step === step))
    assert.equal(page(w, 'v1.1.0').prerelease, true)
  }
  assert.deepEqual(await todo(), [false, false], 'after the yes nobody is asked again, although the release goes on for most of an hour')
  w.kube.healthy('refunds', 'production')
  await w.until('Latest', async () => (await program.pave.records.row(record))!.state === 'done')
  assert.deepEqual([page(w, 'v1.1.0').prerelease, page(w, 'v1.1.0').make_latest], [false, 'true'])
  const read = (await w.call(program, 'yuki-tanaka', 'GET', `/v1/records/${record}`)).body
  assert.equal(read.entries.find((entry: any) => entry.what === 'latest').data.says, `v1.1.0 is Latest. ${NOBODY}`)
  assert.deepEqual([read.state, read.asked.person, read.agreed.map((one: any) => [one.person, one.note]), read.wrote], ['done', 'leila-haddad', [['sofia-marques', 'rehearsal']], [{ person: 'a-real-account', number: '12345678' }]])
})

test('Pave was away while a version got half of the calls: the record says since when it has them, and not only when Pave read it', async t => {
  const { w, program } = await second(t), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await sofia(w, program, record)
  await w.until('Git names it', () => production(w).version === 'v1.1.0')
  w.deploy()
  const then = Date.now() - 19 * 60_000, steps = async () => (await program.pave.records.entries(record)).filter(entry => entry.what === 'calls').map(entry => entry.data.says)
  w.kube.state('refunds', 'production', (_, wish) => ({ step: 'ten', share: 10, next: wish, since: new Date(Date.now()).toISOString() }), 'v1.1.0 gets 10 of 100 calls')
  await w.until('the first step', async () => (await steps()).some(says => /^10 of/.test(says)))
  w.kube.state('refunds', 'production', (_, wish) => ({ step: 'fifty', share: 50, next: wish, since: new Date(then).toISOString() }), 'v1.1.0 waits for calls: it got 40 of the 200 that a step needs')
  await w.until('the second step', async () => (await steps()).some(says => /^50 of/.test(says)))
  const [ten, fifty] = (await steps()).slice(-2)
  assert.equal(ten, '10 of 100 calls')
  assert.match(fifty!, new RegExp(`^50 of 100 calls, since ${clock(then)}(?: on \\d+ \\w+)?$`), 'shortly after midnight the day stands there too')
})

test('The first version is closed for ten minutes: no call gets to it, and its page says since when it starts', async t => {
  const { w, program } = await ready(t), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await sofia(w, program, record)
  await w.until('Git names it', () => production(w), () => { w.approve(); w.deploy() })
  w.deploy()
  const since = new Date(Date.now() - 60_000).toISOString()
  w.kube.state('refunds', 'production', (_, wish) => ({ main: wish, next: null, step: 'closed', open: false, share: 100, since }), 'v1.0.0 starts, and nobody can call it yet')
  const read = async (path: string) => (await w.call(program, 'leila-haddad', 'GET', path)).body
  await w.until('the page', async () => /nobody can call it yet/.test((await read('/v1/apps/refunds')).open[0]?.waitsFor))
  const app = await read('/v1/apps/refunds'), { asked } = await read(`/v1/records/${record}`)
  assert.equal(app.runs.places[0].since, since)
  assert.ok(Date.parse(app.open[0].since) > Date.parse(asked.at), 'since it starts, not since somebody asked')
  assert.equal(app.open[0].asked, asked.at, 'and that stands beside it')
  assert.deepEqual((await read('/v1/apps/refunds/releases')).versions.map((one: any) => [one.version, one.share]), [['v1.0.0', 0]])
})

test('Pave refuses a promote and says what is missing: staging, 30 minutes, Porthos, a door, a release under way, somebody else', async t => {
  const { w, program, first } = await ready(t), ask = async (who = 'leila-haddad', app = 'refunds') => { const { status, body } = await w.call(program, who, 'POST', '/v1/releases', { app }); return [status, body.message] }
  assert.deepEqual(await ask('ravi-shah'), [403, 'refunds belongs to Checkout. An engineer or an approver of that team can do it.'])
  assert.deepEqual(await ask('leila-haddad', 'payments'), [422, 'payments does not run in staging yet.'])
  assert.deepEqual(await ask('leila-haddad', 'refund'), [404, 'There is no app called refund. Did you mean refunds?'])
  w.kube.healthy('refunds', 'staging', 12)
  assert.deepEqual(await ask(), [422, 'v1.0.0 is healthy in staging for 12 minutes. It needs 30.'])
  // Whoever only looks reads all that will change, and below it what is still missing.
  const early = (await w.call(program, 'leila-haddad', 'POST', '/v1/releases?plan=yes', { app: 'refunds' })).body.would
  assert.ok(early.some((line: string) => /^It costs about £\d+ a month more$/.test(line)), JSON.stringify(early))
  assert.deepEqual(early.slice(-2), ['needs a yes from Sofia or Yuki', 'not yet: v1.0.0 is healthy in staging for 12 minutes. It needs 30. Ask again in 18 minutes'])
  w.kube.state('refunds', 'staging', { ill: new Date().toISOString() })
  assert.deepEqual(await ask(), [422, 'v1.0.0 is not healthy in staging.'])
  w.kube.healthy('refunds', 'staging', 31)
  const proofs = w.github.repo('security-scanning').proofs, looked = proofs.get(first.image)!
  proofs.delete(first.image)
  assert.deepEqual(await ask(), [422, 'Porthos has not said ready for v1.0.0.'])
  proofs.set(first.image, looked)
  w.github.commit('security-guardrails', { 'blocked.yaml': `- ${first.image} # R-1\n` })
  assert.match(String((await ask())[1]), /is blocked/)
  w.github.commit('security-guardrails', { 'blocked.yaml': '[]\n' })
  const staging = w.github.file('platform-deployments', 'apps/refunds/staging.yaml')!
  w.github.commit('platform-deployments', { 'apps/refunds/staging.yaml': staging.replace('    settings:', '    calls: [partner/card-processor]\n    settings:') })
  assert.deepEqual(await ask(), [422, 'Card Processor is not open to refunds.'])
  w.github.commit('platform-deployments', { 'apps/refunds/staging.yaml': staging.replace('    settings:', '    calls: [ledger]\n    settings:') })
  assert.deepEqual(await ask(), [422, 'refunds calls ledger, and ledger does not run in production.'])
  w.github.commit('platform-deployments', { 'apps/refunds/staging.yaml': staging })
  assert.equal((await ask())[0], 202)
  assert.match(String((await ask('owen-price'))[1]), /^R-\d+ goes on by itself\. Waiting for a yes from Sofia or Yuki/, 'the same version: they join it')
  w.build('refunds', 'v1.0.1')
  assert.match(String((await ask('owen-price'))[1]), /^R-\d+ is on its way already\. The next release waits for it/)
})

test('A newer build is on its way to staging: Pave says so, and nobody waits for the minutes of the old one', async t => {
  const { w, program } = await ready(t), ask = async () => (await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).body
  page(w, 'v1.0.0').body = page(w, 'v1.0.0').body.replace(/sha256:[0-9a-f]{64}/, `sha256:${'d'.repeat(64)}`)
  w.kube.healthy('refunds', 'staging', 12)
  for (const _ of [1, 2]) {
    const said = await ask()
    assert.deepEqual([said.message, said.fix], ['v1.0.0 in staging is not the newest build any more. The next one is on its way there, and takes its place.', 'See how far it is: pave app status refunds'])
    w.kube.healthy('refunds', 'staging', 31)
  }
})

test('A first version is live after a quarter of an hour, a later one after almost an hour, and every answer says the same', async t => {
  const { w, program } = await second(t), first = (await program.pave.records.sql<{ record: string }[]>`select record from records where ask = 'release' order by asked_at limit 1`)[0]!.record
  assert.equal((await program.pave.records.known({ record: first }))!.answer!.usually, '15 minutes after the yes')
  const said = (await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).body
  assert.equal(said.usually, '53 minutes after the yes')
  assert.equal((await w.call(program, 'leila-haddad', 'GET', `/v1/records/${said.record}`)).body.usually, said.usually)
  assert.equal((await w.call(program, 'leila-haddad', 'GET', '/v1/apps/refunds')).body.open.find((one: any) => one.record === said.record).usually, said.usually)
})

test('An approver who asks may say yes to it too, and Pave says so. An engineer may not', async t => {
  const { w, program } = await ready(t), plan = async (who: string) => (await w.call(program, who, 'POST', '/v1/releases?plan=yes', { app: 'refunds' })).body.would.at(-1)
  assert.deepEqual([await plan('sofia-marques'), await plan('yuki-tanaka'), await plan('leila-haddad')], ['needs a yes from you or Yuki', 'needs a yes from you or Sofia', 'needs a yes from Sofia or Yuki'])
  const { body } = await w.call(program, 'sofia-marques', 'POST', '/v1/releases', { app: 'refunds' })
  assert.deepEqual([body.asked, body.waitsFor], [['you', 'Yuki'], 'a yes from Sofia or Yuki'], 'the record says the same to everybody')
})

test('A first version: closed until it was healthy for ten minutes, and a word before and after when nobody can call it', async t => {
  const { w, program } = await ready(t), get = async (path: string) => (await w.call(program, 'leila-haddad', 'GET', path)).body
  assert.ok((await w.call(program, 'leila-haddad', 'POST', '/v1/releases?plan=yes', { app: 'refunds' })).body.would.includes(NOBODY))
  const { record } = (await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).body
  await sofia(w, program, record)
  await w.until('v1.0.0 is on its way', () => production(w), () => { w.approve(); w.deploy() })
  w.deploy()
  const closed = 'v1.0.0 runs. It stays closed for ten minutes, until 05:10, and then it gets every call'
  w.kube.state('refunds', 'production', (_, wish) => ({ main: wish, step: 'closed', open: false }), closed)
  const during = await w.until('the answer', async () => { const said = await get('/v1/apps/refunds/releases'); return said.next?.says === closed && said.versions[0]?.share !== undefined && said })      // the page of the version comes a moment after the sentence
  const place = (await get('/v1/apps/refunds')).runs.places[0]
  assert.deepEqual([during.versions[0]?.share, place.share], [0, 0], 'it has no calls yet')
  assert.match(place.says, /^nobody can call it yet\. It opens at \d\d:\d\d, after ten healthy minutes$/)
  w.kube.healthy('refunds', 'production')
  await w.until('Latest', async () => (await program.pave.records.row(record))!.state === 'done')
  w.github.commit('product-api-refunds', { 'app.yaml': `${appFile()}  sender:\n    type: worker\n` }, 'A worker')
  w.build('refunds', 'v1.1.0')
  const early = (await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).body
  assert.deepEqual([early.message, early.fix], ['refunds v1.0.0 is in production already, and v1.1.0 is on its way to staging.', 'Ask again when it has been healthy there for 30 minutes. See how far it is: pave app status refunds'])
  assert.deepEqual((await get('/v1/records?about=refunds')).parts.map((one: any) => [one.name, one.live?.version]), [['refunds', 'v1.0.0'], ['api', 'v1.0.0'], ['sender', undefined]], 'the worker never ran for customers')
  const { since, ...now } = (await get('/v1/apps/refunds')).runs.places[0]
  assert.deepEqual([(await get('/v1/apps/refunds/releases')).versions[0].share, !!since, now], [100, true, { environment: 'production', version: 'v1.0.0', healthy: true, share: 100, says: NOBODY }])
})

test('Whom a version reaches: everybody, some of our apps, nobody, or nobody at all by design', () => {
  const app = (openTo?: string[] | Record<string, string[]>, type = 'api 3.1.0') => ({ app: 'refunds', components: { api: { type, ...(openTo ? { openTo } : {}) }, sender: { type: 'worker 2.0.1' } } }) as any
  assert.equal(reached(app(['public']), 'v1.0.0'), 'every customer has v1.0.0')
  assert.equal(reached(app({ payments: ['pay'], 'partner/card-processor': ['answer'], staff: ['see'] }), 'v1.0.0'), 'Card Processor, payments and our own people can call v1.0.0 now. It has no public address, because app.yaml opens nothing to the public')
  assert.deepEqual([reached(app(), 'v1.0.0'), nobodyCalls(app())], [NOBODY, NOBODY])
  assert.deepEqual([reached(app(undefined, 'job 1.2.0'), 'v1.0.0'), nobodyCalls(app(undefined, 'job 1.2.0'))], ['v1.0.0 does its work now', undefined])
})

test('A yes of Porthos that has ended: it looks once more, and the release goes on by itself', async t => {
  const { w, program, first } = await ready(t), porthos = w.github.repo('security-scanning'), looks = () => porthos.events.filter(one => one.payload.image === first.image).length, old = porthos.proofs.get(first.image)!, hours = (n: number) => new Date(Date.now() + n * 3600_000).toISOString()
  const until = (end: string) => ({ ...old[0] as any, predicate: { image: first.image, until: end, exceptions: [] } }), before = looks()
  porthos.proofs.set(first.image, [until(hours(-1))])
  const said = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'Porthos, which looks once more. Its last yes is too old'], JSON.stringify(said.body))
  await w.until('it was asked', () => looks() === before + 1)
  await new Promise(done => setTimeout(done, 200))
  assert.equal(w.github.repo('platform-deployments').pulls.some(pull => /production/.test(pull.title)), false, 'nobody is asked before Porthos looked')
  porthos.proofs.set(first.image, [until(hours(-1)), until(hours(48))])
  const pull = await w.until('the request', () => w.github.repo('platform-deployments').pulls.find(one => /v1.0.0 to production/.test(one.title)))
  assert.doesNotMatch(pull.body, /Porthos did not answer/)

  // Nobody agrees for two days: it looks again, so that a late yes still counts.
  const real = Date.now
  t.after(() => { Date.now = real })
  Date.now = () => real() + 49 * 3600_000
  await w.until('it was asked again', () => looks() === before + 2)
  await new Promise(done => setTimeout(done, 300))
  assert.equal(looks(), before + 2, 'once is enough')
})

test('Sofia says no: the request is closed, the number comes out of the draft, and Leila can ask again', async t => {
  const { w, program } = await ready(t), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await w.until('the request', () => w.github.repo('platform-deployments').pulls.at(-1)?.title === 'Release refunds v1.0.0 to production')
  await say(w, program, 'no', record, 'sofia-marques', { reason: 'Not on a Friday' })
  await w.until('it ends', async () => (await program.pave.records.row(record))!.state === 'refused')
  assert.equal(w.github.repo('platform-deployments').pulls.at(-1)!.state, 'closed')
  assert.doesNotMatch(page(w, 'v1.0.0').body, /Run record/)
  assert.equal(production(w), null)
  const last = (await program.pave.records.entries(record)).at(-1)!
  assert.deepEqual([last.who, last.data.reason], ['sofia-marques', 'Not on a Friday'])
  assert.equal((await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).status, 202)
})

test('A real account wrote it and said yes: no record, no page and no text on GitHub makes a name for a person out of it', async t => {
  const { w, program } = await second(t), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await w.until('the request', () => /v1.1.0 to production/.test(w.github.repo('platform-deployments').pulls.at(-1)!.title))
  w.approve(); await say(w, program, 'yes', record, 'a-real-account')
  await w.until('Git names it', () => production(w).version === 'v1.1.0')
  w.deploy(); w.kube.healthy('refunds', 'production')
  await w.until('Latest', async () => (await program.pave.records.row(record))!.state === 'done')
  const read = await Promise.all([`/v1/records/${record}`, '/v1/apps/refunds/releases', '/v1/apps/refunds', '/v1/apps/refunds/why'].map(async path => (await w.call(program, 'leila-haddad', 'GET', path)).body)), account = { person: 'a-real-account', number: '12345678' }
  const { pulls, commits } = w.github.repo('platform-deployments')
  assert.doesNotMatch(JSON.stringify([read, pulls, [...commits.values()].map(one => one.message)]), /A Real Account/)
  assert.match(w.github.main('platform-deployments').message, /Asked by Leila Haddad\. Read and approved by a-real-account\./)
  assert.equal((await w.call(program, 'a-real-account', 'GET', '/v1/me')).body.name, 'a-real-account')
  assert.deepEqual([read[0].wrote, read[0].agreed.map(({ at, ...who }: any) => who), read[0].asked.person, read[0].asked.number], [[account], [account], 'leila-haddad', undefined], 'the number says which of them is an account')
  assert.ok((await lines(program, record)).includes('a-real-account said yes'))
})

test('Somebody writes a yes into Pave: GitHub does not merge it without the check of pave-approval', async t => {
  const { w, program } = await ready(t), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await w.until('the request', () => w.github.repo('platform-deployments').pulls.at(-1)?.title === 'Release refunds v1.0.0 to production')
  await program.pave.records.say(record, 'sofia-marques', 'agreed', {})
  await new Promise(done => setTimeout(done, 400))
  assert.equal(production(w), null)
})

test('Worse than the old one: Git names the old version again, and the record says why', async t => {
  const { w, program, first } = await second(t), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await w.until('the request', () => /v1.1.0 to production/.test(w.github.repo('platform-deployments').pulls.at(-1)!.title))
  await sofia(w, program, record)
  await w.until('Git names it', () => production(w).version === 'v1.1.0')
  w.deploy()
  w.kube.state('refunds', 'production', (_, wish) => ({ step: 'ten', share: 10, next: wish }))
  await new Promise(done => setTimeout(done, 150))
  w.kube.state('refunds', 'production', { step: 'back', share: 0, held: true }, 'every call goes back to v1.0.0, because api failed 6 of 150 calls (v1.1.0)')
  await w.until('it ends', async () => (await program.pave.records.row(record))!.state === 'gone-back', () => w.approve())
  assert.deepEqual([production(w).version, production(w).image, production(w).components.api.copies, production(w).components.api.settings.REFUND_WINDOW_DAYS], ['v1.0.0', first.image, 3, 90], 'copies stay, settings go back')
  assert.match((await program.pave.records.entries(record)).at(-1)!.data.text, /6 of 150/)
  assert.deepEqual((await lines(program, record)).filter(line => /goes back|goes to/.test(line)), ['no call goes to v1.1.0 any more', 'every call goes back to v1.0.0, because api failed 6 of 150 calls (v1.1.0)'], 'once, and with the reason')
  assert.equal(page(w, 'v1.1.0').prerelease, true)
  assert.match(page(w, 'v1.1.0').body, new RegExp(`\\nWent back: \\d\\d:\\d\\d, ${record}$`), 'the notes of the next version begin with it')
})

test('A build writes to the draft in the same second: Pave holds it again, and a draft of another image ends the ask', async t => {
  const { w, program } = await ready(t), ask = async () => (await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).body.record as string
  const one = await ask()
  page(w, 'v1.0.0').body = page(w, 'v1.0.0').body.replace(/\nRun record: .*/, '')
  await w.until('it is held again', () => page(w, 'v1.0.0').body.endsWith(`\nRun record: ${one}`))
  assert.deepEqual([page(w, 'v1.0.0').draft, page(w, 'v1.0.0').name], [true, 'v1.0.0'])
  await say(w, program, 'no', one, 'sofia-marques')
  await w.until('it ends', async () => (await program.pave.records.row(one))!.state === 'refused')
  const two = await ask()
  page(w, 'v1.0.0').body = `The change\n\nImage: ghcr.io/pavedroads/refunds@sha256:${'9'.repeat(64)}\nCommit: ${'9'.repeat(40)}`
  await w.until('it ends', async () => (await program.pave.records.row(two))!.state === 'refused')
  assert.equal(w.github.repo('platform-deployments').pulls.at(-1)!.state, 'closed')
  assert.equal((await program.pave.records.entries(two)).at(-1)!.data.text, 'A newer build came while you asked. Ask again once it runs in staging')
})

test('03:12: Chloe, on call, goes back alone, while GitHub and the approval machine are down', async t => {
  const { w, program, first } = await second(t), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await w.until('the request', () => /v1.1.0 to production/.test(w.github.repo('platform-deployments').pulls.at(-1)!.title))
  await sofia(w, program, record)
  await w.until('Git names it', () => production(w).version === 'v1.1.0')
  w.deploy(); w.kube.healthy('refunds', 'production')
  await w.until('Latest', async () => (await program.pave.records.row(record))!.state === 'done')
  assert.equal((await w.call(program, 'ravi-shah', 'POST', '/v1/apps/refunds/rollback', { reason: 'INC-209' })).status, 403)
  const back0 = (key: string, minutesAgo: number, body: object = { reason: 'INC-209' }) => w.call(program, 'chloe-dubois', 'POST', '/v1/apps/refunds/rollback', body, { key, minutesAgo })
  assert.equal((await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/refunds/rollback?plan=yes', { reason: 'INC-209' }, { minutesAgo: 6 })).status, 200, 'a plan changes nothing')
  assert.deepEqual([(await back0('a-first-key', 0)).status, (await back0('a-first-key', 6)).body.again], [401, true], 'a second factor from before the ask is not enough')
  assert.equal((await back0('a-first-key', 0, { reason: 'INC-210' })).status, 409, 'the same key, and another ask')
  w.github.mood = 'off'
  const back = await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/refunds/rollback', { reason: 'INC-209' })
  assert.deepEqual([back.status, back.body.from, back.body.to], [202, 'v1.1.0', 'v1.0.0'], JSON.stringify(back.body))
  assert.deepEqual({ ...w.kube.order('refunds', 'production'), id: '' }, { id: '', do: 'rollback', by: 'chloe-dubois' })
  w.kube.state('refunds', 'production', state => ({ step: 'returned', share: 100, next: state.healthy[1], healthy: [state.healthy[1]!], held: true, asked: w.kube.order('refunds', 'production').id }))
  await w.until('the calls are back', async () => (await program.pave.records.entries(back.body.record)).some(entry => entry.what === 'calls-went-back'))
  w.github.mood = 'well'
  await w.until('it ends', async () => (await program.pave.records.row(back.body.record))!.state === 'done', () => w.approve())
  assert.deepEqual([production(w).version, production(w).image], ['v1.0.0', first.image])
  // Hours after the release had ended the tab still says what was taken back, when, and by whom. So does the record of that release, below its end.
  assert.deepEqual([(await program.pave.records.row(record))!.state, ...(await lines(program, record)).slice(-1)], ['done', `Chloe Dubois took it back to v1.0.0. Why stands in ${back.body.record}`])
  const [taken, good] = (await w.call(program, 'leila-haddad', 'GET', '/v1/apps/refunds/releases')).body.versions
  assert.deepEqual([taken.version, taken.share, taken.back.by, taken.back.record, taken.back.incident], ['v1.1.0', 0, 'Chloe Dubois', back.body.record, 'INC-209'])
  assert.deepEqual([good.version, good.word, good.share, good.back], ['v1.0.0', 'Latest', 100, undefined])
  // The one that was taken back was good after all. A number is used once and its build makes no second draft, so the answer names the way that works, before anybody waits for the half hour in staging.
  w.kube.healthy('refunds', 'staging', 12)
  const once = (await w.call(program, 'leila-haddad', 'POST', '/v1/releases?plan=yes', { app: 'refunds' })).body
  assert.deepEqual([once.message, once.fix], ['v1.1.0 went back, and a number is used only once.', `Merge the next change, the mend or any small one. Its build stands on top of v1.1.0 and gets a new number. Why it went back: pave why ${back.body.record}`])
  assert.deepEqual([page(w, 'v1.0.0').make_latest, page(w, 'v1.1.0').prerelease], ['true', true])
  assert.match(page(w, 'v1.1.0').body, new RegExp(`\\nWent back: \\d\\d:\\d\\d, ${back.body.record}$`))
  assert.doesNotMatch([...w.github.repos.values()].flatMap(repo => [...repo.commits.values()].map(c => c.message).concat(repo.pulls.map(p => p.body))).join('\n'), /INC-209/, 'the reason stays in the record')
})

test('03:12, and GitHub takes every question and never answers: Chloe goes back within seconds, and everybody reads how it stands', async t => {
  const { w, program, first } = await second(t, { long: 6_000, short: 600 }), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await w.until('the request', () => /v1.1.0 to production/.test(w.github.repo('platform-deployments').pulls.at(-1)!.title))
  await sofia(w, program, record)
  await w.until('Git names it', () => production(w).version === 'v1.1.0')
  w.deploy(); w.kube.healthy('refunds', 'production')
  await w.until('Latest', async () => (await program.pave.records.row(record))!.state === 'done')
  w.github.mood = 'hangs'
  const timed = async (who: string, method: string, path: string, body?: object) => { const began = Date.now(), said = await w.call(program, who, method, path, body); return { ...said, ms: Date.now() - began } }
  const plan = await timed('chloe-dubois', 'POST', '/v1/apps/refunds/rollback?plan=yes', { reason: 'INC-209' }), back = await timed('chloe-dubois', 'POST', '/v1/apps/refunds/rollback', { reason: 'INC-209' })
  assert.deepEqual([plan.status, back.status, back.body.from, back.body.to], [200, 202, 'v1.1.0', 'v1.0.0'], JSON.stringify([plan.body, back.body]))
  assert.deepEqual({ ...w.kube.order('refunds', 'production'), id: '' }, { id: '', do: 'rollback', by: 'chloe-dubois' })
  const pages = await Promise.all(['/v1/apps/refunds', '/v1/apps/refunds/releases', `/v1/records/${back.body.record}`].map(path => timed('chloe-dubois', 'GET', path)))
  assert.deepEqual(pages.map(one => [one.status, one.body.message]), [[200, undefined], [503, 'GitHub does not answer. It is not you.'], [200, undefined]], 'only the list of versions lies at GitHub alone')
  // One short wait at the start, and then nobody waits for each question again. Everything together has to end long before whoever asked gives up.
  assert.ok(plan.ms < 4_000 && [back, ...pages].every(one => one.ms < 6_000), `nobody waits for a silent GitHub again and again: ${[plan, back, ...pages].map(one => one.ms).join(', ')} ms`)
  w.kube.state('refunds', 'production', state => ({ step: 'returned', share: 100, next: state.healthy[1], healthy: [state.healthy[1]!], held: true, asked: w.kube.order('refunds', 'production').id }))
  w.github.mood = 'well'
  await w.until('it ends', async () => (await program.pave.records.row(back.body.record))!.state === 'done', () => w.approve())
  assert.deepEqual([production(w).version, production(w).image], ['v1.0.0', first.image])
})

test('The emergency key took an app back while Pave was off: Pave puts Git right, and a record says who did it', async t => {
  const { w, program, first } = await second(t), { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await w.until('the request', () => /v1.1.0 to production/.test(w.github.repo('platform-deployments').pulls.at(-1)!.title))
  await sofia(w, program, record)
  await w.until('Git names it', () => production(w).version === 'v1.1.0')
  w.deploy()
  w.kube.state('refunds', 'production', (_, wish) => ({ step: 'ten', share: 10, next: wish }))
  await new Promise(done => setTimeout(done, 150))
  const key = new Date(Date.now()).toISOString()
  w.kube.state('refunds', 'production', { step: 'latest', share: 0, next: null, held: true, key }, 'every call went to v1.0.0 by hand (chloe-dubois)')
  await w.until('Git names the old one', () => production(w).version === 'v1.0.0', () => w.approve())
  const rows = async () => (await program.pave.records.sql`select record, person, state, reason from records where ask = 'rollback'`).map(row => ({ ...row }))
  await w.until('both end', async () => (await rows())[0]!.state === 'done' && (await program.pave.records.row(record))!.state === 'gone-back', () => w.approve())
  const [back] = await rows()
  assert.deepEqual([back!.person, back!.reason, production(w).image], ['chloe-dubois', 'The emergency key was used', first.image])
  assert.equal((await lines(program, record)).at(-1), `Chloe Dubois took it back to v1.0.0. Why stands in ${back!.record}`)
  assert.match(page(w, 'v1.1.0').body, new RegExp(`\\nWent back: \\d\\d:\\d\\d, ${back!.record}$`))
  await new Promise(done => setTimeout(done, 300))
  assert.equal((await rows()).length, 1, 'one record for one use')
})

/** v1.1.0 has ten of 100 calls, and Pave has written that down. */
async function atTen(t: TestContext) {
  const s = await second(t), { w, program } = s, { body: { record } } = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  await w.until('the request', () => /v1.1.0 to production/.test(w.github.repo('platform-deployments').pulls.at(-1)!.title))
  await sofia(w, program, record)
  await w.until('Git names it', () => production(w).version === 'v1.1.0')
  w.deploy(); w.kube.state('refunds', 'production', (_, wish) => ({ step: 'ten', share: 10, next: wish }))
  await w.until('Pave knows it', async () => (await program.pave.records.entries(record)).some(entry => entry.what === 'calls' && entry.data.step === 'ten'))
  return { ...s, record: record as string, state: async () => (await program.pave.records.row(record))!.state }
}

test('Chloe takes v1.1.0 back in the middle of its release: the record of that release says who did it, and where the reason stands', async t => {
  const { w, program, record, state } = await atTen(t), back = await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/refunds/rollback', { reason: 'INC-209' })
  assert.equal(back.status, 202, JSON.stringify(back.body))
  w.kube.state('refunds', 'production', { step: 'back', share: 0, held: true, asked: w.kube.order('refunds', 'production').id }, 'every call goes back to v1.0.0, because a person asked for it (v1.1.0)')
  await w.until('both end', async () => await state() === 'gone-back' && (await program.pave.records.row(back.body.record))!.state === 'done', () => w.approve())
  assert.deepEqual((await lines(program, record)).slice(-2), ['no call goes to v1.1.0 any more', `Chloe Dubois took it back to v1.0.0. Why stands in ${back.body.record}`])
})

test('GitHub falls silent in the moment when it names the old version again: the record of the release still ends, and the next version can go out', async t => {
  const { w, program, record, state } = await atTen(t)
  w.github.changed = (method, path) => { if (method === 'PUT' && /\/merge$/.test(path) && /Go back/.test(w.github.repo('platform-deployments').pulls.at(-1)!.title)) w.github.mood = 'off'; return false }
  w.kube.state('refunds', 'production', { step: 'back', share: 0, held: true, next: null }, 'every call goes back to v1.0.0, because api failed 6 of 150 calls (v1.1.0)')
  await w.until('it is merged', () => production(w).version === 'v1.0.0', () => w.approve())
  // Meanwhile Flux brings the file, and the release controller sees that Git names what runs.
  w.deploy(); w.kube.state('refunds', 'production', { step: 'latest', held: false, refused: [] })
  w.github.mood = 'well'
  await w.until('it ends', async () => await state() !== 'open')
  assert.equal(await state(), 'gone-back')
  assert.match(page(w, 'v1.1.0').body, /Went back/, 'the page of v1.1.0 says it too')
  const back = await w.call(program, 'chloe-dubois', 'POST', '/v1/apps/refunds/rollback', { reason: 'INC-209' })
  assert.deepEqual([back.status, back.body.record, back.body.message.split('. ')[0]], [409, record, `refunds is back at v1.0.0 already: ${record}`], 'whoever is called and types the way back reads that it has happened')
})

test('Two owners bring in v1.1.1 by hand while Pave is off, in the middle of a release: its record ends when Pave is back', async t => {
  const { w, program, state } = await atTen(t), image = `sha256:${'7'.repeat(64)}`
  await program.stop()
  const map = w.kube.maps.get('pave-release-refunds-production')!, wish = JSON.parse(map.data.wish!), next = { ...wish.release, id: 'by-hand-1', version: 'v1.1.1', image, record: 'none' }
  map.data.wish = JSON.stringify({ ...wish, release: next })
  w.kube.state('refunds', 'production', old => ({ main: next, next: null, step: 'latest', held: false, share: 0, healthy: [next, old.main!] }), 'v1.1.1 came in while Pave was down, and is healthy. It gets every call')
  const again = await w.start(), [row] = await again.pave.records.sql<{ record: string }[]>`select record from records where ask = 'release' and state = 'open'`
  await w.until('it ends', async () => (await again.pave.records.row(row!.record))!.state !== 'open', () => w.approve())
  void state
})

test('A first version never comes up in production: its team reads where to look, and the next version takes its place', async t => {
  const { w, program, turn } = await ready(t), one = (await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).body.record as string, row = async (record: string) => (await program.pave.records.row(record))!.state
  await sofia(w, program, one)
  await w.until('Git names it', () => production(w), () => w.approve())
  w.deploy(); w.kube.state('refunds', 'production', (_, wish) => ({ main: wish, step: 'closed', open: false, ill: new Date(Date.now() - 11 * 60_000).toISOString() }), 'v1.0.0 starts, and nobody can call it yet')
  await w.until('it says so', async () => /^v1\.0\.0 does not come up in production\. Its lines: pave app logs refunds --env production/.test((await program.pave.steps.waitsFor(one))?.for ?? ''))
  assert.equal((await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).body.record, one, 'nothing newer is there yet')

  w.github.commit('product-api-refunds', { 'src/main.ts': 'mended' }, 'Start without the key'); w.build('refunds', 'v1.0.1')
  await w.until('v1.0.1 is in staging', async () => Number((await program.pave.records.sql`select count(*) as n from records where ask = 'image' and state = 'done'`)[0]!.n) === 2, turn)
  assert.deepEqual([(await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).status, await row(one)], [422, 'open'], 'while the newer one may not go yet, nothing ends')
  w.kube.healthy('refunds', 'staging', 31)
  const next = await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })
  assert.deepEqual([next.status, next.body.usually, await row(one)], [202, '15 minutes after the yes', 'taken-back'], JSON.stringify(next.body))
  assert.equal((await program.pave.records.entries(one)).at(-1)!.data.text, 'v1.0.0 never came up in production, and no customer had it. v1.0.1 takes its place')
  await sofia(w, program, next.body.record)
  await w.until('Git names v1.0.1', () => production(w).version === 'v1.0.1', () => w.approve())
  w.deploy(); w.kube.healthy('refunds', 'production')
  await w.until('v1.0.1 is Latest', async () => await row(next.body.record) === 'done')
})

test('Whoever looks at the next version reads when it may go live, and how', async t => {
  const { w, program } = await ready(t), says = async () => (await w.call(program, 'leila-haddad', 'GET', '/v1/apps/refunds/releases')).body.next.says as string
  assert.equal(await says(), 'Healthy in staging for 31 minutes. Put it live: pave release promote refunds')
  w.kube.healthy('refunds', 'staging', 12)
  const [, hour, minute] = /^Healthy in staging for 12 minutes\. It can go live from (\d\d):(\d\d) on$/.exec(await says()) ?? [], from = new Date(Date.now() + 18 * 60_000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
  assert.equal(`${hour}:${minute}`, from)
  w.kube.healthy('refunds', 'staging', 1)
  assert.match(await says(), /^Healthy in staging for 1 minute\. It can go live from \d\d:\d\d on$/)
  w.kube.healthy('refunds', 'staging', 200)
  assert.equal(await says(), 'Healthy in staging for 3 hours. Put it live: pave release promote refunds')
})

test('Too few call the new version for a whole day: each approver hears it once, with both ways out', async t => {
  const { w, program, state } = await atTen(t), pull = w.github.repo('platform-deployments').pulls.at(-1)!, told = () => w.github.repo('platform-deployments').issues.find(one => one.number === pull.number)!.comments.filter(one => /waits for an approver/.test(one.body))
  w.kube.state('refunds', 'production', {}, 'v1.1.0 waits for calls: it got 40 of the 200 that a step needs')
  await new Promise(done => setTimeout(done, 1500))
  assert.equal(told().length, 0, 'not before a day went by')
  w.kube.state('refunds', 'production', {}, 'v1.1.0 got fewer than 200 calls in a day. An approver has to say whether it goes on')
  await w.until('the comment', () => told().length > 0)
  assert.match(told()[0]!.body, /\*\*refunds v1\.1\.0 waits for an approver\*\*[^]*got fewer than 200 calls in a day[^]*v1\.0\.0 and v1\.1\.0 in production, side by side[^]*pave release promote refunds --few-calls[^]*pave release rollback refunds[^]*Sofia Marques[^]*Yuki Tanaka/)
  await new Promise(done => setTimeout(done, 1500))
  assert.deepEqual([told().length, await state()], [1, 'open'], 'once, and the release waits on')
})

test('An approver who asked for a release may say yes to it, and nobody else may to their own ask', async t => {
  const { w, program } = await ready(t), ask = async (who: string) => (await w.call(program, who, 'POST', '/v1/releases', { app: 'refunds' })).body.record as string, yes = (who: string, record: string) => w.call(program, who, 'POST', `/v1/records/${record}/yes`)
  const fromLead = await ask('sofia-marques'), said = await yes('sofia-marques', fromLead)
  assert.deepEqual([said.status, said.body.page], [200, `http://approve.pavedroads.localhost:7080/requests/${fromLead}`])
  await w.call(program, 'sofia-marques', 'POST', `/v1/records/${fromLead}/take-back`)
  await w.until('it is taken back', async () => (await program.pave.records.row(fromLead))!.state === 'taken-back')
  const engineers = await ask('leila-haddad'), no = await yes('leila-haddad', engineers)
  assert.deepEqual([no.status, no.body.message], [403, 'You asked for this. Somebody else has to agree.'])
})

test('Whoever asks for a release reads how much of the error budget is left', async t => {
  const { w, program } = await second(t), month = new Map([['api', { all: 100_000, failed: 18 }]])
  assert.equal((await w.call(program, 'leila-haddad', 'POST', '/v1/releases?plan=yes', { app: 'refunds' })).body.would.some((line: string) => /error budget/.test(line)), false, 'nobody counted yet, so nobody says a number')
  ;(program.pave as any).figures = { of: async () => ({ at: Date.now(), month, runs: new Map(), slowest: new Map(), halves: [], first: new Map(), ready: new Map() }) }
  const plan = (await w.call(program, 'leila-haddad', 'POST', '/v1/releases?plan=yes', { app: 'refunds' })).body.would, said = (await w.call(program, 'leila-haddad', 'POST', '/v1/releases', { app: 'refunds' })).body
  assert.deepEqual([plan.at(-1), said.changes.at(-1)], ['error budget 82% left', 'error budget 82% left'])
})
