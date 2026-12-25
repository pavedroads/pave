// The address of an app that never changes: /apps/refunds. It leads to its page in OpenRiti's catalogue.
// OpenRiti knows an app only once it runs somewhere. Until then this page shows what Pave knows, and goes over by itself.
import { useEffect, useState } from 'react'
import { Content, Header, Page as Frame, Progress } from '@backstage/core-components'
import { useApi } from '@backstage/core-plugin-api'
import { catalogApiRef } from '@backstage/plugin-catalog-react'
import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { AppAnswer } from './AppOverview'
import { runningPage } from './entity'

export const AppDoors = () => (
  <Routes>
    <Route path="/" element={<Navigate replace to="/" />} />
    <Route path="/:app/*" element={<AppDoor />} />
  </Routes>
)

function AppDoor() {
  const { app = '', '*': tab = '' } = useParams()
  const catalog = useApi(catalogApiRef)
  const [runs, setRuns] = useState<boolean>()
  useEffect(() => {
    let here = true
    const look = () => catalog.getEntityByRef({ kind: 'system', namespace: 'pavedroads', name: app }).then(found => { if (here) setRuns(Boolean(found)) }, () => { if (here) setRuns(false) })
    look()
    const every = setInterval(look, 15_000)
    return () => { here = false; clearInterval(every) }
  }, [app, catalog])
  if (runs === undefined) return <Progress />
  if (runs) return <Navigate replace to={runningPage(app, tab)} />
  return (
    <Frame themeId="home">
      <Header title={app} subtitle="It runs nowhere yet. Deploy, Logs, Metrics and Traces come with its first version" />
      <Content><AppAnswer app={app} early /></Content>
    </Frame>
  )
}
