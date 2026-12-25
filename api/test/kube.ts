// Plays the ConfigMaps of the platform cluster, and those who write them: Flux with the cell maker, and the release controller.
import { createServer } from 'node:http'
import { firstState, hostsOf, placeOf, type Cell, type Release, type State, type Wish } from '../../cells/cells.ts'
import { nameOf } from '../maps.ts'

export class StandInKube {
  readonly maps = new Map<string, { metadata: any; data: Record<string, string> }>()
  mood: 'well' | 'off' = 'well'
  url = ''
  asked: string[] = []
  /** Called after a change was done and before the answer goes out. `true`: the answer is lost. */
  changed: ((method: string, path: string, body: string) => boolean) | undefined
  close = async () => {}

  async listen(): Promise<this> {
    const server = createServer(async (ask, answer) => {
      let text = ''
      for await (const piece of ask) text += piece
      if (this.mood === 'off') return void ask.socket.destroy()
      const url = new URL(ask.url!, 'http://x'), name = /\/namespaces\/pavedroads\/configmaps(?:\/(.+))?$/.exec(url.pathname)?.[1], say = (status: number, body: unknown) => { answer.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body)) }
      if (ask.headers.authorization !== 'Bearer of-the-pod') return say(401, { message: 'Unauthorized' })
      this.asked.push(`${ask.method} ${name ?? ''}`)
      if (!name) { const [label = '', wanted] = (url.searchParams.get('labelSelector') ?? '').split('='); return say(200, { items: [...this.maps.values()].filter(map => map.metadata.labels?.[label] === wanted) }) }
      if (ask.method === 'PATCH') { const { metadata, data } = JSON.parse(text), had = this.maps.get(name) ?? { metadata: { name, labels: metadata.labels }, data: {} }; this.maps.set(name, { ...had, data: { ...had.data, ...data } }); if (this.changed?.('PATCH', name, text)) return void ask.socket.destroy() }
      const map = this.maps.get(name)
      map ? say(200, map) : say(404, { message: 'not found' })
    })
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    this.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    this.close = () => new Promise(done => { server.closeAllConnections(); server.close(() => done()) })
    return this
  }

  /** The cell maker read this file from Git. */
  wish(cell: Cell): void {
    const release: Release = { id: `${cell.image.slice(7, 15)}-${JSON.stringify(Object.values(cell.components).map(part => part.settings ?? {})).length}`, version: cell.version, image: cell.image, record: cell.record, parts: Object.fromEntries(Object.entries(cell.components).map(([name, part]) => [name, { kind: part.type.split(' ')[0]!, main: name, next: '', uses: part.uses ?? [] }])) }
    const wish: Wish = { app: cell.app, project: cell.app, environment: cell.environment, release, goals: {}, doors: {}, hosts: hostsOf(cell, placeOf(cell)), paused: [...(cell.paused ? ['*'] : []), ...Object.keys(cell.components).filter(name => cell.components[name]!.paused)] }
    this.set(cell.app, cell.environment, { wish })
  }
  /** The release controller says how it is. */
  state(app: string, environment: string, change: Partial<State> | ((state: State, wish: Release) => Partial<State>), says?: string, at = Date.now()): void {
    const map = this.maps.get(nameOf(app, environment))
    if (!map) throw new Error(`no wish for ${app} in ${environment} yet`)
    const wish: Wish = JSON.parse(map.data.wish!), state: State = map.data.state ? JSON.parse(map.data.state) : firstState(new Date(Date.now()).toISOString())
    this.set(app, environment, { state: { ...state, ...(typeof change === 'function' ? change(state, wish.release) : change) }, ...(says ? { says: { at: new Date(at).toISOString(), text: says } } : {}) })
  }
  /** It runs what Git says, and it is healthy since so many minutes. */
  healthy(app: string, environment: string, minutes = 0): void {
    this.state(app, environment, (state, wish) => ({ main: wish, next: null, step: environment === 'production' ? 'latest' : 'healthy', open: true, ill: '', held: false, since: new Date(Date.now() - minutes * 60_000).toISOString(), healthy: [wish, ...state.healthy.filter(old => old.image !== wish.image)].slice(0, 2) }))
  }
  order(app: string, environment: string): any { return JSON.parse(this.maps.get(nameOf(app, environment))?.data.ask ?? 'null') }
  private set(app: string, environment: string, data: Record<string, unknown>): void {
    const name = nameOf(app, environment), had = this.maps.get(name) ?? { metadata: { name, labels: { 'pavedroads.dev/release': 'yes' } }, data: {} }
    this.maps.set(name, { ...had, data: { ...had.data, ...Object.fromEntries(Object.entries(data).map(([key, value]) => [key, JSON.stringify(value)])) } })
  }
}
