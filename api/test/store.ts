// Plays the store for the copy of our records: S3 as far as we use it, with the signature worked out a second time here.
import { createHash, createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import type { Store } from '../outside.ts'

export async function standInStore(t: TestContext): Promise<{ settings: Store; objects: Map<string, string>; over: (name: string, text: string) => void }> {
  const objects = new Map<string, string>(), below: string[] = [], secret = 'made-for-this-test', hash = (data: string) => createHash('sha256').update(data).digest('hex'), mac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest()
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
    const all = [...objects.keys(), ...below].sort(), asked = new URLSearchParams(query), from = asked.has('version-id-marker') ? Number(asked.get('version-id-marker')) : 0, page = all.slice(from, from + 2)           // two on each page
    if (!asked.has('versions')) return say(400)
    if (from && asked.get('key-marker') !== all[from - 1]) return say(400)
    say(200, `<ListVersionsResult>${page.map(one => `<Version><Key>${one}</Key></Version>`).join('')}${from + 2 < all.length ? `<NextKeyMarker>${page[1]}</NextKeyMarker><NextVersionIdMarker>${from + 2}</NextVersionIdMarker>` : ''}</ListVersionsResult>`)
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  /** Somebody with the key of the bucket writes a second text under an old name. The first one stays below. */
  const over = (name: string, text: string): void => { below.push(name); objects.set(name, text) }
  return { objects, over, settings: { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, bucket: 'records', key: 'pave', secret } }
}
