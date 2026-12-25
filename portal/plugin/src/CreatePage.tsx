// OpenRiti's own page here has forms that write into OpenRiti. With us every app begins in Git, through Pave.
import { Content, Header, Page as Frame } from '@backstage/core-components'
import { Card, Cards, Code, Note, Rows } from './look'

const commands: [string, string, string][] = [
  ['An app', 'pave app create NAME --type api', 'its repository product-api-NAME, build, pages and rules, in minutes'],
  ['A part of an app', 'pave app add NAME --type worker', 'also database, topic, files, job and web'],
  ['A secret', 'pave secret set APP/NAME --env staging', 'the value is locked on your computer'],
  ['A release', 'pave release promote APP', 'an approver says yes, then the calls move step by step'],
  ['A team', 'pave team create NAME --buddy TEAM', 'its people, its wiki and its board'],
]

export const CreatePage = () => (
  <Frame themeId="home">
    <Header title="Create" subtitle="One command each. Pave asks the rest" />
    <Content>
      <Cards>
        <Card title="In your terminal">
          <Rows head={['You want', 'You type', 'You get']} rows={commands.map(([want, type, get]) => [<b>{want}</b>, <Code>{type}</Code>, get])} />
          <Note>With <Code>--plan</Code> at the end Pave only says what it would do. Nothing is made.</Note>
        </Card>
      </Cards>
    </Content>
  </Frame>
)
