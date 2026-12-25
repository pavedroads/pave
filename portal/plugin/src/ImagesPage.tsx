import { Content, Header, Link, Page as Frame } from '@backstage/core-components'
import type { Images } from './answers'
import { usePave } from './ask'
import { appPage, teamPage } from './entity'
import { Answered, Card, Cards, Note, Quiet, Rows } from './look'
import { ending, title } from './words'

export function ImagesPage() {
  const asked = usePave<Images>('/v1/images')
  return (
    <Frame themeId="home">
      <Header title="Images" subtitle="What our apps may stand on, and until when" />
      <Content>
        <Answered asked={asked}>{answer => <Lists answer={answer} />}</Answered>
      </Content>
    </Frame>
  )
}

function Lists({ answer }: { answer: Images }) {
  const sorted = [...answer.images].sort((a, b) => a.ends.localeCompare(b.ends))
  const bases = sorted.filter(i => i.use === 'base')
  const others = sorted.filter(i => i.use !== 'base')
  const end = (i: Images['images'][number]) => <>{ending(i.ends, answer.asOf)}{i.guess && <Quiet>a guess</Quiet>}</>
  return (
    <Cards>
      <Card title="Bases">
        {bases.length ? (
          <Rows
            head={['Base', 'What it does', 'Mended until', 'What follows', 'Who stands on it']}
            rows={bases.map(i => [<Name>{i.name}</Name>, i.purpose, end(i), i.next && <Name>{i.next}</Name>, i.on.length ? <Standing on={i.on} /> : 'nobody'])}
          />
        ) : <Quiet>Waits for the first image that Platform and Security agree on</Quiet>}
        <Note>Ninety days before the end Pave opens a pull request with the next base in each app. After the end nothing new is signed on the old one. A guess: its maker has named no month yet.</Note>
      </Card>
      {others.length > 0 && (
        <Card title="Tools, and what runs unchanged">
          <Rows
            head={['Image', 'What it does', 'How we use it', 'Mended until']}
            rows={others.map(i => [<Name>{i.name}</Name>, i.purpose, i.use === 'tool' ? 'a tool, it never ships' : 'runs unchanged', end(i)])}
          />
        </Card>
      )}
      <Card title="Looked at, and turned down">
        {answer.turnedDown.length
          ? <Rows head={['Image', 'Why not', 'What to use now', 'We look again']} rows={answer.turnedDown.map(t => [<b>{t.name}</b>, t.why, t.instead, t.lookAgain])} />
          : <Quiet>Nothing was turned down.</Quiet>}
        {answer.wish && <Note>You miss one? <Link to={answer.wish}>Send a wish</Link>. Say who would use it and how often. A person answers.</Note>}
      </Card>
    </Cards>
  )
}

const Name = ({ children }: { children: string }) => <b style={{ whiteSpace: 'nowrap' }}>{children}</b>

/** Settlement: ledger and payouts. One line for each team, because it is the team that has to move. */
const Standing = ({ on }: { on: Images['images'][number]['on'] }) => (
  <>
    {[...new Set(on.map(o => o.team))].map(team => (
      <div key={team}>
        <Link to={teamPage(team)}>{title(team)}</Link>:{' '}
        {on.filter(o => o.team === team).map((o, n) => <span key={o.app}>{n > 0 && ', '}<Link to={appPage(o.app)}>{o.app}</Link></span>)}
      </div>
    ))}
  </>
)
