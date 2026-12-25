import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { whoAsks } from '../who-asks.ts'

const b = (d: any) => Buffer.from(typeof d === 'string' ? d : JSON.stringify(d)).toString('base64url')
function maker(kind: 'rsa' | 'ed25519', kid: string) {
  const { publicKey, privateKey } = kind === 'rsa' ? generateKeyPairSync('rsa', { modulusLength: 2048 }) : (generateKeyPairSync as any)('ed25519')
  const alg = kind === 'rsa' ? 'RS256' : 'EdDSA'
  return {
    privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg, use: 'sig' },
    paper: (claims: any, typ = 'JWT') => { const p = `${b({ alg, kid, typ })}.${b(claims)}`; return `${p}.${sign(kind === 'rsa' ? 'sha256' : null, Buffer.from(p), privateKey).toString('base64url')}` },
  }
}
const now = () => Math.floor(Date.now() / 1000)
const api = 'http://api.pavedroads.localhost:7080', cluster = 'https://kubernetes.default.svc.cluster.local'

async function scene(t: any) {
  const signIn = maker('rsa', 'keycloak'), prod = maker('rsa', 'production'), appr = maker('ed25519', 'pave-approval-calls')
  let ended = false, asked = 0
  const server = createServer(async (q, a) => {
    const end = (c: number, s: any = {}) => a.writeHead(c, { connection: 'close' }).end(JSON.stringify(s))
    if (q.url!.endsWith('/certs')) return end(200, { keys: [signIn.jwk] })
    if (q.url!.endsWith('/userinfo')) { asked++; return end(ended ? 401 : 200) }
    end(404)
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${(server.address() as any).port}`, issuer = 'http://login.pavedroads.localhost:7080/realms/pavedroads'
  const check = whoAsks({ issuer, inside: `${base}/realms/pavedroads`, address: api, clusters: { production: { issuer: cluster, keys: [prod.jwk] } }, approval: { keys: [appr.jwk] } } as any)
  const pass = (more = {}) => signIn.paper({ iss: issuer, aud: ['openriti', 'pave'], typ: 'Bearer', exp: now() + 600, iat: now(), auth_time: now(), preferred_username: 'leila-haddad', ...more })
  const get = { method: 'GET', path: '/v1/me', body: '' }
  return { base, check, pass, get, prod, appr, asked: () => asked, end: () => { ended = true }, stop: () => { server.close(); server.closeAllConnections() } }
}

test('a person', async t => {
  const s = await scene(t)
  const pass = `Bearer ${s.pass()}`
  assert.deepEqual({ ...(await s.check(pass, s.get)), signedInAt: 0 }, { kind: 'person', account: 'leila-haddad', signedInAt: 0 })
  await s.check(pass, s.get)
  assert.equal(s.asked(), 1, 'the sign-in is asked once in 30 seconds')
  for (const wrong of [{ typ: 'ID' }, { aud: 'openriti' }, { exp: now() - 1 }, { iss: 'http://elsewhere' }]) await assert.rejects(s.check(`Bearer ${s.pass(wrong)}`, s.get), { status: 401 }, JSON.stringify(wrong))
  await assert.rejects(s.check(undefined, s.get), { status: 401 })
  s.end()
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 31_000 })
  await assert.rejects(s.check(pass, s.get), /ended/)
})

test('a program in a cluster is known by the key, not by its word', async t => {
  const s = await scene(t)
  const claims = { iss: cluster, aud: [api], exp: now() + 600, sub: 'system:serviceaccount:release-control:release-controller', 'kubernetes.io': { pod: { name: 'release-controller-0' } } }
  assert.deepEqual(await s.check(`Bearer ${s.prod.paper(claims)}`, s.get), { kind: 'program', cluster: 'production', namespace: 'release-control', name: 'release-controller', pod: 'release-controller-0' })
  await assert.rejects(s.check(`Bearer ${s.prod.paper({ ...claims, aud: ['https://kubernetes.default.svc.cluster.local'] })}`, s.get), { status: 401 })
  await assert.rejects(s.check(`Bearer ${maker('rsa', 'unknown').paper(claims)}`, s.get), { status: 401 })
  await assert.rejects(s.check(`Bearer ${maker('rsa', 'production').paper(claims)}`, s.get), { status: 401 })
})

test('pave-approval: signed for this call, once', async t => {
  const s = await scene(t), body = '{"yes":true}', call = { method: 'POST', path: '/v1/requests/7/yes', body }
  const pass = (typ = 'call+jwt', more = {}) => `Bearer ${s.appr.paper({ iss: 'pave-approval', aud: api, iat: now(), exp: now() + 60, jti: randomUUID(), call: 'POST /v1/requests/7/yes', body: createHash('sha256').update(body).digest('base64url'), ...more }, typ)}`
  const one = pass()
  assert.deepEqual(await s.check(one, call), { kind: 'approval' })
  await assert.rejects(s.check(one, call), { status: 401 }, 'twice')
  await assert.rejects(s.check(pass(), { ...call, body: '{"yes":false}' }), { status: 401 }, 'another body')
  await assert.rejects(s.check(pass(), { ...call, path: '/v1/requests/8/yes' }), { status: 401 }, 'another request')
  await assert.rejects(s.check(pass('order+jwt'), call), { status: 401 }, 'another kind of paper')
  await assert.rejects(s.check(pass('call+jwt', { iat: now() - 600, exp: now() + 600 }), call), { status: 401 }, 'too old')
})

test('the sign-in is down: a valid pass still counts, and nobody is told that it is their fault', async t => {
  const s = await scene(t), one = `Bearer ${s.pass()}`, other = `Bearer ${s.pass({ preferred_username: 'marta-nowak' })}`
  await assert.rejects(s.check('Bearer a.b.c', s.get), { status: 401 })
  await s.check(one, s.get)
  s.stop()
  assert.equal((await s.check(other, s.get) as any).account, 'marta-nowak')
  const s2 = await scene(t); s2.stop()
  await assert.rejects(s2.check(`Bearer ${s2.pass()}`, s2.get), { status: 503 })
})
