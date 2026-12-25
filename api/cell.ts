// Makes the cell file of one app in one place: what the team wrote in app.yaml, with every value filled in. The same input gives the same file, letter for letter.
import { Document, isMap, isSeq, parse, visit } from 'yaml'
import type { Cell, Part, Store } from '../cells/cells.ts'

export type AppFile = {
  name: string; owner: string; purpose: string; tier: 'critical' | 'standard' | 'low'; data: string
  components: Record<string, Omit<Part, 'copies' | 'size' | 'paused'> & { environments?: Record<string, { copies?: number; size?: string; settings?: Part['settings'] }> }>
  resources?: Record<string, { type: string; purpose?: string; keep?: string; environments?: Record<string, { size?: string }> }>
}
export type Versions = Record<string, string>                      // api -> 3.1.0

const COPIES: Record<string, number> = { production: 2 }
const AVAILABILITY = { critical: '99.9%', standard: '99.5%', low: '99%' }
const WITHIN: Record<string, string> = { api: '1 s', custom: '1 s', web: '2.5 s', worker: '1 minute', job: '1 hour' }

export const readApp = (text: string): AppFile => parse(text)

export function cellOf(about: { app: AppFile; environment: string; version: string; image: string; record: string; versions: Versions; before?: Cell }): Cell {
  const { app, environment, version, image, record, versions, before } = about
  const typed = (type: string) => { if (!versions[type]) throw new Error(`no version of the type ${type}`); return `${type} ${versions[type]}` }
  const paused = (line: string | undefined) => (line ? { paused: line } : {})
  return {
    apiVersion: 'pavedroads.dev/v1', kind: 'Cell', app: app.name, environment, version, image, record, ...paused(before?.paused), owner: app.owner, tier: app.tier, data: app.data,
    components: Object.fromEntries(Object.entries(app.components).map(([name, { environments, ...part }]) => {
      const here = environments?.[environment] ?? {}, answers = ['api', 'web', 'custom'].includes(part.type), settings = { ...part.settings, ...here.settings }
      return [name, {
        type: typed(part.type), ...(part.schedule ? { schedule: part.schedule } : {}), ...(part.openTo ? { openTo: part.openTo } : {}), ...(part.calls?.length ? { calls: part.calls } : {}), ...(part.uses?.length ? { uses: part.uses } : {}),
        ...(Object.keys(settings).length ? { settings } : {}), ...(part.secrets?.length ? { secrets: part.secrets } : {}),
        objectives: { ...(answers ? { availability: part.objectives?.availability ?? AVAILABILITY[app.tier] } : {}), within: part.objectives?.within ?? WITHIN[part.type] },
        ...(part.type === 'job' ? {} : { copies: Number(here.copies ?? COPIES[environment] ?? 1) }), size: here.size ?? 'small', ...paused(before?.components[name]?.paused),
      } as Part]
    })),
    ...(app.resources && Object.keys(app.resources).length ? { resources: Object.fromEntries(Object.entries(app.resources).map(([name, { type, keep, environments }]) =>
      [name, { type: typed(type), ...(keep ? { keep } : {}), ...(type === 'database' ? { size: environments?.[environment]?.size ?? 'small' } : {}) } as Store])) } : {}),
  }
}

const TOP = ['apiVersion', 'kind', 'app', 'environment', 'version', 'image', 'record', 'paused', 'owner', 'tier', 'data', 'components', 'resources']
const PART = ['type', 'schedule', 'openTo', 'calls', 'uses', 'settings', 'secrets', 'objectives', 'copies', 'size', 'paused']
const inOrder = (thing: object, order: string[]) => Object.fromEntries(Object.entries(thing).filter(([, value]) => value !== undefined).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)))

/** One fact on each line: a part and its keys each have a line, a list or a map behind a key stays on it. The keys always stand in the same order. */
export function cellText(cell: Cell): string {
  const document = new Document(inOrder({ ...cell, components: Object.fromEntries(Object.entries(cell.components).map(([name, part]) => [name, inOrder(part, PART)])) }, TOP))
  visit(document, { Collection(_, node, path) { if ((isMap(node) || isSeq(node)) && path.filter(isMap).length >= 3) node.flow = true } })
  return document.toString({ lineWidth: 0, flowCollectionPadding: false })
}

/** What will change, in the words of the page for the yes: "copies 2 to 3, REFUND_WINDOW_DAYS 90 to 120". */
export function differences(before: Cell | undefined, after: Cell): string[] {
  const flat = (value: any, path: string[] = []): [string, string][] =>
    value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value).flatMap(([key, inner]) => flat(inner, [...path, key])) : [[path.join('.'), Array.isArray(value) ? value.join(', ') : String(value)]]
  const old = new Map(before ? flat(before) : []), now = new Map(flat(after)), said: string[] = []
  for (const key of new Set([...old.keys(), ...now.keys()])) {
    if (['record', 'environment', 'apiVersion', 'kind', 'app'].includes(key) || old.get(key) === now.get(key)) continue
    const name = key.replace(/^(components|resources)\./, '').replace(/\.settings\./, ' ').replaceAll('.', ' ')
    said.push(!old.has(key) ? `${name}: new, ${now.get(key)}` : !now.has(key) ? `${name}: gone, was ${old.get(key)}` : `${name}: ${old.get(key)} to ${now.get(key)}`)
  }
  return said
}
