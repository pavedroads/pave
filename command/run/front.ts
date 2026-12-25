// The address that a person types. This command holds it from before the start until the end, and hands every call through to the component.
// If the component took the address itself, another program could slip in between and answer in its place.
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net'

/** behind: the port for the component itself. to: where the calls go, which is there, or somebody who adds a line on the way. */
export type Front = { port: number, behind: number, to: number, close: () => void }

/** localhost is both of these, and which one comes first differs from laptop to laptop. */
const hosts = ['127.0.0.1', '::1']

const listen = (server: Server, port: number, host: string) => new Promise<number>((done, failed) => {
  server.once('error', (error: NodeJS.ErrnoException) => error.code === 'EADDRINUSE' ? done(0) : host === '::1' ? done(port) : failed(error)) // a laptop without ::1 is fine
  server.listen(port, host, () => done((server.address() as AddressInfo).port))
})

/** The first free port from this one on, so that the address is the same each day. */
export async function front(port: number): Promise<Front> {
  const open = new Set<Socket>(), chosen = createServer(), behind = await listen(chosen, 0, '127.0.0.1')
  await new Promise(done => chosen.close(done))
  const through = (here: Socket) => {
    const there = connect(it.to, '127.0.0.1')
    for (const [one, other] of [[here, there], [there, here]]) {
      open.add(one)
      one.on('error', () => other.destroy()).on('close', () => { open.delete(one); other.end() }).pipe(other)
    }
  }
  const servers = hosts.map(() => createServer(through)), took = await Promise.all(servers.map((server, k) => listen(server, port, hosts[k])))
  const it: Front = { port, behind, to: behind, close: () => { for (const server of servers) server.close(); for (const socket of open) socket.destroy() } }
  if (took.every(Boolean)) return it
  it.close()
  return front(port + 1)
}
