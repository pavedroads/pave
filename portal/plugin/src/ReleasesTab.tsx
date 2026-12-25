import { Link } from '@backstage/core-components'
import Button from '@material-ui/core/Button'
import Chip from '@material-ui/core/Chip'
import Typography from '@material-ui/core/Typography'
import type { Releases, Version } from './answers'
import { usePave } from './ask'
import { useApp } from './entity'
import { Answered, Card, Cards, Code, Marked, Note, Quiet, RecordLink, Rows } from './look'
import { askedBy, large, moment, sentence, takenBack } from './words'

export function ReleasesTab() {
  const { app, part } = useApp()
  const asked = usePave<Releases>(`/v1/apps/${app}/releases`)
  return (
    <Answered asked={asked}>
      {answer => (
        <Cards>
          <Card title={part ? `Next version of ${app}, with all its parts` : 'Next version'}>
            {answer.next
              ? (
                <>
                  <Typography>
                    <b>{answer.next.version}</b> <Label>{answer.next.label}</Label> {sentence(answer.next.says)}
                    {answer.next.record && <> Run record <RecordLink record={answer.next.record} />.</>}
                  </Typography>
                  {answer.next.changes.length > 0 && (
                    <Rows
                      head={['Change', 'Wrote it', 'Read it']}
                      rows={answer.next.changes.map(c => [c.change ? <Link to={c.change}>{c.what}</Link> : c.what, c.wrote, c.read || <Quiet>nobody</Quiet>])}
                    />
                  )}
                  {answer.next.yes && <Button variant="contained" color="primary" href={answer.next.yes} style={{ marginTop: 16 }}>Open the page for the yes</Button>}
                </>
              )
              : <Quiet>No version waits. A merged change gets its number when it is built, about five minutes after the merge.</Quiet>}
          </Card>
          <Card title="Versions">
            {answer.versions.length
              ? <Rows head={['Version', 'What is new', 'Who', 'Live', '>Its calls', 'Run record']} rows={answer.versions.map(v => row(v, answer.asOf))} />
              : <Quiet>Waits for the first release: <Code>pave release promote {app}</Code></Quiet>}
          </Card>
        </Cards>
      )}
    </Answered>
  )
}

const Label = ({ children }: { children: string }) => <Chip size="small" variant="outlined" label={children} style={{ margin: '0 4px' }} />

const row = (v: Version, asOf: string) => [
  <div style={{ whiteSpace: 'nowrap' }}>
    <b>{v.page ? <Link to={v.page}>{v.version}</Link> : v.version}</b> <Label>{v.label}</Label>
    {v.word === 'Latest' && <div style={{ marginTop: 4 }}><Marked healthy>Latest</Marked></div>}
    {v.word === 'Pre-release' && <Quiet>Pre-release</Quiet>}
  </div>,
  <>{v.what}{v.back && <Note><b>{takenBack(v.back, asOf)}</b></Note>}</>,
  <>{v.wrote && <>{[`${v.wrote} wrote it`, v.read && `${v.read} read it`].filter(Boolean).join(', ')}.<br /></>}{askedBy(v) ? `${large(askedBy(v))}.` : 'Who asked is not known.'}</>,
  moment(v.live, asOf),
  `${v.share}%`,
  <RecordLink record={v.record} />,
]
