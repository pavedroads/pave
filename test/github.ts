// Plays GitHub, for tests only: repositories with commits, pull requests, checks, runs, releases and issues, all in memory, on 127.0.0.1.
// It is as strict as GitHub where we lean on it: an App signs in with its key, a token opens one repository with the rights it was given, and ends after an hour.
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify, type KeyObject } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { crc32, deflateRawSync, gzipSync } from 'node:zlib'

type Tree = Map<string, string>
export type Commit = { sha: string; tree: Tree; parents: string[]; message: string; by: string; at: string }
export type Pull = { number: number; title: string; body: string; head: string; base: string; from: string; by: string; state: 'open' | 'closed'; merged: string | null; labels: string[]; updated: string; reviews: { id: number; by: string; state: string }[] }
export type Check = { id: number; name: string; head: string; app: number; status: string; conclusion: string | null; output?: any; details_url?: string; annotations?: { title: string; message: string }[] }
export type Run = { id: number; name: string; path: string; event: string; branch: string; head: string; status: string; conclusion: string | null; attempt: number; by: string; from: string; shared: { path: string; ref: string }[]; artifacts: Map<string, Buffer>; created: string; updated: string; jobs?: { name: string; conclusion: string; steps: { name: string; conclusion: string }[] }[] }
export type Release = { id: number; tag_name: string; name: string; body: string; draft: boolean; prerelease: boolean; make_latest?: string; target_commitish: string; published_at: string | null; assets?: { id: number; name: string; data: Buffer }[] }
export type Issue = { number: number; repository: string; at: string; closed: string | null; title: string; body: string; by: string; state: 'open' | 'closed'; labels: string[]; assignees: string[]; comments: { id: number; by: string; body: string }[] }
export type Label = { name: string; color: string; description: string | null }
export type Repo = {
  name: string; id: number; commits: Map<string, Commit>; trees: Map<string, Tree>; blobs: Map<string, string>; refs: Map<string, string>; numbers: number
  pulls: Pull[]; checks: Check[]; runs: Run[]; releases: Release[]; issues: Issue[]; labels: Label[]; proofs: Map<string, unknown[]>; deployments: any[]; events: { type: string; payload: any; by: string }[]
}
export type App = { number: number; slug: string; key: KeyObject; may: Record<string, 'read' | 'write'> }
type Given = { app: App; repo: Repo; may: Record<string, string>; until: number }

const now = () => new Date(Date.now()).toISOString()
const sha1 = (text: string) => createHash('sha1').update(text).digest('hex')

export class StandInGitHub {
  readonly repos = new Map<string, Repo>()
  /** Names of before, and the repository that each one leads to. */
  readonly names = new Map<string, Repo>()
  readonly apps = new Map<number, App>()
  readonly tokens = new Map<string, Given>()
  readonly asked: { method: string; path: string; status: number; app?: string }[] = []
  /** Accounts and their numbers, as `GET /users/{name}` tells them. */
  readonly accounts = new Map<string, number>([['a-real-account', 12345678]])
  url = ''
  left = 5000                          // what the hour still has, and when it is over
  until = Date.now() + 3600_000
  /** 'off': nobody answers. 'broken': 502 to everything. 'limit': asked too often. */
  /** `hangs`: it takes every question and never answers, as a line does that is cut somewhere in between. */
  mood: 'well' | 'off' | 'hangs' | 'broken' | 'limit' = 'well'
  /** Questions that got no answer at all. */
  unheard = 0
  /** Does the work and then loses the answer, once: the worst moment for whoever asks. */
  loses: { method: string; path: RegExp } | undefined
  /** Says no to these calls, as GitHub does when somebody took a right away. */
  refuses: { method: string; path: RegExp } | undefined
  /** Called after a change was done and before the answer goes out. `true`: the answer is lost, as when whoever asked was killed. */
  changed: ((method: string, path: string, body: string) => boolean) | undefined
  /** Which check has to be green before a pull request into `main` can be merged, and which App has to have set it. */
  rule: { check: string; app: number; also?: string[] } | undefined
  count = 1000
  close = async () => {}

  addApp(number: number, slug: string, may: App['may'], key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey): App {
    const app = { number, slug, key, may }
    this.apps.set(number, app)
    return app
  }

  addRepo(name: string, files: Record<string, string> = {}, message = 'First commit'): Repo {
    const repo: Repo = { name, id: ++this.count, commits: new Map(), trees: new Map(), blobs: new Map(), refs: new Map(), numbers: 0, pulls: [], checks: [], runs: [], releases: [], issues: [], labels: ['bug', 'enhancement'].map(name => ({ name, color: 'ededed', description: null })), proofs: new Map(), deployments: [], events: [] }
    this.repos.set(name, repo); this.names.delete(name)                                // whoever takes an old name ends its way to the new one
    this.commit(name, files, message)
    return repo
  }
  /** It gets another name, and everything in it goes along. The old name leads on. Images stay where they are, because a package has a name of its own. */
  rename(name: string, to: string): Repo {
    const repo = this.repo(name)
    this.repos.delete(name); this.repos.set(to, repo); this.names.set(name, repo); this.names.delete(to)
    repo.name = to
    for (const one of [...repo.pulls, ...repo.runs]) if (one.from === name) one.from = to
    for (const issue of repo.issues) issue.repository = to
    return repo
  }

  /** Under its name of now, or under one that it had before: a test means the same repository. Over HTTP only the name of now opens it. */
  repo(name: string): Repo { return this.repos.get(name) ?? this.names.get(name) ?? (() => { throw new Error(`the stand-in has no repository ${name}`) })() }
  main(name: string): Commit { const repo = this.repo(name); return repo.commits.get(repo.refs.get('heads/main')!)! }
  file(name: string, path: string, branch = 'main'): string | undefined { const repo = this.repo(name); return repo.commits.get(repo.refs.get(`heads/${branch}`) ?? '')?.tree.get(path) }

