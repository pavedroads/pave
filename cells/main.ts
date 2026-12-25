// The cell maker: what stands in Git becomes true in OpenRiti. It makes and changes, and it closes doors. It never takes an app away.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { bind, check, freeze, placeOf, plates, sharedOf, wishOf } from './cells.ts'
import type { Cell, Shared, State, Thing, Wish } from './cells.ts'
import { apply, get, list, remove, why } from './kube.ts'
import { mark } from './names.ts'
import { untar } from './tar.ts'

const ME = 'pave-cells', SPACE = 'pavedroads', FLUX = process.env.FLUX_NAMESPACE ?? 'flux-system'
const SOURCES = [['GitRepository', 'deployments'], ['GitRepository', 'guardrails'], [process.env.TYPES_FROM ?? 'GitRepository', 'golden-paths']]
const AGAIN = 4 * 60_000          // everything is written again after four minutes, so a change by hand is gone within five

type Source = { digest: string; files: Map<string, string> }
const sources = new Map<string, Source>()
const written = new Map<string, { mark: string; at: number }>()
const troubles = new Map<string, string>()

/** Takes what Flux fetched and checked. When Flux has nothing new, or nothing at all, the last good files stay. */
async function look(kind: string, name: string): Promise<void> {
  // To try it without Flux: FOLDER holds apps/, partners/ and types/.
  const folder = process.env.FOLDER
  if (folder) {
    const names = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.yaml'))
    sources.set(name, { digest: '', files: new Map(names.map(file => [file, readFileSync(`${folder}/${file}`, 'utf8')])) })
    return
  }
  const artifact = (await get('source.toolkit.fluxcd.io/v1', kind, FLUX, name))?.status?.artifact
  if (!artifact && !sources.has(name)) throw new Error('Flux has not fetched it yet')
  if (!artifact || sources.get(name)?.digest === artifact.digest) return
  const answer = await fetch(artifact.url, { signal: AbortSignal.timeout(30_000) })
  if (!answer.ok) throw new Error(`${name}: Flux answers ${answer.status}`)
  const packed = new Uint8Array(await answer.arrayBuffer())
  if (`sha256:${createHash('sha256').update(packed).digest('hex')}` !== artifact.digest) throw new Error(`${name}: the archive is not the one that Flux named`)
  sources.set(name, { digest: artifact.digest, files: untar(packed) })
  console.log(`${name}: ${artifact.revision}`)
}

const under = (source: string, folder: string) => [...sources.get(source)!.files].filter(([path]) => path.startsWith(`${folder}/`) && path.endsWith('.yaml'))

function shared(): Shared {
  const read = (source: string, folder: string) => under(source, folder).map(([, text]) => parse(text))
  return sharedOf(read('golden-paths', 'types'), read('guardrails', 'partners'), process.env.REGISTRY!, process.env.COPIES)
}

/** The cluster holds the newest version of each type. Older ones live on inside the releases that use them. */
function newest(types: Record<string, Thing>): Thing[] {
  const by = new Map<string, Thing>()
  for (const key of Object.keys(types).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) by.set(types[key].metadata.name, types[key])
  return [...by.values()]
}

async function put(thing: Thing): Promise<void> {
  const key = `${thing.kind}/${thing.metadata.name}`, now = mark(thing), before = written.get(key)
  if (before?.mark === now && Date.now() - before.at < AGAIN) return
  await apply(thing, ME)
  written.set(key, { mark: now, at: Date.now() })
}

/** What is in the cluster: the state of each place, and every door that is open. */
type Seen = { states: Map<string, Thing>; doors: Thing[] }

/** One place: writes what it should be, then what it is right now. A broken file stops here and stops nothing else. */
async function place(cell: Cell, all: Shared, { states, doors }: Seen, name: Map<string, Thing>, pullRequest?: number): Promise<void> {
  check(cell, all)
  // No door for staff before the entrance for staff asks for a sign-in: it would be open to everybody.
  const where = { ...placeOf(cell, pullRequest), staff: process.env.STAFF_DOOR === 'yes' }, { release, objects } = freeze(cell, all, where)
  for (const plate of plates(cell, all, where)) {
    const key = `${plate.kind}/${plate.metadata.name}`, other = name.get(key)?.metadata.labels['pavedroads.dev/app']
    if (other && other !== cell.app) throw new Error(`"${plate.metadata.name}" belongs to the app ${other} already. Rename the component`)
    if (!other) name.set(key, plate)
  }
  for (const thing of objects) await put(thing)
  const id = `pave-release-${where.project}-${cell.environment}`
  await put({
    apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: id, namespace: SPACE, labels: { 'pavedroads.dev/release': 'yes', 'pavedroads.dev/app': cell.app } },
    data: { wish: JSON.stringify(wishOf(cell, release, where)) }
  })
  const seen = states.get(id)
  if (!seen?.data?.state) return                                                          // the release controller has not said a word yet
  if (seen.metadata.annotations?.['pavedroads.dev/by-hand']) return                      // somebody works here by hand
  const things = bind(cell, release, JSON.parse(seen.data.state) as State, all, where)
  for (const thing of things) await put(thing)
  // A door that the file names no more has to close, and OpenRiti closes it only when its binding goes.
  const open = new Set(things.filter(thing => thing.kind === 'EndpointReleaseBinding').map(thing => thing.metadata.name))
  for (const { spec, metadata } of doors) {
    if (spec.owner.projectName !== where.project || spec.environment !== cell.environment || open.has(metadata.name)) continue
    await remove('openriti.dev/v1alpha1', 'EndpointReleaseBinding', SPACE, metadata.name)
    written.delete(`EndpointReleaseBinding/${metadata.name}`)
    console.log(`${metadata.name}: closed`)
  }
}

