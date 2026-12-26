import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import postgres from 'postgres'
import { appFile } from './company.ts'
import { world, type World } from './world.ts'

const sealed = () => randomBytes(90).toString('base64url')
async function scene(t: TestContext) {
  const w = await world(t)
  w.github.commit('company-org', { 'repositories.yaml': `${w.github.file('company-org', 'repositories.yaml')}product-api-refunds: checkout\n` })
  w.github.addRepo('product-api-refunds', { 'app.yaml': appFile() })
  const program = await w.start(), set = (who: string, body: object) => w.call(program, who, 'POST', '/v1/secrets', { app: 'refunds', component: 'api', name: 'CARD_PROCESSOR_KEY', environment: 'staging', sealed: sealed(), ...body })
  const box = async (environment = 'staging') => (await w.call(program, `letterbox-${environment}`, 'GET', '/v1/letters')).body
  return { w, program, set, box }
}
/** Everything that Pave kept, as text. */
const kept = async (w: World) => { const sql = postgres(w.parts.database, { max: 1 }); try { return JSON.stringify(await Promise.all(['records', 'entries', 'steps', 'keys', 'seen', 'letters'].map(table => sql.unsafe(`select * from ${table}`)))) } finally { await sql.end() } }

test('Leila sets a key for staging: the letterbox gets it sealed, and nobody can read it again', async t => {
  const { w, program, set, box } = await scene(t), value = sealed(), said = await set('leila-haddad', { sealed: value })
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'the letterbox in staging'], JSON.stringify(said.body))
  assert.match(said.body.seal, /^[0-9a-f]{16}$/)
  assert.deepEqual(await box(), [{ record: said.body.record, app: 'refunds', component: 'api', name: 'CARD_PROCESSOR_KEY', sealed: value }])
  assert.deepEqual(await box('development'), [], 'another environment sees nothing')
  assert.equal((await w.call(program, 'letterbox-staging', 'POST', `/v1/letters/${said.body.record}`, { done: true })).status, 200)
  await w.until('it ends', async () => (await program.pave.records.row(said.body.record))!.state === 'done')
  assert.deepEqual(await box(), [])
  assert.equal((await kept(w)).includes(value), false, 'the sealed text is gone too')
  const list = (await w.call(program, 'leila-haddad', 'GET', '/v1/secrets?app=refunds')).body.secrets
  assert.deepEqual([list[0].component, list[0].name, Object.keys(list[0].places)], ['api', 'CARD_PROCESSOR_KEY', ['staging']])
})

test('A name app.yaml does not know, a value that is not sealed, somebody else, and nothing is kept', async t => {
  const { w, program, set } = await scene(t), says = async (who: string, body: object) => { const { status, body: { message } } = await set(who, body); return [status, message] }
  assert.deepEqual(await says('leila-haddad', { name: 'CARD_KEY' }), [400, 'refunds has no secret called CARD_KEY. Did you mean CARD_PROCESSOR_KEY?'])
  assert.deepEqual(await says('leila-haddad', { component: 'sender' }), [400, 'CARD_PROCESSOR_KEY belongs to api, not to sender.'])
  assert.match(String((await says('leila-haddad', { value: 'hunter2', sealed: undefined }))[1]), /Never send the value/)
  assert.match(String((await says('leila-haddad', { sealed: 'hunter2' }))[1]), /no sealed value/)
  assert.equal((await says('ravi-shah', {}))[0], 403)
  const plan = await w.call(program, 'leila-haddad', 'POST', '/v1/secrets?plan=yes', { app: 'refunds', component: 'api', name: 'CARD_PROCESSOR_KEY', environment: 'production' })
  assert.deepEqual([plan.status, plan.body.would], [200, ['api/CARD_PROCESSOR_KEY gets a new value in production', 'needs a yes from Sofia, Yuki or Owen, or from somebody in Settlement']], 'a plan needs no value')
  assert.equal((await w.call(program, 'leila-haddad', 'GET', '/v1/letters')).status, 403)
  assert.equal((await kept(w)).includes('hunter2'), false)
})

