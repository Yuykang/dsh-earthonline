/**
 * Pure domain rules for EarthOnline: no I/O, no dsh, no browser.
 *
 * Everything a wrong implementation could get silently wrong lives here:
 * five-dimension blanks, same-source RP deduplication, the skill-upgrade
 * approval wall, season isolation, and verbatim takeaway integrity.
 */

/** The five player dimensions, in canonical display order. */
export const DIMENSIONS = Object.freeze(['hp', 'mp', 'soul', 'focus', 'will'])

/** Energy axis and life axis are independent: a high-energy day may still be pure life. */
export const ENERGY_MODES = Object.freeze(['low', 'standard', 'high', 'emergency'])
export const LIFE_MODES = Object.freeze(['action', 'life', 'recovery'])

/** Day phases; `settled` is reached only through an explicit settlement. */
export const PHASES = Object.freeze(['not_started', 'started', 'settled'])

/** Event classification used to decide whether an event is capability evidence. */
export const EVENT_TYPES = Object.freeze(['practice', 'capability_evidence', 'result_feedback', 'maintenance_recovery'])
/** How independently the work was done; `ai_assisted` never counts as capability evidence. */
export const INDEPENDENCE_LEVELS = Object.freeze(['independent', 'guided', 'ai_assisted', 'na'])
/** The three feedback layers that must never be conflated. */
export const FEEDBACK_LAYERS = Object.freeze(['action', 'feedback', 'outcome'])

/** Allowed RP tiers. Anything else is a caller bug, not a player choice. */
export const RP_TIERS = Object.freeze([0, 1, 5, 10])

/** Level of a skill node that has only a baseline and no administered level yet. */
export const BASELINE_ONLY = -1
/** Highest administered skill level. */
export const MAX_LEVEL = 5

/** Raised for a caller mistake that must never be silently repaired. */
export class DomainError extends Error {
  /**
   * @param {string} code - stable machine-readable code.
   * @param {string} message - human-readable explanation.
   */
  constructor(code, message) {
    super(message)
    this.name = 'DomainError'
    this.code = code
  }
}

/** @param {unknown} value @returns {value is number} */
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * Validate one dimension reading and normalize it.
 *
 * A missing or explicitly blank reading is `null`, never `0`: the panel shows
 * "not reported", and every statistic excludes it. A reported reading must be
 * within 1..10 on a 0.5 step, because the scale has no zero point.
 *
 * @param {string} name - dimension name, for error messages.
 * @param {unknown} value - caller-supplied reading.
 * @returns {number | null} the normalized reading.
 */
export function normalizeReading(name, value) {
  if (value === null || value === undefined) return null
  if (!isFiniteNumber(value)) {
    throw new DomainError('invalid-reading', `${name} must be a number between 1 and 10, or null when unreported`)
  }
  if (value === 0) {
    throw new DomainError('zero-reading', `${name} cannot be 0: an unreported dimension is stored as null, never as zero`)
  }
  if (value < 1 || value > 10) {
    throw new DomainError('out-of-range-reading', `${name} must be between 1 and 10, received ${value}`)
  }
  if (Math.round(value * 2) !== value * 2) {
    throw new DomainError('invalid-step-reading', `${name} must move in 0.5 steps, received ${value}`)
  }
  return value
}

/**
 * Normalize a whole reading set, keeping unreported dimensions as `null`.
 * @param {Record<string, unknown>} readings - any subset of the five dimensions.
 * @returns {Record<string, number | null>} all five dimensions, blanks as `null`.
 */
export function normalizeReadings(readings) {
  if (readings === null || typeof readings !== 'object') {
    throw new DomainError('invalid-readings', 'readings must be an object keyed by dimension')
  }
  const out = {}
  for (const dimension of DIMENSIONS) out[dimension] = normalizeReading(dimension, readings[dimension])
  return out
}

/**
 * Mean of the reported dimensions only.
 *
 * An all-blank day has no mean at all: returning 0 would drag every chart and
 * weekly figure to the floor, which is exactly the failure this guards.
 *
 * @param {Iterable<unknown>} values - readings, blanks included.
 * @returns {number | null} the mean, or `null` when nothing was reported.
 */
