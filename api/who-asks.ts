// Who is calling Pave? A person with a pass of our sign-in, a program in one of our clusters, or pave-approval.
// This only says who. What they may do comes from the team files on main, never from here.
import { createHash } from 'node:crypto'
import { createLocalJWKSet, createRemoteJWKSet, decodeProtectedHeader, jwksCache, jwtVerify, type JSONWebKeySet, type JWTPayload } from 'jose'

export class NotSignedIn extends Error { readonly status = 401 }

export type Caller =
  | { kind: 'person', account: string, signedInAt: number }
  | { kind: 'program', cluster: string, namespace: string, name: string, pod?: string }     // pod: one task of an agent is one pod
  | { kind: 'approval' }

export type Settings = {
  issuer: string        // as it stands in a pass: http://login.pavedroads.localhost:7080/realms/pavedroads
  inside: string        // the same realm as this program reaches it: http://keycloak.sign-in.svc.cluster.local:8080/realms/pavedroads
  address: string       // our own address: http://api.pavedroads.localhost:7080
  clusters: Record<string, { issuer: string, keys: JSONWebKeySet['keys'] }>
  approval: JSONWebKeySet
}
export type Call = { method: string, path: string, body: Uint8Array | string }

const notHere = 'This pass does not count here. Type: pave login'
const hash = (data: Uint8Array | string) => createHash('sha256').update(data).digest('base64url')

export function whoAsks(settings: Settings) {
  const last: { jwks?: JSONWebKeySet } = {}
  const fresh = createRemoteJWKSet(new URL(`${settings.inside}/protocol/openid-connect/certs`), { cacheMaxAge: 300_000, [jwksCache]: last as any })
  // When the sign-in is down, the keys we saw last still count, so that a valid pass lasts until it ends.
  const signIn = async (head: any, token: any) => {
    try { return await fresh(head, token) } catch (error: any) {
      if (!last.jwks || error?.code === 'ERR_JWKS_NO_MATCHING_KEY') throw error
      return createLocalJWKSet(last.jwks)(head, token)
    }
  }
  const approval = createLocalJWKSet(settings.approval)
  const seen = new Map<string, number>()     // passes that the sign-in confirmed, until when we believe it
  const used = new Map<string, number>()     // calls of pave-approval, each one counts once

  // The pass itself is good for ten minutes. So we also ask the sign-in, at most every 30 seconds for each pass.
  async function stillIn(pass: string) {
    const id = hash(pass)
    if ((seen.get(id) ?? 0) > Date.now()) return
    let status = 0
    try {
      status = (await fetch(`${settings.inside}/protocol/openid-connect/userinfo`, { headers: { authorization: `Bearer ${pass}` }, signal: AbortSignal.timeout(3_000) })).status
    } catch { /* the sign-in is down: a pass that is still valid counts until it ends */ }
    if (status === 401 || status === 403) throw new NotSignedIn('Your sign-in has ended. Type: pave login')
    for (const [old, until] of seen) if (until < Date.now()) seen.delete(old)
    if (status === 200) seen.set(id, Date.now() + 30_000)
  }

  async function person(pass: string): Promise<Caller> {
    const { payload } = await jwtVerify(pass, signIn, { issuer: settings.issuer, audience: 'pave', algorithms: ['RS256'], requiredClaims: ['exp', 'preferred_username'] })
    // The paper that says who somebody is to the command also names "pave". Only typ tells it from a pass.
    if (payload.typ !== 'Bearer') throw new Error('this is not a pass')
    await stillIn(pass)
    return { kind: 'person', account: String(payload.preferred_username), signedInAt: Number(payload.auth_time ?? 0) }
  }

  async function program(pass: string, cluster: string): Promise<Caller> {
    const { issuer, keys } = settings.clusters[cluster]
    const { payload } = await jwtVerify(pass, createLocalJWKSet({ keys }), { issuer, audience: settings.address, algorithms: ['RS256'], requiredClaims: ['exp', 'sub'] })
    const [, , namespace, name] = /^(system):(serviceaccount):([^:]+):([^:]+)$/.exec(payload.sub!)?.slice(1) ?? []
    if (!name) throw new Error('not a program')
    return { kind: 'program', cluster, namespace, name, pod: (payload['kubernetes.io'] as any)?.pod?.name }
  }

  async function machine(pass: string, call: Call): Promise<Caller> {
    const { payload }: { payload: JWTPayload } = await jwtVerify(pass, approval, {
      issuer: 'pave-approval', audience: settings.address, typ: 'call+jwt', algorithms: ['EdDSA'], maxTokenAge: '60 seconds', clockTolerance: 5, requiredClaims: ['exp', 'jti'],
    })
    if (payload.call !== `${call.method} ${call.path}` || payload.body !== hash(call.body)) throw new Error('signed for another call')
    for (const [old, until] of used) if (until < Date.now()) used.delete(old)
    if (used.has(payload.jti!)) throw new Error('used already')
    used.set(payload.jti!, Date.now() + 120_000)
    return { kind: 'approval' }
  }

  return async (authorization: string | undefined, call: Call): Promise<Caller> => {
    const pass = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(authorization ?? '')?.[1]
    if (!pass) throw new NotSignedIn('Sign in first. Type: pave login')
    let head
    try { head = decodeProtectedHeader(pass) } catch { throw new NotSignedIn(notHere) }
    try {
      if (head.typ === 'call+jwt') return await machine(pass, call)
      // All clusters may name the same issuer. So the key says which cluster it is.
      const cluster = Object.keys(settings.clusters).find(name => settings.clusters[name].keys.some(key => key.kid === head.kid))
      return cluster ? await program(pass, cluster) : await person(pass)
    } catch (error: any) {
      if (error instanceof NotSignedIn) throw error
      // We never saw the keys of the sign-in, and it does not answer. That is our trouble, not theirs.
      if (error instanceof TypeError || ['ERR_JWKS_TIMEOUT', 'ERR_JOSE_GENERIC'].includes(error?.code)) throw Object.assign(new Error('The sign-in does not answer. It is not you'), { status: 503 })
      throw new NotSignedIn(notHere)
    }
  }
}
