// One question over the network, and its answer.
import http from 'node:http'
import https from 'node:https'
import { plain } from './say.ts'

/** Nobody answered at all. `closed`: nothing listens there. */
export class Silent extends Error {
  closed: boolean
  constructor(address: string, code: string) {
    super(`${new URL(address).host} does not answer`)
    this.closed = code === 'ECONNREFUSED'
  }
}

export type Answer = { status: number, headers: http.IncomingHttpHeaders, text: string, body: any }
export type Question = { method?: string, headers?: Record<string, string>, body?: string, wait?: number }

// Browsers know that every name below .localhost is this computer. Not every system does, so we say it ourselves.
export const isLocal = (name: string) => name === 'localhost' || name.endsWith('.localhost')
export const lookup = (_name: string, options: any, done: any) => options.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)

/** A script gets every letter as it came. For a person the letters that steer a terminal are made visible, here and once for all commands. */
let forScripts = false
export const asItCame = () => { forScripts = true }
const read = (text: string): unknown => JSON.parse(text, (_, value) => typeof value === 'string' && !forScripts ? plain(value) : value)

export function send(address: string, { method = 'GET', headers = {}, body, wait = 30_000 }: Question = {}): Promise<Answer> {
  const url = new URL(address)
  return new Promise((done, failed) => {
    const silent = (error?: NodeJS.ErrnoException) => failed(new Silent(address, error?.code ?? ''))
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method,
      timeout: wait,
      headers: { accept: 'application/json', 'user-agent': 'pave', ...headers, ...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) }) },
      ...(isLocal(url.hostname) ? { lookup } : {}),
    }, async answer => {
      try {
        let text = ''
        answer.setEncoding('utf8')
        for await (const part of answer) text += part
        let said: any
        try { said = read(text) } catch { /* not every answer is JSON */ }
        done({ status: answer.statusCode!, headers: answer.headers, text, body: said })
      } catch (error: any) { silent(error) }
    })
    request.on('timeout', () => request.destroy(new Error('timeout')))
    request.on('error', silent)
    request.end(body)
  })
}
