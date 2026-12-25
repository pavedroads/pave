// Everything around Pave, played: GitHub with its registry, the key service, the approval machine, Flux with the cell maker, the release controller and the sign-in.
import { spawn, type ChildProcess } from 'node:child_process'
import type { TestContext } from 'node:test'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appOf } from '@pavedroads/specs/words'
import { parse } from 'yaml'
import { StandInGitHub, standInKeyService, type Pull } from '../../test/github.ts'
import type { Cell } from '../../cells/cells.ts'
import { APPROVAL } from '../changes.ts'
import { keyService } from '../github.ts'
import { Maps } from '../maps.ts'
import { putTogether, start, type Parts, type Program } from '../program.ts'
import { BUILD_RECORD, PARTS_LIST, READY, workflow } from '../proofs.ts'
import { BUNDLE, MANIFEST, sha256 } from '../registry.ts'
import type { Pave } from '../pave.ts'
import type { News } from '../news.ts'
import { wrongWithAnswer } from './contract.ts'
import { ORG, GOLDEN, GUARDRAILS, appFile } from './company.ts'
import { database } from './database.ts'
import { fakeRegistry } from './fake-registry.ts'
import { fakeProofs } from './proofs.ts'
import { StandInKube } from './kube.ts'
import { standInSignIn } from './sign-in.ts'

const RIGHTS = { contents: 'write', pull_requests: 'write', workflows: 'write', issues: 'write', deployments: 'write', checks: 'read', actions: 'read', attestations: 'read' } as const

