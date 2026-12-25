// Orders of pave-approval for the sign-in: whom it puts out, and whom it lets in again. Pave only carries them. It can't write one, because only pave-approval can sign it.
import { alarm, fineAgain } from './clock.ts'
import { Silent } from './github.ts'
import type { Pave } from './pave.ts'

/** How an order went. `waits`: it is on its way. `nobody`: the sign-in has no account with this name. `refused`: the sign-in does not take this paper, because it is too old or has the wrong signature. */
export type Went = { state: 'waits' | 'done' | 'nobody' | 'refused'; at?: string }

/** Brings each paper that still waits, one after the other, in the order in which they came: an "in" that passes the "out" before it would leave somebody shut out.
 *  What fails is tried again, until the sign-in says that it is done or that the time of the paper is over. How long that is stands in the paper, and nowhere here. */
export async function carry(pave: Pave): Promise<void> {
  const next = () => pave.records.sql.begin(async sql => {
    // One of us carries, and whoever comes meanwhile does not queue up behind a slow sign-in: the loop goes on.
    const [turn] = await sql<{ mine: boolean }[]>`select pg_try_advisory_xact_lock(5048) as mine`
    if (!turn!.mine) return false
    const [paper] = await sql<{ source: string; mark: string }[]>`select source, mark from seen where source like 'paper:%' and mark <> '' order by at limit 1 for update`
    if (!paper) return false
    const state = await bring(pave, paper.mark)
    if (state === 'waits') throw new Silent('The sign-in does not take an order')
    if (state !== 'done') pave.log({ level: 'error', paper: paper.source, text: `The sign-in did not do an order of pave-approval: ${state}` })
    await sql`update seen set mark = '' where source = ${paper.source}`
    await sql`insert into seen (source, mark, at) values (${paper.source.replace('paper:', 'went:')}, ${state}, ${new Date(Date.now())}) on conflict (source) do nothing`
    return true
  })
  while (await next());
}

async function bring(pave: Pave, paper: string): Promise<Went['state']> {
  try {
    const answer = await fetch(`${pave.settings.people}/v1/orders`, { method: 'POST', body: paper, signal: AbortSignal.timeout(5_000) }), said = await answer.json().catch(() => ({})) as { error?: string }
    if (answer.status === 200 || answer.status === 409) return 'done'                            // 409: it was done before, and the answer got lost
    if (answer.status === 404) return said.error ? 'nobody' : 'waits'                            // without a word it is somebody else who answers there
    return answer.status >= 500 ? 'waits' : 'refused'
  } catch { return 'waits' }
}

/** What pave-approval shows to whoever gave the order. */
export async function went(pave: Pave, id: string): Promise<Went> {
  const [end] = await pave.records.sql<{ mark: Went['state']; at: Date }[]>`select mark, at from seen where source = ${`went:${id}`}`
  return end ? { state: end.mark, at: end.at.toISOString() } : { state: 'waits' }
}

const LATE = 'The sign-in does not take an order of Security'
/** Somebody who has to go can still sign in after a minute. Whoever gave the order may have closed the page, so Platform is called, at any hour. It ends by itself when nothing waits any more.
 *  The call is public. Who it is, and the line that closes their sign-in by hand, stand on the page of pave-approval. */
export async function tellLate(pave: Pave): Promise<void> {
  const [late] = await pave.records.sql`select 1 from seen where source like 'paper:%' and mark <> '' and at < ${new Date(Date.now() - 60_000)} limit 1`
  if (!late) return fineAgain(pave, LATE)
  await alarm(pave, LATE, 'platform', { soon: true, page: `${pave.address('approve')}/hurry`, lines: ['Somebody whom Security has put out may still sign in. Do not wait for the order, close their sign-in by hand', 'The page below says who, under "Stopped now", and names the line for the machine of the clusters'] })
}
