import { Content, Header, Link, Page as Frame } from '@backstage/core-components'
import Button from '@material-ui/core/Button'
import TextField from '@material-ui/core/TextField'
import Typography from '@material-ui/core/Typography'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Route, Routes, useNavigate, useParams } from 'react-router-dom'
import type { RunRecord, Somebody } from './answers'
import { usePave } from './ask'
import { appPage } from './entity'
import { Answered, Big, Card, Cards, Facts, Note, Quiet, RecordLink, Rows } from './look'
import { isOurs, moment, person, program, silence, title, waiting } from './words'

export const RecordPages = () => (
  <Routes>
    <Route path="/" element={<WhichRecord />} />
    <Route path="/:record" element={<RecordPage />} />
  </Routes>
)

/** The address without a number. */
function WhichRecord() {
  const go = useNavigate()
  const [number, setNumber] = useState('')
  const record = number.trim().toUpperCase()
  const right = /^(R|P|E|INC)-\d+$/.test(record)
  const open = (event: FormEvent) => { event.preventDefault(); if (right) go(`/records/${record}`) }
  return (
    <Frame themeId="home">
      <Header title="Run records" subtitle="Each ask has a number, and its whole story stands under it" />
      <Content>
        <Cards>
          <Card title="Which one?" wide={6}>
            <form onSubmit={open} style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <TextField label="Number" placeholder="R-1077" value={number} onChange={event => setNumber(event.target.value)} variant="outlined" size="small" />
              <Button type="submit" color="primary" variant="outlined" disabled={!right}>Open</Button>
            </form>
            <Note>Pave says the number whenever you ask for something. All numbers of an app stand on its page, under Why.</Note>
          </Card>
        </Cards>
      </Content>
    </Frame>
  )
}

/** One ask and its whole story. Commands, letters and comments on GitHub lead here. */
function RecordPage() {
  const { record = '' } = useParams()
  const asked = usePave<RunRecord>(`/v1/records/${encodeURIComponent(record)}`)
  const about = asked.answer && [title(asked.answer.ask), asked.answer.app ?? asked.answer.team].filter(Boolean).join(': ')
  return (
    <Frame themeId="home">
      <Header title={record} subtitle={about} />
      <Content>
        <Answered asked={asked}>{answer => <Story answer={answer} now={new Date().toISOString()} />}</Answered>
      </Content>
    </Frame>
  )
}

function Story({ answer, now }: { answer: RunRecord; now: string }) {
  const somebody = (s: Somebody) => [person(s.person), s.agent && `through ${title(s.agent)}`, s.note, s.at && moment(s.at, now)].filter(Boolean).join(', ')
  const people = (list: Somebody[]) => list.length > 0 && list.map(s => <div key={s.person}>{somebody(s)}</div>)
  // Only while it waits for a yes. An app that waits for its first build has nobody to press anything.
  const yes = /\byes\b/.test(answer.waitsFor ?? '') ? answer.yes ?? (answer.page?.includes('/requests/') ? answer.page : undefined) : undefined
  const facts: [string, ReactNode][] = [
    ['Asked', somebody(answer.asked)],
    ['Why', answer.reason !== answer.incident && answer.reason],
    ['Wrote it', people(answer.wrote)],
    ['Read it', people(answer.read)],
    ['Agreed', people(answer.agreed)],
    ['Incident', answer.incident && answer.incident !== answer.record && <RecordLink record={answer.incident} />],
    ['App', answer.app && !isOurs(answer.app) && <Link to={appPage(answer.app)}>{answer.app}</Link>],
    ['About', answer.app && isOurs(answer.app) && answer.app],
  ]
  return (
    <>
      <Cards>
        <Card title="Where it stands" wide={5}>
          <Big>{title(answer.state)}</Big>
          {answer.ended && <Typography>{moment(answer.ended, now)}</Typography>}
          {answer.waitsFor && (
            <Typography>
              {waiting(answer.waitsFor, answer.since && moment(answer.since, now))}
              {answer.usually && !silence(answer.waitsFor) && <Quiet>This usually takes {answer.usually}.</Quiet>}
            </Typography>
          )}
          {yes && <Button color="primary" variant="outlined" size="small" href={yes} style={{ marginTop: 8 }}>Open the page for the yes</Button>}
          {answer.address && <Typography><Link to={answer.address}>{answer.address}</Link></Typography>}
        </Card>
        <Card title="Who and why" wide={7}><Facts list={facts.filter(([, fact]) => fact)} /></Card>
        <Card title="What happened">
          <Rows
            head={['When', 'Who', 'What']}
            rows={answer.entries.map(e => [
              moment(e.at, now),
              program(e.who) ?? person(e.who),
              <>
                {e.data?.says ?? [title(e.what), e.data?.version].filter(Boolean).join(' ')}
                {e.data?.changes?.map(c => <Quiet key={c.what}>{c.what}: {c.from ?? 'new'} to {c.to ?? 'gone'}</Quiet>)}
              </>,
            ])}
          />
        </Card>
      </Cards>
      <Note>A line here is never changed. A copy of each is kept outside. All times are London time.</Note>
    </>
  )
}
