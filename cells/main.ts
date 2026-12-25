// The cell maker: what stands in Git becomes true in OpenRiti. It makes and changes, and it closes doors. It never takes an app away.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { bind, check, freeze, hostsOf, only, placeOf, plates, sharedOf, wishOf } from './cells.ts'
import type { Cell, Place, Shared, State, Thing, Wish } from './cells.ts'
import { apply, endWhenTold, get, list, remove, why } from './kube.ts'
import { read } from './read.ts'
import { untar } from './tar.ts'
import { writer } from './writer.ts'

const ME = 'pave-cells', SPACE = 'pavedroads', FLUX = process.env.FLUX_NAMESPACE ?? 'flux-system'
const SOURCES = [['GitRepository', 'deployments'], ['GitRepository', 'guardrails'], [process.env.TYPES_FROM ?? 'GitRepository', 'golden-paths']]
const EVERY = Number(process.env.EVERY_SECONDS ?? 5) * 1000, LAST_GOOD = `${ME}-last-good`

type Source = { digest: string; files: Map<string, string> }
const sources = new Map<string, Source>()
const { put, forget } = writer(thing => apply(thing, ME))
const troubles = new Map<string, string>()
let keys: string | undefined
let good: Files | undefined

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

const under = (source: string, folder: string) => {
  const found = sources.get(source)
  if (!found) throw new Error(`Flux has not fetched ${source} yet`)
  return [...found.files].filter(([path]) => path.startsWith(`${folder}/`) && path.endsWith('.yaml'))
}

/** The files of types and of partners that could all be read, by their paths. */
type Files = { types: [path: string, text: string][]; partners: [path: string, text: string][] }
function sharedIn({ types, partners }: Files): Shared {
  const all = (files: Files['types']) => files.map(([path, text]) => {
    try {
      const thing = parse(text)
      if (!thing) throw new Error('it is empty')
      return thing
    } catch (error) { throw new Error(`${path}: ${why(error)}`) }
  })
  return sharedOf(all(types), all(partners), process.env.REGISTRY!, process.env.COPIES, keys)
}

/** One broken file of partners or types must not stop a pause or a way back for everybody. So the last good ones count, and they stand in the cluster, because this program can start anew at any time. */
async function lookAtShared(): Promise<Shared | undefined> {
  let all: Shared | undefined
  await attempt('types and partners', async () => {
    try {
      const fresh = { types: under('golden-paths', 'types'), partners: under('guardrails', 'partners') }
      all = sharedIn(fresh)
      good = fresh
    } catch (error) {
      const kept = good ? undefined : (await get('v1', 'ConfigMap', SPACE, LAST_GOOD))?.data?.files
      if (kept) good = JSON.parse(kept) as Files
      if (!good) throw new Error(`${why(error)}. No app can start, pause or go back before this is mended, because nothing was ever read before`)
      all = sharedIn(good)
      throw error
    }
  })
  if (good) await put({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: LAST_GOOD, namespace: SPACE }, data: { files: JSON.stringify(good) } })
  return all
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
/** Who has which name: the name plates of all apps, and the app behind each address. An address stays with the app that had it first. */
type Names = { plates: Map<string, Thing>; hosts: Map<string, string> }

/** The components and resources of this cell whose name or address another app has already, each with a sentence. */
function clashesOf(cell: Cell, all: Shared, where: Place, names: Names): Map<string, string> {
  const other = (plate: Thing) => names.plates.get(`${plate.kind}/${plate.metadata.name}`)?.metadata.labels['pavedroads.dev/app'] ?? cell.app
  return new Map([...Object.keys(cell.components), ...Object.keys(cell.resources ?? {})].flatMap((name): [string, string][] => {
    const one = only(cell, part => part === name), plate = plates(one, all, where).find(plate => other(plate) !== cell.app)
    if (plate) return [[name, `"${plate.metadata.name}" belongs to the app ${other(plate)} already. Rename ${name}`]]
    const host = hostsOf(one, where).find(host => (names.hosts.get(host) ?? cell.app) !== cell.app)
    return host ? [[name, `the address "${host}" belongs to the app ${names.hosts.get(host)} already. ${host === where.project ? 'This app needs another name' : `Rename ${name}`}`]] : []
  }))
}

