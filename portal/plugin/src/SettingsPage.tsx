// What somebody can set here: how the portal looks to them, in this browser. The page of Backstage beside it spoke of "ownership entities",
// and OpenRiti's list of 191 rights is for nobody who works here. Rights stand in the files of the teams.
import { useState } from 'react'
import { Content, Header, Link, Page as Frame, useSidebarPinState } from '@backstage/core-components'
import { appThemeApiRef, useApi } from '@backstage/core-plugin-api'
import Button from '@material-ui/core/Button'
import ButtonGroup from '@material-ui/core/ButtonGroup'
import FormControlLabel from '@material-ui/core/FormControlLabel'
import Switch from '@material-ui/core/Switch'
import type { Me } from './answers'
import { usePave } from './ask'
import { teamPage } from './entity'
import { Answered, Card, Cards, Code, Line, Note, Quiet } from './look'
import { title } from './words'

export function SettingsPage() {
  const me = usePave<Me>('/v1/me')
  return (
    <Frame themeId="home">
      <Header title="Settings" subtitle="Only for you, and only in this browser" />
      <Content>
        <Cards>
          <Card title="You" wide={6}>
            <Answered asked={me}>
              {who => (
                <>
                  <Line name={<b>{who.name}</b>}><Code>{who.account}</Code></Line>
                  {who.teams.map(t => <Line key={t.team} name={<Link to={teamPage(t.team)}>{title(t.team)}</Link>}>{t.role === t.team ? 'member' : t.role}</Line>)}
                  {who.teams.length === 0 && <Quiet>{who.guest ? 'A guest' : 'In no team yet'}</Quiet>}
                  {who.onCall && <Quiet>On call now</Quiet>}
                  <Note>What you may do comes from your teams. A change of a team begins in your terminal: <Code>pave team add</Code></Note>
                </>
              )}
            </Answered>
          </Card>
          <Card title="How it looks" wide={6}><Looks /></Card>
        </Cards>
      </Content>
    </Frame>
  )
}

function Looks() {
  const themes = useApi(appThemeApiRef)
  const [chosen, setChosen] = useState(themes.getActiveThemeId())
  const { isPinned, toggleSidebarPinState } = useSidebarPinState()
  const choices: { id?: string; name: string }[] = [...themes.getInstalledThemes().map(theme => ({ id: theme.id, name: theme.variant === 'dark' ? 'Dark' : 'Light' })), { name: 'Like my computer' }]
  const choose = (id?: string) => { themes.setActiveThemeId(id); setChosen(id) }
  return (
    <>
      <ButtonGroup size="small" color="primary" aria-label="Light or dark">
        {choices.map(({ id, name }) => <Button key={name} variant={id === chosen ? 'contained' : 'outlined'} aria-pressed={id === chosen} onClick={() => choose(id)}>{name}</Button>)}
      </ButtonGroup>
      <div style={{ marginTop: 12 }}>
        <FormControlLabel control={<Switch color="primary" checked={isPinned} onChange={toggleSidebarPinState} />} label="Keep the menu open" />
      </div>
    </>
  )
}
