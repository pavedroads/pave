import Grid from '@material-ui/core/Grid'
import Typography from '@material-ui/core/Typography'
import type { Objectives } from './answers'
import { usePave } from './ask'
import { useApp } from './entity'
import { Answered, Card, Cards, Figures, GoalMeter, NewRow, Note, Quiet, RecordLink, Rows } from './look'
import { moment, since } from './words'

export function ObjectivesTab() {
  const { app, part } = useApp()
  const asked = usePave<Objectives>(`/v1/apps/${app}/objectives`)
  return (
    <Answered asked={asked}>
      {answer => {
        const parts = answer.parts.filter(p => !part || p.name === part)
        return (
          <Cards>
            {parts.map(p => (
              <Card key={p.name} title={`${p.name}, the last ${answer.days} days`} wide={parts.length > 1 ? 6 : 12}>
                <Figures card={p.goals} asOf={answer.asOf}>
                  {({ goals }) => goals.length === 0 ? <Quiet>No goal in app.yaml yet.</Quiet> : <Grid container spacing={4}>{goals.map(goal => <Grid item xs={12} sm={goals.length > 1 ? 6 : 12} key={goal.what}><GoalMeter goal={goal} /></Grid>)}</Grid>}
                </Figures>
                <Note>A person is called when {p.calledWhen}.</Note>
              </Card>
            ))}
            <NewRow />
            <Card title="On call now" wide={4}>
              <Figures card={answer.onCall} asOf={answer.asOf}>
                {({ name, until }) => <Typography><b>{name}</b>{until && `, until ${moment(until, answer.asOf)}`}</Typography>}
              </Figures>
              <Note>In development and staging nobody is called.</Note>
            </Card>
            <Card title={`Alarms, the last ${answer.days} days`} wide={8}>
              {answer.alarms.length
                ? <Rows head={['When', 'What', 'Incident', 'Lasted']} rows={answer.alarms.map(a => [moment(a.at, answer.asOf), a.what, <RecordLink record={a.incident} />, a.over ? since(a.at, a.over) : 'still open'])} />
                : <Quiet>None. Nobody was called.</Quiet>}
            </Card>
          </Cards>
        )
      }}
    </Answered>
  )
}
