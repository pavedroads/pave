// Turns a cell file into OpenRiti's objects. Nothing in here talks to a cluster: the same input gives the same objects.
import { cellNamespace, mark, partnerPort } from './names.ts'

export type Part = {
  type: string
  schedule?: string
  openTo?: string[] | Record<string, string[]>
  calls?: string[]
  uses?: string[]
  settings?: Record<string, string | number | boolean>
  secrets?: string[]
  objectives?: { availability?: string; within?: string }
  copies?: number
  size?: string
  paused?: string
}
export type Store = { type: string; keep?: string; size?: string }
export type Cell = {
  apiVersion: string; kind: string; app: string; environment: string; version: string; image: string; record: string
  owner: string; tier: string; data: string
  components: Record<string, Part>
  resources?: Record<string, Store>
  paused?: string
}
/** What decides where an app answers. */
export type Opens = Pick<Cell, 'app' | 'environment' | 'components'>
export type Thing = { apiVersion: string; kind: string; metadata: { name: string; namespace?: string; [key: string]: any }; spec?: any; data?: any; status?: any }

/** What is the same for every app: the types of platform-golden-paths, the partners of security-guardrails, and where images and copies are. */
export type Shared = {
  registry: string
  types: Record<string, Thing>              // "answers 3.1.0" -> the file of that type
  partners: Record<string, string[]>        // "bank" -> the environments in which it has an address
  copies?: { endpoint: string; host: string; address: string; port: number; bucket: string }
  keys?: Record<string, string>             // "production" -> the public keys of that cluster, with which an app checks who calls it
}

/** Reads types, partners, the store for copies ("endpoint address bucket") and the public keys of the clusters (`clusters.jwks.json` of Pave). The cell maker and `show.ts` start with this. */
export function sharedOf(types: Thing[], partners: { name: string; addresses: Record<string, string[]> }[], registry: string, copies = '', keys?: string): Shared {
  const [endpoint, address, bucket] = copies.split(' ')
  const at = endpoint ? new URL(endpoint) : undefined
  return {
    registry,
    types: Object.fromEntries(types.map(type => [`${type.metadata.name.slice('paved-'.length)} ${type.metadata.annotations['pavedroads.dev/version']}`, type])),
    partners: Object.fromEntries(partners.map(p => [p.name, Object.keys(p.addresses).filter(place => p.addresses[place].length > 0)])),
    ...(at ? { copies: { endpoint, host: at.hostname, address, port: Number(at.port || (at.protocol === 'https:' ? 443 : 80)), bucket } } : {}),
    ...(keys ? { keys: Object.fromEntries(Object.entries(JSON.parse(keys) as Record<string, { keys: unknown[] }>).map(([cluster, { keys }]) => [cluster, JSON.stringify({ keys })])) } : {})
  }
}

/** One release of an app in one place: the names of its frozen objects, and what its resources need to know. */
export type Release = {
  id: string; version: string; image: string; record: string
  parts: Record<string, { kind: string; main: string; next: string; uses: string[] }>
}

/** How far a release is. The release controller writes it. It is the only thing that does not stand in Git. */
export type State = {
  main: Release | null                 // the main line runs this
  next: Release | null                 // the second line runs this, while a release is under way
  step: string
  since: string
  ill: string                          // since when something is not up, or ''
  mute: boolean                        // OpenRiti says nothing about this app, or can't reach its cluster
  falls: number                        // how often something fell in this step
  share: number                        // of 100 calls, how many go to `next`
  open: boolean                        // false until a first release was healthy for ten minutes
  mainHasNext: boolean                 // the main line runs the new version already, before `main` says so
  workers: 'old' | 'one' | 'new'
  was: Record<string, number>          // of 100 calls, how many the old version failed before it lost them
  wasSlow: Record<string, number>      // the seconds in which it answered 95 of 100 of them
  healthy: Release[]                   // what ran healthy, newest first: see `remember`
  refused: string[]                    // releases that did worse. They stay away until Git named what runs
  held: boolean                        // somebody went back, and Git still names the other version
  goOn: boolean                        // an approver said yes to going on with few calls
  paused: string[]                     // components, or "*" for the whole app
  lines: string[]                      // those of them that the cell file names
  runs: Record<string, { once: string; asked: string; number: number }>
  asked: string                        // the last thing a person asked for
  key?: string                         // the last use of the emergency key that we heard of
}

