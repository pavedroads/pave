// Plays the sign-in, and makes the passes of people, of programs in our clusters and of pave-approval. All keys are made here, for one test.
import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto'
import { createServer } from 'node:http'
import type { Settings } from '../who-asks.ts'

const b64 = (data: unknown) => Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)).toString('base64url'), now = () => Math.floor(Date.now() / 1000)
function maker(kind: 'rsa' | 'ed25519', kid: string) {
  const { publicKey, privateKey } = (kind === 'rsa' ? generateKeyPairSync('rsa', { modulusLength: 2048 }) : generateKeyPairSync('ed25519')) as { publicKey: KeyObject; privateKey: KeyObject }, alg = kind === 'rsa' ? 'RS256' : 'EdDSA'
  return {
    jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg, use: 'sig' },
    paper: (claims: object, typ = 'JWT') => { const text = `${b64({ alg, kid, typ })}.${b64(claims)}`; return `${text}.${sign(kind === 'rsa' ? 'sha256' : null, Buffer.from(text), privateKey).toString('base64url')}` },
  }
}

export async function standInSignIn(base = 'pavedroads.localhost:7080') {
  const keys = { login: maker('rsa', 'login'), production: maker('rsa', 'production'), nonprod: maker('rsa', 'nonprod'), platform: maker('rsa', 'platform'), approval: maker('ed25519', 'pave-approval-calls') }, ended = new Set<string>(), inCluster = 'https://kubernetes.default.svc.cluster.local'
  const server = createServer((ask, answer) => {
    const say = (status: number, body: unknown = {}) => { answer.writeHead(status, { connection: 'close' }).end(JSON.stringify(body)) }
    if (ask.url!.endsWith('/certs')) return say(200, { keys: [keys.login.jwk] })
    if (ask.url!.endsWith('/userinfo')) return say(ended.has(ask.headers.authorization!) ? 401 : 200)
    say(404)
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`, issuer = `http://login.${base}/realms/pavedroads`, address = `http://api.${base}`
  const settings = { issuer, inside: `${url}/realms/pavedroads`, address, clusters: { production: { issuer: inCluster, keys: [keys.production.jwk] }, nonprod: { issuer: inCluster, keys: [keys.nonprod.jwk] }, platform: { issuer: inCluster, keys: [keys.platform.jwk] } }, approval: { keys: [keys.approval.jwk] } } as unknown as Settings
  return {
    url, settings,
    person: (name: string, minutesAgo = 0) => `Bearer ${keys.login.paper({ iss: issuer, aud: ['pave'], typ: 'Bearer', exp: now() + 600, iat: now(), auth_time: now() - minutesAgo * 60, preferred_username: name })}`,
    program: (cluster: 'production' | 'nonprod' | 'platform', name: string, namespace = 'openbao', pod = `${name}-0`) => `Bearer ${keys[cluster].paper({ iss: inCluster, aud: [address], exp: now() + 600, sub: `system:serviceaccount:${namespace}:${name}`, 'kubernetes.io': { pod: { name: pod } } })}`,
    approval: (method: string, path: string, body = '') => `Bearer ${keys.approval.paper({ iss: 'pave-approval', aud: address, iat: now(), exp: now() + 60, jti: randomUUID(), call: `${method} ${path}`, body: createHash('sha256').update(body).digest('base64url') }, 'call+jwt')}`,
    end: (pass: string) => { ended.add(pass) },
    close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()) }),
  }
}
