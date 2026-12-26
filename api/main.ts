// Pave's API. Everything it needs to know comes from its settings, and no key lies on its disk: the key service signs for it.
import { readFileSync } from 'node:fs'
import { keyService } from './github.ts'
import { passFrom } from './logs.ts'
import { Maps } from './maps.ts'
import { proofChecker } from './proofs.ts'
import { start } from './program.ts'
import { Registry } from './registry.ts'

const { env } = process, need = (name: string): string => env[name] || (() => { console.error(`The setting ${name} is missing`); process.exit(3) })()
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8')), folder = env.SETTINGS ?? '/etc/pave'

/** The pod shows its own token to the key service, and gets a pass for ten minutes that may sign and do nothing else. */
function pass(address: string): () => Promise<string> {
  let kept = { word: '', until: 0 }
  return async () => {
    if (kept.until > Date.now()) return kept.word
    const jwt = readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/token', 'utf8'), answer = await fetch(`${address}/v1/auth/kubernetes/login`, { method: 'POST', body: JSON.stringify({ role: 'sign-pave', jwt }), signal: AbortSignal.timeout(5_000) })
    if (!answer.ok) throw Object.assign(new Error('Our key service does not let Pave in'), { status: 503 })
    const { auth } = await answer.json() as { auth: { client_token: string; lease_duration: number } }
    kept = { word: auth.client_token, until: Date.now() + (auth.lease_duration - 60) * 1000 }
    return kept.word
  }
}

const base = env.BASE ?? 'pavedroads.localhost:7080', keys = need('KEY_SERVICE'), realm = `realms/${env.REALM ?? 'pavedroads'}`
const program = await start({
  settings: { base, handbook: env.HANDBOOK ?? 'https://pavedroads.github.io/company-handbook', images: 'ghcr.io/pavedroads', people: env.PEOPLE ?? 'http://people.sign-in.svc:8080', doors: JSON.parse(env.DOORS ?? '{}') },
  database: need('DATABASE_URL'), github: { app: 6385407, sign: keyService(keys, 'pave', pass(keys)) },
  maps: new Maps(), registry: new Registry('https://ghcr.io'),
  proofs: proofChecker({ trust: new URL('./trusted_root.json', import.meta.url).pathname }),
  signIn: { issuer: `http://login.${base}/${realm}`, inside: `${need('SIGN_IN')}/${realm}`, address: `http://api.${base}`, clusters: json(`${folder}/clusters.json`), approval: json(`${folder}/approval.json`) },
  port: Number(env.PORT ?? 8080), figures: env.FIGURES,
  ...(env.OBSERVER ? { lines: { url: env.OBSERVER, pass: passFrom(`${need('SIGN_IN')}/${realm}`, env.OBSERVER_PASS ?? '/var/run/secrets/sign-in/token') } } : {}),
  ...(env.OUTSIDE_URL ? { outside: { url: env.OUTSIDE_URL, bucket: env.OUTSIDE_BUCKET ?? 'records', key: need('OUTSIDE_KEY'), secret: need('OUTSIDE_SECRET') } } : {}),
})
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void program.stop().then(() => process.exit(0)))
