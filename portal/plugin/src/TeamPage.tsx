import { Content, Header, Link, Page as Frame } from '@backstage/core-components'
import Button from '@material-ui/core/Button'
import Typography from '@material-ui/core/Typography'
import { Route, Routes, useParams } from 'react-router-dom'
import type { Apps, Team } from './answers'
import { Aside } from './Aside'
import { usePave } from './ask'
import { appPage, teamPage } from './entity'
import { Answered, Card, Cards, Code, Figures, Line, Marked, Note, Quiet, RecordLink, Rows, Used } from './look'
import { clock, date, isOurs, large, moment, plain, pounds, sentence, title, waits, whoSays } from './words'

export const TeamPages = () => (
  <Routes>
    <Route path="/" element={<AllTeams />} />
    <Route path="/:team" element={<OneTeam />} />
  </Routes>
)

function AllTeams() {
  const asked = usePave<Apps>('/v1/apps')
  return (
    <Frame themeId="home">
      <Header title="Teams" subtitle="Who owns which app" />
      <Content>
        <Answered asked={asked}>
          {answer => (
            <Cards>
              <Card title={`${answer.teams.length} teams`}>
                <Rows
                  head={['Team', 'What it does', 'Its lead', 'Its apps']}
                  rows={answer.teams.map(team => {
                    const apps = answer.apps.filter(a => a.team === team.name)
                    return [
                      <Link to={teamPage(team.name)}><b>{title(team.name)}</b></Link>, team.purpose, team.lead,
                      apps.length ? apps.map((a, n) => <span key={a.name}>{n > 0 && ', '}<Link to={appPage(a.name)}>{a.name}</Link></span>) : 'none',
                    ]
                  })}
                />
              </Card>
            </Cards>
          )}
        </Answered>
      </Content>
    </Frame>
  )
}

const kinds = { alarm: 'Low alarms', 'put-aside': 'Messages put aside', update: 'Updates that wait', finding: 'Findings with a last day', merged: 'Merged by itself' }

function OneTeam() {
  const { team = '' } = useParams()
  const asked = usePave<Team>(`/v1/teams/${team}`)
  return (
    <Frame themeId="home">
      <Header title={title(team)} subtitle={asked.answer?.purpose} />
      <Content>
        <Answered asked={asked}>{answer => <Overview answer={answer} />}</Answered>
      </Content>
    </Frame>
  )
}

function Overview({ answer }: { answer: Team }) {
  const { asOf } = answer
  return (
    <>
      <Cards>
        <Card title="Waits for a yes" wide={7}>
          <Figures card={answer.waits} asOf={asOf}>
            {({ list }) => (list.length === 0 ? <Quiet>Nothing waits.</Quiet> : (
              <>
                {list.map(w => (
                  <div key={w.record} style={{ marginBottom: 12 }}>
                    <Typography><b>{w.what}</b> waits for {whoSays(w.who)}, since {moment(w.since, asOf)}. Run record <RecordLink record={w.record} />.</Typography>
                    <Button color="primary" variant="outlined" size="small" href={w.yes} style={{ marginTop: 8 }}>Open the page for the yes</Button>
                  </div>
                ))}
              </>
            ))}
          </Figures>
        </Card>
        <Card title="Budget" wide={5}>
          <Figures card={answer.budget} asOf={asOf}>{budget => <Used used={budget.used} limit={budget.limit} />}</Figures>
        </Card>
        <Card title="Apps" wide={7}>
          {answer.apps.length
            ? (
              <Rows
                head={['App', 'In production', 'Its promise', '>A month']}
                rows={answer.apps.map(a => [
                  <Link to={appPage(a.name)}><b>{a.name}</b></Link>,
                  a.version
                    ? (
                      <>
                        <Marked healthy={a.healthy}><Code>{a.version}{a.share !== undefined && a.share < 100 && ` ${a.share}%`}</Code></Marked>
                        {(a.says ?? a.waitsFor) && <Quiet>{sentence(large(a.says ?? waits(a.waitsFor!)))}</Quiet>}
                      </>
                    )
                    : <Quiet>waits for {a.waitsFor ?? 'its first release'}</Quiet>,
                  a.keepsPromise === undefined ? <Quiet>{a.version ? 'no figures yet' : 'waits for the first call'}</Quiet> : a.keepsPromise ? 'kept' : 'goal missed',
                  a.cost === undefined ? '' : pounds(a.cost),
                ])}
              />
            )
            : <Quiet>No app yet. The first one: <Code>pave app create NAME --type api</Code></Quiet>}
        </Card>
        <Card title="People" wide={5}>
          {answer.people.map(p => (
            <Line key={p.name} name={<b>{p.name}</b>}><Quiet>{[p.role, p.lead && 'lead', p.onCall && 'on call now', p.away && `back on ${date(p.away)}`, p.accepted === false && 'not on GitHub yet'].filter(Boolean).join(', ')}</Quiet></Line>
          ))}
          {answer.buddy && <Note><Link to={teamPage(answer.buddy)}>{title(answer.buddy)}</Link> steps in when nobody is here.</Note>}
        </Card>
        <Card title="The morning list" wide={7}>
          <Figures card={answer.morning} asOf={asOf}>
            {morning => (morning.list.length === 0 ? <Quiet>Nothing to do this morning.</Quiet> : (Object.keys(kinds) as (keyof typeof kinds)[]).map(kind => {
              const lines = morning.list.filter(l => l.kind === kind)
              return lines.length > 0 && (
                <div key={kind} style={{ marginBottom: 12 }}>
                  <Quiet>{kinds[kind]}</Quiet>
                  {lines.map(l => (
                    <div key={l.what}>
                      <Typography>{l.app && (isOurs(l.app) ? l.app : <Link to={appPage(l.app)}>{plain(l.app)}</Link>)}{l.app && ': '}{l.link ? <Link to={l.link}>{l.what}</Link> : l.what}</Typography>
                      {l.message && <Aside message={l.message} />}
                    </div>
                  ))}
                </div>
              )
            }))}
          </Figures>
        </Card>
        <Card title="Go to" wide={5}>
          <Typography>
            {(['board', 'wiki'] as const).filter(to => answer.links[to]).map(to => <span key={to}><Link to={answer.links[to]!}>{to}</Link> · </span>)}
            <Link to="/map">who calls whom</Link>
          </Typography>
        </Card>
      </Cards>
      <Note>Asked Pave at {clock(asOf)}. All times are London time.</Note>
    </>
  )
}
