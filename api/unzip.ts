// The files that a run leaves on GitHub come as a small zip. Only what is written in its list counts, and nothing large.
import { crc32, inflateRawSync } from 'node:zlib'

const MOST = 1024 * 1024

export function unzip(packed: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  let end = packed.length - 22
  while (end >= 0 && packed.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('This is not a zip')
  for (let at = packed.readUInt32LE(end + 16), left = packed.readUInt16LE(end + 10); left > 0; left--) {
    if (packed.readUInt32LE(at) !== 0x02014b50) throw new Error('This zip is broken')
    const how = packed.readUInt16LE(at + 10), sum = packed.readUInt32LE(at + 16), size = packed.readUInt32LE(at + 20), start = packed.readUInt32LE(at + 42)
    const [name, extra, note] = [28, 30, 32].map(where => packed.readUInt16LE(at + where)) as [number, number, number], path = packed.toString('utf8', at + 46, at + 46 + name)
    const from = start + 30 + packed.readUInt16LE(start + 26) + packed.readUInt16LE(start + 28), data = packed.subarray(from, from + size)
    if (!path.endsWith('/')) {
      if (how !== 0 && how !== 8) throw new Error('This zip is packed in a way we do not read')
      const whole = how === 0 ? data : inflateRawSync(data, { maxOutputLength: MOST })
      if (whole.length > MOST || crc32(whole) !== sum) throw new Error('This zip is broken, or too large')
      files.set(path, Buffer.from(whole))
    }
    at += 46 + name + extra + note
  }
  return files
}
