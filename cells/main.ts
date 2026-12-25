// The cell maker: what stands in Git becomes true in OpenRiti. It makes and changes, and it closes doors. It never takes an app away.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { bind, check, freeze, hostsOf, placeOf, plates, sharedOf, wishOf } from './cells.ts'
import type { Cell, Shared, State, Thing, Wish } from './cells.ts'
import { apply, get, list, remove, why } from './kube.ts'
import { read } from './read.ts'
import { untar } from './tar.ts'
import { writer } from './writer.ts'

const ME = 'pave-cells', SPACE = 'pavedroads', FLUX = process.env.FLUX_NAMESPACE ?? 'flux-system'
const SOURCES = [['GitRepository', 'deployments'], ['GitRepository', 'guardrails'], [process.env.TYPES_FROM ?? 'GitRepository', 'golden-paths']]
const EVERY = Number(process.env.EVERY_SECONDS ?? 5) * 1000

type Source = { digest: string; files: Map<string, string> }
const sources = new Map<string, Source>()
const { put, forget } = writer(thing => apply(thing, ME))
const troubles = new Map<string, string>()
let keys: string | undefined
let lastGood: Shared | undefined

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
  const all = (source: string, folder: string) => under(source, folder).map(([path, text]) => {
    try {
      const thing = parse(text)
      if (!thing) throw new Error('it is empty')
      return thing
    } catch (error) { throw new Error(`${path}: ${why(error)}`) }
  })
  return sharedOf(all('golden-paths', 'types'), all('guardrails', 'partners'), process.env.REGISTRY!, process.env.COPIES, keys)
}

/** The public keys of the clusters stand in Pave's settings. When those are gone, the last ones count, because without keys an app turns every other app away. */
async function lookAtKeys(): Promise<void> {
  keys ??= (await get('v1', 'ConfigMap', SPACE, ME))?.data?.keys
  await attempt('pave-settings', async () => {
    const fresh = (await get('v1', 'ConfigMap', 'pave', 'pave-settings'))?.data?.['clusters.jwks.json']
    if (!fresh) throw new Error(`the public keys of the clusters are missing in Pave's settings. ${keys ? 'The last ones stay' : 'No app can check yet who calls it'}`)
    JSON.parse(fresh)
    keys = fresh
  })
}

/** The cluster holds the newest version of each type. Older ones live on inside the releases that use them. */
function newest(types: Record<string, Thing>): Thing[] {
  const by = new Map<string, Thing>()
  for (const key of Object.keys(types).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) by.set(types[key].metadata.name, types[key])
  return [...by.values()]
}

/** What is in the cluster: the state of each place, and every door that is open. */
type Seen = { states: Map<string, Thing>; doors: Thing[] }
/** Who has which name: the name plates of all apps, and the app behind each address. */
type Names = { plates: Map<string, Thing>; hosts: Map<string, string> }

