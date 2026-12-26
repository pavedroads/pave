// The database, topics and files of one app, in Docker on this laptop. Only this computer reaches them, and their data stays for the next time.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { App } from '../app-file.ts'
import { no, onLaptop, yours } from '../ends.ts'
import { consumer, speaks, stream } from './nats.ts'

export type Store = { name: string, type: string, container: string, url: string, fresh: boolean }

// The same images as in our clusters, named by their digest. Ours first, then the same bytes from their maker.
const images: Record<string, string[]> = {
  database: ['ghcr.io/pavedroads/images/postgres-18@sha256:ab3f69f6704b134a409636e74c0f7f6c6550826511687d9ae720ff0488612da0', 'ghcr.io/cloudnative-pg/postgresql@sha256:ab3f69f6704b134a409636e74c0f7f6c6550826511687d9ae720ff0488612da0'],
  topic: ['ghcr.io/pavedroads/images/nats@sha256:fa092d225d8f01cf6a2e8dd0cb51f2dc9457a4cabc47996c18eb1c0bd79aa523', 'docker.io/library/nats@sha256:fa092d225d8f01cf6a2e8dd0cb51f2dc9457a4cabc47996c18eb1c0bd79aa523'],
  files: ['ghcr.io/pavedroads/images/seaweedfs@sha256:99e4fa17c0e5e449e75faa67957a6216b4c342f9c5ab868474c25d5f028c3aef', 'docker.io/chrislusf/seaweedfs@sha256:99e4fa17c0e5e449e75faa67957a6216b4c342f9c5ab868474c25d5f028c3aef'],
}

// How each of them starts: its port, where its data lies, and its own start command, as whoever owns that place in the image.
const starts: Record<string, { port: number, data: string, args: string[], url: (at: string, word: string) => string }> = {
  database: {
    port: 5432, data: '/var/lib/postgresql', url: (at, word) => `postgresql://app:${word}@${at}/app?sslmode=disable`,
    // The first start makes the database and its one login. That login is no administrator, as in our clusters.
    args: ['--entrypoint', 'sh', 'IMAGE', '-c', `set -eu
export PGDATA=/var/lib/postgresql/laptop
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  initdb --username=postgres --auth-local=reject --auth-host=scram-sha-256 --encoding=UTF8 --locale=C.UTF-8 --no-instructions > /dev/null
  echo 'host app app all scram-sha-256' >> "$PGDATA/pg_hba.conf"
  printf "CREATE ROLE app LOGIN PASSWORD '%s';\\nCREATE DATABASE app OWNER app;\\n" "$WORD" | postgres --single -D "$PGDATA" postgres > /dev/null
else
  printf "ALTER ROLE app PASSWORD '%s';\\n" "$WORD" | postgres --single -D "$PGDATA" postgres > /dev/null
fi
exec postgres -c listen_addresses='*' -c unix_socket_directories= -c shared_buffers=32MB`],
  },
  topic: {
    port: 4222, data: '/data', url: (at, word) => `nats://app:${word}@${at}`,
    args: ['--entrypoint', 'sh', 'IMAGE', '-c', `set -eu
{ printf 'jetstream {store_dir: "/data"}\nauthorization {users: [\n'
  for user in app $USERS; do printf '{user: "%s", password: "%s"}\n' "$user" "$WORD"; done
  echo ']}'; } > /tmp/nats.conf
exec nats-server --config /tmp/nats.conf`],
  },
  files: {
    port: 8333, data: '/data', url: (at, word) => `http://app:${word}@${at}/files`,
    args: ['--user', '1000:1000', '--entrypoint', 'sh', 'IMAGE', '-c', `set -eu
printf '{"identities":[{"name":"app","credentials":[{"accessKey":"app","secretKey":"%s"}],"actions":["Admin"]}]}' "$WORD" > /tmp/s3.json
( until echo 's3.bucket.create -name files' | weed shell > /dev/null 2>&1; do sleep 1; done ) &
exec weed -logtostderr=true server -dir=/data -ip=127.0.0.1 -ip.bind=0.0.0.0 -volume.max=4 -master.volumeSizeLimitMB=64 -filer -s3 -s3.port=8333 -s3.config=/tmp/s3.json`],
  },
}

