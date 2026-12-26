// GitHub, for our programs. They sign in as one of our Apps, with a token for one repository, only the rights of one step, and one hour at most.
// The key of the App never comes here: a key service signs. GitHub never calls us, so we ask, and most answers are "nothing new", which cost nothing.
import { AsyncLocalStorage } from 'node:async_hooks'

export type Right = 'read' | 'write'
export type Rights = Partial<Record<'actions' | 'attestations' | 'checks' | 'contents' | 'deployments' | 'issues' | 'pull_requests' | 'workflows', Right>>
/** Signs a text with the key of the App and gives the signature as base64url. */
export type Sign = (text: string) => Promise<string>

/** GitHub or the key service does not answer. It is nobody's fault, and the same question is asked again later. */
export class Silent extends Error {
  readonly status = 503
}
/** GitHub answers no. The same question gets the same answer. */
export class Refused extends Error {
  readonly status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}
/** The repository is not there, or not there yet: the one of a new app comes a minute after its line in `company-org`. */
export const isMissing = (error: unknown): boolean => error instanceof Refused && [404, 422].includes(error.status)

const LONGEST = 20_000           // milliseconds for one answer
const SHORT = 5_000              // for the first word of an answer, when somebody waits for it in front of a screen, or when GitHub did not answer just before
const LARGEST = 32 * 1024 * 1024 // bytes of one answer
const REMEMBERED = 10_000        // under which name a repository opened. An old name goes on working at GitHub, so this can be a little out of date
const base64url = (data: unknown): string => Buffer.from(JSON.stringify(data)).toString('base64url')

/** The key service: the transit engine of OpenBao. `pass` gives the pass of this program for it. */
export function keyService(address: string, key: string, pass: () => Promise<string>): Sign {
  return async text => {
    const token = await pass()
    let answer: Response
    try {
      answer = await fetch(`${address}/v1/transit/sign/${key}/sha2-256`, {
        method: 'POST', headers: { 'x-vault-token': token }, signal: AbortSignal.timeout(LONGEST),
        body: JSON.stringify({ input: Buffer.from(text).toString('base64'), signature_algorithm: 'pkcs1v15' }),
      })
    } catch { throw new Silent('Our key service does not answer') }
    const said: any = await answer.json().catch(() => ({}))
    const signature = String(said.data?.signature ?? '').split(':')[2]        // vault:v1:<base64>
    if (!answer.ok || !signature) throw new Silent(`Our key service gives no signature (${answer.status})`)
    return Buffer.from(signature, 'base64').toString('base64url')
  }
}

type Settings = { app: number; sign: Sign; url?: string; owner?: string; patience?: { long: number; short: number } }
type Token = { token: string; until: number }
type Pass = { name: string; token: string }
type Seen = { mark: string; text: string; next?: string }
/** One hour of GitHub, as its answers count it. `most`: who asked how often. What did not change since is free. */
export type Hour = { left: number; of: number; until: number; free: number; most: Map<string, number> }