  /** Somebody commits to a branch. `null` takes a file away. */
  commit(name: string, files: Record<string, string | null>, message = 'Change', { branch = 'main', by = 'a-real-account' } = {}): Commit {
    const repo = this.repo(name), parent = repo.refs.get(`heads/${branch}`) ?? repo.refs.get('heads/main')
    const tree = new Map(parent ? repo.commits.get(parent)!.tree : [])
    for (const [path, text] of Object.entries(files)) text === null ? tree.delete(path) : tree.set(path, text)
    const commit = this.keep(repo, { tree, parents: parent ? [parent] : [], message, by })
    this.move(repo, branch, commit.sha)
    return commit
  }
  private keep(repo: Repo, about: { tree: Tree; parents: string[]; message: string; by: string }): Commit {
    const commit = { ...about, at: now(), sha: sha1(JSON.stringify([[...about.tree], about.parents, about.message, ++this.count])) }
    repo.commits.set(commit.sha, commit)
    return commit
  }
  private move(repo: Repo, branch: string, sha: string): void {
    repo.refs.set(`heads/${branch}`, sha)
    for (const pull of repo.pulls) if (pull.state === 'open' && pull.from === repo.name && pull.head === branch) pull.updated = now()
  }

  headOf(repo: Repo, pull: Pull): string { return repo.refs.get(`heads/${pull.head}`) ?? pull.merged ?? '' }
  /** What a pull request changes, seen from where its branch began. */
  changes(repo: Repo, pull: Pull): { filename: string; status: string; patch: string }[] {
    const head = repo.commits.get((pull as any).last ?? this.headOf(repo, pull))!, start = repo.commits.get(this.start(repo, head.sha))!
    const paths = [...new Set([...head.tree.keys(), ...start.tree.keys()])].filter(path => head.tree.get(path) !== start.tree.get(path)).sort()
    return paths.map(filename => ({ filename, status: !start.tree.has(filename) ? 'added' : !head.tree.has(filename) ? 'removed' : 'modified', patch: '' }))
  }
  private start(repo: Repo, sha: string): string {
    const onMain = new Set<string>()
    for (let at: string | undefined = repo.refs.get('heads/main'); at; at = repo.commits.get(at)?.parents[0]) onMain.add(at)
    let at = sha
    while (!onMain.has(at)) at = repo.commits.get(at)!.parents[0]!
    return at
  }

  /** What pave-approval, or a workflow, says about a commit. */
  check(name: string, head: string, check: string, conclusion: string | null, app = 15368, more: object = {}): Check {
    const repo = this.repo(name), made: Check = { id: ++this.count, name: check, head, app, status: conclusion ? 'completed' : 'in_progress', conclusion, ...more }
    repo.checks.push(made)
    return made
  }

  /** A run of a workflow that has ended. `artifacts` are the files it left. */
  run(name: string, about: Partial<Omit<Run, 'artifacts'>> & { artifacts?: Record<string, Record<string, string>> }): Run {
    const repo = this.repo(name), { artifacts = {}, ...rest } = about
    const run: Run = {
      id: ++this.count, name: 'ci', path: '.github/workflows/ci.yml', event: 'push', branch: 'main', head: this.main(name).sha, status: 'completed', conclusion: 'success', attempt: 1, by: 'a-real-account', from: this.repo(name).name,
      shared: [{ path: 'pavedroads/platform-workflows/.github/workflows/app.yml@refs/tags/v1.3.0', ref: 'refs/tags/v1.3.0' }], created: now(), updated: now(), ...rest,
      artifacts: new Map(Object.entries(artifacts).map(([file, files]) => [file, zip(files)])),
    }
    repo.runs.unshift(run)
    return run
  }

