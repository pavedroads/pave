// The page for an address that leads nowhere. Backstage's own says that somebody dropped the microphone.
import { Content, Header, Link, Page as Frame } from '@backstage/core-components'
import Typography from '@material-ui/core/Typography'
import { Card, Cards } from './look'

export const NotHere = () => (
  <Frame themeId="home">
    <Header title="There is no page here" subtitle={window.location.pathname} />
    <Content>
      <Cards>
        <Card title="Where to now?">
          <Typography>There may be a slip in the address, or what stood here is gone. <Link to="/">Home</Link> · <Link to="/catalog">Catalog</Link> · <Link to="/teams">Teams</Link> · <Link to="/records">Run records</Link></Typography>
        </Card>
      </Cards>
    </Content>
  </Frame>
)
