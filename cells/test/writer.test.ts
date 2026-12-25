import { deepEqual } from 'node:assert/strict'
import { test } from 'node:test'
import type { Thing } from '../cells.ts'
import { writer } from '../writer.ts'

const binding = (copies: number): Thing => ({ apiVersion: 'openriti.dev/v1alpha1', kind: 'ReleaseBinding', metadata: { name: 'refunds-api-staging' }, spec: { copies } }) as Thing

/** Writes down each copy count that reaches the cluster. A look every ten seconds, as the cell maker does. */
function world() {
  let now = 0
  const cluster: number[] = [], { put, forget } = writer(async thing => { cluster.push(thing.spec.copies) }, () => now)
  const run = async (minutes: number, copies = 1) => { for (let i = 0; i < minutes * 6; i++) { now += 10_000; await put(binding(copies)) } }
  return { cluster, forget, run }
}

test('A change by hand', async () => {
  const { cluster, run } = world()
  await run(1)
  deepEqual(cluster, [1])
  cluster.push(3)                              // Tom sets three copies by hand
  await run(5)
  deepEqual(cluster, [1, 3, 1])                 // within five minutes it has one again
})

test('A change in Git is written at once, and nothing is written twice for nothing', async () => {
  const { cluster, run } = world()
  await run(1); await run(1, 2); await run(1, 2)
  deepEqual(cluster, [1, 2])
})

test('What was taken away is written again when it comes back', async () => {
  const { cluster, run, forget } = world()
  await run(1)
  forget('ReleaseBinding/refunds')
  await run(1)
  deepEqual(cluster, [1, 1])
})
