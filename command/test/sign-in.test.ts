import assert from 'node:assert/strict'
import { chmodSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import { platform } from './help.ts'

test('Leila starts the day', async t => {
  const { pave, folder } = await platform(t)
  const ran = await pave('login')
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /Signed in as Leila Haddad, engineer in checkout, until \d\d:\d\d/)
  assert.match(readFileSync(join(folder, '.opened'), 'utf8'), /code_challenge_method=S256/)
  const kept = readdirSync(join(folder, '.pave'))
  assert.equal(kept.length, 2)
  for (const name of kept) assert.equal(statSync(join(folder, '.pave', name)).mode & 0o777, 0o600, `${name} is for its owner alone`)
  assert.match((await pave('whoami')).out, /^Leila Haddad, engineer in checkout, until/)
})

test('Over SSH a code does it, and no window opens', async t => {
  const { pave, folder } = await platform(t)
  const ran = await pave('login', { more: { SSH_CONNECTION: '10.0.0.1 1 10.0.0.2 22' } })
  assert.equal(ran.exit, 0, ran.err)
  assert.match(ran.out, /The page has to show this code: ABCD-EFGH/)
  assert.equal(existsSync(join(folder, '.opened')), false)
})

test('Something else answers where the sign-in should be', async t => {
  const other = createServer((_, answer) => answer.setHeader('content-type', 'application/json').end(JSON.stringify({ issuer: `http://login.${at}/realms/pavedroads` })))
  await new Promise<void>(done => other.listen(0, '127.0.0.1', done))
  t.after(() => other.close())
  const at = `pavedroads.localhost:${(other.address() as AddressInfo).port}`, { pave } = await platform(t)
  const ran = await pave('login --code', { more: { PAVE_ADDRESS: at } })
  assert.deepEqual([ran.exit, ran.err], [9, `Something answers at login.${at}, but it is not our sign-in.\nLook what is wrong: pave doctor. PAVE_ADDRESS says where the platform is.`])
})

test("An agent on Chloe's laptop", async t => {
  const { it, pave } = await platform(t)
  await pave('login')
  it.strong = false
  const ran = await pave('agent pause upkeep --reason "Too many pull requests"')
  assert.match(ran.err, /Touch your key once more, then it stops\./)
  assert.equal(it.strong, true, 'the sign-in asked for the second factor again')
  assert.equal(ran.exit, 10)
})

test('The day after', async t => {
  const { it, pave, folder } = await platform(t)
  it.life = 1
  await pave('login')
  it.signedIn = false
  const ran = await pave('app list')
  assert.deepEqual([ran.exit, ran.err], [4, 'Your sign-in has ended.\nType: pave login'])
  assert.deepEqual(readdirSync(join(folder, '.pave')), [], 'nothing stays on the laptop')
})

test('The sign-in is down at noon', async t => {
  const { it, pave } = await platform(t)
  it.stop()
  const ran = await pave('login')
  assert.equal(ran.exit, 9)
  assert.match(ran.err, /The sign-in does not answer\. It is not you\./)
})

test('Signing out ends the sign-in of this computer, and says no more than that', async t => {
  const { it, pave, folder } = await platform(t)
  await pave('login')
  const ran = await pave('logout')
  assert.deepEqual([ran.exit, ran.out], [0, 'Signed out on this computer. A sign-in on another one stays until it ends there.'])
  assert.equal(it.signedIn, false)
  assert.deepEqual(readdirSync(join(folder, '.pave')), [])
  assert.equal((await pave('app list')).exit, 4)
})

test('Passes go into the key store of the system, and never onto a command line', { skip: process.platform !== 'linux' }, async t => {
  const { pave, folder, write } = await platform(t)
  // Plays secret-tool: keeps what comes through standard input, and writes down how it was called.
  write('.bin/secret-tool', `#!/bin/sh\necho "$@" >> "${folder}/.called"\nlast=$(echo "$@" | awk '{print $NF}')\ncase "$1" in store) cat > "${folder}/.store-$last";; lookup) cat "${folder}/.store-$last" 2>/dev/null;; clear) rm -f "${folder}/.store-$last";; esac\n`)
  chmodSync(join(folder, '.bin/secret-tool'), 0o755)
  const more = { PAVE_HOME: undefined, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nowhere', XDG_CONFIG_HOME: join(folder, '.config') }
  const ran = await pave('login', { more })
  assert.equal(ran.exit, 0, ran.err)
  const store = readdirSync(folder).find(name => name.startsWith('.store-pass-'))
  assert.ok(store, 'the pass is in the key store')
  assert.match((await pave('whoami', { more })).out, /Leila Haddad/)
  const pass = Buffer.from(readFileSync(join(folder, store), 'utf8'), 'base64').toString()
  assert.match(pass, /"text"/)
  assert.doesNotMatch(readFileSync(join(folder, '.called'), 'utf8'), /eyJ|renew/)
})
