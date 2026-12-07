/**
 * Compact conversation-flow cards for the high-frequency `eo_*` tools.
 *
 * A card replaces the raw JSON a tool would otherwise dump into the transcript.
 * Each one is a pure view over the tool's canonical result: it parses the text
 * payload, classifies nothing itself, and carries its own stylesheet so it
 * renders correctly even when the camp page and the drawer are both closed.
 */

import { classifyEvent, dayMean } from './trend-chart.js'
import { call, readingsFromDraft } from './api.js'

/** Dimensions in card order. */
const CARD_DIMENSIONS = ['hp', 'mp', 'soul', 'focus', 'will']

/** The three feedback layers, in the order a card shows them. */
const LAYERS = [
  ['action', 'cardAction'],
  ['feedback', 'cardFeedback'],
  ['outcome', 'cardOutcome'],
]

/**
 * Read a tool result's text payload.
 *
 * The host hands the card a `ToolResultNode` whose canonical value arrived as
 * one or more text blocks. Anything malformed — no blocks, non-text blocks,
 * broken JSON, a JSON scalar — returns `ok: false` with whatever text was
 * available, so a card can degrade to showing the raw text instead of throwing
 * inside the transcript.
 *
 * @param {{ content?: readonly { type: string, text?: string }[] } | null | undefined} block - the tool result node.
 * @returns {{ ok: true, value: object } | { ok: false, rawText: string }} the parsed payload.
 */
export function parseToolPayload(block) {
  const blocks = Array.isArray(block?.content) ? block.content : []
  const rawText = blocks
    .filter(part => part && part.type === 'text' && typeof part.text === 'string')
    .map(part => part.text)
    .join('\n')
  if (rawText.trim().length === 0) return { ok: false, rawText }
  try {
    const value = JSON.parse(rawText)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, rawText }
    }
    return { ok: true, value }
  } catch {
    return { ok: false, rawText }
  }
}

/**
 * Whether the call is still running.
 * @param {string} phase - the slot phase.
 * @returns {boolean} whether no result exists yet.
 */
function isRunning(phase) {
  return phase === 'preparing' || phase === 'start'
}

/**
 * One reading as display text, never turning a blank into a zero.
 * @param {unknown} value - the reading.
 * @param {(key: string) => string} t - dictionary lookup.
 * @returns {string} display text.
 */
function readingText(value, t) {
  return typeof value === 'number' ? String(value) : t('blank')
}

/**
 * Build the three conversation-flow cards.
 * @param {{
 *   React: any,
 *   h: Function,
 *   t: (key: string) => string,
 *   chinese: () => boolean,
 *   css: string,
 *   openCampPage: () => boolean,
 * }} deps - react plus the host facilities a card needs.
 * @returns {{ startupCard: Function, settleCard: Function, eventCard: Function }} the card components.
 */
