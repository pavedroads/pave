import { equal, notEqual, ok } from 'node:assert/strict'
import { test } from 'node:test'
import { cellNamespace, mark, partnerPort } from '../names.ts'

test('A cell has the name that OpenRiti gives it', () => {
  equal(cellNamespace('default', 'development', 'default'), 'dp-default-default-development-f8e58905')
  equal(cellNamespace('url-shortener', 'development', 'default'), 'dp-default-url-shortener-development-a16f373a')
  ok(cellNamespace('a-very-long-name-of-an-app-pr-99999', 'development').length <= 63)
})

test('The same content has the same mark, whatever the order of its keys', () => {
  equal(mark({ a: 1, b: [{ c: 2, d: undefined }] }), mark({ b: [{ c: 2 }], a: 1 }))
  notEqual(mark({ a: [1, 2] }), mark({ a: [2, 1] }))
})

test('Every partner has a port of its own', () => {
  const ports = ['bank', 'card-processor', 'identity-check'].map(partnerPort)
  equal(new Set(ports).size, 3)
  ok(ports.every(port => port >= 20000 && port < 30000))
})
