import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { parse } from 'yaml'
import { appFile } from './company.ts'
import { world } from './world.ts'

const NIGHT = '  night:\n    type: job\n    schedule: "0 2 * * *"\n', permit = { mediaType: 'application/vnd.dev.sigstore.bundle.v0.3+json', dsseEnvelope: { payload: 'e30=' } }
async function scene(t: TestContext) {
  const w = await world(t), file = appFile()
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': file })
  for (const environment of ['staging', 'production']) { w.kube.wish({ apiVersion: 'pavedroads.dev/v1', kind: 'Cell', app: 'refunds', environment, version: 'v1.4.0', image: `sha256:${'a'.repeat(64)}`, record: 'R-1', components: { ...parse(file).components, ...parse(`x:\n${NIGHT}`).x } } as any); w.kube.healthy('refunds', environment) }
  const program = await w.start(), as = (who: string) => ({
    ask: (body: object = {}, plan = '') => w.call(program, who, 'POST', `/v1/access${plan}`, { app: 'refunds', reason: 'INC-209, stuck refunds', ...body }),
    see: (record: string) => w.call(program, who, 'GET', `/v1/access/${record}`), type: (record: string, word: string, key?: string) => w.call(program, who, 'POST', `/v1/access/${record}/words`, { word }, key ? { key } : {}),
  })
  const door = (cluster = 'production') => ({ looks: async () => (await w.call(program, `look-door-${cluster}`, 'GET', '/v1/looks')).body, say: (record: string, body: object) => w.call(program, `look-door-${cluster}`, 'POST', `/v1/looks/${record}`, body) })
  const answer = (record: string, more: object = {}) => w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record, answer: 'yes', by: ['sofia-marques'], permit, ...more })
  const read = async (record: string) => (await w.call(program, 'leila-haddad', 'GET', `/v1/records/${record}`)).body, minutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString()
  /** An open look of Yuki in production. */
  const open = async (until = minutes(60)): Promise<string> => { const { body: { record } } = await as('yuki-tanaka').ask(); await answer(record); await w.until('the look', async () => (await door().looks()).length); await door().say(record, { open: true, until }); return record }
  return { w, program, as, door, answer, read, minutes, open }
}

test('Yuki looks for stuck refunds', async t => {
  const { w, program, as, door, answer, read, minutes } = await scene(t), yuki = as('yuki-tanaka')
  const would = (await yuki.ask({}, '?plan=yes')).body.would
  assert.deepEqual(would.slice(0, 3), ['a tool beside refunds in production for 60 minutes', 'every word goes into the record', 'needs a yes from Sofia, Leila or Owen, or from somebody in Settlement']); assert.match(would[3], /its password stays as it is/)
  const said = await yuki.ask(), { record } = said.body
  assert.deepEqual([said.status, said.body.waitsFor, said.body.page], [202, 'a yes from Sofia, Leila or Owen, or from somebody in Settlement', `http://approve.pavedroads.localhost:7080/requests/${record}`], JSON.stringify(said.body))
  const [ask] = (await w.call(program, 'pave-approval', 'GET', '/v1/approval/asks')).body
  assert.deepEqual(ask, { record, kind: 'look', app: 'refunds', team: 'checkout', person: 'yuki-tanaka', text: 'Yuki Tanaka asks to look into refunds in production for 60 minutes: INC-209, stuck refunds', environment: 'production', minutes: 60 })
  assert.deepEqual(await door().looks(), [], 'nothing opens before the yes')
  assert.deepEqual([(await yuki.type(record, 'health')).status, (await yuki.see(record)).body.state], [409, 'waits'])

  await answer(record)
  await w.until('the look', async () => (await door().looks()).length)
  assert.deepEqual(await door().looks(), [{ record, app: 'refunds', environment: 'production', component: 'api', person: 'yuki-tanaka', permit, words: [] }])
  const until = minutes(60)
  await door().say(record, { open: true, until }); await door().say(record, { open: true, until })
  assert.deepEqual([(await yuki.see(record)).body.state, (await yuki.see(record)).body.until], ['open', until])
  assert.deepEqual((await yuki.type(record, 'health', 'the-same-key')).body, { record, number: 1 }); assert.equal((await yuki.type(record, 'health', 'the-same-key')).body.number, 1)
  assert.deepEqual((await door().looks())[0].words, [{ number: 1, word: 'health' }])
  await door().say(record, { number: 1, lines: ['/health says 200 after 3 ms'] })
  assert.deepEqual([(await door().looks())[0].words, (await yuki.see(record)).body.words], [[], [{ number: 1, word: 'health', lines: ['/health says 200 after 3 ms'] }]])
  await yuki.type(record, 'connections')
  assert.deepEqual((await yuki.see(record)).body.words, [{ number: 1, word: 'health' }, { number: 2, word: 'connections' }], 'what was read is gone')

  await door().say(record, { over: 'end' })
  await w.until('it ends', async () => (await program.pave.records.row(record))!.state === 'done')
  const { agreed, reason, entries } = await read(record)
  assert.deepEqual([agreed[0].person, reason], ['sofia-marques', 'INC-209, stuck refunds'])
  assert.deepEqual(entries.map((e: any) => [e.who, e.what, e.data.word]).filter(([, what]: any) => what !== 'done'), [['yuki-tanaka', 'asked', undefined], ['sofia-marques', 'agreed', undefined], ['look-door', 'opened', undefined], ['yuki-tanaka', 'typed', 'health'], ['yuki-tanaka', 'typed', 'connections'], ['look-door', 'closed', undefined]], 'every word, and who typed it')
  assert.match(entries.find((e: any) => e.what === 'closed').data.says, /^The look is over: it was ended\. The tool shows no password .* so its password stays as it is$/)
  assert.doesNotMatch(JSON.stringify(entries), /says 200/, 'what somebody saw stands in no record')
  assert.equal((await program.pave.records.sql`select 1 from look_words`).length, 0)
  assert.deepEqual([(await yuki.see(record)).body.state, (await yuki.type(record, 'health')).status, await door().looks()], ['over', 409, []])
})