  async listen(): Promise<this> {
    const server = createServer(async (ask, answer) => {
      let text = ''
      for await (const piece of ask) text += piece
      const url = new URL(ask.url!, 'http://x'), path = decodeURIComponent(url.pathname)
      if (this.mood === 'off' || this.mood === 'hangs') { this.unheard++; if (this.mood === 'off') ask.socket.destroy(); return }
      const said = this.refuses?.method === ask.method && this.refuses?.path.test(path) ? { status: 403, body: { message: 'Resource not accessible by integration' } } : this.mood === 'broken' ? { status: 502, body: { message: 'Bad gateway' } } : this.mood === 'limit' ? { status: 403, body: { message: 'API rate limit exceeded' }, head: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 60) } } : this.answer(ask, path, url.searchParams, text ? JSON.parse(text) : {})
      const { status, body, head = {} } = said as { status: number; body?: unknown; head?: Record<string, string> }
      this.asked.push({ method: ask.method!, path: ask.url!, status, app: this.tokens.get(bearer(ask))?.app.slug })
      const lost = this.loses
      if (lost && lost.method === ask.method && lost.path.test(path)) { this.loses = undefined; return ask.socket.destroy() }
      if (ask.method !== 'GET' && status < 300 && !path.startsWith('/app/') && this.changed?.(ask.method!, path, text)) return ask.socket.destroy()
      const bytes = Buffer.isBuffer(body) ? body : body === undefined ? Buffer.alloc(0) : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
      // As at GitHub, a mark belongs to one token, and an answer that did not change is not counted.
      const etag = `"${sha1(`${bearer(ask)} ${bytes.toString('latin1')}`)}"`, free = status === 200 && ask.method === 'GET' && ask.headers['if-none-match'] === etag
      if (!free && !path.startsWith('/app')) this.left--
      const hour = { 'x-ratelimit-resource': 'core', 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': String(this.left), 'x-ratelimit-reset': String(Math.floor(this.until / 1000)) }
      if (free) { this.asked.at(-1)!.status = 304; return answer.writeHead(304, { etag, ...hour }).end() }
      answer.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...(status === 200 ? { etag } : {}), ...hour, ...head }).end(bytes)
    })
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    this.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    this.close = () => new Promise(done => { server.closeAllConnections(); server.close(() => done()) })
    return this
  }

  private answer(ask: IncomingMessage, path: string, query: URLSearchParams, body: any): { status: number; body?: unknown; head?: Record<string, string> } {
    const no = (status: number, message: string, errors?: unknown[]) => ({ status, body: { message, ...(errors ? { errors } : {}) } }), ok = (body: unknown, status = 200) => ({ status, body })
    const kept = /^\/store\/(\d+)\/(.+)$/.exec(path)                                    // GitHub's store for files of a run lies elsewhere and wants no token
    if (kept) return ask.headers.authorization ? no(400, 'a token does not belong here') : { status: 200, body: [...this.repos.values()].flatMap(r => r.runs).find(r => r.id === Number(kept[1]))!.artifacts.get(kept[2]!) }

    const word = bearer(ask)
    if (path === '/orgs/pavedroads/installation' || path.startsWith('/app/')) {
      const app = this.appOf(word)
      if (!app) return no(401, 'A JSON web token could not be decoded')
      if (path.startsWith('/orgs/')) return ok({ id: app.number * 10 })
      if (path !== `/app/installations/${app.number * 10}/access_tokens`) return no(404, 'Not Found')
      const [repository] = body.repositories ?? []
      if (body.repositories?.length !== 1) return no(422, 'the stand-in wants exactly one repository')
      if (!this.repos.has(repository)) return no(422, 'There is at least one repository that does not exist or is not accessible to the parent installation.')
      for (const [right, level] of Object.entries(body.permissions ?? {})) if (!app.may[right] || (level === 'write' && app.may[right] !== 'write')) return no(422, `The permissions requested are not granted to this installation: ${right}`)
      const token = `ghs_${randomBytes(12).toString('hex')}`, until = Date.now() + 3_600_000
      this.tokens.set(token, { app, repo: this.repo(repository), may: { ...body.permissions }, until })
      return ok({ token, expires_at: new Date(until).toISOString(), permissions: body.permissions }, 201)
    }

    const given = this.tokens.get(word)
    if (word && (!given || given.until < Date.now())) return no(401, 'Bad credentials')
    const login = /^\/users\/([^/]+)$/.exec(path)?.[1]?.toLowerCase()
    if (login && ask.method === 'GET') return this.accounts.has(login) ? ok({ login, id: this.accounts.get(login), type: 'User' }) : no(404, 'Not Found')
    const [, asked = '', rest = ''] = /^\/(?:repos\/pavedroads|repositories)\/([^/]+)(.*)$/.exec(path) ?? [], method = ask.method!, moved = path.startsWith('/repos/') && this.names.get(asked)
    // As at GitHub: a question goes on by itself, and a change has to be sent once more.
    if (moved) return { status: method === 'GET' ? 301 : 307, body: { message: 'Moved Permanently' }, head: { location: `${this.url}${ask.url!.replace(/^\/repos\/pavedroads\/[^/?]+/, `/repositories/${moved.id}`)}` } }
    const repo = path.startsWith('/repos/') ? this.repos.get(asked) : [...this.repos.values()].find(one => String(one.id) === asked)
    if (!repo || (given && given.repo !== repo)) return no(404, 'Not Found')
    const { name } = repo, may = (right: string, level = method === 'GET' ? 'read' : 'write') => method === 'GET' || given?.may[right] === 'write' || (level === 'read' && given?.may[right] === 'read')
    const by = given ? `${given.app.slug}[bot]` : 'nobody', shut = no(403, 'Resource not accessible by integration')
    const rule = rights(method, rest, number => repo.pulls.some(pull => pull.number === number))
    if (rule && !may(rule)) return shut
    if (method === 'GET' && rule && ['actions', 'attestations', 'checks', 'deployments'].includes(rule) && given && !given.may[rule]) return shut
    const page = <T>(list: T[]) => {
      const size = Number(query.get('per_page') ?? 30), at = Number(query.get('page') ?? 1), more = list.length > size * at
      const next = new URLSearchParams(query); next.set('page', String(at + 1))
      return { list: list.slice(size * (at - 1), size * at), head: (more ? { link: `<${this.url}${path}?${next}>; rel="next"` } : {}) as Record<string, string> }
    }
    const paged = <T>(list: T[], show: (one: T) => unknown, box?: string) => { const { list: part, head } = page(list); return { status: 200, body: box ? { total_count: list.length, [box]: part.map(show) } : part.map(show), head } }
    const on = (pattern: string) => new RegExp(`^${pattern}$`).exec(rest)
    let hit: RegExpExecArray | null

    if ((hit = on('/tarball/(.+)'))) { const commit = repo.commits.get(repo.refs.get(`heads/${hit[1]}`) ?? hit[1]!); return commit ? ok(tar(`pavedroads-${name}-${commit.sha.slice(0, 7)}`, commit.tree)) : no(404, 'Not Found') }
    if (rest === '' && method === 'GET') return ok({ id: repo.id, name, full_name: `pavedroads/${name}`, default_branch: 'main', private: false, fork: false, created_at: '2026-12-01T08:00:00Z' })
    if (rest === '/dispatches') { if (Object.keys(body.client_payload ?? {}).length > 10) return no(422, 'No more than 10 properties are allowed'); repo.events.push({ type: body.event_type, payload: body.client_payload ?? {}, by }); return ok(undefined, 204) }

    // Git
    if ((hit = on('/contents/(.+)'))) {
      const ref = query.get('ref') ?? 'main', commit = repo.commits.get(repo.refs.get(`heads/${ref}`) ?? repo.refs.get(`tags/${ref}`) ?? ref), text = commit?.tree.get(hit[1]!)
      if (text === undefined) return no(404, 'Not Found')
      return ask.headers.accept?.includes('raw') ? ok(text) : ok({ path: hit[1], sha: sha1(text), encoding: 'base64', content: Buffer.from(text).toString('base64') })
    }
    if ((hit = on('/git/ref/(.+)'))) { const sha = repo.refs.get(hit[1]!); return sha ? ok({ ref: `refs/${hit[1]}`, object: { type: 'commit', sha } }) : no(404, 'Not Found') }
    if (rest === '/git/refs' && method === 'POST') {
      const ref = String(body.ref).replace(/^refs\//, '')
      if (repo.refs.has(ref)) return no(422, 'Reference already exists')
      if (!repo.commits.has(body.sha)) return no(422, 'Object does not exist')
      ref.startsWith('heads/') ? this.move(repo, ref.slice(6), body.sha) : repo.refs.set(ref, body.sha)
      return ok({ ref: body.ref, object: { sha: body.sha } }, 201)
    }
    if ((hit = on('/git/refs/(.+)'))) {
      const had = repo.refs.get(hit[1]!)
      if (!had) return no(422, 'Reference does not exist')
      if (method === 'DELETE') {
        for (const pull of repo.pulls) if (`heads/${pull.head}` === hit[1]) { (pull as any).last ??= had; if (pull.state === 'open') pull.state = 'closed' }
        repo.refs.delete(hit[1]!)
        return ok(undefined, 204)
      }
      if (!body.force && repo.commits.get(body.sha)?.parents[0] !== had) return no(422, 'Update is not a fast forward')
      hit[1]!.startsWith('heads/') ? this.move(repo, hit[1]!.slice(6), body.sha) : repo.refs.set(hit[1]!, body.sha)
      return ok({ ref: `refs/${hit[1]}`, object: { sha: body.sha } })
    }
    if ((hit = on('/git/trees/(.+)')) && method === 'GET') {
      const at = repo.refs.get(`heads/${hit[1]}`) ?? hit[1]!, tree = repo.commits.get(at)?.tree ?? repo.trees.get(at)
      return tree ? ok({ sha: at, truncated: false, tree: [...tree].map(([path, text]) => { repo.blobs.set(sha1(text), text); return { path, mode: '100644', type: 'blob', sha: sha1(text), size: Buffer.byteLength(text) } }) }) : no(404, 'Not Found')
    }
    if (rest === '/dependabot/updates' && method === 'POST') {
      if (!repo.commits.get(repo.refs.get('heads/main')!)?.tree.get('.github/dependabot.yml')?.includes(`package-ecosystem: ${body.package_ecosystem}`)) return no(422, "Dependabot version updates aren't configured for this repository.")
      repo.events.push({ type: 'dependabot', payload: body, by })
      return ok({ job_id: ++this.count, status: 'queued', package_ecosystem: body.package_ecosystem }, 201)
    }
    if (rest === '/git/trees' && method === 'POST') {
      const base = repo.commits.get(body.base_tree)?.tree ?? repo.trees.get(body.base_tree)
      if (body.base_tree && !base) return no(404, 'Not Found')
      const tree = new Map(base ?? [])
      for (const one of body.tree) {
        if (one.path.startsWith('.github/workflows/') && given?.may.workflows !== 'write') return shut
        one.sha === null ? tree.delete(one.path) : tree.set(one.path, one.content ?? repo.blobs.get(one.sha))
      }
      const sha = sha1(JSON.stringify([...tree]))
      repo.trees.set(sha, tree)
      return ok({ sha }, 201)
    }
    if (rest === '/git/commits' && method === 'POST') {
      const tree = repo.trees.get(body.tree)
      if (!tree) return no(422, 'Tree SHA does not exist')
      return ok({ sha: this.keep(repo, { tree, parents: body.parents ?? [], message: body.message, by }).sha }, 201)
    }
    if ((hit = on('/git/blobs/([0-9a-f]{40})'))) { const text = repo.blobs.get(hit[1]!); return text === undefined ? no(404, 'Not Found') : ok({ sha: hit[1], encoding: 'base64', content: Buffer.from(text).toString('base64') }) }
    if ((hit = on('/git/commits/([0-9a-f]{40})'))) {
      const c = repo.commits.get(hit[1]!)
      if (!c) return no(404, 'Not Found')
      const tree = sha1(JSON.stringify([...c.tree]))
      repo.trees.set(tree, c.tree)
      return ok({ sha: c.sha, message: c.message, tree: { sha: tree }, parents: c.parents.map(sha => ({ sha })) })
    }
    if ((hit = on('/compare/(.+)\\.\\.\\.(.+)'))) {
      const line: Commit[] = []
      for (let at: string | undefined = repo.refs.get(`heads/${hit[2]}`) ?? hit[2]!; at && at !== hit[1]; at = repo.commits.get(at)?.parents[0]) if (repo.commits.has(at)) line.unshift(repo.commits.get(at)!)
      const from = repo.refs.get(`heads/${hit[1]}`) ?? hit[1]!, upTo = repo.refs.get(`heads/${hit[2]}`) ?? hit[2]!, above = (at: string | undefined, wanted: string): boolean => at !== undefined && (at === wanted || above(repo.commits.get(at)?.parents[0], wanted))
      if (repo.commits.has(from) && !above(upTo, from)) return ok({ status: above(from, upTo) ? 'behind' : 'diverged', ahead_by: 0, total_commits: 0, commits: [] })
      return ok({ status: line.length ? 'ahead' : 'identical', ahead_by: line.length, total_commits: line.length, commits: line.map(commitOf) })
    }
    if ((hit = on('/commits/([^/]+)'))) { const c = repo.commits.get(repo.refs.get(`heads/${hit[1]}`) ?? hit[1]!); return c ? ok(commitOf(c)) : no(422, `No commit found for SHA: ${hit[1]}`) }
    if (rest === '/commits') { const line: Commit[] = []; for (let at: string | undefined = repo.refs.get(`heads/${query.get('sha') ?? 'main'}`) ?? query.get('sha') ?? undefined; at; at = repo.commits.get(at)?.parents[0]) line.push(repo.commits.get(at)!); const path = query.get('path'); return paged(path ? line.filter(c => c.tree.get(path) !== (c.parents[0] ? repo.commits.get(c.parents[0])!.tree.get(path) : undefined)) : line, commitOf) }
    if ((hit = on('/commits/([^/]+)/pulls'))) return paged(repo.pulls.filter(p => p.merged === hit![1]), p => this.pullOf(repo, p))

    // Pull requests
    if (rest === '/pulls' && method === 'POST') {
      if (!repo.refs.has(`heads/${body.head}`)) return no(422, 'Validation Failed', [{ message: 'head is invalid' }])
      if (repo.pulls.some(p => p.head === body.head && p.state === 'open')) return no(422, 'Validation Failed', [{ message: `A pull request already exists for pavedroads:${body.head}.` }])
      return ok(this.pullOf(repo, this.open(name, { title: body.title, body: body.body ?? '', head: body.head, by })), 201)
    }
    if (rest === '/pulls') {
      const state = query.get('state') ?? 'open', head = query.get('head')?.replace('pavedroads:', '')
      return paged(repo.pulls.filter(p => (state === 'all' || p.state === state) && (!head || p.head === head)).sort((a, b) => b.updated.localeCompare(a.updated) || b.number - a.number), p => this.pullOf(repo, p))
    }
    if ((hit = on('/pulls/(\\d+)(/files|/commits|/reviews|/merge)?(?:/(\\d+)/dismissals)?'))) {
      const pull = repo.pulls.find(p => p.number === Number(hit![1]))
      if (!pull) return no(404, 'Not Found')
      if (hit[2] === '/files') return paged(this.changes(repo, pull), f => f)
      if (hit[2] === '/commits') { const line: Commit[] = [], start = this.start(repo, this.headOf(repo, pull)); for (let at = this.headOf(repo, pull); at !== start; at = line[0]!.parents[0]!) line.unshift(repo.commits.get(at)!); return paged(line, commitOf) }
      if (hit[2] === '/reviews' && hit[3]) { const review = pull.reviews.find(r => r.id === Number(hit![3])); if (!review) return no(404, 'Not Found'); review.state = 'DISMISSED'; return ok({ id: review.id, state: review.state }) }
      if (hit[2] === '/reviews') return paged(pull.reviews, r => ({ id: r.id, state: r.state, user: { login: r.by } }))
      if (hit[2] === '/merge') return this.merge(repo, pull, body.sha, by, body.commit_title && `${body.commit_title}\n\n${body.commit_message ?? ''}`.trim())
      if (method === 'PATCH') { if (body.state === 'closed' && pull.state === 'open') pull.state = 'closed'; for (const key of ['title', 'body'] as const) if (body[key] !== undefined) pull[key] = body[key]; pull.updated = now() }
      return ok(this.pullOf(repo, pull))
    }

    // Checks and runs
    if (rest === '/check-runs' && method === 'POST') return ok(checkOf(this.check(name, body.head_sha, body.name, body.conclusion ?? null, given!.app.number, { output: body.output, details_url: body.details_url })), 201)
    if ((hit = on('/check-runs/(\\d+)'))) { const one = repo.checks.find(c => c.id === Number(hit![1])); if (!one) return no(404, 'Not Found'); if (method === 'PATCH') Object.assign(one, { conclusion: body.conclusion ?? one.conclusion, status: body.status ?? (body.conclusion ? 'completed' : one.status), output: body.output ?? one.output }); return ok(checkOf(one)) }
    if ((hit = on('/check-runs/(\\d+)/annotations'))) return paged(repo.checks.find(c => c.id === Number(hit![1]))?.annotations ?? [], one => ({ path: '.github', annotation_level: 'failure', ...one }))
    if ((hit = on('/commits/([^/]+)/check-runs'))) { const wanted = query.get('check_name'), app = query.get('app_id'); return paged(repo.checks.filter(c => c.head === hit![1] && (!wanted || c.name === wanted) && (!app || c.app === Number(app))).reverse(), checkOf, 'check_runs') }
    if (rest === '/actions/runs') { const head = query.get('head_sha'), event = query.get('event'); return paged(repo.runs.filter(r => (!head || r.head === head) && (!event || r.event === event)), r => this.runOf(repo, r), 'workflow_runs') }
    if ((hit = on('/actions/workflows/([^/]+)/runs'))) { const event = query.get('event'); return paged(repo.runs.filter(r => r.path.endsWith(`/${hit![1]}`) && (!event || r.event === event)), r => this.runOf(repo, r), 'workflow_runs') }
    if ((hit = on('/actions/runs/(\\d+)'))) { const run = repo.runs.find(r => r.id === Number(hit![1])); return run ? ok(this.runOf(repo, run)) : no(404, 'Not Found') }
    if ((hit = on('/actions/runs/(\\d+)/jobs'))) { const run = repo.runs.find(r => r.id === Number(hit![1])); return run ? paged(run.jobs ?? [], one => one, 'jobs') : no(404, 'Not Found') }
    if ((hit = on('/actions/runs/(\\d+)/artifacts'))) { const run = repo.runs.find(r => r.id === Number(hit![1])); return run ? paged([...run.artifacts], ([file, data]) => ({ id: `${run.id}-${file}`, name: file, size_in_bytes: data.length, expired: false }), 'artifacts') : no(404, 'Not Found') }
    if (rest === '/actions/artifacts') return paged(repo.runs.flatMap(run => [...run.artifacts].map(([file, data]) => ({ run, file, data }))).filter(({ file }) => !query.get('name') || file === query.get('name')), ({ run, file, data }) => ({ id: `${run.id}-${file}`, name: file, size_in_bytes: data.length, expired: false, created_at: run.updated, workflow_run: { id: run.id, head_branch: run.branch } }), 'artifacts')
    if ((hit = on('/actions/artifacts/(\\d+)-(.+)/zip'))) return { status: 302, head: { location: `${this.url.replace('127.0.0.1', 'localhost')}/store/${hit[1]}/${hit[2]}` } }

    if ((hit = on('/commits/([^/]+)/check-suites'))) return paged(repo.runs.filter(r => r.head === hit![1]), r => ({ id: r.id, head_sha: r.head, status: r.status, conclusion: r.conclusion, app: { id: 15368 } }), 'check_suites')
    // Releases, issues, proofs, deployments
    if (rest === '/releases' && method === 'POST') { const made: Release = { id: ++this.count, tag_name: body.tag_name, name: body.name ?? body.tag_name, body: body.body ?? '', draft: body.draft ?? false, prerelease: body.prerelease ?? false, target_commitish: body.target_commitish ?? 'main', published_at: body.draft ? null : now() }; repo.releases.unshift(made); return ok(made, 201) }
    if (rest === '/releases') return paged(given?.may.contents === 'write' ? repo.releases : repo.releases.filter(r => !r.draft), r => ({ ...r, html_url: `https://github.com/pavedroads/${name}/releases/tag/${r.tag_name}`, assets: (r.assets ?? []).map(assetOf) }))
    if ((hit = on('/releases/assets/(\\d+)'))) { const one = repo.releases.flatMap(r => r.assets ?? []).find(a => a.id === Number(hit![1])); return one ? (ask.headers.accept === 'application/octet-stream' ? { status: 200, body: one.data } : ok(assetOf(one))) : no(404, 'Not Found') }
    if ((hit = on('/releases/(\\d+)'))) {
      const release = repo.releases.find(r => r.id === Number(hit![1]))
      if (!release) return no(404, 'Not Found')
      if (method === 'PATCH') {
        if (release.draft && body.tag_name === undefined) release.tag_name = `untagged-${sha1(String(release.id)).slice(0, 20)}`          // seen at GitHub: a draft that is changed without its tag forgets it
        Object.assign(release, body); if (!release.draft && !release.published_at) { release.published_at = now(); if (!repo.refs.has(`tags/${release.tag_name}`)) repo.refs.set(`tags/${release.tag_name}`, repo.refs.get(`heads/${release.target_commitish}`) ?? release.target_commitish) } }
      return ok({ ...release, assets: (release.assets ?? []).map(assetOf) })
    }
    if ((hit = on('/issues/(\\d+)/comments'))) {
      const number = Number(hit[1]), issue = repo.issues.find(i => i.number === number)
      if (!issue) return no(404, 'Not Found')
      if (method === 'POST') { const made = { id: ++this.count, by, body: body.body }; issue.comments.push(made); return ok({ id: made.id }, 201) }
      return paged(issue.comments, c => ({ id: c.id, body: c.body, user: { login: c.by } }))
    }
    if ((hit = on('/issues/comments/(\\d+)'))) { const one = repo.issues.flatMap(i => i.comments).find(c => c.id === Number(hit![1])); if (!one) return no(404, 'Not Found'); if (method === 'PATCH') one.body = body.body; return ok({ id: one.id, body: one.body, user: { login: one.by } }) }
    if (rest === '/labels' && method === 'POST') { if (repo.labels.some(l => l.name.toLowerCase() === body.name.toLowerCase())) return no(422, 'Validation Failed'); repo.labels.push({ name: body.name, color: body.color ?? 'ededed', description: body.description ?? null }); return ok(repo.labels.at(-1), 201) }
    if (rest === '/labels') return paged(repo.labels, l => l)
    if (rest === '/issues' && method === 'POST') { const made = this.issue(name, { title: body.title, body: body.body ?? '', labels: body.labels ?? [], assignees: body.assignees ?? [], by }); return ok({ number: made.number, html_url: `https://github.com/pavedroads/${name}/issues/${made.number}` }, 201) }
    if (rest === '/issues') { const labels = query.get('labels')?.split(',') ?? [], state = query.get('state') ?? 'open'; return paged(repo.issues.filter(i => (state === 'all' || i.state === state) && labels.every(l => i.labels.includes(l))), issueOf) }
    if ((hit = on('/issues/(\\d+)'))) { const issue = repo.issues.find(i => i.number === Number(hit![1])); if (!issue) return no(404, 'Not Found'); if (method === 'PATCH') for (const key of ['title', 'body', 'state', 'labels'] as const) if (body[key] !== undefined) (issue as any)[key] = body[key]; issue.closed = issue.state === 'open' ? null : issue.closed ?? now(); return ok(issueOf(issue)) }
    if ((hit = on('/issues/(\\d+)/labels'))) { const pull = repo.pulls.find(p => p.number === Number(hit![1])), issue = repo.issues.find(i => i.number === Number(hit![1])), to = pull?.labels ?? issue?.labels; if (!to) return no(404, 'Not Found'); to.push(...(body.labels ?? [])); return ok(to.map(l => ({ name: l }))) }
    if ((hit = on('/attestations/(sha256:[0-9a-f]{64})'))) return paged(repo.proofs.get(hit[1]!) ?? [], bundle => ({ bundle, repository_id: repo.id }), 'attestations')
    if (rest === '/deployments' && method === 'POST') { const made = { id: ++this.count, ...body, statuses: [] as unknown[] }; repo.deployments.unshift(made); return ok(made, 201) }
    if (rest === '/deployments') return paged(repo.deployments.filter(d => (!query.get('environment') || d.environment === query.get('environment')) && (!query.get('sha') || d.ref === query.get('sha'))), d => d)
    if ((hit = on('/deployments/(\\d+)/statuses'))) { const one = repo.deployments.find(d => d.id === Number(hit![1])); if (!one) return no(404, 'Not Found'); if (method === 'POST') one.statuses.unshift({ ...body }); return ok(method === 'POST' ? body : one.statuses, method === 'POST' ? 201 : 200) }
    return no(404, `the stand-in does not know ${method} ${rest}`)
  }

  /** Somebody opens a pull request. On GitHub it shares its numbers and its comments with the issues. */
  open(name: string, about: { title: string; body?: string; head: string; by?: string; from?: string }): Pull {
    const repo = this.repo(name), pull: Pull = { number: ++repo.numbers, body: '', by: 'a-real-account', from: repo.name, ...about, base: 'main', state: 'open', merged: null, labels: [], updated: now(), reviews: [] }
    repo.pulls.push(pull)
    repo.issues.push({ number: pull.number, repository: repo.name, at: pull.updated, closed: null, title: pull.title, body: '', by: pull.by, state: 'open', labels: pull.labels, assignees: [], comments: [] })
    return pull
  }
  issue(name: string, about: Partial<Issue> & { title: string }): Issue {
    const repo = this.repo(name), issue: Issue = { number: ++repo.numbers, repository: repo.name, at: now(), closed: null, body: '', by: 'a-real-account', state: 'open', labels: [], assignees: [], comments: [], ...about }
    repo.issues.push(issue)
    return issue
  }

  private merge(repo: Repo, pull: Pull, sha: string | undefined, by: string, title?: string): { status: number; body: unknown } {
    const no = (status: number, message: string) => ({ status, body: { message } }), head = this.headOf(repo, pull)
    if (pull.state !== 'open') return no(405, 'Pull Request is not mergeable')
    if (sha && sha !== head) return no(409, 'Head branch was modified. Review and try the merge again.')
    for (const name of this.rule?.also ?? []) if (repo.checks.filter(c => c.head === head && c.name === name).at(-1)?.conclusion !== 'success') return no(405, `Repository rule violations found\n\nRequired status check "${name}" is failing.`)
    if (this.rule) { const last = repo.checks.filter(c => c.head === head && c.name === this.rule!.check && c.app === this.rule!.app).at(-1); if (!['success', 'neutral', 'skipped'].includes(last?.conclusion ?? '')) return no(405, `Required status check "${this.rule.check}" is expected.`) }
    const top = this.main(repo.name), mine = repo.commits.get(head)!, tree = new Map(top.tree)
    if (this.collides(repo, pull)) return no(405, 'Pull Request has merge conflicts')
    for (const { filename } of this.changes(repo, pull)) {
      mine.tree.has(filename) ? tree.set(filename, mine.tree.get(filename)!) : tree.delete(filename)
    }
    const commit = this.keep(repo, { tree, parents: [top.sha], message: title ?? `${pull.title} (#${pull.number})`, by });
    (pull as any).last = head
    this.move(repo, 'main', commit.sha)
    Object.assign(pull, { state: 'closed', merged: commit.sha, updated: now() })
    return { status: 200, body: { sha: commit.sha, merged: true } }
  }

  /** Did somebody change one of its files on main since it began? The real one looks at lines. */
  private collides(repo: Repo, pull: Pull): boolean {
    const start = repo.commits.get(this.start(repo, this.headOf(repo, pull)))!, top = this.main(repo.name)
    return this.changes(repo, pull).some(({ filename }) => top.tree.get(filename) !== start.tree.get(filename))
  }

  private appOf(jwt: string): App | undefined {
    const [head = '', claims = '', signature = ''] = jwt.split('.')
    try {
      const { iss, iat, exp } = JSON.parse(Buffer.from(claims, 'base64url').toString()), app = this.apps.get(Number(iss)), at = Date.now() / 1000
      return app && iat <= at && exp > at && exp - iat <= 600 && verify('sha256', Buffer.from(`${head}.${claims}`), createPublicKey(app.key), Buffer.from(signature, 'base64url')) ? app : undefined
    } catch { return undefined }
  }
  private pullOf(repo: Repo, p: Pull): unknown {
    const head = (p as any).last ?? this.headOf(repo, p)
    return {
      number: p.number, title: p.title, body: p.body, state: p.state, merged: p.merged !== null, merged_at: p.merged ? p.updated : null, created_at: p.updated, merge_commit_sha: p.merged, updated_at: p.updated, draft: false, user: { login: p.by }, labels: p.labels.map(name => ({ name })),
      head: { ref: p.head, sha: head, repo: { id: p.from === repo.name ? repo.id : 1, name: p.from, full_name: `${p.from === repo.name ? 'pavedroads' : 'somebody'}/${repo.name}` } }, base: { ref: p.base, repo: { id: repo.id, name: repo.name, full_name: `pavedroads/${repo.name}` } }, html_url: `https://github.com/pavedroads/${repo.name}/pull/${p.number}`,
      mergeable_state: p.state === 'open' && p.from === repo.name && this.collides(repo, p) ? 'dirty' : 'unknown',
    }
  }
  private runOf(repo: Repo, r: Run): unknown {
    return {
      id: r.id, name: r.name, path: r.path, event: r.event, head_branch: r.branch, head_sha: r.head, head_commit: { id: r.head, message: repo.commits.get(r.head)?.message ?? '' }, status: r.status, conclusion: r.conclusion, run_attempt: r.attempt, created_at: r.created, updated_at: r.updated, actor: { login: r.by }, triggering_actor: { login: r.by },
      html_url: `https://github.com/pavedroads/${repo.name}/actions/runs/${r.id}`, referenced_workflows: r.shared.map(s => ({ ...s, sha: sha1(s.path) })), head_repository: { full_name: r.from === repo.name ? `pavedroads/${repo.name}` : r.from, id: r.from === repo.name ? repo.id : 1 }, repository: { full_name: `pavedroads/${repo.name}`, id: repo.id },
      // GitHub goes by the name of the branch. So the change of a stranger, whose branch has the same name as one of ours, stands there too.
      pull_requests: r.event === 'pull_request' ? repo.pulls.filter(p => p.state === 'open' && p.head === r.branch && r.from === repo.name).map(({ number }) => ({ number })) : [],
    }
  }
}

