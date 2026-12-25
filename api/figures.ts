// What the store of figures (Prometheus in the platform cluster) knows about an app in one place: its calls and how they ended, copies, runs, and messages that wait.
// Every number was counted. What nobody counted is not here, and the page then says what it waits for (`goals.ts`).
import { cellNamespace } from '../cells/names.ts'
import { Silent } from './github.ts'

const MINUTE = 60_000, HALF = 30 * MINUTE, QUARTER = 6 * 60 * MINUTE, DAY = 24 * 60 * MINUTE
export const DAYS = 30

export type Count = { all: number; failed: number }
export type Does = {
  at: number                                          // the moment of these figures
  silent?: true                                       // nothing newer comes
  month: Map<string, Count>                           // component -> its calls in the last 30 days
  slowest: Map<string, number>                        // 99 of 100 calls in these 30 days were answered within so many milliseconds
  halves: number[]                                    // when each half hour of the last 24 began, only those in which figures came
  day: Map<string, Map<number, Count>>                // component -> its calls in each half hour
  minute: Map<string, number>                         // calls a minute, right now
  ready: Map<string, number>                          // copies that are ready, of a component or of a thing that the app keeps
  first: Map<string, number>                          // the same of the first line alone: during a release that is the old version
  runs: Map<string, { began: number; good?: number }> // when the last run of a job began, and when the last good one ended
  oldest: Map<string, number>                         // how long the oldest message for a worker waits, in milliseconds
  aside: Map<string, number>                          // topic -> messages that failed five times in the last 7 days
  copied: Map<string, number>                         // database -> when its last whole copy was made, 0 before the first one. Only where copies are sent away
}
type Line = { labels: Record<string, string>; points: [at: number, value: number][] }

/**
 * How much each counter grew in this time. A new one counts from 0, and one that began again from there. After a gap the last value of the day before counts.
 * `increase` would miss the first calls of each counter, so one failed call alone for ever, and it makes up parts of calls at both ends.
 */
const grew = (counter: string, over: string): string => {
  const top = `max_over_time(${counter}[${over}])`, last = `last_over_time(${counter}[${over}])`, before = `last_over_time(${counter}[1d] offset ${over})`
  return `(((${top} - (${before} or ${top} * 0)) >= 0 or ${top}) + (${last} < ${top} or ${top} * 0))`
}

/**
 * Calls that never got an answer. The network counts answers, so it knows nothing of them, but whoever called was left standing.
 * Between two apps the caller gave up: Cilium's proxy sent the call on, it did not end, and it is not open any more. From outside the gateway gave up, after 15 seconds.
 */
const unanswered = (here: string, over: string): string => {
  const calls = (what: string) => `envoy_cluster_upstream_rq_${what}{${here}}`, open = `last_over_time(${calls('active')}[${over}])`
  return `${grew(calls('total'), over)} - ${grew(calls('completed'), over)} - (${open} - (last_over_time(${calls('active')}[1d] offset ${over}) or ${open} * 0)) >= 1 or ${grew(calls('timeout'), over)} >= 1`
}

/** Where 99 of 100 lie, in a list of steps that each count all calls up to their end. In between it is a straight line, as Prometheus reads it. */
function within(share: number, steps: Map<number, number>): number | undefined {
  const all = [...steps].sort(([a], [b]) => a - b), total = all.at(-1)?.[1] ?? 0, rank = share * total, i = all.findIndex(([, count]) => count >= rank)
  if (!total) return undefined
  const [end, count] = all[i]!, [start, less] = all[i - 1] ?? [0, 0]
  return end === Infinity ? start : start + (end - start) * (rank - less) / (count - less || 1)
}
/** Every answer has a status. A line without one is of calls that got none. */
const failed = ({ status = '' }: Line['labels']): boolean => !status || /^5/.test(status)
const last = (line: Line): number => line.points.at(-1)![1]
const sum = (line: Line): number => line.points.reduce((all, [, n]) => all + n, 0)

export class Figures {
  readonly url: string
  readonly fresh: number
  readonly #kept = new Map<string, { at: number; value: Promise<unknown> }>()
  readonly #last = new Map<string, Does>()
  constructor(url: string, fresh = 30_000) { this.url = url; this.fresh = fresh }

