import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { open } from '../seal.ts'
import { platform } from './help.ts'

/** A letterbox of one place: the command knows its public half, the test holds the private one. */
function letterbox(write: (path: string, text: string) => void, place: string): string {
  const { publicKey, privateKey } = generateKeyPairSync('x25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
  write(`.letters/${place}.pub`, publicKey)
  return privateKey
}

test('Leila sets a key for staging', async t => {
  const { it, pave, write, folder } = await platform(t)
  const key = letterbox(write, 'staging'), value = 'the value of the card processor'
  await pave('login')
  const ran = await pave('secret set refunds/CARD_PROCESSOR_KEY --env staging --wait', { input: `${value}\n` })
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /staging has CARD_PROCESSOR_KEY\. refunds\/api gets it at its next start\.$/)
  const { sealed, ...place } = it.asked.find(a => a.method === 'POST')!.body
  assert.deepEqual(place, { app: 'refunds', component: 'api', name: 'CARD_PROCESSOR_KEY', environment: 'staging' })
  assert.equal(open(sealed, key, { ...place }), value, 'the letterbox reads what Leila typed')
  assert.throws(() => open(sealed, key, { ...place, environment: 'production' }), 'and no other place does')
  const everything = [ran.out, ran.err, JSON.stringify(it.asked), ...readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(name => statSync(join(folder, name)).isFile()).map(name => readFileSync(join(folder, name), 'utf8'))].join('\n')
  assert.ok(!everything.includes(value), 'the value is nowhere to be seen')
})

// refunds has the key of the card processor in two components. With only one of them set, the first signed answer got 401.
test('Two components name the same key: after the first one Leila reads that the other one still needs it', async t => {
  const { it, pave, write } = await platform(t)
  letterbox(write, 'staging')
  await pave('login')
  const both = (places: object) => { it.says['GET /v1/secrets'] = () => ({ status: 200, body: { secrets: [{ component: 'api', name: 'CARD_PROCESSOR_KEY', places: {} }, { component: 'sender', name: 'CARD_PROCESSOR_KEY', places }] } }) }
  both({ production: '2026-12-25T05:41:00Z' })
  const ran = await pave('secret set refunds/CARD_PROCESSOR_KEY --env staging --component api --wait', { input: 'a made-up value\n' })
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /refunds\/api gets it at its next start\.\nsender names CARD_PROCESSOR_KEY too, and has no value for it in staging yet\. Is it the same key\? Then give it there as well:\n {2}pave secret set refunds\/CARD_PROCESSOR_KEY --env staging --component sender < key\.pem$/)
  both({ staging: '2026-12-25T05:41:00Z' })
  assert.match((await pave('secret set refunds/CARD_PROCESSOR_KEY --env staging --component api', { input: 'a made-up value\n' })).out, /sender names CARD_PROCESSOR_KEY too, and keeps the value that it has\. Is it the same key\?/)
})

test('A name app.yaml does not know', async t => {
  const { it, pave, write } = await platform(t)
  letterbox(write, 'staging')
  await pave('login')
  for (const typed of ['CARD_KEY', 'CARD_PROCESOR_KEY', 'card_processor_key']) {
    const ran = await pave(`secret set refunds/${typed} --env staging`, { input: 'x' })
    assert.deepEqual([ran.exit, ran.err], [3, `refunds has no secret called ${typed}. Did you mean CARD_PROCESSOR_KEY?`])
  }
  assert.ok(it.asked.every(a => a.method === 'GET'), 'nothing was sent')
})

test('Without the key of a place nothing is sealed', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const ran = await pave('secret set refunds/BANK_KEY --env production', { input: 'x' })
  assert.equal(ran.exit, 9)
  assert.match(ran.err, /has no key for production yet/)
  assert.ok(it.asked.every(a => a.method === 'GET'))
})

test('A copied file is the same as its source', () => {
  const here = join(import.meta.dirname, '..')
  for (const line of readFileSync(join(here, 'COPIES'), 'utf8').split('\n').filter(line => line && !line.startsWith('#'))) {
    const [file, , commit, sum] = line.split(' | ')
    assert.ok(existsSync(join(here, file)), file)
    assert.match(commit, /^[0-9a-f]{40}$/)
    assert.equal(createHash('sha256').update(readFileSync(join(here, file))).digest('hex'), sum, `${file} was changed here. Change the source, then copy it again.`)
  }
})
