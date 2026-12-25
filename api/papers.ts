// Orders of pave-approval for the sign-in: whom it puts out, and whom it lets in again. Pave only carries them. It can't write one, because only pave-approval can sign it.
import { Silent } from './github.ts'
import type { Pave } from './pave.ts'

/** Brings each paper that still waits. A paper counts for five minutes, so nothing old comes true later. */
export async function carry(pave: Pave): Promise<void> {
  // Whoever carries a paper holds its row, so nobody else brings the same one in this moment.
  const next = () => pave.records.sql.begin(async sql => {
    const [paper] = await sql<{ source: string; mark: string }[]>`select source, mark from seen where source like 'paper:%' and mark <> '' order by at limit 1 for update skip locked`
    if (!paper) return false
    const status = await fetch(`${pave.settings.people}/v1/orders`, { method: 'POST', body: paper.mark, signal: AbortSignal.timeout(5_000) }).then(answer => answer.status, () => 503)
    if (status >= 500) throw new Silent('The sign-in does not take an order')
    if (status !== 200 && status !== 409) pave.log({ level: 'error', paper: paper.source, text: `The sign-in refused an order of pave-approval: ${status}` })
    await sql`update seen set mark = '' where source = ${paper.source}`
    return true
  })
  while (await next());
}