export function firstState(now: string): State {
  return {
    main: null, next: null, step: 'new', since: now, ill: '', mute: false, falls: 0, share: 0, open: false, mainHasNext: false, workers: 'old',
    was: {}, wasSlow: {}, healthy: [], refused: [], held: false, goOn: false, paused: [], lines: [], runs: {}, asked: ''
  }
}

const SPACE = 'pavedroads'
const API = 'openriti.dev/v1alpha1'
const DOORS = { app: '1.1.0', inside: '1.0.0', public: '1.0.0', staff: '1.0.0', 'partner-callback': '1.0.0' }
const STEM: Record<string, string> = { api: 'answers', web: 'answers', worker: 'worker', job: 'job', custom: 'custom' }
const WORKLOAD: Record<string, string> = { answers: 'deployment', worker: 'deployment', custom: 'deployment', job: 'cronjob' }
const PORT: Record<string, number> = { database: 5432, topic: 4222, files: 8333 }
const NEVER = '0 0 1 1 *'
// The emergency key answers at by-hand.production., and `pave-releases` takes over what it says there. So nobody else may answer at that address.
export const KEY = 'by-hand'
// The second line and the services of a database have names of their own. Inside a cell the last one to write a name wins, so nobody else may take them.
const TAKEN = /-(next|rw|ro|r)$/

const word = (thing: { type: string }) => thing.type.split(' ')[0]
const stemOf = (part: Part) => STEM[word(part)]
const upper = (name: string) => name.toUpperCase().replaceAll('-', '_')
const meta = (name: string, app: string) => ({ name, namespace: SPACE, labels: { 'pavedroads.dev/app': app } })

/** "500 ms", "1 s", "5 minutes" or "1 hour" in seconds. */
export function seconds(text: string): number {
  const [amount, unit] = text.split(' ')
  return Number(amount) * (unit === 'ms' ? 0.001 : unit === 's' ? 1 : unit.startsWith('minute') ? 60 : 3600)
}

/**
 * The app under its name in OpenRiti, and whom it calls. A preview has the number of its pull request in it: refunds-pr-41.
 * `front` is the component behind the app's own address: web, or else api. Before production it answers there also when its file opens nothing,
 * because the team and Pave have to look at it (`look`). Not when the company's sign-in has to stand before it.
 */
export type Place = { project: string; callsFrom: string[]; callsTo: string; production: boolean; front?: string; look?: boolean; staff?: boolean }
export function placeOf(cell: Opens, pullRequest?: number): Place {
  const front = ['web', 'api'].find(name => cell.components[name]), production = cell.environment === 'production'
  if (cell.environment === 'preview') return { project: `${cell.app}-pr-${pullRequest}`, callsFrom: ['preview'], callsTo: 'development', production, front }
  const callsFrom = cell.environment === 'development' ? ['development', 'preview'] : [cell.environment]
  return { project: cell.app, callsFrom, callsTo: cell.environment, production, front, look: !production && !!front && !staff(cell.components[front]) }
}

/** What the file says is stopped. While the line stands there, nothing starts it. */
export const pausedIn = (cell: Cell): string[] => [...(cell.paused ? ['*'] : []), ...Object.keys(cell.components).filter(name => cell.components[name].paused)]

