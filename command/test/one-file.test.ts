// The one file that people install, on whatever system this is: it starts without Node, finds names below .localhost, and keeps a sign-in.
// PAVE_FILE=dist/pave-macos-arm64 node --test command/test/one-file.test.ts
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { StandIn } from './stand-in.ts'

test('The one file signs in and asks Pave, with the key store of this system', { skip: !process.env.PAVE_FILE && 'PAVE_FILE names the file' }, async t => {
  const it = await new StandIn().listen(), home = mkdtempSync(join(tmpdir(), 'pave-file-')), file = resolve(process.env.PAVE_FILE!)
  t.after(() => { it.stop(); rmSync(home, { recursive: true, force: true }) })
  // Without PAVE_HOME, so the key store of the system is used where there is one.
  const env = { ...process.env, PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin:/usr/sbin', HOME: process.platform === 'darwin' ? process.env.HOME : home, APPDATA: home, XDG_CONFIG_HOME: home, SSH_CONNECTION: 'x', PAVE_ADDRESS: it.address, PAVE_GITHUB: it.gitHubAt, PAVE_LOOK_EVERY: '0' }
  const pave = (...words: string[]) => new Promise<{ exit: number, said: string }>(done => {
    const child = spawn(file, words, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let said = ''
    for (const pipe of [child.stdout, child.stderr]) pipe.on('data', part => { said += part })
    child.on('error', error => done({ exit: -1, said: String(error) })).on('close', code => done({ exit: code ?? -1, said: said.trimEnd() }))
  })
  const began = Date.now(), version = await pave('--version')
  console.log(`starts in ${Date.now() - began} ms and says: ${version.said}`)
  assert.equal(version.exit, 0, version.said)
  const steps: [string[], number, RegExp][] = [
    [['login', '--code'], 0, /Signed in as Leila Haddad, engineer in checkout, until \d\d:\d\d/], [['whoami'], 0, /^Leila Haddad, engineer in checkout/], [['app', 'list'], 0, /refunds +checkout/],
    [['release', 'deploy', 'refunds'], 3, /Did you mean promote\?/], [['app', 'create', 'x', '--type', 'cron'], 3, /cron is not a type\./], [['secret', 'list', 'refunds', '--json'], 0, /"CARD_PROCESSOR_KEY"/], [['logout'], 0, /Signed out/], [['whoami'], 4, /pave login/],
  ]
  for (const [words, exit, wanted] of steps) {
    const ran = await pave(...words)
    assert.equal(ran.exit, exit, `pave ${words.join(' ')}: ${ran.said}`)
    assert.match(ran.said, wanted)
  }
  const doctor = await pave('doctor')
  console.log(doctor.said)
  assert.equal(doctor.exit, 3, 'nobody is signed in')
})
