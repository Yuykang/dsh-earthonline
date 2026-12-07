/**
 * Pure geometry for the five-dimension trend chart.
 *
 * No DOM, no React, no imports: the same functions render the chart in the
 * browser and are asserted directly in Node tests. The one rule that matters
 * most is that a day with no self-report is never drawn at zero — it gets a
 * dashed segment across it and an open dot at an interpolated height.
 */

/** Chart drawing box, in SVG user units. */
export const CHART = Object.freeze({
  width: 360,
  height: 150,
  padLeft: 30,
  padRight: 14,
  padTop: 16,
  padBottom: 30,
  min: 1,
  max: 10,
})

/**
 * Mean of the reported dimensions of one day.
 *
 * An all-blank day has no mean at all. Returning 0 here is precisely the
 * failure that makes a chart dive to the floor on a rest day.
 *
 * @param {Record<string, unknown>} readings - one day's readings, blanks included.
 * @returns {number | null} the mean, or null when nothing was reported.
 */
export function dayMean(readings) {
  if (readings === null || typeof readings !== 'object') return null
  let sum = 0
  let count = 0
  for (const value of Object.values(readings)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    sum += value
    count += 1
  }
  return count === 0 ? null : sum / count
}

/**
 * Map a mean onto a y coordinate inside the drawing box.
 * @param {number} mean - a reported mean.
 * @param {typeof CHART} [box] - the drawing box.
 * @returns {number} the y coordinate.
 */
export function valueToY(mean, box = CHART) {
  const inner = box.height - box.padTop - box.padBottom
  const clamped = Math.min(box.max, Math.max(box.min, mean))
  const ratio = (clamped - box.min) / (box.max - box.min)
  return box.padTop + inner * (1 - ratio)
}

/**
 * Map a day index onto an x coordinate inside the drawing box.
 * @param {number} index - zero-based day index.
 * @param {number} count - total number of days.
 * @param {typeof CHART} [box] - the drawing box.
 * @returns {number} the x coordinate.
 */
export function indexToX(index, count, box = CHART) {
  const inner = box.width - box.padLeft - box.padRight
  if (count <= 1) return box.padLeft + inner / 2
  return box.padLeft + (inner * index) / (count - 1)
}

/**
 * Whether a day is an all-blank day.
 * @param {{ reportedCount?: number, mean?: number | null } | null | undefined} day - one trend day.
 * @returns {boolean} whether the day carries no reading.
 */
function isBlankDay(day) {
  if (day === null || day === undefined) return true
  if (typeof day.reportedCount === 'number') return day.reportedCount === 0
  return day.mean === null || day.mean === undefined
}

/**
 * Build the whole chart model from a series of days.
 *
 * Consecutive reported days join with a solid segment. A run of blank days
 * between two reported days becomes one dashed segment spanning the gap, and
 * each bridged blank day contributes an open marker at the height interpolated
 * between its reported neighbours — so the line is never dragged down to zero.
 *
 * A blank day with no reported day on both sides cannot be bridged. It gets no
 * marker and no label at all: placing it on the floor would read as a reading
 * of zero, which is the one thing this chart must never imply.
 *
 * @param {Array<{ localDate: string, readings?: Record<string, unknown>, reportedCount?: number, mean?: number | null }>} days - the series.
 * @param {typeof CHART} [box] - the drawing box.
 * @returns {{
 *   points: Array<{ index: number, localDate: string, x: number, y: number, mean: number, blank: false }>,
 *   blanks: Array<{ index: number, localDate: string, x: number, y: number | null, mean: null, blank: true, interpolated: number | null, bridged: boolean }>,
 *   solid: Array<{ from: number, to: number, points: Array<{ x: number, y: number }> }>,
 *   dashed: Array<{ from: number, to: number, x1: number, y1: number, x2: number, y2: number, midX: number, midY: number }>,
 *   rangeMean: number | null,
 *   reportedCount: number,
 *   x: (index: number) => number,
 *   y: (mean: number) => number,
 * }} the chart model.
 */