/** Refuses what can't run together. What the words of a file mean was checked before, in `read.ts`. */
export function check(cell: Cell, shared: Shared): void {
  const no = (text: string) => { throw new Error(`${cell.app}/${cell.environment}: ${text}`) }
  // The pass for a called app carries its name, and the clusters themselves take passes for "k3s".
  if (cell.app === 'k3s' || Object.values(cell.components).some(part => part.calls?.includes('k3s'))) no('no app can be called k3s. The passes of whoever calls it would open Kubernetes')
  for (const [name, part] of Object.entries(cell.components)) {
    if (!shared.types[`${stemOf(part)} ${part.type.split(' ')[1]}`]) no(`${name}: there is no type "${part.type}"`)
    if (`${cell.app}-pr-99999-${name}-next`.length > 52 || TAKEN.test(name)) no(`${name}: take a shorter name that does not end in -next, -rw, -ro or -r`)
    if (cell.resources?.[name]) no(`${name} is a component and a resource. One of them needs another name`)
    if ((staff(part) ?? '').length > 63) no(`${name}: openTo names too many teams for one label. Take staff, or fewer teams`)
    for (const other of part.uses ?? []) {
      if (cell.resources?.[other]) continue
      if (!cell.components[other] || other === name) no(`${name} uses "${other}", which is not in this app`)
      if (!answers(cell.components[other])) no(`${name} uses ${other}, and a ${word(cell.components[other])} answers nobody. Give it work through a topic`)
    }
  }
  for (const [name, store] of Object.entries(cell.resources ?? {})) {
    if (!shared.types[store.type]) no(`${name}: there is no type "${store.type}"`)
    if (`${cell.app}-pr-99999-${name}`.length > 50 || TAKEN.test(name)) no(`${name}: take a shorter name that does not end in -next, -rw, -ro or -r`)
  }
  if (hostsOf(cell, placeOf(cell)).includes(KEY)) no(`no app can answer at "${KEY}". That is the address of the emergency key`)
  const names = Object.entries(cell.components).flatMap(([name, part]) => doorsOf(name, part, placeOf(cell)).map(door => door.name))
  const twice = names.find((name, i) => names.indexOf(name) !== i)
  if (twice) no(`two doors would be called ${twice}. One component needs another name`)
}

const doors = (part: Part): Record<string, string[]> =>
  Array.isArray(part.openTo) ? Object.fromEntries(part.openTo.map(who => [who, ['see']])) : part.openTo ?? {}
/** The apps that may call this component. Its own app is one of them when another component of it does. */
const callersOf = (cell: Cell, name: string, part: Part) => [
  ...Object.keys(doors(part)).filter(who => !who.includes('/') && !['public', 'agents', 'staff'].includes(who)),
  ...(Object.values(cell.components).some(({ uses }) => uses?.includes(name)) ? [cell.app] : [])
].sort()
const partners = (part: Part) => Object.keys(doors(part)).filter(who => who.startsWith('partner/')).map(who => who.slice(8)).sort()
/** Who of ours may come in, as one word for the label of the route: staff, or the teams, such as team-checkout.team-settlement. */
const staff = (part: Part) => {
  const who = Object.keys(doors(part)).filter(who => who === 'staff' || who.startsWith('team/')).map(who => who.replace('/', '-')).sort()
  return who.includes('staff') ? 'staff' : who.join('.') || undefined
}

const answers = (part: Part) => ['answers', 'custom'].includes(stemOf(part))

/** Every program that answers has both ports, also without a partner. Otherwise a door that opens or closes would be a new release. */
const endpoints = (part: Part): Record<string, unknown> => answers(part)
  ? { http: { protocol: 'HTTP', port: 8080 }, callback: { protocol: 'HTTP', port: 8082, basePath: '/callbacks' } } : {}

function clockOf(part: Part): Record<string, unknown> {
  if (stemOf(part) !== 'job') return {}
  return { schedule: part.schedule === 'by hand' ? NEVER : part.schedule, within: Math.ceil(seconds(part.objectives?.within ?? '1 hour') / 60) }
}

/** The host of a resource, inside its cell. */
function hostOf(place: Place, environment: string, name: string, store: Store): string {
  return `${place.project}-${name}${word(store) === 'database' ? '-rw' : ''}.${cellNamespace(place.project, environment)}.svc.cluster.local`
}

/**
 * The frozen half of a release: image, calls, uses, settings, secrets and schedule. All of it goes back with a release.
 * In production each component gets it twice, because OpenRiti binds a release to its line.
 */
