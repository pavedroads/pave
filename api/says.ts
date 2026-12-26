// What happened to an ask, in words. The command, the portal and `pave why` show this sentence, so nobody reads a word of ours such as `name-is-yours`.
// It is written together with the entry, as the contract of `company-specs` shows it (data.says), and never changed afterwards.
import { called } from './rights.ts'
import { clock } from './stands.ts'
import { TASK_SAYS } from './tasks-say.ts'

type Data = Record<string, any>
const large = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
type Say = (data: Data, who: string) => string | undefined
/** 08:12, and with its day when that was not today. */
const moment = (at: string): string => { const day = (time: number) => new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' }), then = Date.parse(at); return `${clock(then)}${day(then) === day(Date.now()) ? '' : ` on ${day(then)}`}` }

/** What the release controller calls its steps, and what a person reads. */
const CALLS: Record<string, (data: Data) => string> = {
  new: ({ version }) => `${version} is on its way to the cluster`,
  closed: ({ version }) => `${version} starts in production. No call gets to it until it was healthy for ten minutes`,
  starting: ({ version }) => `${version} starts beside the version that customers use`,
  ten: () => '10 of 100 calls', fifty: () => '50 of 100 calls', all: () => 'every call',
  settling: ({ version }) => `30 minutes without a fault. The copies of the old version change to ${version} now`,
  moving: ({ version }) => `${version} takes the place of the old version`,
  latest: ({ version }) => `${version} has every call for good`,
  silent: () => 'nobody calls it now, so nothing can be compared yet',
  // Where the calls go, and why, stands in the line that ends the release.
  back: ({ version }) => `no call goes to ${version} any more`, returning: () => 'every call goes back to the version before', returned: () => 'every call is back at the version before', retired: () => 'nothing of it runs any more',
}

export const SAYS: Record<string, Say> = {
  ...TASK_SAYS,
  // a new app
  'name-is-yours': () => 'the name is yours',
  'repository-ready': ({ repository }) => `repository ready: ${repository}`,
  'first-files': () => 'first files are in it, and the first build begins',
  runs: ({ version }) => `${version} runs in development`,
  // a merged change on its way to staging
  'proofs-count': () => 'built and signed by our own build',
  'asked-for-development': ({ version }) => `${version} goes to development`,
  'asked-for-staging': ({ version }) => `${version} goes to staging`,
  healthy: ({ version, environment }) => `${version} runs in ${environment} and is healthy`,
  'asked-for-preview': () => 'its test copy starts',
  'asked-porthos': () => 'Porthos looks at the image',
  ready: () => 'Porthos found nothing that holds it up',
  holds: () => 'Porthos found something that holds it up',
  // a person
  agreed: ({ note }, who) => `${who} said yes${note ? ` (${note})` : ''}`,
  'said-no': ({ reason }, who) => `${who} said no${reason ? `: ${reason}` : ''}`,
  'took-back': (_, who) => `${who} took it back`,
  'not-me': (_, who) => `${who} says it was not them`,
  // a release, and the way back
  'agreed-and-merged': ({ version }) => `Git names ${version} for production`,
  published: ({ version }) => `${version} has its tag and its page`,
  calls: data => { const says = CALLS[data.step]?.(data) ?? data.text; return says && data.since ? `${says}, since ${moment(data.since)}` : says },
  latest: ({ version, reach }) => `${version} is Latest${reach ? `. ${large(reach)}` : ''}`,
  ordered: ({ do: what }) => ({ rollback: 'the release controller has the order to go back', 'go-on': 'the release controller has the order to go on' } as Data)[what] ?? 'the order is given',
  'calls-went-back': ({ to }) => `every call goes to ${to} again`,
  'git-names-it': () => 'Git names it too',
  'stays-stopped': ({ environment }) => `it stays stopped in ${environment}`,
  'goes-on': ({ environment }) => `it goes on in ${environment}`,
  // a version of one of our own tools
  signed: ({ version }) => `our shared build signed ${version}`,
  compared: ({ version }) => `Pave compared all of ${version} by itself: its commit, each digest and each signature`,
  'told-users': ({ places }) => `the new version is asked for in ${(places ?? []).join(' and ') || 'each place that names it'}`,
  // a secret
  taken: ({ environment }) => `the letterbox of ${environment} has it, and nobody else could open it`,
  // files, rights and doors
  merged: () => 'it is on main', 'line-stayed': ({ person }) => `the line of ${called(person)} never left company-org, so nothing has to come back`, moved: ({ from, to }) => `it moved from ${called(from)} to ${called(to)}`, retired: () => 'it is retired, and its name is never given again',
  blocked: () => 'no cluster starts this image any more', told: () => 'whoever answers for it was told', 'not-told': () => 'nobody could be told', copied: ({ repository }) => `${repository} has its copy`, closed: () => 'no call gets in any more',
  unblocked: () => 'the clusters may start this image again',
  waits: ({ for: what }) => `waits for ${what}`,
  // the site of a wiki, and a card in an Inbox
  online: () => 'the new pages are online',
  'card-written': ({ repository, issue }) => `a card about it stands in ${repository}, number ${issue}`,
}

/** The sentence for one entry. Nothing when the ask itself says it, or when somebody wrote a sentence already. `named`: what people call whoever did it. */
export function saysOf(what: string, data: Data, who: string, named: (who: string) => string = called): string | undefined {
  if (data.says) return data.says
  const say = SAYS[what]?.(data, named(who)) ?? data.text
  return typeof say === 'string' && !/\bundefined\b/.test(say) ? say : undefined
}