const asks = new AsyncLocalStorage<string>()
/** Whatever `work` asks GitHub counts for `who`: a loop, a step, or a call. */
export const askedBy = <T>(who: string, work: () => Promise<T>): Promise<T> => asks.run(who, work)
/** Only comfort. It waits when so little of the hour is left, and the rest is for releases, going back, stopping and orders. */
const COMFORT = ['previews', 'boards', 'dependabot', 'agents'], KEPT = 1500
const LARGEST_MEMORY = 32 * 1024 * 1024
const clock = (at: number): string => new Date(Math.ceil(at / 60_000) * 60_000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

export class GitHub {
  readonly settings: Required<Settings>
  readonly tokens = new Map<string, Promise<Token>>()
  readonly seen = new Map<string, Seen>()
  readonly told = new Map<string, { text: string; data: any }>()
  hours: Hour[] = []
  private kept = 0
  /**
   * Under which names GitHub may know a repository now, the likeliest first. Whoever uses this client says it, `newest` after one more look into `company-org`.
   * The repository of an app gets another name once in its life, and `company-org` says it about a minute before GitHub does.
   */
  names: (repository: string, newest: boolean) => Promise<string[]> = async repository => [repository]
  /** The name that opened a repository just now. For a few seconds it is asked for first. */
  readonly opened = new Map<string, { name: string; until: number }>()
  installation: Promise<number> | undefined
  quietUntil = 0
  /** It let a question wait until we gave up. From then on one question at a time finds out whether it is back, and everybody else hears at once that it is silent. */
  private hangs = false
  private looking = false

  constructor(settings: Settings) { this.settings = { url: 'https://api.github.com', owner: 'pavedroads', patience: { long: LONGEST, short: SHORT }, ...settings } }

  /** One repository, with the rights of one step, by the name that we use for it. */
  with(repository: string, rights: Rights): Repository { return new Repository(this, repository, rights) }

  /** Asks under one name of a repository after the other, until one is right. When none is, `company-org` may have a newer one. When that is not right either, the first no counts. */
  async under<T>(repository: string, ask: (name: string) => Promise<T>, wrong: (error: any) => boolean = isMissing): Promise<T> {
    const tried = new Set<string>()
    let first: unknown
    for (const newest of [false, true]) for (const name of await this.names(repository, newest)) {
      if (tried.has(name)) continue
      tried.add(name)
      try { return await ask(name) } catch (error) { if (!wrong(error)) throw error; first ??= error }
    }
    throw first
  }

  /** A pass is made for a name, so the name that gets one is the right one. Whoever asks goes there under the same name. */
  async pass(repository: string, rights: Rights): Promise<Pass> {
    const by = async (name: string): Promise<Pass> => ({ name, token: await this.token(name, rights) }), last = this.opened.get(repository)
    if (last && last.until > Date.now()) try { return await by(last.name) } catch (error) { if (!isMissing(error)) throw error }
    const pass = await this.under(repository, by)
    this.opened.set(repository, { name: pass.name, until: Date.now() + REMEMBERED })
    return pass
  }

  /** The token is kept until five minutes before its end. Two steps with the same rights share it. */
  async token(repository: string, rights: Rights): Promise<string> {
    const name = `${repository} ${JSON.stringify(Object.entries(rights).sort())}`
    const had = this.tokens.get(name)
    if (had) {
      const kept = await had.catch(() => undefined)
      if (kept && kept.until > Date.now()) return kept.token
      if (this.tokens.get(name) === had) this.tokens.delete(name)
      return this.token(repository, rights)
    }
    const fresh = this.newToken(repository, rights)
    this.tokens.set(name, fresh)
    fresh.catch(() => { if (this.tokens.get(name) === fresh) this.tokens.delete(name) })
    return (await fresh).token
  }

  forget(repository: string, rights: Rights): void { this.tokens.delete(`${repository} ${JSON.stringify(Object.entries(rights).sort())}`) }

  private async newToken(repository: string, rights: Rights): Promise<Token> {
    this.installation ??= this.asApp('GET', `/orgs/${this.settings.owner}/installation`).then(found => found.id as number)
    const id = await this.installation.catch(error => { this.installation = undefined; throw error })
    const made = await this.asApp('POST', `/app/installations/${id}/access_tokens`, { repositories: [repository], permissions: rights })
    return { token: made.token, until: Date.parse(made.expires_at) - 300_000 }
  }

  private async asApp(method: string, path: string, body?: unknown): Promise<any> {
    const seconds = Math.floor(Date.now() / 1000)
    const text = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({ iss: this.settings.app, iat: seconds - 60, exp: seconds + 480 })}`
    const answer = await this.send(method, `${this.settings.url}${path}`, { authorization: `Bearer ${text}.${await this.settings.sign(text)}` }, body)
    if (answer.ok) return answer.json()
    throw new Refused(`GitHub answers ${answer.status} to ${method} ${path}: ${await reason(answer)}`, answer.status)
  }

  /** Read by people, so it is London time, and the minute is over when they try again. */
  private wait(): Silent { return new Silent(`GitHub asks us to wait until ${clock(this.quietUntil)}`) }

  /**
   * GitHub keeps more than one count for all our tokens and gives them one name: what stands in Git (`/git/…`) has an hour of its own.
   * So an answer counts in the hour whose end it names. GitHub names that a few seconds earlier or later from one answer to the next.
   */
  count(answer: Response): void {
    const { headers } = answer, now = Date.now(), until = Number(headers.get('x-ratelimit-reset')) * 1000, left = Number(headers.get('x-ratelimit-remaining') ?? NaN), of = Number(headers.get('x-ratelimit-limit'))
    if (!(until > now) || !(left >= 0) || (headers.get('x-ratelimit-resource') ?? 'core') !== 'core') return
    let hour = this.hours.find(one => Math.abs(one.until - until) < 60_000)
    if (!hour) this.hours = [...this.hours.filter(one => one.until > now), hour = { left, of, until, free: 0, most: new Map() }]
    const who = asks.getStore() ?? 'nobody named it'
    hour.left = Math.min(hour.left, left)
    if (answer.status === 304) hour.free++; else hour.most.set(who, (hour.most.get(who) ?? 0) + 1)
  }
  /** Of the hours that run now, the one with the least left. */
  get hour(): Hour | undefined { return this.hours.filter(one => one.until > Date.now()).sort((one, other) => one.left - other.left)[0] }
  /** Waits until the hour is over, when it is only comfort and little is left. */
  spare(): void {
    const { hour } = this
    if (hour && hour.left < KEPT && COMFORT.includes(asks.getStore() ?? '')) throw new Silent(`Little is left of GitHub's hour, so this waits until ${clock(hour.until)}`)
  }
  /** What GitHub said, with its mark, the newest last. The oldest goes when all of it gets too large. */
  keep(name: string, one: Seen | undefined): void {
    const had = this.seen.get(name)
    if (had) { this.seen.delete(name); this.kept -= had.text.length }
    if (one) { this.seen.set(name, one); this.kept += one.text.length }
    for (const [old, { text }] of this.seen) { if (this.kept <= LARGEST_MEMORY) return; this.seen.delete(old); this.kept -= text.length }
  }

  /** Everything goes through here, so nothing is asked while GitHub wants to be left alone. */
  async send(method: string, url: string, headers: Record<string, string>, body?: unknown, led = false): Promise<Response> {
    if (this.quietUntil > Date.now()) throw this.wait()
    const look = this.hangs, { long, short } = this.settings.patience
    if (look && this.looking) throw new Silent('GitHub does not answer')
    if (look) this.looking = true
    // Whoever is on call goes back within seconds, also when GitHub hangs: Pave has kept what it needs for that. A change gets its time, or nobody knows whether it was made.
    const reads = method === 'GET' || url.endsWith('/access_tokens'), patience = reads && (look || /^(GET|POST) /.test(asks.getStore() ?? '')) ? short : long
    const stop = new AbortController(), began = performance.now(), over = setTimeout(() => stop.abort(), patience)
    let answer: Response
    try {
      answer = await fetch(url, {
        method, signal: stop.signal, body: body === undefined ? undefined : JSON.stringify(body), redirect: method === 'GET' ? 'follow' : 'manual',
        headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'pavedroads', ...headers },
      })
      this.hangs = false
    } catch {
      this.hangs ||= performance.now() - began >= short        // one that refuses at once costs nobody any time
      throw new Silent('GitHub does not answer')
    } finally { clearTimeout(over); if (look) this.looking = false }
    setTimeout(() => stop.abort(), long).unref()               // the rest of the answer
    if (answer.status >= 500) { await answer.body?.cancel(); throw new Silent(`GitHub answers ${answer.status}`) }
    if (answer.status === 429 || answer.status === 403) {
      const wait = Number(answer.headers.get('retry-after') ?? NaN), none = answer.headers.get('x-ratelimit-remaining') === '0'
      if (wait >= 0 || none) {
        this.quietUntil = wait >= 0 ? Date.now() + wait * 1000 : Number(answer.headers.get('x-ratelimit-reset')) * 1000
        await answer.body?.cancel()
        throw this.wait()
      }
    }
    // A repository that has another name by now: GitHub says where it is. `fetch` would make a question out of a change there, and a list that comes back looks like a yes.
    const there = method !== 'GET' && !led && answer.status >= 301 && answer.status <= 308 ? answer.headers.get('location') : null
    if (there && new URL(there, url).origin === new URL(url).origin) { await answer.body?.cancel(); return this.send(method, new URL(there, url).href, headers, body, true) }
    return answer
  }
}

