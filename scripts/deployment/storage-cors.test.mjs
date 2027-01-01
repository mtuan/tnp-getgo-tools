import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { applyStorageCors, planStorageCors } from './storage-cors.mjs'

const entry = origin => [{ origin, method: ['GET', 'HEAD'], responseHeader: ['Content-Type'], maxAgeSeconds: 3600 }]
const wanted = entry(['https://getgolearning.vn', 'capacitor://localhost'])

function bucket(live, { ignoreUpdate = false } = {}) {
  const calls = []
  const execute = (_command, args) => {
    calls.push(args[2])
    if (args[2] === 'update' && !ignoreUpdate) live = wanted
    return { status: 0, stdout: args[2] === 'describe' ? JSON.stringify(live ? { cors_config: live } : null) : '' }
  }
  return { calls, execute }
}

test('the same list in another order is not a change', () => {
  const { calls, execute } = bucket(entry(['capacitor://localhost', 'https://getgolearning.vn']))
  assert.equal(applyStorageCors({ projectId: 'tnp-getgo', wanted, corsFile: 'x', execute }).changed, false)
  assert.deepEqual(calls, ['describe'])
})

test('reports a missing app origin without changing the bucket', () => {
  const { calls, execute } = bucket(entry(['https://getgolearning.vn', 'https://old.example']))
  const plan = planStorageCors({ projectId: 'tnp-getgo', wanted, execute })
  assert.deepEqual([plan.changed, plan.added, plan.removed], [true, ['capacitor://localhost'], ['https://old.example']])
  assert.deepEqual(calls, ['describe'])
})

test('updates a bucket without a list and reads it back', () => {
  const { calls, execute } = bucket(null)
  assert.equal(applyStorageCors({ projectId: 'tnp-getgo', wanted, corsFile: 'x', execute }).changed, true)
  assert.deepEqual(calls, ['describe', 'update', 'describe'])
})

test('fails when the bucket cannot be read or did not change', () => {
  assert.throws(() => planStorageCors({ projectId: 'tnp-getgo', wanted, execute: () => ({ status: 1, stderr: 'not signed in' }) }), /not signed in/)
  const { execute } = bucket(null, { ignoreUpdate: true })
  assert.throws(() => applyStorageCors({ projectId: 'tnp-getgo', wanted, corsFile: 'x', execute }), /different list/)
})

test('Dev and Prod allow the website and both apps', () => {
  for (const [target, site] of [['getgo-dev', 'https://tnp-getgo-dev.web.app'], ['getgo', 'https://getgolearning.vn']]) {
    const cors = JSON.parse(readFileSync(new URL(`../../configs/deploys/${target}/storage-cors.json`, import.meta.url), 'utf8'))
    for (const origin of [site, 'capacitor://localhost', 'https://localhost'])
      assert.ok(cors[0].origin.includes(origin), `${target} is missing ${origin}`)
  }
})
