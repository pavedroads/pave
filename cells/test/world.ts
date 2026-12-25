// A small app and empty types, for the tests.
import { firstState, freeze, placeOf } from '../cells.ts'
import type { Cell, Shared, State } from '../cells.ts'

const kinds = { 'answers 3.1.0': 'ClusterComponentType', 'worker 2.0.4': 'ClusterComponentType', 'job 1.3.0': 'ClusterComponentType', 'custom 1.0.2': 'ClusterComponentType', 'database 1.6.2': 'ClusterResourceType', 'topic 1.2.0': 'ClusterResourceType', 'files 1.1.0': 'ClusterResourceType', 'app 1.1.0': 'ClusterProjectType', 'inside 1.0.0': 'ClusterEndpointType', 'public 1.0.0': 'ClusterEndpointType', 'staff 1.0.0': 'ClusterEndpointType', 'partner-callback 1.0.0': 'ClusterEndpointType' }
export const shared: Shared = {
  registry: 'store.example/pavedroads', keys: { nonprod: 'keys of nonprod', production: 'keys of production' }, partners: { 'card-processor': ['staging', 'production'] },
  types: Object.fromEntries(Object.entries(kinds).map(([key, kind]) => [key, { apiVersion: 'openriti.dev/v1alpha1', kind, metadata: { name: `paved-${key.split(' ')[0]}` }, spec: { made: key } }]))
}
export const refunds = (more: Partial<Cell> = {}, digit = '1'): Cell => ({
  apiVersion: 'pavedroads.dev/v1', kind: 'Cell', app: 'refunds', environment: 'production', version: `v1.${digit}.0`, image: `sha256:${digit.repeat(64)}`, record: 'R-1077',
  owner: 'checkout', tier: 'critical', data: 'confidential',
  components: {
    api: { type: 'api 3.1.0', openTo: { 'merchant-app': ['ask'], 'partner/card-processor': ['reply'] }, calls: ['payments'], uses: ['db', 'refund-asked'], settings: { REFUND_WINDOW_DAYS: 120 }, objectives: { availability: '99.9%', within: '500 ms' }, copies: 3, size: 'small' },
    sender: { type: 'worker 2.0.4', calls: ['payments', 'partner/card-processor'], uses: ['db', 'refund-asked'], secrets: ['CARD_PROCESSOR_KEY'], objectives: { within: '5 minutes' }, copies: 2, size: 'small' }
  },
  resources: { db: { type: 'database 1.6.2', keep: '5 years', size: 'medium' }, 'refund-asked': { type: 'topic 1.2.0' } },
  ...more
})
export const frozen = (cell: Cell) => freeze(cell, shared, placeOf(cell)).release
export const running = (cell: Cell): State => ({ ...firstState('2026-12-25T01:00:00Z'), main: frozen(cell), open: true, step: 'latest', healthy: [frozen(cell)] })
