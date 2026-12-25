// The repository `platform-agents` in short: one card, what it is told, and the result of its tests.
export const card = (name = 'upkeep', more: Record<string, string> = {}): string => {
  const lines: Record<string, string> = {
    owner: 'platform', purpose: 'Keeps packages and images current', lead: 'tom-fischer', ends: '2099-03-31', model: '{name: stand-in-1, partner: model-maker, instructions: v1}',
    may: '[read-code, open-pull-request, run-checks, merge]', levels: '{update-dependencies: {checkout: 3, settlement: 2}}', limits: '{tries: 3, time: 30 minutes, budget: £2 a task}', handsOverTo: 'app-owner', ...more,
  }
  return `apiVersion: pavedroads.dev/v1\nkind: Agent\nname: ${name}\n${Object.entries(lines).map(([key, value]) => `${key}: ${value}`).join('\n')}\n`
}
export const AGENTS: Record<string, string> = { 'upkeep/agent.yaml': card(), 'upkeep/instructions/v1.md': 'You keep the packages of one app current.\n', 'model/models.yaml': 'stand-in-1: {partner: model-maker}\n' }