const bearer = (ask: IncomingMessage) => (ask.headers.authorization ?? '').replace(/^Bearer /, '')
const commitOf = (c: Commit) => ({ sha: c.sha, commit: { message: c.message, tree: { sha: c.sha }, committer: { date: c.at } }, author: { login: c.by }, parents: c.parents.map(sha => ({ sha })) })
const assetOf = ({ id, name, data }: { id: number; name: string; data: Buffer }) => ({ id, name, size: data.length, state: 'uploaded', digest: `sha256:${createHash('sha256').update(data).digest('hex')}` })
const checkOf = (c: Check) => ({ id: c.id, name: c.name, head_sha: c.head, status: c.status, conclusion: c.conclusion, app: { id: c.app }, output: c.output, details_url: c.details_url })
const issueOf = (i: Issue) => ({ number: i.number, created_at: i.at, closed_at: i.closed, html_url: `https://github.com/pavedroads/${i.repository}/issues/${i.number}`, title: i.title, body: i.body, state: i.state, user: { login: i.by }, labels: i.labels.map(name => ({ name })), assignees: i.assignees.map(login => ({ login })) })

/** Which right a call needs. The merge of a pull request writes contents, as at GitHub. */
function rights(method: string, rest: string, isPull: (number: number) => boolean): string | undefined {
  const words = /^\/issues\/(\d+)\/comments$/.exec(rest)
  if (words && isPull(Number(words[1]))) return 'pull_requests'            // the right for issues is not enough there: 403, seen on 25 December 2026
  if (/^\/pulls\/\d+\/merge$/.test(rest)) return 'contents'
  if (/^\/(check-runs|commits\/[^/]+\/check-(runs|suites))/.test(rest)) return 'checks'
  if (/^\/(contents|git|releases|dispatches|commits|tarball|dependabot)/.test(rest)) return 'contents'
  if (rest.startsWith('/pulls')) return 'pull_requests'
  if (rest.startsWith('/labels')) return 'issues'
  for (const right of ['issues', 'actions', 'attestations', 'deployments']) if (rest.startsWith(`/${right}`)) return right
}

