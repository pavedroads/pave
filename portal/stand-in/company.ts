// The example company of the slides: five apps, five teams, three partners. All names and figures are invented.
import type { App, Apps, Finding, Goal, Images, Pounds, Reason, Version } from '../plugin/src/answers.ts'

const github = 'https://github.com/pavedroads'
/** Whose code lies where, as the list in `company-org` says it. Pave reads it there, and gives these links. */
const repositories: Record<string, string> = { refunds: 'product-api-refunds', payments: 'product-api-payments', ledger: 'product-api-ledger', payouts: 'product-api-payouts', 'merchant-app': 'product-web-merchant-app', letters: 'product-worker-letters' }
export const codeOf = (app: string, page = '') => `${github}/${repositories[app]}${page}`
/** Whoever types the name of the repository means the app in it. */
export const appIn = (typed: string) => Object.keys(repositories).find(app => repositories[app] === typed) ?? typed
const minutes = 60_000

export type Company = Record<string, {
  team: string
  purpose: string
  tier: string
  made: string
  perDay: number
  failed: number
  /** The figure for "now", and the whole goals of 30 days. */
  goals: Goal[]
  parts: { name: string; type: string; copies?: number; size?: string; pounds: Pounds; asks: string; goals?: Goal[] }[]
  bill: { what: string; pounds: Pounds }[]
  elsewhere: { environment: string; pounds: Pounds }[]
  months: { month: string; pounds: Pounds }[]
  agents?: { runs: number; pounds: Pounds; minutes: number }
  partners: App['partners']
  versions: Version[]
  findings: Finding[]
  why: Reason[]
}>

const parts30 = (perDay: number, goal: number, used: number, is: number): Goal => ({ what: 'answered', goal, is, used, allowed: Math.round(perDay * 30 * (100 - goal) / 100) })
const page = (app: string, version: string) => codeOf(app, `/releases/tag/${version}`)

const refundsV1: Version[] = [
  {
    version: 'v1.1.0', word: 'Older', label: 'minor', what: 'Customers can ask for a refund for 120 days instead of 90', wrote: 'Leila Haddad', read: 'Sofia Marques',
    asked: 'Leila Haddad', agreed: 'Sofia Marques', live: '2027-09-06T13:40:00Z', share: 100, record: 'R-1077', page: page('refunds', 'v1.1.0'),
  },
  {
    version: 'v1.0.0', word: 'Older', label: 'major', what: 'The first version', wrote: 'Leila Haddad', read: 'Sofia Marques',
    asked: 'Leila Haddad', agreed: 'Sofia Marques', live: '2027-03-05T10:20:00Z', share: 100, record: 'R-1058', page: page('refunds', 'v1.0.0'),
  },
]
export const refundsV12: Version = {
  version: 'v1.2.0', word: 'Latest', label: 'minor', what: 'Two refunds for one payment are put together', wrote: 'Owen Price', read: 'Yuki Tanaka',
  asked: 'Owen Price', agreed: 'Sofia Marques', live: '2027-09-13T13:10:00Z', share: 100, record: 'R-1088', page: page('refunds', 'v1.2.0'),
}

