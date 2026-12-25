// The program outside (`approval/outside.ts` in `security-guardrails`) opens an issue for every alarm, also while Pave is off. Here each one gets its number and its record.
import type { Pave } from './pave.ts'
import type { Handler } from './steps.ts'

const OUTSIDE = 'pavedroads-pave-approval[bot]', PAVE = 'pavedroads-pave[bot]', NUMBER = /^Run record: (INC-\d+)$/m
type Issue = { number: number; title: string; body: string | null; state: 'open' | 'closed'; created_at: string; closed_at: string | null; html_url: string; user?: { login: string }; pull_request?: object }
export type Alarm = { at: string; what: string; incident: string; over?: string; page: string }

/** The alarms of one repository, the newest first. Whoever has no number yet gets one now: the same issue always gets the same. */
export async function alarmsOf(pave: Pave, repository: string, team: string): Promise<Alarm[]> {
  const { data } = await pave.github.with(repository, { issues: 'read' }).news('/issues?labels=alarm&state=all&per_page=30') as { data: Issue[] | undefined }
  // Anybody may write an issue. Only these two ring.
  const ours = (data ?? []).filter(one => !one.pull_request && (one.user?.login === OUTSIDE || (one.user?.login === PAVE && NUMBER.test(one.body ?? ''))))
  const all = await Promise.all(ours.map(async one => {
    const what = one.title.replace(/^Alarm: /, ''), app = (await pave.org()).owned.has(repository) && repository !== 'platform-clusters' ? repository : undefined, about = { repository, issue: one.number }
    const incident = NUMBER.exec(one.body ?? '')?.[1] ?? (await pave.records.begin({
      prefix: 'INC', ask: 'alarm', app, team, person: 'pave-approval', what: { text: what, ...about, since: one.created_at }, caller: 'pave-approval', key: `alarm ${repository}#${one.number}`,
      steps: [{ name: 'alarm-number', input: about }, { name: 'alarm-closed', input: about }],
    })).record
    return { at: one.created_at, what, incident, ...(one.state === 'closed' && one.closed_at ? { over: one.closed_at } : {}), page: one.html_url }
  }))
  return all.sort((a, b) => (a.at < b.at ? 1 : -1))
}

/** The same, from our own records: every alarm has one a minute after it rang. So the page can tell them while GitHub is silent. */
export async function alarmsKept(pave: Pave, app: string): Promise<Omit<Alarm, 'page'>[]> {
  const rows = await pave.records.sql<{ record: string; state: string; ended_at: Date | null; data: { text: string; since: string } }[]>`select r.record, r.state, r.ended_at, e.data from records r join entries e on e.record = r.record and e.n = 1 where r.ask = 'alarm' and r.app = ${app} and e.data ? 'since' order by e.data->>'since' desc limit 30`
  return rows.map(({ record, state, ended_at, data }) => ({ at: data.since, what: data.text, incident: record, ...(state === 'open' ? {} : { over: ended_at!.toISOString() }) }))
}

/** Every minute: an alarm that rang while Pave was off gets its number as soon as Pave is back. */
export async function numberAlarms(pave: Pave): Promise<void> {
  for (const [repository, { team, retired }] of (await pave.org()).owned) if (!retired) await alarmsOf(pave, repository, team).catch(error => pave.log({ level: 'warn', repository, text: error.message }))
}

export function alarmNumberSteps(pave: Pave): Record<string, Handler> {
  const issues = (repository: string) => pave.github.with(repository, { issues: 'write' })
  return {
    /** Whoever reads the issue finds the record. A changed text sends no second message to anybody. */
    'alarm-number': async job => {
      const { repository, issue } = job.input, line = `Run record: ${job.record}`, one = await issues(repository).get(`/issues/${issue}`) as Issue | undefined, body = one?.body ?? '', mark = body.indexOf('<!-- ')
      if (one && !body.includes(line)) await issues(repository).patch(`/issues/${issue}`, { body: mark < 0 ? `${body}\n\n${line}` : `${body.slice(0, mark)}${line}\n\n${body.slice(mark)}` })
      return { done: {} }
    },
    'alarm-closed': async job => {
      const one = await issues(job.input.repository).get(`/issues/${job.input.issue}`) as Issue | undefined
      return one?.state === 'open' ? { wait: 60, for: 'the end of the alarm' } : { done: { at: one?.closed_at } }
    },
  }
}
