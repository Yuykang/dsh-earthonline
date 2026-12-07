/**
 * EarthOnline use cases over the SQLite ledger.
 *
 * Every read and write the model, the web panel, and the tools can perform
 * passes through here, so the five-dimension blanks, the same-source RP
 * netting, and the upgrade approval wall hold for all of them equally.
 */

import { randomBytes, randomUUID } from 'node:crypto'
import {
  DIMENSIONS, ENERGY_MODES, LIFE_MODES, BASELINE_ONLY, DomainError,
  assertUpgradeCandidate, dayName, daysBetween, dimensionMeans,
  isCapabilityEvidence, localDateOf, matchReminders, meanOfReported, normalizeEnum,
  normalizeLevel, normalizeReadings, normalizeRpTier, normalizeVerbatimTakeaways,
  rpDeltaFor, seasonPosition, shiftDate, weekCodeOf,
} from './domain.js'

/** Default tree keys; a deployment may rename them through configuration. */
export const DEFAULT_TREES = Object.freeze([
  { key: 'survival', name: '基础生存' },
  { key: 'cognition', name: '认知成长' },
  { key: 'creation', name: '创造输出' },
  { key: 'connection', name: '关系连接' },
  { key: 'resource', name: '自由资源' },
  { key: 'inner', name: '内在主线' },
])

/**
 * One day's record, materialized with blanks preserved.
 * @param {Record<string, unknown> | undefined} row - raw database row.
 * @param {string} localDate - the day being described.
 * @param {string} weekCode - ISO week of that day.
 * @returns {Record<string, unknown>} the day record.
 */
function toDailyRecord(row, localDate, weekCode) {
  const readings = {}
  for (const dimension of DIMENSIONS) {
    const value = row?.[dimension]
    readings[dimension] = typeof value === 'number' ? value : null
  }
  return {
    localDate,
    weekCode: row?.week_code ?? weekCode,
    seasonCode: row?.season_code ?? null,
    phase: row?.phase ?? 'not_started',
    readings,
    reportedCount: DIMENSIONS.filter(dimension => readings[dimension] !== null).length,
    energyMode: row?.energy_mode ?? null,
    lifeMode: row?.life_mode ?? null,
    todayPlan: row?.today_plan ?? null,
    wrapUpCondition: row?.wrap_up_condition ?? null,
    wrapUpDone: Boolean(row?.wrap_up_done),
    oneSentenceLog: row?.one_sentence_log ?? null,
    healingNotes: row?.healing_notes ?? null,
    drainingNotes: row?.draining_notes ?? null,
    bossNotes: row?.boss_notes ?? null,
    updatedAt: row?.updated_at ?? null,
  }
}

/**
 * One event row as the caller sees it.
 * @param {Record<string, unknown>} row - raw database row.
 * @returns {Record<string, unknown>} the event.
 */
function toEvent(row) {
  return {
    id: row.id,
    localDate: row.local_date,
    weekCode: row.week_code,
    seasonCode: row.season_code,
    eventType: row.event_type,
    independenceLevel: row.independence_level,
    feedbackLayer: row.feedback_layer,
    summary: row.summary,
    evidenceRef: row.evidence_ref,
    sourceKey: row.source_key,
    rpTier: row.rp_tier,
    rpDelta: row.rp_delta,
    createdAt: row.created_at,
  }
}

/**
 * One skill node as the caller sees it.
 * @param {Record<string, unknown>} row - raw database row.
 * @returns {Record<string, unknown>} the node.
 */
function toSkillNode(row) {
  const evidences = safeParseArray(row.confirmed_evidences_json)
  return {
    id: row.id,
    treeKey: row.tree_key,
    nodeName: row.node_name,
    level: row.level,
    levelLabel: row.level === BASELINE_ONLY ? 'baseline_only' : `Lv${String(row.level)}`,
    confirmedEvidences: evidences,
    nextCriteria: row.next_criteria,
    updatedAt: row.updated_at,
  }
}

/**
 * Parse a stored JSON array, tolerating a damaged row.
 * @param {unknown} text - stored JSON text.
 * @returns {unknown[]} the array, or an empty array.
 */