export function meanOfReported(values) {
  let sum = 0
  let count = 0
  for (const value of values) {
    if (!isFiniteNumber(value)) continue
    sum += value
    count += 1
  }
  return count === 0 ? null : sum / count
}

/**
 * Per-dimension means across a series of readings.
 * @param {Array<Record<string, unknown>>} series - one reading set per day.
 * @returns {Record<string, number | null>} one mean per dimension, or `null` per blank dimension.
 */
export function dimensionMeans(series) {
  const out = {}
  for (const dimension of DIMENSIONS) out[dimension] = meanOfReported(series.map(row => row?.[dimension]))
  return out
}

/**
 * Validate and normalize one RP tier.
 * @param {unknown} tier - caller-supplied tier.
 * @returns {number} the tier.
 */
export function normalizeRpTier(tier) {
  if (tier === null || tier === undefined) return 0
  if (!RP_TIERS.includes(tier)) {
    throw new DomainError('invalid-rp-tier', `RP tier must be one of ${RP_TIERS.join(', ')}, received ${String(tier)}`)
  }
  return tier
}

/**
 * Net RP this event may add, given the best tier already credited to the same
 * real-world thread.
 *
 * One thread is one `sourceKey` (a job application, a tenancy search). The
 * ledger keeps only the highest tier ever reached, so reporting +5 twice adds
 * nothing and reaching +10 after +5 adds exactly +5. A different thread or a
 * keyless event is its own source, so it is never netted against anything.
 *
 * @param {number} newTier - tier of the event being recorded.
 * @param {number | null} historicalMaxTier - highest tier already credited for the same key.
 * @returns {number} the non-negative net delta.
 */
export function rpDeltaFor(newTier, historicalMaxTier) {
  const tier = normalizeRpTier(newTier)
  const previous = historicalMaxTier === null || historicalMaxTier === undefined ? null : normalizeRpTier(historicalMaxTier)
  if (previous === null) return tier
  return Math.max(0, tier - previous)
}

/**
 * Normalize a skill level or baseline marker.
 * @param {unknown} level - `BASELINE_ONLY` or 0..MAX_LEVEL.
 * @returns {number} the level.
 */
export function normalizeLevel(level) {
  if (level === BASELINE_ONLY) return BASELINE_ONLY
  if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) {
    throw new DomainError('invalid-level', `level must be ${BASELINE_ONLY} (baseline only) or 0..${MAX_LEVEL}`)
  }
  return level
}

/**
 * The approval wall: a daily settlement may only propose an upgrade.
 *
 * A candidate is created for a target node; the node's administered level does
 * not move until a human confirms the candidate in a review. This function is
 * the single place that decides whether a proposal is even admissible, so no
 * caller can route around the wall.
 *
 * @param {{ nodeId: string, currentLevel: number, proposedLevel: unknown, evidence?: string }} input - the proposal.
 * @returns {{ nodeId: string, currentLevel: number, proposedLevel: number }} the accepted proposal.
 */
export function assertUpgradeCandidate(input) {
  const current = normalizeLevel(input.currentLevel)
  const proposed = normalizeLevel(input.proposedLevel)
  if (current === BASELINE_ONLY && proposed < 0) {
    throw new DomainError('invalid-upgrade', 'a baseline-only node must propose at least Lv0')
  }
  if (proposed <= current) {
    throw new DomainError(
      'non-advancing-upgrade',
      `proposed level ${String(proposed)} does not advance node ${input.nodeId} past its current level ${String(current)}`,
    )
  }
  if (proposed - current > 1) {
    throw new DomainError('skipped-level', `a single candidate may advance one level, not ${String(current)} -> ${String(proposed)}`)
  }
  const evidence = typeof input.evidence === 'string' ? input.evidence.trim() : ''
  if (evidence.length === 0) {
    throw new DomainError('missing-evidence', `an upgrade candidate for ${input.nodeId} needs a concrete evidence summary`)
  }
  return { nodeId: input.nodeId, currentLevel: current, proposedLevel: proposed }
}

