// In OpenRiti an app is a Project, and Backstage calls that a System. One of its parts is a Component.
import type { Entity } from '@backstage/catalog-model'
import { useEntity } from '@backstage/plugin-catalog-react'

const ours = (entity: Entity, kind: string) =>
  entity.kind.toLowerCase() === kind && entity.metadata.labels?.['openriti.io/managed'] === 'true'

export const isApp = (entity: Entity) => ours(entity, 'system')
export const isPart = (entity: Entity) => ours(entity, 'component')

/** Which app this page is about, and which part of it: OpenRiti's component "refunds-api" is the part "api" of refunds. */
export function useApp(): { app: string; part?: string } {
  const { entity } = useEntity()
  const name = entity.metadata.name
  if (!isPart(entity)) return { app: name }
  const app = entity.metadata.annotations?.['openriti.io/project'] ?? String(entity.spec?.system ?? name)
  return { app, part: name.startsWith(`${app}-`) ? name.slice(app.length + 1) : name }
}

/** Every link to an app uses this one: it also works while the app runs nowhere yet (AppDoor.tsx). */
export const appPage = (app: string, tab = '') => `/apps/${app}${tab && `/${tab}`}`
/** Where OpenRiti has it, once it runs. */
export const runningPage = (app: string, tab = '') => `/catalog/pavedroads/system/${app}${tab && `/${tab}`}`
export const partPage = (app: string, part: string) => `/catalog/pavedroads/component/${app}-${part}`
export const teamPage = (team: string) => `/teams/${team}`
