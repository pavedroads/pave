// The first page after signing in, in the place of OpenRiti's: who I am here, what waits for me, and my apps.
import type { ReactNode } from 'react'
import { Content, Header, Link, Page as Frame, Progress } from '@backstage/core-components'
import Button from '@material-ui/core/Button'
import Typography from '@material-ui/core/Typography'
import type { Apps, Me, Waiting } from './answers'
import { usePave, type Asked } from './ask'
import { appPage, teamPage } from './entity'
import { Answered, Card, Cards, Code, Note, Quiet, Rows } from './look'
import { list, moment, title } from './words'

export function HomePage() {
  const me = usePave<Me>('/v1/me')
  const { answer } = me
  const roles = answer && (answer.teams.length ? list(answer.teams.map(t => (t.role === t.team ? `in ${title(t.team)}` : `${t.role} in ${title(t.team)}`))) : answer.guest ? 'a guest' : 'in no team yet')
  return (
    <Frame themeId="home">
      <Header title={answer?.name ?? 'Pave'} subtitle={answer && [roles, answer.onCall && 'on call now'].filter(Boolean).join(', ')} />
      <Content>
        <Answered asked={me}>{who => <Mine teams={who.teams.map(t => t.team)} />}</Answered>
      </Content>
    </Frame>
  )
}

function Mine({ teams }: { teams: string[] }) {
  const waiting = usePave<Waiting>('/v1/waiting')
  const all = usePave<Apps>('/v1/apps')
  const now = new Date().toISOString()
  const app = (a: Apps['apps'][number]) => [<Link to={appPage(a.name)}><b>{a.name}</b></Link>, a.purpose, <Link to={teamPage(a.team)}>{title(a.team)}</Link>]
  return (
    <Cards>
      <Card title="Waits for you" wide={7}>
        <Part asked={waiting}>
          {({ waits }) => (waits.length === 0
            ? <Quiet>Nothing waits for you. When somebody asks for a yes that you may give, it stands here.</Quiet>
            : waits.map(w => (
              <div key={w.record} style={{ marginBottom: 12 }}>
                <Typography><b>{w.what.replace(/\.$/, '')}</b>, since {moment(w.since, now)}.</Typography>
                {/* Not everything here wants a yes. What an agent could not finish leads to its pull request. */}
                <Button color="primary" variant="outlined" size="small" href={w.page} style={{ marginTop: 8 }}>{/^https?:\/\/approve\./.test(w.page) ? 'Look, and say yes or no' : 'Look'}</Button>
              </div>
            )))}
        </Part>
      </Card>
      <Card title="Go to" wide={5}>
        <Typography><Link to="/map">Who calls whom</Link> · <Link to="/teams">Teams</Link> · <Link to="/images">Images</Link> · <Link to="/records">Run records</Link></Typography>
        <Note>A new app, a secret or a release begins in your terminal. <Link to="/create">The commands</Link></Note>
      </Card>
      <Card title={teams.length > 1 ? 'Apps of your teams' : 'Apps of your team'}>
        <Part asked={all}>
          {({ apps }) => {
            const own = apps.filter(a => teams.includes(a.team))
            return own.length ? <Rows head={['App', 'What it does', 'Team']} rows={own.map(app)} /> : <Quiet>No app yet. The first one: <Code>pave app create NAME --type api</Code></Quiet>
          }}
        </Part>
      </Card>
      <Card title="Apps of the others">
        <Part asked={all}>
          {({ apps }) => {
            const others = apps.filter(a => !teams.includes(a.team))
            return others.length ? <Rows head={['App', 'What it does', 'Team']} rows={others.map(app)} /> : <Quiet>No other team has an app yet.</Quiet>
          }}
        </Part>
      </Card>
    </Cards>
  )
}

/** One card has its own answer here, so a no fills only this card. */
function Part<T>({ asked: { answer, refusal }, children }: { asked: Asked<T>; children: (answer: T) => ReactNode }) {
  if (!answer) return refusal ? <Quiet>{refusal.message}</Quiet> : <Progress />
  return <>{refusal && <Quiet>{refusal.message} This is what it said last.</Quiet>}{children(answer)}</>
}