export function buildChart(days, box = CHART) {
  const series = Array.isArray(days) ? days : []
  const count = series.length
  const x = index => indexToX(index, count, box)
  const y = mean => valueToY(mean, box)

  const points = []
  const blanks = []
  const solid = []
  const dashed = []

  const means = series.map(day => {
    if (isBlankDay(day)) return null
    if (typeof day.mean === 'number' && Number.isFinite(day.mean)) return day.mean
    return dayMean(day.readings ?? {})
  })

  series.forEach((day, index) => {
    const mean = means[index]
    const localDate = typeof day?.localDate === 'string' ? day.localDate : ''
    if (mean === null) {
      // `y` stays null until a bridge assigns it; an unbridged blank keeps no
      // drawable position because it has no honest one.
      blanks.push({
        index,
        localDate,
        x: x(index),
        y: null,
        mean: null,
        blank: true,
        interpolated: null,
        bridged: false,
      })
      return
    }
    points.push({ index, localDate, x: x(index), y: y(mean), mean, blank: false })
  })

  // Solid runs: maximal spans of consecutive reported days.
  let runStart = null
  for (let index = 0; index < count; index += 1) {
    const reported = means[index] !== null
    if (reported && runStart === null) runStart = index
    if ((!reported || index === count - 1) && runStart !== null) {
      const runEnd = reported ? index : index - 1
      if (runEnd > runStart) {
        const coords = []
        for (let cursor = runStart; cursor <= runEnd; cursor += 1) {
          coords.push({ x: x(cursor), y: y(means[cursor]) })
        }
        solid.push({ from: runStart, to: runEnd, points: coords })
      }
      runStart = null
    }
  }

  // Dashed bridges: one per gap that has reported days on both sides.
  for (let index = 0; index < count; index += 1) {
    if (means[index] !== null) continue
    let end = index
    while (end + 1 < count && means[end + 1] === null) end += 1
    const before = index - 1
    const after = end + 1
    if (before >= 0 && after < count && means[before] !== null && means[after] !== null) {
      const y1 = y(means[before])
      const y2 = y(means[after])
      const x1 = x(before)
      const x2 = x(after)
      dashed.push({ from: before, to: after, x1, y1, x2, y2, midX: (x1 + x2) / 2, midY: (y1 + y2) / 2 })
      // Interpolate each bridged blank day across the bridge so its marker sits
      // on the dashed line rather than anywhere else.
      const span = after - before
      for (let blankIndex = index; blankIndex <= end; blankIndex += 1) {
        const ratio = (blankIndex - before) / span
        const entry = blanks.find(item => item.index === blankIndex)
        if (entry) {
          entry.y = y1 + (y2 - y1) * ratio
          entry.interpolated = (means[before] ?? 0) + ((means[after] ?? 0) - (means[before] ?? 0)) * ratio
          entry.bridged = true
        }
      }
    }
    index = end
  }

  const reported = means.filter(mean => mean !== null)
  return {
    points,
    blanks,
    solid,
    dashed,
    rangeMean: reported.length === 0 ? null : reported.reduce((total, value) => total + value, 0) / reported.length,
    reportedCount: reported.length,
    x,
    y,
  }
}

/**
 * Decide which days earn an x-axis label, and what that label says.
 *
 * A short range labels every day with its weekday, which is how a person reads
 * a week. A long range cannot: 28 weekday labels overlap into a smear, so the
 * axis is thinned to about six evenly spaced dates, always keeping the first
 * and the last so the range's span stays readable.
 *
 * @param {Array<{ localDate: string }>} days - the series.
 * @param {boolean} chinese - whether to label in Chinese.
 * @param {(key: string) => string} t - dictionary lookup.
 * @returns {Array<{ index: number, text: string }>} the labels to draw.
 */
