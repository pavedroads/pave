// The few calls to Kubernetes that we need. Five short functions, so there is no package for it.
import { readFileSync } from 'node:fs'
import type { Thing } from './cells.ts'

// In a pod, address and token come from Kubernetes. To try a program outside, KUBE_URL points to `kubectl proxy`, which adds the rights itself.
const TOKEN = '/var/run/secrets/kubernetes.io/serviceaccount/token'
const OUTSIDE = process.env.KUBE_URL
const BASE = OUTSIDE ?? `https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}`

const plural = (kind: string) => (kind.endsWith('y') ? `${kind.slice(0, -1)}ies` : `${kind}s`).toLowerCase()
export function path(thing: { apiVersion: string; kind: string; metadata: { name?: string; namespace?: string } }): string {
  const { name, namespace } = thing.metadata
  const root = thing.apiVersion.includes('/') ? `/apis/${thing.apiVersion}` : `/api/${thing.apiVersion}`
  return `${root}${namespace ? `/namespaces/${namespace}` : ''}/${plural(thing.kind)}${name ? `/${name}` : ''}`
}

const writing = new Set<Promise<unknown>>()
/** Ends the program after the writes that are under way. Kubernetes stops the old one before a new one starts, and nobody moves calls until then. */
export function endWhenTold(): void {
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, async () => { await Promise.allSettled(writing); process.exit(0) })
}

// The certificate of the cluster comes from NODE_EXTRA_CA_CERTS. The token is read each time, because it changes.
async function call(method: string, where: string, body?: unknown, type = 'application/json'): Promise<any> {
  if (method === 'GET') return ask(method, where, body, type)
  const write = ask(method, where, body, type)
  writing.add(write)
  try { return await write } finally { writing.delete(write) }
}
async function ask(method: string, where: string, body: unknown, type: string): Promise<any> {
  const answer = await fetch(BASE + where, {
    method, signal: AbortSignal.timeout(20_000), body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': type, ...(OUTSIDE ? {} : { authorization: `Bearer ${readFileSync(TOKEN, 'utf8')}` }) }
  })
  if (answer.status === 404 && method !== 'PATCH') return null
  if (!answer.ok) throw new Error(`${method} ${where.split('?')[0]}: ${((await answer.json().catch(() => ({}))) as any).message ?? answer.status}`)
  return answer.json()
}

/** Writes an object as a whole. Fields that `who` wrote before and left out now go away, fields of others stay. */
export const apply = (thing: Thing, who: string) => call('PATCH', `${path(thing)}?fieldManager=${who}&force=true`, thing, 'application/apply-patch+yaml')
export const get = (apiVersion: string, kind: string, namespace: string | undefined, name: string): Promise<Thing | null> => call('GET', path({ apiVersion, kind, metadata: { name, namespace } }))
export const list = async (apiVersion: string, kind: string, namespace?: string, labels = ''): Promise<Thing[]> =>
  (await call('GET', `${path({ apiVersion, kind, metadata: { namespace } })}?labelSelector=${encodeURIComponent(labels)}`))?.items ?? []
export const remove = (apiVersion: string, kind: string, namespace: string, name: string) => call('DELETE', path({ apiVersion, kind, metadata: { name, namespace } }))

/** One sentence about an error. `fetch` says only "fetch failed" and keeps the reason inside. */
export function why(error: unknown): string {
  const { message, cause } = error as Error
  return cause instanceof Error ? `${message}: ${cause.message}` : message
}
