// pave login. The browser does the work: this program never sees a password, a code or a passkey.
// Taken from our sign-in recipe: a browser with a one-time proof (PKCE), or a code when there is no browser.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { at, issuer } from './address.ts'
import { End, ours } from './ends.ts'
import { Silent, send } from './http.ts'
import { forget, read, write } from './kept.ts'
import { plain } from './say.ts'

/** What stays on this computer: who signs people in, the way to a new pass, and until when. */
type Session = { issuer: string, tokenUrl: string, endUrl: string, renew: string, until: number }
type Pass = { text: string, until: number }
type Place = { issuer: string, authorization_endpoint: string, token_endpoint: string, end_session_endpoint: string, device_authorization_endpoint: string }
export type Who = { account: string, name: string, groups: string[], until: number }
export type How = { github?: boolean, code?: boolean, again?: boolean, open?: (address: string) => void, say?: (line: string) => void }

const client = 'pave'
// Each platform has a sign-in of its own on this computer, called after its address. So the pass of one never goes to another.
const place = at.replace(/[^a-z0-9.-]/gi, '-'), SESSION = `session-${place}`, PASS = `pass-${place}`
/** Two addresses can come to one name here, so the sign-in also says who gave it. */
const session = (): Session | undefined => { const kept = read(SESSION); return kept?.issuer === issuer ? kept : undefined }
const random = () => randomBytes(32).toString('base64url')
const signInAgain = (message: string) => new End(4, { message, hint: 'Type: pave login' })
const notHere = () => signInAgain(process.env.PAVE_ADDRESS ? `You are not signed in at ${at}.` : 'You are not signed in.')
const saidNo = (said: any, status: number) => signInAgain(`The sign-in said no: ${String(said?.error_description ?? said?.error ?? status).slice(0, 200)}`)

