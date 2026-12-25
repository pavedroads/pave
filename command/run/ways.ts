// The ways out of an app on a laptop: other apps answer from development, and a partner is played by a stand-in or by nobody.
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { appAddress } from '../address.ts'
import { isLocal, lookup } from '../http.ts'

const listen = (server: Server): Promise<{ url: string, stop: () => void }> => new Promise(done => server.listen(0, '127.0.0.1', () => done({
  url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, stop: () => { server.close(); server.closeAllConnections() },
})))

const say = (message: string) => `${JSON.stringify({ message })}\n`

/**
 * Calls to another app go to development, with the name of the person who types.
 * The name is no proof, and the person's pass never goes along: whoever got it could use it at Pave.
 */
export function toDevelopment(app: string, person: string) {
  const there = new URL(appAddress(app, 'development'))
  return listen(createServer((call, answer) => {
    const passed = request({
      hostname: there.hostname, port: there.port || 80, path: call.url, method: call.method,
      headers: { ...call.headers, host: there.host, 'x-pavedroads-person': person }, ...(isLocal(there.hostname) ? { lookup } : {}),
    }, back => { answer.writeHead(back.statusCode ?? 502, back.headers); back.pipe(answer) })
    passed.on('error', () => { answer.writeHead(503, { 'content-type': 'application/json' }); answer.end(say(`${app} does not answer in development. Is the way to the platform open? pave doctor`)) })
    call.pipe(passed)
  }))
}

/** No laptop reaches a partner: it has no real key, and nobody pays by mistake. */
export const toNobody = (partner: string) => listen(createServer((_call, answer) => {
  answer.writeHead(503, { 'content-type': 'application/json' })
  answer.end(say(`${partner} is not called from a laptop. Play it yourself: put a small program into stand-ins/${partner}.ts`))
}))
