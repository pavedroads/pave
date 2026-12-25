// Names and typed words: what clashes, what somebody may have meant, and what must never be written down.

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

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_\w{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+/, /\b(?:sk|pk|rk)_(?:live|test)_\w{8,}/i, /\bhv[sb]\.[\w-]{20,}/, /\bxox[abpr]-[\w-]{10,}/,
  /\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S{6,}/i, /\b(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*[A-Z])[A-Za-z0-9+/_-]{32,}={0,2}\b/,
]
/** GitHub calls everybody whose name follows an @, and what somebody types here can end in a request or a page there. */
export const calls = (text: string): boolean => /(^|[^\w.])@[a-z0-9]/i.test(text)

/** Does this text hold a secret, a card number or somebody's address? Then it is not written down at all. */
export function private_(text: string): 'a secret' | 'a card number' | 'data of a customer' | undefined {
  if (SECRETS.some(form => form.test(text))) return 'a secret'
  for (const [digits] of text.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) {
    const all = [...digits.replace(/\D/g, '')].map(Number).reverse(), sum = all.reduce((total, digit, i) => total + (i % 2 === 0 ? digit : digit * 2 > 9 ? digit * 2 - 9 : digit * 2), 0)
    if (sum % 10 === 0) return 'a card number'
  }
  if (/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}\b/.test(text) || /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(text) || /\b\d{2}-\d{2}-\d{2}\b.*\b\d{8}\b/.test(text)) return 'data of a customer'
  return undefined
}
