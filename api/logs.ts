// The last lines that an app wrote, as OpenRiti's Observer keeps them. Only its team and whoever is on call read them.
// What an app writes is text here and never an order to a terminal. What looks like a person, an account or a secret goes out before a line leaves Pave.
import { readFileSync } from 'node:fs'
import { privateIn } from '@pavedroads/specs'
import type { Cell } from '../cells/cells.ts'
import { Silent } from './github.ts'
import { notThere } from './no.ts'

export type Line = { at: string; component: string; copy: string; environment: string; text: string }
type Entry = { timestamp: string; log: string; metadata?: { componentName?: string; podName?: string } }
export type Asked = { environment: string; component?: string; since?: string; text?: string }
const MOST = 1000, LONGEST = 2000, HOUR = 3600_000, GONE = '(hidden)'
/** No program sees every name in a free sentence, so this promises no more than it does. */
export const HIDDEN = 'what looks like a name, an account or a secret is hidden'

/** Out goes what moves a terminal, turns the writing round or is not to be seen. A line stays one line. */
export const asText = (text: string): string => text.toWellFormed()
  .replace(/\x1b[\]PX^_].*?(?:\x07|\x1b\\|$)/gs, '').replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b[ -/]*[0-~]/g, '')
  .replace(/[\t\r\n\v\f\u2028\u2029]+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '')

// The forms are those of `check/private.js` in `company-specs`, which only says that something is there. Here each one is taken out, and a few more.
const FORMS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, GONE], [/\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g, GONE],
  [/\b(?:gh[pousr]_|github_pat_|glpat-|sk_live_|sk_test_|xox[abprs]-|AKIA|ASIA|AIza|hvs\.)[\w.-]{8,}/g, GONE], [/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, `$1 ${GONE}`], [/:\/\/[^\s/@]+@/g, `://${GONE}@`],
  [/((?:password|passwd|pwd|secret|token|api[-_ ]?key|authorization|cookie)[\w-]*["']?\s*[:=]\s*["']?)[^\s"',;&}]+/gi, `$1${GONE}`], [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, GONE],
  [/\b[A-Z]{2}\d{2} ?[A-Z0-9]{4}(?: ?[A-Z0-9]{4}){2,6}(?: ?[A-Z0-9]{1,3})?\b/g, GONE], [/\b\d{2}-\d{2}-\d{2}[ ,/]+\d{8}\b/g, GONE], [/\+\d(?:[ ()-]{0,2}\d){8,14}\b/g, GONE],
  [/\b(Mr|Mrs|Ms|Miss|Dr)\b\.? \p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]+)*/gu, `$1 ${GONE}`],
]
// A database repeats the row that it refused, and the order that failed. So what stands in a row goes out, and the names of its columns stay.
const ROWS: [RegExp, string][] = [
  [/(\bKey \([^=]*\)=)\(.*\)/gs, `$1${GONE}`], [/(\brow contains )\(.*\)/gs, `$1${GONE}`], [/(\bCOPY \S+, line \d+(?:, column [^:]+)?: )".*"/gs, `$1${GONE}`],
  [/(\binvalid input (?:syntax|value) for [^:]+: )".*"/gs, `$1${GONE}`], [/(\$\d+ = )'(?:[^']|'')*'/g, `$1${GONE}`],
]
const ORDER = /\bselect\b.+\bfrom\b|\binsert\s+into\b|\bupdate\s+\S+\s+set\b|\bdelete\s+from\b|\bvalues\s*\(/is
const rows = (text: string): string => {
  const out = ROWS.reduce((all, [form, instead]) => all.replace(form, instead), text)
  return ORDER.test(out) ? out.replace(/'(?:[^']|'')*'/g, `'${GONE}'`).replace(/(?<![\w$.])\d{5,}(?![\w.])/g, GONE) : out
}
/** A line with fields says itself which of them is a person, an account or a secret. */
const FIELD = /(^|_)(password|passwd|pwd|secret|token|key|authorization|cookie|signature|name|holder|payee|payer|customer|e?mail|phone|mobile|address|street|postcode|birthday|birth_?date|iban|sort_?code|account|card|pan|cvv)(_?(number|no|id))?$/

/** What says nothing about anybody, and is what somebody at night looks for: a trace, one step in it, a number that our own apps give away, and the day of a file. A whole word of exactly this form stays. A secret never does, whatever its form. */
const NUMBER = /^(?:biz|pay|ref|out|ch)_[a-z0-9]{16}(?::[a-z-]{1,20})?$/, SECRET = /pass|pwd|secret|token|auth|cookie|signature/
const ours = (name: string, value: unknown): boolean => typeof value === 'string' && !SECRET.test(name) && (
  /^trace(_?id)?$/.test(name) ? /^[0-9a-f]{32}$/.test(value) : /^(span|parent)(_?id)?$/.test(name) ? /^[0-9a-f]{16}$/.test(value) : NUMBER.test(value) || (name === 'key' && /^\d{4}-\d{2}-\d{2}(\.(json|csv|txt|xml))?$/.test(value)))

