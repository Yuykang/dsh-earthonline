/**
 * The camp page: a coordinate bar over a 42/58 two-column board.
 *
 * The left column carries today's readings, the trend chart and the wrap-up
 * line; the right column carries four tabs over a scrolling list plus a
 * fixed-height inspector. The inspector keeps its seat so selecting a row never
 * moves anything — that is why the list has its own scroll box and the
 * inspector sits after it at a fixed minimum height.
 */

import { buildAxisLabels, buildChart, candidateHeading, classifyEvent, dayMean, CHART } from './trend-chart.js'
import { call, fetchDashboard, postCheckin, postDecision, postSkillNode, readingsFromDraft, subscribe } from './api.js'
import { TREES, syncBadgeInfo, weekdayLabel } from './i18n.js'

/** Dimensions in canonical order, with short and long dictionary keys. */
export const DIMENSION_KEYS = [
  ['hp', 'HP', 'body'],
  ['mp', 'MP', 'energy'],
  ['soul', 'SOUL', 'soul'],
  ['focus', 'FOCUS', 'focus'],
  ['will', 'WILL', 'will'],
]

/** Long names per dimension, per language. */
const DIMENSION_LONG_ZH = { body: '身体', energy: '精力', soul: '生活满足感', focus: '专注', will: '行动力' }
const DIMENSION_LONG_EN = { body: 'Body', energy: 'Energy', soul: 'Life satisfaction', focus: 'Focus', will: 'Drive' }

/** Tab ids in display order. */
const TABS = [
  ['events', 'tabEvents'],
  ['skills', 'tabSkills'],
  ['season', 'tabSeason'],
  ['notes', 'tabNotes'],
]

/** Energy and life mode dictionary keys. */
const ENERGY_KEY = { low: 'energyLow', standard: 'energyStandard', high: 'energyHigh', emergency: 'energyEmergency' }
const LIFE_KEY = { action: 'lifeAction', life: 'lifeLife', recovery: 'lifeRecovery' }

/**
 * Format one reading for display, keeping blanks visibly blank.
 * @param {number | null | undefined} value - the reading.
 * @param {(key: string) => string} t - dictionary lookup.
 * @returns {string} display text.
 */
function readingText(value, t) {
  return typeof value === 'number' ? String(value) : t('blank')
}

/**
 * Average of the reported dimensions of one day, as a display string.
 * @param {Record<string, unknown>} readings - the day's readings.
 * @param {(key: string) => string} t - dictionary lookup.
 * @returns {string} the mean, or the blank label.
 */
function meanText(readings, t) {
  const mean = dayMean(readings)
  return mean === null ? t('blank') : mean.toFixed(2)
}

/**
 * Build the camp page component.
 * @param {{ React: any, h: Function, t: (key: string) => string, chinese: () => boolean }} deps - react, element factory, translate, locale probe.
 * @returns {Function} the React component.
 */