export function freeze(cell: Cell, shared: Shared, place: Place): { release: Release; objects: Thing[] } {
  const objects: Thing[] = []
  const parts: Release['parts'] = {}
  for (const [name, part] of Object.entries(cell.components)) {
    const stem = stemOf(part), full = `${place.project}-${name}`
    const env: { key: string; value?: string; valueFrom?: unknown }[] = []
    const reach: unknown[] = [], uses: unknown[] = [], passes: string[] = []
    for (const [key, value] of Object.entries(part.settings ?? {})) env.push({ key, value: String(value) })
    for (const called of part.calls ?? []) {
      if (called.startsWith('partner/')) {
        const partner = called.slice(8), host = `${partner}.outward.svc.cluster.local`, port = partnerPort(partner)
        if (!shared.partners[partner]?.includes(cell.environment)) continue        // no address for this place: the way stays closed
        env.push({ key: `${upper(partner)}_URL`, value: `http://${host}:${port}` })
        reach.push({ host, port, cell: 'outward', label: 'pavedroads.dev/gateway', value: 'outward' })
      } else {
        const namespace = cellNamespace(called, place.callsTo), host = `${called}-api.${namespace}.svc.cluster.local`
        env.push({ key: `${upper(called)}_URL`, value: `http://${host}:8080` })
        reach.push({ host, port: 8080, cell: namespace, label: 'pavedroads.dev/component', value: `${called}-api` })
        passes.push(called)
      }
    }
    for (const used of part.uses ?? []) {
      const store = cell.resources?.[used]
      if (!store) {
        // Another component of the same app. It answers inside the cell, and gets the same kind of pass as from another app.
        const namespace = cellNamespace(place.project, cell.environment), host = `${place.project}-${used}.${namespace}.svc.cluster.local`
        env.push({ key: `${upper(used)}_URL`, value: `http://${host}:8080` })
        reach.push({ host, port: 8080, cell: namespace, label: 'pavedroads.dev/component', value: `${place.project}-${used}` })
        if (!passes.includes(cell.app)) passes.push(cell.app)
        continue
      }
      uses.push({ env: `${upper(used)}_URL`, secret: `${place.project}-${used}.${full}` })
      reach.push({
        host: hostOf(place, cell.environment, used, store), port: PORT[word(store)],
        cell: cellNamespace(place.project, cell.environment), label: 'pavedroads.dev/resource', value: `${place.project}-${used}`
      })
    }
    // A preview gets no secret. As on a laptop, each one has a made-up value, so the program starts, and no partner lets it in.
    for (const key of part.secrets ?? []) {
      env.push(cell.environment === 'preview' ? { key, value: 'made-up-for-a-test-copy' } : { key, valueFrom: { secretKeyRef: { name: `${full}-${cell.environment}`, key } } })
    }
    const spec = {
      componentType: { kind: 'ClusterComponentType', name: `${WORKLOAD[stem]}/paved-${stem}`, spec: shared.types[`${stem} ${part.type.split(' ')[1]}`].spec },
      componentProfile: { parameters: { app: cell.app, name: full, part: name, passes, reach, uses, ...clockOf(part) } },
      workload: { container: { image: `${shared.registry}/${cell.app}@${cell.image}`, args: [name], env }, endpoints: endpoints(part) }
    }
    const names = { main: `${full}-${mark(spec)}`, next: '' }
    const about = { annotations: { 'pavedroads.dev/version': cell.version, 'pavedroads.dev/record': cell.record } }
    const owner = { projectName: place.project, componentName: full }
    objects.push({ apiVersion: API, kind: 'ComponentRelease', metadata: { ...meta(names.main, cell.app), ...about }, spec: { owner, ...spec } })
    if (place.production && stem !== 'job') {
      names.next = `${full}-next-${mark(spec)}`
      objects.push({ apiVersion: API, kind: 'ComponentRelease', metadata: { ...meta(names.next, cell.app), ...about }, spec: { owner: { ...owner, releaseLine: `${full}-next` }, ...spec } })
    }
    parts[name] = { kind: stem, ...names, uses: part.uses ?? [] }
  }
  return { release: { id: mark(parts), version: cell.version, image: cell.image, record: cell.record, parts }, objects }
}

