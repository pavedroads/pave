// GitHub, for our programs. They sign in as one of our Apps, with a token for one repository, only the rights of one step, and one hour at most.
// The key of the App never comes here: a key service signs. GitHub never calls us, so we ask, and most answers are "nothing new", which cost nothing.
// The approval machine has a copy of this file, byte for byte.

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
/** The repository is not there, or not there yet: the one of a new app comes a minute after its line in `org`. */
export const isMissing = (error: unknown): boolean => error instanceof Refused && [404, 422].includes(error.status)

const LONGEST = 20_000           // milliseconds for one answer
const LARGEST = 32 * 1024 * 1024 // bytes of one answer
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

type Settings = { app: number; sign: Sign; url?: string; owner?: string }
type Token = { token: string; until: number }
type Seen = { mark: string; text: string; data: any }

export class GitHub {
  readonly settings: Required<Settings>
  readonly tokens = new Map<string, Promise<Token>>()
  readonly seen = new Map<string, Seen>()
  installation: Promise<number> | undefined
  quietUntil = 0

  constructor(settings: Settings) { this.settings = { url: 'https://api.github.com', owner: 'pavedroads', ...settings } }

  /** One repository, with the rights of one step. */
  with(repository: string, rights: Rights): Repository { return new Repository(this, repository, rights) }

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
  private wait(): Silent { return new Silent(`GitHub asks us to wait until ${new Date(Math.ceil(this.quietUntil / 60_000) * 60_000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}`) }

  /** Everything goes through here, so nothing is asked while GitHub wants to be left alone. */
  async send(method: string, url: string, headers: Record<string, string>, body?: unknown): Promise<Response> {
    if (this.quietUntil > Date.now()) throw this.wait()
    let answer: Response
    try {
      answer = await fetch(url, {
        method, signal: AbortSignal.timeout(LONGEST), body: body === undefined ? undefined : JSON.stringify(body),
        headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'pavedroads', ...headers },
      })
    } catch { throw new Silent('GitHub does not answer') }
    if (answer.status >= 500) { await answer.body?.cancel(); throw new Silent(`GitHub answers ${answer.status}`) }
    if (answer.status === 429 || answer.status === 403) {
      const wait = Number(answer.headers.get('retry-after') ?? NaN), none = answer.headers.get('x-ratelimit-remaining') === '0'
      if (wait >= 0 || none) {
        this.quietUntil = wait >= 0 ? Date.now() + wait * 1000 : Number(answer.headers.get('x-ratelimit-reset')) * 1000
        await answer.body?.cancel()
        throw this.wait()
      }
    }
    return answer
  }
}

export class Repository {
  readonly github: GitHub
  readonly name: string
  readonly rights: Rights
  constructor(github: GitHub, name: string, rights: Rights) { this.github = github; this.name = name; this.rights = rights }

  private address(path: string): string {
    const { url, owner } = this.github.settings
    return path.startsWith(url) ? path : `${url}/repos/${owner}/${this.name}${path}`
  }

  private async ask(method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Response> {
    for (let again = false; ; again = true) {
      const token = await this.github.token(this.name, this.rights)
      const answer = await this.github.send(method, this.address(path), { ...headers, authorization: `Bearer ${token}` }, body)
      if (answer.status !== 401 || again) return answer
      await answer.body?.cancel()
      this.github.forget(this.name, this.rights)           // taken back before its hour was over: one new one, then no more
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

  /** What stands there, or undefined when nothing does. */
  async get(path: string): Promise<any> {
    const answer = await this.ask('GET', path)
    return await this.found(answer, path) ? answer.json() : undefined
  }

  /** Every page of a list, or an error: half a list counts as none. */
  async all(path: string): Promise<any[]> {
    const list: any[] = []
    for (let next: string | undefined = path; next;) {
      const answer: Response = await this.ask('GET', next)
      if (!await this.found(answer, path)) throw new Refused(`${this.name}: GitHub does not know ${path.split('?')[0]}`, 404)
      const page = await answer.json() as any
      list.push(...(Array.isArray(page) ? page : Object.values(page).find(Array.isArray) as any[] ?? []))
      next = answer.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)?.[1]
    }
    return list
  }

  /** The same as `get`, and whether it is new since we asked last. */
  async news(path: string): Promise<{ changed: boolean; data: any }> {
    const address = this.address(path), had = this.github.seen.get(address)
    const answer = await this.ask('GET', path, had ? { 'if-none-match': had.mark } : {})
    if (answer.status === 304 && had) return { changed: false, data: had.data }
    if (!await this.found(answer, path)) { this.github.seen.delete(address); return { changed: had !== undefined, data: undefined } }
    const text = await answer.text(), mark = answer.headers.get('etag') ?? ''
    const data = had?.text === text ? had.data : JSON.parse(text)
    this.github.seen.set(address, { mark, text, data })
    return { changed: had?.text !== text, data }
  }

  /** A file, word for word, or undefined when there is none. */
  async file(path: string, ref = 'main'): Promise<string | undefined> {
    const where = `/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`
    const answer = await this.ask('GET', where, { accept: 'application/vnd.github.raw+json' })
    return await this.found(answer, where) ? answer.text() : undefined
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
