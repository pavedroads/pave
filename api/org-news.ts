// What the programs of `company-org` saw and strangers may not read: who was in a team without a line, and every board as it was last night.
// It leaves their run locked for Pave (`programs/news.ts` there). The private key lies in a Secret of this cluster and in nobody's hands.
import { createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, hkdfSync, type KeyObject } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { card } from './card.ts'
import { alarm } from './clock.ts'
import type { Take } from './news.ts'
import type { Bucket } from './outside.ts'
import type { Pave } from './pave.ts'
import { unzip } from './unzip.ts'

/** X25519, HKDF-SHA-256 with the fresh public key as salt, AES-256-GCM. The bound text says what it is, so a copy never passes for news. */
export function unlock(locked: string, key: KeyObject, bound: 'company-org/news' | 'company-org/copy'): any {
  const bytes = Buffer.from(locked, 'base64url'), fresh = bytes.subarray(0, 32), publicKey = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'X25519', x: fresh.toString('base64url') } })
  const secret = Buffer.from(hkdfSync('sha256', diffieHellman({ privateKey: key, publicKey }), fresh, bound, 32))
  const open = createDecipheriv('aes-256-gcm', secret, bytes.subarray(32, 44), { authTagLength: 16 }).setAAD(Buffer.from(bound)).setAuthTag(bytes.subarray(-16))
  return JSON.parse(open.update(bytes.subarray(44, -16), undefined, 'utf8') + open.final('utf8'))
}

/** The key as `platform-clusters` hands it over: a Secret that is made there. */
export const keyIn = (path = process.env.NEWS_KEY ?? '/etc/pave-news/key'): KeyObject | undefined => { try { return createPrivateKey(readFileSync(path)) } catch { return undefined } }

/** What Pave cannot open is no reason to stop: Platform hears of it once, and everything else goes on. */
async function opened(pave: Pave, locked: string, key: KeyObject | undefined, bound: 'company-org/news' | 'company-org/copy'): Promise<any> {
  try { return key && unlock(locked, key, bound) } catch { return undefined } finally { if (!key) pave.log({ level: 'warn', text: 'there is no key here to open what company-org locked' }) }
}
const cannot = (pave: Pave, page?: string) => alarm(pave, 'Pave cannot open what company-org locked for it. The key in this cluster and company-org/settings/pave.pub have to be one pair', 'platform', { page })

/** Security reads it in the run record. The card is public, so it says only that there is something to read. */
export const takeNews = (pave: Pave, key = keyIn()): Take => async (asked, from) => {
  const news: { from: string; at: string; details: string[] } | undefined = await opened(pave, asked.sealed!, key, 'company-org/news')
  if (!news?.details?.length) { await cannot(pave, `https://github.com/pavedroads/company-org/actions/runs/${from.run}`); return undefined }
  const { from: file, at, details } = news, many = details.length === 1 ? 'one thing' : `${details.length} things`
  return (await card(pave, {
    key: `news of company-org, run ${from.run}`, team: 'security', repository: 'company-org', title: `${file} saw ${many} that only Security may read`,
    text: [`Security reads it in the run record: \`pave why\` with the number below. Nothing of it stands here, because this page is public.`],
  }, { file, at, details })).record
}

/** The copy of our boards from each night goes to where the records go: one object for each day, and nobody can change it there. Gives the names of the new ones. */
const kept = new Set<string>()
export async function keepBoards(pave: Pave, bucket: Pick<Bucket, 'add' | 'read'>, key = keyIn()): Promise<string[]> {
  const repo = pave.github.with('company-org', { actions: 'read' }), { data } = await repo.news('/actions/artifacts?name=boards&per_page=30'), all = ((data?.artifacts ?? []) as any[]).filter(one => one.name === 'boards' && !one.expired), fresh: string[] = []
  for (const one of all) {
    const name = `boards/${one.created_at.slice(0, 10)}.json`
    if (kept.has(name)) continue
    if (await bucket.read(name) === undefined) {
      const run = await repo.get(`/actions/runs/${one.workflow_run?.id}`)
      if (run?.head_branch !== 'main' || run.event === 'pull_request' || run.head_repository?.id !== run.repository?.id || !String(run.path).startsWith('.github/workflows/people.yml')) continue       // anybody can lock something for Pave
      const packed = await repo.bytes(`/actions/artifacts/${one.id}/zip`), boards = await opened(pave, (packed && unzip(packed).get('boards.locked')?.toString('utf8')) ?? '', key, 'company-org/copy')
      if (!boards) { await cannot(pave, run.html_url); return fresh }
      await bucket.add(name, JSON.stringify(boards))                       // opened first: a copy that nobody can open is none
      fresh.push(name)
    }
    kept.add(name)
  }
  const last = all.map(one => Date.parse(one.created_at)).sort((a, b) => b - a)[0]
  if (last && Date.now() - last > 36 * 3600_000) await alarm(pave, 'There is no copy of the boards from last night', 'platform', { page: 'https://github.com/pavedroads/company-org/actions/workflows/people.yml' })
  return fresh
}
