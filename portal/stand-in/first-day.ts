// What Pave answers on its very first day: it knows what stands in Git and who asked, but no figures yet.
// Whatever the contract lets it leave out is left out here, so that a test sees whether our pages still hold.
import type { App, Apps, Card, Cost, Goal, Objectives, Releases, RunRecord, Security, Team, Why } from '../plugin/src/answers.ts'

const figures = { waitsFor: 'the figures of this app' }
const look = { waitsFor: 'the first look of Porthos' }
const onlyGoals = (card: Card<{ goals: Goal[] }>) => ({ goals: 'goals' in card ? card.goals.map(({ what, goal }) => ({ what, goal })) : [] })

export const firstDay = {
  apps: (all: Apps): Apps => ({ ...all, ways: all.ways.filter(way => way.from === 'refunds' && way.to === 'payments'), apps: all.apps.map(app => (app.name === 'refunds' ? app : { ...app, purpose: '' })) }),
  app: (app: App): App => ({
    ...app, tier: '', promise: figures, calls: figures, links: { code: app.links.code },
    parts: app.parts.map(({ name, type, copies }) => ({ name, type, copies })),
    partners: app.partners.map(({ name }) => ({ name })),
    open: [{ record: 'R-1088', waitsFor: 'v1.2.0 gets 10 of 100 calls', usually: '' }],
  }),
  cost: ({ agents, ...cost }: Cost): Cost => ({ ...cost, months: [], partners: [] }),
  objectives: (all: Objectives): Objectives => ({ ...all, alarms: [], onCall: { name: 'Chloe Dubois' }, parts: all.parts.map((part, n) => ({ ...part, goals: n === 0 ? onlyGoals(part.goals) : { goals: [] } })) }),
  releases: ({ asOf, versions }: Releases): Releases => ({
    asOf, next: { version: 'v1.3.0', label: 'minor', says: 'Runs in staging.', changes: [] },
    versions: versions.map(({ read, ...version }, n) => (n === 0 ? version : { ...version, wrote: '', asked: '', agreed: undefined, live: '', record: '' })),
  }),
  security: ({ asOf }: Security): Security => ({ asOf, porthos: { ready: true, looked: asOf }, findings: look, exceptions: [], rules: look }),
  why: (why: Why): Why => ({ ...why, parts: why.parts.map(({ name, what }) => ({ name, what, why: '', asked: { by: 'before Pave', at: '' }, records: [] })) }),
  team: (team: Team): Team => ({
    ...team, morning: { waitsFor: 'its first morning, at 09:00' }, links: {},
    apps: team.apps.map(({ keepsPromise, ...app }) => app),
    people: team.people.map((person, n) => (n === 0 ? person : { ...person, accepted: false, away: '2027-09-20' })),
  }),
  record: ({ page, ...record }: RunRecord): RunRecord => ({ ...record, yes: page, page: `http://portal.pavedroads.localhost/records/${record.record}` }),
}
