// How our pages get into OpenRiti's portal. Backstage finds this package because the app depends on it
// (`app.packages: all`), and takes the default export. OpenRiti's own files are left alone, but for a few words (`openriti-words.mjs`).
import { coreExtensionData, createFrontendFeatureLoader, createFrontendModule, createFrontendPlugin, NotFoundErrorPage, PageBlueprint } from '@backstage/frontend-plugin-api'
import { NavContentBlueprint, SwappableComponentBlueprint } from '@backstage/plugin-app-react'
import { EntityContentBlueprint, EntityContentLayoutBlueprint } from '@backstage/plugin-catalog-react/alpha'
import { HomePageLayoutBlueprint } from '@backstage/plugin-home-react/alpha'
import scaffolder from '@backstage/plugin-scaffolder/alpha'
import userSettings from '@backstage/plugin-user-settings/alpha'
import { openRitiPlugin } from '@openriti/backstage-plugin/alpha'
import observability from '@openriti/backstage-plugin-openriti-observability/alpha'
import MapIcon from '@material-ui/icons/AccountTree'
import ImagesIcon from '@material-ui/icons/Layers'
import TeamIcon from '@material-ui/icons/People'
import { isApp, isPart } from './entity'
import { LogsDoor } from './LogsDoor'
import { SideMenu } from './SideMenu'

const tab = (name: string, title: string, loader: () => Promise<JSX.Element>) =>
  EntityContentBlueprint.make({
    name,
    // OpenRiti sorts tabs by group and puts unknown groups last, in this order.
    params: { path: `/${name}`, title, group: 'pave', filter: entity => isApp(entity) || isPart(entity), loader },
  })

const pages = createFrontendPlugin({
  pluginId: 'pave',
  extensions: [
    tab('cost', 'Cost', () => import('./CostTab').then(m => <m.CostTab />)),
    tab('objectives', 'Objectives', () => import('./ObjectivesTab').then(m => <m.ObjectivesTab />)),
    tab('releases', 'Releases', () => import('./ReleasesTab').then(m => <m.ReleasesTab />)),
    tab('security', 'Security', () => import('./SecurityTab').then(m => <m.SecurityTab />)),
    tab('why', 'Why', () => import('./WhyTab').then(m => <m.WhyTab />)),
    PageBlueprint.make({
      name: 'map',
      params: { path: '/map', title: 'Who calls whom', icon: <MapIcon />, noHeader: true, loader: () => import('./MapPage').then(m => <m.MapPage />) },
    }),
    PageBlueprint.make({
      name: 'teams',
      params: { path: '/teams', title: 'Teams', icon: <TeamIcon />, noHeader: true, loader: () => import('./TeamPage').then(m => <m.TeamPages />) },
    }),
    PageBlueprint.make({
      name: 'images',
      params: { path: '/images', title: 'Images', icon: <ImagesIcon />, noHeader: true, loader: () => import('./ImagesPage').then(m => <m.ImagesPage />) },
    }),
    PageBlueprint.make({
      name: 'records',
      params: { path: '/records', title: 'Run record', noHeader: true, loader: () => import('./RecordPage').then(m => <m.RecordPages />) },
    }),
    PageBlueprint.make({
      name: 'apps',
      params: { path: '/apps', title: 'App', noHeader: true, loader: () => import('./AppDoor').then(m => <m.AppDoors />) },
    }),
  ],
})

const deploy = () => import('./DeployTab').then(m => <m.DeployTab />)

// The same two names as OpenRiti's own layouts: ours take their place.
const overviews = createFrontendModule({
  pluginId: 'openriti',
  extensions: [
    EntityContentLayoutBlueprint.make({
      name: 'system-overview',
      params: { filter: isApp, loader: () => import('./AppOverview').then(m => m.AppOverview) },
    }),
    EntityContentLayoutBlueprint.make({
      name: 'component-overview',
      params: { filter: isPart, loader: () => import('./PartOverview').then(m => m.PartOverview) },
    }),
    // OpenRiti's two pages Deploy offer what nobody may press here. Ours says which version runs where, and keeps their address.
    openRitiPlugin.getExtension('entity-content:openriti/project-deploy').override({ params: { loader: deploy } }),
    openRitiPlugin.getExtension('entity-content:openriti/component-deploy').override({ params: { loader: deploy } }),
  ],
})

// OpenRiti's page with forms becomes ours with commands. It keeps its name and its place, because OpenRiti's catalogue
// asks for them, and shows only an error when nobody answers.
const create = createFrontendModule({
  pluginId: 'scaffolder',
  extensions: [scaffolder.getExtension('page:scaffolder').override({
    params: { noHeader: true, loader: () => import('./CreatePage').then(m => <m.CreatePage />) },
  })],
})

const settings = createFrontendModule({
  pluginId: 'user-settings',
  extensions: [userSettings.getExtension('page:user-settings').override({
    params: { noHeader: true, loader: () => import('./SettingsPage').then(m => <m.SettingsPage />) },
  })],
})

const home = createFrontendModule({
  pluginId: 'home',
  extensions: [HomePageLayoutBlueprint.make({ params: { loader: () => import('./HomePage').then(m => m.HomePage) } })],
})

const menu = createFrontendModule({
  pluginId: 'app',
  extensions: [
    NavContentBlueprint.make({ params: { component: SideMenu } }),
    // The same name as Backstage's own page for an address that leads nowhere: ours takes its place.
    SwappableComponentBlueprint.make({ name: 'core-not-found-error-page', params: define => define({ component: NotFoundErrorPage, loader: () => import('./NotHere').then(m => m.NotHere) }) }),
  ],
})

// OpenRiti's Logs, Metrics and Traces stay as they are. In front of them stands the answer of Pave: may this person read them?
// OpenRiti refuses too, but says "contact your administrator", and nobody here has one.
const theirSignals = 'entity-content:openriti-observability/' as const
const behindTheDoor = (id: `${typeof theirSignals}${'project-runtime-logs' | 'runtime-logs' | 'project-metrics' | 'metrics' | 'traces'}`, what: 'Logs' | 'Metrics' | 'Traces') =>
  observability.getExtension(id).override({
    *factory(original) {
      const output = original()
      yield* output
      yield coreExtensionData.reactElement(<LogsDoor what={what}>{output.get(coreExtensionData.reactElement)}</LogsDoor>)
    },
  })
const signals = createFrontendModule({
  pluginId: 'openriti-observability',
  extensions: [
    behindTheDoor(`${theirSignals}project-runtime-logs`, 'Logs'),
    behindTheDoor(`${theirSignals}runtime-logs`, 'Logs'),
    behindTheDoor(`${theirSignals}project-metrics`, 'Metrics'),
    behindTheDoor(`${theirSignals}metrics`, 'Metrics'),
    behindTheDoor(`${theirSignals}traces`, 'Traces'),
  ],
})

export default createFrontendFeatureLoader({ loader: () => [pages, overviews, create, settings, home, signals, menu] })