/** One place: writes what it should be, then what it is right now. A broken file stops here and stops nothing else. */
async function place(cell: Cell, all: Shared, { states, doors }: Seen, names: Names, pullRequest?: number): Promise<void> {
  check(cell, all)
  // No door for staff before the entrance for staff asks for a sign-in: it would be open to everybody.
  const where = { ...placeOf(cell, pullRequest), staff: process.env.STAFF_DOOR === 'yes' }
  const id = `pave-release-${where.project}-${cell.environment}`, seen = states.get(id), clashes = clashesOf(cell, all, where, names), [clash] = clashes.values()
  // Whoever had a name first keeps it. So a newcomer is refused as a whole. What runs already takes no new version, and keeps its shares, its pause and its way back.
  if (clash && !seen?.data?.state) throw new Error(clash)
  const mine = only(cell, name => !clashes.has(name)), { release, objects } = freeze(cell, all, where)
  for (const plate of plates(mine, all, where)) names.plates.set(`${plate.kind}/${plate.metadata.name}`, names.plates.get(`${plate.kind}/${plate.metadata.name}`) ?? plate)
  for (const host of [cell.app, ...hostsOf(mine, where)]) names.hosts.set(host, names.hosts.get(host) ?? cell.app)
  if (!clash) {
    for (const thing of objects) await put(thing)
    await put({
      apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: id, namespace: SPACE, labels: { 'pavedroads.dev/release': 'yes', 'pavedroads.dev/app': cell.app } },
      data: { wish: JSON.stringify(wishOf(cell, release, where)) }
    })
  }
  if (!seen?.data?.state) return                                                          // the release controller has not said a word yet
  if (seen.metadata.annotations?.['pavedroads.dev/by-hand']) return                      // somebody works here by hand
  const state = JSON.parse(seen.data.state) as State, things = bind(mine, clash ? state.main ?? release : release, state, all, where)
  for (const thing of things) await put(thing)
  // A door that the file names no more has to close, and OpenRiti closes it only when its binding goes.
  const open = new Set(things.filter(thing => thing.kind === 'EndpointReleaseBinding').map(thing => thing.metadata.name))
  for (const { spec, metadata } of doors) {
    if (spec.owner.projectName !== where.project || spec.environment !== cell.environment || open.has(metadata.name)) continue
    await remove('openriti.dev/v1alpha1', 'EndpointReleaseBinding', SPACE, metadata.name)
    forget(`EndpointReleaseBinding/${metadata.name}`)
    console.log(`${metadata.name}: closed`)
  }
  if (clash) throw new Error(`${clash}. Until then the version that runs goes on, and no new one starts`)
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

/** What went wrong stands where Pave can read it and open an issue, also when nothing else could be done. The keys stand beside it for the next start. */
const tell = () => put({
  apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: ME, namespace: SPACE, labels: { 'pavedroads.dev/cells': 'yes' } },
  data: { troubles: JSON.stringify(Object.fromEntries([...troubles].filter(([what]) => what !== 'round'))), ...(keys ? { keys } : {}) }
})

async function round(): Promise<void> {
  await lookAtKeys()
  for (const [kind, name] of SOURCES) await attempt(name, () => look(kind, name))
  const all = await lookAtShared()
  if (all && sources.has('deployments')) await places(all)
  await tell()
}

async function places(all: Shared): Promise<void> {
  for (const type of newest(all.types)) await attempt(type.metadata.name, () => put(type))
  const maps = await list('v1', 'ConfigMap', SPACE, 'pavedroads.dev/release=yes')
  const seen: Seen = { states: new Map(maps.map(map => [map.metadata.name, map])), doors: await list('openriti.dev/v1alpha1', 'EndpointReleaseBinding', SPACE) }
  // What runs comes before what is new, so that a newcomer can take no name away.
  const order = ['development', 'staging', 'production'], runs = (at?: string[] | null) => Number(!!seen.states.get(`pave-release-${at?.[1]}-${at?.[2]}`)?.data?.state)
  const cells = under('deployments', 'apps').map(([path, text]) => ({ path, text, at: path.match(/^apps\/([a-z0-9-]+)\/([a-z]+)\.yaml$/) }))
    .sort((a, b) => runs(b.at) - runs(a.at) || order.indexOf(a.at?.[2] ?? '') - order.indexOf(b.at?.[2] ?? ''))
  const names: Names = { plates: new Map(), hosts: new Map() }
  for (const wish of maps.map(wishIn)) for (const host of wish.hosts ?? []) if (!names.hosts.has(host)) names.hosts.set(host, wish.app!)
  // An app runs on when its file is gone, and Platform has to hear about it.
  for (const map of maps) {
    const { app, environment } = wishIn(map), path = `apps/${app}/${environment}.yaml`
    if (!order.includes(environment ?? '') || cells.some(cell => cell.path === path)) continue
    await attempt(path, async () => { if (JSON.parse(map.data.state ?? '{}').step !== 'retired') throw new Error('the file is gone. The app runs on') })
  }
  for (const { path, text, at } of cells) {
    await attempt(path, async () => {
      if (!at || !order.includes(at[2])) throw new Error('a cell file stands under apps/, in the folder of its app, and is called like its environment')
      await place(read(`platform-deployments/${path}`, text), all, seen, names)
    })
  }
  for (const map of await list('v1', 'ConfigMap', SPACE, 'pavedroads.dev/preview=yes')) await attempt(map.metadata.name, () => preview(map, all, seen, names))
  for (const plate of names.plates.values()) await attempt(`${plate.kind}/${plate.metadata.name}`, () => put(plate))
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

endWhenTold()
while (true) {
  await attempt('round', round)
  await new Promise(done => setTimeout(done, EVERY))
}