export function createChatCards(deps) {
  const { React, h, t, chinese, css, openCampPage } = deps

  /**
   * Shared frame: the stylesheet plus a compact card shell.
   * @param {{ tone?: 'normal' | 'error', children: any[] }} props - frame contents.
   * @returns {any} the element.
   */
  function Frame({ tone = 'normal', children }) {
    return h('div', { className: `eo-chatcard${tone === 'error' ? ' is-error' : ''}` },
      h('style', null, css),
      h('div', { className: 'eo-chatbody' }, children))
  }

  /**
   * One-line running card.
   * @param {string} text - the running line.
   * @returns {any} the element.
   */
  function RunningCard(text) {
    return h('div', { className: 'eo-chatcard' },
      h('style', null, css),
      h('div', { className: 'eo-chatrun' }, text))
  }

  /**
   * Error card used by every tool when the call failed.
   * @param {{ block: any }} props - the result node.
   * @returns {any} the element.
   */
  function ErrorCard({ block }) {
    const reason = block?.error?.reason
      || block?.error?.code
      || block?.error?.name
      || parseToolPayload(block).rawText
      || t('cardUnknownError')
    return h(Frame, { tone: 'error' },
      h('div', { className: 'eo-chatrow' },
        h('span', { className: 'eo-chathead' }, `⚠️ ${t('cardErrorTitle')}`),
        block?.error?.code ? h('span', { className: 'eo-chattag' }, block.error.code) : null),
      h('p', { className: 'eo-chattext' }, String(reason)))
  }

  /**
   * Parse, or render the error/unparsable fallback.
   * @param {{ phase: string, block: any }} props - slot props.
   * @param {{ running: string }} options - the running line.
   * @returns {{ ok: true, value: any } | { ok: false, node: any }} parsed value or a fallback node.
   */
  function prepare(props, options) {
    if (isRunning(props.phase)) return { ok: false, node: RunningCard(options.running) }
    if (props.block?.isError === true) return { ok: false, node: ErrorCard({ block: props.block }) }
    const parsed = parseToolPayload(props.block)
    if (!parsed.ok) {
      return {
        ok: false,
        node: h(Frame, {},
          h('div', { className: 'eo-chatrow' },
            h('span', { className: 'eo-chathead' }, options.running.replace(/正在.*$/, '').trim() || t('cardTitle'))),
          h('p', { className: 'eo-chattext' }, parsed.rawText || t('cardEmptyPayload'))),
      }
    }
    return { ok: true, value: parsed.value }
  }

  /**
   * The startup brief card.
   * @param {any} props - slot props.
   * @returns {any} the element.
   */
  function StartupCard(props) {
    // Every hook comes before any early return. A tool card re-renders from
    // `start` to `result` on the same mounted instance, so a branch that
    // skipped these hooks would change the hook count between renders and
    // break React's rules.
    const [override, setOverride] = React.useState(null)
    const [open, setOpen] = React.useState(false)
    const [draft, setDraft] = React.useState({})
    const [busy, setBusy] = React.useState(false)
    const [notice, setNotice] = React.useState(null)
    const [quickSubmitFailed, setQuickSubmitFailed] = React.useState(null)
    const [saved, setSaved] = React.useState(false)

    const prepared = prepare(props, { running: `☀️ ${t('cardStartupRunning')}` })
    if (!prepared.ok) return prepared.node
    const brief = prepared.value
    const today = brief.today ?? {}
    const readings = today.readings ?? {}
    const position = brief.timePosition ?? {}

    const shown = override ?? readings

    const dims = CARD_DIMENSIONS.map(key => {
      const value = shown[key]
      const blank = typeof value !== 'number'
      return h('div', { key, className: `eo-chatdim${blank ? ' is-blank' : ''}` },
        h('span', { className: 'eo-chatdim-k' }, key.toUpperCase()),
        h('span', { className: 'eo-chatdim-v' }, blank ? t('blank') : String(value)))
    })

    const where = position.day !== null && position.day !== undefined
      ? `${t('cardTimePosition')} ${t('day')} ${position.day}/${position.total} ${t('dayUnit')}（${t('notRatio')}）`
      : brief.weekCode

    const baseline = brief.baseline
      ? `${t('baseline')} ${brief.baseline.localDate} · ${t('dayMeanLabel')} ${meanText(brief.baseline.readings)}`
      : t('noBaseline')

    const rp = brief.rp ?? {}

    const submit = async () => {
      const { readings: payload } = readingsFromDraft(draft)
      if (Object.keys(payload).length === 0) {
        setNotice(t('quickReportHint'))
        return
      }
      setBusy(true)
      setNotice(null)
      setQuickSubmitFailed(null)
      try {
        const stored = await call('checkin', { method: 'POST', body: { readings: payload } })
        const next = stored?.readings ?? payload
        setOverride(previous => ({ ...(previous ?? readings), ...next }))
        setNotice(t('cardCheckinSaved'))
        setDraft({})
        // A saved report folds the form away even when a dimension is still
        // blank: the player has answered, not stalled.
        setOpen(false)
        setSaved(true)
      } catch (error) {
        // The domain owns validation: show exactly what it refused.
        setQuickSubmitFailed(error && error.message ? error.message : String(error))
      } finally {
        setBusy(false)
      }
    }

    const fields = CARD_DIMENSIONS.map(key => h('label', { key, className: 'eo-chatfield' },
      h('span', null, key.toUpperCase()),
      h('input', {
        className: 'eo-chatinput',
        type: 'number',
        min: 1,
        max: 10,
        step: 0.5,
        value: draft[key] ?? '',
        placeholder: t('blank'),
        onChange: event => setDraft(previous => ({ ...previous, [key]: event.target.value })),
      })))

    // The quick form is offered while something is unreported, and stays
    // available after a save so a correction is still one click away.
    const missing = CARD_DIMENSIONS.some(key => typeof shown[key] !== 'number')

    return h(Frame, {},
      h('div', { className: 'eo-chatrow' },
        h('span', { className: 'eo-chathead' }, `☀️ ${t('cardStartupTitle')}`),
        h('span', { className: `eo-chattag${saved ? ' success' : ''}` },
          saved ? t('cardSavedBadge') : t('cardReadOnly')),
        h('span', { className: 'eo-chatpill' }, where)),
      h('div', { className: 'eo-chatdims' }, dims),
      h('div', { className: 'eo-chatmeta' }, baseline),
      h('div', { className: 'eo-chatrp' },
        h('span', null, t('rpWeek'), ' ', h('b', null, String(rp.week ?? 0))),
        h('span', null, t('rpSeason'), ' ', h('b', null, String(rp.season ?? 0))),
        brief.archivedSeason
          ? h('span', { className: 'is-faint' }, `${t('rpArchived')} ${brief.archivedSeason.seasonCode} `, h('b', null, String(brief.archivedSeason.rp)))
          : null),
      Array.isArray(brief.activeReminders) && brief.activeReminders.length > 0
        ? h('div', { className: 'eo-chatnote' }, `💡 ${brief.activeReminders.join(' · ')}`)
        : null,
      notice ? h('div', { className: 'eo-chatnote is-ok' }, notice) : null,
      quickSubmitFailed ? h('div', { className: 'eo-chatnote is-err' }, quickSubmitFailed) : null,
      missing
        ? h('div', { className: 'eo-chatfoot' },
          h('button', {
            className: 'eo-chatbtn ghost',
            onClick: () => setOpen(value => !value),
            'aria-expanded': open,
          }, open ? t('cancel') : t('cardQuickReport')),
          open
            ? h('div', { className: 'eo-chatquick' },
              h('div', { className: 'eo-chatquick-row' }, fields),
              h('button', {
                className: 'eo-chatbtn primary',
                disabled: busy,
                onClick: () => { void submit() },
              }, busy ? t('submitting') : t('cardConfirmReading')))
            : null)
        : null)
  }

  /**
   * Mean of reported dimensions as display text.
   * @param {Record<string, unknown>} readings - the readings.
   * @returns {string} the mean.
   */
  function meanText(readings) {
    const mean = dayMean(readings ?? {})
    return mean === null ? t('blank') : mean.toFixed(2)
  }

  /**
   * The day-settlement card.
   * @param {any} props - slot props.
   * @returns {any} the element.
   */
  function SettleCard(props) {
    const prepared = prepare(props, { running: `🌙 ${t('cardSettleRunning')}` })
    if (!prepared.ok) return prepared.node
    const receipt = prepared.value
    const settled = receipt.settled ?? {}
    const layers = receipt.layers ?? {}
    const dayRp = typeof receipt.dayRp === 'number' ? receipt.dayRp : 0

    const columns = LAYERS.map(([key, labelKey]) => {
      const rows = Array.isArray(layers[key]) ? layers[key] : []
      return h('div', { key, className: 'eo-chatlayer' },
        h('div', { className: 'eo-chatlayer-t' }, t(labelKey)),
        rows.length === 0
          ? h('div', { className: 'eo-chatlayer-empty' }, t('cardNone'))
          : rows.map((row, index) => h('div', { key: index, className: 'eo-chatlayer-row' },
            h('span', { className: 'eo-chatlayer-s' }, row.summary),
            typeof row.rpDelta === 'number' && row.rpDelta > 0
              ? h('span', { className: 'eo-chatrpmini' }, `+${row.rpDelta}`)
              : null)))
    })

    const observations = [
      settled.healingNotes ? `${t('cardHealing')}：${settled.healingNotes}` : null,
      settled.drainingNotes ? `${t('cardDraining')}：${settled.drainingNotes}` : null,
      settled.bossNotes ? `${t('cardBoss')}：${settled.bossNotes}` : null,
    ].filter(Boolean)

    const candidates = Array.isArray(receipt.upgradeCandidates) ? receipt.upgradeCandidates : []
    const canOpenCamp = typeof openCampPage === 'function'

    return h(Frame, {},
      h('div', { className: 'eo-chatrow' },
        h('span', { className: 'eo-chathead' }, `🌙 ${t('cardSettleTitle')}`),
        h('span', { className: `eo-chatpill${dayRp > 0 ? ' is-ok' : ' is-faint'}` },
          `${t('cardTodayRp')} +${dayRp}${t('cardNetted')}`)),
      h('div', { className: 'eo-chatlayers' }, columns),
      settled.oneSentenceLog
        ? h('p', { className: 'eo-chatquote' }, settled.oneSentenceLog)
        : null,
      observations.length > 0
        ? h('div', { className: 'eo-chatmeta' }, observations.join(' · '))
        : null,
      candidates.length > 0
        ? h('div', { className: 'eo-chatnote' }, t('cardCandidates').replace('{n}', String(candidates.length)))
        : null,
      canOpenCamp
        ? h('div', { className: 'eo-chatfoot end' },
          h('button', { className: 'eo-chatbtn', onClick: () => { openCampPage() } },
            `${t('openCamp')} →`))
        : null)
  }

  /**
   * The event receipt card.
   * @param {any} props - slot props.
   * @returns {any} the element.
   */
  function EventCard(props) {
    const prepared = prepare(props, { running: `📝 ${t('cardEventRunning')}` })
    if (!prepared.ok) return prepared.node
    const receipt = prepared.value
    const event = receipt.event ?? {}
    const accounting = receipt.accounting ?? {}
    const cls = classifyEvent({
      feedbackLayer: event.feedbackLayer,
      eventType: event.eventType,
      rpTier: event.rpTier,
      rpDelta: event.rpDelta,
    })
    const delta = typeof accounting.rpDelta === 'number' ? accounting.rpDelta : 0
    const deduplicated = accounting.deduplicated === true
    const tier = typeof accounting.rpTier === 'number' ? accounting.rpTier : 0

    const rpText = delta === 0
      ? (deduplicated ? t('cardSameSourceZero') : t('rpZero'))
      : (deduplicated ? `${t('cardSameSourceTopUp')} +${delta} RP` : `+${delta} RP`)

    const seasonTotal = receipt.rp?.season

    return h(Frame, {},
      h('div', { className: 'eo-chatrow' },
        h('span', { className: `eo-chattag ${cls.tone}` }, t(cls.key)),
        h('span', { className: 'eo-chatlayer-s' }, event.summary ?? t('cardNoSummary')),
        event.sourceKey ? h('span', { className: 'eo-chattag' }, event.sourceKey) : null),
      h('div', { className: 'eo-chatrow end' },
        h('span', { className: `eo-chatrpval${delta === 0 ? ' is-faint' : ' is-ok'}` }, rpText),
        typeof seasonTotal === 'number'
          ? h('span', { className: 'eo-chatmeta inline' }, `${t('rpSeason')} ${seasonTotal}`)
          : null,
        tier > 0
          ? h('span', { className: 'eo-chatmeta inline' }, `${t('cardTier')} +${tier}`)
          : null))
  }

  return { startupCard: StartupCard, settleCard: SettleCard, eventCard: EventCard }
}