/** Name plates. They say what an app has, and nothing that differs between places. One set for each app. */
export function plates(cell: Cell, shared: Shared, place: Place): Thing[] {
  const { app } = cell, { project } = place
  const thing = (kind: string, name: string, spec: unknown): Thing => ({ apiVersion: API, kind, metadata: meta(name, app), spec })
  const out: Thing[] = [thing('Project', project, {
    deploymentPipelineRef: { kind: 'DeploymentPipeline', name: cell.environment === 'preview' ? 'previews' : 'default' },
    type: { kind: 'ClusterProjectType', name: 'paved-app' }, parameters: { app }
  })]
  for (const [name, store] of Object.entries(cell.resources ?? {})) {
    out.push(thing('Resource', `${project}-${name}`, { owner: { projectName: project }, type: { kind: 'ClusterResourceType', name: `paved-${word(store)}` }, parameters: resourceParameters(app, name, store) }))
  }
  for (const [name, part] of Object.entries(cell.components)) {
    const stem = stemOf(part), full = `${project}-${name}`, owner = { projectName: project, componentName: full }
    out.push(thing('Component', full, {
      owner: { projectName: project }, autoDeploy: false,
      componentType: { kind: 'ClusterComponentType', name: `${WORKLOAD[stem]}/paved-${stem}` }, parameters: { app, name: full, part: name, ...clockOf(part) }
    }))
    out.push(thing('Workload', `${full}-workload`, { owner, container: { image: `${shared.registry}/${app}@${cell.image}`, args: [name] }, endpoints: endpoints(part) }))
    if (stem !== 'job') out.push(thing('ReleaseLine', `${full}-next`, { owner, autoDeploy: false }))
    for (const door of doorsOf(name, part, place)) {
      out.push(thing('Endpoint', door.name, { owner, autoDeploy: false, type: { kind: 'ClusterEndpointType', name: `paved-${door.type}` }, ...door.rest }))
    }
  }
  return out
}

const resourceParameters = (app: string, name: string, store: Store) => ({ app, ...(word(store) === 'topic' ? { topic: name } : {}) })

type Door = { name: string; type: 'inside' | 'public' | 'staff' | 'partner-callback'; rest: { visibility: string[]; backendRefs: unknown[]; parameters?: Record<string, string> } }

/** One door for the apps inside, one for the public and their agents, one for our own staff, one for each partner that replies. */
function doorsOf(name: string, part: Part, place: Place): Door[] {
  if (!answers(part)) return []
  const full = `${place.project}-${name}`
  const host = name === place.front ? place.project : `${name}-${place.project}`
  const lines = (endpoint: string) => [
    { name: 'main', kind: 'Component', component: { name: full, endpoint }, weight: 100 },
    { name: 'next', kind: 'Component', component: { name: full, endpoint, releaseLine: `${full}-next` }, weight: 0 }
  ]
  const door = (type: Door['type'], tail: string, visibility: string, endpoint: string, parameters?: Record<string, string>): Door =>
    ({ name: full + tail, type, rest: { visibility: [visibility], backendRefs: lines(endpoint), ...(parameters ? { parameters } : {}) } })
  const inside = door('inside', '', 'project', 'http')
  // A preview has no public door and no partner. Whatever the app opens, its address asks for the company sign-in.
  if (place.callsFrom[0] === 'preview') return stemOf(part) === 'answers' && place.staff !== false ? [inside, door('staff', '-staff', 'internal', 'http', { host, who: 'staff' })] : [inside]
  const who = place.staff === false ? undefined : staff(part)
  return [
    inside,
    ...('public' in doors(part) || 'agents' in doors(part) || (place.look && name === place.front) ? [door('public', '-public', 'external', 'http', { host })] : []),
    ...(who ? [door('staff', '-staff', 'internal', 'http', { host, who })] : []),
    ...partners(part).map(partner => door('partner-callback', `-${partner}`, 'external', 'callback', { host, partner }))
  ]
}