export class Repository {
  readonly github: GitHub
  readonly name: string
  readonly rights: Rights
  constructor(github: GitHub, name: string, rights: Rights) { this.github = github; this.name = name; this.rights = rights }

  /** How GitHub calls it now, for whoever reads about it and wants to go there. */
  async called(): Promise<string> { return (await this.github.names(this.name, false))[0]! }

  private address(path: string, name: string): string {
    const { url, owner } = this.github.settings
    return path.startsWith(url) ? path : `${url}/repos/${owner}/${name}${path}`
  }

  private async ask(method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Response> {
    this.github.spare()
    for (let again = false; ; again = true) {
      const { name, token } = await this.github.pass(this.name, this.rights)
      const answer = await this.github.send(method, this.address(path, name), { ...headers, authorization: `Bearer ${token}` }, body)
      this.github.count(answer)
      if (answer.status !== 401 || again) return answer
      await answer.body?.cancel()
      this.github.forget(name, this.rights)                // taken back before its hour was over: one new one, then no more
    }
  }

  private async change(method: string, path: string, body?: unknown): Promise<any> {
    const answer = await this.ask(method, path, {}, body)
    if (!answer.ok) throw new Refused(`${this.name}: GitHub answers ${answer.status} to ${method} ${path.split('?')[0]}: ${await reason(answer)}`, answer.status)
    return answer.status === 204 || answer.status === 205 ? undefined : answer.json().catch(() => undefined)
  }
  post(path: string, body?: unknown): Promise<any> { return this.change('POST', path, body) }
  put(path: string, body?: unknown): Promise<any> { return this.change('PUT', path, body) }
  patch(path: string, body?: unknown): Promise<any> { return this.change('PATCH', path, body) }
  delete(path: string): Promise<any> { return this.change('DELETE', path) }

  /** What GitHub says to a question. It says in one word that it is the same as before, and does not count that. Each token has marks of its own, so the rights stand in the name.
   *  What hangs on an exact commit never changes, so nobody asks for it twice. All of it is kept under our own name, so it counts on when GitHub gets another one. */
  private async known(path: string, accept = 'application/vnd.github+json'): Promise<Seen | undefined> {
    const name = `${JSON.stringify(Object.entries(this.rights).sort())} ${accept} ${this.name} ${path}`, had = this.github.seen.get(name)
    if (had && /\/git\/(commits|trees|blobs)\/[0-9a-f]{40}(\?|$)|\/contents\/[^?]*\?ref=[0-9a-f]{40}$/.test(path)) return had
    const answer = await this.ask('GET', path, { accept, ...(had ? { 'if-none-match': had.mark } : {}) })
    if (answer.status === 304 && had) { this.github.keep(name, had); return had }
    if (!await this.found(answer, path)) { this.github.keep(name, undefined); return undefined }
    const now = { mark: answer.headers.get('etag') ?? '', text: await answer.text(), next: answer.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)?.[1] }
    this.github.keep(name, now.mark ? now : undefined)
    return now
  }