/**
 * Whether an event may be cited as capability evidence for an upgrade.
 *
 * Practice proves effort only, and AI-assisted work proves the assistant. Only
 * independent or lightly guided work with a checkable artefact counts.
 *
 * @param {{ eventType: string, independenceLevel: string }} event - a recorded event.
 * @returns {boolean} whether it can back a level change.
 */
export function isCapabilityEvidence(event) {
  if (event.eventType !== 'capability_evidence') return false
  return event.independenceLevel === 'independent' || event.independenceLevel === 'guided'
}

/**
 * Validate an enum-ish field against an allow-list.
 * @param {string} field - field name, for error messages.
 * @param {unknown} value - caller-supplied value.
 * @param {readonly string[]} allowed - accepted values.
 * @param {unknown} fallback - value used when the caller omitted it.
 * @returns {string} the accepted value.
 */
export function normalizeEnum(field, value, allowed, fallback) {
  if (value === null || value === undefined) {
    if (fallback === undefined) throw new DomainError('missing-field', `${field} is required`)
    return String(fallback)
  }
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new DomainError('invalid-enum', `${field} must be one of ${allowed.join(', ')}, received ${String(value)}`)
  }
  return value
}

/**
 * Take the verbatim takeaways exactly as the player said them.
 *
 * These are the player's own words about what they learned; rewriting them
 * would replace the player's insight with the assistant's phrasing, which is
 * the one thing the weekly review must not do. Only structural problems are
 * rejected; the text itself is never trimmed, re-cased, or joined.
 *
 * @param {unknown} input - caller-supplied array of strings.
 * @returns {string[]} the same strings, unchanged.
 */
export function normalizeVerbatimTakeaways(input) {
  if (input === null || input === undefined) return []
  if (!Array.isArray(input)) {
    throw new DomainError('invalid-takeaways', 'verbatimTakeaways must be an array of the player\'s own sentences')
  }
  for (const item of input) {
    if (typeof item !== 'string') {
      throw new DomainError('invalid-takeaways', 'every verbatim takeaway must be a string')
    }
    if (item.trim().length === 0) {
      throw new DomainError('empty-takeaway', 'a verbatim takeaway cannot be blank')
    }
  }
  return input.slice()
}

/**
 * Local calendar date of an instant in a configured time zone.
 * @param {Date} instant - the moment to place.
 * @param {string} timeZone - IANA zone name.
 * @returns {string} `YYYY-MM-DD` in that zone.
 */
export function localDateOf(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant)
  const pick = name => parts.find(part => part.type === name)?.value ?? ''
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

/**
 * ISO-8601 week code of a `YYYY-MM-DD` calendar date.
 * @param {string} date - a local calendar date.
 * @returns {string} `YYYY-Www`.
 */
export function weekCodeOf(date) {
  const [year, month, day] = date.split('-').map(Number)
  const utc = new Date(Date.UTC(year, month - 1, day))
  const weekday = utc.getUTCDay() === 0 ? 7 : utc.getUTCDay()
  utc.setUTCDate(utc.getUTCDate() + 4 - weekday)
  const isoYear = utc.getUTCFullYear()
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4))
  const firstWeekday = firstThursday.getUTCDay() === 0 ? 7 : firstThursday.getUTCDay()
  firstThursday.setUTCDate(firstThursday.getUTCDate() + 4 - firstWeekday)
  const week = 1 + Math.round((utc.getTime() - firstThursday.getTime()) / (7 * 24 * 3600 * 1000))
  return `${isoYear}-W${String(week).padStart(2, '0')}`
}

/**
 * Whole days between two calendar dates.
 * @param {string} from - earlier `YYYY-MM-DD`.
 * @param {string} to - later `YYYY-MM-DD`.
 * @returns {number} day count, negative when `to` precedes `from`.
 */