  /** What this app does there. While the store is silent its last answer counts, with its time. Undefined: nobody knows. */
  async of(app: string, environment: string): Promise<Does | undefined> {
    const key = `${app}/${environment}`
    try {
      const does = await this.#once(key, this.fresh, () => this.#look(app, environment))
      this.#last.set(key, does)
      return does
    } catch (error) {
      if (!(error instanceof Silent)) throw error
      const had = this.#last.get(key)
      return had && { ...had, silent: true }
    }
  }

  /** One question, for one moment, or for each step from `from` to `at`. */
  async ask(query: string, at: number, from = at, step = MINUTE): Promise<Line[]> {
    const over = from < at, body = new URLSearchParams({ query, ...(over ? { start: `${from / 1000}`, end: `${at / 1000}`, step: `${step / 1000}` } : { time: `${at / 1000}` }) })
    let answer: Response
    try { answer = await fetch(`${this.url}/api/v1/${over ? 'query_range' : 'query'}`, { method: 'POST', body, signal: AbortSignal.timeout(5_000) }) } catch { throw new Silent('The store of figures does not answer') }
    if (!answer.ok) throw new Silent(`The store of figures says ${answer.status}`)
    const { data } = await answer.json() as { data: { result: { metric: Record<string, string>; value?: [number, string]; values?: [number, string][] }[] } }
    return data.result.map(({ metric, value, values = [value!] }) => ({ labels: metric, points: values.map(([when, number]) => [when * 1000, Number(number)]) }))
  }

