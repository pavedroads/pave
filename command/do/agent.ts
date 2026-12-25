// Agents: which there are, and the one button that stops them.
import type { Input, Output } from '../commands.ts'
import { yours } from '../ends.ts'
import { get } from '../pave.ts'
import { bold, columns, yellow } from '../say.ts'
import { remember } from '../seen.ts'
import { asked } from './app.ts'

/** level: the most that it may do alone, 0 to 3. paused: the run record that stopped it. */
type Agent = { name: string, team: string, purpose: string, level?: number, counts?: boolean, why?: string, paused?: string }

export async function list(): Promise<Output> {
  const said = await get<{ agents: Agent[] }>('/v1/agents')
  remember('agents', said.agents.map(a => a.name))
  return { body: said, lines: said.agents.length ? columns(said.agents.map(a => [bold(a.name), a.team, a.purpose, a.paused ? `${yellow(`paused, ${a.paused}`)}${a.why ? `. ${a.why}` : ''}` : a.counts === false ? a.why ?? '' : a.level === undefined ? '' : `level ${a.level}`])) : ['No team has an agent yet.'] }
}

const button = (verb: 'pause' | 'resume', done: string) => async (input: Input): Promise<Output> => {
  const agent = input.args.agent
  if (!agent) throw yours('Which agent?', `For example: pave agent ${verb} upkeep. Or all of them: pave agent ${verb} all`)
  return asked(input, `/v1/agents/${agent}/${verb}`, { reason: input.flags.reason, ...(input.flags.serious ? { serious: true } : {}) }, { again: 'pave agent list', done: () => [agent === 'all' ? `Every agent ${done}` : `${agent} ${done}`] })
}
export const pause = button('pause', 'has stopped. What it began stays as it is.')
export const resume = button('resume', 'goes on.')
