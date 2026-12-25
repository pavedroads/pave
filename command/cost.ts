// What a change to app.yaml costs each month, counted as Pave counts it: the same lines of code, and the same list of prices.
import { cellOf, type AppFile } from '../api/cell.ts'
import { costOf } from '../api/costs.ts'
import type { App } from './app-file.ts'
import { pounds } from './say.ts'

const versions = Object.fromEntries(['api', 'web', 'worker', 'job', 'custom', 'database', 'files', 'topic'].map(type => [type, '1']))

/** Pounds a month in production. Nothing for a file that is not finished: pave app check says what is missing there. */
function monthly(app: App | undefined): number | undefined {
  if (!app) return 0
  try {
    const { total } = costOf(cellOf({ app: app as unknown as AppFile, environment: 'production', version: 'v1.0.0', image: '', record: '', versions }))
    return Number.isFinite(total) ? total : undefined
  } catch { return undefined }
}

export function costLine(before: App | undefined, after: App): string[] {
  const was = monthly(before), now = monthly(after)
  if (was === undefined || now === undefined || was === now) return []
  return [`About ${pounds(Math.abs(now - was))} a month${before ? now > was ? ' more' : ' less' : ''}, once it runs in production.`]
}
