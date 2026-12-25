// What our pages ask Pave, and every field they read. One call fills one page.
// This list is what the pages need from the API: nothing else is read, and a missing field never breaks a page.

/** Always UTC: "2027-09-14T08:00:00Z". The pages show London time, as every record does. */
export type Time = string
/** Pounds a month, if nothing else is said. */
export type Pounds = number
/** A name of an app, or "partner/bank". */
export type Name = string

/**
 * A card is one of three things.
 * Figures: they may carry `at`, and `silent` when nothing newer comes. Then the page shows them with their time.
 * Nothing yet: `waitsFor` ends the sentence "Waits for ...".
 * Not for this person: `no` is the whole sentence.
 */
export type Card<Figures> = (Figures & { at?: Time; silent?: Silent }) | { waitsFor: string } | { no: string }
/** Whose turn it is while a source is silent. */
export type Silent = { turn: string; incident?: string }

/** Every answer that is not 200. `message` is always there, the rest when it helps. */
export type Refusal = {
  message: string
  page?: string
  hint?: string
  rule?: string
  limit?: string
  fix?: string
  ask?: string
  owner?: string
  incident?: string
  done?: string
  notYet?: string
}

/** GET /v1/me: who this person is here. */
export type Me = {
  account: string
  name: string
  teams: { team: string; role: string }[]
  onCall?: boolean
  guest?: { reason: string; until: string }
}

/** GET /v1/waiting: every ask that waits for a yes of this person. `page` is where the yes is given. */
export type Waiting = { waits: { record: string; what: string; app?: Name; since: Time; page: string }[] }

/** GET /v1/apps: the map, and the list of teams. */
export type Apps = {
  asOf: Time
  apps: { name: Name; team: string; purpose: string }[]
  partners: { name: Name; purpose: string }[]
  teams: { name: string; purpose: string; lead: string }[]
  /** One for each opening that both sides agreed to (`openTo` and `calls`). */
  ways: { from: Name; to: Name; for?: string[] }[]
}

/** GET /v1/apps/{app}: the overview, the same answer as `pave app status`. */
export type App = {
  asOf: Time
  name: Name
  team: string
  tier: string
  purpose: string
  runs: Card<{ places: Place[] }>
  promise: Card<{ days: number; goals: Goal[] }>
  calls: Card<{ perMinute: number; answered: number; failed: number; points: Point[] }>
  parts: Part[]
  cost: Card<Bill>
  lastChange: Card<Change>
  porthos: Card<{ ready: boolean; looked: Time; open?: number }>
  /** Without figures: Pave knows only that the app may call this partner. */
  partners: { name: Name; calls?: number; failed?: number; cost?: Pounds }[]
  links: { board?: string; wiki?: string; runbook?: string; code?: string }
  /** What is under way, for example a database that is being made. */
  open?: { ask?: string; waitsFor: string; since?: Time; usually?: string; record: string }[]
  /** Set when this person may not read the logs. The Logs tab then shows this sentence and nothing else. */
  logs?: { no: string }
}
/** `says` is a whole sentence about this place, `waitsFor` ends "Waits for ...". `since`: from then on it runs as it does now. */
export type Place = { environment: string; version?: string; commit?: string; healthy?: boolean; waitsFor?: string; says?: string; share?: number; since?: Time }
/** `answered` in percent, `slowest` (1 in 100), `oldest` (message) and `finished` (job) in milliseconds. */
export type Goal = {
  what: 'answered' | 'slowest' | 'oldest' | 'finished'
  goal: number
  is?: number
  /** Failures that the goal allows in these days, and how many of them are used. */
  allowed?: number
  used?: number
}
/** One for each half hour: calls a minute, and how many of them failed until the next point. */
export type Point = { at: Time; perMinute: number; failed: number }
/** `paused` is the run record with which somebody stopped it. */
export type Part = { name: string; type: string; healthy?: boolean; copies?: number; size?: string; cost?: Pounds; goals?: Goal[]; paused?: string; copied?: Card<{ at: Time }> }
export type Bill = { total: Pounds; estimated?: boolean; lines: { what: string; pounds: Pounds }[] }
export type Change = Yes & {
  version?: string
  at: Time
  record: string
  back?: Back
}
/** Who asked, who agreed, and what is to be said about that: "no second person" or "rehearsal". An empty `asked` is not known. */
export type Yes = { asked: string; agreed?: string; note?: string }
export type Back = { at: Time; by: string; incident?: string; record: string }

/** GET /v1/apps/{app}/cost */
export type Cost = {
  asOf: Time
  bill: Card<Bill>
  places: { environment: string; pounds: Pounds }[]
  parts: { name: string; what: string; pounds: Pounds }[]
  months: { month: string; pounds: Pounds }[]
  partners: { name: Name; pounds: Pounds }[]
  /** What agents did for this app this month. `runs: 0` says that none did, a missing one that nobody knows yet. */
  agents?: { runs: number; pounds: Pounds; minutes: number }
  budget: Card<{ team: string; used: Pounds; limit: Pounds }>
  /** Our figure for a past month against the real bill, in percent. */
  checked?: { month: string; billHigherBy: number }
}