test('The approval machine sends one yes several times at the same moment, and the record says it once', async t => {
  const { as, answer, read } = await scene(t), { body: { record } } = await as('yuki-tanaka').ask()
  const heard = await Promise.all(Array.from({ length: 5 }, () => answer(record)))
  assert.deepEqual(heard.map(one => one.status), [200, 200, 200, 200, 200])
  const { agreed, entries } = await read(record)
  assert.deepEqual([agreed.length, entries.filter((entry: any) => entry.what === 'agreed').length], [1, 1])
})

test('Who may agree to a look finds it on their page, and an open look says only until when', async t => {
  const { w, program, as, door, answer, minutes } = await scene(t), { body: { record } } = await as('yuki-tanaka').ask({ minutes: 20 })
  const waits = async (who: string) => (await w.call(program, who, 'GET', '/v1/waiting')).body.waits.filter((one: any) => one.record === record).map((one: any) => one.what)
  assert.deepEqual(await Promise.all(['leila-haddad', 'sofia-marques', 'yuki-tanaka', 'ben-whitfield', 'marta-nowak'].map(waits)), [['Yuki Tanaka asks to look into refunds in production for 20 minutes'], ['Yuki Tanaka asks to look into refunds in production for 20 minutes'], [], [], []])
  const open = async () => (await w.call(program, 'leila-haddad', 'GET', '/v1/apps/refunds')).body.open.map((one: any) => [one.waitsFor, one.usually])
  assert.deepEqual(await open(), [['a yes from Sofia, Leila or Owen, or from somebody in Settlement', 'as long as the yes takes']])
  await answer(record)
  await w.until('the look', async () => (await door().looks()).length); await door().say(record, { open: true, until: minutes(20) })
  await w.until('the page', async () => /^the end of the look at /.test((await open())[0][0]))
  assert.deepEqual([(await open())[0][1], await waits('leila-haddad')], ['5 to 60 minutes', []])
})

