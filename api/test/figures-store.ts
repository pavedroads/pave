// Plays the store of figures: Prometheus with the counters, copies and runs of the cells, with the names and labels that the real one had on 25 December 2026.
import { createServer } from 'node:http'
import { cellNamespace } from '../../cells/names.ts'
import { answer, type Labels, type Series } from '../../releases/test/promql.ts'

const MINUTE = 60_000
export const ago = (minutes: number): number => Date.now() - minutes * MINUTE
type Steady = { from: number; to?: number; every?: number }          // moments in milliseconds, and how many minutes lie between two readings

export class StandInStore {
  url = ''
  mood: 'well' | 'off' = 'well'
  asked: string[] = []
  readonly series: Series[] = []
  close = async () => {}

  async listen(): Promise<this> {
    const server = createServer(async (ask, reply) => {
      let text = ''
      for await (const piece of ask) text += piece
      const form = new URLSearchParams(text), query = form.get('query')!, over = ask.url === '/api/v1/query_range', from = Number(form.get('start') ?? form.get('time')), to = Number(form.get('end') ?? from), step = Number(form.get('step') ?? 1)
      this.asked.push(query)
      if (this.mood === 'off') return void ask.socket.destroy()
      const lines = new Map<string, { metric: Labels; values: [number, string][] }>()
      for (let at = from; at <= to; at += step) for (const { labels, value } of answer(query, this.series, at)) { const key = JSON.stringify(labels), line = lines.get(key) ?? { metric: labels, values: [] }; line.values.push([at, String(value)]); lines.set(key, line) }
      reply.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'success', data: { resultType: over ? 'matrix' : 'vector', result: [...lines.values()].map(line => (over ? line : { metric: line.metric, value: line.values[0] })) } }))
    })
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    this.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    this.close = () => new Promise(done => { server.closeAllConnections(); server.close(() => done()) })
    return this
  }

  /** One line of figures. `value` says what it was at each reading. */
  line(name: string, labels: Labels, { from, to = Date.now(), every = 1 }: Steady, value: (at: number) => number): void {
    const points: [number, number][] = []
    for (let at = to; at >= from; at -= every * MINUTE) points.unshift([at / 1000, value(at)])
    this.series.push({ labels: { __name__: name, ...labels }, points })
  }
  /** The figures of this cluster came all this time. */
  arrives(environment: string, time: Steady): void { this.line('up', { job: 'hubble-metrics', cluster: clusterOf(environment) }, time, () => 1) }
  /** So many calls a minute to this component, all answered in 30 ms. The counter begins at 0. */
  calls(app: string, environment: string, component: string, perMinute: number, time: Steady, more: Labels = {}): void {
    const count = (at: number) => Math.round((at - time.from) / MINUTE * perMinute), labels = { cluster: clusterOf(environment), destination_namespace: cellNamespace(app, environment), counted: 'once', component: `${app}-${component}`, ...more }
    this.line('hubble_http_requests_total', { ...labels, status: '200', ...more }, time, count)
    for (const le of ['0.025', '0.05', '+Inf']) this.line('hubble_http_request_duration_seconds_bucket', { ...labels, le }, time, le === '0.025' ? () => 0 : count)
  }
  /** So many calls went wrong at one moment. Until then the counter was not there, as with the real ones. */
  fails(app: string, environment: string, component: string, count: number, time: Steady): void {
    this.line('hubble_http_requests_total', { cluster: clusterOf(environment), destination_namespace: cellNamespace(app, environment), counted: 'once', component: `${app}-${component}`, status: '503' }, time, () => count)
  }
  /** So many calls between two apps got no answer at one moment, because the caller did not want to wait any longer. Only Cilium's proxy knows, and all the time it counted the others too. */
  givenUp(app: string, environment: string, component: string, count: number, perMinute: number, time: Steady, when: number): void {
    const sent = (at: number) => Math.round((at - time.from) / MINUTE * perMinute), labels = { cluster: clusterOf(environment), namespace: cellNamespace(app, environment), component: `${app}-${component}`, envoy_cluster_name: `${cellNamespace(app, environment)}/${app}-${component}_8080` }
    this.line('envoy_cluster_upstream_rq_total', labels, time, at => sent(at) + 1)
    this.line('envoy_cluster_upstream_rq_completed', labels, time, at => sent(at) - (at >= when ? count : 0))
    this.line('envoy_cluster_upstream_rq_active', labels, time, () => 1)
  }
  /** The gateway gave up on so many calls from outside after 15 seconds. */
  neverAnswered(app: string, environment: string, component: string, count: number, time: Steady): void {
    this.line('envoy_cluster_upstream_rq_timeout', { cluster: clusterOf(environment), namespace: cellNamespace(app, environment), component: `${app}-${component}`, envoy_cluster_name: `kube_${cellNamespace(app, environment)}_${app}-${component}_8080` }, time, () => count)
  }
  /** What Kubernetes says about one thing in the cell. */
  kube(figure: string, app: string, environment: string, labels: Labels, value: number, time: Steady = { from: ago(10) }): void { this.line(figure, { cluster: clusterOf(environment), namespace: cellNamespace(app, environment), ...labels }, time, () => value) }
}
const clusterOf = (environment: string): string => (environment === 'production' ? 'production' : 'nonprod')
