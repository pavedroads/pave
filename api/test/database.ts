// A real PostgreSQL in a container, for the tests. All test files share one, which ends by itself. Each test gets a database of its own, made as `pave-db` is made.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import type { TestContext } from 'node:test'
import { promisify } from 'node:util'
import postgres from 'postgres'
import { makeTables } from '../../tables/tables.ts'

export const IMAGE = 'docker.io/library/postgres:18.7-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5', NAME = process.env.TEST_DATABASE ?? 'pave-test-db'            // a name of your own when somebody else tests on the same computer
export const docker = async (...args: string[]) => (await promisify(execFile)('docker', args)).stdout.trim()
// Everything lies in memory, so what PostgreSQL would keep for a crash is kept small.
const POSTGRES = 'docker-entrypoint.sh postgres -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c wal_level=minimal -c max_wal_senders=0 -c max_wal_size=64MB -c min_wal_size=32MB -c max_connections=300'
// A run that was stopped leaves its databases behind, and nobody takes them for ten minutes: they go. The container ends when nobody used it for ten minutes, never in the middle of a run.
// It also ends together with its PostgreSQL. Else the name is taken by a container in which nothing answers, and every run on this computer hangs until its time is over.
const LEFT = String.raw`select format('drop database if exists %I with (force);', datname) from pg_database where datname like 't\_%' and (pg_stat_file('base/' || oid || '/PG_VERSION', true)).modification < now() - interval '10 minutes'`
const USED = String.raw`select count(*) from pg_stat_activity where datname like 't\_%'`
export const START = `${POSTGRES} & it=$!; quiet=0; while [ $quiet -lt 60 ] && kill -0 $it 2>/dev/null; do sleep 10; psql -U postgres -Atc "${LEFT}" | psql -U postgres -q; [ "$(psql -U postgres -Atc "${USED}")" = 0 ] && quiet=$((quiet + 1)) || quiet=0; done`

async function server(): Promise<string> {
  for (let tries = 0; ; tries++) {
    const port = await docker('port', NAME, '5432/tcp').catch(() => '')
    if (port) {
      const url = `postgres://postgres@${port.split('\n')[0]}/postgres`, sql = postgres(url, { max: 1, connect_timeout: 2, onnotice: () => {} })
      try { await sql`select 1`; return url } catch (error) { if (tries > 100) throw error } finally { await sql.end({ timeout: 1 }) }
    } else if (tries < 100) {
      await docker('run', '-d', '--rm', '--name', NAME, '--memory', '2g', '--tmpfs', '/var/lib/postgresql', '-p', '127.0.0.1::5432', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', IMAGE, 'sh', '-c', START)
        .catch(error => { if (!/already in use|marked for removal/.test(String(error))) throw new Error(`The tests need a PostgreSQL in a container. ${error}`) })
    } else throw new Error('PostgreSQL does not start')
    await new Promise(done => setTimeout(done, 150))
  }
}

/** A database with nothing in it: the address for the program, which comes in as `app`, and one for the administrator. */
export async function empty(t: TestContext): Promise<{ url: string; admin: string }> {
  const root = await server(), name = `t_${randomBytes(6).toString('hex')}`, sql = postgres(root, { max: 1, onnotice: () => {} })
  await sql`do $$ begin create role app login; exception when duplicate_object or unique_violation then null; end $$`
  await sql.unsafe(`create database ${name} owner app`)              // as CloudNativePG makes it
  const admin = root.replace(/postgres$/, name)
  t.after(async () => { await sql.unsafe(`drop database if exists ${name} with (force)`); await sql.end() })
  return { url: admin.replace('postgres@', 'app@'), admin }
}

/** The same with our tables. */
export async function database(t: TestContext): Promise<{ url: string; admin: string }> {
  const made = await empty(t), inside = postgres(made.admin, { max: 1, onnotice: () => {} })
  await makeTables(inside)
  await inside.end()
  return made
}
