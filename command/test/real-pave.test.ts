// The command against the Pave of this repository, not against a stand-in: only GitHub, the clusters and the sign-in are played.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'
import { world, type World } from '../../api/test/world.ts'
import { noSuchCall } from '../pave.ts'
import { platform, terminal } from './help.ts'
import { answersOn, compare, page, plain, typedIn } from './page.ts'
import { soon } from './words.ts'

const docker = spawnSync('docker', ['version'], { stdio: 'ignore' }).status === 0

test('Security reads what the new partner does and where it is, in the pull request that the command asked for', { skip: !docker && 'needs Docker', timeout: 60_000 }, async t => {
  const w = await world(t), program = await w.start(), { pave } = await platform(t)
  const as = (name: string) => ({ more: { PAVE_ADDRESS: `pavedroads.localhost:${program.port}`, PAVE_PASS: w.signIn.person(name).replace('Bearer ', '') } })
  const typed = 'partner request new-bank --app payouts --reason "A second bank" --sends amount'

  const less = await pave(typed, as('ravi-shah'))
  assert.deepEqual([less.exit, less.err], [3, 'new-bank is new. Say what it does for us, and its address in each environment.\nAdd --purpose "…" and --address staging=…'])
  const ran = await pave(`${typed} --purpose "Pays businesses out" --address staging=test.bank.example --address production=api.bank.example`, as('ravi-shah'))
  assert.equal(ran.exit, 10, ran.err)
  const again = /Look again: pave (why P-\d+)$/.exec(ran.out)![1]
  const pull = await w.until('the pull request', () => w.github.repo('security-guardrails').pulls[0])
  const file = parse(w.github.file('security-guardrails', 'partners/new-bank.yaml', pull.head)!)
  assert.deepEqual([file.purpose, file.addresses], ['Pays businesses out', { staging: ['test.bank.example'], production: ['api.bank.example'] }])
  assert.match((await pave(again, as('ravi-shah'))).out, /Why +A second bank/)

  // Where an app opens, Pave says from its file: here a page for one team, in production only for its people.
  const cell = (environment: string) => `apiVersion: pavedroads.dev/v1\nkind: Cell\napp: payouts\nenvironment: ${environment}\nversion: v1.0.0\nimage: sha256:${'a'.repeat(64)}\nrecord: R-1\nowner: settlement\ntier: critical\ndata: confidential\ncomponents:\n  api: {type: api 3.1.0, openTo: {merchant-app: [read]}, objectives: {availability: 99.9%, within: 1 s}, size: small}\n  desk: {type: web 3.1.0, openTo: [team/settlement], objectives: {availability: 99.9%, within: 2.5 s}, size: small}\n`
  w.github.commit('platform-deployments', { 'apps/payouts/production.yaml': cell('production'), 'apps/payouts/staging.yaml': cell('staging') })
  await w.until('Pave has read it', async () => (await pave('app open payouts --env production', as('ravi-shah'))).out === 'http://desk-payouts.staff.production.pavedroads.localhost:7080')
  assert.equal((await pave('app open payouts --env staging', as('ravi-shah'))).out, 'http://desk-payouts.staff.staging.pavedroads.localhost:7080\nhttp://payouts.staging.pavedroads.localhost:7080')
  assert.match((await pave('app open payouts --env development', as('ravi-shah'))).err, /^payouts does not run in development yet\./)

  // What Pave says about a call that it does not have is what the command listens for.
  const nothing = await fetch(`http://127.0.0.1:${program.port}/v1/nothing`, { headers: { authorization: w.signIn.person('ravi-shah') } })
  assert.deepEqual([nothing.status, ((await nothing.json()) as { message: string }).message.startsWith(noSuchCall)], [404, true])
  assert.equal((await pave(`exception request SEC-04 --app payouts --reason "The new library breaks our file" --protects "Nobody can call the job" --until ${soon}`, as('ravi-shah'))).exit, 10)
})

/** A repository of the played GitHub, as git can copy it: with whatever is on main at this moment, and again after each commit. */
function onDisk(w: World, name: string, folder: string): void {
  const { refs } = w.github.repo(name), set = refs.set.bind(refs), bare = join(folder, `${name}.git`), work = join(folder, name), git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'ignore' })
  const lay = () => {
    for (const old of [bare, work]) rmSync(old, { recursive: true, force: true })
    mkdirSync(work, { recursive: true }); git(work, 'init', '--quiet', '--initial-branch=main')
    for (const [path, text] of w.github.main(name).tree) { mkdirSync(dirname(join(work, path)), { recursive: true }); writeFileSync(join(work, path), text) }
    git(work, 'add', '--all'); git(work, 'commit', '--quiet', '--allow-empty', '-m', 'What is there'); git(folder, 'clone', '--quiet', '--bare', work, bare)
  }
  refs.set = (ref, sha) => { const all = set(ref, sha); if (ref === 'heads/main') lay(); return all }
  lay()
}

test('refunds starts: what docs/start.md shows is what Pave says, from the first question to the address, and then the code lies on the laptop', { skip: (!docker && 'needs Docker') || (!terminal && 'needs a terminal from `script`'), timeout: 60_000 }, async t => {
  const w = await world(t), program = await w.start(), { atTerminal, folder } = await platform(t), pass = w.signIn.person('leila-haddad').replace('Bearer ', '')
  // In life each wait lasts a minute or more. Here it lasts until the command has read it.
  const since = new Map<string, number>(), waited = (what: string) => Date.now() - (since.get(what) ?? Infinity) > 400
  let over = false, built = false
  const others = (async () => {
    for (; !over; await new Promise(done => setTimeout(done, 20))) {
      const { waitsFor } = (await w.call(program, 'leila-haddad', 'GET', '/v1/records/R-1001')).body
      if (waitsFor && !since.has(waitsFor)) since.set(waitsFor, Date.now())
      if (waited('the check of pave-approval')) w.approve()
      if (waited('the repository') && !w.github.repos.has('product-api-lunch')) { w.people(); onDisk(w, 'product-api-lunch', join(folder, '.github')) }
      if (waited('the first build') && !built) { built = true; w.build('lunch') }
      w.deploy()
    }
  })()
  // Only the times and the numbers of the records differ.
  const same = (text: string) => plain(text).replace(/\d\d:\d\d /g, '00:00 ').replace(/R-\d+/g, 'R-1001').replace(/after \d.*/g, 'after 1 s'), { typed, wanted } = [...page.matchAll(/```console\n([\s\S]*?)```/g)].flatMap(([, box]) => typedIn(box!)).find(one => one.typed.startsWith('pave app create'))!
  const { exit, screen } = await atTerminal(`${typed.replace('pave ', '')} --team checkout`, answersOn(wanted).map(([question, answer]) => [new RegExp(question.trim().replace('?', '\\?')), `${answer}\r`]), { more: { PAVE_ADDRESS: `pavedroads.localhost:${program.port}`, PAVE_PASS: pass, PAVE_LOOK_EVERY: '0.05' } }).finally(() => { over = true; return others })
  assert.equal(exit, 0, screen)
  compare(typed, wanted.map(same), same(screen))
  assert.equal(parse(readFileSync(join(folder, 'product-api-lunch', 'app.yaml'), 'utf8')).name, 'lunch')
})