export function buildAxisLabels(days, chinese, t) {
  const series = Array.isArray(days) ? days : []
  const count = series.length
  if (count === 0) return []

  if (count <= 10) {
    const names = t('weekdays').split(',')
    const labels = []
    for (let index = 0; index < count; index += 1) {
      const date = series[index]?.localDate
      const weekday = weekdayIndex(date)
      if (weekday === null) continue
      const name = names[weekday] ?? ''
      // Chinese names carry their own 周 prefix; English ones are already short.
      labels.push({ index, text: chinese ? name.replace(/^周/, '') : name })
    }
    return labels
  }

  const step = Math.max(1, Math.ceil(count / 6))
  const wanted = new Set([0, count - 1])
  // Skip a candidate that would sit closer than half a step to the last day:
  // at 28 days that is what put 12-05 six pixels from 12-07 and smudged them.
  const gap = Math.ceil(step / 2)
  for (let index = step; index < count - 1; index += step) {
    if (count - 1 - index < gap) continue
    wanted.add(index)
  }
  const labels = []
  for (const index of [...wanted].sort((a, b) => a - b)) {
    const date = series[index]?.localDate ?? ''
    const short = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) ? `${date.slice(5, 7)}-${date.slice(8, 10)}` : ''
    if (short) labels.push({ index, text: short })
  }
  return labels
}

/**
 * Weekday index (0 = Sunday) of a calendar date.
 * @param {string} date - `YYYY-MM-DD`.
 * @returns {number | null} the index, or null when unreadable.
 */
function weekdayIndex(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''))
  if (!match) return null
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay()
}

/**
 * Split one event into the four visual classes the camp list distinguishes.
 *
 * Outcome is a real consequence, feedback is a real response, action with RP is
 * an external action or useful input, and everything else is a life experience
 * that changed nothing measurable. Keeping this in one pure function is what
 * stops the list from colouring a rest day as productivity.
 *
 * @param {{ feedbackLayer?: string, eventType?: string, rpTier?: number, rpDelta?: number }} event - the event.
 * @returns {{ kind: 'outcome' | 'feedback' | 'action' | 'input' | 'life', tone: 'success' | 'business' | 'warn' | 'neutral', key: string }} the class.
 */
export function classifyEvent(event) {
  const layer = event?.feedbackLayer
  const tier = typeof event?.rpTier === 'number' ? event.rpTier : 0
  const delta = typeof event?.rpDelta === 'number' ? event.rpDelta : 0
  if (layer === 'outcome') return { kind: 'outcome', tone: 'success', key: 'layerOutcome' }
  if (layer === 'feedback') return { kind: 'feedback', tone: 'business', key: 'layerFeedback' }
  if (event?.eventType === 'maintenance_recovery' || (tier === 0 && delta === 0)) {
    return { kind: 'life', tone: 'neutral', key: 'layerLife' }
  }
  if (tier >= 5) return { kind: 'action', tone: 'warn', key: 'layerAction' }
  return { kind: 'input', tone: 'business', key: 'layerInput' }
}

/**
 * A pending candidate's readable标题: tree name · node name → target level.
 * @param {{ treeKey?: string | null, nodeName?: string | null, nodeId: string, proposedLevel: number }} candidate - the candidate.
 * @param {(key: string) => string} t - dictionary lookup.
 * @param {ReadonlyArray<[string, string]>} trees - tree keys and their dictionary keys.
 * @returns {string} the heading, never a bare slug.
 */
export function candidateHeading(candidate, t, trees) {
  const treeEntry = trees.find(([key]) => key === candidate.treeKey)
  const treeLabel = treeEntry ? t(treeEntry[1]) : (candidate.treeKey ?? '')
  const nodeLabel = candidate.nodeName ?? candidate.nodeId
  const head = treeLabel ? `${treeLabel} · ${nodeLabel}` : nodeLabel
  return `${head} → Lv${candidate.proposedLevel}`
}
