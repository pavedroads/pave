// Each line of a record goes at once to a second place, outside the platform cluster, that takes additions only. Every night both are compared.
import { createHash, createHmac } from 'node:crypto'
import { Silent } from './github.ts'
import type { Pave } from './pave.ts'
import { digestOf, type Entry } from './records.ts'

export type Store = { url: string; bucket: string; key: string; secret: string; region?: string }
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex'), sign = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest()

/** Three calls of S3, signed as AWS wrote it down (Signature Version 4). */
export class Bucket {
  readonly store: Store
  constructor(store: Store) { this.store = store }

  private async call(method: string, name: string, query = '', body = '', more: Record<string, string> = {}): Promise<Response> {
    const { url, bucket, key, secret, region = 'us-east-1' } = this.store, at = new Date(Date.now()).toISOString().replace(/[-:]|\.\d+/g, ''), day = at.slice(0, 8), { host } = new URL(url), path = `/${bucket}${name ? `/${name.split('/').map(encodeURIComponent).join('/')}` : ''}`
    const heads: Record<string, string> = { ...more, host, 'x-amz-content-sha256': hash(body), 'x-amz-date': at }, names = Object.keys(heads).sort(), signed = names.join(';'), scope = `${day}/${region}/s3/aws4_request`
    const whole = [method, path, query, ...names.map(head => `${head}:${heads[head]}`), '', signed, hash(body)].join('\n'), text = ['AWS4-HMAC-SHA256', at, scope, hash(whole)].join('\n')
    const by = sign(sign(sign(sign(`AWS4${secret}`, day), region), 's3'), 'aws4_request'), { host: _, ...sent } = heads
    try {
      return await fetch(`${url}${path}${query ? `?${query}` : ''}`, { method, signal: AbortSignal.timeout(10_000), headers: { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${key}/${scope}, SignedHeaders=${signed}, Signature=${sign(by, text).toString('hex')}` }, ...(body ? { body } : {}) })
    } catch { throw new Silent('The copy of the records does not answer') }
  }
  /** Writes one object, once. When it is there already, nothing changes. */
  async add(name: string, body: string): Promise<void> {
    const answer = await this.call('PUT', name, '', body, { 'if-none-match': '*', 'content-type': 'application/json' })
    if (!answer.ok && answer.status !== 412) throw new Silent(`The copy of the records says ${answer.status}`)
  }
  async read(name: string): Promise<string | undefined> {
    const answer = await this.call('GET', name)
    if (answer.status === 404) return undefined
    if (!answer.ok) throw new Silent(`The copy of the records says ${answer.status}`)
    return answer.text()
  }
  /** The name of each object, once for every version of it. The store lets nobody delete, but it takes a second text under an old name and keeps the first one below. */
  async *names(prefix = ''): AsyncGenerator<string> {
    for (let after = '', version = ''; ;) {
      const query = [['key-marker', after], ['prefix', prefix], ['version-id-marker', version], ['versions', '']].filter(([key, value]) => value || key === 'versions').map(([key, value]) => `${key}=${encodeURIComponent(value!)}`).join('&'), answer = await this.call('GET', '', query)
      if (!answer.ok) throw new Silent(`The copy of the records says ${answer.status}`)
      const text = await answer.text()
      for (const [, name] of text.matchAll(/<Key>([^<]+)<\/Key>/g)) yield name!
      after = /<NextKeyMarker>([^<]+)</.exec(text)?.[1] ?? ''; version = /<NextVersionIdMarker>([^<]+)</.exec(text)?.[1] ?? ''
      if (!after) return
    }
  }
}
export const nameOf = (record: string, n: number): string => `${record}/${String(n).padStart(6, '0')}.json`

/** Sends what is not there yet. `seen` knows how far each record came, so a restart begins where it stopped. */
export async function sendOutside(pave: Pave, bucket: Bucket): Promise<number> {
  const { sql } = pave.records, rows = await sql<(Omit<Entry, 'at'> & { at: Date; record: string })[]>`
    select e.* from entries e left join seen s on s.source = 'outside:' || e.record where e.n > coalesce(s.mark::int, 0) order by e.record, e.n limit 500`
  for (const row of rows) {
    const { record, ...entry } = { ...row, at: row.at.toISOString() }
    await bucket.add(nameOf(record, entry.n), JSON.stringify({ record, ...entry }))
    await sql`insert into seen (source, mark, at) values (${`outside:${record}`}, ${String(entry.n)}, ${new Date(Date.now())}) on conflict (source) do update set mark = excluded.mark, at = excluded.at where seen.mark::int < excluded.mark::int`
  }
  return rows.length
}

/** After a loss the database comes back a few minutes younger than the copy outside. A number that the copy knows is never given a second time: two asks under one number, and nobody could trust the first one any more. */
export async function pastTheCopy(pave: Pave, bucket: Bucket): Promise<void> {
  const { sql } = pave.records, highest = new Map<string, number>()
  for await (const name of bucket.names()) { const [, letters = '', n] = /^([A-Z]+)-(\d+)\//.exec(name) ?? []; if (n) highest.set(letters, Math.max(highest.get(letters) ?? 0, Number(n))) }
  for (const [letters, n] of highest) {
    // Pave may take the next number, and set none. So it takes those that are gone, one after the other.
    const taken = await sql`select nextval(format('%I', s.sequencename)::regclass) from pg_sequences s, generate_series(coalesce(s.last_value, s.start_value - 1) + 1, ${n}::bigint) where s.schemaname = 'public' and s.sequencename = ${`seq_${letters.toLowerCase()}`}`
    if (taken.length > 0) pave.log({ level: 'warn', text: `The copy outside knows ${letters}-${n}, and our records do not. ${taken.length} numbers are left out, so that none is given twice` })
  }
}

/** Compares every line outside with ours, both worked out afresh: a digest that stands next to a changed line proves nothing. One sentence for each record that is wrong. */
export async function compare(pave: Pave, bucket: Bucket): Promise<string[]> {
  const { sql } = pave.records, wrong: string[] = [], theirs = new Map<string, number>(), seen = new Set<string>()
  for await (const name of bucket.names()) {
    const [, record, n] = /^([A-Z]+-\d+)\/(\d{6})\.json$/.exec(name) ?? []
    if (!record) continue
    if (seen.has(name)) wrong.push(`${record}, line ${Number(n)}: somebody wrote over the copy outside. The first text is still there, below the new one`)
    seen.add(name); theirs.set(record, Math.max(theirs.get(record) ?? 0, Number(n)))
  }
  for (const { record, mark } of await sql<{ record: string; mark: string }[]>`select substr(source, 9) as record, mark from seen where source like 'outside:%'`) if ((theirs.get(record) ?? 0) < Number(mark)) wrong.push(`${record}, line ${(theirs.get(record) ?? 0) + 1}: the copy outside does not have it any more`)
  for (const [record, last] of theirs) {
    const ours = (await sql<(Omit<Entry, 'at'> & { at: Date; record: string })[]>`select * from entries where record = ${record} order by n`).map(({ record: _, ...row }) => ({ ...row, at: row.at.toISOString() }))
    if (ours.length === 0) { wrong.push(`${record} is missing. The copy outside still has it`); continue }
    for (let n = 1; n <= last; n++) {
      const text = await bucket.read(nameOf(record, n)), { digest: mine, ...own } = ours.find(entry => entry.n === n) ?? { digest: '' }
      const { record: _, digest: said, ...copy } = text === undefined ? { record, digest: undefined } : JSON.parse(text)
      if (mine !== said || digestOf(own) !== mine || digestOf(copy) !== said) { wrong.push(`${record}, line ${n}: ours and the copy outside differ`); break }
    }
  }
  return wrong
}
