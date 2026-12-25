// Names and typed words: what clashes, what somebody may have meant, and what must never be written down.
import { tooMuchIn } from '@pavedroads/specs'

/** OpenRiti joins app and component with a hyphen, so `pay` with a component `outs-api` and `pay-outs` with `api` would be one name. */
export function reservedIn(name: string, others: string[]): string | undefined {
  return others.find(other => other !== name && (name.startsWith(`${other}-`) || other.startsWith(`${name}-`)) && !name.startsWith('practice-') && !other.startsWith('practice-') && !name.startsWith('team-') && !other.startsWith('team-'))
}

/** The word that is closest, if one is close. */
export function meant(word: string, words: string[]): string | undefined {
  const parts = (text: string) => new Set(text.toLowerCase().split(/[-_]/)), far = (a: string, b: string): number => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((next, _, j) => { next.push(j === 0 ? i : Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))); return next }, [])
    return row[b.length]!
  }
  const near = words.map(other => ({ other, far: far(word.toLowerCase(), other.toLowerCase()), same: [...parts(word)].every(part => parts(other).has(part)) }))
  return near.filter(one => one.same || one.far <= Math.max(2, word.length / 4)).sort((a, b) => Number(b.same) - Number(a.same) || a.far - b.far)[0]?.other
}

/** GitHub calls everybody whose name follows an @, and what somebody types here can end in a request or a page there. */
export const calls = (text: string): boolean => /(^|[^\w.])@[a-z0-9]/i.test(text)

/** Keys whose form the contract's own look at a text does not know. */
const KEYS = [/\b(?:sk|pk|rk)_(?:live|test)_\w{8,}/i, /\bhv[sb]\.[\w-]{20,}/, /\b(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*[A-Z])[A-Za-z0-9+/_-]{32,}={0,2}\b/]
/** What looks private is written down nowhere, because a record is kept for years. The answer says what it looks like, and never repeats it. */
export const tooPrivate = (text: string): string | undefined => tooMuchIn(text) ?? (KEYS.some(form => form.test(text)) ? 'This looks like a key, and a run record is kept for years. Nothing was written. Say it without.' : undefined)