export function daysBetween(from, to) {
  const parse = value => {
    const [y, m, d] = value.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((parse(to) - parse(from)) / (24 * 3600 * 1000))
}

/**
 * Inclusive list of calendar dates from `from` to `to`.
 * @param {string} from - first date.
 * @param {string} to - last date.
 * @returns {string[]} every date in range, ascending.
 */
export function dateRange(from, to) {
  const out = []
  const [y, m, d] = from.split('-').map(Number)
  const cursor = new Date(Date.UTC(y, m - 1, d))
  const end = daysBetween(from, to)
  for (let index = 0; index <= end; index += 1) {
    const current = new Date(cursor.getTime() + index * 24 * 3600 * 1000)
    out.push(current.toISOString().slice(0, 10))
  }
  return out
}

/**
 * Weekday name of a calendar date, for human-facing briefs.
 * @param {string} date - a local calendar date.
 * @returns {string} the English weekday name.
 */
export function dayName(date) {
  const [y, m, d] = date.split('-').map(Number)
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  return names[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}

/**
 * Shift a calendar date by a number of days.
 * @param {string} date - starting `YYYY-MM-DD`.
 * @param {number} days - day offset.
 * @returns {string} the shifted date.
 */
export function shiftDate(date, days) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + days * 24 * 3600 * 1000).toISOString().slice(0, 10)
}

/**
 * Weekday index and hour of one instant in a configured zone.
 *
 * The index uses JavaScript's own convention — `0` is Sunday, `1`..`6` are
 * Monday..Saturday — so a reminder's `days` list needs no per-zone shifting.
 *
 * @param {Date} instant - the moment to place.
 * @param {string} timeZone - IANA zone name.
 * @returns {{ weekday: number, hour: number } | null} local position, or null when unreadable.
 */
export function localClockOf(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(instant)
  const pick = name => parts.find(part => part.type === name)?.value ?? ''
  const weekday = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[pick('weekday')]
  const hour = Number(pick('hour'))
  if (weekday === undefined || !Number.isFinite(hour)) return null
  return { weekday, hour }
}

/**
 * Reminders whose configured window contains this instant.
 *
 * A reminder is a nudge, not a task: matching it never scores anything and
 * never adds an obligation. It fires when the configured local weekday is in
 * `days` and the local hour falls inside `startHour..endHour` inclusive, so a
 * `17..19` window still fires at 19:30's hour of 19 but not at 20.
 *
 * @param {ReadonlyArray<{ days?: number[], startHour?: number, endHour?: number, text?: string }>} reminders - configured reminders.
 * @param {Date} instant - the moment to test.
 * @param {string} timeZone - IANA zone name used for both the weekday and the hour.
 * @returns {string[]} the texts of every matching reminder, in configured order.
 */
export function matchReminders(reminders, instant, timeZone) {
  if (!Array.isArray(reminders) || reminders.length === 0) return []
  const clock = localClockOf(instant instanceof Date ? instant : new Date(instant), timeZone)
  if (clock === null) return []
  const matched = []
  for (const reminder of reminders) {
    if (!reminder || typeof reminder.text !== 'string' || reminder.text.trim().length === 0) continue
    const days = Array.isArray(reminder.days) ? reminder.days : []
    if (!days.includes(clock.weekday)) continue
    const startHour = Number.isInteger(reminder.startHour) ? reminder.startHour : 0
    const endHour = Number.isInteger(reminder.endHour) ? reminder.endHour : 23
    if (clock.hour < startHour || clock.hour > endHour) continue
    matched.push(reminder.text)
  }
  return matched
}

/**
 * Season position, explicitly a time position and never a completion ratio.
 * @param {{ startDate: string, endDate: string }} season - the active season.
 * @param {string} today - local calendar date.
 * @returns {{ day: number | null, total: number | null, remaining: number | null, inside: boolean }} position facts.
 */
export function seasonPosition(season, today) {
  if (!season) return { day: null, total: null, remaining: null, inside: false }
  const total = daysBetween(season.startDate, season.endDate) + 1
  const elapsed = daysBetween(season.startDate, today)
  const inside = elapsed >= 0 && elapsed < total
  const day = elapsed >= 0 ? Math.min(elapsed + 1, total) : null
  return { day, total, remaining: day === null ? null : Math.max(0, total - day), inside }
}
