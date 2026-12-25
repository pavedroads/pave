// A stand-in for OpenRiti's own interface: just enough for the portal to start and to fill its catalogue.
// Lists it does not know are empty, single things it does not know are "not found".
import type { IncomingMessage, ServerResponse } from 'node:http'
import { people } from './people.ts'
import type { Pass } from './sign-in.ts'

const space = 'pavedroads'
const owners: Record<string, string> = { refunds: 'checkout', payments: 'checkout', ledger: 'settlement', payouts: 'settlement', 'merchant-app': 'merchants' }
const parts: Record<string, Record<string, string>> = {
  refunds: { api: 'answers', sender: 'worker' },
  payments: { api: 'answers', recorder: 'worker' },
  ledger: { api: 'answers', 'daily-check': 'job' },
  payouts: { api: 'answers', desk: 'answers', 'payout-file': 'job' },
  'merchant-app': { web: 'answers', assistant: 'answers' },
}
const purposes: Record<string, string> = {
  refunds: 'Gives a customer their money back',
  payments: "Takes a customer's payment",
  ledger: 'Knows whose money is whose',
  payouts: 'Pays each business on the next workday',
  'merchant-app': 'Lets a business sign up and see its money',
}

const ready = { conditions: [{ type: 'Ready', status: 'True', reason: 'Ready', lastTransitionTime: '2026-12-01T09:00:00Z' }] }
const thing = (name: string, spec: object, more: { description?: string, owner?: string, app?: string } = {}) => ({
  metadata: {
    name,
    namespace: space,
    uid: `uid-${name}`,
    creationTimestamp: '2026-12-01T09:00:00Z',
    ...(more.app && { labels: { 'pavedroads.dev/app': more.app } }),
    annotations: {
      ...(more.description && { 'openriti.dev/description': more.description }),
      ...(more.owner && { 'backstage.io/owner': `group:default/${more.owner}` }),
    },
  },
  spec,
  status: ready,
})

const environments = ['development', 'staging', 'production'].map(name =>
  thing(name, { isProduction: name === 'production', dataPlaneRef: { kind: 'ClusterDataPlane', name } }))
const projects = Object.keys(owners).map(name =>
  thing(name, { deploymentPipelineRef: { kind: 'DeploymentPipeline', name: 'default' }, type: { kind: 'ClusterProjectType', name: 'paved-app' } }, { description: purposes[name], owner: owners[name], app: name }))
const components = Object.entries(parts).flatMap(([app, kinds]) => Object.entries(kinds).map(([part, kind]) =>
  thing(`${app}-${part}`, { owner: { projectName: app }, autoDeploy: false, componentType: { kind: 'ClusterComponentType', name: `deployment/paved-${kind}` } }, { owner: owners[app], app })))
const pipeline = thing('default', {
  promotionPaths: [
    { sourceEnvironmentRef: { kind: 'Environment', name: 'development' }, targetEnvironmentRefs: [{ kind: 'Environment', name: 'staging' }] },
    { sourceEnvironmentRef: { kind: 'Environment', name: 'staging' }, targetEnvironmentRefs: [{ kind: 'Environment', name: 'production' }] },
  ],
})
const kinds: Record<string, ReturnType<typeof thing>[]> = { environments, projects, components, deploymentpipelines: [pipeline] }

// What everybody with a line in a team file may do: look around.
const views = ['namespace', 'project', 'component', 'environment', 'deploymentpipeline', 'releasebinding', 'componentrelease', 'workload', 'resource', 'endpoint', 'releaseline', 'projectreleasebinding', 'projectrelease', 'logs', 'metrics', 'traces', 'events']
const everything = { allowed: [{ path: '*' }], denied: [] }
const capabilities = Object.fromEntries(views.map(name => [`${name}:view`, everything]))

export function openriti(request: IncomingMessage, response: ServerResponse, url: URL, pass?: Pass) {
  const json = (status: number, value: object) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)) }
  const list = (items: object[]) => json(200, { items, pagination: {} })
  const at = url.pathname.replace('/api/v1/', '').split('/')

  if (url.pathname === '/version') return json(200, { name: 'openriti-api', version: 'v1.4.0-m.4' })
  if (at[0] === 'authz') return json(200, { user: {}, capabilities, evaluatedAt: new Date().toISOString() })
  // The pass of a person may only look. The pass of the portal may do more here, so that a test sees it if the portal ever changes something with its own.
  if (request.method !== 'GET') return pass && !people[pass.preferred_username] ? json(200, {}) : json(403, { code: 'FORBIDDEN', message: 'You may only look' })
  if (at[0] !== 'namespaces') return at.length === 1 ? list([]) : json(404, { code: 'NOT_FOUND', message: 'not found' })
  const own = { ...thing(space, {}), metadata: { ...thing(space, {}).metadata, namespace: undefined } }
  if (at.length === 1) return list([own])
  if (at.length === 2) return at[1] === space ? json(200, own) : json(404, { code: 'NOT_FOUND', message: 'not found' })
  const known = kinds[at[2]] ?? []
  if (at.length === 3) {
    const app = url.searchParams.get('project')
    return list(app ? known.filter(item => (item.spec as any).owner?.projectName === app) : known)
  }
  const one = known.find(item => item.metadata.name === at[3])
  if (at.length === 4) return one ? json(200, one) : json(404, { code: 'NOT_FOUND', message: 'not found' })
  return list([])
}