const docker = (...args: string[]) => spawnSync('docker', args, { encoding: 'utf8', windowsHide: true })
/** No name of ours has a dot in it, so two apps never come to the same container: merchant with app-db, and merchant-app with db. */
export const containerOf = (app: string, name: string) => `pave-${app}.${name}`

export function needsDocker(): void {
  const { error, status } = docker('version', '--format', '{{.Server.Version}}')
  if (error || status !== 0) throw onLaptop(error ? 'This app keeps data, and there is no Docker on this laptop.' : 'This app keeps data, and Docker does not run.', error ? 'Get it: https://docs.docker.com/get-started/get-docker/' : 'Start Docker, then type pave app run again.')
}

/** Our image, or the same bytes from its maker. The first time this takes a minute. */
async function imageFor(type: string, say: (line: string) => void): Promise<string> {
  const here = images[type].find(image => docker('image', 'inspect', '--format', 'x', image).status === 0)
  if (here) return here
  say(`Fetching the image for ${type === 'files' ? 'files' : `a ${type}`}, only this once.`)
  for (const image of images[type]) if (await new Promise(done => spawn('docker', ['pull', '--quiet', image], { stdio: 'ignore' }).on('close', code => done(code === 0)).on('error', () => done(false)))) return image
  throw onLaptop(`We could not fetch the image for ${type}.`, 'Is this laptop online? Then type pave app run again.')
}

/** Whatever another run uses right now is not touched, neither its containers nor its data. */
function nobodyElse(app: App, names: string[]): void {
  for (const name of names) {
    const pid = Number(docker('inspect', '--format', '{{index .Config.Labels "dev.pavedroads.pid"}}', containerOf(app.name, name)).stdout.trim())
    if (pid && pid !== process.pid && lives(pid)) throw yours(`${app.name} runs already in another terminal of this laptop.`, 'Stop it there with Ctrl+C.', no('already-under-way'))
  }
}

/** Starts one store. What an earlier run left behind goes first, unless that run still lives. */
export async function start(app: App, name: string, say: (line: string) => void): Promise<Store> {
  const { type } = app.resources![name], how = starts[type], container = containerOf(app.name, name), volume = container
  const word = randomBytes(18).toString('base64url')
  const image = await imageFor(type, say)
  nobodyElse(app, [name])
  docker('rm', '--force', container)
  const fresh = docker('volume', 'inspect', volume).status !== 0
  const ran = spawnSync('docker', [
    'run', '--detach', '--rm', '--name', container, '--label', `dev.pavedroads.app=${app.name}`, '--label', `dev.pavedroads.pid=${process.pid}`,
    // SIGINT tells PostgreSQL not to wait for whoever is still connected.
    '--stop-signal', 'SIGINT', '--memory', '512m', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--publish', `127.0.0.1::${how.port}`, '--volume', `${volume}:${how.data}`, '--env', 'WORD', '--env', `USERS=${users(app, name).join(' ')}`,
    ...how.args.map(arg => arg === 'IMAGE' ? image : arg),
  ], { encoding: 'utf8', env: { ...process.env, WORD: word } })
  if (ran.status !== 0) throw onLaptop(`Docker could not start ${name}: ${ran.stderr.trim().split('\n').at(-1)}`)
  const at = docker('port', container, `${how.port}/tcp`).stdout.trim().split('\n')[0]
  const store = { name, type, container: ran.stdout.trim(), url: how.url(at, word), fresh }
  await ready(store, at)
  if (type === 'topic') await places(app, store)
  return store
}