async function attempt(what: string, work: () => Promise<void>): Promise<void> {
  try {
    await work()
    if (troubles.delete(what)) console.log(`${what}: fine again`)
  } catch (error) {
    const text = why(error)
    if (troubles.get(what) !== text) console.error(`${what}: ${text}`)
    troubles.set(what, text)
  }
}

async function round(): Promise<void> {
  for (const [kind, name] of SOURCES) await attempt(name, () => look(kind, name))
  if (sources.size < SOURCES.length) return
  const all = shared(), name = new Map<string, Thing>()
  for (const type of newest(all.types)) await attempt(type.metadata.name, () => put(type))
  const maps = await list('v1', 'ConfigMap', SPACE, 'pavedroads.dev/release=yes')
  const seen: Seen = { states: new Map(maps.map(map => [map.metadata.name, map])), doors: await list('openriti.dev/v1alpha1', 'EndpointReleaseBinding', SPACE) }
  const order = ['development', 'staging', 'production']
  const cells = under('deployments', 'apps').map(([path, text]) => ({ path, text, at: path.match(/^apps\/([a-z0-9-]+)\/([a-z]+)\.yaml$/) }))
    .sort((a, b) => order.indexOf(a.at?.[2] ?? '') - order.indexOf(b.at?.[2] ?? ''))
  // An app runs on when its file is gone, and Platform has to hear about it.
  for (const map of maps) {
    const { app, environment } = JSON.parse(map.data?.wish ?? '{}') as Partial<Wish>, path = `apps/${app}/${environment}.yaml`
    if (!order.includes(environment ?? '') || cells.some(cell => cell.path === path) || JSON.parse(map.data.state ?? '{}').step === 'retired') continue
    await attempt(path, async () => { throw new Error('the file is gone. The app runs on') })
  }
  for (const { path, text, at } of cells) {
    await attempt(path, async () => {
      const cell = parse(text) as Cell
      if (!at || !order.includes(at[2]) || cell.app !== at[1] || cell.environment !== at[2]) throw new Error('the file does not stand where its app and environment say')
      await place(cell, all, seen, name)
    })
  }
  for (const map of await list('v1', 'ConfigMap', SPACE, 'pavedroads.dev/preview=yes')) await attempt(map.metadata.name, () => preview(map, all, seen, name))
  for (const plate of name.values()) await attempt(`${plate.kind}/${plate.metadata.name}`, () => put(plate))
  // What went wrong stands where Pave can read it and open an issue.
  await put({
    apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: ME, namespace: SPACE, labels: { 'pavedroads.dev/cells': 'yes' } },
    data: { troubles: JSON.stringify(Object.fromEntries([...troubles].filter(([what]) => what !== 'round'))) }
  })
}

/** A preview comes from its pull request and not from Git, and it is the only app that is taken away: when it is closed or its week is over. */
async function preview(map: Thing, all: Shared, seen: Seen, name: Map<string, Thing>): Promise<void> {
  const { cell, number, until } = map.data as Record<string, string>
  if (!cell || !/^\d{1,5}$/.test(number) || Number.isNaN(Date.parse(until))) throw new Error('a preview needs cell, number and until')
  const what = { ...(parse(cell) as Cell), environment: 'preview' }
  const project = placeOf(what, Number(number)).project
  if (Date.parse(until) > Date.now()) return place(what, all, seen, name, Number(number))
  await remove('openriti.dev/v1alpha1', 'Project', SPACE, project)
  await remove('v1', 'ConfigMap', SPACE, `pave-release-${project}-preview`)
  await remove('v1', 'ConfigMap', SPACE, map.metadata.name)
  for (const key of written.keys()) if (key.includes(`/${project}`) || key.includes(`pave-release-${project}-`)) written.delete(key)
}

while (true) {
  await attempt('round', round)
  await new Promise(done => setTimeout(done, 5_000))
}