/** One place: writes what it should be, then what it is right now. A broken file stops here and stops nothing else. */
async function place(cell: Cell, all: Shared, { states, doors }: Seen, names: Names, pullRequest?: number): Promise<void> {
  check(cell, all)
  // No door for staff before the entrance for staff asks for a sign-in: it would be open to everybody.
  const where = { ...placeOf(cell, pullRequest), staff: process.env.STAFF_DOOR === 'yes' }, { release, objects } = freeze(cell, all, where)
  for (const plate of plates(cell, all, where)) {
    const key = `${plate.kind}/${plate.metadata.name}`, other = names.plates.get(key)?.metadata.labels['pavedroads.dev/app']
    if (other && other !== cell.app) throw new Error(`"${plate.metadata.name}" belongs to the app ${other} already. Rename the component`)
    if (!other) names.plates.set(key, plate)
  }
  for (const host of hostsOf(cell, where)) {
    const other = names.hosts.get(host) ?? cell.app
    if (other !== cell.app) throw new Error(`the address "${host}" belongs to the app ${other} already. Rename the component`)
    names.hosts.set(host, other)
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
    forget(`EndpointReleaseBinding/${metadata.name}`)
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

/** Our own words about an app. When a person spoiled them, we write them again below, so they stop nobody. */
function wishIn(map: Thing): Partial<Wish> {
  try { return JSON.parse(map.data.wish) } catch { return {} }
}

async function round(): Promise<void> {
  await lookAtKeys()
  for (const [kind, name] of SOURCES) await attempt(name, () => look(kind, name))
  if (sources.size < SOURCES.length) return
  // One broken file of partners or types must not stop a way back for everybody. So the last good ones count.
  await attempt('types and partners', async () => { lastGood = shared() })
  if (!lastGood) return
  const all = lastGood
  for (const type of newest(all.types)) await attempt(type.metadata.name, () => put(type))
  const maps = await list('v1', 'ConfigMap', SPACE, 'pavedroads.dev/release=yes')
  const seen: Seen = { states: new Map(maps.map(map => [map.metadata.name, map])), doors: await list('openriti.dev/v1alpha1', 'EndpointReleaseBinding', SPACE) }
  const order = ['development', 'staging', 'production']
  const cells = under('deployments', 'apps').map(([path, text]) => ({ path, text, at: path.match(/^apps\/([a-z0-9-]+)\/([a-z]+)\.yaml$/) }))
    .sort((a, b) => order.indexOf(a.at?.[2] ?? '') - order.indexOf(b.at?.[2] ?? ''))
  // The address with an app's own name belongs to that app, whoever comes first.
  const names: Names = { plates: new Map(), hosts: new Map(cells.map(({ at }) => [at?.[1] ?? '', at?.[1] ?? ''])) }
  // An app runs on when its file is gone, and Platform has to hear about it.
  for (const map of maps) {
    const { app, environment } = wishIn(map), path = `apps/${app}/${environment}.yaml`
    if (!order.includes(environment ?? '') || cells.some(cell => cell.path === path)) continue
    await attempt(path, async () => { if (JSON.parse(map.data.state ?? '{}').step !== 'retired') throw new Error('the file is gone. The app runs on') })
  }
  for (const { path, text, at } of cells) {
    await attempt(path, async () => {
      if (!at || !order.includes(at[2])) throw new Error('a cell file stands under apps/, in the folder of its app, and is called like its environment')
      await place(read(`deployments/${path}`, text), all, seen, names)
    })
  }
  for (const map of await list('v1', 'ConfigMap', SPACE, 'pavedroads.dev/preview=yes')) await attempt(map.metadata.name, () => preview(map, all, seen, names))
  for (const plate of names.plates.values()) await attempt(`${plate.kind}/${plate.metadata.name}`, () => put(plate))
  // What went wrong stands where Pave can read it and open an issue. The keys stand beside it for the next start.
  await put({
    apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: ME, namespace: SPACE, labels: { 'pavedroads.dev/cells': 'yes' } },
    data: { troubles: JSON.stringify(Object.fromEntries([...troubles].filter(([what]) => what !== 'round'))), ...(keys ? { keys } : {}) }
  })
}

/** A preview comes from its pull request and not from Git, and it is the only app that is taken away: when it is closed or its week is over. */
async function preview(map: Thing, all: Shared, seen: Seen, names: Names): Promise<void> {
  const { cell, number, until } = map.data as Record<string, string>
  if (!cell || !/^\d{1,5}$/.test(number) || Number.isNaN(Date.parse(until))) throw new Error('a preview needs cell, number and until')
  const what = read(`${map.metadata.name}.yaml`, cell)
  if (what.environment !== 'preview') throw new Error('this is no preview')
  const project = placeOf(what, Number(number)).project
  if (Date.parse(until) > Date.now()) return place(what, all, seen, names, Number(number))
  await remove('openriti.dev/v1alpha1', 'Project', SPACE, project)
  await remove('v1', 'ConfigMap', SPACE, `pave-release-${project}-preview`)
  await remove('v1', 'ConfigMap', SPACE, map.metadata.name)
  forget(`/${project}`, `pave-release-${project}-`)
}

while (true) {
  await attempt('round', round)
  await new Promise(done => setTimeout(done, EVERY))
}
