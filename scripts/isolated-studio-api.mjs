/**
 * In-memory studio API for isolated UI checks.
 * Serves synthetic fixtures only. Does not open a database or read env files.
 */
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = dirname(fileURLToPath(import.meta.url))
const fixture = JSON.parse(readFileSync(join(root, 'fixtures/pricing-library.json'), 'utf8'))
const sourced = JSON.parse(readFileSync(join(root, 'fixtures/sourced-unreviewed.json'), 'utf8'))

let priceSheet = structuredClone(fixture.priceSheet)
let register = structuredClone(fixture.register)
const sourcedRates = structuredClone(sourced.rates).map((row) => ({ ...row, status: 'unreviewed' }))
const sourcedRules = structuredClone(sourced.rules).map((row) => ({ ...row, status: 'unreviewed' }))

function send(res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET,PUT,PATCH,OPTIONS',
  })
  res.end(json)
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

function pathOf(url) {
  const parsed = new URL(url, 'http://127.0.0.1')
  return parsed.pathname.replace(/^\/api\/studio/, '/api')
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    send(res, 204, {})
    return
  }
  const path = pathOf(req.url || '/')
  try {
    if (path === '/api/health' && req.method === 'GET') {
      send(res, 200, { ok: true, isolated: true })
      return
    }
    if (path === '/api/price-sheet' && req.method === 'GET') {
      send(res, 200, priceSheet)
      return
    }
    if (path === '/api/price-sheet' && req.method === 'PUT') {
      const rows = JSON.parse((await readBody(req)) || 'null')
      if (!Array.isArray(rows)) {
        send(res, 400, { error: 'Price sheet must be a list.' })
        return
      }
      priceSheet = rows
      send(res, 200, { ok: true })
      return
    }
    if (path === '/api/price-sheet' && req.method === 'PATCH') {
      const body = JSON.parse((await readBody(req)) || '{}')
      const upsert = Array.isArray(body.upsert) ? body.upsert : []
      const remove = new Set(Array.isArray(body.remove) ? body.remove : [])
      const next = priceSheet.filter((row) => !remove.has(row.id))
      for (const row of upsert) {
        const index = next.findIndex((item) => item.id === row.id)
        if (index >= 0) next[index] = row
        else next.push(row)
      }
      priceSheet = next
      send(res, 200, { ok: true, count: next.length })
      return
    }
    if (path === '/api/sourced-rates' && req.method === 'GET') {
      send(res, 200, { rows: sourcedRates })
      return
    }
    if (path === '/api/sourced-rules' && req.method === 'GET') {
      send(res, 200, { rows: sourcedRules })
      return
    }
    if (path === '/api/package-register' && req.method === 'GET') {
      send(res, 200, register)
      return
    }
    if (path === '/api/package-register' && req.method === 'PUT') {
      const state = JSON.parse((await readBody(req)) || 'null')
      if (!state || typeof state !== 'object' || Array.isArray(state)) {
        send(res, 400, { error: 'Package register must be an object.' })
        return
      }
      register = state
      send(res, 200, { ok: true })
      return
    }
    send(res, 404, { error: 'Not found' })
  } catch (error) {
    send(res, 400, { error: error instanceof Error ? error.message : 'Bad request' })
  }
})

const port = Number(process.env.ISOLATED_API_PORT || 4012)
server.listen(port, '127.0.0.1', () => {
  console.log(`isolated studio api on ${port}`)
})