/** The addresses at which an app answers. Two apps must never have the same one. */
export const hostsOf = (cell: Cell, place: Place): string[] =>
  [...new Set(Object.entries(cell.components).flatMap(([name, part]) => doorsOf(name, part, place)).flatMap(door => door.rest.parameters?.host ?? []))]

/**
 * Where a person can open this app here, the best address first, each as it stands in front of our own: desk-payouts.staff.production.
 * First what its file opens to everybody, then what it opens to our own people, and last the front, which answers before production so that the team can look at it.
 * Empty: it has no page here. The doors for agents, for a partner and for other apps are for programs.
 */
export function pagesOf(cell: Opens, place: Place): string[] {
  const everybody: string[] = [], ours: string[] = [], look: string[] = []
  const parts = Object.entries(cell.components).sort(([a], [b]) => Number(b === place.front) - Number(a === place.front))
  for (const [name, part] of parts) for (const { type, rest } of doorsOf(name, part, place)) {
    const host = rest.parameters?.host
    if (type === 'staff') ours.push(`${host}.staff.${place.callsTo}`)
    else if (type === 'public' && 'public' in doors(part)) everybody.push(`${host}.${place.callsTo}`)
    else if (type === 'public' && place.look && name === place.front) look.push(`${host}.${place.callsTo}`)
  }
  return [...everybody, ...ours, ...look]
}

/** The same cell with only these components and resources, or without them. */
export const only = (cell: Cell, keep: (name: string) => boolean): Cell => {
  const some = <T>(all: Record<string, T> = {}) => Object.fromEntries(Object.entries(all).filter(([name]) => keep(name)))
  return { ...cell, components: some(cell.components), resources: some(cell.resources) }
}

/** Which frozen release each line of one component runs now. Both programs ask this, so they can't disagree. */
export function linesOf(state: State, name: string): { kind: string; main?: string; next?: string; changes: boolean } {
  const old = state.main?.parts[name], fresh = state.next?.parts[name]
  const kind = (fresh ?? old ?? state.healthy.map(r => r.parts[name]).find(p => p))?.kind ?? ''
  const changes = !!old && !!fresh && old.main !== fresh.main
  const moved = state.mainHasNext || (kind === 'worker' && state.workers === 'new') || (kind === 'job' && state.share === 100)
  const main = state.next && (moved || !old) ? fresh : old
  const beside = changes && kind !== 'job' && (kind !== 'worker' || state.workers === 'one')
  return { kind, main: main?.main, next: beside ? fresh!.next : undefined, changes }
}

/** One version can have several releases: when the platform changes a type, the store of images or the address of a partner, the same version gets new content. */
export const sameVersion = (a: Release, b: Release): boolean => a.version === b.version && a.image === b.image

/** The last two versions that ran healthy, newest first. After them the newest one as it ran before the platform changed something, if it did. */
export function remember(healthy: Release[], fresh: Release): Release[] {
  const others = healthy.filter(r => r.id !== fresh.id)
  return [fresh, others.find(r => !sameVersion(r, fresh)), others.find(r => sameVersion(r, fresh))].filter(r => !!r)
}

/** Where somebody goes back to: another version, or else the same one with its content of before. */
export function former(state: State): Release | undefined {
  const here = [state.main, state.next].filter(r => !!r), others = state.healthy.filter(r => !here.some(h => h.id === r.id))
  return others.find(r => !here.some(h => sameVersion(h, r))) ?? others[0]
}

/** What the second line holds without a copy, so that a person can go back in the cell itself while nobody else answers. */
function spareOf(state: State, name: string): string | undefined {
  const { main, changes } = linesOf(state, name)
  const good = changes && main === state.next!.parts[name].main ? state.main : former(state)
  return good?.parts[name]?.next || undefined
}

