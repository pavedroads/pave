// Plays the platform for the tests, and for whoever wants to try the command: the sign-in, Pave and one app, behind one door.
//   node command/test/stand-in.ts 7090 /tmp/repositories        it says what to type in the other terminal
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { StandIn as Contract } from '@pavedroads/specs/stand-in'
import { newRepository, withLine } from '../../api/apps.ts'
import { costOfNew } from '../../api/costs.ts'
import { starter } from './starter.ts'

export type Asked = { method: string, path: string, body: any, person?: string, headers: IncomingMessage['headers'] }
type Reply = { status: number, body: any }
/** What Pave writes down: after how many seconds, what, the rest of it, and whom the ask waits for from then on. */
type Step = [number, string, object?, string?]
type Story = { asked: { person: string, at: string }, shown: number, record: any, waits: (string | undefined)[], happens?: (what: string) => void }

const minute = 60_000, day = 24 * 60 * minute
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
const token = (claims: object) => ['{}', JSON.stringify(claims), 'x'].map(text => Buffer.from(text).toString('base64url')).join('.')
const site = 'https://pavedroads.dev'

export const people: Record<string, { name: string, groups: string[] }> = {
  'leila-haddad': { name: 'Leila Haddad', groups: ['checkout', 'checkout-engineer'] },
  'sofia-marques': { name: 'Sofia Marques', groups: ['checkout', 'checkout-approver'] },
  'owen-price': { name: 'Owen Price', groups: ['checkout', 'checkout-engineer', 'on-call'] },
  'ines-carvalho': { name: 'Ines Carvalho', groups: [] },
  'chloe-dubois': { name: 'Chloe Dubois', groups: ['settlement', 'settlement-engineer', 'on-call'] },
  'tom-okafor': { name: 'Tom Okafor', groups: ['platform', 'platform-platform'] },
}

const apps: Record<string, { team: string, purpose: string }> = {
  refunds: { team: 'checkout', purpose: 'Gives a customer their money back' }, payments: { team: 'checkout', purpose: 'Takes a payment by card' },
  payouts: { team: 'settlement', purpose: 'Pays our merchants each night' }, ledger: { team: 'settlement', purpose: 'Remembers every movement of money' },
  fees: { team: 'settlement', purpose: 'Works out what a merchant pays us' },
}

export class StandIn {
  server: Server
  port = 0
  asked: Asked[] = []
  /** Answers of one test, before all others: 'POST /v1/apps'. */
  says: Record<string, (body: any, person: string) => Reply | undefined> = {}
  /** Seconds that a pass is good for. */
  life = 600
  signedIn = true
  strong = true
  gitHub = true
  /** Pave takes the call and never answers. */
  silent = false
  person = 'leila-haddad'
  /** A folder that plays GitHub: each new app gets its repository there, with the files that `starter` makes from the answers. */
  repositories = ''
  starter: (answers: any) => Iterable<[string, string]> = () => []
  /** The stand-in of `company-specs`: it answers in place of the short stories below, and refuses what the contract does not know. */
  contract?: Contract
  private signedInAt = 0
  private apps: Record<string, { team: string, purpose: string, repository?: string }> = { ...apps }
  private proof = ''
  private stories = new Map<string, Story>()
  private keys = new Map<string, Reply>()