export const company: Company = {
  refunds: {
    team: 'checkout', purpose: 'Gives a customer their money back', tier: 'critical', made: '2027-03-04T09:00:00Z', perDay: 57_600, failed: 10,
    goals: [parts30(57_600, 99.9, 311, 99.982), { what: 'slowest', goal: 500, is: 310 }],
    parts: [
      { name: 'api', type: 'api', copies: 3, size: 'small', pounds: 15, asks: '3 copies, small', goals: [parts30(57_600, 99.9, 311, 99.982), { what: 'slowest', goal: 500, is: 310 }] },
      { name: 'sender', type: 'worker', copies: 2, size: 'small', pounds: 8, asks: '2 copies, small', goals: [{ what: 'oldest', goal: 5 * minutes, is: 42_000 }] },
      { name: 'db', type: 'database', size: 'medium', pounds: 9, asks: 'medium, kept for 5 years' },
      { name: 'refund-asked', type: 'topic', pounds: 0, asks: 'a small server of its own, in the shared part' },
    ],
    bill: [{ what: 'running', pounds: 23 }, { what: 'database', pounds: 9 }, { what: 'shared', pounds: 6 }],
    elsewhere: [{ environment: 'production', pounds: 27 }, { environment: 'staging', pounds: 6 }, { environment: 'development', pounds: 5 }],
    months: [{ month: '2027-08', pounds: 33 }, { month: '2027-07', pounds: 33 }, { month: '2027-06', pounds: 32 }],
    agents: { runs: 1, pounds: 6.4, minutes: 47 },
    partners: [{ name: 'partner/card-processor', calls: 5_210, failed: 2, cost: 11 }],
    versions: [refundsV12, ...refundsV1],
    findings: [],
    why: [
      {
        name: 'refunds', what: 'App, critical', why: 'Gives a customer their money back', since: '2027-03-04T09:00:00Z',
        asked: { by: 'Leila Haddad', at: '2027-03-04T09:00:00Z', with: 'pave' }, agreed: { by: 'Sofia Marques', change: 'pull request 1', link: codeOf('refunds', '/pull/1') },
        live: { version: 'v1.0.0', asked: 'Leila Haddad', agreed: 'Sofia Marques' }, rules: { passed: 10, exceptions: 0 }, cost: 38, used: '41 calls a minute', records: ['R-1042', 'R-1058', 'R-1077', 'R-1088'],
      },
      {
        name: 'api', what: 'Answers calls, 3 copies', why: 'merchant-app asks here for a refund and reads how far it is', since: '2027-03-05T10:20:00Z',
        asked: { by: 'Leila Haddad', at: '2027-03-04T09:00:00Z', with: 'pave' }, agreed: { by: 'Sofia Marques', change: 'pull request 1', link: codeOf('refunds', '/pull/1') },
        live: { version: 'v1.0.0', asked: 'Leila Haddad', agreed: 'Sofia Marques' }, rules: { passed: 10, exceptions: 0 }, cost: 15, used: '41 calls a minute', records: ['R-1042', 'R-1058', 'R-1077'],
      },
      {
        name: 'sender', what: 'Works on messages, 2 copies', why: 'Tells the card processor to send the money back', since: '2027-03-05T10:20:00Z',
        asked: { by: 'Leila Haddad', at: '2027-03-04T13:00:00Z', with: 'pave' }, agreed: { by: 'Yuki Tanaka', change: 'pull request 2', link: codeOf('refunds', '/pull/2') },
        live: { version: 'v1.0.0', asked: 'Leila Haddad', agreed: 'Sofia Marques' }, rules: { passed: 10, exceptions: 0 }, cost: 8, used: '4 messages a minute', records: ['R-1045', 'R-1058'],
      },
      {
        name: 'db', what: 'Database, medium, in production', why: 'Remembers every refund', since: '2027-03-05T10:20:00Z',
        asked: { by: 'Leila Haddad', at: '2027-03-04T14:00:00Z', with: 'pave' }, agreed: { by: 'Sofia Marques', change: 'pull request 3', link: codeOf('refunds', '/pull/3') },
        live: { version: 'v1.0.0', asked: 'Leila Haddad', agreed: 'Sofia Marques' }, rules: { passed: 8, exceptions: 0 }, cost: 9, backup: { every: '5 min', tested: '2027-09-01' }, used: '41 calls a minute', records: ['R-1042', 'R-1058'],
      },
      {
        name: 'refund-asked', what: 'Topic', why: 'Holds each refund until sender has worked on it', since: '2027-03-05T10:20:00Z',
        asked: { by: 'Leila Haddad', at: '2027-03-04T13:00:00Z', with: 'pave' }, agreed: { by: 'Yuki Tanaka', change: 'pull request 2', link: codeOf('refunds', '/pull/2') },
        rules: { passed: 8, exceptions: 0 }, used: '4 messages a minute', records: ['R-1045', 'R-1058'],
      },
    ],
  },
  payments: {
    team: 'checkout', purpose: "Takes a customer's payment", tier: 'critical', made: '2027-03-02T09:30:00Z', perDay: 216_000, failed: 38,
    goals: [parts30(216_000, 99.9, 1_190, 99.981), { what: 'slowest', goal: 500, is: 265 }],
    parts: [
      { name: 'api', type: 'api', copies: 3, size: 'medium', pounds: 48, asks: '3 copies, medium', goals: [parts30(216_000, 99.9, 1_190, 99.981), { what: 'slowest', goal: 500, is: 265 }] },
      { name: 'recorder', type: 'worker', copies: 2, size: 'small', pounds: 8, asks: '2 copies, small', goals: [{ what: 'oldest', goal: 5 * minutes, is: 9_000 }] },
      { name: 'db', type: 'database', size: 'medium', pounds: 26, asks: 'medium, kept for 5 years' },
      { name: 'payment-made', type: 'topic', pounds: 0, asks: 'a small server of its own, in the shared part' },
    ],
    bill: [{ what: 'running', pounds: 56 }, { what: 'database', pounds: 26 }, { what: 'shared', pounds: 6 }],
    elsewhere: [{ environment: 'production', pounds: 68 }, { environment: 'staging', pounds: 11 }, { environment: 'development', pounds: 9 }],
    months: [{ month: '2027-08', pounds: 87 }, { month: '2027-07', pounds: 85 }, { month: '2027-06', pounds: 85 }],
    partners: [{ name: 'partner/card-processor', calls: 71_300, failed: 19, cost: 64 }],
    versions: [{
      version: 'v2.3.1', word: 'Latest', label: 'patch', what: 'A lost answer of the card processor is asked for again', wrote: 'Yuki Tanaka', read: 'Leila Haddad',
      asked: 'Yuki Tanaka', agreed: 'Sofia Marques', live: '2027-09-08T10:05:00Z', share: 100, record: 'R-1081', page: page('payments', 'v2.3.1'),
    }],
    findings: [],
    why: [{
      name: 'payments', what: 'App, critical', why: "Takes a customer's payment", since: '2027-03-02T09:30:00Z', asked: { by: 'Sofia Marques', at: '2027-03-02T09:30:00Z', with: 'pave' },
      agreed: { by: 'Yuki Tanaka', change: 'pull request 1', link: codeOf('payments', '/pull/1') }, rules: { passed: 10, exceptions: 0 }, cost: 88, used: '150 calls a minute', records: ['R-1012', 'R-1031', 'R-1081'],
    }],
  },
  ledger: {
    team: 'settlement', purpose: 'Knows whose money is whose', tier: 'critical', made: '2027-03-01T11:00:00Z', perDay: 158_400, failed: 3,
    goals: [parts30(158_400, 99.9, 96, 99.998), { what: 'slowest', goal: 250, is: 118 }],
    parts: [
      { name: 'api', type: 'api', copies: 3, size: 'large', pounds: 162, asks: '3 copies, large', goals: [parts30(158_400, 99.9, 96, 99.998), { what: 'slowest', goal: 250, is: 118 }] },
      { name: 'daily-check', type: 'job', size: 'small', pounds: 3, asks: 'Monday to Friday at 06:00', goals: [{ what: 'finished', goal: 30 * minutes, is: 11 * minutes }] },
      { name: 'db', type: 'database', size: 'medium', pounds: 49, asks: 'medium, kept for 5 years' },
    ],
    bill: [{ what: 'running', pounds: 165 }, { what: 'database', pounds: 49 }, { what: 'shared', pounds: 6 }],
    elsewhere: [{ environment: 'production', pounds: 171 }, { environment: 'staging', pounds: 28 }, { environment: 'development', pounds: 21 }],
    months: [{ month: '2027-08', pounds: 218 }, { month: '2027-07', pounds: 214 }, { month: '2027-06', pounds: 209 }],
    partners: [],
    versions: [{
      version: 'v1.6.0', word: 'Latest', label: 'minor', what: 'An entry can be read by its payment', wrote: 'Ravi Shah', read: 'Marta Nowak',
      asked: 'Ravi Shah', agreed: 'Marta Nowak', live: '2027-08-24T09:30:00Z', share: 100, record: 'R-1069', page: page('ledger', 'v1.6.0'),
    }],
    findings: [],
    why: [{
      name: 'ledger', what: 'App, critical', why: 'Knows whose money is whose', since: '2027-03-01T11:00:00Z', asked: { by: 'Marta Nowak', at: '2027-03-01T11:00:00Z', with: 'pave' },
      agreed: { by: 'Ravi Shah', change: 'pull request 1', link: codeOf('ledger', '/pull/1') }, rules: { passed: 10, exceptions: 0 }, cost: 220, used: '110 calls a minute', records: ['R-1004', 'R-1021', 'R-1069'],
    }],
  },
  payouts: {
    team: 'settlement', purpose: 'Pays each business on the next workday', tier: 'critical', made: '2027-03-01T15:00:00Z', perDay: 11_520, failed: 1,
    goals: [parts30(11_520, 99.9, 12, 99.996), { what: 'slowest', goal: 500, is: 190 }],
    parts: [
      { name: 'api', type: 'api', copies: 2, size: 'small', pounds: 46, asks: '2 copies, small', goals: [parts30(11_520, 99.9, 12, 99.996), { what: 'slowest', goal: 500, is: 190 }] },
      { name: 'desk', type: 'web', copies: 2, size: 'small', pounds: 46, asks: '2 copies, small, only for Settlement', goals: [{ what: 'answered', goal: 99.9, is: 100, used: 0, allowed: 41 }] },
      { name: 'payout-file', type: 'job', size: 'medium', pounds: 28, asks: 'Monday to Friday at 02:30', goals: [{ what: 'finished', goal: 45 * minutes, is: 18 * minutes }] },
      { name: 'db', type: 'database', size: 'small', pounds: 28, asks: 'small, kept for 5 years' },
      { name: 'files', type: 'files', pounds: 18, asks: 'kept for 5 years' },
    ],
    bill: [{ what: 'running', pounds: 120 }, { what: 'database', pounds: 28 }, { what: 'files', pounds: 18 }, { what: 'shared', pounds: 6 }],
    elsewhere: [{ environment: 'production', pounds: 131 }, { environment: 'staging', pounds: 22 }, { environment: 'development', pounds: 19 }],
    months: [{ month: '2027-08', pounds: 170 }, { month: '2027-07', pounds: 166 }, { month: '2027-06', pounds: 166 }],
    partners: [{ name: 'partner/bank', calls: 1, failed: 0, cost: 40 }],
    versions: [{
      version: 'v1.3.2', word: 'Latest', label: 'patch', what: "The file names the business as the bank's list writes it", wrote: 'Chloe Dubois', read: 'Ravi Shah',
      asked: 'Chloe Dubois', agreed: 'Marta Nowak', live: '2027-08-31T14:15:00Z', share: 100, record: 'R-1074', page: page('payouts', 'v1.3.2'),
    }],
    findings: [{
      rule: 'SEC-04', what: 'a serious flaw has had a fix for 11 days. The limit is 14', lastDay: '2027-09-17', fix: 'merge pull request 41, it is ready', ask: 'pave exception request SEC-04', owner: 'Settlement',
    }],
    why: [
      {
        name: 'payouts', what: 'App, critical', why: 'Pays each business on the next workday', since: '2027-03-01T15:00:00Z', asked: { by: 'Marta Nowak', at: '2027-03-01T15:00:00Z', with: 'pave' },
        agreed: { by: 'Ravi Shah', change: 'pull request 1', link: codeOf('payouts', '/pull/1') }, rules: { passed: 9, exceptions: 1 }, cost: 172, used: '8 calls a minute', records: ['R-1006', 'R-1024', 'R-1074'],
      },
      {
        name: 'files', what: 'Files', why: 'Keeps each file we sent to the bank', since: '2027-03-05T09:00:00Z', asked: { by: 'Chloe Dubois', at: '2027-03-02T10:00:00Z', with: 'pave' },
        agreed: { by: 'Ravi Shah', change: 'pull request 4', link: codeOf('payouts', '/pull/4') }, rules: { passed: 8, exceptions: 0 }, cost: 18, used: 'one file each workday', records: ['R-1015', 'R-1024'],
      },
    ],
  },
  'merchant-app': {
    team: 'merchants', purpose: 'Lets a business sign up and see its money', tier: 'critical', made: '2027-03-03T10:00:00Z', perDay: 93_600, failed: 122,
    goals: [parts30(93_600, 99.9, 3_102, 99.889), { what: 'slowest', goal: 500, is: 430 }],
    parts: [
      { name: 'web', type: 'web', copies: 3, size: 'small', pounds: 42, asks: '3 copies, small', goals: [parts30(93_600, 99.9, 3_102, 99.889), { what: 'slowest', goal: 500, is: 430 }] },
      { name: 'assistant', type: 'api', copies: 2, size: 'small', pounds: 16, asks: '2 copies, small', goals: [{ what: 'answered', goal: 99.5, is: 99.92, used: 140, allowed: 890 }] },
      { name: 'db', type: 'database', size: 'small', pounds: 12, asks: 'small, kept for 5 years' },
    ],
    bill: [{ what: 'running', pounds: 58 }, { what: 'database', pounds: 12 }, { what: 'shared', pounds: 6 }],
    elsewhere: [{ environment: 'production', pounds: 59 }, { environment: 'staging', pounds: 9 }, { environment: 'development', pounds: 8 }],
    months: [{ month: '2027-08', pounds: 76 }, { month: '2027-07', pounds: 74 }],
    partners: [{ name: 'partner/identity-check', calls: 64, failed: 1, cost: 22 }],
    versions: [{
      version: 'v3.1.0', word: 'Latest', label: 'minor', what: 'A business sees when its next payout comes', wrote: 'Ines Carvalho',
      asked: 'Ines Carvalho', agreed: 'Sofia Marques', live: '2027-09-02T11:45:00Z', share: 100, record: 'R-1075', page: page('merchant-app', 'v3.1.0'),
    }],
    findings: [],
    why: [{
      name: 'merchant-app', what: 'App, critical', why: 'Lets a business sign up and see its money', since: '2027-03-03T10:00:00Z', asked: { by: 'Ines Carvalho', at: '2027-03-03T10:00:00Z', with: 'pave' },
      agreed: { by: 'Sofia Marques', change: 'pull request 1', link: codeOf('merchant-app', '/pull/1') }, rules: { passed: 10, exceptions: 0 }, cost: 76, used: '65 calls a minute', records: ['R-1018', 'R-1035', 'R-1075'],
    }],
  },
}

