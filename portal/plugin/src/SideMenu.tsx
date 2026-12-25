// The menu on the left: what the slides show, and our own pages. OpenRiti's own menu has a fixed list, so ours takes its place.
import { Link, Sidebar, SidebarDivider, SidebarGroup, SidebarItem, SidebarSpace, useSidebarOpenState } from '@backstage/core-components'
import { identityApiRef, useApi } from '@backstage/core-plugin-api'
import type { NavContentComponentProps } from '@backstage/plugin-app-react'
import { SidebarSearchModal } from '@backstage/plugin-search'
import { Settings } from '@backstage/plugin-user-settings'
import Typography from '@material-ui/core/Typography'
import MapIcon from '@material-ui/icons/AccountTree'
import CreateIcon from '@material-ui/icons/AddCircleOutline'
import OutIcon from '@material-ui/icons/ExitToApp'
import ImagesIcon from '@material-ui/icons/Layers'
import MenuIcon from '@material-ui/icons/Menu'
import TeamIcon from '@material-ui/icons/People'
import SearchIcon from '@material-ui/icons/Search'
import SettingsIcon from '@material-ui/icons/Settings'

const theirs = ['page:home', 'page:catalog', 'page:platform-engineer-core/platform-overview']

export function SideMenu({ navItems }: NavContentComponentProps) {
  const identity = useApi(identityApiRef)
  const [home, catalog, platform] = theirs.map(id => navItems.take(id))
  const item = (page: typeof home) => page && <SidebarItem icon={() => page.icon} to={page.href} text={page.title} />
  const leave = async () => {
    await identity.signOut()
    window.location.href = '/'
  }
  return (
    <Sidebar>
      <Logo />
      <SidebarGroup label="Search" icon={<SearchIcon />} to="/search"><SidebarSearchModal /></SidebarGroup>
      <SidebarDivider />
      <SidebarGroup label="Menu" icon={<MenuIcon />}>
        {item(home)}
        {item(catalog)}
        <SidebarItem icon={MapIcon} to="/map" text="Map" />
        <SidebarItem icon={TeamIcon} to="/teams" text="Teams" />
        <SidebarItem icon={ImagesIcon} to="/images" text="Images" />
        {item(platform)}
        <SidebarItem icon={CreateIcon} to="/create" text="Create" />
      </SidebarGroup>
      <SidebarSpace />
      <SidebarDivider />
      <SidebarGroup label="Settings" icon={<SettingsIcon />} to="/settings"><Settings /></SidebarGroup>
      <SidebarItem icon={OutIcon} text="Sign out" onClick={leave} />
    </Sidebar>
  )
}

function Logo() {
  const { isOpen } = useSidebarOpenState()
  return (
    <Link to="/" underline="none" color="textPrimary" aria-label="Pave, home" style={{ display: 'flex', alignItems: 'center', gap: 10, height: 72, paddingLeft: 24 }}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#b07a10" strokeWidth="2.2" strokeLinecap="round">
        <path d="M5 16C5 9 19 15 19 8" />
        <circle cx="5" cy="19" r="2.6" />
        <circle cx="19" cy="5" r="2.6" />
      </svg>
      {isOpen && <Typography component="span" style={{ fontSize: 20, fontWeight: 600 }}>Pave</Typography>}
    </Link>
  )
}
