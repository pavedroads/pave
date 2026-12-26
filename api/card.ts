// A card in the Inbox of a team: an issue in one of its repositories, which its board takes in by itself (`company-org/boards`). One for each thing to do, never a second one.
// Boards and issues are public, so nothing private stands in a card. It leads to the run record, which only the team and Security can read.
import type { Pave } from './pave.ts'
import type { Handler } from './steps.ts'

export type Card = { key: string; team: string; repository: string; title: string; text: string[] }

/** The same key gives the same card, however often somebody asks, and also after the card was closed. `more` stands in the record only. */
export async function card(pave: Pave, { key, team, repository, title, text }: Card, more: Record<string, unknown> = {}): Promise<{ record: string; joined: boolean }> {
  const made = await pave.records.begin({ ask: 'card', team, person: 'pave', reason: title, what: { card: key, ...more }, caller: 'card', key, steps: [{ name: 'card', input: { repository, title, text } }] })
  if (!made.joined) void pave.steps.go(made.record)
  return made
}

export function cardSteps(pave: Pave): Record<string, Handler> {
  return {
    card: async job => {
      const { repository, title, text } = job.input, last = `Run record: ${job.record}`, repo = pave.github.with(repository, { issues: 'write' })
      const had = ((await repo.get('/issues?state=all&per_page=100') ?? []) as any[]).find(one => String(one.body).split('\n').includes(last))
      const made = had ?? await repo.post('/issues', { title, body: [...text, '', last].join('\n') })
      job.say('pave', 'card-written', { repository: await repo.called(), issue: made.number })
      return { done: { issue: made.number } }
    },
  }
}
