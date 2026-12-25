import { Content, DependencyGraph, DependencyGraphTypes, Header, Link, Page as Frame } from '@backstage/core-components'
import Typography from '@material-ui/core/Typography'
import { makeStyles } from '@material-ui/core/styles'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { Apps } from './answers'
import { usePave } from './ask'
import { appPage, teamPage } from './entity'
import { Answered, Card, Cards, Note, Rows } from './look'
import { list, plain, title } from './words'

const useStyles = makeStyles(theme => ({
  app: { fill: theme.palette.background.paper, stroke: theme.palette.primary.main, strokeWidth: 1.5 },
  partner: { fill: theme.palette.background.default, stroke: theme.palette.text.secondary, strokeWidth: 1, strokeDasharray: '4 3' },
  chosen: { fill: theme.palette.primary.main },
  text: { fill: theme.palette.text.primary, fontSize: 15, fontWeight: 600 },
  team: { fill: theme.palette.text.secondary, fontSize: 12 },
  textChosen: { fill: theme.palette.primary.contrastText },
  node: { cursor: 'pointer' },
}))

const isPartner = (name: string) => name.startsWith('partner/')
const byName = (one: { id: string }, other: { id: string }) => (one.id < other.id ? -1 : 1)

export function MapPage() {
  const [search] = useSearchParams()
  const asked = usePave<Apps>('/v1/apps')
  return (
    <Frame themeId="home">
      <Header title="Who calls whom" subtitle="Each arrow is an opening that both sides agreed to. All other calls are blocked." />
      <Content>
        <Answered asked={asked}>{answer => <Map answer={answer} chosen={search.get('app') ?? undefined} />}</Answered>
      </Content>
    </Frame>
  )
}

function Map({ answer, chosen }: { answer: Apps; chosen?: string }) {
  const classes = useStyles()
  const navigate = useNavigate()
  const ways = answer.ways.filter(w => !chosen || w.from === chosen || w.to === chosen)
  // A line that runs behind a foreign box looks like a call that nobody agreed to. This order of boxes and lines, and these
  // distances, keep every line away from every foreign box, also when some of our apps are missing. A test looks at each map.
  const onTheMap = (name: string) => ways.some(w => w.from === name || w.to === name)
  // It runs and may call somebody, but nobody asked for it with `pave`. A line without a box would hide exactly that.
  const known = new Set([...answer.apps, ...answer.partners].map(a => a.name))
  const strangers = [...new Set(answer.ways.flatMap(w => [w.from, w.to]))].filter(name => !known.has(name)).sort()
  const nodes = [...answer.apps.map(a => ({ id: a.name, below: title(a.team) })).sort(byName), ...strangers.map(id => ({ id, below: 'no owner' })), ...answer.partners.map(p => ({ id: p.name, below: 'partner' })).sort(byName)]
    .filter(node => onTheMap(node.id))
  const alone = chosen ? [] : [...answer.apps, ...answer.partners].map(a => a.name).filter(name => !onTheMap(name)).map(plain)
  // The drawing fills the width that it gets, and is as high as it then needs. Two boxes must not fill a page.
  const columns = Math.max(0, ...ways.map(w => chain(w.from, ways)))
  const maxWidth = columns < 5 ? columns * 240 : undefined
  const width = (id: string) => Math.max(110, plain(id).length * 9 + 32)
  return (
    <Cards>
      <Card title={chosen ? `The ways of ${plain(chosen)}` : 'All apps and partners'}>
        {chosen && <Typography gutterBottom>{told(chosen, ways)} <Link to="/map">Show all</Link></Typography>}
        {ways.length > 0 && <div style={{ maxWidth }}>
          <DependencyGraph
            nodes={nodes}
            edges={ways.map(w => ({ from: w.from, to: w.to, id: `${w.from} ${w.to}` })).sort(byName).reverse()}
            direction={DependencyGraphTypes.Direction.LEFT_RIGHT}
            ranker={DependencyGraphTypes.Ranker.LONGEST_PATH}
            nodeMargin={56}
            rankMargin={150}
            paddingX={4}
            paddingY={4}
            zoom="disabled"
            fit="contain"
            showArrowHeads
            allowFullscreen={false}
            style={{ width: '100%', height: '100%' }}
            renderNode={({ node }) => (
              <g
                className={classes.node} role="link" tabIndex={0} aria-label={plain(node.id)}
                onClick={() => navigate(`/map?app=${encodeURIComponent(node.id)}`)}
                onKeyDown={event => { if (event.key === 'Enter') navigate(`/map?app=${encodeURIComponent(node.id)}`) }}
              >
                <rect className={`${isPartner(node.id) ? classes.partner : classes.app} ${node.id === chosen ? classes.chosen : ''}`} width={width(node.id)} height={48} rx={8} />
                <text className={`${classes.text} ${node.id === chosen ? classes.textChosen : ''}`} x={width(node.id) / 2} y={21} textAnchor="middle">{plain(node.id)}</text>
                <text className={`${classes.team} ${node.id === chosen ? classes.textChosen : ''}`} x={width(node.id) / 2} y={38} textAnchor="middle">{node.below}</text>
              </g>
            )}
          />
        </div>}
        {alone.length > 0 && <Typography>Nobody calls {list(alone, 'or')} yet, and {alone.length === 1 ? 'it calls' : 'they call'} nobody.</Typography>}
        {ways.length > 0 && <Note>An app stands here as it runs in production, and before its first release as it runs in staging. So a call that is only in its next version comes with that release. Choose an app or a partner to see only its ways. A dashed box is a partner outside our company.</Note>}
      </Card>
      <Card title="The same as a list">
        <Rows
          head={['App or partner', 'What it does', 'Calls', 'Is called by']}
          rows={[...answer.apps, ...strangers.map(name => ({ name, purpose: 'Runs, but nobody asked for it with pave', team: undefined })), ...answer.partners.map(p => ({ ...p, team: undefined }))].map(a => [
            isPartner(a.name) ? <b>{title(plain(a.name))}</b> : <Link to={appPage(a.name)}><b>{a.name}</b></Link>,
            <>{a.purpose}{a.team && <>{a.purpose && '. '}<Link to={teamPage(a.team)}>{title(a.team)}</Link></>}</>,
            list(answer.ways.filter(w => w.from === a.name).map(w => plain(w.to))) || 'nobody',
            list(answer.ways.filter(w => w.to === a.name).map(w => plain(w.from))) || 'nobody',
          ])}
        />
      </Card>
    </Cards>
  )
}

/** How many boxes stand side by side: the longest chain of calls, at most five, and never round in a circle. */
function chain(name: string, ways: Apps['ways'], seen = [name]): number {
  if (seen.length === 5) return 5
  return Math.max(seen.length, ...ways.filter(w => w.from === name && !seen.includes(w.to)).map(w => chain(w.to, ways, [...seen, w.to])))
}

/** "merchant-app and refunds call payments. payments calls ledger and card processor." */
function told(name: string, ways: Apps['ways']) {
  const from = ways.filter(w => w.to === name).map(w => plain(w.from))
  const to = ways.filter(w => w.from === name).map(w => plain(w.to))
  return [
    from.length ? `${list(from)} ${from.length === 1 ? 'calls' : 'call'} ${plain(name)}.` : `Nobody calls ${plain(name)}.`,
    to.length ? `${plain(name)} calls ${list(to)}.` : `${plain(name)} calls nobody.`,
  ].join(' ')
}
