import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import postgres from 'postgres'
import { Records, openDatabase } from '../../api/records.ts'
import { database, empty } from '../../api/test/database.ts'
import { makeTables } from '../tables.ts'

const open = (url: string) => postgres(url, { max: 1, onnotice: () => {} })
const shape = async (sql: postgres.Sql) => ({
  columns: (await sql`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' order by 1, 2`).map(row => ({ ...row })),
  indexes: (await sql`select indexname, indexdef from pg_indexes where schemaname = 'public' order by 1`).map(row => ({ ...row })),
})

test('A new version of Pave starts on a database that stands: every record is still there', async t => {
  const { url, admin } = await database(t), sql = openDatabase(url), root = open(admin), records = new Records(sql)
  t.after(() => Promise.all([sql.end(), root.end()]))
  const { record } = await records.begin({ ask: 'create', app: 'refunds', team: 'checkout', person: 'leila-haddad', what: {}, caller: 'leila-haddad', key: 'one', steps: [{ name: 'line' }] })
  await sql`insert into seen (source, mark, at) values ('asked:leila-haddad:old', 'x', now() - interval '2 days'), ('asked:leila-haddad:new', 'x', now()), ('image:refunds', 'x', now() - interval '2 days')`
  await Promise.all([makeTables(root), makeTables(root)])
  assert.deepEqual((await sql`select source from seen order by 1`).map(row => row.source), ['asked:leila-haddad:new', 'image:refunds'], 'only what nobody needs any more goes')
  assert.equal((await records.entries(record)).length, 1)
  assert.equal((await records.begin({ ask: 'create', app: 'fees', team: 'checkout', person: 'leila-haddad', what: {}, caller: 'leila-haddad', key: 'two', steps: [{ name: 'line' }] })).record, 'R-1002', 'and the numbers go on')
})

test('The database of the first night gets everything that a new one has', async t => {
  // first.sql is api/schema.sql as it was when the real database was made. It never changes.
  const [old, fresh] = await Promise.all([empty(t), empty(t)]), before = open(old.admin), after = open(fresh.admin)
  t.after(() => Promise.all([before.end(), after.end()]))
  await makeTables(before, new URL('first.sql', import.meta.url))
  await makeTables(before)
  await makeTables(after)
  assert.deepEqual(await shape(before), await shape(after), 'a column that comes later needs a line "alter table … add column if not exists"')
})

test('Every line of the file may run again', () => {
  const lines = readFileSync(new URL('../../api/schema.sql', import.meta.url), 'utf8').split('\n').filter(line => /^(create|alter table|drop)/i.test(line))
  assert.ok(lines.length > 15)
  for (const line of lines) assert.match(line, /^create (or replace |\w+ if not exists )|^alter table .* if (not )?exists /, line)
})

test('The program waits for a database that is still starting, and makes its tables as the administrator', async t => {
  const { admin } = await empty(t), { hostname, port, pathname } = new URL(admin), env = { PATH: process.env.PATH!, PGHOST: hostname, PGPORT: port, PGDATABASE: pathname.slice(1), PGUSER: 'postgres' }
  const program = spawn(process.execPath, [fileURLToPath(new URL('../../main.ts', import.meta.url)), 'tables'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  const [said, [code]] = await Promise.all([program.stdout.toArray(), once(program, 'exit')])
  assert.equal(code, 0)
  assert.match(String(said.join('')), /The tables are there/)
  const root = open(admin)
  t.after(() => root.end())
  assert.equal((await root`select tableowner from pg_tables where tablename = 'entries'`)[0]!.tableowner, 'postgres')
})
