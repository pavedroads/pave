// A wiki changed: the site of the handbook is built again, because the wikis are pages of it. The ask ends when the new pages are online.
import type { Take } from './news.ts'
import type { Pave } from './pave.ts'
import { End, type Handler } from './steps.ts'

export const takeSite = (pave: Pave): Take => async (_, from) => {
  const { repository, commit, run, team, person } = from
  const { record } = await pave.records.begin({ ask: 'site', team, person, what: { repository, commit, run }, caller: 'github', key: String(run), steps: ['site', 'site-online'].map(name => ({ name })) })
  void pave.steps.go(record)
  return record
}

export function siteSteps(pave: Pave): Record<string, Handler> {
  /** The builds that began after this ask. Every one of them has the change in it. */
  const builds = async (record: string): Promise<any[]> => {
    const [asked] = await pave.records.entries(record), { data } = await pave.github.with('company-handbook', { contents: 'write', actions: 'read' }).news('/actions/workflows/site.yml/runs?per_page=30')
    return ((data?.workflow_runs ?? []) as any[]).filter(run => run.head_branch === 'main' && Date.parse(run.created_at) >= Date.parse(asked!.at))
  }
  return {
    /** Somebody else's build may have begun meanwhile, or ours, when Pave died right after it asked. Then one is enough. */
    site: async job => {
      if ((await builds(job.record)).length === 0) await pave.github.with('company-handbook', { contents: 'write', actions: 'read' }).post('/dispatches', { event_type: 'site', client_payload: { startedBy: 'pave', record: job.record } })
      return { done: {} }
    },
    'site-online': async job => {
      const all = await builds(job.record), good = all.find(run => run.conclusion === 'success'), since: number = job.kept?.since ?? Date.now()
      if (good) { job.say('pave', 'online', { run: good.html_url }); return { done: {} } }
      if (Date.now() - since > 60 * 60_000) throw new End('failed', 'The site was not built within an hour, so it stays as it was', { ...(all[0] ? { run: all[0].html_url } : {}) })
      return { wait: 20, for: 'the build of the site', keep: { since } }
    },
  }
}
