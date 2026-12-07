/**
 * The settings round trip through the bridge.
 *
 * Saving must return the same shape it read: a thinner response would blank the
 * database path, the schema version and the row counts the page had just shown.
 */

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { SCHEMA_VERSION } from '../lib/store.js'

/**
 * Boot the host half against a temporary data directory and capture its routes.
 * @param {(api: { get: Function, post: Function }) => Promise<void>} body - the work.
 * @returns {Promise<void>} resolves after cleanup.
 */
async function withBridge(body) {
  const dataDir = mkdtempSync(join(tmpdir(), 'eo-bridge-'))
  const routes = new Map()
  const disposers = []
  try {
    const mod = await import('../index.js')
    const validated = mod.Config['~standard'].validate({ dataDir, timezone: 'Asia/Shanghai' })
    assert.equal(validated.issues, undefined, 'the test configuration validates')
    mod.apply({
      effect(fn) { const dispose = fn(); disposers.push(dispose); return () => dispose?.() },
      logger: { info() {} },
      tools: { register() { return () => {} } },
      systemPrompt: { section() { return () => {} } },
      webServer: {
        register(route) { routes.set(route.path, route.handler); return () => {} },
      },
    }, validated.value)

    assert.ok(routes.has('/earth-online/api'), 'the bridge registered its prefix route')

    /**
     * Drive one request through the registered handler.
     * @param {string} method - HTTP method.
     * @param {string} path - request path.
     * @param {object} [payload] - JSON body for a POST.
     * @returns {Promise<any>} the parsed response body.
     */
    const request = (method, path, payload) => new Promise((resolve, reject) => {
      const handler = routes.get('/earth-online/api')
      const chunks = payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))]
      const req = {
        method,
        url: path,
        headers: { 'content-type': 'application/json' },
        on() {},
        async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk },
      }
      const res = {
        statusCode: 0,
        body: '',
        writeHead(code) { this.statusCode = code },
        write() {},
        end(text) {
          this.body = text ?? ''
          try {
            resolve({ status: this.statusCode, body: JSON.parse(this.body) })
          } catch (error) {
            reject(error)
          }
        },
      }
      Promise.resolve(handler(req, res)).catch(reject)
    })

    await body({
      get: path => request('GET', path),
      post: (path, payload) => request('POST', path, payload),
    })
  } finally {
    for (const dispose of disposers.reverse()) {
      try { await dispose?.() } catch { /* already torn down */ }
    }
    rmSync(dataDir, { recursive: true, force: true })
  }
}

describe('5b: the settings response survives a save', () => {
  it('keeps dbPath, schemaVersion and dbStats after POST config', async () => {
    await withBridge(async (api) => {
      const before = await api.get('/earth-online/api/config')
      assert.equal(before.status, 200)
      assert.equal(typeof before.body.dbPath, 'string')
      assert.equal(before.body.schemaVersion, SCHEMA_VERSION)
      assert.deepEqual(
        Object.keys(before.body.dbStats).sort(),
        ['daysCount', 'eventsCount', 'reviewsCount', 'seasonsCount', 'skillsCount'],
      )

      const saved = await api.post('/earth-online/api/config', {
        timezone: 'Asia/Shanghai',
        markdownMirror: { enabled: false, rollingSummaryDays: 8 },
        customReminders: [],
      })
      assert.equal(saved.status, 200)

      // The whole state block comes back, not just the patched keys.
      assert.equal(saved.body.dbPath, before.body.dbPath, 'the database path survives')
      assert.equal(saved.body.schemaVersion, SCHEMA_VERSION, 'the schema version survives')
      assert.deepEqual(saved.body.dbStats, before.body.dbStats, 'the counts survive')
      assert.equal(typeof saved.body.dataDir, 'string')
      assert.equal(saved.body.dataDir.startsWith('~'), false, 'dataDir is expanded')
      assert.equal(saved.body.markdownMirror.rollingSummaryDays, 8, 'the patch applied')
      assert.ok(Array.isArray(saved.body.trees), 'the tree list survives')
    })
  })

  it('rejects an invalid patch without corrupting the stored settings', async () => {
    await withBridge(async (api) => {
      const rejected = await api.post('/earth-online/api/config', { timezone: 'Not/AZone' })
      assert.equal(rejected.status, 400)
      assert.equal(rejected.body.error, 'invalid-timezone')

      const after = await api.get('/earth-online/api/config')
      assert.equal(after.body.timezone, 'Asia/Shanghai', 'the old value is intact')
      assert.equal(typeof after.body.dbPath, 'string', 'the state block is still complete')
      assert.equal(after.body.schemaVersion, SCHEMA_VERSION)
    })
  })
})
