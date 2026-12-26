// The example company in short, as it stands in our own repositories.
/** A day so many days from today. Whoever is on call or a guest here stays so on whatever day the tests run. */
export const day = (from: number): string => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10)
/** The Monday after that day. */
const monday = (from: number): string => day(from + 8 - (new Date(day(from)).getUTCDay() || 7))
export const GUEST_UNTIL = day(25), PARTNER_ENDS = day(363)
const team = (name: string, purpose: string, budget: string, members: string, more = '') => `apiVersion: pavedroads.dev/v1\nkind: Team\nname: ${name}\npurpose: ${purpose}\nlead: ${/[a-z-]+/.exec(members)![0]}\nbuddy: ${name === 'checkout' ? 'settlement' : 'checkout'}\nbudget: ${budget} a month\ninvented: true\n${more}members: {${members}}\n`

export const ORG: Record<string, string> = {
  'accounts.yaml': 'a-real-account: 12345678\n',
  'strong-accounts.yaml': 'github: {platform: a-real-account, security: no second person}\n',
  'rota.yaml': '2026-12-21: {first: chloe-dubois, second: mateo-ruiz}\n' + monday(14) + ': {first: yuki-tanaka, second: mateo-ruiz}\n',
  'guests.yaml': `an-auditor: {reason: yearly audit, until: ${GUEST_UNTIL}}\n`,
  'repositories.yaml': 'platform-cli: platform\ncompany-org: platform\nplatform-deployments: platform\nsecurity-guardrails: security\nplatform-archetypes: platform\nsecurity-scanning: security\nproduct-api-payments: checkout\nproduct-api-payouts: settlement\nproduct-api-old-app: {team: checkout, retired: 2026-11-01}\n',
  'teams/checkout.yaml': team('checkout', 'Takes payments, gives money back', '£400', 'sofia-marques: approver, yuki-tanaka: approver, leila-haddad: engineer, owen-price: engineer, ben-whitfield: product'),
  'teams/settlement.yaml': team('settlement', 'Pays businesses out', '£400', 'marta-nowak: approver, chloe-dubois: approver, ravi-shah: engineer'),
  'teams/platform.yaml': team('platform', 'Keeps the roads', '£1,500', 'mateo-ruiz: platform, tom-fischer: platform'),
  'teams/security.yaml': team('security', 'Keeps us safe', '£300', 'daniel-okafor: security, amara-nwosu: security'),
}

export const VERSIONS = 'v1.3.0: {api: 3.1.0, web: 3.1.0, worker: 2.0.4, job: 1.3.0, custom: 1.0.2, database: 1.6.2, topic: 1.2.0, files: 1.1.0}\n'
export const ARCHETYPES: Record<string, string> = {
  'versions.yaml': VERSIONS,
  'start/node/app.yaml': 'apiVersion: pavedroads.dev/v1\nkind: App\nname: starter-app\nowner: starter-team\npurpose: Purpose of the app\ntier: starter-tier\ndata: starter-data\ncomponents:\n  starter-type:\n    type: starter-type\n',
  'start/node/.github/workflows/ci.yml': 'jobs: {app: {uses: pavedroads/platform-workflows/.github/workflows/app.yml@v1.3.0}}\n', 'start/node/package.json': '{"name": "starter-app"}\n', 'start/node/build/left.txt': 'never taken\n',
  'start/node/types/job/app.yaml': 'apiVersion: pavedroads.dev/v1\nkind: App\nname: starter-app\nowner: starter-team\npurpose: Purpose of the app\ntier: starter-tier\ndata: starter-data\ncomponents:\n  starter-type:\n    type: job\n    schedule: by hand\n    uses: [db]\n    objectives: {within: 10 minutes}\nresources:\n  db: {type: database, purpose: Which days are done, keep: 1 year}\n',
  'start/node/types/api/src/main.ts': "console.log('starter-app answers')\n", 'start/node/types/worker/src/main.ts': "console.log('starter-app works')\n",
}
export const GUARDRAILS: Record<string, string> = {
  'rules/sec-01.yaml': 'apiVersion: pavedroads.dev/v1\nkind: Rule\nname: sec-01\nowner: security\nsays: Only images that carry our signature\n',
  'rules/sec-04.yaml': 'apiVersion: pavedroads.dev/v1\nkind: Rule\nname: sec-04\nowner: security\nsays: No serious flaw past its limit\n',
  'build-versions.yaml': 'app: [v1.3.0]\ntool: [v1.3.0]\nrepository: [v1.3.0]\n', 'blocked.yaml': '[]\n',
  'partners/card-processor.yaml': "apiVersion: pavedroads.dev/v1\nkind: Partner\nname: card-processor\nowner: security\npurpose: Takes card payments, and sends money back\naddresses:\n  staging: [test.cards.example]\n  production: [api.cards.example]\nopenTo:\n  payments:\n    sends: [amount, token]\n    ends: " + PARTNER_ENDS + "\n    record: P-3\n",
}
/** The app.yaml of refunds, or of another app, in short. */
export const appFile = (name = 'refunds', owner = 'checkout', more = '    settings: {REFUND_WINDOW_DAYS: 90}\n    secrets: [CARD_PROCESSOR_KEY]\n'): string =>
  `apiVersion: pavedroads.dev/v1\nkind: App\nname: ${name}\nowner: ${owner}\npurpose: Gives a customer their money back\ntier: critical\ndata: confidential\ncomponents:\n  api:\n    type: api\n${more}`
