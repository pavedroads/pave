// Plays the store for the copy of our records: S3 as far as we use it, with the signature worked out a second time here.
import { createHash, createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import type { Store } from '../outside.ts'

export async function standInStore(t: TestContext): Promise<{ settings: Store; objects: Map<string, string> }> {
  const objects = new Map<string, string>(), secret = 'made-for-this-test', hash = (data: string) => createHash('sha256').update(data).digest('hex'), mac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest()
  const server = createServer(async (ask, answer) => {
    let body = ''
    for await (const piece of ask) body += piece
    const [path = '', query = ''] = ask.url!.split('?'), say = (status: number, text = '') => { answer.writeHead(status).end(text) }
    const [, day, scope, names = '', given] = /Credential=[^/]+\/(\d{8})\/([^,]+), SignedHeaders=([^,]+), Signature=(\w+)/.exec(ask.headers.authorization ?? '') ?? []
    const whole = [ask.method, path, query, ...names.split(';').map(name => `${name}:${ask.headers[name]}`), '', names, hash(body)].join('\n'), key = `${day}/${scope}`.split('/').reduce<string | Buffer>((key, part) => mac(key, part), `AWS4${secret}`)
    if (mac(key, ['AWS4-HMAC-SHA256', ask.headers['x-amz-date'], `${day}/${scope}`, hash(whole)].join('\n')).toString('hex') !== given) return say(403)
    const name = decodeURIComponent(path).replace(/^\/records\/?/, '')
    if (ask.method === 'PUT') { if (objects.has(name)) return say(412); objects.set(name, body); return say(200) }
    if (name) return objects.has(name) ? say(200, objects.get(name)) : say(404)
    const all = [...objects.keys()].sort(), from = Number(new URLSearchParams(query).get('continuation-token') ?? 0), more = from + 2 < all.length           // two on each page
    say(200, `<ListBucketResult>${all.slice(from, from + 2).map(one => `<Contents><Key>${one}</Key></Contents>`).join('')}${more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ''}</ListBucketResult>`)
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  return { objects, settings: { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, bucket: 'records', key: 'pave', secret } }
}
