import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { commands } from '../commands.ts'
import { helpOf } from './words.ts'
import { platform } from './help.ts'

test('A word from another tool', async t => {
  const { it, pave } = await platform(t)
  const ran = await pave('release deploy refunds')
  assert.deepEqual([ran.exit, ran.err], [3, 'deploy is not a word here. Did you mean promote?'])
  assert.equal(it.asked.length, 0, 'nothing was asked')
  for (const [typed, meant] of [['deploy refunds', 'pave release promote'], ['create app refunds', 'pave app create'], ['refunds status', 'pave app status'], ['aprove R-1', 'approve'], ['relase promote', 'release'], ['app delete fees', 'retire'], ['app statsu refunds', 'status']])
    assert.match((await pave(typed)).err, new RegExp(`Did you mean ${meant}\\?`), typed)
})

test('A word that nobody knows gets no wrong advice', async t => {
  const { pave } = await platform(t)
  for (const word of ['frobnicate', 'banana', 'database', 'cost', 'invoice', 'install']) {
    const ran = await pave(word)
    assert.deepEqual([ran.exit, ran.err], [3, `${word} is not a word here.\nSee what there is: pave --help`])
  }
  assert.equal((await pave('version')).out, (await pave('--version')).out)
})

test('Leila looks first', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const ran = await pave('app create refunds2 --type api --plan --purpose "Gives money back" --tier critical --data confidential')
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /^\+ repository pavedroads\/product-api-refunds2\n\+ owner checkout \(approvers: Sofia and Yuki\)$/m)
  assert.match(ran.out, /about £15 a month/)
  assert.match(ran.out, /Nothing was made\.$/)
  assert.deepEqual(it.asked.map(a => a.path), ['/v1/apps?plan=yes'])
})

test('The image registry is down', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['POST /v1/apps'] = () => ({ status: 503, body: { message: 'We could not reach the image registry.', incident: 'INC-212', done: ['repository', 'owner', 'pipeline'], notYet: ['the first version'], page: 'https://pavedroads.dev/no/our-turn/' } })
  const ran = await pave('app create meals --type api --purpose x --tier low --data internal')
  assert.equal(ran.exit, 9)
  assert.equal(ran.err, `We could not reach the image registry.
It is not you. Platform is on it: INC-212
Done: repository, owner, pipeline
Not yet: the first version
Run the same command again. It carries on.`)
  assert.equal(ran.page, 'https://pavedroads.github.io/company-handbook/no/our-turn/')
})

test('Every command has a line, an example that reads well, and its own help', async t => {
  const { pave } = await platform(t)
  for (const command of commands) {
    for (const example of command.example.split('\n')) assert.ok(helpOf(example), `${example} is not a command of ours`)
    assert.ok(command.says.length <= 62, `${command.words}: ${command.says}`)
  }
  const page = await pave('--help')
  assert.equal(page.exit, 0)
  for (const { words } of commands) assert.match(page.out, new RegExp(words.split(' ').at(-1)!), words)
  const one = await pave('app create --help')
  assert.match(one.out, /pave app create refunds --type api/)
  assert.match(one.out, /--plan/)
})

test('For scripts: the answer as it came, no colours, no questions', async t => {
  const { pave } = await platform(t)
  await pave('login')
  for (const typed of ['app status refunds --output json', 'app status refunds --json']) {
    const ran = await pave(typed, { more: { NO_COLOR: undefined, FORCE_COLOR: undefined } })
    assert.equal(JSON.parse(ran.out).cost.total, 38)
  }
  const no = await pave('app status refund --json')
  assert.deepEqual([no.exit, JSON.parse(no.out).message], [3, 'There is no app refund. pave app list shows them all.'])
  const asks = await pave('app create --type api')
  assert.deepEqual([asks.exit, asks.err.split('\n')[0]], [3, 'What is its name?'])
})

