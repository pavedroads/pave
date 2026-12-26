import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { isTakenForApps, tools } from '@pavedroads/specs/words'
import { parse } from 'yaml'

const root = new URL('../', import.meta.url), read = (path: string) => readFileSync(new URL(path, root), 'utf8')
/** All that runs, without the tests and the programs that play somebody. */
const code = ['main.ts', ...['api', 'cells', 'command', 'releases', 'tables', 'portal/plugin/src'].flatMap(folder => readdirSync(new URL(folder, root), { recursive: true, encoding: 'utf8' }).filter(path => /\.tsx?$/.test(path) && !/(^|\/)(test|node_modules)\//.test(path)).map(path => `${folder}/${path}`))]

test('One place knows which repository belongs to which app: no other line builds the name of a repository or takes one apart', () => {
  assert.ok(code.length > 80, `${code.length} files`)
  // The two words of `company-specs`, a name that begins with product- or app-, and an address on GitHub or in the store of images that is put together from a name.
  const forms = [/\bappRepository\b/, /\bappOf\b/, /[`'"/^](?:product|app)-(?=[$`'"([\\])/, /github\.com\/pavedroads\/\$\{(?!repository\}\/actions\/workflows\/)/, /ghcr\.io\/pavedroads\/\$\{/]
  const found = code.filter(path => path !== 'api/apps.ts').flatMap(path => read(path).split('\n').flatMap((line, n) => (forms.some(form => form.test(line)) ? [`${path}:${n + 1}: ${line.trim().slice(0, 160)}`] : [])))
  assert.deepEqual(found, [], 'ask api/apps.ts instead')
  assert.ok(forms.slice(0, 2).every(form => form.test(read('api/apps.ts'))), 'and there it is asked')
})

test('No app can be called like a program of ours: its image would lie in the place of ours', () => {
  const programs = Object.keys(parse(read('tool.yaml')).images)
  assert.ok(programs.includes('portal'))
  for (const name of programs) assert.ok(isTakenForApps(name), `${name} is in tool.yaml, and neither in \`tools\` (${tools.join(', ')}) nor in \`programs\` of company-specs`)
})