export const teams = {
  checkout: { purpose: 'Takes payments, gives money back', lead: 'sofia-marques', buddy: 'settlement', budget: 400 },
  settlement: { purpose: 'Keeps the books, pays businesses out', lead: 'marta-nowak', buddy: 'checkout', budget: 400 },
  merchants: { purpose: 'Looks after the businesses we serve', lead: 'ines-carvalho', buddy: 'checkout', budget: 200 },
  platform: { purpose: 'Builds the paths, and keeps them open', lead: 'tom-okafor', buddy: 'security', budget: 1500 },
  security: { purpose: 'Writes the rules, and looks for what is weak', lead: 'amara-mensah', buddy: 'platform', budget: 500 },
}

export const map: Pick<Apps, 'partners' | 'ways'> = {
  partners: [
    { name: 'partner/bank', purpose: "Pays businesses out, and keeps customers' money" },
    { name: 'partner/card-processor', purpose: 'Takes card payments, and sends money back' },
    { name: 'partner/identity-check', purpose: 'Checks that a business is real' },
  ],
  ways: [
    { from: 'merchant-app', to: 'payments', for: ['read'] },
    { from: 'merchant-app', to: 'refunds', for: ['ask', 'read'] },
    { from: 'merchant-app', to: 'payouts', for: ['read'] },
    { from: 'merchant-app', to: 'partner/identity-check' },
    { from: 'payments', to: 'ledger', for: ['write'] },
    { from: 'payments', to: 'partner/card-processor' },
    { from: 'refunds', to: 'payments', for: ['read'] },
    { from: 'refunds', to: 'ledger', for: ['write'] },
    { from: 'refunds', to: 'partner/card-processor' },
    { from: 'partner/card-processor', to: 'refunds', for: ['reply'] },
    { from: 'payouts', to: 'ledger', for: ['read', 'write'] },
    { from: 'payouts', to: 'partner/bank' },
  ],
}

