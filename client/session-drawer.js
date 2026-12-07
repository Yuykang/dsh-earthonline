/**
 * The conversation-side status drawer.
 *
 * It is a right-Sidebar tab body, so it renders in a 260px–380px column: every
 * element is either a single line or a wrapping row, and nothing has a fixed
 * width that could force a horizontal scrollbar.
 *
 * The drawer reads the same ledger the camp page does and never recomputes a
 * rule. It shows what is true now, offers the wrap-up toggle, and sends four
 * short intents to the current conversation.
 */

import { call, postCheckin, subscribe } from './api.js'
import { syncBadgeInfo } from './i18n.js'
import { dayMean } from './trend-chart.js'

/** Dimensions in the order the drawer shows them. */
const DRAWER_DIMENSIONS = ['hp', 'mp', 'soul', 'focus', 'will']

/** The four quick intents, in grid order, with their Chinese and English prompts. */
export const QUICK_INTENTS = Object.freeze([
  { id: 'start', icon: '☀️', zh: '今日启动', en: 'Start today', promptZh: '今天启动', promptEn: 'Start today' },
  { id: 'log', icon: '📝', zh: '补记一笔', en: 'Log an update', promptZh: '补记一条今日进展', promptEn: 'Log an update for today' },
  { id: 'settle', icon: '🌙', zh: '晚间日结', en: 'Settle', promptZh: '今天做晚间日结', promptEn: 'Settle today' },
  { id: 'lost', icon: '🧭', zh: 'Lost Mode', en: 'Lost Mode', promptZh: 'Lost Mode', promptEn: 'Lost Mode' },
])

/** Energy and life mode labels, per language. */
const ENERGY_LABEL = { low: ['低电量', 'Low'], standard: ['标准能量', 'Standard'], high: ['高能', 'High'], emergency: ['应急', 'Emergency'] }
const LIFE_LABEL = { action: ['行动模式', 'Action'], life: ['纯生活', 'Life'], recovery: ['恢复模式', 'Recovery'] }

/**
 * Format one reading for the drawer, never turning a blank into a zero.
 * @param {unknown} value - the reading.
 * @returns {string} the display text.
 */
export function drawerReading(value) {
  return typeof value === 'number' ? String(value) : '—'
}

/**
 * The today-mean line: a number, or an explicit "not reported, not counted as 0".
 * @param {Record<string, unknown>} readings - the day's readings.
 * @param {boolean} chinese - whether to answer in Chinese.
 * @returns {string} the summary line.
 */
export function drawerMeanLine(readings, chinese) {
  const mean = dayMean(readings ?? {})
  if (mean === null) return chinese ? '待报（未计 0）' : 'not reported (not counted as 0)'
  return mean.toFixed(2)
}

/**
 * Build the drawer component.
 * @param {{
 *   React: any,
 *   h: Function,
 *   t: (key: string) => string,
 *   chinese: () => boolean,
 *   fetchToday: () => Promise<any>,
 *   openCampPage: () => boolean,
 *   sendPrompt: (text: string) => Promise<{ ok: boolean, message?: string }>,
 * }} deps - react plus the host facilities the drawer needs.
 * @returns {Function} the React component.
 */
