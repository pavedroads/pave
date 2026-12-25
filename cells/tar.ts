// Reads the archives that Flux makes of a repository or a package. They hold small text files, and nothing is written to a disk.
import { gunzipSync } from 'node:zlib'

const LARGEST = 50_000_000

export function untar(packed: Uint8Array): Map<string, string> {
  const data = gunzipSync(packed, { maxOutputLength: LARGEST })
  const files = new Map<string, string>()
  let long = ''
  for (let at = 0; at + 512 <= data.length;) {
    const field = (from: number, size: number) => data.subarray(at + from, at + from + size).toString('utf8').split('\0')[0]
    if (field(0, 100) === '') break
    const size = parseInt(field(124, 12).trim() || '0', 8), kind = field(156, 1)
    const body = data.subarray(at + 512, at + 512 + size)
    if (kind === 'x') long = body.toString('utf8').match(/(?:^|\n)\d+ path=([^\n]+)\n/)?.[1] ?? ''
    else {
      const folder = field(345, 155)
      if (kind === '0' || kind === '') files.set((long || (folder ? `${folder}/` : '') + field(0, 100)).replace(/^\.\//, ''), body.toString('utf8'))
      long = ''
    }
    at += 512 + Math.ceil(size / 512) * 512
  }
  return files
}