export const images: Omit<Images, 'asOf'> = {
  images: [
    { name: 'java-25', purpose: 'Runs a program written in Java 25', use: 'base', ends: '2027-09', guess: true, next: 'java-25-debian-14', on: [{ app: 'ledger', team: 'settlement' }, { app: 'payouts', team: 'settlement' }] },
    { name: 'java-25-debian-14', purpose: 'The same Java on the next Debian', use: 'base', ends: '2029-09', guess: true, on: [{ app: 'payments', team: 'checkout' }] },
    { name: 'node-26', purpose: 'Runs a program written for Node 26', use: 'base', ends: '2029-04', on: [{ app: 'refunds', team: 'checkout' }, { app: 'merchant-app', team: 'merchants' }] },
    { name: 'debian-13', purpose: "For type custom, when a program needs a shell or Debian's packages", use: 'base', ends: '2028-08', on: [] },
    { name: 'postgres-18', purpose: 'The database behind the word database', use: 'as-is', ends: '2030-11', on: [] },
    { name: 'nats', purpose: 'The server behind the word topic', use: 'as-is', ends: '2028-06', guess: true, on: [] },
    { name: 'syft', purpose: 'Lists the parts of an image', use: 'tool', ends: '2028-06', guess: true, on: [] },
  ],
  turnedDown: [
    { name: 'Python', why: "One had old open flaws, and our scanner can't read the other", instead: 'type custom on debian-13', lookAgain: 'in January 2028' },
    { name: 'Go', why: 'Ten other images of the same maker stand on the same layers, and would pass for it', instead: 'type custom on debian-13', lookAgain: 'in January 2028' },
  ],
  wish: `${github}/platform-images/issues/new/choose`,
}

export const rules: [string, string][] = [
  ['SEC-01', 'Only images that carry our signature'],
  ['SEC-02', 'A list of parts for every image'],
  ['SEC-03', 'Two people behind every change'],
  ['SEC-04', 'No serious flaw past its limit'],
  ['SEC-05', 'Production kept apart from the rest'],
  ['SEC-06', 'Closed, unless a line opens it'],
  ['SEC-07', 'No root, no extra powers'],
  ['SEC-08', 'Every decision kept, and never edited'],
  ['SEC-09', 'Special access ends by itself'],
  ['SEC-10', 'An approved base, or our own copy'],
]
