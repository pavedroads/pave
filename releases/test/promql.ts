// Answers our questions to Prometheus from a list of counters: a reader of just the words that facts.ts and api/figures.ts use. And counters as Cilium keeps them.
export type Labels = Record<string, string>
export type Series = { labels: Labels; points: [seconds: number, value: number][] }
type One = { labels: Labels; value: number; when?: number }

const without = (labels: Labels, ...names: string[]): Labels => Object.fromEntries(Object.entries(labels).filter(([name]) => name !== '__name__' && !names.includes(name)))
const key = (labels: Labels) => JSON.stringify(Object.entries(without(labels)).sort())
const seconds = (word: string) => Number(word.slice(0, -1)) * { s: 1, m: 60, h: 3600, d: 86400 }[word.at(-1) as 's' | 'm' | 'h' | 'd']
const whole = (pattern: string) => new RegExp(`^(?:${pattern})$`)

export function answer(query: string, series: Series[], now: number): One[] {
  const words = [...query.matchAll(/"(?:[^"\\]|\\.)*"|\d+[smhd]\b|\d+(?:\.\d+)?|[a-zA-Z_]\w*|=~|!=|>=|==|[-+*(){}[\],=<]/g)].map(found => found[0])
  let place = 0
  const eat = (word?: string) => { const got = words[place++]; if (word && got !== word) throw new Error(`${word} expected and not ${got}`); return got }
  const list = <T>(read: () => T, end: string): T[] => { const all: T[] = []; while (words[place] !== end) { all.push(read()); if (words[place] === ',') eat() } eat(end); return all }
  const text = (): string => JSON.parse(eat())

  const pair = (a: any, b: any, how: (a: number, b: number) => number): any => {
    if (typeof a === 'number' && typeof b === 'number') return how(a, b)
    if (typeof b === 'number') return a.map((one: One) => ({ labels: without(one.labels), value: how(one.value, b) }))
    const other = new Map<string, One>(b.map((one: One) => [key(one.labels), one]))
    if (other.size !== b.length) throw new Error('two series look the same')
    return a.flatMap((one: One) => { const match = other.get(key(one.labels)); return match ? [{ labels: without(one.labels), value: how(one.value, match.value) }] : [] })
  }
  const either = (): any => {
    let left = both()
    while (words[place] === 'or') { eat(); const right = both(), have = new Set(left.map((one: One) => key(one.labels))); left = [...left, ...right.filter((one: One) => !have.has(key(one.labels)))] }
    return left
  }
  const both = (): any => { let left = compared(); while (words[place] === 'and') { eat(); const there = new Set(compared().map((one: One) => key(one.labels))); left = left.filter((one: One) => there.has(key(one.labels))) } return left }
  const compared = (): any => {
    const left = sum(), holds = { '>=': (a: number, b: number) => a >= b, '<': (a: number, b: number) => a < b, '==': (a: number, b: number) => a === b }[words[place]!]
    if (!holds) return left
    eat()
    const right = sum(), other = typeof right === 'number' ? () => right : (one: One) => right.find((also: One) => key(also.labels) === key(one.labels))?.value
    return left.filter((one: One) => { const value = other(one); return value !== undefined && holds(one.value, value) })
  }
  const sum = (): any => { let left = product(); while (['-', '+'].includes(words[place]!)) { const less = eat() === '-'; left = pair(left, product(), (a, b) => (less ? a - b : a + b)) } return left }
  const product = (): any => { let left = one(); while (words[place] === '*') { eat(); left = pair(left, one(), (a, b) => a * b) } return left }

  const one = (): any => {
    const word = eat()
    if (/^\d/.test(word)) return Number(word)
    if (word === '(') { const inner = either(); eat(')'); return inner }
    if (['sum', 'max', 'min'].includes(word)) {
      const by = words[place] === 'by' ? (eat(), eat('('), list(eat, ')')) : [], groups = new Map<string, { labels: Labels; values: number[] }>()
      eat('('); const all: One[] = either(); eat(')')
      for (const { labels, value } of all) {
        const kept = Object.fromEntries(by.filter(name => labels[name]).map(name => [name, labels[name]])), group = groups.get(key(kept)) ?? { labels: kept, values: [] }
        group.values.push(value); groups.set(key(kept), group)
      }
      return [...groups.values()].map(({ labels, values }) => ({ labels, value: word === 'sum' ? values.reduce((a, b) => a + b, 0) : Math[word as 'max' | 'min'](...values) }))
    }
    if (word === 'clamp_min') { eat('('); const all: One[] = either(); eat(','); const least = Number(eat()); eat(')'); return all.map(({ labels, value }) => ({ labels: without(labels), value: Math.max(value, least) })) }
    if (word === 'label_replace') {
      eat('('); const all: One[] = either(); eat(','); const [name, put, from, pattern] = list(text, ')')
      return all.map(({ labels, value }) => { const found = (labels[from] ?? '').match(whole(pattern)); return { labels: found ? { ...labels, [name]: put.replace(/\$(\d)/g, (_, n) => found[n] ?? '') } : labels, value } })
    }
    if (word === 'max_over_time' || word === 'last_over_time') { eat('('); const all = pick(eat()) as { labels: Labels; values: number[] }[]; eat(')'); return all.map(({ labels, values }) => ({ labels: without(labels), value: word === 'max_over_time' ? Math.max(...values) : values.at(-1)! })) }
    if (word === 'timestamp') { eat('('); const all: One[] = pick(eat()); eat(')'); return all.map(({ labels, when }) => ({ labels: without(labels), value: when! })) }
    if (word === 'histogram_quantile') {
      eat('('); const part = Number(eat()); eat(','); const all: One[] = either(); eat(')')
      return Object.values(Object.groupBy(all, ({ labels }) => key(without(labels, 'le')))).map(group => {
        const steps = group!.map(({ labels, value }) => ({ to: labels.le === '+Inf' ? Infinity : Number(labels.le), value })).sort((a, b) => a.to - b.to), rank = part * steps.at(-1)!.value
        const at = steps.findIndex(({ value }) => value >= rank), from = at ? steps[at - 1] : { to: 0, value: 0 }, { to, value } = steps[at]
        return { labels: without(group![0].labels, 'le'), value: !steps.at(-1)!.value ? NaN : to === Infinity ? from.to : from.to + (to - from.to) * (rank - from.value) / (value - from.value) }
      })
    }
    return pick(word)
  }
  /** name{label="value",...}, then maybe [5m], then maybe offset 600s. A counter that was not read for five minutes is gone. */
  const pick = (name: string): any => {
    const tests = words[place] === '{' ? (eat(), list(() => { const label = eat(), how = eat(), value = text(); return (labels: Labels) => { const has = labels[label] ?? ''; return how === '=' ? has === value : how === '!=' ? has !== value : whole(value).test(has) } }, '}')) : []
    const over = words[place] === '[' ? (eat(), seconds(list(eat, ']')[0])) : 0, at = now - (words[place] === 'offset' ? (eat(), seconds(eat())) : 0)
    return series.filter(({ labels }) => labels.__name__ === name && tests.every(test => test(labels))).flatMap(({ labels, points }) => {
      const near = points.filter(([when]) => when <= at && when > at - (over || 300))
      return near.length ? [over ? { labels, values: near.map(([, value]) => value) } : { labels, value: near.at(-1)![1], when: near.at(-1)![0] }] : []
    })
  }
  const all = either()
  if (place !== words.length) throw new Error(`not read: ${words.slice(place).join(' ')}`)
  return all
}