test('An answer that gets lost is asked for again, and nothing happens twice', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  let first = true
  it.says['POST /v1/apps/payouts/pause'] = () => first ? (first = false, { status: 502, body: '' }) : { status: 200, body: {} }
  const ran = await pave('app pause payouts/payout-file --reason "The bank asks us to wait"')
  assert.equal(ran.exit, 0, ran.err)
  const asked = it.asked.filter(a => a.method === 'POST')
  assert.equal(asked.length, 2)
  assert.equal(asked[0].headers['idempotency-key'], asked[1].headers['idempotency-key'])
  assert.deepEqual(asked[1].body, { component: 'payout-file', reason: 'The bank asks us to wait' })
})

test('A command that is newer than Pave', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['GET /v1/apps/payments/logs'] = () => ({ status: 404, body: { message: 'There is no such address.', page: 'https://pavedroads.dev/no/not-found/' } })
  const ran = await pave('app logs payments')
  assert.deepEqual([ran.exit, ran.err, ran.page], [9, "Pave can't do this yet. It is not you.\nNothing was changed. Ask Platform to do it, or when it comes.", 'https://pavedroads.github.io/company-handbook/no/our-turn/'])
})

test('The way to the platform is closed', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.stop()
  const ran = await pave('app list')
  assert.equal(ran.exit, 9)
  assert.match(ran.err, /Nothing answers at http:\/\/api\.pavedroads\.localhost:\d+\.\nIs the way to the platform open\? pave doctor/)
})

const main = join(import.meta.dirname, '../main.ts')
const there = (shell: string) => spawnSync(shell, ['-c', 'true']).status === 0
test('The Tab key works in bash', { skip: !there('bash') && 'no bash here' }, async t => {
  const { pave, env, folder } = await platform(t)
  writeFileSync(join(folder, 'lines'), (await pave('completion bash')).out)
  const tab = (...words: string[]) => spawnSync('bash', ['--norc', '-c', `pave() { "${process.execPath}" "${main}" "$@"; }; . "$1"; shift; COMP_WORDS=("$@"); COMP_CWORD=$(($# - 1)); _pave; printf '%s\n' "\${COMPREPLY[@]}"`, 'bash', join(folder, 'lines'), ...words], { env, encoding: 'utf8' }).stdout.trim().split('\n')
  assert.deepEqual(tab('pave', 'app', 're').sort(), ['resume', 'retire'])
  assert.deepEqual(tab('pave', 'app', 'create', 'x', '--type', 'w'), ['web', 'worker'])
})

test('With --json no window opens for a second factor', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.strong = false
  const ran = await pave('agent pause upkeep --reason "Too many pull requests" --json')
  assert.equal(ran.exit, 4)
  assert.equal(JSON.parse(ran.out).message, 'Touch your key once more, then it stops.')
  assert.equal(it.strong, false, 'nobody was asked')
})

test('The Tab key knows commands, flags and apps', async t => {
  const { pave } = await platform(t)
  await pave('login')
  await pave('app list')
  const next = async (typed: string) => (await pave(`__next ${typed}`)).out.split('\n').map(line => line.split('\t')[0])
  assert.ok((await next('pave ""')).includes('release'))
  assert.deepEqual((await next('pave app re')).sort(), ['resume', 'retire'])
  assert.deepEqual(await next('pave app status ref'), ['refunds'])
  assert.ok((await next('pave app create x --t')).includes('--type'))
  assert.deepEqual(await next('pave app create x --type w'), ['web', 'worker'])
  for (const shell of ['bash', 'zsh', 'fish']) assert.match((await pave(`completion ${shell}`)).out, /__next/)
})

test('Something that can\'t be the name of an app: the command says so by itself, and asks nobody', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  const before = it.asked.length, ran = await pave('app status "refunds; rm -rf x"')
  assert.deepEqual([ran.exit, ran.err.split('\n')[0], it.asked.length], [3, 'refunds; rm -rf x is not the name of an app.', before])
})

test('A word is missing: the command says which one, and none of them breaks', async t => {
  const { pave } = await platform(t)
  await pave('login')
  assert.deepEqual((await pave('why')).err.split('\n'), ['About what?', 'Type an app, a part of it or a run record. For example: pave why refunds/db'])
  const ran = await Promise.all(commands.filter(({ args, words }) => args?.length && words !== 'app run').map(async ({ words }) => [words, (await pave(words)).exit] as const))
  assert.deepEqual(ran.filter(([, exit]) => exit === 9), [])
})
