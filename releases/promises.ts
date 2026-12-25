// What each app promises, as figures for Prometheus. The alarms of `platform-clusters` compare the calls with it, so a promise stands in one file only: app.yaml.
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { seconds } from '../cells/cells.ts'
import type { Wish } from '../cells/cells.ts'

/** One line for each promise. What an app does not promise has no line, and the alarm then takes what fits the kind of component and the tier. */
export function promisesOf(wishes: Wish[]): string {
  const lines = (figure: string, what: string, value: (promise: { availability?: string; within?: string }) => number | undefined) => [
    `# HELP ${figure} ${what}`, `# TYPE ${figure} gauge`,
    ...wishes.flatMap(({ app, project, environment, promises }) => Object.entries(promises ?? {}).flatMap(([name, promise]) => {
      const number = value(promise)
      return number === undefined ? [] : [`${figure}{app="${app}",component="${project}-${name}",environment="${environment}"} ${number}`]
    }))
  ]
  return [
    ...lines('pave_goal_seconds', 'Within how many seconds an answer, a message or a run should end.', ({ within }) => (within ? seconds(within) : undefined)),
    ...lines('pave_goal_availability', 'Which share of the calls should end well.', ({ availability }) => (availability ? Number((parseFloat(availability) / 100).toFixed(6)) : undefined))
  ].join('\n') + '\n'
}

/** Prometheus fetches them here. Nobody else has to, and nothing else is answered. */
export const showPromises = (port: number, wishes: () => Wish[], host?: string): Server => createServer((request, reply) => {
  if (request.url !== '/metrics') return reply.writeHead(404).end()
  reply.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' }).end(promisesOf(wishes()))
}).listen(port, host)