async function ask(address: string, form?: Record<string, string>): Promise<{ status: number, said: any }> {
  const down = ours('The sign-in does not answer. It is not you.', 'Try again in a minute, or look what is wrong: pave doctor')
  try {
    const { status, body } = await send(address, form && { method: 'POST', wait: 10_000, body: new URLSearchParams(form).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    if (status >= 500) throw down
    return { status, said: body ?? {} }
  } catch (error) { throw error instanceof Silent ? down : error }
}

function keep(place: { issuer: string, token_endpoint: string, end_session_endpoint: string }, said: any): Pass {
  const now = Date.now()
  const pass = { text: said.access_token, until: now + said.expires_in * 1000 }
  write(SESSION, { issuer: place.issuer, tokenUrl: place.token_endpoint, endUrl: place.end_session_endpoint, renew: said.refresh_token, until: now + (said.refresh_expires_in ?? 36_000) * 1000 } satisfies Session)
  write(PASS, pass)
  return pass
}

/** A pass that is good for one more call. PAVE_PASS brings one from outside, for scripts. */
export async function pass(): Promise<string> {
  if (process.env.PAVE_PASS) return process.env.PAVE_PASS
  const mine = session(), now: Pass | undefined = read(PASS)
  if (!mine) throw notHere()
  if (now && now.until - Date.now() > 60_000) return now.text
  try {
    const { status, said } = await ask(mine.tokenUrl, { grant_type: 'refresh_token', client_id: client, refresh_token: mine.renew })
    if (status === 200) return keep({ issuer: mine.issuer, token_endpoint: mine.tokenUrl, end_session_endpoint: mine.endUrl }, said).text
    // Another pave on this computer may have been quicker, or somebody signed in again meanwhile.
    if (session()?.renew !== mine.renew) return await pass()
    forgetAll()
    throw signInAgain('Your sign-in has ended.')
  } catch (error) {
    // The sign-in is down: a pass that is still good counts until it ends.
    if (error instanceof End && error.exit === 9 && now && now.until > Date.now() + 5_000) return now.text
    throw error
  }
}

const forgetAll = () => { forget(SESSION); forget(PASS) }

/** github: a real person goes straight to GitHub. again: ask for the second factor once more. code: no browser on this computer. */
export async function login(how: How = {}): Promise<Who> {
  const say = how.say ?? (line => console.error(line))
  const { status, said: place } = await ask(`${issuer}/.well-known/openid-configuration`)
  const addresses = [place.authorization_endpoint, place.token_endpoint, place.device_authorization_endpoint]
  if (status !== 200 || place.issuer !== issuer || !addresses.every(address => URL.canParse(address))) throw ours(`Something answers at ${new URL(issuer).host}, but it is not our sign-in.`, 'Look what is wrong: pave doctor. PAVE_ADDRESS says where the platform is.')
  const verifier = random()
  const proof = { code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }
  const got = how.code ?? noBrowser() ? await withCode(place, verifier, proof, say) : await withBrowser(place, verifier, proof, how, say)
  return who(got.text)
}

/** Over SSH, or on a computer without a screen, nobody can click. */
export const noBrowser = (env = process.env) => !!env.SSH_CONNECTION || (process.platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY)

async function withBrowser(place: Place, verifier: string, proof: Record<string, string>, how: How, say: (line: string) => void): Promise<Pass> {
  const state = random()
  const server = createServer()
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const back = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`
  const address = `${place.authorization_endpoint}?${new URLSearchParams({
    client_id: client, response_type: 'code', scope: 'openid', redirect_uri: back, state, ...proof,
    ...(how.github ? { kc_idp_hint: 'github' } : {}),
    ...(how.again ? { prompt: 'login', max_age: '0' } : {}),
  })}`
  let late: NodeJS.Timeout | undefined
  try {
    const code = new Promise<string>((done, failed) => {
      late = setTimeout(() => failed(signInAgain('Nobody signed in within five minutes.')), 300_000)
      server.on('request', (request, response) => {
        const url = new URL(request.url!, back)
        const got = Object.fromEntries(url.searchParams)
        // Only the answer to our own question counts.
        if (url.pathname !== '/callback' || got.state !== state || (got.iss && got.iss !== place.issuer)) return response.writeHead(404).end()
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
          .end(`<!doctype html><title>pave</title><p>${got.code ? 'You are signed in. You can close this page and go back to your terminal.' : 'That did not work. Look at your terminal.'}</p>`)
        got.code ? done(got.code) : failed(saidNo(got, 400))
      })
    })
    say(`Your browser opens. If not, open this address yourself:\n${address}`)
    ;(how.open ?? open)(address)
    const { status, said } = await ask(place.token_endpoint, { grant_type: 'authorization_code', client_id: client, code: await code, redirect_uri: back, code_verifier: verifier })
    if (status !== 200) throw saidNo(said, status)
    return keep(place, said)
  } finally {
    clearTimeout(late)
    server.close()
    server.closeAllConnections()
  }
}

async function withCode(place: Place, verifier: string, proof: Record<string, string>, say: (line: string) => void): Promise<Pass> {
  const start = await ask(place.device_authorization_endpoint, { client_id: client, scope: 'openid', ...proof })
  if (start.status !== 200) throw saidNo(start.said, start.status)
  const { device_code, user_code, verification_uri_complete, expires_in } = start.said
  let pause = start.said.interval ?? 5
  say(`Open this address in a browser, on any device that reaches it:\n${verification_uri_complete}\nThe page has to show this code: ${user_code}`)
  for (const end = Date.now() + expires_in * 1000; Date.now() < end;) {
    await new Promise(done => setTimeout(done, pause * 1000))
    const { status, said } = await ask(place.token_endpoint, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: client, device_code, code_verifier: verifier })
    if (status === 200) return keep(place, said)
    if (said.error === 'slow_down') pause += 5
    else if (said.error !== 'authorization_pending') throw saidNo(said, status)
  }
  throw signInAgain('The code was not used in time.')
}

/** Opens a page in the browser of this computer. */
export function open(address: string): void {
  const [program, ...rest] = process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler'] : ['xdg-open']
  spawn(program, [...rest, address], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

export async function logout(): Promise<void> {
  const mine = session()
  if (!mine) throw notHere()
  forgetAll()
  await ask(mine.endUrl, { client_id: client, refresh_token: mine.renew })
}

/** What a pass says about its owner. Only for showing: what somebody may do is looked up by Pave, each time. */
function who(pass: string): Who {
  const said = JSON.parse(Buffer.from(pass.split('.')[1] ?? '', 'base64url').toString())
  const mine = session()
  return { account: plain(said.preferred_username), name: plain(said.name ?? said.preferred_username), groups: said.groups ?? [], until: process.env.PAVE_PASS || !mine ? said.exp * 1000 : mine.until }
}

/** Who is signed in on this computer, without asking anybody. */
export function signedIn(): Who | undefined {
  try { return who(process.env.PAVE_PASS || (session() && read(PASS)).text) } catch { return undefined }
}

/** checkout: engineer */
export const rolesOf = (groups: string[]): Record<string, string> => Object.fromEntries(groups.flatMap(group => {
  const role = /^(.+)-(engineer|approver|product|platform|security)$/.exec(group)
  return role && groups.includes(role[1]) ? [[role[1], role[2]]] : []
}))
