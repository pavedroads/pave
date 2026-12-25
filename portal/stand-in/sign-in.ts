// A stand-in for the sign-in (Keycloak): the page asks who you are, and nobody needs a password.
// The passes look like the real ones and are really signed, with a key made fresh at each start.
import { createHash, createSign, createVerify, generateKeyPairSync, randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { people } from './people.ts'

const realm = '/realms/pavedroads'
const minutes = 4
const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
const kid = createHash('sha256').update(key.publicKey.export({ type: 'spki', format: 'der' })).digest('hex').slice(0, 16)
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

const codes = new Map<string, { account: string, client: string }>()
const sessions = new Map<string, { account: string, client: string, since: number }>()

export type Pass = { preferred_username: string, name?: string, groups?: string[], azp: string, aud: string[], exp: number }

export function signIn(issuer: string) {
  const sign = (claims: object) => {
    const text = `${part({ alg: 'RS256', typ: 'JWT', kid })}.${part(claims)}`
    return `${text}.${createSign('RSA-SHA256').update(text).sign(key.privateKey, 'base64url')}`
  }

  // The pass of a person names OpenRiti and Pave. The pass of the portal itself names only OpenRiti.
  const passFor = (account: string, client: string, since: number, life = minutes * 60) => {
    const now = Math.floor(Date.now() / 1000)
    const person = people[account]
    const who = person
      ? { preferred_username: account, name: person.name, groups: ['everyone', person.team, `${person.team}-${person.role}`], aud: ['openriti', 'pave'] }
      : { preferred_username: `service-account-${client}`, client_id: client, aud: ['openriti'] }
    return sign({ iss: issuer, sub: account, typ: 'Bearer', azp: client, iat: now, exp: now + life, auth_time: since, jti: randomUUID(), ...who })
  }

  const answer = (account: string, client: string, since: number, session: string) => ({
    access_token: passFor(account, client, since),
    id_token: passFor(account, client, since),
    refresh_token: session,
    token_type: 'Bearer',
    expires_in: minutes * 60,
    scope: 'openid profile',
  })

  function check(pass: string): Pass | undefined {
    const [head, body, signature] = pass.split('.')
    if (!signature || !createVerify('RSA-SHA256').update(`${head}.${body}`).verify(key.publicKey, signature, 'base64url')) return undefined
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString())
    return claims.exp * 1000 > Date.now() ? claims : undefined
  }

  async function handle(request: IncomingMessage, response: ServerResponse, url: URL, body: string) {
    const json = (status: number, value: object) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)) }
    const at = url.pathname.replace(realm, '')

    if (at === '/.well-known/openid-configuration') {
      return json(200, {
        issuer,
        authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
        token_endpoint: `${issuer}/protocol/openid-connect/token`,
        userinfo_endpoint: `${issuer}/protocol/openid-connect/userinfo`,
        jwks_uri: `${issuer}/protocol/openid-connect/certs`,
      })
    }
    if (at === '/protocol/openid-connect/certs') return json(200, { keys: [{ ...key.publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' }] })

    if (at === '/protocol/openid-connect/auth') {
      const back = new URL(url.searchParams.get('redirect_uri')!)
      const account = url.searchParams.get('who')
      if (account && people[account]) {
        const code = randomUUID()
        codes.set(code, { account, client: url.searchParams.get('client_id')! })
        back.searchParams.set('code', code)
        back.searchParams.set('state', url.searchParams.get('state') ?? '')
        response.writeHead(302, { location: back.href })
        return response.end()
      }
      const lines = Object.entries(people).map(([name, person]) => {
        const link = new URL(url)
        link.searchParams.set('who', name)
        return `<li><a href="${link.pathname}${link.search.replaceAll('&', '&amp;')}">${person.name}</a>, ${person.role} in ${person.team}</li>`
      })
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return response.end(`<!doctype html><title>Who are you?</title><h1>Who are you?</h1><p>A stand-in for the sign-in. All of them are invented.</p><ul>${lines.join('')}</ul>`)
    }

    if (at === '/protocol/openid-connect/token') {
      const form = new URLSearchParams(body)
      const [basic = ''] = Buffer.from((request.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString().split(':')
      const client = form.get('client_id') ?? basic
      const now = Math.floor(Date.now() / 1000)
      if (form.get('grant_type') === 'client_credentials') return json(200, { access_token: passFor(client, client, now), token_type: 'Bearer', expires_in: minutes * 60 })
      if (form.get('grant_type') === 'authorization_code') {
        const known = codes.get(form.get('code') ?? '')
        codes.delete(form.get('code') ?? '')
        if (!known) return json(400, { error: 'invalid_grant' })
        const session = randomUUID()
        sessions.set(session, { ...known, since: now })
        return json(200, answer(known.account, known.client, now, session))
      }
      const session = form.get('refresh_token') ?? ''
      const known = sessions.get(session)
      return known ? json(200, answer(known.account, known.client, known.since, session)) : json(400, { error: 'invalid_grant' })
    }
    return json(404, { error: 'not here' })
  }

  return { handle, check, passFor }
}
