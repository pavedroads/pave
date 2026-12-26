// What stays behind: a pull request of Pave whose record has ended, and one whose check stays red. Nobody has to find them by hand.
import { alarm } from './clock.ts'
import { close } from './changes.ts'
import type { Pave } from './pave.ts'

const OURS = ['platform-deployments', 'company-org', 'security-guardrails'], PAVE = 'pavedroads-pave[bot]'

export async function lookForLeft(pave: Pave): Promise<void> {
  for (const repository of OURS) {
    const open = (await pave.github.with(repository, { contents: 'write', pull_requests: 'write' }).news('/pulls?state=open&per_page=100')).data ?? []
    for (const pull of open) {
      const record = pull.user?.login === PAVE ? /^pave\/([A-Z]+-\d+)$/.exec(pull.head?.ref ?? '')?.[1] : undefined, row = record && await pave.records.row(record)
      if (row && row.state !== 'open') await close(pave.github, row.record, repository, `${row.record} has ended, and nothing waits for this any more`)
    }
  }
  // Written three times, and still red: that is no accident.
  const red = await pave.records.sql<{ record: string; keep: { number: number; repository: string; red: string } }[]>`
    select r.record, s.result->'keep' as keep from records r join steps s using (record) where r.state = 'open' and s.state in ('waiting', 'running') and s.result->'keep'->>'red' is not null`
  for (const { record, keep } of red) await alarm(pave, `A check on a change of Pave is red: pull request ${keep.number} in ${keep.repository}`, 'platform', { page: pave.page(record), lines: [`The check is called "${keep.red}". ${record} waits for it`] })
}