  /** What stands there, or undefined when nothing does. */
  async get(path: string): Promise<any> {
    const now = await this.known(path)
    return now && JSON.parse(now.text)
  }

  /** Every page of a list, or an error: half a list counts as none. */
  async all(path: string): Promise<any[]> {
    const list: any[] = []
    for (let next: string | undefined = path; next;) {
      const now: Seen | undefined = await this.known(next)
      if (!now) throw new Refused(`${this.name}: GitHub does not know ${path.split('?')[0]}`, 404)
      const page = JSON.parse(now.text)
      list.push(...(Array.isArray(page) ? page : Object.values(page).find(Array.isArray) as any[] ?? []))
      next = now.next
    }
    return list
  }

  /** The same as `get`, and whether it is new since somebody asked for the news last. */
  async news(path: string): Promise<{ changed: boolean; data: any }> {
    const name = `${this.name} ${path}`, now = await this.known(path), { told } = this.github, had = told.get(name)
    if (now && now.text === had?.text) return { changed: false, data: had.data }
    if (now) told.set(name, { text: now.text, data: JSON.parse(now.text) }); else told.delete(name)
    return { changed: !!now || !!had, data: told.get(name)?.data }
  }

  /** A file, word for word, or undefined when there is none. */
  async file(path: string, ref = 'main'): Promise<string | undefined> {
    const where = `/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`
    return (await this.known(where, 'application/vnd.github.raw+json'))?.text
  }

  /** What a run left behind. GitHub sends us on to its store, which gets no token of ours. */
  async bytes(path: string): Promise<Buffer | undefined> {
    const answer = await this.ask('GET', path)
    if (!await this.found(answer, path)) return undefined
    const pieces: Uint8Array[] = []
    let size = 0
    for await (const piece of answer.body ?? []) {
      if ((size += piece.length) > LARGEST) throw new Refused(`${this.name}: ${path.split('?')[0]} is larger than ${LARGEST} bytes`, 413)
      pieces.push(piece)
    }
    return Buffer.concat(pieces)
  }

  private async found(answer: Response, path: string): Promise<boolean> {
    if (answer.ok) return true
    const why = await reason(answer)
    if (answer.status === 404 || answer.status === 410) return false
    throw new Refused(`${this.name}: GitHub answers ${answer.status} to ${path.split('?')[0]}: ${why}`, answer.status)
  }
}

/** GitHub's own words, and the first detail, because "Validation Failed" alone helps nobody. */
async function reason(answer: Response): Promise<string> {
  const said: any = await answer.json().catch(() => ({}))
  const first = said.errors?.[0]
  return [said.message, typeof first === 'string' ? first : first?.message ?? first?.code].filter(Boolean).join(', ').slice(0, 300)
}
