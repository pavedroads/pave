// The few pieces that all our pages are made of. Colours and type come from the portal's theme, light and dark.
import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { InfoCard, Link, Progress } from '@backstage/core-components'
import Button from '@material-ui/core/Button'
import Grid from '@material-ui/core/Grid'
import MuiTable from '@material-ui/core/Table'
import TableBody from '@material-ui/core/TableBody'
import TableCell from '@material-ui/core/TableCell'
import TableHead from '@material-ui/core/TableHead'
import TableRow from '@material-ui/core/TableRow'
import Typography from '@material-ui/core/Typography'
import { makeStyles } from '@material-ui/core/styles'
import Good from '@material-ui/icons/CheckCircleOutline'
import Bad from '@material-ui/icons/ErrorOutline'
import Waiting from '@material-ui/icons/RadioButtonUnchecked'
import type { Card as Answer, Goal, Place, Refusal, Time } from './answers'
import type { Asked } from './ask'
import { goal as goalWords, isTime, large, moment, noNewer, pounds, sentence, waits, wellIn } from './words'

const useStyles = makeStyles(theme => ({
  card: { height: '100%', margin: 0 },
  // Plain text in a card would take the browser's own font.
  body: { fontFamily: theme.typography.fontFamily, fontSize: 14, padding: theme.spacing(0, 2.5, 2.5) },
  title: { fontSize: 14, fontWeight: 600, color: theme.palette.text.secondary },
  big: { fontSize: 30, lineHeight: 1.2, fontWeight: 600, whiteSpace: 'nowrap' },
  beside: { marginLeft: theme.spacing(1), fontSize: 16, color: theme.palette.text.secondary, whiteSpace: 'nowrap' },
  quiet: { color: theme.palette.text.secondary },
  note: { marginTop: theme.spacing(2), color: theme.palette.text.secondary },
  row: { display: 'flex', alignItems: 'center', minHeight: 34, gap: theme.spacing(1) },
  end: { marginLeft: 'auto', textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  code: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.95em' },
  good: { color: theme.palette.success.main },
  bad: { color: theme.palette.error.main },
  track: { height: 8, borderRadius: 4, margin: theme.spacing(1, 0), background: theme.palette.action.selected, overflow: 'hidden' },
  kept: { height: '100%', borderRadius: 4, background: theme.palette.success.main },
  missed: { height: '100%', borderRadius: 4, background: theme.palette.error.main },
  spent: { height: '100%', borderRadius: 4, background: theme.palette.primary.main },
  table: {
    '& th': { color: theme.palette.text.secondary, fontWeight: 600, whiteSpace: 'nowrap', fontSize: 13 },
    // OpenRiti's theme sets the padding of every table with !important.
    '& td, & th': { padding: '10px 24px 10px 0 !important', verticalAlign: 'top', fontSize: 14 },
    '& td:last-child, & th:last-child': { paddingRight: '0 !important' },
    '& tr:last-child td': { borderBottom: 0 },
    // Every second row is a black bar in the dark otherwise.
    '& tr.MuiTableRow-root': { background: 'none' },
    // A phone is too narrow for six columns, and the last ones are what people look for. There each row stands on its own, with the head in front of every answer.
    [theme.breakpoints.down('xs')]: {
      '& thead': { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' },
      '& tbody, & tbody tr': { display: 'block' },
      '& tbody tr': { padding: theme.spacing(1, 0), borderBottom: `1px solid ${theme.palette.divider}` },
      '& tbody tr:last-child': { borderBottom: 0 },
      '& tbody td': { display: 'grid', gridTemplateColumns: '7.5em minmax(0, 1fr)', padding: '4px 0 !important', borderBottom: 0, textAlign: 'left', whiteSpace: 'normal' },
      '& tbody td::before': { content: 'attr(data-head)', color: theme.palette.text.secondary, fontWeight: 600, fontSize: 13 },
      '& tbody td:empty': { display: 'none' },
    },
  },
  facts: {
    display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: theme.spacing(0.75, 3), margin: 0,
    '& dt': { color: theme.palette.text.secondary }, '& dd': { margin: 0 },
  },
  right: { textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  strip: { borderLeft: `4px solid ${theme.palette.warning.main}`, padding: theme.spacing(1, 2), marginBottom: theme.spacing(3), background: theme.palette.background.paper },
}))

const lastFigures = (asOf?: Time) => (isTime(asOf) ? `These are its figures of ${moment(asOf, new Date().toISOString())}.` : 'These are its last figures.')

/** A page: waits for its first answer, says a no in the words of Pave, and keeps the last answer while Pave is silent. */
export function Answered<T>({ asked, children }: { asked: Asked<T> & { signIn?: () => void }; children: (answer: T) => ReactNode }) {
  const classes = useStyles()
  const { answer, refusal, signIn } = asked
  if (!answer) return refusal ? <Refused refusal={refusal} signIn={signIn} /> : <Progress />
  return (
    <>
      {refusal && <Typography className={classes.strip}>{refusal.message} {lastFigures((answer as { asOf?: Time }).asOf)}</Typography>}
      {children(answer)}
    </>
  )
}

export function Refused({ refusal, signIn }: { refusal: Refusal & { status: number }; signIn?: () => void }) {
  const lines = [
    ['Limit', refusal.limit],
    ['Fix', refusal.fix],
    ['Ask', refusal.ask],
    ['Owner', refusal.owner],
    ['Done', refusal.done],
    ['Not yet', refusal.notYet],
    ['Platform is on it', refusal.incident],
  ].filter(line => line[1])
  return (
    <InfoCard>
      <Typography variant="h6">{refusal.message}</Typography>
      {refusal.hint && <Quiet>{refusal.hint}</Quiet>}
      {lines.map(([name, text]) => <Line key={name} name={`${name}: ${text}`} />)}
      {refusal.page && <Typography><Link to={refusal.page}>What this means</Link></Typography>}
      {refusal.status === 401 && signIn && <Button variant="contained" color="primary" onClick={signIn} style={{ marginTop: 16 }}>Sign in again</Button>}
    </InfoCard>
  )
}

/** A no is one sentence and nothing more. */
export const No = ({ children }: { children: ReactNode }) => (
  <InfoCard><Typography>{children}</Typography></InfoCard>
)

export const Cards = ({ children }: { children: ReactNode }) => <Grid container spacing={3} alignItems="stretch">{children}</Grid>

type Width = 3 | 4 | 5 | 6 | 7 | 8 | 12
export function Card({ title, wide = 12, children }: { title: string; wide?: Width; children: ReactNode }) {
  const classes = useStyles()
  return (
    <Grid item xs={12} md={wide === 3 ? 6 : wide === 4 ? 6 : 12} lg={wide}>
      <InfoCard title={title} className={classes.card} cardClassName={classes.body} divider={false} titleTypographyProps={{ className: classes.title }}>
        {children}
      </InfoCard>
    </Grid>
  )
}

/** What comes next begins on a row of its own. */
export function NewRow() {
  return <Grid item xs={12} style={{ padding: 0 }} />
}

/** A card of figures, or what it waits for, or why this person does not see them, or the last ones with their time. */
export function Figures<T>({ card, asOf, silentWords, children }: {
  card: Answer<T> | undefined
  asOf: Time
  /** Set when the card puts the time of old figures into its own words. */
  silentWords?: boolean
  children: (figures: T & { at?: Time; silent?: { turn: string; incident?: string } }) => ReactNode
}) {
  if (!card) return <Quiet>Waits for its first figures</Quiet>
  if ('no' in card) return <Quiet>{card.no}</Quiet>
  if ('waitsFor' in card) return <Quiet>Waits for {card.waitsFor}</Quiet>
  return (
    <>
      {children(card)}
      {card.silent && card.at && !silentWords && <Note>Figures {noNewer(card.at, asOf, card.silent)}</Note>}
    </>
  )
}

export const Quiet = ({ children }: { children: ReactNode }) => <Typography className={useStyles().quiet}>{children}</Typography>
export const Note = ({ children }: { children: ReactNode }) => <Typography variant="body2" className={useStyles().note}>{children}</Typography>
export const Code = ({ children }: { children: ReactNode }) => <span className={useStyles().code}>{children}</span>

export function Big({ children, beside }: { children: ReactNode; beside?: ReactNode }) {
  const classes = useStyles()
  return <div><span className={classes.big}>{children}</span>{beside && <>{' '}<span className={classes.beside}>{beside}</span></>}</div>
}

export function Health({ healthy }: { healthy?: boolean }) {
  const classes = useStyles()
  if (healthy === undefined) return <Waiting className={classes.quiet} fontSize="small" titleAccess="not known yet" />
  return healthy
    ? <Good className={classes.good} fontSize="small" titleAccess="healthy" />
    : <Bad className={classes.bad} fontSize="small" titleAccess="not healthy" />
}

/** A version with its health, inside a table. */
export const Marked = ({ healthy, children }: { healthy?: boolean; children: ReactNode }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Health healthy={healthy} />{children}</span>
)

export function Line({ mark, name, children }: { mark?: ReactNode; name: ReactNode; children?: ReactNode }) {
  const classes = useStyles()
  return <div className={classes.row}>{mark}<span>{name}</span>{children !== undefined && <span className={classes.end}>{children}</span>}</div>
}

/** Which version runs where, how many of 100 calls it has, and what it waits for. */
export const Places = ({ places }: { places: Place[] }) => (
  <>
    {places.map(place => (
      <Fragment key={`${place.environment} ${place.version}`}>
        <Line mark={<Health healthy={wellIn(place)} />} name={<b>{place.environment}</b>}>
          {place.version ? <Code>{place.version}{place.commit && ` ${place.commit}`}{place.share !== undefined && place.share < 100 && ` ${place.share}%`}</Code> : <Quiet>waits for {place.waitsFor ?? 'a version'}</Quiet>}
        </Line>
        {place.version && place.waitsFor && !place.says && <Quiet>{sentence(waits(place.waitsFor))}</Quiet>}
        {place.says && <Quiet>{sentence(large(place.says))}</Quiet>}
      </Fragment>
    ))}
  </>
)

/** One goal: the figure, the goal beside it, and how much of the limit is used. */
export function GoalMeter({ goal }: { goal: Goal }) {
  const classes = useStyles()
  const words = goalWords(goal)
  if (words.is === undefined) return <><Quiet>{words.says}</Quiet><Typography><b>{words.goal}</b></Typography><Quiet>Waits for {goal.what === 'oldest' ? 'the first message' : goal.what === 'finished' ? 'its first run' : 'the first call'}</Quiet></>
  const part = Math.min(1, Math.max(0.01, words.part))
  return (
    <>
      <Quiet>{words.says}</Quiet>
      <Big beside={words.goal}>{words.is}</Big>
      <div className={classes.track} role="img" aria-label={`${Math.round(words.part * 100)}% of the limit used`}>
        <div className={words.kept ? classes.kept : classes.missed} style={{ width: `${part * 100}%` }} />
      </div>
      <Typography variant="body2" className={words.kept ? classes.quiet : classes.bad}>{words.kept ? words.left : `Goal missed. ${words.left}`}</Typography>
    </>
  )
}

/** A plain table. A column whose head begins with ">" holds figures and stands on the right. One in which no row has an answer is left out. */
export function Rows({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  const classes = useStyles()
  const side = (n: number) => (head[n].startsWith('>') ? classes.right : undefined), plain = (n: number) => head[n].replace(/^>/, '')
  const isNothing = (cell: ReactNode) => cell === undefined || cell === null || cell === '' || cell === false
  const shown = head.map((_, n) => n).filter(n => !rows.length || rows.some(cells => !isNothing(cells[n])))
  return (
    <div style={{ overflowX: 'auto' }}>
      <MuiTable className={classes.table} size="small">
        <TableHead><TableRow>{shown.map(n => <TableCell key={head[n]} className={side(n)}>{plain(n)}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {rows.map((cells, n) => <TableRow key={n}>{shown.map(i => <TableCell key={head[i]} className={side(i)} data-head={plain(i)}>{isNothing(cells[i]) ? null : <div>{cells[i]}</div>}</TableCell>)}</TableRow>)}
        </TableBody>
      </MuiTable>
    </div>
  )
}

/** Name and answer, one below the other. */
export function Facts({ list }: { list: [string, ReactNode][] }) {
  return <Typography component="dl" className={useStyles().facts}>{list.map(([name, answer]) => <Fragment key={name}><dt>{name}</dt><dd>{answer}</dd></Fragment>)}</Typography>
}

/** The number of a run record leads to its page. */
export const RecordLink = ({ record }: { record?: string }) => (record ? <Link to={`/records/${record}`}>{record}</Link> : <>none</>)

/** £392 of £400, and how much that is. */
export function Used({ used, limit }: { used: number; limit: number }) {
  const classes = useStyles()
  return (
    <>
      <Big beside="a month">{pounds(used)} of {pounds(limit)}</Big>
      <div className={classes.track} role="img" aria-label={`${Math.round((used / limit) * 100)}% of the budget used`}>
        <div className={used > limit ? classes.missed : classes.spent} style={{ width: `${Math.min(100, Math.max(1, (used / limit) * 100))}%` }} />
      </div>
      <Typography variant="body2" className={used > limit ? classes.bad : classes.quiet}>
        {used > limit ? `${pounds(used - limit)} over the budget` : `${pounds(limit - used)} left`}
      </Typography>
    </>
  )
}
