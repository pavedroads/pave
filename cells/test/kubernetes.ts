// A small stand-in for Kubernetes and for Flux, for tests of a whole program. It keeps objects in memory and refuses nothing.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import type { Thing } from '../cells.ts'
import { path } from '../kube.ts'

/** Packs files as Flux does. */
export function tar(files: Record<string, string>): Buffer {
  const blocks = Object.entries(files).flatMap(([name, body]) => {
    const head = Buffer.alloc(512), content = Buffer.from(body)
    head.write(name); head.write(content.length.toString(8).padStart(11, '0'), 124); head.write('0', 156)
    return [head, content, Buffer.alloc((512 - (content.length % 512)) % 512)]
  })
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]))
}

export async function kubernetes() {
  const things = new Map<string, Thing>(), archives = new Map<string, Buffer>()
  let wait: Promise<void> | undefined, waiting = 0
  const server = createServer(async (request, reply) => {
    const url = new URL(request.url!, 'http://here'), found = things.get(url.pathname)
    const say = (code: number, body: unknown) => { reply.writeHead(code, { 'content-type': 'application/json' }); reply.end(JSON.stringify(body)) }
    if (url.pathname.startsWith('/archive/')) return reply.end(archives.get(url.pathname.slice(9)))
    if (request.method === 'DELETE') { things.delete(url.pathname); return say(200, {}) }
    if (request.method === 'PATCH') {
      let text = ''
      for await (const part of request) text += part
      const fresh = JSON.parse(text) as Thing
      if (wait) { waiting++; await wait }
      // Two programs write one ConfigMap, each its own keys.
      const thing = { ...fresh, metadata: { ...found?.metadata, ...fresh.metadata }, ...(fresh.data ? { data: { ...found?.data, ...fresh.data } } : {}) }
      things.set(url.pathname, thing)
      return say(200, thing)
    }
    if (found) return say(200, found)
    const [key, value] = (url.searchParams.get('labelSelector') ?? '').split('=')
    if (!url.searchParams.has('labelSelector')) return say(404, { message: 'not found' })
    say(200, { items: [...things].filter(([at, { metadata }]) => at.startsWith(`${url.pathname}/`) && (!key || metadata.labels?.[key] === value)).map(([, thing]) => thing) })
  }).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const put = (thing: Thing) => things.set(path(thing), thing)
  return {
    address, put,
    get: (apiVersion: string, kind: string, namespace: string, name: string) => things.get(path({ apiVersion, kind, metadata: { namespace, name } })),
    /** What Flux fetched from one repository. */
    fetched(name: string, files: Record<string, string>) {
      const packed = tar(files), digest = `sha256:${createHash('sha256').update(packed).digest('hex')}`
      archives.set(digest, packed)
      put({ apiVersion: 'source.toolkit.fluxcd.io/v1', kind: 'GitRepository', metadata: { name, namespace: 'flux-system' }, status: { artifact: { url: `${address}/archive/${digest}`, digest, revision: 'main@sha1:0' } } } as Thing)
    },
    /** From now on every write waits for its answer until `go`. */
    hold() {
      let go = () => {}
      wait = new Promise(done => { go = done })
      return { go, waiting: () => waiting }
    },
    close: () => server.close()
  }
}