/** GET /v1/apps/{app}/objectives */
export type Objectives = {
  asOf: Time
  days: number
  parts: { name: string; type: string; goals: Card<{ goals: Goal[] }>; calledWhen: string }[]
  onCall: Card<{ name: string; until?: Time }>
  /** Alarms of these days, the newest first. */
  alarms: { at: Time; what: string; incident: string; over?: Time }[]
}

/** GET /v1/apps/{app}/releases */
export type Releases = {
  asOf: Time
  /** What is on main and not out yet. */
  next?: {
    version: string
    label: string
    changes: { what: string; wrote?: string; read?: string; change?: string }[]
    /** One sentence: "Waits for a yes from Sofia Marques or Yuki Tanaka", "Can go to production". */
    says: string
    record?: string
    /** The page where the yes is given, when one is asked for. */
    yes?: string
  }
  versions: Version[]
}
export type Version = Yes & {
  version: string
  word: 'Latest' | 'Pre-release' | 'Older'
  label: string
  what: string
  wrote: string
  read?: string
  live: Time
  /** How far its calls came, in percent. */
  share: number
  record: string
  page?: string
  back?: Back
}

/** GET /v1/apps/{app}/security */
export type Security = {
  asOf: Time
  porthos: Card<{ ready: boolean; version?: string; looked: Time; until?: Time }>
  findings: Card<{ list: Finding[] }>
  exceptions: { rule: string; record: string; reason: string; protects: string; ends: string }[]
  rules: Card<{ list: { rule: string; says: string; answer: 'passed' | 'exception' | 'open' }[] }>
}
export type Finding = { rule: string; what: string; lastDay: string; fix?: string; ask?: string; owner: string }

/** GET /v1/records?about={app}: the same answer as `pave why refunds`. With `about=refunds/db` it holds one part. */
export type Why = {
  asOf: Time
  parts: Reason[]
}
export type Reason = {
  /** The name of the app itself, or of one of its parts. */
  name: string
  what: string
  why: string
  since?: Time
  asked: { by: string; at: Time; with?: string }
  agreed?: { by: string; change?: string; link?: string }
  live?: Yes & { version: string }
  rules?: { passed: number; exceptions: number }
  cost?: Pounds
  backup?: { every: string; tested?: string }
  used?: string
  records: string[]
}

/** GET /v1/records/{record}: one ask and its whole story, as it is right now. A person is an account here: "leila-haddad". */
export type RunRecord = {
  record: string
  /** One word: create, release, rollback, change, alarm ... */
  ask: string
  app?: Name
  team?: string
  state: 'open' | 'done' | 'refused' | 'taken-back' | 'failed' | 'gone-back'
  asked: Somebody
  wrote: Somebody[]
  read: Somebody[]
  agreed: Somebody[]
  reason?: string
  incident?: string
  ended?: Time
  /** Where the thing answers, once it runs. */
  address?: string
  /** These three only while it is open. */
  waitsFor?: string
  since?: Time
  usually?: string
  /** While it waits for a yes, the page where that is given: ".../requests/R-1077". It may come in either field. */
  yes?: string
  page?: string
  entries: { at: Time; who: string; what: string; data?: { says?: string; version?: string; changes?: { what: string; from?: string | number; to?: string | number }[] } }[]
}
export type Somebody = { person: string; at?: Time; agent?: string; note?: string }

/** GET /v1/teams/{team} */
export type Team = {
  asOf: Time
  name: string
  purpose: string
  buddy?: string
  /** `away` is the first day back. `accepted: false`: GitHub still waits for them to say yes to its invitation. */
  people: { name: string; role: string; lead?: boolean; onCall?: boolean; away?: string; accepted?: boolean }[]
  budget: Card<{ used: Pounds; limit: Pounds }>
  /** `version` is the one with most of the calls, `share` how many of 100 it has, and `says` what is beside it or was taken back. */
  apps: { name: Name; version?: string; healthy?: boolean; share?: number; says?: string; keepsPromise?: boolean; cost?: Pounds; waitsFor?: string }[]
  waits: Card<{ list: { what: string; since: Time; who: string[]; record: string; yes: string }[] }>
  morning: Card<{ list: Morning[] }>
  links: { board?: string; wiki?: string }
}
export type Morning = {
  kind: 'alarm' | 'put-aside' | 'update' | 'finding' | 'merged'
  what: string
  app?: Name
  link?: string
  /** Only for `put-aside`: the message that a person can send again or drop. */
  message?: string
}

/** GET /v1/images: the images of others that we may use, and those that we turned down. */
export type Images = {
  asOf: Time
  images: {
    name: string
    purpose: string
    /** `base`: apps stand on it. `tool`: helps while building or looking. `as-is`: runs unchanged. */
    use: 'base' | 'tool' | 'as-is'
    /** The month in which its maker stops mending it: "2027-09". It counts to its last day. */
    ends: string
    /** The maker has named no month yet. */
    guess?: boolean
    /** The image that follows. */
    next?: string
    /** Who stands on it. */
    on: { app: Name; team: string }[]
  }[]
  turnedDown: { name: string; why: string; instead: string; lookAgain: string }[]
  /** Our form "a wish". */
  wish?: string
}

/**
 * POST /v1/messages/{message}/again and POST /v1/messages/{message}/drop with {"reason": "..."}.
 * The only thing that our pages ask Pave to do. Each carries an `Idempotency-Key`. A no is a `Refusal`.
 */
export type Accepted = { record: string }
