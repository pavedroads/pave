// One question to Prometheus.
import type { Figures } from './facts.ts'

export function prometheus(base: string): Figures {
  return async query => {
    const answer = await fetch(`${base}/api/v1/query`, { method: 'POST', body: new URLSearchParams({ query }), signal: AbortSignal.timeout(10_000) })
    if (!answer.ok) throw new Error(`Prometheus answers ${answer.status}`)
    const { data } = await answer.json() as { data: { result: { metric: Record<string, string>; value: [number, string] }[] } }
    return data.result.map(line => ({ labels: line.metric, value: Number(line.value[1]) }))
  }
}