const hide = (text: string): string => {
  let out = FORMS.reduce((all, [form, instead]) => all.replace(form, instead), rows(text))
  out = out.replace(/\d(?:[ -]?\d){12,18}/g, run => (privateIn(run) ? GONE : run))
  return privateIn(out.replaceAll(GONE, ' . ')) ? `${GONE}: this line looks private` : out
}
const fields = (value: unknown, name = ''): unknown => {
  if (Array.isArray(value)) return value.map(one => fields(one, name))
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, one]) => [hide(asText(key)), fields(one, key)]))
  const field = name.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/-/g, '_').toLowerCase()
  if (ours(field, value)) return value
  if (value !== null && typeof value !== 'boolean' && FIELD.test(field)) return GONE
  return typeof value === 'string' ? hide(asText(value)) : typeof value === 'number' && hide(String(value)) !== String(value) ? GONE : value
}
/** One line as people may see it. */
export function shown(line: string): string {
  let whole: unknown
  try { whole = JSON.parse(line) } catch {}
  const text = whole !== null && typeof whole === 'object' ? JSON.stringify(fields(whole)) : hide(asText(line))
  return text.length > LONGEST ? `${text.slice(0, LONGEST)} ... (${text.length - LONGEST} letters more)` : text
}

/** "15m", or a time. Without it: the last hour. The contract has no 400 for this call, so what nobody can read is "not there". */
export function sinceWhen(since: string | undefined, now = Date.now()): number {
  if (!since) return now - HOUR
  const [, n, unit] = /^(\d{1,4}) ?([smhd])$/.exec(since) ?? [], at = n ? now - Number(n) * { s: 1000, m: 60_000, h: HOUR, d: 24 * HOUR }[unit as 's' | 'm' | 'h' | 'd'] : /^\d{4}-\d{2}-\d{2}/.test(since) ? Date.parse(since) : NaN
  if (Number.isNaN(at) || at > now) throw notThere('since is a time that has passed, or how long ago, such as 15m')
  return at
}

export type Store = { url: string; pass: () => Promise<string> }
/** Our own account at the sign-in: the pod shows its token there and gets a pass for four minutes. No password lies anywhere. */
export function passFrom(realm: string, file: string): () => Promise<string> {
  let kept = { word: '', until: 0 }
  return async () => {
    if (kept.until > Date.now()) return kept.word
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: 'pave-api', client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: readFileSync(file, 'utf8').trim() })
    let answer: Response
    try { answer = await fetch(`${realm}/protocol/openid-connect/token`, { method: 'POST', body, signal: AbortSignal.timeout(5_000) }) } catch { throw new Silent('Our sign-in does not answer') }
    if (!answer.ok) throw new Silent(`Our sign-in does not let Pave read lines (${answer.status})`)
    const { access_token, expires_in } = await answer.json() as { access_token: string; expires_in: number }
    kept = { word: access_token, until: Date.now() + (expires_in - 30) * 1000 }
    return kept.word
  }
}

/** The Observer names only components of our own. The lines of a database, a topic or a store of files say it in the name of their pod: `ledger-db-1`. */
const from = (app: string, { componentName, podName = '' }: NonNullable<Entry['metadata']>): string => (componentName ?? podName.replace(/-\d+$/, '')).replace(`${app}-`, '').replace(/-next$/, '') || app

/** The newest lines of one app in one place, at most a thousand, the oldest first. */
export async function linesOf(store: Store | undefined, cell: Cell, { environment, component, since, text }: Asked): Promise<Line[]> {
  const names = Object.keys(cell.components), kept = Object.keys(cell.resources ?? {}), began = sinceWhen(since)
  if (component && ![...names, ...kept].includes(component)) throw notThere(`${cell.app} has no component called ${component}. It has ${[...names, ...kept].join(', ')}`)
  if (!store) throw new Silent('Pave does not know where the lines are')
  const { app } = cell, pass = await store.pass(), to = new Date(Date.now()).toISOString()
  const ask = async (searchPhrase?: string): Promise<Entry[]> => {
    const body = JSON.stringify({
      startTime: new Date(began).toISOString(), endTime: to, limit: MOST, sortOrder: 'desc', searchPhrase,
      searchScope: { namespace: 'pavedroads', project: app, environment, ...(component && names.includes(component) ? { component: `${app}-${component}`, allReleaseLines: true } : {}) },
    })
    let answer: Response
    try { answer = await fetch(`${store.url}/api/v1/logs/query`, { method: 'POST', headers: { authorization: `Bearer ${pass}`, 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(10_000) }) } catch { throw new Silent("OpenRiti's store of lines does not answer") }
    if (!answer.ok) throw new Silent(`OpenRiti's store of lines says ${answer.status}`)
    return (await answer.json() as { logs?: Entry[] }).logs ?? []
  }
  // The store finds a text only with the same capitals, and in no line with quotes around it. So the newest thousand lines are looked through here as well.
  const found = await Promise.all(text ? [ask(text), ask()] : [ask()]), logs = [...new Map(found.flat().map(one => [`${one.timestamp} ${one.metadata?.podName} ${one.log}`, one])).values()]
  return logs.map(({ timestamp, log, metadata = {} }) => ({ at: new Date(timestamp).toISOString(), component: from(app, metadata), copy: metadata.podName?.split('-').at(-1) ?? '', environment, text: shown(log) }))
    // A database writes a screen every five minutes about itself. Its lines come only to whoever asks for them.
    .filter(line => (component ? line.component === component : !kept.includes(line.component)))
    // Looked for once more in what is shown, so nobody finds out what stands behind "(hidden)" by asking for it.
    .filter(line => !text || line.text.toLowerCase().includes(text.toLowerCase())).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(-MOST)
}