export function createSessionDrawer(deps) {
  const { React, h, t, chinese, fetchToday, openCampPage, sendPrompt, css } = deps

  /** @returns {any} the drawer. */
  return function SessionDrawer(props) {
    const [state, setState] = React.useState({ phase: 'loading', brief: null, error: null })
    const [syncedAt, setSyncedAt] = React.useState(null)
    const [busy, setBusy] = React.useState(null)
    const [notice, setNotice] = React.useState(null)
    // The seat supplies `sessionId` as a standard prop alongside `runtime`, so
    // try the direct prop first and keep the other two as belt-and-braces.
    const tabSessionId = props?.sessionId ?? props?.runtime?.scopeKey ?? null

    const load = React.useCallback(async () => {
      try {
        const brief = await fetchToday()
        setState({ phase: 'ready', brief, error: null })
        setSyncedAt(new Date())
      } catch (error) {
        setState(previous => (previous.brief
          ? { ...previous, error: error.message }
          : { phase: 'failed', brief: null, error: error.message }))
      }
    }, [])

    React.useEffect(() => { void load() }, [load])

    // One stream for the tab's whole life: a tool write in the conversation
    // refreshes the drawer without polling.
    React.useEffect(() => {
      let dispose = () => {}
      let cancelled = false
      void subscribe(() => { void load() }).then(off => {
        if (cancelled) off()
        else dispose = off
      })
      return () => { cancelled = true; dispose() }
    }, [load])

    // The drawer can open in a conversation where the camp page was never
    // mounted, so it carries the stylesheet itself instead of relying on a
    // sibling that may not exist.
    if (state.phase === 'loading') {
      return h('div', { className: 'eo-drawer' },
        h('style', null, css),
        h('div', { className: 'eo-drawnote' }, t('loading')))
    }
    if (state.phase === 'failed') {
      return h('div', { className: 'eo-drawer' },
        h('style', null, css),
        h('div', { className: 'eo-drawnote' }, `${t('failed')}: ${state.error}`),
        h('button', { className: 'eo-btn', onClick: () => { void load() } }, t('retry')))
    }

    const brief = state.brief
    const today = brief.today
    const position = brief.timePosition
    const done = Boolean(today.wrapUpDone)

    const toggleWrapUp = async checked => {
      setBusy('wrapup')
      try {
        await postCheckin({ wrapUpDone: checked })
        await load()
      } catch (error) {
        setNotice(`${t('saveFailed')}: ${error.message}`)
      } finally {
        setBusy(null)
      }
    }

    const openCamp = () => {
      const opened = openCampPage()
      if (!opened) setNotice(t('campUnavailable'))
    }

    const send = async intent => {
      setBusy(intent.id)
      setNotice(null)
      try {
        const result = await sendPrompt(chinese() ? intent.promptZh : intent.promptEn, tabSessionId)
        if (!result.ok) setNotice(result.message ?? t('noSession'))
      } finally {
        setBusy(null)
      }
    }

    const coords = []
    if (brief.season) coords.push(brief.season.seasonCode)
    coords.push(brief.weekCode)
    if (position.day !== null) coords.push(`${t('day')} ${position.day}/${position.total}`)

    const modes = []
    if (today.energyMode) modes.push([t('energyAxis'), (ENERGY_LABEL[today.energyMode] ?? [today.energyMode, today.energyMode])[chinese() ? 0 : 1]])
    if (today.lifeMode) modes.push([t('lifeAxis'), (LIFE_LABEL[today.lifeMode] ?? [today.lifeMode, today.lifeMode])[chinese() ? 0 : 1]])

    const dims = DRAWER_DIMENSIONS.map(key => h('div', {
      key,
      className: `eo-drawdim${typeof today.readings[key] === 'number' ? '' : ' is-blank'}`,
    },
    h('span', { className: 'eo-drawdim-k' }, key.toUpperCase()),
    h('span', { className: 'eo-drawdim-v' }, drawerReading(today.readings[key]))))

    const baselineLine = brief.baseline
      ? h('div', { className: 'eo-drawnote' },
        `${t('baseline')} ${brief.baseline.localDate} · ${t('dayMeanLabel')} ${drawerMeanLine(brief.baseline.readings, chinese())}`)
      : null

    const syncStatus = brief.syncStatus
    const syncBadge = syncBadgeInfo(syncStatus, busy === 'git-sync', t)
    const runSync = async () => {
      setBusy('git-sync')
      setNotice(null)
      try {
        const result = await call('sync-now', { method: 'POST', body: {} })
        if (result?.ok === false) setNotice(result.error ?? t('syncStateError'))
        await load()
      } catch (error) {
        setNotice(error.message)
      } finally {
        setBusy(null)
      }
    }

    return h('div', { className: 'eo-drawer' },
      h('style', null, css),
      // --- header
      h('div', { className: 'eo-drawhead' },
        h('div', { className: 'eo-drawhead-l' },
          h('span', { className: 'eo-drawtitle' }, t('drawerTitle')),
          h('span', { className: 'eo-drawnote' }, coords.join(' · '))),
        h('div', { className: 'eo-drawhead-r' },
          syncStatus?.enabled === true
            ? h('button', {
              className: syncBadge.className,
              disabled: busy === 'git-sync',
              title: syncStatus.lastError ?? syncStatus.lastSyncedAt ?? '',
              onClick: () => { void runSync() },
            }, syncBadge.label)
            : null,
          h('span', { className: 'eo-drawsync' }, syncedAt ? t('liveSync') : t('syncing')),
          h('button', {
            className: 'eo-btn ghost',
            onClick: () => { void load() },
            'aria-label': t('refresh'),
          }, '⟳'))),

      // --- today's readings
      h('section', { className: 'eo-drawcard' },
        h('div', { className: 'eo-drawcard-h' },
          h('span', { className: 'eo-drawcard-t' }, t('todayDims')),
          h('span', { className: 'eo-drawnote' }, drawerMeanLine(today.readings, chinese()))),
        h('div', { className: 'eo-drawdims' }, dims),
        modes.length > 0
          ? h('div', { className: 'eo-drawmodes' },
            modes.map(([label, value]) => h('span', { key: label, className: 'eo-mode' }, label, ' ', h('b', null, value))))
          : null,
        baselineLine),

      // --- wrap-up line
      h('section', { className: `eo-drawcard${done ? ' is-done' : ''}` },
        h('div', { className: 'eo-drawcard-h' },
          h('span', { className: 'eo-drawcard-t' }, t('wrapUp')),
          done ? h('span', { className: 'eo-done-tag' }, t('wrapUpDoneState')) : null),
        today.todayPlan
          ? h('div', { className: 'eo-drawnote' }, `${t('todayPlanLabel')}：${today.todayPlan}`)
          : null,
        h('p', { className: `eo-drawtext${done ? ' eo-done-cond' : ''}` },
          today.wrapUpCondition ?? t('noWrapUp')),
        h('label', { className: 'eo-check' },
          h('input', {
            type: 'checkbox',
            checked: done,
            disabled: busy === 'wrapup',
            onChange: event => { void toggleWrapUp(event.target.checked) },
          }),
          h('span', null, t('wrapUpDoneLabel')))),

      // --- RP ledger
      h('section', { className: 'eo-drawcard' },
        h('div', { className: 'eo-drawcard-h' },
          h('span', { className: 'eo-drawcard-t' }, t('rpCardTitle'))),
        h('div', { className: 'eo-drawrpline' },
          h('span', null, t('rpWeek')), h('b', null, String(brief.rp.week))),
        h('div', { className: 'eo-drawrpline' },
          h('span', null, t('rpSeason')), h('b', null, String(brief.rp.season))),
        brief.archivedSeason
          ? h('div', { className: 'eo-drawrpline is-archived' },
            h('span', null, `${t('rpArchived')} ${brief.archivedSeason.seasonCode}`),
            h('b', null, String(brief.archivedSeason.rp)))
          : null,
        h('div', { className: 'eo-drawnote' }, t('rpCardNote')),
        brief.pendingUpgradeCount > 0
          ? h('div', { className: 'eo-drawalert' },
            h('span', null, t('pendingUpgrade').replace('{n}', String(brief.pendingUpgradeCount))),
            h('button', { className: 'eo-btn', onClick: openCamp }, t('openCamp')))
          : null),

      // --- quick intents
      h('div', { className: 'eo-drawquick' },
        QUICK_INTENTS.map(intent => h('button', {
          key: intent.id,
          className: 'eo-btn eo-drawquick-btn',
          disabled: busy === intent.id,
          onClick: () => { void send(intent) },
        }, `${intent.icon} ${chinese() ? intent.zh : intent.en}`))),

      notice ? h('div', { className: 'eo-drawnote eo-drawerr' }, notice) : null)
  }
}
