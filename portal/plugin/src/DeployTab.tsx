import { Link } from '@backstage/core-components'
import { Fragment } from 'react'
import type { App, Place } from './answers'
import { usePave } from './ask'
import { appPage, useApp } from './entity'
import { Answered, Big, Card, Cards, Code, Figures, Health, Line, Note, Quiet } from './look'
import { large, moment, sentence, waits, wellIn } from './words'

/** The way of a version, and how it gets from one place to the next. */
const way: [environment: string, how: (app: string) => JSX.Element][] = [
  ['development', () => <>Each change comes here by itself, as soon as it is on main.</>],
  ['staging', () => <>Comes by itself when it runs well in development.</>],
  ['production', app => <>Comes when somebody asks and somebody else agrees: <Code>pave release promote {app}</Code></>],
]

/**
 * Which version runs where, and since when. OpenRiti's own page stood here before. Its buttons write past Git, so nobody
 * may press them, and its time is the one when the place was made, however many versions came since.
 */
export function DeployTab() {
  const { app, part } = useApp()
  const asked = usePave<App>(`/v1/apps/${app}`)
  return (
    <Answered asked={asked}>
      {({ asOf, runs }) => (
        <>
          <Cards>
            <Figures card={runs} asOf={asOf}>
              {({ places }) => way.map(([environment, how]) => (
                <Card key={environment} title={large(environment)} wide={4}>
                  {places.filter(place => place.environment === environment).map(place => <Here key={place.version ?? ''} place={place} asOf={asOf} />)}
                  <Note>{how(app)}</Note>
                </Card>
              ))}
            </Figures>
          </Cards>
          <Note>
            {part && `All parts of ${app} have the same version. `}
            What is new in a version, who wrote it and who agreed: <Link to={`${appPage(app)}/releases`}>Releases</Link>. Something is wrong with the new one? <Code>pave release rollback {app}</Code>
          </Note>
        </>
      )}
    </Answered>
  )
}

function Here({ place, asOf }: { place: Place; asOf: string }) {
  if (!place.version) return <Quiet>Waits for {place.waitsFor ?? 'a version'}</Quiet>
  const some = place.share !== undefined && place.share < 100, says = place.says ?? (place.waitsFor && waits(place.waitsFor))
  return (
    <Fragment>
      <Line mark={<Health healthy={wellIn(place)} />} name={<Big beside={some && `${place.share} of 100 calls`}>{place.version}</Big>} />
      {says ? <Quiet>{sentence(large(says))}</Quiet> : place.since && <Quiet>{some ? 'So' : 'Runs well'} since {moment(place.since, asOf)}.</Quiet>}
    </Fragment>
  )
}
