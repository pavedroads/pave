import Typography from '@material-ui/core/Typography'
import type { Security } from './answers'
import { usePave } from './ask'
import { useApp } from './entity'
import { Answered, Big, Card, Cards, Code, Figures, Health, Line, Note, Quiet, RecordLink, Rows } from './look'
import { date, lastDay, moment, shortMoment } from './words'

export function SecurityTab() {
  const { app } = useApp()
  const asked = usePave<Security>(`/v1/apps/${app}/security`)
  return (
    <Answered asked={asked}>
      {answer => (
        <Cards>
          <Card title="Porthos says" wide={4}>
            <Figures card={answer.porthos} asOf={answer.asOf}>
              {p => (
                <>
                  <Big beside={p.version}>{p.ready ? 'Ready' : 'Not ready'}</Big>
                  <Typography>Looked at {moment(p.looked, answer.asOf)}.</Typography>
                  {p.until && <Quiet>This counts for a release until {shortMoment(p.until, answer.asOf)}.</Quiet>}
                </>
              )}
            </Figures>
          </Card>
          <Card title="To mend" wide={8}>
            <Figures card={answer.findings} asOf={answer.asOf}>
              {({ list }) => list.length === 0 ? <Quiet>Nothing is open.</Quiet> : list.map(f => (
                <div key={f.rule + f.what} style={{ marginBottom: 16 }}>
                  <Typography><b>{f.rule}: {f.what}</b></Typography>
                  <Typography>{lastDay(f.lastDay)} Who mends it: {f.owner}.</Typography>
                  {f.fix && <Typography>Fix: {f.fix}</Typography>}
                  {f.ask && <Typography>Ask: <Code>{f.ask}</Code></Typography>}
                </div>
              ))}
            </Figures>
          </Card>
          {answer.exceptions.length > 0 && (
            <Card title="Exceptions">
              <Rows
                head={['Rule', 'Why', 'What protects us until then', 'Ends', 'Run record']}
                rows={answer.exceptions.map(e => [e.rule, e.reason, e.protects, date(e.ends), <RecordLink record={e.record} />])}
              />
            </Card>
          )}
          <Card title="The ten rules">
            <Figures card={answer.rules} asOf={answer.asOf}>
              {({ list }) => (
                <>
                  <div style={{ columns: '360px 2', columnGap: 64 }}>{list.map(r => (
                    <Line key={r.rule} mark={<Health healthy={r.answer === 'passed' ? true : r.answer === 'open' ? false : undefined} />} name={<><Code>{r.rule}</Code> {r.says}</>}>
                      <Quiet>{r.answer === 'exception' ? 'has an exception' : r.answer === 'open' ? 'to mend' : 'passed'}</Quiet>
                    </Line>
                  ))}</div>
                  <Note>Porthos, our scanner, looks at all that runs, every day at 06:00. Only a person of Security can agree to an exception.</Note>
                </>
              )}
            </Figures>
          </Card>
        </Cards>
      )}
    </Answered>
  )
}
