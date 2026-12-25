import type { ReactNode } from 'react'
import { Link } from '@backstage/core-components'
import type { Reason, Why } from './answers'
import { usePave } from './ask'
import { useApp } from './entity'
import { Answered, Card, Cards, Code, Facts, Note, Quiet, RecordLink } from './look'
import { askedBy, date, isTime, pounds, some } from './words'

export function WhyTab() {
  const { app, part } = useApp()
  const asked = usePave<Why>(`/v1/records?about=${app}`)
  return (
    <Answered asked={asked}>
      {answer => {
        const parts = answer.parts.filter(p => !part || p.name === part)
        return (
          <>
            <Cards>
              {parts.length === 0 && <Card title={part ?? app}><Quiet>Waits for its first run record</Quiet></Card>}
              {parts.map(p => <Card key={p.name} title={p.name} wide={parts.length > 1 ? 6 : 12}><Facts list={story(p)} /></Card>)}
            </Cards>
            <Note>The same answer in a terminal: <Code>pave why {part ? `${app}/${part}` : app}</Code></Note>
          </>
        )
      }}
    </Answered>
  )
}

const story = (p: Reason) => [
  ['What', `${p.what}${p.since ? `, since ${date(p.since)}` : ''}`],
  p.why && ['Why', p.why],
  ['Asked', [p.asked.by, isTime(p.asked.at) && date(p.asked.at), p.asked.with && `with ${p.asked.with}`].filter(Boolean).join(', ')],
  p.agreed && ['Agreed', <>{p.agreed.by}{p.agreed.change && <>, {p.agreed.link ? <Link to={p.agreed.link}>{p.agreed.change}</Link> : p.agreed.change}</>}</>],
  ['Live', p.live ? [p.live.version, askedBy(p.live)].filter(Boolean).join(', ') : 'not yet'],
  p.rules && ['Rules', `${p.rules.passed} passed, ${some(p.rules.exceptions, 'exception')}`],
  p.cost !== undefined && ['Cost', `${pounds(p.cost)} a month`],
  p.backup && ['Backup', `every ${p.backup.every}, ${p.backup.tested ? `last restore test ${date(p.backup.tested)}` : 'no restore test yet'}`],
  p.used && ['Still used', p.used],
  ['Run records', p.records.length === 0 ? 'none' : p.records.map((record, n) => <span key={record}>{n > 0 && (n === p.records.length - 1 ? ' and ' : ', ')}<RecordLink record={record} /></span>)],
].filter(row => !!row) as [string, ReactNode][]
