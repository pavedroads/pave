import { deepEqual } from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { untar } from '../tar.ts'

test('An archive of Flux is read without writing a file', () => {
  const block = (name: string, body: string, kind = '0') => {
    const head = Buffer.alloc(512)
    head.write(name.slice(0, 100)); head.write(body.length.toString(8).padStart(11, '0'), 124); head.write(kind, 156)
    return Buffer.concat([head, Buffer.from(body), Buffer.alloc((512 - (body.length % 512)) % 512)])
  }
  const long = `apps/${'x'.repeat(120)}/production.yaml`, record = ` path=${long}\n`, size = record.length + 3
  const packed = gzipSync(Buffer.concat([block('apps/', '', '5'), block('apps/refunds/production.yaml', 'app: refunds\n'), block('pax', `${size}${record}`, 'x'), block(long.slice(0, 100), 'app: x\n'), Buffer.alloc(1024)]))
  deepEqual([...untar(packed)], [['apps/refunds/production.yaml', 'app: refunds\n'], [long, 'app: x\n']])
})
