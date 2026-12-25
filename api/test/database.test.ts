// The PostgreSQL that all tests share. Seen on 25 December 2026: three whole runs at once filled its memory, it died, and its container went on alone.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { docker, IMAGE, START } from './database.ts'

test('The database dies: its container goes with it, so the next run gets a new one', async t => {
  const name = `pave-test-db-${randomBytes(4).toString('hex')}`, there = () => docker('ps', '-q', '--filter', `name=${name}`)
  const until = async (what: string, check: () => Promise<unknown>) => {
    for (const end = Date.now() + 40_000; Date.now() < end; await new Promise(done => setTimeout(done, 300))) if (await check().catch(() => false)) return
    assert.fail(`not within 40 seconds: ${what}`)
  }
  t.after(() => docker('rm', '-f', name).catch(() => ''))
  await docker('run', '-d', '--rm', '--name', name, '--memory', '512m', '--tmpfs', '/var/lib/postgresql', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', IMAGE, 'sh', '-c', START)
  // The image starts PostgreSQL twice: first to make its tables, then for good.
  await until('it answers', async () => (await docker('logs', name).catch(() => '')).includes('init process complete') && await docker('exec', name, 'psql', '-U', 'postgres', '-Atc', 'select 1') === '1')
  assert.ok(await there())
  await docker('exec', name, 'sh', '-c', 'kill -9 $(pidof postgres)')
  await until('the container is gone', async () => !await there())
})
