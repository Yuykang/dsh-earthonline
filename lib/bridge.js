/**
 * The HTTP bridge between the Host ledger and the browser panel.
 *
 * The panel is a view over the same service the tools use, so a click in the
 * panel and a sentence in the conversation cannot disagree. Routes are read
 * through `GET` and written through `POST` with a JSON body; every write then
 * broadcasts a change event so other open panels refresh.
 */

import { DIMENSIONS, DomainError, shiftDate } from './domain.js'
import { writeMirror } from './export.js'

/** Route prefix owned by this plugin; disjoint from every shipped route. */
export const BRIDGE_PREFIX = '/earth-online/api'

/** Upper bound for a bridge request body; panels send small JSON objects. */
const MAX_BODY_BYTES = 256 * 1024

/**
 * Read a JSON request body within a byte bound.
 * @param {import('node:http').IncomingMessage} req - the request.
 * @returns {Promise<Record<string, unknown>>} the parsed body, or an empty object.
 */
async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      throw new DomainError('body-too-large', 'request body exceeds the bridge limit')
    }
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim().length === 0) return {}
  try {
    const value = JSON.parse(text)
    return value !== null && typeof value === 'object' ? value : {}
  } catch {
    throw new DomainError('invalid-json', 'request body is not valid JSON')
  }
}

/**
 * Send one JSON response.
 * @param {import('node:http').ServerResponse} res - the response.
 * @param {number} status - HTTP status.
 * @param {unknown} payload - JSON-serializable body.
 */
function sendJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
}

/**
 * The dashboard projection the camp page renders.
 * @param {import('./service.js').EarthOnlineService} service - the ledger.
 * @param {{ range?: 'week' | 'season' }} [options] - requested range.
 * @returns {Record<string, unknown>} the dashboard payload.
 */
export function dashboardOf(service, options = {}) {
  const brief = service.startupBrief()
  const range = options.range === 'season' ? 'season' : 'week'
  const span = range === 'season' ? 28 : 7
  const trend = []
  for (let offset = span - 1; offset >= 0; offset -= 1) {
    const date = shiftDate(brief.localDate, -offset)
    const day = service.day(date)
    trend.push({
      localDate: date,
      readings: day.readings,
      reportedCount: day.reportedCount,
      phase: day.phase,
    })
  }
  return {
    brief,
    range,
    trend,
    events: service.recentEvents({ limit: 50 }),
    skills: service.skillNodes(),
    pendingCandidates: service.pendingCandidates(),
    reviews: service.reviews({ limit: 12 }),
    seasons: service.listSeasons({ limit: 12 }),
    dimensions: DIMENSIONS,
  }
}

/**
 * Register every bridge route on the composition's web server.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {{
 *   service: () => import('./service.js').EarthOnlineService,
 *   config: () => Record<string, unknown>,
 *   updateConfig: (patch: Record<string, unknown>) => Promise<Record<string, unknown>>,
 *   broadcast: (event: string, payload: unknown) => void,
 *   subscribe: (listener: (frame: string) => void) => () => void,
 *   mirrorConfig: () => { exportDir: string, rollingSummaryDays: number },
 *   syncStatus?: () => Record<string, unknown> | null,
 *   syncNow?: () => Promise<Record<string, unknown>>,
 *   rebuildFromSync?: () => Promise<Record<string, unknown>>,
 * }} deps - plugin facilities.
 * @returns {void}
 */
export function registerBridge(ctx, deps) {
  /**
   * Route one request to an API action.
   * @param {import('node:http').IncomingMessage} req - request.
   * @param {import('node:http').ServerResponse} res - response.
   * @param {string} action - action name.
   */
  const handle = async (req, res, action) => {
    try {
      if (action === 'watch') return
      if (req.method === 'GET') {
        const url = new URL(req.url ?? '/', 'http://localhost')
        switch (action) {
          case 'dashboard':
            return sendJson(res, 200, {
              ...dashboardOf(deps.service(), { range: url.searchParams.get('range') === 'season' ? 'season' : 'week' }),
              syncStatus: deps.syncStatus?.() ?? null,
            })
          case 'today':
            return sendJson(res, 200, {
              ...deps.service().startupBrief(),
              syncStatus: deps.syncStatus?.() ?? null,
            })
          case 'config':
            return sendJson(res, 200, deps.config())
          case 'sync-status':
            return sendJson(res, 200, deps.syncStatus?.() ?? { enabled: false, state: 'disabled' })
          default:
            return sendJson(res, 404, { error: 'unknown-action', action })
        }
      }
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
      const body = await readJsonBody(req)
      const service = deps.service()
      switch (action) {
        case 'checkin': {
          const result = service.logCheckin(body)
          deps.broadcast('state-changed', { reason: 'checkin', localDate: result.localDate })
          return sendJson(res, 200, result)
        }
        case 'settle': {
          const result = service.settleDay(body)
          deps.broadcast('state-changed', { reason: 'settle', localDate: result.settled.localDate })
          return sendJson(res, 200, result)
        }
        case 'event': {
          const result = service.recordEvent(body)
          deps.broadcast('state-changed', { reason: 'event', localDate: result.event.localDate })
          return sendJson(res, 200, result)
        }
        case 'skill-node': {
          const result = service.upsertSkillNode(body)
          deps.broadcast('state-changed', { reason: 'skill-node', localDate: result.node?.updatedAt ?? null })
          return sendJson(res, 200, result)
        }
        case 'decide': {
          const result = service.decideCandidates(body)
          deps.broadcast('state-changed', { reason: 'decide' })
          return sendJson(res, 200, result)
        }
        case 'config': {
          const next = await deps.updateConfig(body)
          deps.broadcast('state-changed', { reason: 'config' })
          return sendJson(res, 200, next)
        }
        case 'mirror-sync': {
          const mirror = deps.mirrorConfig()
          const written = writeMirror(service, {
            exportDir: mirror.exportDir,
            rollingDays: mirror.rollingSummaryDays,
          })
          return sendJson(res, 200, { files: written.files, syncedAt: new Date().toISOString() })
        }
        case 'snapshot': {
          const result = service.renderSnapshot(body)
          return sendJson(res, 200, result)
        }
        case 'sync-now': {
          const result = deps.syncNow ? await deps.syncNow() : { ok: false, error: 'sync unavailable' }
          deps.broadcast('state-changed', { reason: 'git-sync' })
          return sendJson(res, 200, result)
        }
        case 'sync-rebuild': {
          const result = deps.rebuildFromSync ? await deps.rebuildFromSync() : { ok: false, error: 'sync unavailable' }
          deps.broadcast('state-changed', { reason: 'git-rebuild' })
          return sendJson(res, 200, result)
        }
        default:
          return sendJson(res, 404, { error: 'unknown-action', action })
      }
    } catch (error) {
      if (error instanceof DomainError) return sendJson(res, 400, { error: error.code, message: error.message })
      return sendJson(res, 500, { error: 'internal', message: String(error?.message ?? error) })
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: BRIDGE_PREFIX,
    handler: async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const action = url.pathname.slice(BRIDGE_PREFIX.length + 1)
      if (action === 'watch') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive',
        })
        res.write(': connected\n\n')
        const unsubscribe = deps.subscribe(frame => res.write(frame))
        const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000)
        req.on('close', () => {
          clearInterval(heartbeat)
          unsubscribe()
        })
        return
      }
      await handle(req, res, action)
    },
  }), 'earth-online: bridge routes')
}
