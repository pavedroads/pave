// A message that failed five times. A person sends it again, or drops it with a reason. Pave says yes or no, and writes it down.
import { useState } from 'react'
import Button from '@material-ui/core/Button'
import TextField from '@material-ui/core/TextField'
import { useMessage } from './ask'
import { Quiet } from './look'

export function Aside({ message }: { message: string }) {
  const send = useMessage(message)
  const [reason, setReason] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ words: string; done: boolean }>()

  const press = async (what: 'again' | 'drop', body: object, words: string) => {
    setBusy(true)
    const { answer, refusal } = await send(what, body)
    setBusy(false)
    setSaid(answer ? { words: `${words} Run record ${answer.record}.`, done: true } : { words: refusal!.message, done: false })
  }

  return (
    <>
      {said && <Quiet>{said.words}</Quiet>}
      {!said?.done && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '6px 0' }}>
          {reason === undefined
            ? (
              <>
                <Button size="small" variant="outlined" color="primary" disabled={busy} onClick={() => press('again', {}, 'Sent again.')}>Send again</Button>
                <Button size="small" disabled={busy} onClick={() => setReason('')}>Drop</Button>
              </>
            )
            : (
              <>
                <TextField size="small" variant="outlined" label="Why can it go?" helperText="It stays on the record for ten years: no names of customers" value={reason} onChange={event => setReason(event.target.value)} autoFocus />
                <Button size="small" variant="outlined" color="primary" disabled={busy || !reason.trim()} onClick={() => press('drop', { reason: reason.trim() }, 'Dropped.')}>Drop it</Button>
                <Button size="small" disabled={busy} onClick={() => setReason(undefined)}>Keep it</Button>
              </>
            )}
        </div>
      )}
    </>
  )
}
