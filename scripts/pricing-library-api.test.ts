/**
 * Isolated Pricing Library API checks against the in-memory synthetic server.
 * Does not open a database.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

const PORT = 4013
const BASE = `http://127.0.0.1:${PORT}`

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`)
      if (res.ok) return
    } catch {
      /* retry */
    }
    await delay(50)
  }
  throw new Error('isolated API did not start')
}

test('isolated pricing API serves synthetic records and rejects invalid writes', async (t) => {
  const child = spawn(process.execPath, ['scripts/isolated-studio-api.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, ISOLATED_API_PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(() => {
    child.kill('SIGTERM')
  })
  await waitForHealth()

  const sheet = await fetch(`${BASE}/api/studio/price-sheet`).then((res) => res.json()) as Array<{ id: string; unitPrice: number }>
  assert.equal(sheet.length, 3)
  assert.equal(sheet.find((row) => row.id === 'syn-unpriced')?.unitPrice, 0)

  const register = await fetch(`${BASE}/api/package-register`).then((res) => res.json()) as { library: Array<{ rateAed: number | null }> }
  assert.equal(register.library[1]?.rateAed, null)

  const sourced = await fetch(`${BASE}/api/sourced-rates`).then((res) => res.json()) as { rows: Array<{ status: string; amount: number | null }> }
  assert.ok(sourced.rows.length > 0)
  assert.ok(sourced.rows.every((row) => row.status === 'unreviewed'))
  const rules = await fetch(`${BASE}/api/sourced-rules`).then((res) => res.json()) as { rows: Array<{ status: string }> }
  assert.ok(rules.rows.every((row) => row.status === 'unreviewed'))

  const badSheet = await fetch(`${BASE}/api/price-sheet`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nope: true }) })
  assert.equal(badSheet.status, 400)

  const badRegister = await fetch(`${BASE}/api/package-register`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify([]) })
  assert.equal(badRegister.status, 400)

  const patch = await fetch(`${BASE}/api/price-sheet`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ upsert: [{ ...sheet[0], notes: 'edited in isolated API test' }], remove: [] }),
  })
  assert.equal(patch.status, 200)
  const after = await fetch(`${BASE}/api/price-sheet`).then((res) => res.json()) as Array<{ id: string; notes: string }>
  assert.equal(after.find((row) => row.id === sheet[0]?.id)?.notes, 'edited in isolated API test')
})
