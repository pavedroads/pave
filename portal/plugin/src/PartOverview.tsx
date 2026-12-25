import { Link } from '@backstage/core-components'
import Grid from '@material-ui/core/Grid'
import Typography from '@material-ui/core/Typography'
import type { App } from './answers'
import { usePave } from './ask'
import { appPage, useApp } from './entity'
import { Answered, Big, Card, Cards, Code, Figures, GoalMeter, Health, Line, Note, Quiet } from './look'
import { clock, moment, pounds, wellIn } from './words'

const kinds: Record<string, string> = {
  api: 'Answers calls',
  web: 'A page for people',
  worker: 'Works on messages, one after the other',
  job: 'Runs at its time, and ends',
}

/** One part of an app: what it is, where it runs, and its goals. The answer is the one of the whole app. */
export function PartOverview() {
  const { app, part } = useApp()
  const asked = usePave<App>(`/v1/apps/${app}`)
  return (
    <Answered asked={asked}>
      {answer => {
        const mine = answer.parts.find(p => p.name === part)
        return (
          <>
            <Typography style={{ marginBottom: 16 }}>
              {mine ? `${kinds[mine.type] ?? mine.type}. ` : ''}A part of <Link to={appPage(app)}>{app}</Link>{answer.purpose && `: ${answer.purpose.charAt(0).toLowerCase()}${answer.purpose.slice(1)}`}.
            </Typography>
            <Cards>
              <Card title="Runs now" wide={4}>
                <Figures card={answer.runs} asOf={answer.asOf}>
                  {({ places }) => places.map(place => (
                    <Line key={`${place.environment} ${place.version}`} mark={<Health healthy={wellIn(place)} />} name={<b>{place.environment}</b>}>
                      {place.version ? <Code>{place.version}</Code> : <Quiet>waits for {place.waitsFor ?? 'a version'}</Quiet>}
                    </Line>
                  ))}
                </Figures>
              </Card>
              <Card title="In production" wide={4}>
                <Figures card={answer.runs} asOf={answer.asOf}>
                  {({ places }) => mine?.copies === undefined || !places.some(place => place.environment === 'production' && place.version)
                    ? <Quiet>Waits for the first release</Quiet>
                    : <Big beside={mine.size ? `of size ${mine.size}` : undefined}>{mine.copies} {mine.copies === 1 ? 'copy' : 'copies'}</Big>}
                </Figures>
              </Card>
              <Card title="Cost" wide={4}>
                {mine?.cost === undefined ? <Quiet>Waits for its first day</Quiet> : <Big beside="a month">{pounds(mine.cost)}</Big>}
              </Card>
              <Card title="Does it keep its promise?" wide={8}>
                {mine?.goals?.length
                  ? <Grid container spacing={4}>{mine.goals.map(goal => <Grid item xs={12} sm={6} key={goal.what}><GoalMeter goal={goal} /></Grid>)}</Grid>
                  : <Quiet>No figures yet</Quiet>}
              </Card>
              <Card title="Porthos says" wide={4}>
                <Figures card={answer.porthos} asOf={answer.asOf}>
                  {({ ready, looked }) => <Typography><b>{ready ? 'Ready.' : 'Not ready.'}</b> Looked at {moment(looked, answer.asOf)}</Typography>}
                </Figures>
              </Card>
            </Cards>
            <Note>Asked Pave at {clock(answer.asOf)}. All times are London time.</Note>
          </>
        )
      }}
    </Answered>
  )
}
