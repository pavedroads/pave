// Run records in the form of the contract, made from what the other answers say, so that every number leads somewhere.
import type { RunRecord, Version } from '../plugin/src/answers.ts'
import { company } from './company.ts'
import { people } from './people.ts'

const id = (name: string) => Object.keys(people).find(key => people[key].name === name) ?? name
const later = (at: string, seconds: number) => new Date(Date.parse(at) + seconds * 1000).toISOString().replace('.000Z', 'Z')

function release(app: string, team: string, v: Version): RunRecord {
  const at = later(v.live, -3600)
  const agreed = v.agreed ? [{ person: id(v.agreed), at: later(at, 420), ...(v.note && { note: v.note }) }] : []
  return {
    record: v.record, ask: 'release', app, team, state: 'done', reason: v.what, ended: v.live,
    asked: { person: id(v.asked), at }, wrote: [{ person: id(v.wrote) }], read: v.read ? [{ person: id(v.read) }] : [], agreed,
    entries: [
      { at, who: id(v.asked), what: 'asked', data: { version: v.version } },
      { at: later(at, 4), who: 'pave', what: 'checked', data: { says: 'no rule says no' } },
      ...agreed.map(yes => ({ at: yes.at, who: yes.person, what: 'agreed', data: { says: `${v.agreed} said yes` } })),
      { at: later(at, 460), who: 'pave', what: 'ten', data: { says: '10 of 100 calls' } },
      { at: later(at, 1150), who: 'pave', what: 'fifty', data: { says: '50 of 100 calls' } },
      { at: later(at, 1830), who: 'pave', what: 'all', data: { says: 'every call' } },
      { at: v.live, who: 'pave', what: 'done', data: { says: `${v.version} is Latest` } },
    ],
  }
}

const alarm = (record: string, app: string | undefined, team: string, at: string, says: string, over: string): RunRecord => ({
  record, ask: 'alarm', app, team, state: 'done', reason: says, ended: over, asked: { person: 'pave', at }, wrote: [], read: [], agreed: [],
  entries: [
    { at, who: 'pave', what: 'rang', data: { says } },
    { at: later(at, 20), who: 'pave', what: 'called', data: { says: 'Chloe Dubois, on call' } },
    { at: over, who: 'pave', what: 'done', data: { says: 'it is over' } },
  ],
})

const byHand = (approve: (record: string) => string): RunRecord[] => [
  {
    record: 'R-1093', ask: 'rollback', app: 'refunds', team: 'checkout', state: 'done', reason: 'INC-209', incident: 'INC-209', ended: '2027-09-15T02:12:41Z',
    asked: { person: 'chloe-dubois', at: '2027-09-15T02:12:00Z' }, wrote: [], read: [], agreed: [],
    entries: [
      { at: '2027-09-15T02:12:00Z', who: 'chloe-dubois', what: 'asked', data: { says: 'refunds from v1.2.0 back to v1.1.0' } },
      { at: '2027-09-15T02:12:02Z', who: 'pave', what: 'checked', data: { says: 'no approval needed: v1.1.0 ran healthy here before' } },
      { at: '2027-09-15T02:12:41Z', who: 'pave', what: 'done', data: { says: 'every call goes to v1.1.0 again' } },
    ],
  },
  {
    record: 'R-1090', ask: 'release', app: 'payouts', team: 'settlement', state: 'open', reason: 'A business can ask for its money on the same day',
    asked: { person: 'chloe-dubois', at: '2027-09-13T15:20:00Z' }, wrote: [{ person: 'chloe-dubois' }], read: [{ person: 'ravi-shah' }], agreed: [],
    waitsFor: 'a yes from Marta or Ravi', since: '2027-09-13T15:20:04Z', usually: 'as long as the yes takes', page: approve('R-1090'),
    entries: [
      { at: '2027-09-13T15:20:00Z', who: 'chloe-dubois', what: 'asked', data: { version: 'v1.4.0', changes: [{ what: 'api: copies', from: 2, to: 3 }] } },
      { at: '2027-09-13T15:20:04Z', who: 'pave', what: 'checked', data: { says: 'no rule says no' } },
    ],
  },
  {
    record: 'E-12', ask: 'exception', app: 'payouts', team: 'settlement', state: 'done', reason: "The new version of the bank's library breaks our file", ended: '2027-03-20T11:05:00Z',
    asked: { person: 'marta-nowak', at: '2027-03-20T10:40:00Z' }, wrote: [], read: [], agreed: [{ person: 'amara-mensah', at: '2027-03-20T11:05:00Z' }],
    entries: [
      { at: '2027-03-20T10:40:00Z', who: 'marta-nowak', what: 'asked', data: { says: 'SEC-04 may wait until 3 April 2027' } },
      { at: '2027-03-20T11:05:00Z', who: 'amara-mensah', what: 'agreed', data: { says: 'Amara Mensah said yes' } },
    ],
  },
  alarm('INC-203', 'payouts', 'security', '2027-09-07T10:12:00Z', 'the key for the bank was read from an unknown place', '2027-09-07T11:40:00Z'),
  alarm('INC-209', 'refunds', 'checkout', '2027-09-15T01:58:00Z', '4 in 100 calls failed since 02:36', '2027-09-15T02:12:00Z'),
  alarm('INC-214', undefined, 'platform', '2027-09-20T13:09:00Z', 'no figures from production since 14:05', '2027-09-20T14:30:00Z'),
]

export function runRecords(approve: (record: string) => string, more: [string, Version][]): Record<string, RunRecord> {
  const all: Record<string, RunRecord> = {}
  for (const [app, { team, why, versions }] of Object.entries(company)) {
    for (const version of versions) all[version.record] = release(app, team, version)
    for (const { name, why: reason, asked, agreed, records } of why) for (const record of records) {
      all[record] ??= {
        record, ask: name === app ? 'create' : 'change', app, team, state: 'done', reason, ended: later(asked.at, 466),
        asked: { person: id(asked.by), at: asked.at }, wrote: [], read: agreed ? [{ person: id(agreed.by) }] : [], agreed: [],
        entries: [
          { at: asked.at, who: id(asked.by), what: 'asked', data: { says: name === app ? `the app ${app}` : name } },
          { at: later(asked.at, 466), who: 'pave', what: 'done', data: { says: 'running in development' } },
        ],
      }
    }
  }
  for (const [app, version] of more) all[version.record] = release(app, company[app].team, version)
  for (const record of byHand(approve)) all[record.record] = record
  return all
}
