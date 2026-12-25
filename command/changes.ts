// What a change of app.yaml means, in words: "api: REFUND_WINDOW_DAYS 90 to 120".
import type { App } from './app-file.ts'

type Thing = Record<string, any>
const isMap = (value: unknown): value is Thing => typeof value === 'object' && value !== null && !Array.isArray(value)
const an = (type: string) => /^[aeiou]/.test(type) ? `an ${type}` : `a ${type}`

/** Every value with its path. A list counts as a set, because its order says nothing. */
function flat(thing: unknown, at: string[] = []): Map<string, string> {
  if (isMap(thing)) return new Map(Object.entries(thing).flatMap(([key, value]) => [...flat(value, [...at, key])]))
  if (Array.isArray(thing)) return new Map(thing.map(item => [[...at, `[${item}]`].join('\n'), '']))
  return new Map([[at.join('\n'), String(thing)]])
}

const verbs: Record<string, [string, string]> = {
  calls: ['calls', 'no longer calls'], uses: ['uses', 'no longer uses'], openTo: ['opens to', 'closes for'], secrets: ['needs the secret', 'no longer needs the secret'],
}

/** One line for each value of a part that is new, gone or different. */
function inside(name: string, before: Thing, after: Thing): string[] {
  const old = flat(before), now = flat(after)
  return [...new Set([...old.keys(), ...now.keys()])].filter(key => old.get(key) !== now.get(key)).map(key => {
    const [from, to] = [old.get(key), now.get(key)], path = key.split('\n')
    const place = path[0] === 'environments' ? ` in ${path[1]}` : '', rest = place ? path.slice(2) : path
    const last = rest.at(-1)!, verb = verbs[rest[0]]
    if (/^\[/.test(last) && verb) {
      const what = rest.slice(1, -1), item = last.slice(1, -1)
      return `~ ${name}${place}: ${verb[to === undefined ? 1 : 0]} ${what.length ? `${what.join(' ')} (${item})` : item}`
    }
    const label = rest[0] === 'settings' ? rest.slice(1).join(' ') : rest.join(' ')
    return `~ ${name}${place}: ${label} ${from === undefined ? `is ${to}, new` : to === undefined ? `goes (was ${from})` : `${from} to ${to}`}`
  })
}

export function changes(before: App | undefined, after: App): string[] {
  const out: string[] = []
  for (const part of ['components', 'resources'] as const) {
    const old: Thing = before?.[part] ?? {}, now: Thing = after[part] ?? {}
    for (const name of Object.keys(now)) {
      if (!(name in old)) out.push(`+ ${name}, ${an(String(now[name]?.type ?? 'part'))}${now[name]?.keep ? `, kept for ${now[name].keep}` : ''}`)
      else out.push(...inside(name, old[name], now[name]))
    }
    for (const name of Object.keys(old)) if (!(name in now)) out.push(`- ${name}${part === 'resources' ? ', with everything in it' : ''}`)
  }
  const top = (app: App | undefined) => Object.fromEntries(Object.entries(app ?? {}).filter(([key]) => !['components', 'resources', 'apiVersion', 'kind'].includes(key)))
  return before ? [...inside(after.name, top(before), top(after)), ...out] : out
}
