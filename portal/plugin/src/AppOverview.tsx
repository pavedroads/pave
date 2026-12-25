import { Link } from '@backstage/core-components'
import Chip from '@material-ui/core/Chip'
import Grid from '@material-ui/core/Grid'
import Typography from '@material-ui/core/Typography'
import { Fragment } from 'react'
import type { App } from './answers'
import { usePave } from './ask'
import { CallsChart } from './CallsChart'
import { appPage, partPage, teamPage, useApp } from './entity'
import { Answered, Big, Card, Cards, Code, Figures, GoalMeter, Health, Line, Note, Quiet, RecordLink, Rows } from './look'
import { about, askedBy, clock, count, day, large, moment, plain, pounds, sentence, some, takenBack, title, waiting, waits, wellIn } from './words'

export const AppOverview = () => <AppAnswer app={useApp().app} />

/** `early`: it runs nowhere yet, so its parts and its other tabs have no page. */
export function AppAnswer({ app, early = false }: { app: string; early?: boolean }) {
  const asked = usePave<App>(`/v1/apps/${encodeURIComponent(app)}`)
  return <Answered asked={asked}>{answer => <Overview answer={answer} early={early} />}</Answered>
}

function Overview({ answer, early }: { answer: App; early: boolean }) {
  const { asOf, name } = answer
  return (
    <>
      <Typography style={{ marginBottom: 16 }}>
        {answer.purpose}
        <Chip component="a" clickable size="small" label={title(answer.team)} href={teamPage(answer.team)} style={{ margin: '0 0 0 12px' }} />
        {answer.tier && <Chip size="small" label={answer.tier} style={{ margin: '0 0 0 8px' }} />}
      </Typography>
      {early && <Typography style={{ marginBottom: 16 }}>It runs nowhere yet. Deploy, Logs, Metrics and Traces come with its first version, at this address.</Typography>}
      <Cards>
        {answer.open && answer.open.length > 0 && (
          <Card title="Under way">
            {answer.open.map(o => (
              <Typography key={o.record}>
                <b>{about(o.ask)}</b>{waiting(o.waitsFor || 'its next step', o.since && moment(o.since, asOf))}{o.usually && ` This usually takes ${o.usually}.`} Run record <RecordLink record={o.record} />.
              </Typography>
            ))}
          </Card>
        )}
        <Card title="Runs now" wide={4}>
          <Figures card={answer.runs} asOf={asOf}>
            {({ places }) => places.map(place => (
              <Fragment key={`${place.environment} ${place.version}`}>
                <Line mark={<Health healthy={wellIn(place)} />} name={<b>{place.environment}</b>}>
                  {place.version ? <Code>{place.version}{place.commit && ` ${place.commit}`}{place.share !== undefined && place.share < 100 && ` ${place.share}%`}</Code> : <Quiet>waits for {place.waitsFor ?? 'a version'}</Quiet>}
                </Line>
                {place.version && place.waitsFor && !place.says && <Quiet>{sentence(waits(place.waitsFor))}</Quiet>}
                {place.says && <Quiet>{sentence(large(place.says))}</Quiet>}
              </Fragment>
            ))}
          </Figures>
        </Card>
        <Card title={`Does it keep its promise? ${'days' in answer.promise ? `The last ${answer.promise.days} days` : ''}`} wide={8}>
          <Figures card={answer.promise} asOf={asOf}>
            {({ goals }) => (
              <Grid container spacing={4}>
                {goals.map(goal => <Grid item xs={12} sm={6} key={goal.what}><GoalMeter goal={goal} /></Grid>)}
              </Grid>
            )}
          </Figures>
        </Card>
        <Card title="Calls a minute, last 24 hours" wide={5}>
          <Figures card={answer.calls} asOf={asOf} silentWords>
            {calls => <CallsChart calls={calls} asOf={asOf} />}
          </Figures>
        </Card>
        <Card title="Made of" wide={4}>
          {answer.parts.length === 0 && <Quiet>Waits for its first part</Quiet>}
          {answer.parts.map(part => (
            <Line
              key={part.name}
              mark={<Health healthy={part.healthy} />}
              name={part.copies === undefined || early ? <b>{part.name}</b> : <Link to={partPage(name, part.name)}><b>{part.name}</b></Link>}
            >
              <Quiet>{part.paused ? <>stopped, <RecordLink record={part.paused} /></> : part.copies === undefined ? <>{[part.type, part.size].filter(Boolean).join(', ')}{part.copied && <br />}{part.copied && ('at' in part.copied ? `last whole copy: ${moment(part.copied.at, asOf)}` : `waits for ${part.copied.waitsFor}`)}</> : part.copies === 1 ? '1 copy' : `${part.copies} copies`}</Quiet>
            </Line>
          ))}
        </Card>
        <Card title="Cost" wide={3}>
          <Figures card={answer.cost} asOf={asOf}>
            {bill => (
              <>
                <Big beside="a month">{pounds(bill.total)}</Big>
                {bill.lines.map(line => <Line key={line.what} name={line.what}><b>{pounds(line.pounds)}</b></Line>)}
              </>
            )}
          </Figures>
        </Card>
        {answer.partners.length > 0 && (
          <Card title="Partners, last 24 hours">
            <Rows
              head={['Partner', '>Calls', '>Failed', '>Cost a month']}
              rows={answer.partners.map(p => [
                title(plain(p.name)),
                p.calls === undefined ? <Quiet>not counted yet</Quiet> : count(p.calls),
                p.failed !== undefined && count(p.failed),
                p.cost !== undefined && pounds(p.cost),
              ])}
            />
          </Card>
        )}
        <Card title="Last change" wide={4}>
          <Figures card={answer.lastChange} asOf={asOf}>
            {change => (
              <Typography>
                <b>{change.version ?? 'Made'}</b>, {change.back ? takenBack(change.back, asOf) : [`${day(change.at, asOf)}.`, large(askedBy(change))].join(' ')}
                {!change.back && <Quiet>Run record <RecordLink record={change.record} /></Quiet>}
              </Typography>
            )}
          </Figures>
        </Card>
        <Card title="Porthos says" wide={3}>
          <Figures card={answer.porthos} asOf={asOf}>
            {({ ready, looked, open }) => (
              <>
                <Typography><b>{ready ? 'Ready.' : 'Not ready.'}</b> Looked at {moment(looked, asOf)}</Typography>
                {!!open && <Note><Link to={appPage(name, 'security')}>{some(open, 'thing')} to mend</Link></Note>}
              </>
            )}
          </Figures>
        </Card>
        <Card title="Go to" wide={5}>
          <Typography>
            {(['board', 'wiki', 'runbook', 'code'] as const).filter(to => answer.links[to]).map(to => <span key={to}><Link to={answer.links[to]!}>{to === 'runbook' ? 'when it fails' : to}</Link> · </span>)}
            <Link to={`/map?app=${name}`}>who calls it</Link>{!early && <> · <Link to={appPage(name, 'why')}>why does this exist?</Link></>}
          </Typography>
        </Card>
      </Cards>
      <Note>Asked Pave at {clock(asOf)}. All times are London time.</Note>
    </>
  )
}