  /** The same question within this time gets the same answer, also when it was "nobody answers". */
  #once<T>(key: string, time: number, look: () => Promise<T>): Promise<T> {
    const had = this.#kept.get(key)
    if (had && Date.now() - had.at < time) return had.value as Promise<T>
    const value = look()
    this.#kept.set(key, { at: Date.now(), value })
    return value
  }

  /** When figures came last from this cluster. */
  async #newest(cluster: string): Promise<number> {
    const up = `up{job="hubble-metrics",cluster="${cluster}"}`, query = `timestamp(${up}) and ${up} == 1`, now = Date.now()
    const near = await this.ask(query, now), lines = near.length ? near : await this.ask(query, now, now - DAY, 5 * MINUTE)
    if (!lines.length) throw new Silent(`No figures come from ${cluster}`)
    return 1000 * Math.max(...lines.flatMap(({ points }) => points.map(([, seconds]) => seconds)))
  }

  async #look(app: string, environment: string): Promise<Does> {
    const cluster = environment === 'production' ? 'production' : 'nonprod', newest = await this.#once(cluster, this.fresh / 2, () => this.#newest(cluster)), silent = Date.now() - newest > 3 * MINUTE, at = silent ? newest : Date.now()
    const cell = cellNamespace(app, environment), here = `cluster="${cluster}",namespace="${cell}"`, own = (full = ''): string => full.replace(`${app}-`, ''), kube = (figure: string, more = '') => this.ask(`${figure}{${here}${more}}`, at)
    const calls = `hubble_http_requests_total{cluster="${cluster}",destination_namespace="${cell}",counted="once"}`
    const [month, arrived, short, minute, copies, sets, pods, began, good, waits, handled, aside, whole] = await Promise.all([
      this.#once(`${cell} month`, 10 * this.fresh, () => this.#month(cluster, cell, at, own)), this.ask(`max_over_time(up{job="hubble-metrics",cluster="${cluster}"}[30m]) == 1`, at, at - DAY + HALF, HALF),
      this.ask(`sum by (component, status) (${grew(calls, '30m')} or ${unanswered(here, '30m')})`, at, at - DAY + HALF, HALF), this.ask(`sum by (component) (${grew(calls, '5m')} or ${unanswered(here, '5m')})`, at),
      kube('kube_deployment_status_replicas_available'), kube('kube_statefulset_status_replicas_ready'), kube('kube_pod_status_phase', ',phase="Running"'),
      kube('kube_cronjob_status_last_schedule_time'), kube('kube_cronjob_status_last_successful_time'), this.ask(`jetstream_consumer_num_pending{${here}} + jetstream_consumer_num_ack_pending{${here}}`, at), kube('jetstream_consumer_ack_floor_stream_seq'),
      this.ask(`sum by (pod) (${grew(`jetstream_stream_last_seq{${here},stream_name="put-aside"}`, '7d')})`, at), kube('barman_cloud_cloudnative_pg_io_last_available_backup_timestamp'),
    ])
    const does: Does = { at, ...(silent ? { silent: true as const } : {}), ...month, halves: [...new Set(arrived.flatMap(({ points }) => points.map(([end]) => end - HALF)))].sort((a, b) => a - b), day: new Map(), minute: new Map(minute.map(line => [own(line.labels.component), last(line) / 5])), ready: new Map(), first: new Map(), runs: new Map(), oldest: new Map(), aside: new Map(), copied: new Map() }
    for (const { labels, points } of short) {
      const name = own(labels.component), halves = does.day.get(name) ?? new Map<number, Count>()
      does.day.set(name, halves)
      for (const [end, n] of points) { const had = halves.get(end - HALF) ?? { all: 0, failed: 0 }; halves.set(end - HALF, { all: had.all + n, failed: had.failed + (failed(labels) ? n : 0) }) }
    }

    // The old and the new version of a component count together. A database has no Deployment, so its pods tell: refunds-db-1.
    const add = (name: string, n: number) => does.ready.set(name, (does.ready.get(name) ?? 0) + n)
    for (const line of copies) { const name = own(line.labels.deployment); if (!name.endsWith('-next')) does.first.set(name, last(line)); add(name.replace(/-next$/, ''), last(line)) }
    for (const line of sets) add(own(line.labels.statefulset), last(line))
    for (const line of pods) { const store = /^(.+)-\d+$/.exec(own(line.labels.pod))?.[1]; if (store && !sets.some(set => own(set.labels.statefulset) === store)) add(store, last(line)) }
    for (const line of began) { const name = own(line.labels.cronjob), end = good.find(one => own(one.labels.cronjob) === name); does.runs.set(name, { began: last(line) * 1000, ...(end ? { good: last(end) * 1000 } : {}) }) }

    for (const line of whole) { const store = own(line.labels.database); does.copied.set(store, Math.max(does.copied.get(store) ?? 0, last(line) * 1000)) }

    // Each topic is a server of its own, and it writes down in `put-aside` every message on which it gave up.
    for (const line of aside) does.aside.set(own(line.labels.pod).replace(/-\d+$/, ''), Math.round(last(line)))
    // The oldest message is the first one after the last that is done. It came when the topic counted it.
    for (const line of waits) {
      const { stream_name: topic, consumer_name: reader = '' } = line.labels, worker = own(reader), done = handled.find(one => one.labels.stream_name === topic && one.labels.consumer_name === reader)
      if (last(line) === 0) { does.oldest.set(worker, does.oldest.get(worker) ?? 0); continue }
      const [counted] = done ? await this.ask(`jetstream_stream_last_seq{${here},stream_name="${topic}"}`, at, at - QUARTER) : [], came = counted?.points.find(([, newest]) => newest > last(done!))?.[0]
      if (came) does.oldest.set(worker, Math.max(does.oldest.get(worker) ?? 0, at - came))
    }
    return does
  }

  /** The calls of 30 days, and how long they took. Many small steps, because the store has little memory and the releases ask it too. */
  async #month(cluster: string, cell: string, at: number, own: (full?: string) => string): Promise<Pick<Does, 'month' | 'slowest'>> {
    const here = `cluster="${cluster}",destination_namespace="${cell}",counted="once"`, from = at - DAYS * DAY + QUARTER, month = new Map<string, Count>(), steps = new Map<string, Map<number, number>>()
    const [calls, took] = await Promise.all([this.ask(`sum by (component, status) (${grew(`hubble_http_requests_total{${here}}`, '6h')} or ${unanswered(`cluster="${cluster}",namespace="${cell}"`, '6h')})`, at, from, QUARTER), this.ask(`sum by (component, le) (${grew(`hubble_http_request_duration_seconds_bucket{${here}}`, '6h')})`, at, from, QUARTER)])
    for (const line of calls) { const name = own(line.labels.component), had = month.get(name) ?? { all: 0, failed: 0 }; month.set(name, { all: had.all + sum(line), failed: had.failed + (failed(line.labels) ? sum(line) : 0) }) }
    for (const line of took) { const name = own(line.labels.component); steps.set(name, (steps.get(name) ?? new Map<number, number>()).set(line.labels.le === '+Inf' ? Infinity : Number(line.labels.le), sum(line))) }
    return { month, slowest: new Map([...steps].flatMap(([name, all]) => { const seconds = within(0.99, all); return seconds === undefined ? [] : [[name, Math.ceil(seconds * 1000)] as const] })) }
  }
}
