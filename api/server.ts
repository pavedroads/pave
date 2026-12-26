// The door: who asks, what they send, and how a no looks. The calls themselves stand in `calls.ts` and `read.ts`.
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { callFor, wrongWithAsk } from '@pavedroads/specs/api'
import { ownName } from './apps.ts'
import { askedBy, Silent } from './github.ts'
import { No } from './no.ts'
import type { Pave } from './pave.ts'
import { OtherAsk, digestOf } from './records.ts'
import { called, somebody, type Org, type Somebody } from './rights.ts'
import type { Caller } from './who-asks.ts'

export type Call = { pave: Pave; org: Org; who: Somebody; signedInAt: number; body: any; plan: boolean; key: string; request: string; query: URLSearchParams; params: string[] }
export type Answer = { status?: number; body: unknown }
/** `helps`: a better word for an ask that does not fit, when this call knows what somebody meant by it. */
export type Route = [method: string, path: RegExp, who: 'person' | 'guest' | 'approval' | 'letterbox' | 'program', handle: (call: Call, caller: Caller) => Promise<Answer>, helps?: (call: Call) => Promise<No | undefined>]
type WhoAsks = (authorization: string | undefined, call: { method: string; path: string; body: Uint8Array | string }) => Promise<Caller>

const MOST = 200_000
/** The parts of a path: letters, digits and single hyphens. Nothing else reaches a handler. */
export const path = (text: string): RegExp => new RegExp(`^${text.replace(/\{version\}/g, '(v[0-9.]+)').replace(/\{\w+\}/g, '([A-Za-z0-9][A-Za-z0-9-]{0,59})')}$`)

