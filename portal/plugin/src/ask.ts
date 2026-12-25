// Asks Pave with the signed-in person's own pass, through the portal's proxy, which adds nothing of its own.
import { useCallback, useEffect, useState } from 'react'
import { discoveryApiRef, useApi } from '@backstage/core-plugin-api'
import { openRitiTokenApiRef } from '@openriti/backstage-plugin-react'
import type { Accepted, Refusal } from './answers'

export type Asked<Answer> = {
  /** The newest answer. It stays when a later ask fails. */
  answer?: Answer
  refusal?: Refusal & { status: number }
}

const silent = { status: 503, message: 'Pave does not answer. It is not you. What runs goes on running.' }
const signedOut = { status: 401, message: 'Your sign-in has ended.' }

// One person uses this page until they sign out, and that loads it anew.
const kept = new Map<string, Asked<unknown>>()

async function ask(url: string, pass: string | undefined, order?: { key: string; body: object }): Promise<Asked<unknown>> {
  if (!pass) return { refusal: signedOut }
  const headers = { accept: 'application/json', authorization: `Bearer ${pass}` }
  try {
    const response = await fetch(url, order
      ? { method: 'POST', headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': order.key }, body: JSON.stringify(order.body) }
      : { headers })
    const body = await response.json()
    if (response.ok) return { answer: body }
    if (typeof body?.message === 'string') return { refusal: { ...body, status: response.status } }
  } catch {
    // No answer, or one that is not from Pave.
  }
  return { refusal: silent }
}

export function usePave<Answer>(path: string): Asked<Answer> & { signIn: () => Promise<void> } {
  const passes = useApi(openRitiTokenApiRef)
  const discovery = useApi(discoveryApiRef)
  const [asked, setAsked] = useState<{ path: string; result: Asked<Answer> }>({ path, result: (kept.get(path) ?? {}) as Asked<Answer> })

  const look = useCallback(async () => {
    const [proxy, pass] = await Promise.all([
      discovery.getBaseUrl('proxy'),
      passes.getToken({ optional: true }).catch(() => undefined),
    ])
    const now = await ask(`${proxy}/pave${path}`, pass)
    // An old answer stays only while Pave is silent. After a no it goes.
    const before = now.refusal && now.refusal.status >= 500 ? kept.get(path)?.answer : undefined
    const result = { answer: before, ...now }
    kept.set(path, result)
    return result as Asked<Answer>
  }, [discovery, passes, path])

  useEffect(() => {
    let here = true
    const again = () => look().then(result => { if (here) setAsked({ path, result }) })
    again()
    // Nobody asks for a page that lies behind another one. Whoever comes back to it reads what is true now, and not the figures of an hour ago.
    const seen = () => { if (document.visibilityState === 'visible') again() }
    const every = setInterval(seen, 60_000)
    document.addEventListener('visibilitychange', seen)
    return () => { here = false; clearInterval(every); document.removeEventListener('visibilitychange', seen) }
  }, [look, path])

  const signIn = useCallback(async () => {
    await passes.signIn()
    setAsked({ path, result: await look() })
  }, [look, passes, path])

  return { ...(asked.path === path ? asked.result : ((kept.get(path) ?? {}) as Asked<Answer>)), signIn }
}

/** Sends a message that was put aside once more, or drops it. The same key for the same button: pressing twice does it once. */
export function useMessage(message: string) {
  const passes = useApi(openRitiTokenApiRef)
  const discovery = useApi(discoveryApiRef)
  const [key] = useState(() => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''))
  return useCallback(async (what: 'again' | 'drop', body: object = {}) => {
    const [proxy, pass] = await Promise.all([
      discovery.getBaseUrl('proxy'),
      passes.getToken({ optional: true }).catch(() => undefined),
    ])
    return await ask(`${proxy}/pave-messages/${encodeURIComponent(message)}/${what}`, pass, { key: `${key}-${what}`, body }) as Asked<Accepted>
  }, [discovery, key, message, passes])
}