test('In a team of one, somebody of the buddy team agrees, and is asked', async t => {
  const { w, program } = await scene(t), file = appFile('merchant-app', 'merchants', '')
  w.github.commit('company-org', {
    'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-web-merchant-app: merchants\n`,
    'teams/merchants.yaml': 'apiVersion: pavedroads.dev/v1\nkind: Team\nname: merchants\npurpose: Helps businesses start\nlead: ines-carvalho\nbuddy: checkout\nbudget: £400 a month\ninvented: true\nmembers: {ines-carvalho: approver}\n',
  })
  w.github.addRepo('product-web-merchant-app', { 'app.yaml': file })
  w.kube.wish({ apiVersion: 'pavedroads.dev/v1', kind: 'Cell', app: 'merchant-app', environment: 'production', version: 'v1.0.0', image: `sha256:${'b'.repeat(64)}`, record: 'R-2', components: parse(file).components } as any); w.kube.healthy('merchant-app', 'production')
  const said = await w.call(program, 'ines-carvalho', 'POST', '/v1/access', { app: 'merchant-app', reason: 'INC-210, no page opens' })
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'a yes from Sofia, Yuki, Leila or Owen of Checkout'], JSON.stringify(said.body))
  const sees = async (who: string) => (await w.call(program, who, 'GET', '/v1/waiting')).body.waits.some((one: any) => one.record === said.body.record)
  assert.deepEqual(await Promise.all(['sofia-marques', 'leila-haddad', 'ben-whitfield', 'marta-nowak', 'ines-carvalho'].map(sees)), [true, true, false, false, false])
})

test("After Yuki's hour: the look is over, also when nobody says so", async t => {
  const { w, program, as, door, read, minutes, open } = await scene(t), record = await open(minutes(0.005)), yuki = as('yuki-tanaka')
  await new Promise(done => setTimeout(done, 350))
  assert.deepEqual([(await yuki.see(record)).body.state, (await yuki.type(record, 'health')).body.message], ['over', 'The look is over. Ask once more: pave access request refunds --env production.'])
  await door().say(record, { over: 'time' })
  await w.until('it ends', async () => (await program.pave.records.row(record))!.state === 'done')
  assert.match((await read(record)).entries.find((e: any) => e.what === 'closed').data.says, /^The look is over: its time has come/)
  const next = await open(minutes(60)); await program.pave.records.sql`update looks set until = ${new Date(Date.now() - 120_000)} where record = ${next}`
  await program.pave.steps.go(next, true)
  assert.equal((await program.pave.records.row(next))!.state, 'done', 'the door never came back, and the tool has a clock of its own')
})

test('02:40, and the approval machine is down', async t => {
  const { w, program, as } = await scene(t)
  await w.call(program, 'pave-approval', 'GET', '/v1/approval/asks')
  assert.equal((await as('yuki-tanaka').ask({}, '?plan=yes')).status, 200)
  program.pave.good.set('approval', Date.now() - 200_000)
  const { status, body } = await as('yuki-tanaka').ask()
  assert.deepEqual([status, body.message], [503, 'The approval machine does not answer. Platform is on it. Going back still works: pave release rollback refunds.'])
  assert.equal((await program.pave.records.sql`select 1 from records where ask = 'access'`).length, 0)
})

test('Pave has just started, and the approval machine is down: after three minutes nobody is asked in vain', async t => {
  const { program, as } = await scene(t)
  assert.equal((await as('yuki-tanaka').ask({}, '?plan=yes')).status, 200, 'it had no time to come yet')
  program.pave.began = Date.now() - 200_000
  const { status, body } = await as('yuki-tanaka').ask()
  assert.deepEqual([status, body.message], [503, 'The approval machine does not answer. Platform is on it. Going back still works: pave release rollback refunds.'])
})

test('In staging a look opens at once, and leaves its record', async t => {
  const { w, as, door, answer, read, minutes } = await scene(t), said = await as('leila-haddad').ask({ environment: 'staging', minutes: 5 }), { record } = said.body
  assert.deepEqual([said.status, said.body.waitsFor, said.body.usually], [202, 'the permit of the approval machine', 'half a minute'])
  await answer(record, { by: [] })
  await w.until('the look', async () => (await door('nonprod').looks()).length)
  assert.deepEqual(await door('production').looks(), [], 'the door of production sees nothing of it')
  assert.equal((await door('production').say(record, { open: true, until: minutes(5) })).status, 404)
  await door('nonprod').say(record, { open: true, until: minutes(5) })
  const { agreed, entries } = await read(record)
  assert.deepEqual([agreed, entries[1].who, entries[1].data.says], [[], 'pave-approval', 'nobody else has to agree here'])
})

