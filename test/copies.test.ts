import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)

test('nobody changed a file that belongs to another repository', () => {
  const lines = readFileSync(new URL('COPIES', root), 'utf8').split('\n').filter(line => line && !line.startsWith('#')).map(line => line.split(/\s+/))
  assert.ok(lines.length > 0)
  for (const [path, source, , sum] of lines) assert.equal(createHash('sha256').update(readFileSync(new URL(path, root))).digest('hex'), sum, `${path} belongs to ${source}. Change it there`)
})