export function createCampPage(deps) {
  const { React, h, t, chinese } = deps

  /** @returns {string} the long dimension label in the active language. */
  function longName(key) {
    return (chinese() ? DIMENSION_LONG_ZH : DIMENSION_LONG_EN)[key] ?? key
  }

  /**
   * One dimension chip.
   * @param {any} ctx - render context.
   * @returns {any} the element.
   */
  function DimensionCard({ name, short, longKey, value }) {
    const blank = typeof value !== 'number'
    return h('div', { className: `eo-dim${blank ? ' is-blank' : ''}` },
      h('span', { className: 'k' }, short),
      h('span', { className: 'v' }, blank ? t('blank') : String(value)),
      h('span', { className: 'n', title: longName(longKey) }, longName(longKey)))
  }

  /**
   * The trend chart with its fixed-height readout.
   * @param {{ trend: any[], onHover: Function, selectedDate: string | null }} props - series and hover handlers.
   * @returns {any} the element.
   */
  function TrendChart({ trend, onInspect, activeDate }) {
    const model = buildChart(trend)
    if (model.reportedCount < 2) {
      return h('div', { className: 'eo-card' },
        h('div', { className: 'eo-card-h' },
          h('span', { className: 'eo-card-t' }, t('trendTitle')),
          h('span', { className: 'eo-tiny eo-faint' }, t('trendHint'))),
        h('div', { className: 'eo-empty' }, t('trendNeedMore')))
    }

    const latest = model.points[model.points.length - 1]
    const children = []

    // Grid lines and axis labels for 3 / 5 / 7 / 9.
    for (const value of [9, 7, 5, 3]) {
      const y = model.y(value)
      children.push(h('line', {
        key: `grid-${value}`,
        className: value === 3 ? 'eo-axis-line' : 'eo-grid-line',
        x1: CHART.padLeft, y1: y, x2: CHART.width - CHART.padRight, y2: y,
        strokeDasharray: value === 3 ? undefined : '3 3',
      }))
      children.push(h('text', {
        key: `label-${value}`,
        className: 'eo-axis-text',
        x: 8, y: y + 3.5,
      }, String(value)))
    }

    for (const segment of model.solid) {
      children.push(h('polyline', {
        key: `solid-${segment.from}-${segment.to}`,
        className: 'eo-solid',
        points: segment.points.map(point => `${point.x},${point.y}`).join(' '),
      }))
    }

    for (const bridge of model.dashed) {
      children.push(h('line', {
        key: `dash-${bridge.from}-${bridge.to}`,
        className: 'eo-dashed',
        x1: bridge.x1, y1: bridge.y1, x2: bridge.x2, y2: bridge.y2,
        strokeDasharray: '4 4',
      }))
    }

    for (const point of model.points) {
      const isLatest = latest && point.index === latest.index
      children.push(h('circle', {
        key: `dot-${point.index}`,
        className: isLatest ? 'eo-dot eo-dot-latest' : 'eo-dot',
        cx: point.x, cy: point.y, r: isLatest ? 4 : 3,
      }))
    }

    for (const blank of model.blanks) {
      // An unbridged blank has no honest height, so it gets no marker; its hit
      // target below still lets the reader inspect the day.
      if (!blank.bridged || blank.y === null) continue
      children.push(h('circle', {
        key: `blank-${blank.index}`,
        className: 'eo-dot-blank',
        cx: blank.x, cy: blank.y, r: 3.6,
      }))
    }

    // One label per bridge, not per blank day: a three-day gap would otherwise
    // stack three overlapping "blank" words.
    for (const bridge of model.dashed) {
      children.push(h('text', {
        key: `blank-text-${bridge.from}-${bridge.to}`,
        className: 'eo-blank-text',
        x: bridge.midX, y: bridge.midY - 8, textAnchor: 'middle',
      }, t('blankDay')))
    }

    // X labels: every weekday on a short range, thinned dates on a long one.
    for (const label of buildAxisLabels(trend, chinese(), t)) {
      children.push(h('text', {
        key: `x-${label.index}`,
        className: 'eo-x-text',
        x: model.x(label.index),
        y: CHART.height - 10,
        textAnchor: 'middle',
      }, label.text))
    }

    // Transparent hit targets: one per day, wide enough for a pointer.
    const step = trend.length > 1 ? (CHART.width - CHART.padLeft - CHART.padRight) / (trend.length - 1) : 30
    for (let index = 0; index < trend.length; index += 1) {
      const date = trend[index]?.localDate ?? ''
      children.push(h('rect', {
        key: `hit-${index}`,
        className: 'eo-hit',
        x: model.x(index) - step / 2,
        y: CHART.padTop,
        width: Math.max(step, 8),
        height: CHART.height - CHART.padTop - CHART.padBottom,
        onMouseEnter: () => onInspect(date),
        onClick: () => onInspect(date),
      }))
    }

    return h('div', { className: 'eo-card' },
      h('div', { className: 'eo-card-h' },
        h('span', { className: 'eo-card-t' }, t('trendTitle')),
        h('span', { className: 'eo-tiny eo-faint' },
          `${t('rangeMean')} ${model.rangeMean === null ? t('blank') : model.rangeMean.toFixed(2)} · ${t('trendHint')}`)),
      h('svg', {
        className: 'eo-chart',
        viewBox: `0 0 ${CHART.width} ${CHART.height}`,
        role: 'img',
        'aria-label': `${t('trendTitle')} — ${t('trendHint')}`,
      }, children),
      Readout({ trend, activeDate, t, model }))
  }

  /**
   * The one-line readout under the chart; fixed height so nothing jumps.
   * @returns {any} the element.
   */
  function Readout({ trend, activeDate, model }) {
    const day = trend.find(entry => entry.localDate === activeDate) ?? null
    if (!day) {
      return h('div', { className: 'eo-readout' },
        h('span', null, t('chartIdle')))
    }
    const mean = dayMean(day.readings)
    return h('div', { className: 'eo-readout' },
      h('b', null, day.localDate),
      h('span', null, weekdayLabel(day.localDate, chinese(), t)),
      mean === null
        ? h('span', null, t('allBlankDay'))
        : h('span', null, DIMENSION_KEYS.map(([key, short]) => `${short} ${readingText(day.readings?.[key], t)}`).join(' · ')),
      mean === null ? null : h('span', null, `${t('dayMeanLabel')} ${mean.toFixed(2)}`))
  }

  /**
   * Today's readings, baseline, mode badges and the quick-report form.
   * @returns {any} the element.
   */
  function ReadingsCard({ brief, onSubmitted, busy }) {
    const today = brief.today
    const [open, setOpen] = React.useState(false)
    const [draft, setDraft] = React.useState({})
    const [error, setError] = React.useState(null)

    const baseline = brief.baseline
    const modes = []
    if (today.energyMode) modes.push([t('energyAxis'), t(ENERGY_KEY[today.energyMode] ?? today.energyMode)])
    if (today.lifeMode) modes.push([t('lifeAxis'), t(LIFE_KEY[today.lifeMode] ?? today.lifeMode)])

    const submit = async () => {
      const { readings } = readingsFromDraft(draft)
      if (Object.keys(readings).length === 0) {
        setError(t('quickReportHint'))
        return
      }
      try {
        setError(null)
        await onSubmitted(readings)
        setDraft({})
        setOpen(false)
      } catch (failure) {
        setError(`${t('saveFailed')}: ${failure.message}`)
      }
    }

    const fields = DIMENSION_KEYS.map(([key, short, longKey]) => h('label', { key, className: 'eo-quick-field' },
      h('span', null, short),
      h('input', {
        className: 'eo-input',
        type: 'number',
        min: 1,
        max: 10,
        step: 0.5,
        inputMode: 'decimal',
        value: draft[key] ?? '',
        placeholder: t('blank'),
        'aria-label': `${short} ${longName(longKey)}`,
        onChange: event => setDraft(previous => ({ ...previous, [key]: event.target.value })),
      })))

    return h('section', { className: 'eo-card' },
      h('div', { className: 'eo-card-h' },
        h('span', { className: 'eo-card-t' }, t('todayDims')),
        h('button', {
          className: 'eo-btn ghost',
          onClick: () => setOpen(value => !value),
          'aria-expanded': open,
        }, open ? t('cancel') : t('quickReport'))),
      h('div', { className: 'eo-dims' },
        DIMENSION_KEYS.map(([key, short, longKey]) =>
          h(DimensionCard, { key, name: key, short, longKey, value: today.readings[key] }))),
      h('div', { className: 'eo-tiny eo-muted' },
        today.reportedCount === 0
          ? t('blank')
          : `${t('reportedCount')} ${today.reportedCount} / 5`),
      baseline
        ? h('div', { className: 'eo-baseline' },
          h('span', null, t('baseline')),
          h('b', { className: 'eo-num' }, baseline.localDate),
          h('span', null, DIMENSION_KEYS.map(([key, short]) => `${short} ${readingText(baseline.readings?.[key], t)}`).join(' · ')),
          h('span', { className: 'eo-faint' }, `· ${t('dayMeanLabel')} ${meanText(baseline.readings, t)}`))
        : h('div', { className: 'eo-tiny eo-faint' }, t('noBaseline')),
      modes.length > 0
        ? h('div', { className: 'eo-baseline' },
          modes.map(([label, value]) => h('span', { key: label, className: 'eo-mode' }, label, ' ', h('b', null, value))))
        : null,
      open
        ? h('div', { className: 'eo-quick' },
          h('div', { className: 'eo-tiny eo-faint' }, t('quickReportHint')),
          h('div', { className: 'eo-quick-grid' }, fields),
          error ? h('div', { className: 'eo-tiny', style: { color: 'var(--dsw-alias-state-error-primary)' } }, error) : null,
          h('div', { className: 'eo-actions' },
            h('button', { className: 'eo-btn primary', disabled: busy, onClick: () => { void submit() } },
              busy ? t('submitting') : t('submit')),
            h('button', { className: 'eo-btn ghost', onClick: () => { setDraft({}); setOpen(false) } }, t('cancel'))))
        : null)
  }

  /**
   * The wrap-up line, its checkbox and the season main lines.
   * @returns {any} the element.
   */
  function WrapUpCard({ brief, onToggle, busy }) {
    const today = brief.today
    const done = Boolean(today.wrapUpDone)
    const lines = brief.season?.mainLines ?? []
    return h('section', { className: `eo-card${done ? ' is-done' : ''}` },
      h('div', { className: 'eo-card-h' },
        h('span', { className: 'eo-card-t' }, t('wrapUp')),
        done ? h('span', { className: 'eo-done-tag' }, t('wrapUpDoneState')) : null),
      today.todayPlan
        ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '1px' } },
          h('span', { className: 'eo-tiny eo-faint' }, t('todayPlanLabel')),
          h('span', { className: 'eo-tiny' }, today.todayPlan))
        : null,
      h('p', { className: `eo-insp-body${done ? ' eo-done-cond' : ''}`, style: { margin: 0 } },
        today.wrapUpCondition ?? h('span', { className: 'eo-faint' }, t('noWrapUp'))),
      h('label', { className: 'eo-check' },
        h('input', {
          type: 'checkbox',
          checked: done,
          disabled: busy,
          onChange: event => { void onToggle(event.target.checked) },
        }),
        h('span', null, t('wrapUpDoneLabel'))),
      lines.length > 0
        ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
          h('span', { className: 'eo-tiny eo-faint' }, t('mainLines')),
          h('ul', { className: 'eo-lines' }, lines.map((line, index) => h('li', { key: index }, line))))
        : h('div', { className: 'eo-tiny eo-faint' }, t('noSeason')))
  }

  /**
   * The events tab list.
   * @returns {any} the element.
   */
  function EventsTab({ events, selectedId, onSelect }) {
    if (events.length === 0) return h('div', { className: 'eo-empty' }, t('emptyEvents'))
    return events.map(event => {
      const cls = classifyEvent(event)
      const netted = event.rpDelta !== event.rpTier
      const rpText = event.rpDelta === 0
        ? t('rpZero')
        : netted ? `+${event.rpDelta} ${t('rpNet')}` : `+${event.rpDelta}`
      return h('button', {
        key: event.id,
        className: 'eo-row',
        'aria-pressed': selectedId === event.id,
        onClick: () => onSelect({ kind: 'event', id: event.id }),
      },
      h('span', { className: 'eo-row-main' },
        h('span', { className: 'eo-row-t' }, event.summary),
        h('span', { className: 'eo-row-m' },
          h('span', { className: 'eo-num' }, event.localDate),
          h('span', { className: `eo-tag ${cls.tone}` }, t(cls.key)),
          event.sourceKey ? h('span', { className: 'eo-tag neutral' }, event.sourceKey) : null)),
      h('span', { className: `eo-rp${event.rpDelta === 0 ? ' is-zero' : ''}` }, rpText))
    })
  }

  /**
   * The skills tab: candidate banner, grouped nodes, and the add-node form.
   * @returns {any} the element.
   */
  function SkillsTab({ skills, candidates, selectedId, onSelect, onDecide, onAddNode, busy, notice }) {
    const [formOpen, setFormOpen] = React.useState(false)
    const [draft, setDraft] = React.useState({ id: '', nodeName: '', treeKey: 'creation', level: '-1' })
    const [error, setError] = React.useState(null)

    const parts = []

    if (notice) parts.push(h('div', { key: 'notice', className: 'eo-tiny eo-muted' }, notice))

    if (candidates.length > 0) {
      parts.push(h('div', { key: 'banner', className: 'eo-banner' },
        h('span', { className: 'eo-banner-t' }, t('candidateBanner')),
        candidates.map(candidate => h('div', { key: candidate.id, style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
          h('span', { className: 'eo-banner-h' }, candidateHeading(candidate, t, TREES)),
          h('span', { className: 'eo-banner-e' },
            `${t('candidateLevel')} ${candidate.currentLevel === -1 ? t('baselineOnly') : `Lv${candidate.currentLevel}`}`),
          h('span', { className: 'eo-banner-e' }, `${t('evidence')}：${candidate.evidenceSummary}`),
          h('div', { className: 'eo-actions' },
            h('button', {
              className: 'eo-btn primary',
              disabled: busy === candidate.id,
              onClick: () => { void onDecide(candidate.id, true) },
            }, t('approve')),
            h('button', {
              className: 'eo-btn',
              disabled: busy === candidate.id,
              onClick: () => { void onDecide(candidate.id, false) },
            }, t('reject')))))))
    }

    for (const [treeKey, dictKey] of TREES) {
      const nodes = skills.filter(node => node.treeKey === treeKey)
      if (nodes.length === 0) continue
      parts.push(h('div', { key: `tree-${treeKey}`, className: 'eo-tree' },
        h('div', { className: 'eo-tree-h' }, t(dictKey)),
        nodes.map(node => h('button', {
          key: node.id,
          className: 'eo-row',
          'aria-pressed': selectedId === node.id,
          onClick: () => onSelect({ kind: 'node', id: node.id }),
        },
        h('span', { className: 'eo-row-main' },
          h('span', { className: 'eo-row-t' }, node.nodeName),
          node.nextCriteria ? h('span', { className: 'eo-row-m' }, node.nextCriteria) : null),
        h('span', { className: `eo-lvl${node.level === -1 ? ' is-baseline' : ''}` },
          node.level === -1 ? t('baselineOnly') : `Lv${node.level}`)))))
    }

    if (skills.length === 0) parts.push(h('div', { key: 'empty', className: 'eo-empty' }, t('emptySkills')))

    const submit = async () => {
      try {
        setError(null)
        await onAddNode({
          id: draft.id.trim(),
          nodeName: draft.nodeName.trim(),
          treeKey: draft.treeKey,
          level: Number(draft.level),
        })
        setDraft({ id: '', nodeName: '', treeKey: 'creation', level: '-1' })
        setFormOpen(false)
      } catch (failure) {
        setError(failure.message)
      }
    }

    parts.push(h('div', { key: 'form', className: 'eo-form' },
      h('button', {
        className: 'eo-btn ghost',
        onClick: () => setFormOpen(value => !value),
        'aria-expanded': formOpen,
      }, formOpen ? t('cancel') : t('addNode')),
      formOpen
        ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          h('div', { className: 'eo-tiny eo-faint' }, t('addNodeHint')),
          h('div', { className: 'eo-form-grid' },
            h('div', { className: 'eo-field' },
              h('label', null, t('nodeId')),
              h('input', {
                className: 'eo-input',
                value: draft.id,
                onChange: event => setDraft(previous => ({ ...previous, id: event.target.value })),
              })),
            h('div', { className: 'eo-field' },
              h('label', null, t('nodeName')),
              h('input', {
                className: 'eo-input',
                value: draft.nodeName,
                onChange: event => setDraft(previous => ({ ...previous, nodeName: event.target.value })),
              })),
            h('div', { className: 'eo-field' },
              h('label', null, t('treeKey')),
              h('select', {
                className: 'eo-select',
                value: draft.treeKey,
                onChange: event => setDraft(previous => ({ ...previous, treeKey: event.target.value })),
              }, TREES.map(([key, dictKey]) => h('option', { key, value: key }, t(dictKey))))),
            h('div', { className: 'eo-field' },
              h('label', null, t('level')),
              h('select', {
                className: 'eo-select',
                value: draft.level,
                onChange: event => setDraft(previous => ({ ...previous, level: event.target.value })),
              },
              h('option', { value: '-1' }, t('baselineOnly')),
              h('option', { value: '0' }, 'Lv0')))),
          error ? h('div', { className: 'eo-tiny', style: { color: 'var(--dsw-alias-state-error-primary)' } }, error) : null,
          h('div', { className: 'eo-actions' },
            h('button', { className: 'eo-btn primary', onClick: () => { void submit() }, disabled: busy !== null }, t('save'))))
        : null))

    return parts
  }

  /**
   * The seasons tab.
   * @returns {any} the element.
   */
  function SeasonTab({ seasons, selectedId, onSelect }) {
    if (seasons.length === 0) return h('div', { className: 'eo-empty' }, t('emptySeasons'))
    return seasons.map(season => h('button', {
      key: season.seasonCode,
      className: 'eo-row',
      'aria-pressed': selectedId === season.seasonCode,
      onClick: () => onSelect({ kind: 'season', id: season.seasonCode }),
    },
    h('span', { className: 'eo-row-main' },
      h('span', { className: 'eo-row-t' }, `${season.name}（${season.seasonCode}）`),
      h('span', { className: 'eo-row-m' },
        h('span', { className: `eo-tag ${season.status === 'active' ? 'success' : 'neutral'}` },
          season.status === 'active' ? t('seasonActive') : t('seasonClosed')),
        h('span', { className: 'eo-num' }, `${season.startDate} → ${season.endDate}`))),
    h('span', { className: 'eo-rp' }, `${t('seasonRp')} ${season.rp}`)))
  }

  /**
   * The own-words tab.
   * @returns {any} the element.
   */
  function NotesTab({ reviews, selectedId, onSelect }) {
    if (reviews.length === 0) return h('div', { className: 'eo-empty' }, t('emptyReviews'))
    return reviews.map(review => h('button', {
      key: review.weekCode,
      className: 'eo-row',
      'aria-pressed': selectedId === review.weekCode,
      onClick: () => onSelect({ kind: 'review', id: review.weekCode }),
    },
    h('span', { className: 'eo-row-main' },
      h('span', { className: 'eo-row-t' },
        review.verbatimTakeaways?.[0] ?? `${t('week')} ${review.weekCode}`),
      h('span', { className: 'eo-row-m' },
        h('span', { className: `eo-tag business` }, t('verbatimNote')),
        h('span', { className: 'eo-num' }, review.weekCode)))))
  }

  /**
   * The fixed inspector under the tab list.
   * @returns {any} the element.
   */
  function Inspector({ selection, data, t }) {
    const idle = h('div', { className: 'eo-inspector' },
      h('div', { className: 'eo-insp-h' },
        h('span', { className: 'eo-insp-t' }, t('inspectorIdle')),
        h('span', { className: 'eo-tag' }, t('inspectorReadonly'))),
      h('p', { className: 'eo-insp-body' }, ''))

    if (!selection) return idle

    if (selection.kind === 'event') {
      const event = data.events.find(entry => entry.id === selection.id)
      if (!event) return idle
      const cls = classifyEvent(event)
      const netted = event.rpDelta !== event.rpTier
      return h('div', { className: 'eo-inspector' },
        h('div', { className: 'eo-insp-h' },
          h('span', { className: 'eo-insp-t' }, t('inspectorEvent')),
          h('span', { className: `eo-tag ${cls.tone}` }, t(cls.key))),
        h('p', { className: 'eo-insp-body' }, event.summary),
        h('div', { className: 'eo-insp-kv' },
          h('span', null, t('week'), ' ', h('b', null, event.weekCode)),
          h('span', null, t('rpAccounting'), ' ',
            h('b', null, netted ? `+${event.rpDelta} ${t('rpNet')}` : `+${event.rpDelta}`),
            ` / ${event.rpTier}`),
          h('span', null, t('sourceKey'), ' ', h('b', null, event.sourceKey ?? t('none'))),
          h('span', null, t('evidenceRef'), ' ', h('b', null, event.evidenceRef ?? t('none')))),
        event.evidenceRef
          ? (/^https?:\/\//i.test(event.evidenceRef)
            ? h('a', { className: 'eo-insp-body', href: event.evidenceRef, target: '_blank', rel: 'noreferrer' }, event.evidenceRef)
            : h('p', { className: 'eo-insp-body' }, event.evidenceRef))
          : null)
    }

    if (selection.kind === 'node') {
      const node = data.skills.find(entry => entry.id === selection.id)
      if (!node) return idle
      const evidences = Array.isArray(node.confirmedEvidences) ? node.confirmedEvidences : []
      return h('div', { className: 'eo-inspector' },
        h('div', { className: 'eo-insp-h' },
          h('span', { className: 'eo-insp-t' }, `${t('inspectorNode')} · ${node.nodeName}`),
          h('span', { className: 'eo-tag' }, node.level === -1 ? t('baselineOnly') : `Lv${node.level}`)),
        h('div', { className: 'eo-insp-kv' },
          h('span', null, t('treeKey'), ' ', h('b', null, t((TREES.find(([key]) => key === node.treeKey) ?? [])[1] ?? node.treeKey))),
          h('span', null, t('nextCriteria'), ' ', h('b', null, node.nextCriteria ?? t('none')))),
        evidences.length === 0
          ? h('p', { className: 'eo-insp-body' }, t('noEvidenceYet'))
          : h('ul', { className: 'eo-evid' }, evidences.map((entry, index) => {
            // Evidence rows may be plain strings from older rows, or the
            // structured objects a confirmed candidate now writes.
            if (typeof entry === 'string') return h('li', { key: index }, entry)
            const level = typeof entry?.level === 'number' ? `Lv${entry.level} ` : ''
            const when = typeof entry?.confirmedAt === 'string' ? ` · ${t('confirmedAt')} ${entry.confirmedAt.slice(0, 10)}` : ''
            return h('li', { key: index }, `${level}${entry?.evidence ?? ''}${when}`)
          })))
    }

    if (selection.kind === 'season') {
      const season = data.seasons.find(entry => entry.seasonCode === selection.id)
      if (!season) return idle
      return h('div', { className: 'eo-inspector' },
        h('div', { className: 'eo-insp-h' },
          h('span', { className: 'eo-insp-t' }, `${t('inspectorSeason')} · ${season.name}`),
          h('span', { className: `eo-tag ${season.status === 'active' ? 'success' : 'neutral'}` },
            season.status === 'active' ? t('seasonActive') : t('seasonClosed'))),
        h('div', { className: 'eo-insp-kv' },
          h('span', null, t('seasonRange'), ' ', h('b', null, `${season.startDate} → ${season.endDate}`)),
          h('span', null, t('seasonRp'), ' ', h('b', null, String(season.rp))),
          h('span', null, t('seasonTheme'), ' ', h('b', null, season.theme ?? t('none')))),
        season.mainLines?.length > 0
          ? h('ul', { className: 'eo-evid' }, season.mainLines.map((line, index) => h('li', { key: index }, line)))
          : null,
        h('p', { className: 'eo-insp-body' }, season.closedSummary ?? t('noSummary')))
    }

    if (selection.kind === 'review') {
      const review = data.reviews.find(entry => entry.weekCode === selection.id)
      if (!review) return idle
      return h('div', { className: 'eo-inspector' },
        h('div', { className: 'eo-insp-h' },
          h('span', { className: 'eo-insp-t' }, `${t('inspectorReview')} · ${review.weekCode}`),
          h('span', { className: 'eo-tag business' }, t('verbatimNote'))),
        h('ul', { className: 'eo-evid' },
          (review.verbatimTakeaways ?? []).map((line, index) => h('li', { key: index }, line))),
        review.factsSummary
          ? h('p', { className: 'eo-insp-body' }, `${t('factsSummary')}：${review.factsSummary}`)
          : null,
        review.nextTweaks?.length > 0
          ? h('p', { className: 'eo-insp-body' }, `${t('nextTweaks')}：${review.nextTweaks.join('；')}`)
          : null)
    }

    return idle
  }

  /**
   * The first row of one tab, so a freshly opened tab can show something in the
   * inspector instead of leaving it empty.
   * @param {string} tabId - tab id.
   * @param {any} data - the dashboard.
   * @returns {{ kind: string, id: string } | null} the first selection.
   */
  function firstSelectionOf(tabId, data) {
    if (!data) return null
    if (tabId === 'events') {
      const first = data.events?.[0]
      return first ? { kind: 'event', id: first.id } : null
    }
    if (tabId === 'skills') {
      const first = data.skills?.[0]
      return first ? { kind: 'node', id: first.id } : null
    }
    if (tabId === 'season') {
      const first = data.seasons?.[0]
      return first ? { kind: 'season', id: first.seasonCode } : null
    }
    const first = data.reviews?.[0]
    return first ? { kind: 'review', id: first.weekCode } : null
  }

  /** @returns {any} the page. */
  return function CampPage() {
    const [state, setState] = React.useState({ phase: 'loading', data: null, error: null })
    const [range, setRange] = React.useState('week')
    const [tab, setTab] = React.useState('events')
    const [selection, setSelection] = React.useState(null)
    const [activeDate, setActiveDate] = React.useState(null)
    const [busy, setBusy] = React.useState(null)
    const [notice, setNotice] = React.useState(null)
    const [syncing, setSyncing] = React.useState(false)
    // Kept in a ref so the single long-lived watch reads the current range
    // instead of reconnecting the stream every time the range changes.
    const rangeRef = React.useRef(range)
    rangeRef.current = range

    const load = React.useCallback(async (nextRange) => {
      setSyncing(true)
      try {
        const data = await fetchDashboard(nextRange ?? rangeRef.current)
        setState({ phase: 'ready', data, error: null })
      } catch (error) {
        setState({ phase: 'failed', data: null, error: error.message })
      } finally {
        setSyncing(false)
      }
    }, [])

    React.useEffect(() => { void load(range) }, [range])

    React.useEffect(() => {
      let dispose = () => {}
      let cancelled = false
      void subscribe(() => { void load(rangeRef.current) }).then(off => {
        if (cancelled) off()
        else dispose = off
      })
      return () => { cancelled = true; dispose() }
    }, [])

    // Selecting a tab also selects its first row, so the fixed inspector shows
    // real evidence rather than an empty prompt most of the time.
    React.useEffect(() => {
      if (state.phase !== 'ready') return
      setSelection(previous => {
        if (previous) return previous
        return firstSelectionOf(tab, state.data)
      })
    }, [tab, state.phase, state.data])

    const afterWrite = async (operation, reason) => {
      setBusy(reason)
      try {
        const result = await operation()
        await load(range)
        return result
      } finally {
        setBusy(null)
      }
    }

    if (state.phase === 'loading') {
      return h('div', { className: 'eo-page' }, h('style', null, deps.css),
        h('p', { className: 'eo-muted' }, t('loading')))
    }
    if (state.phase === 'failed') {
      return h('div', { className: 'eo-page' }, h('style', null, deps.css),
        h('div', { className: 'eo-empty' },
          h('p', null, `${t('failed')}: ${state.error}`),
          h('button', { className: 'eo-btn', onClick: () => { void load(range) } }, t('retry'))))
    }

    const data = state.data
    const brief = data.brief
    const position = brief.timePosition
    const archived = (data.seasons ?? []).find(season => season.status === 'closed')

    const coords = [brief.localDate, weekdayLabel(brief.localDate, chinese(), t), brief.weekCode]
    if (brief.season) coords.push(brief.season.name)
    if (position.day !== null) coords.push(`${t('day')} ${position.day}/${position.total}${t('dayUnit')}（${t('notRatio')}）`)

    const syncStatus = data.syncStatus
    const syncBadge = syncBadgeInfo(syncStatus, busy === 'git-sync', t)

    const top = h('div', { className: 'eo-top' },
      h('div', { className: 'eo-top-l' },
        h('h1', { className: 'eo-title' }, `🌍 ${t('title')}`),
        h('div', { className: 'eo-coords' }, coords.join(' · '))),
      h('div', { className: 'eo-top-r' },
        h('span', { className: 'eo-pill' }, t('rpWeek'), h('b', null, String(brief.rp.week))),
        h('span', { className: 'eo-pill' }, t('rpSeason'), h('b', null, String(brief.rp.season))),
        archived
          ? h('span', { className: 'eo-pill is-archived' }, `${t('rpArchived')} ${archived.seasonCode}`, h('b', null, String(archived.rp)))
          : null,
        syncStatus?.enabled === true
          ? h('button', {
            className: syncBadge.className,
            disabled: busy === 'git-sync',
            title: syncStatus.lastError ?? syncStatus.lastSyncedAt ?? '',
            onClick: () => { void afterWrite(() => call('sync-now', { method: 'POST', body: {} }), 'git-sync') },
          }, syncBadge.label)
          : null,
        h('div', { className: 'eo-seg', role: 'group', 'aria-label': t('trendTitle') },
          h('button', { 'aria-pressed': range === 'week', onClick: () => setRange('week') }, t('rangeWeek')),
          h('button', { 'aria-pressed': range === 'season', onClick: () => setRange('season') }, t('rangeSeason'))),
        h('button', { className: 'eo-btn', onClick: () => { void load(range) }, disabled: syncing },
          syncing ? t('syncing') : t('refresh'))))

    const left = h('div', { className: 'eo-col' },
      h(ReadingsCard, {
        brief,
        busy: busy === 'checkin',
        onSubmitted: async readings => { await afterWrite(() => postCheckin({ readings }), 'checkin') },
      }),
      h(TrendChart, {
        trend: data.trend,
        activeDate,
        onInspect: date => setActiveDate(date),
        model: null,
        t,
      }),
      h(WrapUpCard, {
        brief,
        busy: busy === 'wrapup',
        onToggle: async done => { await afterWrite(() => postCheckin({ wrapUpDone: done }), 'wrapup') },
      }))

    const pendingCount = data.pendingCandidates.length
    const tabs = h('div', { className: 'eo-tabs', role: 'tablist' },
      TABS.map(([id, key]) => h('button', {
        key: id,
        className: 'eo-tab',
        role: 'tab',
        'aria-selected': tab === id,
        onClick: () => { setTab(id); setSelection(null) },
      }, t(key), id === 'skills' && pendingCount > 0
        ? h('span', { className: 'eo-badge' }, String(pendingCount))
        : null)))

    let listBody
    if (tab === 'events') {
      listBody = h(EventsTab, { events: data.events, selectedId: selection?.id, onSelect: setSelection })
    } else if (tab === 'skills') {
      listBody = h(SkillsTab, {
        skills: data.skills,
        candidates: data.pendingCandidates,
        selectedId: selection?.id,
        onSelect: setSelection,
        busy,
        notice,
        onDecide: async (id, approved) => {
          try {
            await afterWrite(() => postDecision(id, approved), id)
            setNotice(t('decided'))
          } catch (error) {
            setNotice(error.message)
          }
        },
        onAddNode: async payload => { await afterWrite(() => postSkillNode(payload), 'add-node') },
      })
    } else if (tab === 'season') {
      listBody = h(SeasonTab, { seasons: data.seasons, selectedId: selection?.id, onSelect: setSelection })
    } else {
      listBody = h(NotesTab, { reviews: data.reviews, selectedId: selection?.id, onSelect: setSelection })
    }

    const right = h('div', { className: 'eo-col' },
      h('div', { className: 'eo-card' },
        tabs,
        h('div', { className: 'eo-list' }, listBody)),
      h(Inspector, { selection, data, t }))
    return h('div', { className: 'eo-page' },
      h('style', null, deps.css),
      top,
      h('div', { className: 'eo-grid' }, left, right))
  }
}
