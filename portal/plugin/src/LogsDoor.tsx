import type { ReactNode } from 'react'
import { Progress } from '@backstage/core-components'
import type { App } from './answers'
import { usePave } from './ask'
import { useApp } from './entity'
import { No, Refused } from './look'

/** Logs, metrics and traces of an app are for its team and who is on call. Everybody else reads that sentence and nothing more. */
export function LogsDoor({ what = 'Logs', children }: { what?: 'Logs' | 'Metrics' | 'Traces'; children: ReactNode }) {
  const { app } = useApp()
  const { answer, refusal } = usePave<App>(`/v1/apps/${app}`)
  if (answer?.logs) return <No>{answer.logs.no.replace(/^Logs\b/, what)}</No>
  // An app that Pave does not know can still run, put there by hand. OpenRiti's own rights decide about it.
  if (refusal && refusal.status < 500 && refusal.status !== 404) return <Refused refusal={refusal} />
  // While Pave is silent the logs stay open to those whom OpenRiti lets in: at night somebody needs them.
  return answer || refusal ? <>{children}</> : <Progress />
}
