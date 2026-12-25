// Everything about our agents that the program takes in: the switch, the tasks, and what wakes an agent.
import { switchRoutes, switchSteps } from './agents.ts'
import type { Pave } from './pave.ts'
import type { Handler } from './steps.ts'
import { taskRoutes, taskSteps } from './tasks.ts'

export { wakeAgents } from './wakes.ts'
export const agentRoutes = [...switchRoutes, ...taskRoutes]
export const agentSteps = (pave: Pave): Record<string, Handler> => ({ ...switchSteps(pave), ...taskSteps(pave) })