function safeParseArray(text) {
  try {
    const value = JSON.parse(String(text))
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

/** Every configured tree key, for fast membership checks. */
const TREE_KEYS = Object.freeze(DEFAULT_TREES.map(tree => tree.key))

/**
 * EarthOnline use cases bound to one open database and configuration.
 */
export class EarthOnlineService {
  /**
   * @param {import('node:sqlite').DatabaseSync} db - open database.
   * @param {{
   *   timezone: string,
   *   customReminders?: ReadonlyArray<Record<string, unknown>>,
   *   onOp?: (op: { kind: string, ts: string, payload: Record<string, unknown> }) => void,
   * }} config - effective plugin configuration.
   */
  constructor(db, config) {
    this.db = db
    this.config = config
    this.statements = new Map()
    this._onOp = typeof config?.onOp === 'function' ? config.onOp : null
    this._replaying = false
    this._lastTsMs = 0
  }

  /**
   * Advance the service's monotonic clock and format an ISO-8601 timestamp.
   *
   * Two writes made inside the same millisecond must still sort in exact
   * causal order when synced across devices (e.g. creating a skill node right
   * before proposing a candidate, or two RP reports on one `sourceKey`).
   *
   * @param {string} [requested] - explicit timestamp supplied during replay.
   * @returns {string} an ISO UTC timestamp.
   */
  _nextIsoTs(requested) {
    if (typeof requested === 'string' && requested.trim().length > 0) {
      const parsed = Date.parse(requested)
      if (Number.isFinite(parsed)) this._lastTsMs = Math.max(this._lastTsMs, parsed)
      return requested
    }
    const nextMs = Math.max(Date.now(), this._lastTsMs + 1)
    this._lastTsMs = nextMs
    return new Date(nextMs).toISOString()
  }

  /**
   * Record one atomic operation into the sync log when not replaying.
   * @param {string} kind - operation kind.
   * @param {string} ts - operation timestamp.
   * @param {Record<string, unknown>} payload - operation arguments.
   */
  _emitOp(kind, ts, payload) {
    if (this._replaying || !this._onOp) return
    this._onOp({ kind, ts, payload })
  }

  /**
   * Prepare (and cache) one statement.
   * @param {string} sql - the statement.
   * @returns {import('node:sqlite').StatementSync} the prepared statement.
   */
  prepare(sql) {
    let statement = this.statements.get(sql)
    if (!statement) {
      statement = this.db.prepare(sql)
      this.statements.set(sql, statement)
    }
    return statement
  }

  /** @returns {string} today's local calendar date. */
  today() {
    return localDateOf(new Date(), this.config.timezone)
  }

  /**
   * Read one day, without creating it.
   * @param {string} localDate - calendar date.
   * @returns {Record<string, unknown>} the day record, materialized as blank when absent.
   */
  day(localDate) {
    const row = this.prepare('SELECT * FROM daily_records WHERE local_date = ?').get(localDate)
    return toDailyRecord(row, localDate, weekCodeOf(localDate))
  }

  /**
   * The active season, if one was declared.
   * @returns {Record<string, unknown> | null} the active season.
   */
  activeSeason() {
    const row = this.prepare(`SELECT * FROM seasons WHERE status = 'active' ORDER BY start_date DESC LIMIT 1`).get()
    if (!row) return null
    return {
      seasonCode: row.season_code,
      name: row.name,
      theme: row.theme,
      startDate: row.start_date,
      endDate: row.end_date,
      mainLines: safeParseArray(row.main_lines_json),
      status: row.status,
      closedSummary: row.closed_summary,
    }
  }

  /**
   * RP totals for the current week and season, computed from the ledger.
   * @param {string} localDate - the day to place.
   * @returns {Record<string, number>} week/season/all-time totals.
   */
  rpTotals(localDate) {
    const week = weekCodeOf(localDate)
    const weekTotal = this.prepare('SELECT COALESCE(SUM(rp_delta), 0) AS total FROM events_and_rp WHERE week_code = ?').get(week)
    const season = this.activeSeason()
    const seasonTotal = season
      ? this.prepare('SELECT COALESCE(SUM(rp_delta), 0) AS total FROM events_and_rp WHERE season_code = ?').get(season.seasonCode)
      : { total: 0 }
    const allTime = this.prepare('SELECT COALESCE(SUM(rp_delta), 0) AS total FROM events_and_rp').get()
    return {
      week: Number(weekTotal.total),
      season: Number(seasonTotal.total),
      allTime: Number(allTime.total),
    }
  }

  /**
   * Recent events, newest day first and newest row within that day.
   *
   * Ordering by the day before the insert time keeps a late entry for
   * yesterday from pushing today's entries down the list, which is what a
   * reader scanning a brief expects.
   *
   * @param {{ limit?: number, since?: string }} [options] - bounds.
   * @returns {Array<Record<string, unknown>>} matching events.
   */
  recentEvents(options = {}) {
    const limit = Number.isInteger(options.limit) ? options.limit : 20
    const rows = options.since
      ? this.prepare('SELECT * FROM events_and_rp WHERE local_date >= ? ORDER BY local_date DESC, created_at DESC LIMIT ?').all(options.since, limit)
      : this.prepare('SELECT * FROM events_and_rp ORDER BY local_date DESC, created_at DESC LIMIT ?').all(limit)
    return rows.map(toEvent)
  }

  /**
   * Configured reminders whose window contains this instant.
   *
   * Empty when nothing is configured or nothing matches; a reminder is a
   * passing nudge and never a scored item.
   *
   * @param {Date} [instant] - the moment to test; defaults to now.
   * @returns {string[]} the matching reminder texts.
   */
  activeReminders(instant = new Date()) {
    return matchReminders(this.config.customReminders ?? [], instant, this.config.timezone)
  }

  /**
   * Every skill node, ordered by tree then name.
   * @returns {Array<Record<string, unknown>>} the nodes.
   */
  skillNodes() {
    return this.prepare('SELECT * FROM skill_nodes ORDER BY tree_key ASC, level DESC, node_name ASC').all().map(toSkillNode)
  }

  /**
   * Pending upgrade candidates, joined to their node so the caller can show a
   * readable name instead of a bare id.
   * @returns {Array<Record<string, unknown>>} the candidates.
   */
  pendingCandidates() {
    return this.prepare(`SELECT c.*, n.node_name AS node_name, n.tree_key AS tree_key, n.level AS current_level
      FROM skill_upgrade_candidates c
      LEFT JOIN skill_nodes n ON n.id = c.node_id
      WHERE c.status = 'pending'
      ORDER BY c.created_at ASC`).all().map(row => ({
      id: row.id,
      nodeId: row.node_id,
      nodeName: row.node_name ?? null,
      treeKey: row.tree_key ?? null,
      currentLevel: row.current_level === null || row.current_level === undefined ? null : Number(row.current_level),
      proposedLevel: row.proposed_level,
      evidenceSummary: row.evidence_summary,
      status: row.status,
      createdAt: row.created_at,
    }))
  }

  /**
   * Every season with its main lines and its own RP total.
   *
   * Each season keeps an independent ledger, so the total here is that
   * season's own credited RP rather than a running figure.
   *
   * @param {{ limit?: number }} [options] - bounds.
   * @returns {Array<Record<string, unknown>>} the seasons, newest first.
   */
  listSeasons(options = {}) {
    const limit = Number.isInteger(options.limit) ? options.limit : 12
    return this.prepare('SELECT * FROM seasons ORDER BY start_date DESC LIMIT ?').all(limit).map(row => {
      const total = this.prepare('SELECT COALESCE(SUM(rp_delta), 0) AS total FROM events_and_rp WHERE season_code = ?')
        .get(row.season_code)
      return {
        seasonCode: row.season_code,
        name: row.name,
        theme: row.theme,
        startDate: row.start_date,
        endDate: row.end_date,
        mainLines: safeParseArray(row.main_lines_json),
        status: row.status,
        closedSummary: row.closed_summary,
        rp: Number(total.total),
      }
    })
  }

  /**
   * User configuration overrides stored in the ledger.
   *
   * These sit on top of the profile patch, so a settings-page change survives
   * restarts without rewriting the user's cordis.yml.
   *
   * @returns {Record<string, unknown>} the stored patch, or an empty object.
   */
  loadSettingsOverrides() {
    const row = this.prepare('SELECT settings_json FROM plugin_settings WHERE id = ?').get('earth-online')
    if (!row) return {}
    try {
      const value = JSON.parse(String(row.settings_json))
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
    } catch {
      return {}
    }
  }

  /**
   * Merge a patch into the stored overrides and persist it.
   * @param {Record<string, unknown>} patch - the settings to merge.
   * @returns {Record<string, unknown>} the merged overrides.
   */
  saveSettingsOverrides(patch = {}) {
    const current = this.loadSettingsOverrides()
    const merged = { ...current, ...patch }
    this.prepare(`INSERT INTO plugin_settings (id, settings_json, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at`)
      .run('earth-online', JSON.stringify(merged), new Date().toISOString())
    return merged
  }

  /**
   * Row counts for the settings page's database summary.
   * @returns {{ daysCount: number, eventsCount: number, skillsCount: number, reviewsCount: number, seasonsCount: number }} the counts.
   */
  dbStats() {
    const count = table => Number(this.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n)
    return {
      daysCount: count('daily_records'),
      eventsCount: count('events_and_rp'),
      skillsCount: count('skill_nodes'),
      reviewsCount: count('weekly_reviews'),
      seasonsCount: count('seasons'),
    }
  }

  /**
   * The most recent reading set that actually reported something, with its date.
   *
   * This is a labelled baseline, never a substitute for today's blank readings.
   *
   * @param {string} before - exclusive upper date bound.
   * @returns {Record<string, unknown> | null} the baseline reading set.
   */
  latestBaseline(before) {
    const row = this.prepare(`SELECT * FROM daily_records
      WHERE local_date < ? AND (hp IS NOT NULL OR mp IS NOT NULL OR soul IS NOT NULL OR focus IS NOT NULL OR will IS NOT NULL)
      ORDER BY local_date DESC LIMIT 1`).get(before)
    if (!row) return null
    return toDailyRecord(row, row.local_date, row.week_code)
  }

  /**
   * The startup brief: a read-only projection that writes nothing.
   * @returns {Record<string, unknown>} the brief.
   */
  startupBrief() {
    const localDate = this.today()
    const today = this.day(localDate)
    const season = this.activeSeason()
    const position = seasonPosition(season, localDate)
    const baseline = this.latestBaseline(localDate)
    const pending = this.pendingCandidates()
    const archived = this.prepare(`SELECT season_code, name FROM seasons
      WHERE status = 'closed' ORDER BY end_date DESC LIMIT 1`).get()
    const archivedTotal = archived
      ? this.prepare('SELECT COALESCE(SUM(rp_delta), 0) AS total FROM events_and_rp WHERE season_code = ?').get(archived.season_code)
      : null
    return {
      localDate,
      weekCode: weekCodeOf(localDate),
      weekday: dayName(localDate),
      timePosition: position,
      season: season
        ? { seasonCode: season.seasonCode, name: season.name, theme: season.theme, mainLines: season.mainLines }
        : null,
      // The drawer shows the most recently archived season's own frozen total
      // without folding it into this season's figures.
      archivedSeason: archived
        ? { seasonCode: archived.season_code, name: archived.name, rp: Number(archivedTotal.total) }
        : null,
      today,
      baseline: baseline
        ? { localDate: baseline.localDate, readings: baseline.readings }
        : null,
      rp: this.rpTotals(localDate),
      pendingUpgradeCount: pending.length,
      pendingUpgrades: pending,
      recentEvents: this.recentEvents({ limit: 5 }),
      activeReminders: this.activeReminders(),
      wroteAnything: false,
    }
  }

  /**
   * Merge today's check-in into one record: readings, modes, the player's own
   * plan, and the wrap-up condition.
   *
   * Omitted dimensions stay `null`; an already reported dimension keeps its
   * value unless the caller explicitly supplies a new one, so a follow-up
   * message cannot silently erase an earlier answer. Check-in records no RP.
   *
   * @param {Record<string, unknown>} input - caller-supplied check-in.
   * @returns {Record<string, unknown>} the stored day.
   */
  logCheckin(input = {}) {
    const localDate = typeof input.localDate === 'string' ? input.localDate : this.today()
    const existing = this.day(localDate)
    const readings = { ...existing.readings }
    let suppliedReadings = null
    if (input.readings !== undefined) {
      suppliedReadings = normalizeReadings(input.readings)
      for (const dimension of DIMENSIONS) {
        if (suppliedReadings[dimension] !== null) readings[dimension] = suppliedReadings[dimension]
      }
    }
    const energyMode = input.energyMode === undefined
      ? existing.energyMode
      : normalizeEnum('energyMode', input.energyMode, ENERGY_MODES, undefined)
    const lifeMode = input.lifeMode === undefined
      ? existing.lifeMode
      : normalizeEnum('lifeMode', input.lifeMode, LIFE_MODES, undefined)
    const season = this.activeSeason()
    const seasonCode = 'seasonCode' in input ? input.seasonCode : (season?.seasonCode ?? null)
    const now = this._nextIsoTs(input.updatedAt)
    const text = value => (typeof value === 'string' && value.trim().length > 0 ? value : null)
    this.prepare(`INSERT INTO daily_records (
        local_date, season_code, week_code, phase, hp, mp, soul, focus, will,
        energy_mode, life_mode, today_plan, wrap_up_condition, wrap_up_done,
        one_sentence_log, healing_notes, draining_notes, boss_notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(local_date) DO UPDATE SET
        season_code = excluded.season_code,
        phase = CASE WHEN daily_records.phase = 'settled' THEN daily_records.phase ELSE excluded.phase END,
        hp = excluded.hp, mp = excluded.mp, soul = excluded.soul,
        focus = excluded.focus, will = excluded.will,
        energy_mode = excluded.energy_mode,
        life_mode = excluded.life_mode,
        today_plan = COALESCE(excluded.today_plan, daily_records.today_plan),
        wrap_up_condition = COALESCE(excluded.wrap_up_condition, daily_records.wrap_up_condition),
        wrap_up_done = excluded.wrap_up_done,
        updated_at = excluded.updated_at`).run(
      localDate,
      seasonCode,
      weekCodeOf(localDate),
      existing.phase === 'not_started' ? 'started' : existing.phase,
      readings.hp, readings.mp, readings.soul, readings.focus, readings.will,
      energyMode, lifeMode,
      text(input.todayPlan) ?? null,
      text(input.wrapUpCondition) ?? null,
      input.wrapUpDone === undefined ? (existing.wrapUpDone ? 1 : 0) : (input.wrapUpDone ? 1 : 0),
      text(input.oneSentenceLog),
      text(input.healingNotes),
      text(input.drainingNotes),
      text(input.bossNotes),
      now,
    )
    if (!this._replaying && this._onOp) {
      const payload = { localDate, seasonCode, updatedAt: now }
      if (suppliedReadings !== null) {
        const deltaReadings = {}
        for (const dimension of DIMENSIONS) {
          if (suppliedReadings[dimension] !== null) deltaReadings[dimension] = suppliedReadings[dimension]
        }
        if (Object.keys(deltaReadings).length > 0) payload.readings = deltaReadings
      }
      if (input.energyMode !== undefined) payload.energyMode = energyMode
      if (input.lifeMode !== undefined) payload.lifeMode = lifeMode
      if (text(input.todayPlan) !== null) payload.todayPlan = text(input.todayPlan)
      if (text(input.wrapUpCondition) !== null) payload.wrapUpCondition = text(input.wrapUpCondition)
      if (input.wrapUpDone !== undefined) payload.wrapUpDone = Boolean(input.wrapUpDone)
      if (text(input.oneSentenceLog) !== null) payload.oneSentenceLog = text(input.oneSentenceLog)
      if (text(input.healingNotes) !== null) payload.healingNotes = text(input.healingNotes)
      if (text(input.drainingNotes) !== null) payload.drainingNotes = text(input.drainingNotes)
      if (text(input.bossNotes) !== null) payload.bossNotes = text(input.bossNotes)
      this._emitOp('checkin', now, payload)
    }
    return this.day(localDate)
  }

  /**
   * Record one event, netting RP against the same real-world thread.
   * @param {Record<string, unknown>} input - caller-supplied event.
   * @returns {Record<string, unknown>} the stored event with its accounting.
   */
  recordEvent(input = {}) {
    const localDate = typeof input.localDate === 'string' ? input.localDate : this.today()
    const summary = typeof input.summary === 'string' ? input.summary.trim() : ''
    if (summary.length === 0) throw new DomainError('missing-summary', 'an event needs a one-line summary')
    const eventType = normalizeEnum('eventType', input.eventType, ['practice', 'capability_evidence', 'result_feedback', 'maintenance_recovery'], 'practice')
    const independenceLevel = normalizeEnum('independenceLevel', input.independenceLevel, ['independent', 'guided', 'ai_assisted', 'na'], 'na')
    const feedbackLayer = normalizeEnum('feedbackLayer', input.feedbackLayer, ['action', 'feedback', 'outcome'], 'action')
    const rpTier = normalizeRpTier(input.rpTier)
    const sourceKey = typeof input.sourceKey === 'string' && input.sourceKey.trim().length > 0 ? input.sourceKey.trim() : null
    const historical = sourceKey
      ? this.prepare('SELECT MAX(rp_tier) AS best FROM events_and_rp WHERE source_key = ?').get(sourceKey)
      : null
    const historicalMax = historical?.best === null || historical?.best === undefined ? null : Number(historical.best)
    const rpDelta = sourceKey ? rpDeltaFor(rpTier, historicalMax) : rpTier
    const season = this.activeSeason()
    const seasonCode = 'seasonCode' in input ? input.seasonCode : (season?.seasonCode ?? null)
    const id = typeof input.id === 'string' && input.id.trim().length > 0 ? input.id.trim() : randomUUID()
    const createdAt = this._nextIsoTs(input.createdAt)
    const evidenceRef = typeof input.evidenceRef === 'string' && input.evidenceRef.trim().length > 0 ? input.evidenceRef.trim() : null
    if (this._replaying && this.prepare('SELECT id FROM events_and_rp WHERE id = ?').get(id)) {
      return {
        event: toEvent(this.prepare('SELECT * FROM events_and_rp WHERE id = ?').get(id)),
        accounting: { rpTier, historicalMaxTier: historicalMax, rpDelta: 0, deduplicated: false, sourceKey },
        rp: this.rpTotals(localDate),
        capabilityEvidence: isCapabilityEvidence({ eventType, independenceLevel }),
      }
    }
    this.prepare(`INSERT INTO events_and_rp (
        id, local_date, season_code, week_code, event_type, independence_level,
        feedback_layer, summary, evidence_ref, source_key, rp_tier, rp_delta, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, localDate, seasonCode, weekCodeOf(localDate), eventType,
      independenceLevel, feedbackLayer, summary,
      evidenceRef,
      sourceKey, rpTier, rpDelta, createdAt,
    )
    this._emitOp('event', createdAt, {
      id,
      localDate,
      seasonCode,
      eventType,
      independenceLevel,
      feedbackLayer,
      summary,
      evidenceRef,
      sourceKey,
      rpTier,
      createdAt,
    })
    return {
      event: toEvent(this.prepare('SELECT * FROM events_and_rp WHERE id = ?').get(id)),
      accounting: {
        rpTier,
        historicalMaxTier: historicalMax,
        rpDelta,
        deduplicated: sourceKey !== null && rpDelta < rpTier,
        sourceKey,
      },
      rp: this.rpTotals(localDate),
      capabilityEvidence: isCapabilityEvidence({ eventType, independenceLevel }),
    }
  }

  /**
   * Persist the settlement portion of a daily row without re-running nested events.
   * @param {Record<string, unknown>} input - settlement fields for `daily_records`.
   * @returns {void}
   */
  _writeSettleRow(input = {}) {
    const localDate = typeof input.localDate === 'string' ? input.localDate : this.today()
    const day = this.day(localDate)
    const text = value => (typeof value === 'string' && value.trim().length > 0 ? value : null)
    const season = this.activeSeason()
    const seasonCode = 'seasonCode' in input ? input.seasonCode : (season?.seasonCode ?? null)
    const now = this._nextIsoTs(input.updatedAt)
    const wrapUpDone = input.wrapUpDone === undefined ? (day.wrapUpDone ? 1 : 0) : (input.wrapUpDone ? 1 : 0)
    this.prepare(`INSERT INTO daily_records (
        local_date, season_code, week_code, phase, hp, mp, soul, focus, will,
        energy_mode, life_mode, today_plan, wrap_up_condition, wrap_up_done,
        one_sentence_log, healing_notes, draining_notes, boss_notes, updated_at
      ) VALUES (?, ?, ?, 'settled', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(local_date) DO UPDATE SET
        phase = 'settled',
        season_code = COALESCE(daily_records.season_code, excluded.season_code),
        one_sentence_log = COALESCE(excluded.one_sentence_log, daily_records.one_sentence_log),
        healing_notes = COALESCE(excluded.healing_notes, daily_records.healing_notes),
        draining_notes = COALESCE(excluded.draining_notes, daily_records.draining_notes),
        boss_notes = COALESCE(excluded.boss_notes, daily_records.boss_notes),
        wrap_up_done = excluded.wrap_up_done,
        updated_at = excluded.updated_at`).run(
      localDate,
      seasonCode,
      weekCodeOf(localDate),
      wrapUpDone,
      text(input.oneSentenceLog), text(input.healingNotes), text(input.drainingNotes),
      text(input.bossNotes),
      now,
    )
    if (!this._replaying && this._onOp) {
      const payload = { localDate, seasonCode, updatedAt: now }
      if (input.wrapUpDone !== undefined) payload.wrapUpDone = Boolean(input.wrapUpDone)
      if (text(input.oneSentenceLog) !== null) payload.oneSentenceLog = text(input.oneSentenceLog)
      if (text(input.healingNotes) !== null) payload.healingNotes = text(input.healingNotes)
      if (text(input.drainingNotes) !== null) payload.drainingNotes = text(input.drainingNotes)
      if (text(input.bossNotes) !== null) payload.bossNotes = text(input.bossNotes)
      this._emitOp('settle_day_row', now, payload)
    }
  }

  /**
   * Settle the day: layer the three feedback kinds, keep the log, and write
   * upgrade candidates only.
   *
   * Any day may be settled, including a pure rest day that never had a
   * check-in: the row is created when absent, with every reading left `null`,
   * so the settlement's log and notes are never silently dropped by an UPDATE
   * that matched no row. An existing row keeps its readings and its plan.
   *
   * Existing readings are never recomputed; a caller may pass `revisions` to
   * change them explicitly. Skill levels do not move here.
   *
   * @param {Record<string, unknown>} input - caller-supplied settlement.
   * @returns {Record<string, unknown>} the settlement receipt.
   */
  settleDay(input = {}) {
    const localDate = typeof input.localDate === 'string' ? input.localDate : this.today()
    if (input.revisions !== undefined) {
      this.logCheckin({ localDate, readings: input.revisions })
    }
    const recorded = []
    if (Array.isArray(input.events)) {
      for (const event of input.events) {
        recorded.push(this.recordEvent({ ...event, localDate }))
      }
    }
    this._writeSettleRow({
      localDate,
      wrapUpDone: input.wrapUpDone,
      oneSentenceLog: input.oneSentenceLog,
      healingNotes: input.healingNotes,
      drainingNotes: input.drainingNotes,
      bossNotes: input.bossNotes,
      updatedAt: input.updatedAt,
      ...('seasonCode' in input ? { seasonCode: input.seasonCode } : {}),
    })
    const candidates = []
    if (Array.isArray(input.skillCandidates)) {
      for (const proposal of input.skillCandidates) candidates.push(this.createUpgradeCandidate(proposal))
    }
    const todayEvents = this.prepare('SELECT feedback_layer, rp_delta, summary FROM events_and_rp WHERE local_date = ? ORDER BY created_at ASC').all(localDate)
    const layers = { action: [], feedback: [], outcome: [] }
    let dayRp = 0
    for (const row of todayEvents) {
      layers[row.feedback_layer]?.push({ summary: row.summary, rpDelta: Number(row.rp_delta) })
      dayRp += Number(row.rp_delta)
    }
    return {
      settled: this.day(localDate),
      dayRp,
      layers,
      recordedEvents: recorded,
      upgradeCandidates: candidates,
      rp: this.rpTotals(localDate),
      activeReminders: this.activeReminders(),
      note: 'Settlement records facts only. Skill levels change only after you confirm a candidate in a review.',
    }
  }

  /**
   * Create one pending upgrade candidate; the node's level is untouched.
   * @param {Record<string, unknown>} proposal - target node and evidence.
   * @returns {Record<string, unknown>} the created candidate.
   */
  createUpgradeCandidate(proposal = {}) {
    const nodeId = typeof proposal.nodeId === 'string' ? proposal.nodeId : ''
    const node = this.prepare('SELECT * FROM skill_nodes WHERE id = ?').get(nodeId)
    if (!node) throw new DomainError('unknown-node', `no skill node with id ${nodeId}`)
    const id = typeof proposal.id === 'string' && proposal.id.trim().length > 0 ? proposal.id.trim() : randomUUID()
    if (this._replaying) {
      const byId = this.prepare('SELECT id, proposed_level, status FROM skill_upgrade_candidates WHERE id = ?').get(id)
      if (byId) return { id: byId.id, nodeId, proposedLevel: Number(byId.proposed_level), evidenceSummary: proposal.evidenceSummary, status: byId.status, duplicate: true }
      if (Number(node.level) >= Number(proposal.proposedLevel)) {
        return { id, nodeId, proposedLevel: Number(proposal.proposedLevel), evidenceSummary: proposal.evidenceSummary, status: 'skipped', duplicate: true }
      }
    }
    const accepted = assertUpgradeCandidate({
      nodeId,
      currentLevel: Number(node.level),
      proposedLevel: proposal.proposedLevel,
      evidence: proposal.evidenceSummary,
    })
    const duplicate = this.prepare(`SELECT id FROM skill_upgrade_candidates
      WHERE node_id = ? AND proposed_level = ? AND status = 'pending'`).get(nodeId, accepted.proposedLevel)
    if (duplicate) {
      return { id: duplicate.id, nodeId, proposedLevel: accepted.proposedLevel, evidenceSummary: proposal.evidenceSummary, status: 'pending', duplicate: true }
    }
    const createdAt = this._nextIsoTs(proposal.createdAt)
    this.prepare(`INSERT INTO skill_upgrade_candidates (id, node_id, proposed_level, evidence_summary, status, created_at, decided_at)
      VALUES (?, ?, ?, ?, 'pending', ?, NULL)`).run(id, nodeId, accepted.proposedLevel, proposal.evidenceSummary, createdAt)
    this._emitOp('upgrade_candidate', createdAt, {
      id,
      nodeId,
      proposedLevel: accepted.proposedLevel,
      evidenceSummary: proposal.evidenceSummary,
      createdAt,
    })
    return { id, nodeId, proposedLevel: accepted.proposedLevel, evidenceSummary: proposal.evidenceSummary, status: 'pending', duplicate: false }
  }

  /**
   * Create a skill node, or edit one without touching its level.
   *
   * The approval wall holds here too: a caller may create a node at its
   * baseline, but raising an existing node's level must go through a pending
   * candidate that the player confirms. Editing a name or the next acceptance
   * criterion is allowed, because neither claims new capability.
   *
   * @param {Record<string, unknown>} input - node identity and edits.
   * @returns {Record<string, unknown>} the stored node and what changed.
   */
  upsertSkillNode(input = {}) {
    const id = typeof input.id === 'string' ? input.id.trim() : ''
    if (id.length === 0) throw new DomainError('missing-node-id', 'a skill node needs an id')
    const treeKey = typeof input.treeKey === 'string' ? input.treeKey.trim() : ''
    const nodeName = typeof input.nodeName === 'string' ? input.nodeName.trim() : ''
    const requestedLevel = input.level === undefined ? BASELINE_ONLY : normalizeLevel(input.level)
    const nextCriteria = typeof input.nextCriteria === 'string' && input.nextCriteria.trim().length > 0
      ? input.nextCriteria
      : null
    const existing = this.prepare('SELECT * FROM skill_nodes WHERE id = ?').get(id)
    const now = this._nextIsoTs(input.updatedAt)

    if (!existing) {
      if (treeKey.length === 0 || !TREE_KEYS.includes(treeKey)) {
        throw new DomainError('unknown-tree', `treeKey must be one of ${TREE_KEYS.join(', ')}, received ${treeKey || '(empty)'}`)
      }
      if (nodeName.length === 0) throw new DomainError('missing-node-name', 'a new skill node needs a nodeName')
      if (requestedLevel > 0) {
        throw new DomainError('approval-wall', `a new node starts at baseline or Lv0; Lv${String(requestedLevel)} needs a confirmed review`)
      }
      this.prepare(`INSERT INTO skill_nodes (id, tree_key, node_name, level, confirmed_evidences_json, next_criteria, updated_at)
        VALUES (?, ?, ?, ?, '[]', ?, ?)`).run(id, treeKey, nodeName, requestedLevel, nextCriteria, now)
      this._emitOp('skill_node', now, {
        id,
        treeKey,
        nodeName,
        level: requestedLevel,
        ...(nextCriteria !== null ? { nextCriteria } : {}),
        updatedAt: now,
      })
      return { created: true, node: this.skillNode(id) }
    }

    const currentLevel = Number(existing.level)
    if (requestedLevel > currentLevel) {
      throw new DomainError(
        'approval-wall',
        `refusing to raise ${id} from Lv${String(currentLevel)} to Lv${String(requestedLevel)} directly; propose an upgrade candidate and let the player confirm it in a review`,
      )
    }
    if (treeKey.length > 0 && treeKey !== existing.tree_key) {
      throw new DomainError('tree-immutable', `node ${id} already belongs to tree ${existing.tree_key}`)
    }
    const resolvedName = nodeName.length > 0 ? nodeName : existing.node_name
    this.prepare(`UPDATE skill_nodes SET node_name = ?, next_criteria = COALESCE(?, next_criteria), updated_at = ? WHERE id = ?`)
      .run(resolvedName, nextCriteria, now, id)
    this._emitOp('skill_node', now, {
      id,
      treeKey: existing.tree_key,
      nodeName: resolvedName,
      ...(nextCriteria !== null ? { nextCriteria } : {}),
      updatedAt: now,
    })
    return { created: false, node: this.skillNode(id) }
  }

  /**
   * Read one skill node.
   * @param {string} id - node id.
   * @returns {Record<string, unknown>} the node.
   */
  skillNode(id) {
    const row = this.prepare('SELECT * FROM skill_nodes WHERE id = ?').get(id)
    if (!row) throw new DomainError('unknown-node', `no skill node with id ${id}`)
    return toSkillNode(row)
  }

  /**
   * Approve or reject candidates by explicit user decision.
   *
   * This is the only path that moves a node's level, and only for the ids the
   * caller names. The whole decision runs in one transaction, so a partial
   * approval can never leave a candidate marked approved with its level or its
   * evidence unwritten. Approving also appends the candidate's evidence to the
   * node's confirmed list, which is what makes the level auditable later.
   *
   * @param {{ approvals?: string[], rejections?: string[] }} decision - explicit decisions.
   * @returns {Record<string, unknown>} what changed.
   */
  decideCandidates(decision = {}) {
    const approved = []
    const rejected = []
    const now = this._nextIsoTs(decision.decidedAt)
    // Replay runs inside the caller's rebuild transaction; avoid nested BEGIN.
    const ownTransaction = !this._replaying
    if (ownTransaction) this.db.exec('BEGIN')
    try {
      for (const id of decision.approvals ?? []) {
        const candidate = this.prepare(`SELECT * FROM skill_upgrade_candidates WHERE id = ? AND status = 'pending'`).get(id)
        if (!candidate) {
          if (this._replaying) continue
          throw new DomainError('unknown-candidate', `no pending candidate with id ${id}`)
        }
        const node = this.prepare('SELECT * FROM skill_nodes WHERE id = ?').get(candidate.node_id)
        if (!node) throw new DomainError('unknown-node', `candidate ${id} points at missing node ${candidate.node_id}`)
        this.prepare(`UPDATE skill_upgrade_candidates SET status = 'approved', decided_at = ? WHERE id = ?`).run(now, id)
        const evidences = safeParseArray(node.confirmed_evidences_json)
        evidences.push({
          level: candidate.proposed_level,
          evidence: candidate.evidence_summary,
          candidateId: id,
          confirmedAt: now,
        })
        this.prepare(`UPDATE skill_nodes SET level = ?, confirmed_evidences_json = ?, updated_at = ? WHERE id = ?`)
          .run(candidate.proposed_level, JSON.stringify(evidences), now, candidate.node_id)
        approved.push({ id, nodeId: candidate.node_id, level: candidate.proposed_level, evidence: candidate.evidence_summary })
      }
      for (const id of decision.rejections ?? []) {
        const outcome = this.prepare(`UPDATE skill_upgrade_candidates SET status = 'rejected', decided_at = ? WHERE id = ? AND status = 'pending'`).run(now, id)
        if (Number(outcome.changes) === 0) {
          if (this._replaying) continue
          throw new DomainError('unknown-candidate', `no pending candidate with id ${id}`)
        }
        rejected.push({ id })
      }
      if (ownTransaction) this.db.exec('COMMIT')
    } catch (error) {
      if (ownTransaction) this.db.exec('ROLLBACK')
      throw error
    }
    if (approved.length > 0 || rejected.length > 0) {
      this._emitOp('decide_candidates', now, {
        approvals: approved.map(entry => entry.id),
        rejections: rejected.map(entry => entry.id),
        decidedAt: now,
      })
    }
    return { approved, rejected, nodes: this.skillNodes() }
  }

  /**
   * Facts for a weekly review, computed rather than recalled.
   * @param {{ weekCode?: string }} [input] - the week to review.
   * @returns {Record<string, unknown>} the review draft.
   */
  weeklyReviewDraft(input = {}) {
    const today = this.today()
    const weekCode = typeof input.weekCode === 'string' ? input.weekCode : weekCodeOf(today)
    const rows = this.prepare('SELECT * FROM daily_records WHERE week_code = ? ORDER BY local_date ASC').all(weekCode)
    const events = this.prepare('SELECT * FROM events_and_rp WHERE week_code = ? ORDER BY created_at ASC').all(weekCode).map(toEvent)
    const track = rows.map(row => {
      const record = toDailyRecord(row, row.local_date, weekCode)
      return { localDate: record.localDate, readings: record.readings, reportedCount: record.reportedCount }
    })
    const blankDays = track.filter(entry => entry.reportedCount === 0).map(entry => entry.localDate)
    const series = track.map(entry => entry.readings)
    const rpBySource = new Map()
    for (const event of events) {
      const key = event.sourceKey ?? `event:${event.id}`
      const current = rpBySource.get(key) ?? { sourceKey: event.sourceKey, tier: 0, credited: 0 }
      current.tier = Math.max(current.tier, event.rpTier)
      current.credited += event.rpDelta
      rpBySource.set(key, current)
    }
    const layers = { action: [], feedback: [], outcome: [] }
    for (const event of events) layers[event.feedbackLayer]?.push({ summary: event.summary, rpDelta: event.rpDelta, localDate: event.localDate })
    return {
      weekCode,
      daysTracked: track.length,
      track,
      blankDays,
      means: dimensionMeans(series),
      weekMean: meanOfReported(series.flatMap(row => DIMENSIONS.map(dimension => row[dimension]))),
      rp: {
        week: events.reduce((sum, event) => sum + event.rpDelta, 0),
        bySource: [...rpBySource.values()],
      },
      layers,
      pendingUpgrades: this.pendingCandidates(),
      promptForPlayer: 'Close with one or two transferable lessons. Ask the player to say them in their own words; record those words verbatim, without rewriting them.',
    }
  }

  /**
   * Close a weekly review, storing the player's own words unchanged.
   * @param {Record<string, unknown>} input - the confirmed review.
   * @returns {Record<string, unknown>} the stored review.
   */
  confirmWeeklyReview(input = {}) {
    const draft = this.weeklyReviewDraft({ weekCode: input.weekCode })
    const takeaways = normalizeVerbatimTakeaways(input.verbatimTakeaways)
    const season = this.activeSeason()
    const seasonCode = 'seasonCode' in input ? input.seasonCode : (season?.seasonCode ?? null)
    const tweaks = Array.isArray(input.nextTweaks) ? input.nextTweaks.filter(item => typeof item === 'string') : []
    const factsSummary = typeof input.factsSummary === 'string' ? input.factsSummary : null
    const confirmedAt = this._nextIsoTs(input.confirmedAt)
    this.prepare(`INSERT INTO weekly_reviews (
        week_code, season_code, stats_json, facts_summary, verbatim_takeaways_json, next_tweaks_json, confirmed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(week_code) DO UPDATE SET
        season_code = excluded.season_code,
        stats_json = excluded.stats_json,
        facts_summary = excluded.facts_summary,
        verbatim_takeaways_json = excluded.verbatim_takeaways_json,
        next_tweaks_json = excluded.next_tweaks_json,
        confirmed_at = excluded.confirmed_at`).run(
      draft.weekCode,
      seasonCode,
      JSON.stringify({ means: draft.means, weekMean: draft.weekMean, rp: draft.rp, blankDays: draft.blankDays }),
      factsSummary,
      JSON.stringify(takeaways),
      JSON.stringify(tweaks),
      confirmedAt,
    )
    this._emitOp('weekly_review', confirmedAt, {
      weekCode: draft.weekCode,
      seasonCode,
      factsSummary,
      verbatimTakeaways: takeaways,
      nextTweaks: tweaks,
      confirmedAt,
    })
    const decisions = input.decisions ? this.decideCandidates(input.decisions) : { approved: [], rejected: [], nodes: this.skillNodes() }
    return { weekCode: draft.weekCode, verbatimTakeaways: takeaways, nextTweaks: tweaks, decisions }
  }

  /**
   * Past reviews, newest first.
   * @param {{ limit?: number }} [options] - bounds.
   * @returns {Array<Record<string, unknown>>} the reviews.
   */
  reviews(options = {}) {
    const limit = Number.isInteger(options.limit) ? options.limit : 10
    return this.prepare('SELECT * FROM weekly_reviews ORDER BY week_code DESC LIMIT ?').all(limit).map(row => ({
      weekCode: row.week_code,
      seasonCode: row.season_code,
      verbatimTakeaways: safeParseArray(row.verbatim_takeaways_json),
      nextTweaks: safeParseArray(row.next_tweaks_json),
      factsSummary: row.facts_summary,
      confirmedAt: row.confirmed_at,
    }))
  }

  /**
   * Declare a new season, closing the previous one first.
   * @param {Record<string, unknown>} input - season declaration.
   * @returns {Record<string, unknown>} the active season and the closed one.
   */
  startSeason(input = {}) {
    const seasonCode = typeof input.seasonCode === 'string' ? input.seasonCode.trim() : ''
    if (seasonCode.length === 0) throw new DomainError('missing-season-code', 'a season needs a code such as S08')
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (name.length === 0) throw new DomainError('missing-season-name', 'a season needs a name')
    const startDate = typeof input.startDate === 'string' ? input.startDate : this.today()
    const endDate = typeof input.endDate === 'string' ? input.endDate : startDate
    if (daysBetween(startDate, endDate) < 0) {
      throw new DomainError('invalid-season-range', 'a season must end on or after it starts')
    }
    const previous = this.activeSeason()
    const closed = previous && previous.seasonCode !== seasonCode
      ? this.closeSeason({ seasonCode: previous.seasonCode, summary: input.closePreviousSummary })
      : null
    const theme = typeof input.theme === 'string' ? input.theme : null
    const mainLines = Array.isArray(input.mainLines) ? input.mainLines : []
    this.prepare(`INSERT INTO seasons (season_code, name, theme, start_date, end_date, main_lines_json, status, closed_summary)
      VALUES (?, ?, ?, ?, ?, ?, 'active', NULL)
      ON CONFLICT(season_code) DO UPDATE SET
        name = excluded.name, theme = excluded.theme, start_date = excluded.start_date,
        end_date = excluded.end_date, main_lines_json = excluded.main_lines_json, status = 'active'`).run(
      seasonCode, name, theme, startDate, endDate, JSON.stringify(mainLines),
    )
    const startedAt = this._nextIsoTs(input.startedAt)
    this._emitOp('season_start', startedAt, { seasonCode, name, theme, startDate, endDate, mainLines, startedAt })
    return { active: this.activeSeason(), closed }
  }

  /**
   * Close a season, freezing its ledger.
   * @param {{ seasonCode: string, summary?: string }} input - the season to close.
   * @returns {Record<string, unknown>} the closed season with its totals.
   */
  closeSeason(input = {}) {
    const seasonCode = typeof input.seasonCode === 'string' ? input.seasonCode : ''
    const row = this.prepare('SELECT * FROM seasons WHERE season_code = ?').get(seasonCode)
    if (!row) throw new DomainError('unknown-season', `no season with code ${seasonCode}`)
    const summary = typeof input.summary === 'string' ? input.summary : null
    this.prepare(`UPDATE seasons SET status = 'closed', closed_summary = ? WHERE season_code = ?`)
      .run(summary, seasonCode)
    const closedAt = this._nextIsoTs(input.closedAt)
    this._emitOp('season_close', closedAt, { seasonCode, summary, closedAt })
    const total = this.prepare('SELECT COALESCE(SUM(rp_delta), 0) AS total FROM events_and_rp WHERE season_code = ?').get(seasonCode)
    return { seasonCode, rp: Number(total.total) }
  }

  /**
   * Emergency triage facts: the season's lines plus the last few days.
   * @returns {Record<string, unknown>} the Lost Mode brief.
   */
  lostModeBrief() {
    const localDate = this.today()
    const season = this.activeSeason()
    const dates = [shiftDate(localDate, -2), shiftDate(localDate, -1), localDate]
    const days = dates.map(date => this.day(date))
    const recent = this.prepare('SELECT * FROM events_and_rp WHERE local_date >= ? ORDER BY local_date DESC, created_at DESC LIMIT 5').all(dates[0]).map(toEvent)
    return {
      localDate,
      season: season ? { seasonCode: season.seasonCode, name: season.name, mainLines: season.mainLines } : null,
      recentDays: days.map(day => ({ localDate: day.localDate, readings: day.readings, phase: day.phase })),
      recentEvents: recent,
      guidance: 'If the player is tired, suggest 15-30 minutes of recovery instead of a task. Otherwise offer exactly one 30-minute minimum action. No long analysis.',
    }
  }

  /**
   * Read one local sync metadata value.
   * @param {string} key - metadata key.
   * @returns {string | null} the stored value, or null.
   */
  getSyncMeta(key) {
    const row = this.prepare('SELECT value FROM sync_meta WHERE key = ?').get(key)
    return row ? String(row.value) : null
  }

  /**
   * Persist one local sync metadata value.
   * @param {string} key - metadata key.
   * @param {string} value - string value.
   */
  setSyncMeta(key, value) {
    this.prepare(`INSERT INTO sync_meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, String(value))
  }

  /**
   * Stable random device identifier for this database, generated on first read.
   * Keeps op-log paths disjoint across machines without leaking hostnames.
   * @returns {string} identifier such as `dev-a1b2c3d4`.
   */
  deviceId() {
    const existing = this.getSyncMeta('device_id')
    if (existing) return existing
    const created = `dev-${randomBytes(4).toString('hex')}`
    this.setSyncMeta('device_id', created)
    return created
  }

  /**
   * Export only the six synced ledger tables for a one-time bootstrap snapshot.
   * Local settings (`plugin_settings`) and sync metadata never cross devices.
   * @returns {Record<string, unknown[]>} serialized rows per table.
   */
  exportLedgerSnapshot() {
    return {
      seasons: this.prepare('SELECT * FROM seasons ORDER BY start_date ASC, season_code ASC').all(),
      skillNodes: this.prepare('SELECT * FROM skill_nodes ORDER BY updated_at ASC, id ASC').all(),
      dailyRecords: this.prepare('SELECT * FROM daily_records ORDER BY local_date ASC').all(),
      eventsAndRp: this.prepare('SELECT * FROM events_and_rp ORDER BY created_at ASC, id ASC').all(),
      skillUpgradeCandidates: this.prepare('SELECT * FROM skill_upgrade_candidates ORDER BY created_at ASC, id ASC').all(),
      weeklyReviews: this.prepare('SELECT * FROM weekly_reviews ORDER BY week_code ASC').all(),
    }
  }

  /**
   * Wipe synced ledger tables and applied-op markers prior to a full rebuild.
   * `plugin_settings`, `sync_meta` and `schema_meta` stay untouched.
   */
  clearLedgerTablesForRebuild() {
    this.db.exec('DELETE FROM weekly_reviews')
    this.db.exec('DELETE FROM skill_upgrade_candidates')
    this.db.exec('DELETE FROM events_and_rp')
    this.db.exec('DELETE FROM daily_records')
    this.db.exec('DELETE FROM skill_nodes')
    this.db.exec('DELETE FROM seasons')
    this.db.exec('DELETE FROM sync_applied_ops')
    this._lastTsMs = 0
  }

  /**
   * Insert rows from an initial pre-sync snapshot in foreign/dependency order.
   * @param {Record<string, unknown[]>} snapshot - output of {@link exportLedgerSnapshot}.
   */
  _applyBootstrapSnapshot(snapshot = {}) {
    const insertSeason = this.prepare(`INSERT OR IGNORE INTO seasons (
        season_code, name, theme, start_date, end_date, main_lines_json, status, closed_summary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const row of snapshot.seasons ?? []) {
      insertSeason.run(row.season_code, row.name, row.theme ?? null, row.start_date, row.end_date, row.main_lines_json ?? '[]', row.status ?? 'active', row.closed_summary ?? null)
    }

    const insertNode = this.prepare(`INSERT OR IGNORE INTO skill_nodes (
        id, tree_key, node_name, level, confirmed_evidences_json, next_criteria, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    for (const row of snapshot.skillNodes ?? []) {
      insertNode.run(row.id, row.tree_key, row.node_name, row.level, row.confirmed_evidences_json ?? '[]', row.next_criteria ?? null, row.updated_at)
    }

    const insertDay = this.prepare(`INSERT OR IGNORE INTO daily_records (
        local_date, season_code, week_code, phase, hp, mp, soul, focus, will,
        energy_mode, life_mode, today_plan, wrap_up_condition, wrap_up_done,
        one_sentence_log, healing_notes, draining_notes, boss_notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const row of snapshot.dailyRecords ?? []) {
      insertDay.run(
        row.local_date, row.season_code ?? null, row.week_code, row.phase,
        row.hp ?? null, row.mp ?? null, row.soul ?? null, row.focus ?? null, row.will ?? null,
        row.energy_mode ?? null, row.life_mode ?? null,
        row.today_plan ?? null, row.wrap_up_condition ?? null, row.wrap_up_done ?? 0,
        row.one_sentence_log ?? null, row.healing_notes ?? null, row.draining_notes ?? null, row.boss_notes ?? null,
        row.updated_at,
      )
    }

    const insertEvent = this.prepare(`INSERT OR IGNORE INTO events_and_rp (
        id, local_date, season_code, week_code, event_type, independence_level,
        feedback_layer, summary, evidence_ref, source_key, rp_tier, rp_delta, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const row of snapshot.eventsAndRp ?? []) {
      insertEvent.run(
        row.id, row.local_date, row.season_code ?? null, row.week_code,
        row.event_type, row.independence_level, row.feedback_layer, row.summary,
        row.evidence_ref ?? null, row.source_key ?? null, row.rp_tier, row.rp_delta, row.created_at,
      )
    }

    const insertCandidate = this.prepare(`INSERT OR IGNORE INTO skill_upgrade_candidates (
        id, node_id, proposed_level, evidence_summary, status, created_at, decided_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    for (const row of snapshot.skillUpgradeCandidates ?? []) {
      insertCandidate.run(
        row.id, row.node_id, row.proposed_level, row.evidence_summary,
        row.status, row.created_at, row.decided_at ?? null,
      )
    }

    const insertReview = this.prepare(`INSERT OR IGNORE INTO weekly_reviews (
        week_code, season_code, stats_json, facts_summary, verbatim_takeaways_json, next_tweaks_json, confirmed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    for (const row of snapshot.weeklyReviews ?? []) {
      insertReview.run(
        row.week_code, row.season_code ?? null, row.stats_json,
        row.facts_summary ?? null, row.verbatim_takeaways_json ?? '[]', row.next_tweaks_json ?? '[]',
        row.confirmed_at,
      )
    }
  }

  /**
   * Replay one op envelope deterministically without re-emitting a new op.
   * @param {{ kind: string, ts?: string, payload?: Record<string, unknown> }} op - op envelope.
   */
  applyReplayOp(op) {
    this._replaying = true
    try {
      if (typeof op?.ts === 'string') this._nextIsoTs(op.ts)
      const payload = op?.payload ?? {}
      switch (op?.kind) {
        case 'bootstrap_snapshot':
          this._applyBootstrapSnapshot(payload)
          break
        case 'checkin':
          this.logCheckin(payload)
          break
        case 'settle_day_row':
          this._writeSettleRow(payload)
          break
        case 'event':
          this.recordEvent(payload)
          break
        case 'skill_node':
          this.upsertSkillNode(payload)
          break
        case 'upgrade_candidate':
          this.createUpgradeCandidate(payload)
          break
        case 'decide_candidates':
          this.decideCandidates(payload)
          break
        case 'weekly_review':
          this.confirmWeeklyReview(payload)
          break
        case 'season_start':
          this.startSeason(payload)
          break
        case 'season_close':
          this.closeSeason(payload)
          break
        default:
          break
      }
    } finally {
      this._replaying = false
    }
  }
}
