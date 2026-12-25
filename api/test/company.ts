// The example company in short, as it stands in our own repositories.
const team = (name: string, purpose: string, budget: string, members: string, more = '') => `apiVersion: pavedroads.dev/v1\nkind: Team\nname: ${name}\npurpose: ${purpose}\nlead: ${/[a-z-]+/.exec(members)![0]}\nbudget: ${budget} a month\ninvented: true\n${more}members: {${members}}\n`

export const ORG: Record<string, string> = {
  'accounts.yaml': 'a-real-account: 12345678\n',
  'strong-accounts.yaml': 'github: {platform: a-real-account, security: no second person}\n',
  'rota.yaml': '2026-12-21: {first: chloe-dubois, second: mateo-ruiz}\n2027-01-04: {first: yuki-tanaka, second: mateo-ruiz}\n',
  'guests.yaml': 'an-auditor: {reason: yearly audit, until: 2027-01-20}\n',
  'repositories.yaml': 'pave: platform\norg: platform\ndeployments: platform\nguardrails: security\ngolden-paths: platform\nporthos: security\npayments: checkout\npayouts: settlement\nold-app: {team: checkout, retired: 2026-11-01}\n',
  'teams/checkout.yaml': team('checkout', 'Takes payments, gives money back', '£400', 'sofia-marques: approver, yuki-tanaka: approver, leila-haddad: engineer, owen-price: engineer, ben-whitfield: product'),
  'teams/settlement.yaml': team('settlement', 'Pays businesses out', '£400', 'marta-nowak: approver, chloe-dubois: approver, ravi-shah: engineer'),
  'teams/platform.yaml': team('platform', 'Keeps the roads', '£1,500', 'mateo-ruiz: platform, tom-fischer: platform'),
  'teams/security.yaml': team('security', 'Keeps us safe', '£300', 'daniel-okafor: security, amara-nwosu: security'),
}