test('Who may not look, and where there is nothing to see', async t => {
  const { w, program, as, door, open } = await scene(t), says = async (who: string, body: object = {}) => { const { status, body: { message } } = await as(who).ask(body, '?plan=yes'); return [status, message] }
  assert.deepEqual(await says('ravi-shah'), [403, 'A look inside refunds belongs to Checkout. An engineer or an approver of that team can do it, or whoever is on call.'])
  assert.equal((await says('ben-whitfield'))[0], 403, 'a role in the product, not in the code')
  assert.equal((await says('chloe-dubois'))[0], 200, 'Chloe is on call this week')
  assert.deepEqual(await says('leila-haddad', { minutes: 61 }), [400, 'minutes: 60 at most.'])
  assert.equal((await says('leila-haddad', { reason: undefined }))[0], 400)
  assert.equal((await says('leila-haddad', { environment: 'development' }))[0], 404)
  assert.deepEqual(await says('leila-haddad', { component: 'night' }), [400, 'refunds/night runs only at its times, so there is nothing to look into. Its lines: pave app logs refunds.'])
  for (const who of ['letterbox-production', 'leila-haddad', 'pave-approval']) assert.equal((await w.call(program, who, 'GET', '/v1/looks')).status, 403, who)

  const record = await open(), second = await as('leila-haddad').ask()
  assert.equal(second.status, 409); assert.match(second.body.message, /^Yuki Tanaka looks into refunds in production until \d\d:\d\d\. One look at a time\.$/)
  assert.equal((await as('yuki-tanaka').ask({ minutes: 30 })).body.record, record, 'whoever asks again gets into the look they have')
  for (const who of ['sofia-marques', 'leila-haddad']) assert.deepEqual([(await as(who).see(record)).status, (await as(who).type(record, 'settings')).status], [403, 403], who)
  assert.equal((await door().looks())[0].words.length, 0)
})

test('Only the words of the tool go in, and only plain lines come out', async t => {
  const { as, door, read, open } = await scene(t), record = await open(), yuki = as('yuki-tanaka')
  const typo = await yuki.type(record, 'setings'), other = await yuki.type(record, 'cat /proc/1/environ')
  assert.deepEqual([typo.status, typo.body.message, other.status], [400, 'word: setings does not exist. Did you mean settings?', 400])
  await yuki.type(record, 'settings')
  assert.equal((await door().say(record, { number: 1, lines: ['A = \x1b[2J'] })).status, 400)
  await door().say(record, { number: 1, lines: ['WINDOW = 120', 'NOTE = 4242 4242 4242 4242', 'WHO = somebody@shop.example', 'X = sk_live_abcdefgh12345678'] })
  assert.deepEqual((await yuki.see(record)).body.words[0].lines, ['WINDOW = 120', ...Array(3).fill('(hidden: it looks like something private)')])
  assert.deepEqual((await read(record)).entries.filter((e: any) => e.what === 'typed').length, 1)
})

test('No yes, no permit, and a door that refuses: there is no look', async t => {
  const { w, program, as, door, answer } = await scene(t), yuki = as('yuki-tanaka'), state = async (record: string) => (await program.pave.records.row(record))!.state
  const one = (await yuki.ask()).body.record
  await w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record: one, answer: 'no', by: ['sofia-marques'], reason: 'Look into staging first' })
  await w.until('it ends', async () => await state(one) === 'refused'); assert.match((await yuki.see(one)).body.says, /Sofia Marques said no/)
  const two = (await yuki.ask()).body.record
  await answer(two, { permit: undefined }); await w.until('it ends', async () => await state(two) === 'failed')
  assert.match((await yuki.see(two)).body.says, /The yes came without a permit/); assert.deepEqual(await door().looks(), [])
  const three = (await yuki.ask()).body.record
  await answer(three); await w.until('the look', async () => (await door().looks()).length)
  await door().say(three, { refused: 'This yes was given for another look. Ask once more: pave access request refunds --env production' })
  assert.deepEqual([await state(three), (await yuki.see(three)).body.says], ['refused', 'This yes was given for another look. Ask once more: pave access request refunds --env production'])
  assert.equal((await yuki.ask()).status, 202, 'the place is free again')
})
