// As much of NATS as a laptop needs: make a stream, and a place in it for each worker. Its protocol is plain lines of text.
import { connect } from 'node:net'

/** NATS speaks first. Before it does, Docker may open the line and close it again. */
export const speaks = (at: string): Promise<boolean> => new Promise(done => {
  const [host, port] = at.split(':'), line = connect({ host, port: Number(port), timeout: 1000 })
  line.on('data', () => { done(true); line.destroy() }).on('timeout', () => line.destroy()).on('error', () => {}).on('close', () => done(false))
})

function ask(url: string, subject: string, body: object): Promise<void> {
  const { hostname, port, username, password } = new URL(url), text = JSON.stringify(body)
  return new Promise((done, failed) => {
    const line = connect(Number(port), hostname)
    line.setTimeout(5000, () => line.destroy(new Error('no answer')))
    let all = ''
    line.on('data', piece => {
      const before = all
      all += piece
      if (!before) line.write(`CONNECT ${JSON.stringify({ verbose: false, pedantic: false, lang: 'pave', version: '1', user: username, pass: password })}\r\nSUB answer 1\r\nPUB ${subject} answer ${Buffer.byteLength(text)}\r\n${text}\r\n`)
      const answer = /^MSG answer 1 \d+\r\n(.*)\r\n/m.exec(all)?.[1]
      if (!answer) return
      line.destroy()
      const { error } = JSON.parse(answer)
      error ? failed(new Error(`${subject}: ${error.description}`)) : done()
    })
    line.on('error', failed).on('close', () => failed(new Error('NATS closed the line')))
  })
}

const day = 86_400_000_000_000
export const stream = (url: string, topic: string) => ask(url, `$JS.API.STREAM.CREATE.${topic}`, {
  name: topic, subjects: [topic], retention: 'limits', storage: 'file', max_age: 14 * day, num_replicas: 1, discard: 'old', duplicate_window: 120_000_000_000,
})
export const consumer = (url: string, topic: string, worker: string) => ask(url, `$JS.API.CONSUMER.CREATE.${topic}.${worker}`, {
  stream_name: topic, config: { durable_name: worker, name: worker, deliver_policy: 'new', ack_policy: 'explicit', ack_wait: 30_000_000_000, max_deliver: 5, max_ack_pending: 100, replay_policy: 'instant' },
})
