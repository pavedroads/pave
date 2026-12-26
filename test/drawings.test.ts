// The two drawings of the README, held against the lists that only this code knows. The shared check compares the rest: a picture with its drawing, and a box with the file it leads to.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

describe('the drawings of the README', () => {
  test('each program that main.ts starts has a box, and the box leads to its folder', () => {
    const drawing = read('docs/drawings/programs.drawio'), [, list = ''] = /PROGRAMS = \[(.*?)\]/.exec(read('main.ts')) ?? [], programs = [...list.matchAll(/'([a-z]+)'/g)].map(([, name]) => name!)
    assert.ok(programs.length > 3)
    assert.deepEqual(programs.filter(name => !drawing.includes(`/platform-cli/tree/main/${name}"`)), [], 'docs/drawings/programs.drawio has no box for them')
  })
  test('each step of a release has a box, and each box a step', () => {
    const [, code = ''] = read('releases/releases.ts').split('export function production('), steps = [...code.split(/\n}\n/)[0]!.matchAll(/^\s+case '(\w+)':/gm)].map(([, step]) => step!)
    const drawn = [...read('docs/drawings/release.drawio').matchAll(/ also="([^"]+)"/g)].flatMap(([, names]) => names!.split(' '))
    assert.ok(steps.length > 10)
    assert.deepEqual([...new Set(drawn)].sort(), [...new Set(steps)].sort())
  })
})