export async function world(t: TestContext) {
  const ends: (() => Promise<unknown>)[] = []
  t.after(async () => { for (const end of ends.reverse()) await end() })                 // before the database goes, so it comes first here
  const [github, kube, registry, signIn, { url: database_ }] = await Promise.all([new StandInGitHub().listen(), new StandInKube().listen(), fakeRegistry(), standInSignIn(), database(t)])
  const app = github.addApp(APPROVAL.app - 4, 'pavedroads-pave', { ...RIGHTS }), keys = await standInKeyService(app), programs: Program[] = [], made: Pave[] = []
  github.addRepo('org', ORG); github.addRepo('platform-deployments', { 'README.md': 'What runs where' }); github.addRepo('security-guardrails', GUARDRAILS); github.addRepo('platform-golden-paths', GOLDEN); github.addRepo('security-scanning', {}); github.addRepo('security-scanning-results', {})
  github.rule = { check: APPROVAL.check, app: APPROVAL.app }
  // Seen at GitHub: for a package that nobody ever pushed, its store gives no pass (403). It does not say that there is none.
  const packages = new Set<string>(), put = registry.manifest, document = registry.registry.document.bind(registry.registry)
  registry.manifest = (repo, ...more) => { packages.add(repo); return put(repo, ...more) }
  registry.registry.document = async (repo, ref) => { if (!packages.has(repo)) throw new Error(`no token for ${repo}: 403`); return document(repo, ref) }
  const doors = await door(), parts: Parts = {
    settings: { base: 'pavedroads.localhost:7080', handbook: 'https://handbook', images: 'ghcr.io/pavedroads', people: 'http://127.0.0.1:1', doors: { development: doors.url, staging: doors.url } }, database: database_, github: { app: app.number, url: github.url, sign: keyService(keys.url, 'pave', async () => 'let-me-sign') },
    maps: new Maps(kube.url, () => 'of-the-pod'), registry: registry.registry, proofs: fakeProofs, signIn: signIn.settings, port: 0, host: '127.0.0.1', fresh: 0, pace: 0.02, log: line => { if (process.env.LOUD) console.log(JSON.stringify(line)) },
  }
  ends.push(() => Promise.all([github, kube, registry, signIn, keys, doors].map(one => one.close())), async () => { for (const one of made) { await one.steps.stop(); await one.records.sql.end({ timeout: 1 }) } }, async () => { for (const one of programs) await one.stop() })

  /** The repository of an app as GitHub calls it now. */
  const at = (app: string): string => [...github.repos.keys()].find(name => name === app || appOf(name) === app) ?? app
  const it = {
    github, kube, registry, signIn, keys, parts, doors, app, at,
    /** A Pave without its loops: the test decides when each thing happens. */
    pave: (): { pave: Pave; news: News } => { const one = putTogether(parts); made.push(one.pave); return one },
    /** The whole program, as it runs in the cluster. */
    start: async (): Promise<Program> => { const one = await start(parts); programs.push(one); return one },
    /** The whole program as a process of its own. Whenever it is killed it starts again, as in the cluster. */
    lives: async (): Promise<Life> => {
      const { settings, database, signIn, fresh, pace, outside, host } = parts, about = JSON.stringify({ settings, database, signIn, fresh, pace, outside, port: 0, host, github: { app: app.number, url: github.url }, keys: keys.url, kube: kube.url, registry: registry.url })
      let child: ChildProcess, over = false
      const life: Life = { port: 0, kills: 0, kill: () => { life.kills++; life.port = 0; child.kill('SIGKILL') } }
      const begin = () => new Promise<void>(done => {
        child = spawn(process.execPath, [new URL('./program.ts', import.meta.url).pathname, about], { stdio: ['ignore', 'pipe', process.env.LOUD ? 'inherit' : 'ignore'], env: { ...process.env, NODE_COMPILE_CACHE: join(tmpdir(), 'pave-test-cache') } })
        child.stdout!.once('data', text => { life.port = Number(text); done() })
        child.once('exit', () => { life.port = 0; if (!over) void begin().then(done) })
      })
      await begin()
      ends.push(async () => { over = true; if (child.exitCode === null && child.signalCode === null) await new Promise<void>(done => { child.once('exit', () => done()); child.kill('SIGKILL') }) })
      return life
    },
    /** pave-approval lets everything in that is open, except what the test names. */
    approve: (but: (title: string) => boolean = () => false) => {
      for (const repo of github.repos.values()) for (const pull of repo.pulls) if (pull.state === 'open' && !but(pull.title) && !repo.checks.some(c => c.app === APPROVAL.app && c.head === github.headOf(repo, pull))) github.check(repo.name, github.headOf(repo, pull), APPROVAL.check, 'success', APPROVAL.app)
    },
    /** Flux and the cell maker follow Git, and what runs outside production is healthy at once. */
    deploy: () => {
      for (const [path, text] of github.main('platform-deployments').tree) {
        if (!path.startsWith('apps/')) continue
        const cell = parse(text) as Cell, had = kube.maps.get(`pave-release-${cell.app}-${cell.environment}`), image = had && JSON.parse(had.data.wish!).release.image
        kube.wish(cell)
        if (cell.environment !== 'production' && image !== cell.image) kube.healthy(cell.app, cell.environment)
      }
    },
    /** `people.yml` in org: makes the repository of each new line, and gives another name to one that has `was`. */
    people: () => {
      for (const [name, line] of Object.entries<any>(parse(github.file('org', 'repositories.yaml')!))) {
        if (github.repos.has(name)) continue
        if (line.was && github.repos.has(line.was)) github.rename(line.was, name); else github.addRepo(name, { 'README.md': `# ${name}` }, 'Initial commit')
      }
    },
    /** The repository of an app gets the name with its type in front: first its line in org, and then at GitHub, as `people.yml` does it. */
    newName: (app: string, type = 'api') => {
      github.commit('org', { 'repositories.yaml': github.file('org', 'repositories.yaml')!.replace(new RegExp(`^${app}: (?:([\\w-]+)|\\{(.+)\\})$`, 'm'), (_, team, line) => `product-${type}-${app}: {${line ?? `team: ${team}`}, was: ${app}}`) })
      github.rename(app, `product-${type}-${app}`)
    },
    /** Our shared build: an image with its proofs, a draft that names it, and a run that asks. All of it takes the name that the repository of this app has now, unless the name changed while it ran: `began` is the one it began with, `signed` the one in its proofs. `number`: when another repository made it. */
    build: (app: string, version = 'v1.0.0', more: { commit?: string; signer?: string; by?: string; event?: string; branch?: string; image?: string; pull?: Pull; began?: string; signed?: string; number?: string } = {}) => {
      const name = at(app), began = more.began ?? name, repo = github.repo(name), { pull } = more, commit = more.commit ?? (pull ? github.headOf(repo, pull) : github.main(name).sha), image = more.image ?? registry.manifest(`pavedroads/${began}`, { schemaVersion: 2, mediaType: MANIFEST, config: registry.blob(`pavedroads/${began}`, '{}'), layers: [], annotations: { commit, version } })
      const signer = more.signer ?? workflow('platform-workflows', 'app.yml', 'v1.3.0')
      for (const type of [BUILD_RECORD, PARTS_LIST]) attach(began, image, { type, signer, repository: more.signed ?? name, number: more.number ?? String(repo.id), branch: pull ? `refs/pull/${pull.number}/merge` : 'main', commit, predicate: {} })
      if (!pull) repo.releases = repo.releases.filter(one => !one.draft || /Run record/.test(one.body))
      if (!pull) repo.releases.unshift({ id: ++github.count, tag_name: version, name: version, body: `The change\n\nImage: ghcr.io/pavedroads/${began}@${image}\nCommit: ${commit}\n`, draft: true, prerelease: false, target_commitish: 'main', published_at: null })
      const run = github.run(name, { head: commit, by: more.by ?? 'a-real-account', event: more.event ?? (pull ? 'pull_request' : 'push'), branch: more.branch ?? pull?.head ?? 'main', artifacts: { 'pave-request': { 'pave-request.json': JSON.stringify({ apiVersion: 'pavedroads.dev/v1', kind: 'Request', ask: pull || more.event === 'pull_request' ? 'preview' : 'image', image }) } } })
      return { image, commit, run }
    },
    /** Puts one more signed statement beside an image. */
    sign: (app: string, image: string, statement: object) => attach(at(app), image, statement),
    /** Porthos looked at every image that Pave asked about. */
    porthos: (until = new Date(Date.now() + 48 * 3600_000).toISOString()) => {
      const repo = github.repo('security-scanning')
      for (const { type, payload } of repo.events) if (type === 'look' && !repo.proofs.has(payload.image)) repo.proofs.set(payload.image, [{ type: READY, signer: workflow('security-scanning', 'look.yml', 'main'), repository: 'security-scanning', branch: 'main', commit: '', predicate: { image: payload.image, until, exceptions: [] } }])
    },
    /** Turns the world until `ready` says so. */
    until: async (what: string, ready: () => unknown | Promise<unknown>, turn: () => void | Promise<void> = () => {}, seconds = 15) => {
      for (const end = Date.now() + seconds * 1000; ;) {
        await turn()
        const found = await ready()
        if (found) return found as any
        if (Date.now() > end) throw new Error(`${what}: it did not happen in ${seconds} seconds`)
        await new Promise(done => setTimeout(done, 15))
      }
    },
    /** One call as this person. A POST gets a key of its own, unless the test names one. When Pave wants the second factor again, they show it, unless the test says how old their sign-in is. */
    call: async (program: { port: number }, who: string, method: string, path: string, body?: object, { key = randomUUID() as string, minutesAgo = undefined as number | undefined } = {}): Promise<{ status: number; body: any }> => {
      const text = body === undefined ? undefined : JSON.stringify(body)
      const pass = who === 'pave-approval' ? signIn.approval(method, path, text) : who.startsWith('look-door-') ? signIn.program(who.slice(10) as 'production' | 'nonprod', 'look-door', 'look-door') : who.startsWith('letterbox') ? signIn.program(who.endsWith('production') ? 'production' : 'nonprod', who.replace('letterbox', 'write')) : signIn.person(who, minutesAgo ?? 0)
      const answer = await fetch(`http://127.0.0.1:${program.port}${path}`, { method, headers: { authorization: pass, ...(method === 'POST' ? { 'idempotency-key': key } : {}) }, ...(text === undefined ? {} : { body: text }) })
      const said = { status: answer.status, body: await answer.json() as any }, wrong = wrongWithAnswer(method, path, said.status, said.body)
      if (wrong.length) throw new Error(`${method} ${path} answers ${said.status}, and that does not fit the contract: ${wrong.join('. ')}`)
      return said.status === 401 && said.body.again && minutesAgo === undefined ? it.call(program, who, method, path, body, { key, minutesAgo: 0 }) : said
    },
  }
  const attach = (name: string, subject: string, bundle: object) => {
    const text = JSON.stringify(bundle), repo = `pavedroads/${name}`, layer = registry.blob(repo, text), config = registry.blob(repo, '{}'), list = `${repo}`, entry = registry.manifest(repo, { schemaVersion: 2, mediaType: MANIFEST, artifactType: BUNDLE, config: { mediaType: 'application/vnd.oci.empty.v1+json', ...config }, layers: [{ mediaType: BUNDLE, ...layer }], subject: { mediaType: MANIFEST, digest: subject, size: 1 } })
    const had = attached.get(`${list} ${subject}`) ?? []
    had.push(entry); attached.set(`${list} ${subject}`, had)
    registry.manifest(repo, { schemaVersion: 2, mediaType: 'application/vnd.oci.image.index.v1+json', manifests: had.map(digest => ({ mediaType: MANIFEST, digest, size: 1, artifactType: BUNDLE })) }, subject.replace(':', '-'))
  }
  const attached = new Map<string, string[]>()
  return it
}
export type World = Awaited<ReturnType<typeof world>>
export type Life = { port: number; kills: number; kill: () => void }

/** Behind it every app answers its /health, unless the test says that it does not. */
async function door() {
  const { createServer } = await import('node:http'), ill = new Set<string>(), asked: string[] = []
  const server = createServer((ask, answer) => { asked.push(`${ask.headers.host}${ask.url}`); answer.writeHead(ill.has(ask.headers.host ?? '') ? 503 : 200).end('{}') })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, ill, asked, close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()) }) }
}
export { appFile, sha256 }