/** The key service as `api/github.ts` asks it: signs with the key of an App for whoever has the right pass. `silent` plays the bad day. */
export async function standInKeyService(app: App, name = 'pave', pass = 'let-me-sign') {
  const it = { url: '', pass, silent: false, signed: 0, close: async () => {} }
  const server = createServer(async (ask, answer) => {
    let text = ''
    for await (const piece of ask) text += piece
    if (it.silent) return ask.socket.destroy()
    const { input, signature_algorithm } = JSON.parse(text || '{}'), right = ask.headers['x-vault-token'] === pass && ask.url === `/v1/transit/sign/${name}/sha2-256` && signature_algorithm === 'pkcs1v15'
    if (right) it.signed++
    answer.writeHead(right ? 200 : 403).end(JSON.stringify(right ? { data: { signature: `vault:v1:${sign('sha256', Buffer.from(input, 'base64'), app.key).toString('base64')}` } } : { errors: ['permission denied'] }))
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  it.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  it.close = () => new Promise(done => { server.closeAllConnections(); server.close(() => done()) })
  return it
}

/** A repository as GitHub packs it, below one folder. */
export function tar(folder: string, files: Map<string, string>): Buffer {
  const parts: Buffer[] = []
  for (const [path, text] of files) {
    const data = Buffer.from(text), head = Buffer.alloc(512), whole = `${folder}/${path}`, cut = Buffer.byteLength(whole) > 100 ? whole.lastIndexOf('/', 150) : -1
    head.write(whole.slice(cut + 1), 0); head.write('0000644\0', 100); head.write(data.length.toString(8).padStart(11, '0'), 124); head.write('0', 156); head.write('ustar\0' + '00', 257)
    if (cut > 0) head.write(whole.slice(0, cut), 345)
    parts.push(head, data, Buffer.alloc((512 - data.length % 512) % 512))
  }
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]))
}

/** A small zip, as GitHub packs what a run leaves behind. */
export function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [], list: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), packed = deflateRawSync(data), title = Buffer.from(name), head = Buffer.alloc(30), line = Buffer.alloc(46)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8); head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(title.length, 26)
    line.writeUInt32LE(0x02014b50, 0); line.writeUInt16LE(20, 4); line.writeUInt16LE(20, 6); line.writeUInt16LE(8, 10); line.writeUInt32LE(crc32(data), 16); line.writeUInt32LE(packed.length, 20); line.writeUInt32LE(data.length, 24); line.writeUInt16LE(title.length, 28); line.writeUInt32LE(at, 42)
    parts.push(head, title, packed); list.push(line, title)
    at += 30 + title.length + packed.length
  }
  const middle = Buffer.concat(list), end = Buffer.alloc(22), count = Object.keys(files).length
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(middle.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, middle, end])
}
