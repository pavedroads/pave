import type { ReactNode } from 'react'
import { Progress } from '@backstage/core-components'
import type { App } from './answers'
import { usePave } from './ask'
import { useApp } from './entity'
import { No, Refused } from './look'

/** Logs of an app are for its team and who is on call. Everybody else reads that sentence and nothing more. */
export function LogsDoor({ children }: { children: ReactNode }) {
  const { app } = useApp()
  const { answer, refusal } = usePave<App>(`/v1/apps/${app}`)
  if (answer?.logs) return <No>{answer.logs.no}</No>
  if (refusal && refusal.status < 500) return <Refused refusal={refusal} />
  // While Pave is silent the logs stay open to those whom OpenRiti lets in: at night somebody needs them.
  return answer || refusal ? <>{children}</> : <Progress />
}