/**
 * Counters as the two real clusters had them on 25 December 2026. Both ends count a call between apps. When both programs run on one node, the called end does not know who called.
 * A call through the gateway has a called end only, and there the caller is known. A program that hangs never answers, so its own end counts nothing and the caller's end counts 504.
 * A caller that gives up before that gets no answer at all, so neither end counts it. Only Cilium's proxy knows that it sent the call on.
 * When a program hangs behind the gateway, only the gateway counts it, after 15 seconds.
 */
const lineOf = (pod: string) => pod.replace(/-[a-z0-9]+-[a-z0-9]{5}$/, '')
export class Counters {
  series = new Map<string, Series & { value: number }>()
  cell: string
  constructor(cell: string) { this.cell = cell }
  #add(metric: string, labels: Labels, count: number) {
    const all = { __name__: metric, cluster: 'production', ...labels }, name = JSON.stringify(all)
    const one = this.series.get(name) ?? { labels: all, points: [], value: 0 }
    one.value += count; this.series.set(name, one)
  }
  calls(pod: string, count: number, { from = 'app', status = '200', hangs = false }: { from?: 'app' | 'app on the same node' | 'gateway' | 'gateway on the same node'; status?: string; hangs?: boolean } = {}) {
    const known: Labels = from === 'gateway' ? { source_namespace: 'openriti-data-plane' } : from === 'app' ? { source_namespace: 'the-cell-of-the-caller' } : {}
    const end = (labels: Labels) => this.#add('hubble_http_requests_total', { destination_namespace: this.cell, destination_pod: pod, ...labels }, count)
    if (!hangs) end({ reporter: 'server', status, ...known })
    if (from.startsWith('gateway')) { if (hangs) this.#add('envoy_cluster_upstream_rq_timeout', { envoy_cluster_name: `kube_${this.cell}_${lineOf(pod)}_8080` }, count); return }
    end({ reporter: 'client', status: hangs ? '504' : status, source_namespace: 'the-cell-of-the-caller' })
    this.sentOn(pod, count, { ended: count })
  }
  /** What the proxy counts for the calls between apps. Its own 504 is an answer too. Those that did not end and are not open any more were given up by the caller. */
  sentOn(pod: string, count: number, { ended = 0, open = 0 } = {}) {
    const name = `${this.cell}/${lineOf(pod)}_8080`
    for (const [what, much] of Object.entries({ total: count, completed: ended, active: open })) this.#add(`envoy_cluster_upstream_rq_${what}`, { envoy_cluster_name: name }, much)
  }
  /** Prometheus reads the counters, of all nodes or of some. */
  read(when: number, some = (_: Labels) => true) { for (const one of this.series.values()) if (some(one.labels)) one.points.push([when, one.value]) }
}
