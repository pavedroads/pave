import { equal, match } from 'node:assert/strict'
import { test } from 'node:test'
import type { Thing } from '../cells.ts'
import { path, why } from '../kube.ts'

test('Kubernetes finds each kind under its path', () => {
  const where = (apiVersion: string, kind: string, namespace?: string): string => path({ apiVersion, kind, metadata: { name: 'x', namespace } } as Thing)
  equal(where('v1', 'ConfigMap', 'pavedroads'), '/api/v1/namespaces/pavedroads/configmaps/x')
  equal(where('source.toolkit.fluxcd.io/v1', 'GitRepository', 'flux-system'), '/apis/source.toolkit.fluxcd.io/v1/namespaces/flux-system/gitrepositories/x')
  equal(where('openriti.dev/v1alpha1', 'ClusterEndpointType'), '/apis/openriti.dev/v1alpha1/clusterendpointtypes/x')
})

test('An error says its reason, not only that the call failed', async () => {
  const error = await fetch('http://127.0.0.1:1/').catch(error => error)
  equal(error.message, 'fetch failed')
  match(why(error), /^fetch failed: .+/)
  equal(why(new Error('the file is gone')), 'the file is gone')
})