export function door(pave: Pave, whoAsks: WhoAsks, routes: Route[]): Server {
  const server = createServer(async (ask, answer) => {
    const began = Date.now(), url = new URL(ask.url ?? '/', 'http://x')
    let said: Answer, who = ''
    try {
      const body = await read(ask)
      if (ask.method === 'GET' && url.pathname === '/health') said = { body: { ok: true } }
      else if (ask.method === 'GET' && url.pathname === '/v1/heartbeat') said = { body: await heartbeat(pave) }
      else {
        const caller = await whoAsks(ask.headers.authorization, { method: ask.method!, path: ask.url!, body })
        who = caller.kind === 'person' ? caller.account : caller.kind === 'program' ? `${caller.cluster}/${caller.name}` : 'pave-approval'
        said = await askedBy(`${ask.method} ${url.pathname.split('/').map((part, i) => (i === 3 ? '*' : part)).slice(0, 5).join('/')}`, () => one(pave, routes, ask, url, body, caller))
      }
    } catch (error: any) { said = no(pave, error, ask.method === 'POST') }
    const text = JSON.stringify(said.body)
    answer.writeHead(said.status ?? 200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(text)
    if (url.pathname !== '/health') pave.log({ level: 'info', call: `${ask.method} ${url.pathname}`, who, status: said.status ?? 200, ms: Date.now() - began })
  })
  // The gateway keeps a quiet connection for an hour. By itself Node closes it after five seconds, and a question that is sent just then gets lost.
  server.keepAliveTimeout = 65 * 60_000
  return server
}

async function read(ask: IncomingMessage): Promise<string> {
  const pieces: Buffer[] = []
  let size = 0
  for await (const piece of ask) { size += piece.length; if (size > MOST) throw new No(400, 'That is too much at once', '/no/not-a-word/'); pieces.push(piece) }
  return Buffer.concat(pieces).toString('utf8')
}

/** Whoever types product-api-payments means the app payments. From here on it has its own name: in the path, behind the question mark and in the body. The name of a new app stays as it was typed. */
function byOwnName(url: URL, body: any): void {
  url.pathname = url.pathname.replace(/(?<=^\/v1\/apps\/)[^/]+/, ownName)
  for (const word of ['app', 'about']) if (url.searchParams.has(word)) url.searchParams.set(word, ownName(url.searchParams.get(word)!))
  if (typeof body?.app === 'string') body.app = ownName(body.app)
}

async function one(pave: Pave, routes: Route[], ask: IncomingMessage, url: URL, text: string, caller: Caller): Promise<Answer> {
  let body: any = {}
  if (text) try { body = JSON.parse(text) } catch { throw new No(400, 'This is not JSON', '/no/not-a-word/') }
  byOwnName(url, body)
  const here = routes.filter(([, form]) => form.test(url.pathname)), route = here.find(([method]) => method === ask.method)
  if (!route) throw new No(here.length ? 400 : 404, here.length ? `${url.pathname} does not take ${ask.method}` : 'There is no such address', '/no/not-found/')
  const [method, form, kind, handle, helps] = route, params = form.exec(url.pathname)!.slice(1)
  const key = String(ask.headers['idempotency-key'] ?? ''), plan = url.searchParams.get('plan') === 'yes'
  if (method === 'POST' && kind === 'person' && !plan && !/^[\w.:-]{8,100}$/.test(key)) throw new No(400, 'Each ask needs a key of its own in the header Idempotency-Key', '/no/not-a-word/')
  const org = await pave.org(), call = { pave, org, signedInAt: 0, body, plan, key, request: digestOf({ method, path: url.pathname, body }), query: url.searchParams, params }
  if (kind === 'approval' || kind === 'letterbox' || kind === 'program') {
    if (caller.kind !== (kind === 'approval' ? 'approval' : 'program')) throw new No(403, 'This address is for one of our programs', '/no/not-your-role/')
    return handle({ ...call, who: { name: 'pave-approval', teams: [], onCall: false, security: false, platform: false } }, caller)
  }
  if (caller.kind !== 'person') throw new No(403, 'This address is for people', '/no/not-your-role/')
  const [out] = await pave.records.sql<{ at: Date }[]>`select at from seen where source = ${`sign-out:${caller.account}`}`
  if (out && caller.signedInAt * 1000 <= out.at.getTime()) throw new No(401, 'You said "that was not me", so every sign-in of yours has ended. Sign in again', '/no/sign-in-again/')
  const who = somebody(org, caller.account)
  if (!who) throw new No(403, `Pave knows nobody called ${called(caller.account)}. A line in company-org/teams opens the doors`, '/no/not-your-role/')
  if (who.guest && who.guest < new Date(Date.now()).toISOString().slice(0, 10)) throw new No(403, `Your time as a guest ended on ${day(who.guest)}. Ask Security`, '/no/not-your-role/', { ask: 'security' })
  if (who.guest && kind !== 'guest') throw new No(403, 'A guest reads run records, and nothing else', '/no/not-your-role/', { ask: 'security' })
  // The contract says what an ask looks like, in the same sentences that the command and the portal use.
  const asked = method === 'POST' ? callFor(method, url.pathname) : undefined, wrongs = asked ? wrongWithAsk(asked.call, text ? body : undefined, { plan }) : [], looks = wrongs.find(one => one.startsWith('This looks like'))
  const mine = { ...call, who, signedInAt: caller.signedInAt * 1000 }
  if (wrongs.length) throw (looks ? undefined : await helps?.(mine)) ?? new No(400, looks ?? wrongs.slice(0, 2).join(' '), looks ? '/no/something-private/' : '/no/not-a-word/')
  return handle(mine, caller)
}
export const day = (date: string): string => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' })

/** Times only: when each loop last did its work. */
async function heartbeat(pave: Pave): Promise<Record<string, string | null>> {
  const at = (name: string) => { const good = pave.good.get(name); return good ? new Date(good).toISOString() : null }
  const database = await pave.records.sql`select 1`.then(() => new Date(Date.now()).toISOString(), () => null)
  // `papers`: the orders that end a sign-in. `outside`: the copy of the run records. Both can stand still for a day while everything else goes on.
  return { api: new Date(Date.now()).toISOString(), steps: at('steps'), github: at('github'), releases: at('releases'), clock: at('clock'), papers: at('papers'), outside: at('outside'), database }
}

/** `asked`: somebody wanted something done. Whoever is silent stopped it before the first line was written, so they have to come again. Once there is a record, the answer has its number and goes another way. */
function no(pave: Pave, error: any, asked = false): Answer {
  const page = (word: string) => (word.startsWith('http') ? word : `${pave.settings.handbook}${word}`)
  const dot = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`)
  if (error instanceof No) return { status: error.status, body: { message: dot(error.message), page: page(error.page), ...error.more } }
  if (error instanceof OtherAsk) return { status: 409, body: { message: dot(error.message), page: page('/no/already-under-way/') } }
  if (error?.status === 401) return { status: 401, body: { message: dot(error.message), page: page('/no/sign-in-again/') } }
  const silent = error instanceof Silent || error?.status === 503
  pave.log({ level: silent ? 'warn' : 'error', text: String(silent ? error.message : error?.stack ?? error) })
  return { status: 503, body: { message: silent ? `${error.message.replace(/\.? It is not you\.?$/, '')}. It is not you.${asked ? ' Nothing is written down yet, so ask again in a minute.' : ''}` : 'Something of ours does not work. It is not you.', page: page('/no/our-turn/') } }
}