async function ready(store: Store, at: string): Promise<void> {
  const answers: Record<string, () => boolean | Promise<boolean>> = {
    database: () => docker('exec', store.container, 'pg_isready', '--host', '127.0.0.1', '--quiet').status === 0,
    topic: () => speaks(at),
    files: () => fetch(`http://${at}/healthz`, { signal: AbortSignal.timeout(1000) }).then(answer => answer.ok, () => false),
  }
  for (let tries = 0; tries < 120; tries++) {
    if (docker('inspect', '--format', '{{.State.Running}}', store.container).stdout.trim() !== 'true') throw onLaptop(`${store.name} stopped right after its start.`, `Begin with new data: pave app run --fresh`)
    if (await answers[store.type]()) return
    await new Promise(done => setTimeout(done, 250))
  }
  throw onLaptop(`${store.name} did not start within 30 seconds.`, 'Is this laptop very busy? Try again, or begin with new data: pave app run --fresh')
}

/** As in our clusters, each component has a login of its own for a topic, and the place of a worker in the topic is called like its login. */
const users = (app: App, topic: string) => Object.entries(app.components).filter(([, c]) => c.uses?.includes(topic)).map(([name]) => `${app.name}-${name}`)
export function addressFor(store: Store | undefined, login: string): string | undefined {
  if (store?.type !== 'topic') return store?.url
  const url = new URL(store.url)
  url.username = login
  return url.href
}

/** The same stream as in our clusters, and a place in it for each worker. Making them again changes nothing. */
async function places(app: App, topic: Store): Promise<void> {
  await stream(topic.url, topic.name)
  for (const [name, component] of Object.entries(app.components)) if (component.type === 'worker' && component.uses?.includes(topic.name)) await consumer(topic.url, topic.name, `${app.name}-${name}`)
}

/** The data for trying things out, put in once, after the app has made its tables. The database itself remembers that it has them. */
export function testData(folder: string, store: Store): boolean {
  const file = join(folder, 'tables', 'test-data.sql')
  if (store.type !== 'database' || !existsSync(file)) return false
  const { username, password } = new URL(store.url)
  const psql = (input: string) => spawnSync('docker', ['exec', '--interactive', '--env', 'PGPASSWORD', store.container, 'psql', '--host', '127.0.0.1', '--username', username, '--dbname', 'app', '--quiet', '--tuples-only', '--no-align', '--set', 'ON_ERROR_STOP=1', '--single-transaction'], { input, encoding: 'utf8', env: { ...process.env, PGPASSWORD: password } })
  if (psql("SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = 'app'").stdout.trim() === 'has test data') return false
  const { status, stderr } = psql(`${readFileSync(file, 'utf8')}\n;COMMENT ON DATABASE app IS 'has test data';`)
  if (status !== 0) throw onLaptop(`tables/test-data.sql does not fit the tables: ${stderr.trim().split('\n')[0]}`, 'Mend it, then: pave app run --fresh')
  return true
}

const lives = (pid: number) => { try { return process.kill(pid, 0) } catch { return false } }
/** By their ids, so that a run that ends late never stops what a new one has started. */
export const stop = (containers: string[]) => { if (containers.length) docker('stop', '-t', '5', ...containers) }
export function stopAll(app: string): number {
  // Without Docker on this laptop there is no answer at all, and nothing to stop.
  const there = docker('ps', '--quiet', '--filter', `label=dev.pavedroads.app=${app}`).stdout?.split('\n').filter(Boolean) ?? []
  stop(there)
  return there.length
}
/** For --fresh: the data of last time goes, of this app only, and never the data of a run that lives. */
export function forget(app: App): void {
  const names = Object.keys(app.resources ?? {})
  nobodyElse(app, names)
  for (const name of names) { docker('rm', '--force', containerOf(app.name, name)); docker('volume', 'rm', '--force', containerOf(app.name, name)) }
}
