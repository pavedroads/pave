// Who an app speaks with on a laptop. Every app and partner that it calls is played from a file of the team: tests/stand-ins/<name>.json.
// Nothing leaves the laptop. For those who call the app there is a pass that is good for this one run.
import { createPrivateKey, createSign, generateKeyPairSync, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer, request, type IncomingHttpHeaders, type OutgoingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { onLaptop } from '../ends.ts'

type Entry = { method: string, path: string, answer: { status?: number, body?: unknown, headers?: Record<string, string> } }
export type Way = { url: string, stop: () => void, played: number }

const place = (name: string) => `tests/stand-ins/${name}.json`

function entries(folder: string, name: string): Entry[] {
  const file = join(folder, place(name))
  if (!existsSync(file)) return []
  let list: unknown
  try { list = JSON.parse(readFileSync(file, 'utf8')) } catch (error) { throw onLaptop(`${place(name)} is not JSON: ${(error as Error).message}`) }
  if (!Array.isArray(list) || !list.every(e => typeof e?.method === 'string' && typeof e?.path === 'string' && typeof e?.answer === 'object')) throw onLaptop(`${place(name)} is a list of {"method", "path", "answer": {"status", "body"}}.`)
  return list
}

/** /refunds/{id} fits /refunds/17. */
export const fits = (pattern: string, path: string) => {
  const [want, have] = [pattern.split('/'), path.split('/')]
  return want.length === have.length && want.every((word, k) => word === have[k] || (/^\{.+\}$/.test(word) && have[k] !== ''))
}

/** Plays one app or partner. The first entry that fits wins. */
export function play(folder: string, name: string): Promise<Way> {
  const list = entries(folder, name)
  const server = createServer((call, answer) => {
    call.resume()
    const path = call.url!.split('?')[0], found = list.find(entry => entry.method === call.method && fits(entry.path, path))
    const { status = 200, body, headers = {} } = found?.answer ?? { status: 503, body: { message: `Nobody plays ${name} for ${call.method} ${path}. Write the answer into ${place(name)}` } }
    answer.writeHead(status, { 'content-type': 'application/json', ...headers }).end(body === undefined ? '' : JSON.stringify(body))
  })
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, stop: () => { server.close(); server.closeAllConnections() }, played: list.length,
  })))
}

/** Stands in front of one component and adds what our clusters add on the way: who the calling app is, or which person sits there. */
export function adding(port: number, headers: (theirs: IncomingHttpHeaders) => OutgoingHttpHeaders): Promise<{ port: number, stop: () => void }> {
  const server = createServer((call, answer) => {
    const on = request({ host: '127.0.0.1', port, method: call.method, path: call.url, headers: headers(call.headers) }, got => { answer.writeHead(got.statusCode!, got.headers); got.pipe(answer) })
    on.on('error', () => answer.destroy())
    call.pipe(on)
  })
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({ port: (server.address() as AddressInfo).port, stop: () => { server.close(); server.closeAllConnections() } })))
}

/** Is it a page for our people? In the clusters a door asks them to sign in, and then says their name in this line. */
export const forOurPeople = (openTo: string[] | Record<string, unknown> = {}) => (Array.isArray(openTo) ? openTo : Object.keys(openTo)).some(who => who === 'staff' || who.startsWith('team/'))
export const personLine = 'x-pavedroads-person'

/** The names under openTo that are apps. The others come without a pass: public, staff, agents, team/… and partner/… */
export const callers = (openTo: string[] | Record<string, unknown> = {}) => (Array.isArray(openTo) ? openTo : Object.keys(openTo)).filter(name => /^[a-z][a-z0-9-]*$/.test(name) && !['public', 'staff', 'agents'].includes(name))

/** Plays the cluster, which gives each app a pass for the apps it calls. The key is made for this run, so the next run refuses these passes. */
export function cluster() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'jwk' as 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
  const kid = randomUUID(), key = createPrivateKey(privateKey), text = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url')
  return {
    keys: JSON.stringify({ keys: [{ ...publicKey as unknown as object, kid, alg: 'RS256', use: 'sig' }] }),
    pass(caller: string, called: string): string {
      const now = Math.floor(Date.now() / 1000)
      const said = `${text({ alg: 'RS256', kid })}.${text({ aud: [called], iat: now, exp: now + 86_400, 'kubernetes.io': { namespace: `dp-pavedroads-${caller}-development-00000000`, serviceaccount: { name: `${caller}.api` } } })}`
      return `${said}.${createSign('RSA-SHA256').update(said).sign(key, 'base64url')}`
    },
  }
}
