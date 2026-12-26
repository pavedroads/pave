import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { versionsIn } from '../do/doctor.ts'
import { platform } from './help.ts'

test("Owen's laptop", { skip: !!process.env.PAVE_FILE && 'needs the code' }, async t => {
  const { it, env, folder, pave } = await platform(t)
  await pave('login')
  // A command that is two versions old: the same code, with another version written in.
  cpSync(join(import.meta.dirname, '..'), join(folder, 'old/command'), { recursive: true })
  cpSync(join(import.meta.dirname, '../../api/apps.ts'), join(folder, 'old/api/apps.ts'))
  symlinkSync(join(import.meta.dirname, '../../node_modules'), join(folder, 'old/node_modules'))
  writeFileSync(join(folder, 'old/package.json'), '{"type":"module"}')
  writeFileSync(join(folder, 'old/command/version.txt'), 'v1.0.0')
  const doctor = () => new Promise<string>(done => {
    void import('node:child_process').then(({ execFile }) => execFile(process.execPath, [join(folder, 'old/command/main.ts'), 'doctor'], { env }, (_error, out) => done(out)))
  })
  assert.match(await doctor(), /soon {2}pave +v1\.0\.0 is 2 versions old[\s\S]+pave: Take v1\.2\.0:\n {2}(curl |Invoke-WebRequest |https:)\S*/)
  // The first version was built before it had a name. The tags know its commit.
  writeFileSync(join(folder, 'old/command/version.txt'), '')
  writeFileSync(join(folder, 'old/command/commit.txt'), 'b'.repeat(40))
  assert.match(await doctor(), /soon {2}pave +v1\.1\.0 is one version old/)
  it.gitHub = false
  assert.match(await doctor(), /GitHub: GitHub does not answer\. It is not you\./)
})

test('A fresh laptop hears what is missing, and where to get it', async t => {
  const { pave, write } = await platform(t)
  const fresh = await pave('doctor')
  assert.equal(fresh.exit, 3)
  assert.match(fresh.out, /no {4}sign-in +you are not signed in/)
  assert.match(fresh.out, /sign-in: Type: pave login/)
  write('app.yaml', 'name: refunds\ncomponents: {}\nresources: {db: {type: database}}\n')
  write('package.json', '{"engines": {"node": ">=99"}}')
  const app = await pave('doctor')
  assert.match(app.out, /Node: https:\/\/nodejs\.org/, 'the Node of this app is newer than the one here')
  const { status } = spawnSync('docker', ['version'], { stdio: 'ignore' })
  assert.match(app.out, status === 0 ? /ok {4}Docker/ : /no {4}Docker/)
})

test('A file that is almost right is a finding of doctor, and not a mistake of ours', async t => {
  const { pave, write, folder } = await platform(t)
  await pave('login')
  write('app.yaml', 'name: refunds\ncomponents: {}\n')
  write('package.json', '{\n  "engines": {"node": ">=22"},\n}\n')
  const ran = await pave('doctor')
  assert.equal(ran.exit, 3)
  assert.match(ran.out, /no {4}package\.json +is not JSON: .+line 3/)
  assert.match(ran.out, /ok {4}Node/, 'the rest is looked at too')
  chmodSync(join(folder, 'app.yaml'), 0)
  const check = await pave('app check')
  assert.deepEqual([check.exit, check.err.split('\n')[0]], [3, `We can't read ${join(folder, 'app.yaml')}: EACCES.`])
})

test('The way through SSH is closed', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.stop()
  const ran = await pave('doctor')
  assert.equal(ran.exit, 3, 'whoever types can open it')
  assert.match(ran.out, /the way +nothing answers at http:\/\/api\.pavedroads\.localhost:\d+/)
  assert.match(ran.out, /ssh -N -L (\d+):127\.0\.0\.1:\1 <the machine of the platform>/)
  assert.match(ran.out, /One thing to do on your side\.$/)
})

test('One part of Pave stands still', async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.says['GET /v1/heartbeat'] = () => ({ status: 200, body: { releases: new Date(Date.now() - 900_000).toISOString() } })
  const ran = await pave('doctor')
  assert.equal(ran.exit, 9)
  assert.match(ran.out, /Clusters: Silent since \d\d:\d\d\. It is not you\. What runs goes on running\./)
})

test('Versions are read from the tags of GitHub', () => {
  const [a, b, c] = ['a', 'b', 'c'].map(letter => letter.repeat(40))
  assert.deepEqual(versionsIn(`003d${a} refs/heads/main\n003d${a} refs/tags/v1.9.0\n003d${b} refs/tags/v1.10.0\n003d${c} refs/tags/v1.10.0^{}\n003d${a} refs/tags/tables-3\n`), [{ version: 'v1.10.0', commit: c }, { version: 'v1.9.0', commit: a }])
})