  constructor() { this.server = createServer((request, response) => { void this.answer(request).then(({ status, body, headers }) => response.writeHead(status, { 'content-type': 'application/json', connection: 'close', ...headers }).end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))) }) }
  listen(port = 0): Promise<this> { return new Promise(done => this.server.listen(port, '127.0.0.1', () => { this.port = (this.server.address() as AddressInfo).port; done(this) })) }
  stop(): void { this.server.close(); this.server.closeAllConnections() }
  get address() { return `pavedroads.localhost:${this.port}` }
  get gitHubAt() { return `http://127.0.0.1:${this.port}/pavedroads` }
  get issuer() { return `http://login.${this.address}/realms/pavedroads` }

  private async answer(request: IncomingMessage): Promise<{ status: number, body: any, headers?: Record<string, string> }> {
    let text = ''
    for await (const part of request) text += part
    const url = new URL(request.url!, 'http://x'), place = request.headers.host!.split('.pavedroads.')[0]
    if (place === 'login') return this.signIn(url, new URLSearchParams(text))
    if (place === 'api' && this.silent) return new Promise(() => {})
    if (place === 'api' && this.contract) return this.contract.answer({ method: request.method!, path: request.url!, headers: request.headers, body: text ? JSON.parse(text) : undefined })
    if (place === 'api') return this.pave(request, url, text)
    if (url.pathname.startsWith('/pavedroads/')) return this.gitHub ? this.gitHubSays(url.pathname.slice(12)) : { status: 503, body: '' }
    return { status: 200, body: { from: place, person: request.headers['x-pavedroads-person'] ?? null, pass: 'authorization' in request.headers } }
  }

  // ---- the sign-in, as Keycloak answers
  private signIn(url: URL, form: URLSearchParams): { status: number, body: any, headers?: Record<string, string> } {
    const path = url.pathname.replace('/realms/pavedroads', '')
    const no = (error: string, error_description = error) => ({ status: 400, body: { error, error_description } })
    if (path === '/.well-known/openid-configuration') return { status: 200, body: { issuer: this.issuer, authorization_endpoint: `${this.issuer}/auth`, token_endpoint: `${this.issuer}/token`, end_session_endpoint: `${this.issuer}/logout`, device_authorization_endpoint: `${this.issuer}/device` } }
    if (path === '/auth') { // the browser comes, somebody signs in, and goes back
      this.proof = url.searchParams.get('code_challenge')!
      if (url.searchParams.get('prompt') === 'login') this.strong = true
      return { status: 302, body: '', headers: { location: `${url.searchParams.get('redirect_uri')}?${new URLSearchParams({ state: url.searchParams.get('state')!, iss: this.issuer, code: 'c' })}` } }
    }
    if (path === '/device') { this.proof = form.get('code_challenge')!; return { status: 200, body: { device_code: 'd', user_code: 'ABCD-EFGH', verification_uri_complete: `${this.issuer}/device?user_code=ABCD-EFGH`, expires_in: 30, interval: 0.05 } } }
    if (path === '/logout') { this.signedIn = false; return { status: 204, body: '' } }
    if (path !== '/token') return { status: 404, body: '' }
    if (form.get('grant_type') === 'refresh_token') return this.signedIn ? { status: 200, body: this.tokens() } : no('invalid_grant')
    if (createHash('sha256').update(form.get('code_verifier')!).digest('base64url') !== this.proof) return no('invalid_grant', 'PKCE verification failed')
    this.signedIn = true
    this.signedInAt = Math.floor(Date.now() / 1000)
    return { status: 200, body: this.tokens() }
  }
  private tokens = () => {
    const { name, groups } = people[this.person]
    return { access_token: token({ preferred_username: this.person, name, groups: ['everyone', `me-${this.person}`, ...groups], auth_time: this.signedInAt, exp: Math.floor(Date.now() / 1000) + this.life }), expires_in: this.life, refresh_token: 'renew', refresh_expires_in: 36_000 }
  }

  // ---- Pave
  private pave(request: IncomingMessage, url: URL, text: string): Reply {
    const method = request.method!, body = text ? JSON.parse(text) : undefined, path = url.pathname
    if (path === '/health') return { status: 200, body: {} }
    if (path === '/v1/heartbeat') return this.says['GET /v1/heartbeat']?.(undefined, '') ?? { status: 200, body: { api: ago(0), steps: ago(5000), github: ago(20_000), releases: ago(4000), clock: ago(30_000), database: ago(1000) } }
    const pass = /^Bearer .+\.(.+)\./.exec(request.headers.authorization ?? '')?.[1]
    if (!pass) return { status: 401, body: { message: 'Your sign-in has ended.', page: `${site}/no/sign-in-again/` } }
    const person = JSON.parse(Buffer.from(pass, 'base64url').toString()).preferred_username as string
    this.asked.push({ method, path: path + url.search, body, person, headers: request.headers })
    const plan = url.searchParams.get('plan') === 'yes', key = request.headers['idempotency-key'] as string | undefined
    if (method === 'POST' && !key) return { status: 400, body: { message: 'An ask needs its own Idempotency-Key.' } }
    const before = key && !plan ? this.keys.get(key) : undefined
    const reply = before ?? this.says[`${method} ${path}${plan ? '?plan=yes' : ''}`]?.(body, person) ?? (method === 'POST' ? this.change(path, body, person, plan) : this.look(path, url.searchParams, person))
    if (key && !plan && reply.status < 300) this.keys.set(key, reply)
    return reply
  }

  private look(path: string, ask: URLSearchParams, person: string): Reply {
    const [, , what, name, more] = path.split('/')
    const good = (body: object): Reply => ({ status: 200, body })
    const missing = (message: string): Reply => ({ status: 404, body: { message, page: `${site}/no/not-found/` } })
    if (what === 'me') return good({ account: person, name: people[person].name, teams: people[person].groups.filter(g => g.startsWith('checkout-')).map(g => ({ team: 'checkout', role: g.slice(9) })), onCall: people[person].groups.includes('on-call') })
    if (what === 'waiting') return good({ waits: [{ record: 'R-1077', what: 'refunds v1.2.0 wants to go live', app: 'refunds', since: ago(12 * minute) }] })
    if (what === 'agents') return good({ agents: [{ name: 'upkeep', team: 'platform', purpose: 'Opens a pull request when a base is old', level: 2 }] })
    if (what === 'secrets') return good({ secrets: [{ component: 'api', name: 'CARD_PROCESSOR_KEY', places: { development: '2026-12-01T09:00:00Z' } }, { component: 'sender', name: 'BANK_KEY' }] })
    if (what === 'records' && name) return this.next(name)
    if (what === 'records') return this.why(ask.get('about') ?? '', ask.get('environment') ?? 'production')
    if (what === 'teams') return name === 'checkout' ? good({ name, purpose: 'Takes payments and gives money back', buddy: 'settlement', people: [{ name: 'Sofia Marques', role: 'approver', lead: true }, { name: 'Leila Haddad', role: 'engineer' }, { name: 'Owen Price', role: 'engineer', onCall: true }, { name: 'Yuki Tanaka', role: 'approver', accepted: false }], budget: { used: 84, limit: 200 }, apps: [{ name: 'payments' }, { name: 'refunds' }], links: { board: 'https://github.com/orgs/pavedroads/projects/3', wiki: 'https://github.com/pavedroads/team-checkout' } }) : missing(`There is no team ${name}.`)
    if (what === 'apps' && !name) return good({ apps: Object.entries(this.apps).map(([name, app]) => ({ name, ...app })) })
    if (what !== 'apps' || !this.apps[name]) return missing(`There is no app ${name}. pave app list shows them all.`)
    if (more === 'logs') return good({ lines: [{ at: '2026-12-24T09:41:00', component: 'api', environment: 'production', text: 'called payments: blocked' }], hidden: 'names and accounts are hidden' })
    if (more === 'releases' && !apps[name]) return good(this.firstRelease(name))
    if (more === 'releases') return good({ next: { version: 'v1.2.0', says: 'waits for a yes', record: 'R-1077' }, versions: [{ version: 'v1.1.0', word: 'Latest', what: 'Tell the ledger', wrote: 'Owen', asked: 'Leila', agreed: 'Sofia', live: ago(6 * day), share: 100, record: 'R-1063' }, { version: 'v1.0.0', word: 'Before', what: 'First version', wrote: 'Leila', asked: 'Leila', agreed: 'Sofia', live: ago(20 * day), share: 0, record: 'R-1042' }] })
    if (!apps[name]) return good({ name, ...this.apps[name], runs: { places: [{ environment: 'production', version: this.firstRelease(name).versions.length ? 'v1.0.0' : undefined, healthy: true }, { environment: 'staging', version: 'v1.0.0', healthy: true }, { environment: 'development', version: 'v1.0.0', healthy: true }] }, lastChange: { version: 'v1.0.0', at: ago(minute), asked: 'Leila Haddad' } })
    return good({
      name, ...apps[name], runs: { places: ['development', 'staging', 'production'].map(environment => ({ environment, version: 'v1.2.0', healthy: true, share: 100 })) },
      promise: { goals: [{ what: 'answered', goal: 99.9, allowed: 1000, used: 180 }] }, cost: { total: 38, lines: [{ what: 'database', pounds: 9 }, { what: 'shared', pounds: 6 }] },
      lastChange: { version: 'v1.2.0', at: ago(day), asked: 'Owen Price', record: 'R-1071' },
    })
  }

  /** The first release of an app that was made here: it waits for somebody, and later every customer has it. */
  private firstRelease(app: string) {
    const story = this.stories.get('R-1077'), mine = story?.record.app === app ? story : undefined, next = { version: 'v1.0.0', label: 'major', changes: [{ what: 'The first version' }], says: 'runs in staging' }
    if (!mine) return { next, versions: [] }
    if (mine.shown <= mine.record.entries.length) return { next: { ...next, says: 'waits for a yes from Sofia or Yuki', record: 'R-1077' }, versions: [] }
    return { versions: [{ version: 'v1.0.0', word: 'Latest', what: 'First version', wrote: 'Leila', asked: 'Leila', agreed: 'Sofia', live: ago(minute), share: 100, record: 'R-1077' }] }
  }

  private why(about: string, environment: string): Reply {
    if (about !== 'refunds/db') return { status: 404, body: { message: `Nobody wrote anything down about ${about}.`, hint: 'Is it the name from app.yaml? For example: pave why refunds/db', page: `${site}/no/not-found/` } }
    return { status: 200, body: { parts: [{
      name: 'db', what: `Database, medium, in ${environment}`, since: ago(20 * day), why: 'Remembers every refund', asked: { by: 'Leila Haddad', at: ago(21 * day), with: 'pave' }, agreed: { by: 'Sofia Marques', change: 'pull request 3' },
      live: { version: 'v1.0.0', asked: 'Leila', agreed: 'Sofia Marques' }, rules: { passed: 8, exceptions: 0 }, cost: 9, team: 'checkout', backup: { every: '5 min', tested: ago(9 * day) }, used: '41 calls a minute', records: ['R-1042', 'R-1058'],
    }] } }
  }

  private change(path: string, body: any, person: string, plan: boolean): Reply {
    const [, , what, name, verb] = path.split('/')
    if (what === 'records') return { status: 200, body: { page: `http://approve.${this.address}/requests/${name}` } }
    if (what === 'agents' && !this.strong) return { status: 401, body: { again: true, message: 'Touch your key once more, then it stops.', page: `${site}/no/sign-in-again/` } }
    if (what === 'apps' && !name) {
      const owner = this.apps[body.name]?.team
      if (owner) return { status: 409, body: { message: `${body.name} belongs to ${owner[0].toUpperCase()}${owner.slice(1)}. A name is never given twice.`, page: `${site}/no/name-is-taken/` } }
      const repository = newRepository(body), address = `http://${body.name}.development.${this.address}`, at = `https://github.com/pavedroads/${repository}`
      if (plan) return would(`repository pavedroads/${repository}`, `owner ${body.team} (approvers: Sofia and Yuki)`, `starter code in ${body.language === 'java' ? 'Java' : 'Node'}, with one component ${body.type}`, `runs at ${address}`, `cost about £${costOfNew(body.type, body.tier)} a month`)
      this.apps[body.name] = { team: body.team, purpose: body.purpose, repository }
      return this.tell('R-1042', 'create', person, { app: body.name, usually: '10 minutes' }, [
        [0, 'asked', {}, 'the check of pave-approval'], [43, 'name-is-yours', { says: 'the name is yours' }, 'the repository'], [112, 'repository-ready', { repository: at, says: `repository ready: ${at}` }],
        [115, 'first-files', { says: 'first files are in it, and the first build begins' }, 'the first build'], [466, 'runs', { version: 'v1.0.0', address, says: 'v1.0.0 runs in development' }], [466, 'done'],
      ], what => { if (this.repositories && (what === 'repository-ready' || what === 'first-files')) this.repository(repository, what === 'first-files' ? body : undefined) })
    }
    if (what === 'releases' && !apps[body.app] && !plan) {
      return this.tell('R-1077', 'release', person, { app: body.app, version: 'v1.0.0', waitsFor: 'Sofia or Yuki', changes: ['first version for customers', 'read by Sofia'], asked: ['Sofia', 'Yuki'] }, [[1, 'asked'], [140, 'Sofia said yes'], [201, 'runs in production, closed for ten minutes'], [812, 'done']])
    }
    if (verb === 'rollback') return plan ? would('v1.2.0 back to v1.1.0, for every call') : this.tell('R-1080', 'rollback', person, { app: name, from: 'v1.2.0', to: 'v1.1.0', team: this.apps[name]?.team }, [[1, 'asked'], [20, 'told'], [41, 'done']])
    if (what === 'releases') return plan ? would('copies 2 to 3', 'REFUND_WINDOW_DAYS 90 to 120') : this.tell('R-1077', 'release', person, { app: body.app, version: 'v1.2.0', waitsFor: 'Sofia or Yuki', usually: 'half an hour', changes: ['copies 2 to 3', 'REFUND_WINDOW_DAYS 90 to 120', 'read by Sofia', 'error budget 82% left'], asked: ['Sofia', 'Yuki'] }, [[1, 'asked'], [600, 'Sofia said yes'], [900, 'done']])
    if (verb === 'retire' && name === 'fees') return { status: 422, body: { message: 'Not yet: payouts still calls it.', hint: 'Remove that line, then ask again.', page: `${site}/no/still-called/` } }
    if (plan) return would(`${verb ?? what} ${name ?? body.app ?? ''}`.trim())
    return this.tell(what === 'partners' ? 'P-17' : what === 'exceptions' ? 'E-9' : 'R-1090', verb ?? what, person, { app: name ?? body.app, owner: 'Security', until: ago(-60 * minute) }, [[1, 'asked'], [2, 'done']])
  }

  /** What the command asks GitHub: the versions of itself, and the files of others on main. They are those of the example company in `company-specs`. */
  private gitHubSays(path: string): { status: number, body: any } {
    const company = join(import.meta.dirname, '../../node_modules/@pavedroads/specs/company'), [repository, what, commit] = path.split('/')
    const mine = join(this.repositories, `${repository}.git`), main = createHash('sha1').update(repository).digest('hex')
    if (what === 'info') return existsSync(mine) || existsSync(join(company, repository)) || repository === 'platform-cli' ? { status: 200, body: [`003d${main} refs/heads/main`, ...['v1.0.0', 'v1.1.0', 'v1.2.0'].map((tag, k) => `003d${'abc'[k].repeat(40)} refs/tags/${tag}`), ''].join('\n') } : { status: 401, body: 'Repository not found.' }
    if (what === main) return existsSync(mine) ? { status: 200, body: execFileSync('git', ['--git-dir', mine, 'show', 'main:app.yaml']) } : existsSync(join(company, repository, 'app.yaml')) ? { status: 200, body: readFileSync(join(company, repository, 'app.yaml')) } : { status: 404, body: '' }
    if (what !== 'tar.gz' || commit !== main || !existsSync(join(company, repository))) return { status: 404, body: `${path} is not here` }
    const work = mkdtempSync(join(tmpdir(), 'pave-company-'))
    cpSync(join(company, repository), join(work, repository), { recursive: true })
    if (repository === 'company-org') { const file = join(work, 'company-org/repositories.yaml'); writeFileSync(file, Object.values(this.apps).reduce((text, app) => (app.repository ? withLine(text, app.repository, app.team) : text), readFileSync(file, 'utf8'))) }
    const packed = execFileSync('tar', ['-cz', '-C', work, repository])
    rmSync(work, { recursive: true, force: true })
    return { status: 200, body: packed }
  }

  /** GitHub makes it with nothing in it. The first files come later, in a commit of Pave. */
  private repository(name: string, body?: any): void {
    const bare = join(this.repositories, `${name}.git`), work = mkdtempSync(join(tmpdir(), 'pave-new-'))
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=pave', '-c', 'user.email=pave@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: work, stdio: 'ignore' })
    for (const [path, text] of body ? this.starter({ ...body, owner: body.team, language: body.language ?? 'node' }) : []) { mkdirSync(dirname(join(work, path)), { recursive: true }); writeFileSync(join(work, path), text) }
    git('init', '--quiet', '--initial-branch=main'); git('add', '--all'); git('commit', '--quiet', '--allow-empty', '-m', body ? `Start ${body.name}` : 'Initial commit')
    rmSync(bare, { recursive: true, force: true }); git('clone', '--quiet', '--bare', '.', bare)
    rmSync(work, { recursive: true, force: true })
  }

  /** A story that somebody follows: each look shows one step more, so no test waits for minutes. */
  private tell(record: string, ask: string, person: string, more: object, steps: Step[], happens?: Story['happens']): Reply {
    const start = Date.now()
    const page = `http://portal.${this.address}/records/${record}`
    const entries = steps.map(([second, what, data], n) => ({ n: n + 1, at: new Date(start + second * 1000).toISOString(), who: 'pave', what, ...(data ? { data } : {}) }))
    this.stories.set(record, { asked: { person, at: new Date(start).toISOString() }, shown: 1, record: { record, ask, page, agreed: [{ person: 'Sofia', at: ago(0) }], ...more, entries }, waits: steps.map(step => step[3]), happens })
    return { status: 202, body: { record, page, usually: '10 minutes', waitsFor: 'the first step', ...more } }
  }
  private next(record: string): Reply {
    const story = this.stories.get(record)
    if (!story) return { status: 404, body: { message: `There is no run record ${record}.` } }
    const entries = story.record.entries.slice(0, story.shown++), over = entries.length === story.record.entries.length, waitsFor = story.waits[entries.length - 1]
    if (story.shown <= story.record.entries.length + 1) story.happens?.(entries.at(-1).what)
    return { status: 200, body: { ...story.record, asked: story.asked, entries, state: over ? 'done' : 'open', ...(waitsFor ? { waitsFor } : {}), ...(over ? { waitsFor: undefined, usually: undefined } : {}) } }
  }
}
const would = (...steps: string[]): Reply => ({ status: 200, body: { would: steps } })

if (import.meta.main) {
  const [port = '7090', folder] = process.argv.slice(2), it = new StandIn(), more: string[] = []
  if (folder) {
    mkdirSync(it.repositories = folder, { recursive: true })
    more.push(`  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://${folder}/.insteadOf" GIT_CONFIG_VALUE_0="http://127.0.0.1:${port}/pavedroads/"`)
    it.starter = await starter() ?? it.starter
  }
  await it.listen(Number(port))
  console.log(['The stand-in listens. In another terminal:', `  export PAVE_ADDRESS=${it.address} PAVE_GITHUB=${it.gitHubAt}`, ...more].join('\n'))
}
