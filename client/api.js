/**
 * Bridge client for the camp page.
 *
 * Document-relative first: the host registers absolute route paths while the
 * browser addresses them relative to the served page, so the working form is
 * probed once and cached for every later call.
 */

/** Bridge path without a leading slash. */
export const API = 'earth-online/api'

/** Resolved base, cached after the first successful probe. */
let basePromise

/**
 * Probe which address form reaches the bridge.
 * @param {typeof fetch} [fetcher] - fetch implementation; defaults to the global one.
 * @returns {Promise<string>} the base to prepend.
 */
export function bridgeBase(fetcher) {
  const doFetch = fetcher ?? fetch
  basePromise ??= (async () => {
    for (const candidate of [API, `/${API}`]) {
      try {
        const response = await doFetch(`${candidate}/today`, { headers: { accept: 'application/json' } })
        if (response.ok) return candidate
      } catch {
        // Try the next form.
      }
    }
    return API
  })()
  return basePromise
}

/** Reset the cached base; used by tests. */
export function resetBridgeBase() {
  basePromise = undefined
}

/**
 * Call one bridge action.
 * @param {string} action - action name, with any query string.
 * @param {{ method?: string, body?: unknown, fetcher?: typeof fetch }} [options] - request shape.
 * @returns {Promise<any>} the JSON payload.
 */
export async function call(action, options = {}) {
  const doFetch = options.fetcher ?? fetch
  const base = await bridgeBase(doFetch)
  const method = options.method ?? 'GET'
  const init = { headers: { accept: 'application/json' } }
  if (method === 'POST') {
    init.method = 'POST'
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(options.body ?? {})
  }
  const response = await doFetch(`${base}/${action}`, init)
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const message = payload && payload.message ? payload.message : `HTTP ${response.status}`
    throw new Error(message)
  }
  return payload
}

/**
 * Read the dashboard.
 * @param {'week' | 'season'} range - requested range.
 * @returns {Promise<any>} the dashboard payload.
 */
export function fetchDashboard(range) {
  return call(`dashboard?range=${range === 'season' ? 'season' : 'week'}`)
}

/**
 * Write readings and the wrap-up flag.
 * @param {Record<string, unknown>} body - check-in payload.
 * @returns {Promise<any>} the stored day.
 */
export function postCheckin(body) {
  return call('checkin', { method: 'POST', body })
}

/**
 * Write one skill node.
 * @param {Record<string, unknown>} body - node payload.
 * @returns {Promise<any>} the stored node.
 */
export function postSkillNode(body) {
  return call('skill-node', { method: 'POST', body })
}

/**
 * Decide one upgrade candidate.
 * @param {string} candidateId - candidate id.
 * @param {boolean} approved - whether the player approved it.
 * @returns {Promise<any>} the decision receipt.
 */
export function postDecision(candidateId, approved) {
  return call('decide', {
    method: 'POST',
    body: approved ? { approvals: [candidateId] } : { rejections: [candidateId] },
  })
}

/**
 * Subscribe to ledger changes over server-sent events.
 * @param {() => void} onChange - called after any write.
 * @param {{ EventSourceImpl?: typeof EventSource }} [options] - injectable constructor for tests.
 * @returns {Promise<() => void>} an unsubscribe function.
 */
export async function subscribe(onChange, options = {}) {
  const Impl = options.EventSourceImpl ?? (typeof EventSource === 'function' ? EventSource : undefined)
  if (!Impl) return () => {}
  try {
    const base = await bridgeBase()
    const source = new Impl(`${base}/watch`)
    source.addEventListener('state-changed', onChange)
    return () => {
      try {
        source.close()
      } catch {
        // Already closed.
      }
    }
  } catch {
    return () => {}
  }
}

/**
 * Keep only the dimensions a player actually filled in.
 *
 * An empty box means "do not record this dimension", which is different from
 * reporting a low value. Everything else is passed through untouched: the
 * browser does not decide that 0 is invalid or that 6.3 rounds to 6.5, because
 * the domain owns those rules and must be the one to refuse or accept them.
 *
 * @param {Record<string, string>} draft - raw form values keyed by dimension.
 * @returns {{ readings: Record<string, number> }} payload fragment.
 */
export function readingsFromDraft(draft) {
  const readings = {}
  for (const [key, raw] of Object.entries(draft ?? {})) {
    const text = String(raw ?? '').trim()
    if (text.length === 0) continue
    readings[key] = Number(text)
  }
  return { readings }
}
