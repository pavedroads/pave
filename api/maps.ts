// The ConfigMaps between Pave, the cell maker and the release controller. Pave reads all of them, and writes only its own key `ask`.
import { readFileSync } from 'node:fs'
import type { State, Wish } from '../cells/cells.ts'
import type { Ask } from '../releases/releases.ts'
import { Silent } from './github.ts'

const SPACE = 'pavedroads', TOKEN = '/var/run/secrets/kubernetes.io/serviceaccount/token'
export type Stand = { app: string; environment: string; wish: Wish; state?: State; says?: { at: string; text: string }; ask?: Ask }

export class Maps {
  readonly url: string
  readonly token: () => string
  constructor(url = `https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT}`, token = () => readFileSync(TOKEN, 'utf8')) { this.url = url; this.token = token }

  private async call(method: string, path: string, body?: unknown): Promise<any> {
    let answer: Response
    try {
      answer = await fetch(`${this.url}/api/v1/namespaces/${SPACE}/configmaps${path}`, {
        method, signal: AbortSignal.timeout(5_000), body: body === undefined ? undefined : JSON.stringify(body),
        headers: { authorization: `Bearer ${this.token()}`, 'content-type': body === undefined ? 'application/json' : 'application/apply-patch+yaml' },
      })
    } catch { throw new Silent('The platform cluster does not answer') }
    if (answer.status === 404) return undefined
    if (!answer.ok) throw new Silent(`The platform cluster says ${answer.status}`)
    return answer.json()
  }

  async read(app: string, environment: string): Promise<Stand | undefined> { return standOf(await this.call('GET', `/${nameOf(app, environment)}`)) }
  async all(): Promise<Stand[]> { return ((await this.call('GET', `?labelSelector=${encodeURIComponent('pavedroads.dev/release=yes')}`))?.items ?? []).map(standOf).filter((one: Stand | undefined) => one) }

  /** What the cell maker could not do, by place. */
  async troubles(): Promise<Record<string, string>> { return JSON.parse((await this.call('GET', '/pave-cells'))?.data?.troubles ?? '{}') }

  /** Gives an order to the release controller. The same `id` twice does no harm. */
  async order(app: string, environment: string, ask: Ask): Promise<void> {
    const name = nameOf(app, environment)
    await this.call('PATCH', `/${name}?fieldManager=pave-api&force=true`, { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name, namespace: SPACE }, data: { ask: JSON.stringify(ask) } })
  }
}

export const nameOf = (app: string, environment: string): string => {
  const preview = /^pr-\d+$/.test(environment)
  return preview ? `pave-preview-${app}-${environment}` : `pave-release-${app}-${environment}`
}
function standOf(map: any): Stand | undefined {
  if (!map?.data?.wish) return undefined
  const { wish, state, says, ask } = map.data, read = (text?: string) => (text ? JSON.parse(text) : undefined), told: Wish = JSON.parse(wish)
  return { app: told.app, environment: told.environment, wish: told, state: read(state), says: read(says), ask: read(ask) }
}

/** How many minutes this image has been healthy here without a break. */
export function healthyFor(stand: Stand | undefined, image: string): number {
  const { state } = stand ?? {}
  if (!state || state.main?.image !== image || !['healthy', 'latest'].includes(state.step) || state.ill) return 0
  return Math.max(0, (Date.now() - Date.parse(state.since)) / 60_000)
}
export const runsHere = (stand: Stand | undefined, image: string): boolean => {
  const { state } = stand ?? {}
  return !!state && state.main?.image === image && ['healthy', 'latest', 'settling', 'moving'].includes(state.step)
}
