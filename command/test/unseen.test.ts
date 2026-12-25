// A value that nobody can see, at a real terminal: whatever goes wrong has to be said, because nobody can look later.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { generateKeyPairSync } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { hidden, Unseen } from '../questions.ts'
import { open } from '../seal.ts'
import { platform, terminal } from './help.ts'

const place = { environment: 'staging', app: 'refunds', component: 'sender', name: 'BANK_KEY' }, asks = /you will not see it:/
const pem = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey.trimEnd()
/** As it comes in from a mouse: in pieces, and with the letter that Enter sends in place of each line end. */
const pasted = (text: string) => text.replaceAll('\n', '\r').match(/[^]{1,512}/g)!

async function letterbox(t: TestContext) {
  const { publicKey, privateKey } = generateKeyPairSync('x25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
  const it = await platform(t)
  it.write('.letters/staging.pub', publicKey)
  await it.pave('login')
  return { ...it, sent: () => it.it.asked.filter(ask => ask.method === 'POST').map(ask => open(ask.body.sealed, privateKey, place)) }
}

test('A pasted key of many lines goes in whole', { skip: !terminal && 'needs a terminal from `script`', timeout: 20_000 }, async t => {
  const { atTerminal, sent } = await letterbox(t)
  const { exit, screen } = await atTerminal('secret set refunds/BANK_KEY --env staging', [[asks, '\x1b[200~', ...pasted(`${pem}\n`), '\x1b[201~', '\r']])
  assert.equal(exit, 10, screen)
  assert.deepEqual(sent(), [pem])
  assert.match(screen, new RegExp(`Taken: 1,\\d{3} letters in ${pem.split('\n').length} lines\\.`))
  assert.ok(!screen.includes(pem.split('\n')[1]), 'nobody sees it')
})

test('A terminal that marks nothing: a key of many lines is refused whole, and none of it falls into the shell', { skip: !terminal && 'needs a terminal from `script`', timeout: 20_000 }, async t => {
  const { atTerminal, sent } = await letterbox(t)
  const { exit, screen } = await atTerminal('secret set refunds/BANK_KEY --env staging', [[asks, ...pasted(`${pem}\n`)]], { behind: 'timeout --foreground 1 cat' })
  assert.equal(exit, 3, screen)
  assert.match(screen, /This value has several lines, and only the first one fits here\. Nothing was changed\.\nGive it from its file: pave secret set refunds\/BANK_KEY --env staging < key\.pem\n/)
  assert.deepEqual(sent(), [])
  for (const line of pem.split('\n').slice(1)) assert.ok(!screen.includes(line), 'the rest came out behind the command')
})

test('The same on a slow line, where the second line of the key comes late', { skip: !terminal && 'needs a terminal from `script`', timeout: 20_000 }, async t => {
  const { atTerminal, sent } = await letterbox(t), [first, ...rest] = pasted(`${pem}\n`)
  const { exit, screen } = await atTerminal('secret set refunds/BANK_KEY --env staging', [[asks, `${first!.split('\r')[0]}\r`, ...Array(60).fill(''), first!.slice(first!.indexOf('\r') + 1), ...rest]], { behind: 'timeout --foreground 1 cat' })
  assert.deepEqual([exit, sent()], [3, []], screen)
  for (const line of pem.split('\n').slice(1)) assert.ok(!screen.includes(line), 'the rest came out behind the command')
})

test('The terminal shows nothing any more before it asks', async () => {
  const did: string[] = [], stdin: any = new EventEmitter(), own = Object.getOwnPropertyDescriptor(process, 'stdin')!, { write } = process.stdout
  Object.assign(stdin, { isTTY: true, setEncoding: () => stdin, resume: () => stdin, pause: () => stdin, setRawMode: (on: boolean) => { did.push(on ? 'unseen' : 'seen'); return stdin } })
  Object.defineProperty(process, 'stdin', { value: stdin, configurable: true })
  process.stdout.write = ((text: any, ...more: any[]) => /The value/.test(String(text)) ? did.push('asked') > 0 : write.call(process.stdout, text, ...more)) as typeof write
  try {
    const value = hidden('The value?', '')
    stdin.emit('data', 'abc\r')
    assert.equal(await value, 'abc')
  } finally { process.stdout.write = write; Object.defineProperty(process, 'stdin', own) }
  assert.deepEqual(did, ['unseen', 'asked', 'seen'])
})

test('An arrow key is no part of the value, and what was typed wrong can be taken back', { skip: !terminal && 'needs a terminal from `script`', timeout: 20_000 }, async t => {
  const { atTerminal, sent } = await letterbox(t)
  const { screen } = await atTerminal('secret set refunds/BANK_KEY --env staging', [[asks, 'wrong\x15', 'abcdeg\x7ff\x1b[D', '\r']])
  assert.deepEqual(sent(), ['abcdef'])
  assert.match(screen, /Taken: 6 letters\./)
})

test('Half a key is not taken, from a file either', async t => {
  const { pave, sent } = await letterbox(t)
  const ran = await pave('secret set refunds/BANK_KEY --env staging', { input: pem.slice(0, 700) })
  assert.deepEqual([ran.exit, ran.err], [3, 'This is only the beginning of a key: the line -----END is missing. Nothing was changed.\nGive it from its file: pave secret set refunds/BANK_KEY --env staging < key.pem'])
  assert.equal((await pave('secret set refunds/BANK_KEY --env staging', { input: `${pem}\n` })).exit, 10)
  assert.deepEqual(sent(), [pem])
})

test('Wherever the terminal cuts what it sends, the value stays the same', () => {
  const all = 'a\x1b[A\x1b[200~x\r\ny\t\x1b[3~z\x1b[201~\x1bOPb\x1b[1;5D\r'
  for (let cut = 0; cut <= all.length; cut++) {
    const unseen = new Unseen()
    unseen.take(all.slice(0, cut)); unseen.take(all.slice(cut))
    assert.deepEqual([unseen.value, unseen.behind], ['ax\ny\tzb', ''], `cut after ${cut}`)
  }
  // A slow line sends the second line of a key late. Whoever takes the first one for all of it lets the rest fall into the shell.
  const goesOn = (typed: string) => { const one = new Unseen(); one.take(typed); return one.goesOn }
  assert.deepEqual([`${pem.split('\n')[0]}\r`, '{\r', 'abc\rdef', 'abcdef\r', '{"a":1}\r'].map(goesOn), [true, true, true, false, false])
  const alone = new Unseen()
  for (const key of ['\x1b', 'a', 'b', '\r']) alone.take(key)
  assert.equal(alone.value, 'ab', 'the key Esc takes no letter with it')
})