/** The line with the good version of each component, for whoever goes back by hand. It stands on the cell. Empty: there is nothing to go back to. */
export function backOf(state: State): Record<string, 'main' | 'next'> {
  if (state.mainHasNext) return {}
  const good = state.next && state.step !== 'returning' && state.step !== 'returned' ? state.main : former(state) ?? state.next
  const lines = namesIn(state).filter(name => good?.parts[name]?.next).map(name => [name, linesOf(state, name).main === good!.parts[name].main ? 'main' : 'next'])
  return lines.every(([, line]) => line === 'main') && !state.next ? {} : Object.fromEntries(lines)
}

/** Every component that runs, or that ran in one of the last healthy releases. */
export function namesIn(state: State): string[] {
  return [...new Set([state.next, state.main, ...state.healthy].flatMap(r => Object.keys(r?.parts ?? {})))].sort()
}

/** Everything that is true in one place: copies, sizes, doors and owner from the cell file of today, and the releases from the state. */
export function bind(cell: Cell, wish: Release, state: State, shared: Shared, place: Place): Thing[] {
  const out: Thing[] = []
  const { app, environment } = cell, { project } = place
  const add = (kind: string, name: string, spec: unknown) => { out.push({ apiVersion: API, kind, metadata: meta(name, app), spec }) }

  // Who uses what: today's file, and every version that runs or that somebody may go back to.
  const before = former(state)
  const running = [state.main, state.next, before, wish].filter(r => !!r)
  const users = (resource: string, kind?: string) =>
    [...new Set(running.flatMap(r => Object.entries(r.parts)).filter(([, p]) => p.uses.includes(resource) && (!kind || p.kind === kind)).map(([n]) => `${project}-${n}`))].sort()
  const logins = Object.entries(cell.resources ?? {}).flatMap(([name, store]) => users(name).map(user => {
    const login = `${user}:p{{ .password }}@${hostOf(place, environment, name, store)}`
    const url = {
      database: `postgresql://${login}:5432/app?sslmode=require&uselibpqcompat=true&options=-c%20role%3Dapp`,
      topic: `nats://${login}:4222`, files: `http://${login}:8333/files`
    }[word(store)]
    return { secret: `${project}-${name}.${user}`, user, url }
  }))
  const home = { owner: { projectName: project }, projectType: { kind: 'ClusterProjectType', name: 'paved-app', spec: shared.types[`app ${DOORS.app}`].spec }, parameters: { app } }
  add('ProjectRelease', `${project}-${mark(home)}`, home)
  add('ProjectReleaseBinding', `${project}-${environment}`, {
    owner: { projectName: project }, environment, projectRelease: `${project}-${mark(home)}`,
    environmentConfigs: { owner: cell.owner, tier: cell.tier, data: cell.data, logins, back: place.production ? JSON.stringify(backOf(state)) : '{}' }
  })

  for (const [name, store] of Object.entries(cell.resources ?? {})) {
    const full = `${project}-${name}`, owner = { projectName: project, resourceName: full }
    const frozen = { owner, resourceType: { kind: 'ClusterResourceType', name: `paved-${word(store)}`, spec: shared.types[store.type].spec }, parameters: resourceParameters(app, name, store) }
    const copies = shared.copies && place.production ? { copies: { active: true, ...shared.copies, key: 'platform/copies' } } : {}
    add('ResourceRelease', `${full}-${mark(frozen)}`, frozen)
    add('ResourceReleaseBinding', `${full}-${environment}`, {
      owner, environment, resourceRelease: `${full}-${mark(frozen)}`, retainPolicy: place.production ? 'Retain' : 'Delete',
      resourceTypeEnvironmentConfigs: {
        users: users(name),
        ...(word(store) === 'topic' ? { workers: users(name, 'worker') } : { keep: store.keep ?? '', ...copies }),
        ...(word(store) === 'database' ? { size: store.size ?? 'small' } : {})
      }
    })
  }

  for (const name of namesIn(state)) {
    const part = cell.components[name] ?? { type: '', copies: 1 }, callers = callersOf(cell, name, part)
    const { kind, main, next } = linesOf(state, name)
    const full = `${project}-${name}`, owner = { projectName: project, componentName: full }
    const paused = [...state.paused, ...pausedIn(cell)].some(one => one === '*' || one === name)
    if (part.secrets?.length && environment !== 'preview') {
      add('SecretReference', `${full}-${environment}`, {
        template: { type: 'Opaque' }, data: part.secrets.map(key => ({ secretKey: key, remoteRef: { key: `${app}/${name}`, property: key } }))
      })
    }
    const base = { size: part.size ?? 'small', owner: cell.owner }, copies = paused ? 0 : part.copies ?? 1
    const config = kind === 'job' ? { ...base, clock: place.production && part.schedule !== 'by hand', once: state.runs[name]?.once ?? '' }
      : kind === 'worker' ? { ...base, copies }
      : { ...base, copies, open: state.open, callers, keys: callers.length > 0 ? shared.keys?.[place.production ? 'production' : 'nonprod'] ?? '' : '', places: place.callsFrom }
    // A job that is paused stops at once, so its clock goes away with the run.
    add('ReleaseBinding', `${full}-${environment}`, {
      owner, environment, releaseName: main, state: main && !(paused && kind === 'job') ? 'Active' : 'Undeploy', componentTypeEnvironmentConfigs: config
    })
    // The second line: the new version during a release, and between two releases the version before, without a copy.
    const spare = spareOf(state, name), last = state.main?.parts[name]?.next
    if (place.production && (next || spare || last)) {
      add('ReleaseBinding', `${full}-next-${environment}`, {
        owner: { ...owner, releaseLine: `${full}-next` }, environment, releaseName: next || spare || last, state: next || spare ? 'Active' : 'Undeploy',
        componentTypeEnvironmentConfigs: { ...config, copies: !next || paused ? 0 : kind === 'worker' ? 1 : copies }
      })
    }
  }

  // A door that is missing here is closed: the maker takes its binding away.
  if (state.open) for (const [name, part] of Object.entries(cell.components)) for (const door of doorsOf(name, part, place)) {
    const owner = { projectName: project, endpointName: door.name }
    const frozen = { owner, endpointType: { kind: 'ClusterEndpointType', name: `paved-${door.type}`, spec: shared.types[`${door.type} ${DOORS[door.type]}`].spec }, ...door.rest }
    const share = shareOf(state, name)
    add('EndpointRelease', `${door.name}-${mark(frozen)}`, frozen)
    add('EndpointReleaseBinding', `${door.name}-${environment}`, {
      owner, environment, endpointRelease: `${door.name}-${mark(frozen)}`,
      backendOverrides: [{ name: 'main', weight: 100 - share }, { name: 'next', weight: share }]
    })
  }
  return out
}

/** A component whose content did not change has no second line, so all its calls stay on the main one. */
export function shareOf(state: State, name: string): number {
  return linesOf(state, name).changes ? state.share : 0
}

/** What the maker tells the release controller about one place. `goals` in seconds, `promises` as the file says them, `doors` with the component behind each, `hosts` with the addresses that are this app's from now on, `paused` as the file says. */
export type Wish = { app: string; project: string; environment: string; release: Release; goals: Record<string, number>; promises?: Record<string, NonNullable<Part['objectives']>>; doors: Record<string, string>; hosts?: string[]; paused: string[] }
export function wishOf(cell: Cell, release: Release, place: Place): Wish {
  const parts = Object.entries(cell.components)
  return {
    app: cell.app, project: place.project, environment: cell.environment, release,
    goals: Object.fromEntries(parts.map(([name, part]) => [name, seconds(part.objectives?.within ?? '1 hour')])),
    promises: Object.fromEntries(parts.flatMap(([name, { objectives }]) => (objectives ? [[name, objectives]] : []))),
    doors: Object.fromEntries(parts.flatMap(([name, part]) => doorsOf(name, part, place).map(door => [door.name, name]))),
    hosts: hostsOf(cell, place),
    paused: pausedIn(cell)
  }
}
