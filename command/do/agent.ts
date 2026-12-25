// Agents: which there are, and the one button that stops them.
import type { Input, Output } from '../commands.ts'
import { yours } from '../ends.ts'
import { get } from '../pave.ts'
import { bold, columns, yellow } from '../say.ts'
import { remember } from '../seen.ts'
import { asked } from './app.ts'

type Agent = { name: string, team?: string, owner?: string, purpose: string, level?: number, paused?: boolean }

export async function list(): Promise<Output> {
  const said = await get<{ agents: Agent[] }>('/v1/agents')
  remember('agents', said.agents.map(a => a.name))
  return { body: said, lines: said.agents.length ? columns(said.agents.map(a => [bold(a.name), a.team ?? a.owner ?? '', a.purpose, a.paused ? yellow('paused') : ''])) : ['No team has an agent yet.'] }
}

const button = (verb: 'pause' | 'resume', done: string) => async (input: Input): Promise<Output> => {
  const agent = input.args.agent
  if (!agent) throw yours('Which agent?', `For example: pave agent ${verb} upkeep`)
  return asked(input, `/v1/agents/${agent}/${verb}`, { reason: input.flags.reason }, { again: 'pave agent list', done: () => [`${agent} ${done}`] })
}
export const pause = button('pause', 'has stopped. What it began stays as it is.')
export const resume = button('resume', 'goes on.')