test('The approval machine is down: production takes no secret, staging does, and nothing is kept of what was refused', async t => {
  const { w, program, set } = await scene(t), value = sealed(), no = [503, 'The approval machine does not answer. Platform is on it. Going back still works: pave release rollback refunds.']
  await w.call(program, 'pave-approval', 'GET', '/v1/approval/asks')
  program.pave.good.set('approval', Date.now() - 200_000)
  const { status, body } = await set('leila-haddad', { environment: 'production', sealed: value })
  assert.deepEqual([status, body.message], no)
  assert.equal((await kept(w)).includes(value), false)
  assert.equal((await program.pave.records.sql`select 1 from records where ask = 'secret'`).length, 0, 'nobody waits for a yes that can\'t come')
  assert.equal((await set('leila-haddad', {})).status, 202, 'staging needs no yes')
  // A Pave that has just started has heard nobody yet. It waits three minutes before it says so.
  program.pave.good.delete('approval'); program.pave.began = Date.now()
  assert.equal((await set('leila-haddad', { environment: 'production' })).status, 202)
  program.pave.began = Date.now() - 200_000
  assert.deepEqual(await set('leila-haddad', { environment: 'production' }).then(said => [said.status, said.body.message]), no)
})

test('A new key for production: Owen sees the same number and agrees, and it travels with the permit', async t => {
  const { w, program, set, box } = await scene(t), said = await set('leila-haddad', { environment: 'production' })
  assert.deepEqual([said.status, said.body.waitsFor], [202, 'a yes from Sofia, Yuki or Owen, or from somebody in Settlement'], JSON.stringify(said.body))
  assert.deepEqual(await box('production'), [], 'nothing leaves before the yes')
  const [ask] = (await w.call(program, 'pave-approval', 'GET', '/v1/approval/asks')).body
  assert.deepEqual([ask.kind, ask.environment, ask.secret, ask.sealed.slice(7, 23)], ['secret', 'production', 'api/CARD_PROCESSOR_KEY', said.body.seal.replaceAll(' ', '')])
  assert.match(ask.text, new RegExp(`The number of the seal is ${said.body.seal}`))
  const permit = { mediaType: 'application/vnd.dev.sigstore.bundle.v0.3+json' }
  await w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record: ask.record, answer: 'yes', by: 'owen-price', permit })
  const [letter] = await w.until('the letter', async () => { const all = await box('production'); return all.length && all })
  assert.deepEqual(letter.permit, permit)
  await w.call(program, 'letterbox-production', 'POST', `/v1/letters/${ask.record}`, { done: true })
  await w.until('it ends', async () => (await program.pave.records.row(ask.record))!.state === 'done')
  const read = (await w.call(program, 'leila-haddad', 'GET', `/v1/records/${ask.record}`)).body
  assert.deepEqual([read.asked.person, read.agreed[0].person], ['leila-haddad', 'owen-price'], 'who set it and who agreed, never the value')
})

test('The letterbox refuses, or the second person says no: the sealed text goes, and the ask ends', async t => {
  const { w, program, set, box } = await scene(t), one = await set('leila-haddad', {})
  await w.call(program, 'letterbox-staging', 'POST', `/v1/letters/${one.body.record}`, { refused: 'The seal does not open' })
  const row = await program.pave.records.row(one.body.record)
  assert.equal(row!.state, 'refused')
  assert.deepEqual(await box(), [])
  const two = await set('leila-haddad', { environment: 'production' })
  await w.call(program, 'pave-approval', 'POST', '/v1/approval/answers', { record: two.body.record, answer: 'no', by: 'sofia-marques', reason: 'Another number' })
  await w.until('it ends', async () => (await program.pave.records.row(two.body.record))!.state === 'refused')
  assert.deepEqual([...await program.pave.records.sql`select sealed from letters where sealed is not null`], [], 'no sealed text of an ask that ended')
})
