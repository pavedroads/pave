import { Link } from '@backstage/core-components'
import type { Cost } from './answers'
import { usePave } from './ask'
import { teamPage, useApp } from './entity'
import { Answered, Big, Card, Cards, Figures, Line, Note, Quiet, Rows, Used } from './look'
import { plain, pounds, some, title } from './words'

const monthName = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))

export function CostTab() {
  const { app, part } = useApp()
  const asked = usePave<Cost>(`/v1/apps/${app}/cost`)
  return (
    <Answered asked={asked}>
      {answer => {
        const parts = answer.parts.filter(p => !part || p.name === part)
        return (
          <Cards>
            <Card title={part ? `Cost of ${app}` : 'Cost'} wide={4}>
              <Figures card={answer.bill} asOf={answer.asOf}>
                {bill => (
                  <>
                    <Big beside="a month">{pounds(bill.total)}</Big>
                    {bill.lines.map(line => <Line key={line.what} name={line.what}><b>{pounds(line.pounds)}</b></Line>)}
                    {bill.estimated && <Note>Worked out from our price list, and each figure rounded to whole pounds. No bill has come in to compare it with.</Note>}
                  </>
                )}
              </Figures>
            </Card>
            <Card title={part ? `What ${part} costs` : 'What costs how much'} wide={8}>
              {parts.length
                ? <Rows head={['Part', 'What it asks for', '>A month']} rows={parts.map(p => [<b>{p.name}</b>, p.what, pounds(p.pounds)])} />
                : <Quiet>Waits for its first day</Quiet>}
            </Card>
            <Card title="In each place" wide={4}>
              {answer.places.length
                ? answer.places.map(p => <Line key={p.environment} name={p.environment}><b>{pounds(p.pounds)}</b></Line>)
                : <Quiet>Waits for its first day</Quiet>}
              {answer.places.length > 1 && 'total' in answer.bill && answer.bill.total === answer.places[0]!.pounds && <Note>The figure above and the budget of the team count only {answer.places[0]!.environment}.</Note>}
            </Card>
            <Card title="Budget of the team" wide={4}>
              <Figures card={answer.budget} asOf={answer.asOf}>
                {budget => (
                  <>
                    <Used used={budget.used} limit={budget.limit} />
                    <Quiet><Link to={teamPage(budget.team)}>{title(budget.team)}</Link>, all apps together</Quiet>
                  </>
                )}
              </Figures>
            </Card>
            <Card title="Agents, this month" wide={4}>
              {answer.agents === undefined ? <Quiet>No figures yet</Quiet> : answer.agents.runs > 0
                ? <><Big>{pounds(answer.agents.pounds)}</Big><Quiet>{some(answer.agents.runs, 'run')}, {some(answer.agents.minutes, 'minute')}</Quiet></>
                : <Quiet>No agent worked on {app} this month</Quiet>}
            </Card>
            {answer.partners.length > 0 && (
              <Card title="Partners" wide={4}>
                {answer.partners.map(p => <Line key={p.name} name={title(plain(p.name))}><b>{pounds(p.pounds)}</b></Line>)}
                <Note>On top of the figure above. A partner sends its own bill.</Note>
              </Card>
            )}
            <Card title="Month by month" wide={answer.partners.length ? 8 : 12}>
              {answer.months.length
                ? <Rows head={['Month', '>Cost']} rows={answer.months.map(m => [monthName(m.month), pounds(m.pounds)])} />
                : <Quiet>Waits for the end of its first month</Quiet>}
              {answer.checked && <Note>{monthName(answer.checked.month)}: the bill was {Math.abs(answer.checked.billHigherBy)}% {answer.checked.billHigherBy < 0 ? 'lower' : 'higher'}.</Note>}
            </Card>
          </Cards>
        )
      }}
    </Answered>
  )
}
