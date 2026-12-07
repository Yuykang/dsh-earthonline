/**
 * Client-half tests: the bundle, the chart geometry, and locale detection.
 *
 * The chart is where a wrong implementation silently lies — a blank day drawn
 * at zero turns a rest day into a collapse — so its geometry is asserted
 * directly rather than through the rendered page.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

import { buildAxisLabels, buildChart, CHART, candidateHeading, classifyEvent, dayMean, valueToY } from '../client/trend-chart.js'
import { readingsFromDraft, resetBridgeBase } from '../client/api.js'
import { QUICK_INTENTS, createSessionDrawer, drawerMeanLine, drawerReading } from '../client/session-drawer.js'
import { isChineseLocale, EN, ZH, makeTranslator, weekdayLabel, TREES } from '../client/i18n.js'
import { CAMP_CSS } from '../client/styles.js'
import { parseToolPayload } from '../client/chat-cards.js'
import { createSettingsView } from '../client/settings-view.js'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

/**
 * Load the built bundle against stub host services.
 * @param {{ locale?: object }} [options] - locale snapshot the page sees.
 * @returns {{ plugin: object, requires: string[] }} the plugin and every module it asked for.
 */
function loadBundle(options = {}) {
  const requires = []
  let plugin
  const React = options.React ?? {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: initial => [initial, () => {}],
    useEffect: () => {},
    useCallback: fn => fn,
  }
  globalThis.window = {
    __ModuleLoader__: {
      load({ id, factory }) {
        plugin = factory(name => {
          requires.push(name)
          if (name !== 'react') throw new Error(`bundled client required "${name}"`)
          return React
        })
      },
    },
  }
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) })
  // The bundle is a classic script that registers itself on window.
  const source = readFileSync(join(root, 'client.js'), 'utf8')
  new Function(source)()
  return { plugin, requires, React }
}

describe('item 1: the built bundle', () => {
  const source = readFileSync(join(root, 'client.js'), 'utf8')

  it('is valid classic script syntax', () => {
    assert.doesNotThrow(() => new Function(source))
  })

  it('registers itself in the host module loader under the package id', () => {
    assert.match(source, /window\.__ModuleLoader__\.load\(/)
    assert.match(source, /id: 'dsh-plugin-earth-online'/)
    assert.match(source, /factory\(require\)/)
  })

  it('requires nothing but react', () => {
    const { requires } = loadBundle()
    assert.deepEqual([...new Set(requires)], ['react'])
  })

  it('carries no import statements and no Node built-ins', () => {
    assert.equal(/^\s*import\s/m.test(source), false)
    assert.equal(source.includes("from 'node:"), false)
  })

  it('holds every client module, not just the entry', () => {
    // The banner names the namespace key, which differs from the file name for
    // the hyphenated modules.
    for (const marker of ['client/i18n.js', 'client/trendChart.js', 'client/styles.js', 'client/api.js', 'client/campPage.js', 'client/entry.js']) {
      assert.equal(source.includes(marker), true, `${marker} is bundled`)
    }
  })

  it('registers the camp page and the sidebar row', () => {
    const { plugin } = loadBundle()
    assert.deepEqual(plugin.inject, ['slots', 'locale'])
    const injected = []
    const registrations = []
    plugin.apply({
      effect: fn => { fn() },
      locale: {
        register: () => () => {},
        getLocale: () => ({ active: 'zh', locales: [], revision: 1 }),
      },
      slots: {
        inject: (key, callback) => { injected.push(key); callback(); return () => {} },
        register: spec => { registrations.push(spec); return () => {} },
      },
    })
    // The camp page and its sidebar row, plus the three conversation tool cards.
    assert.deepEqual(injected.slice(0, 2), ['main', 'sidebar.panellist'])
    assert.equal(injected.filter(key => key === 'tool.call.toolview').length, 3)
    const main = registrations.find(entry => entry.name === 'main')
    const sidebar = registrations.find(entry => entry.name === 'sidebar.panellist')
    assert.equal(main.key, 'earth-online')
    assert.equal(sidebar.id, 'earth-online')
    assert.equal(typeof sidebar.label, 'function')
    assert.equal(sidebar.label(), 'EarthOnline')
  })
})

describe('item 2: locale detection', () => {
  it('reads the snapshot shape the locale service actually publishes', () => {
    assert.equal(isChineseLocale({ active: 'zh', locales: [], revision: 1 }), true)
    assert.equal(isChineseLocale({ active: 'en', locales: [], revision: 9 }), false)
  })

  it('still accepts the older id and locale shapes as fallbacks', () => {
    assert.equal(isChineseLocale({ id: 'zh-CN' }), true)
    assert.equal(isChineseLocale({ locale: 'zh-Hans' }), true)
    assert.equal(isChineseLocale({ id: 'en-US' }), false)
  })

  it('answers false for a missing or unusable snapshot', () => {
    assert.equal(isChineseLocale(null), false)
    assert.equal(isChineseLocale(undefined), false)
    assert.equal(isChineseLocale({}), false)
  })

  it('localizes the weekday instead of leaking English names', () => {
    const tzh = makeTranslator(ZH)
    const ten = makeTranslator(EN)
    // 2026-12-07 is a Monday.
    assert.equal(weekdayLabel('2026-12-07', true, tzh), '周一')
    assert.equal(weekdayLabel('2026-12-07', false, ten), 'Mon')
    assert.equal(weekdayLabel('2026-12-13', true, tzh), '周日')
    assert.equal(weekdayLabel('not-a-date', true, tzh), '')
  })

  it('exposes both dictionaries with the same keys', () => {
    assert.deepEqual(Object.keys(ZH).sort(), Object.keys(EN).sort())
  })
})

describe('item 3: chart geometry and dashed bridges', () => {
  /**
   * Build a trend series with the given means; `null` means an all-blank day.
   * @param {Array<number | null>} means - one mean per day.
   * @returns {Array<Record<string, unknown>>} the series.
   */
  function series(means) {
    return means.map((mean, index) => ({
      localDate: `2026-12-${String(index + 1).padStart(2, '0')}`,
      readings: { hp: mean, mp: null, soul: null, focus: null, will: null },
      reportedCount: mean === null ? 0 : 1,
    }))
  }

  it('treats an all-blank day as having no mean at all', () => {
    assert.equal(dayMean({ hp: null, mp: null, soul: null, focus: null, will: null }), null)
    assert.equal(dayMean({ hp: 6, mp: 8, soul: null, focus: null, will: null }), 7)
    assert.equal(dayMean(undefined), null)
  })

  it('joins consecutive reported days with a solid segment', () => {
    const model = buildChart(series([7, 8, 8]))
    assert.equal(model.solid.length, 1)
    assert.equal(model.solid[0].from, 0)
    assert.equal(model.solid[0].to, 2)
    assert.equal(model.dashed.length, 0)
    assert.equal(model.reportedCount, 3)
  })

  it('bridges a single blank day with a dashed segment', () => {
    const model = buildChart(series([7, null, 8]))
    assert.equal(model.dashed.length, 1)
    assert.equal(model.dashed[0].from, 0)
    assert.equal(model.dashed[0].to, 2)
    assert.equal(model.blanks.length, 1)
  })

  it('collapses a run of blank days into one dashed bridge', () => {
    const model = buildChart(series([7, null, null, null, 9]))
    assert.equal(model.dashed.length, 1)
    assert.equal(model.dashed[0].from, 0)
    assert.equal(model.dashed[0].to, 4)
    assert.equal(model.blanks.length, 3)
  })

  it('never places a blank day at the foot of the chart', () => {
    const model = buildChart(series([8, null, 8]))
    const zeroY = valueToY(CHART.min)
    for (const blank of model.blanks) {
      assert.notEqual(blank.y, zeroY, 'a blank day must not sit at the minimum')
      assert.ok(blank.y >= CHART.padTop - 0.001)
      assert.ok(blank.y <= CHART.height - CHART.padBottom + 0.001)
    }
  })

  it('keeps every coordinate inside the drawing box', () => {
    const model = buildChart(series([1, 5, null, 10, 3, null, 10]))
    const allPoints = [...model.points, ...model.blanks]
    for (const point of allPoints) {
      assert.ok(point.x >= CHART.padLeft - 0.001, `x ${point.x} inside`)
      assert.ok(point.x <= CHART.width - CHART.padRight + 0.001, `x ${point.x} inside`)
      assert.ok(point.y >= CHART.padTop - 0.001, `y ${point.y} inside`)
      assert.ok(point.y <= CHART.height - CHART.padBottom + 0.001, `y ${point.y} inside`)
    }
  })

  it('interpolates a blank marker onto the bridge line', () => {
    const model = buildChart(series([6, null, 10]))
    const blank = model.blanks[0]
    const solidStart = valueToY(6)
    const solidEnd = valueToY(10)
    // The midpoint of the bridge, not the floor.
    assert.ok(Math.abs(blank.y - (solidStart + solidEnd) / 2) < 0.001)
    assert.ok(Math.abs(blank.interpolated - 8) < 0.001)
  })

  it('leaves a leading or trailing blank without a bridge', () => {
    const leading = buildChart(series([null, 7, 8]))
    assert.equal(leading.dashed.length, 0)
    const trailing = buildChart(series([7, 8, null]))
    assert.equal(trailing.dashed.length, 0)
  })

  it('marks only bridged blanks and gives an unbridged blank no height', () => {
    const model = buildChart(series([null, 7, null, 8, null]))
    const bridged = model.blanks.filter(blank => blank.bridged)
    const unbridged = model.blanks.filter(blank => !blank.bridged)
    assert.equal(bridged.length, 1, 'only the surrounded blank is bridged')
    assert.equal(unbridged.length, 2, 'the leading and trailing blanks are not')
    for (const blank of unbridged) assert.equal(blank.y, null, 'an unbridged blank has no drawable height')
    for (const blank of bridged) assert.equal(typeof blank.y, 'number')
  })

  it('exposes one midpoint per dashed bridge for a single label', () => {
    const model = buildChart(series([7, null, null, null, 9]))
    assert.equal(model.dashed.length, 1, 'three blank days still make one bridge')
    const bridge = model.dashed[0]
    assert.equal(bridge.midX, (bridge.x1 + bridge.x2) / 2)
    assert.equal(bridge.midY, (bridge.y1 + bridge.y2) / 2)
    assert.ok(bridge.midY >= CHART.padTop && bridge.midY <= CHART.height - CHART.padBottom)
  })

  it('never sinks a long range\'s leading blanks to the floor', () => {
    // 28 days: the first 21 blank, then a week of readings.
    const means = [...Array(21).fill(null), 6, 7, 8, 7, 6, 5, 7]
    const model = buildChart(series(means))
    assert.equal(model.blanks.length, 21)
    for (const blank of model.blanks) {
      assert.equal(blank.bridged, false)
      assert.equal(blank.y, null, 'a leading blank must never be drawn at the baseline')
    }
    // Only the interior gaps would bridge; here there are none after the lead-in.
    assert.equal(model.dashed.length, 0)
  })

  it('computes the range mean over reported days only', () => {
    const model = buildChart(series([6, null, 10]))
    assert.equal(model.rangeMean, 8)
    assert.equal(model.reportedCount, 2)
  })

  it('reports no mean when every day is blank', () => {
    const model = buildChart(series([null, null, null]))
    assert.equal(model.rangeMean, null)
    assert.equal(model.reportedCount, 0)
    assert.equal(model.points.length, 0)
  })
})

describe('item 2b: x-axis label density', () => {
  /** @returns {Array<{ localDate: string }>} a synthetic series. */
  function days(count) {
    return Array.from({ length: count }, (_, index) => ({
      localDate: `2026-12-${String((index % 28) + 1).padStart(2, '0')}`,
    }))
  }

  it('labels every day with a weekday on a short range', () => {
    const t = makeTranslator(ZH)
    const labels = buildAxisLabels(days(7), true, t)
    assert.equal(labels.length, 7)
    for (const label of labels) {
      assert.equal(label.text.length <= 2, true, `"${label.text}" stays short`)
      assert.equal(/^周/.test(label.text), false, 'the 周 prefix is dropped for space')
    }
  })

  it('thins a long range to about six dates and keeps the ends', () => {
    const t = makeTranslator(ZH)
    const labels = buildAxisLabels(days(28), true, t)
    assert.ok(labels.length >= 5 && labels.length <= 8, `got ${labels.length} labels`)
    assert.equal(labels[0].index, 0, 'the first day is labelled')
    assert.equal(labels[labels.length - 1].index, 27, 'the last day is labelled')
    for (const label of labels) assert.match(label.text, /^\d{2}-\d{2}$/)
    // Sorted and unique, so nothing can overlap by drawing twice.
    const indices = labels.map(label => label.index)
    assert.deepEqual(indices, [...new Set(indices)].sort((a, b) => a - b))
  })

  it('never emits more labels than the short-range rule allows', () => {
    const t = makeTranslator(ZH)
    assert.equal(buildAxisLabels(days(10), true, t).length, 10)
    assert.ok(buildAxisLabels(days(11), true, t).length <= 8)
  })

  it('keeps a real gap between the last two labels', () => {
    const t = makeTranslator(ZH)
    for (const count of [11, 14, 21, 28, 31]) {
      const labels = buildAxisLabels(days(count), true, t)
      const indices = labels.map(label => label.index)
      // The thinned step is ceil(count / 6); half of it is the closest a
      // neighbour may sit to the final day without smudging into it.
      const minGap = Math.ceil(Math.ceil(count / 6) / 2)
      for (let i = 1; i < indices.length; i += 1) {
        const gap = indices[i] - indices[i - 1]
        const isLast = i === indices.length - 1
        assert.ok(
          gap >= minGap,
          `count ${count}: labels ${indices[i - 1]} and ${indices[i]} are only ${gap} apart (min ${minGap})`,
        )
        assert.ok(isLast || gap >= 1)
      }
    }
  })

  it('skips a penultimate label that would crowd the final day', () => {
    const t = makeTranslator(ZH)
    const series = Array.from({ length: 28 }, (_, index) => ({
      localDate: `2026-12-${String(index + 1).padStart(2, '0')}`,
    }))
    const labels = buildAxisLabels(series, true, t)
    const indices = labels.map(label => label.index)
    // Step 5 from 0 reaches 25, which sits only 2 days from the last day (27);
    // the rule drops it, so the final two labels are far apart.
    assert.equal(indices.includes(25), false, 'the crowded penultimate candidate is dropped')
    assert.equal(indices[indices.length - 1], 27, 'the last day is labelled')
    const tailGap = indices[indices.length - 1] - indices[indices.length - 2]
    assert.ok(tailGap >= Math.ceil(Math.ceil(28 / 6) / 2), `tail gap ${tailGap} clears the threshold`)
  })

  it('drops a penultimate candidate that crowds the final day on other ranges', () => {
    const t = makeTranslator(ZH)
    const make = count => Array.from({ length: count }, (_, index) => ({
      localDate: `2026-12-${String((index % 28) + 1).padStart(2, '0')}`,
    }))
    // 35 days steps by 6: candidates are 0,6,12,18,24,30, then the end at 34.
    // 30 sits 4 from 34, which clears the threshold of 3, so both survive.
    const wide = buildAxisLabels(make(35), true, t).map(label => label.index)
    assert.deepEqual(wide, [0, 6, 12, 18, 24, 30, 34])
    // Every surviving pair is ordered and distinct.
    for (let i = 1; i < wide.length; i += 1) {
      assert.ok(wide[i] - wide[i - 1] >= 1)
    }
  })
})

describe('item 4: the quick-report draft defers all validation to core', () => {
  it('keeps an out-of-range and an off-step value exactly as typed', () => {
    const { readings } = readingsFromDraft({ hp: '0', mp: '6.3' })
    assert.equal(readings.hp, 0, '0 is passed through so core can refuse it')
    assert.equal(readings.mp, 6.3, '6.3 is not rounded to 6.5')
  })

  it('drops only an empty box', () => {
    const { readings } = readingsFromDraft({ hp: '', mp: '  ', soul: '7' })
    assert.deepEqual(Object.keys(readings), ['soul'])
    assert.equal(readings.soul, 7)
  })

  it('passes an over-range value through as well', () => {
    const { readings } = readingsFromDraft({ will: '11' })
    assert.equal(readings.will, 11)
  })
})

describe('item 3: list classification and candidate headings', () => {
  it('separates outcome, feedback, external action, input and life', () => {
    assert.equal(classifyEvent({ feedbackLayer: 'outcome', rpTier: 10 }).kind, 'outcome')
    assert.equal(classifyEvent({ feedbackLayer: 'feedback', rpTier: 5 }).kind, 'feedback')
    assert.equal(classifyEvent({ feedbackLayer: 'action', rpTier: 5 }).kind, 'action')
    assert.equal(classifyEvent({ feedbackLayer: 'action', rpTier: 1 }).kind, 'input')
    assert.equal(classifyEvent({ feedbackLayer: 'action', rpTier: 0 }).kind, 'life')
    assert.equal(classifyEvent({ eventType: 'maintenance_recovery', rpTier: 0 }).kind, 'life')
  })

  it('never shows a bare slug id as the candidate heading', () => {
    const t = makeTranslator(ZH)
    const heading = candidateHeading(
      { nodeId: 'ship-one-tool', nodeName: '交付一个工具', treeKey: 'creation', proposedLevel: 2 },
      t,
      TREES,
    )
    assert.equal(heading, '创造输出 · 交付一个工具 → Lv2')
    assert.equal(heading.includes('ship-one-tool'), false)
  })
})

describe('round 3: the right-Sidebar drawer', () => {
  /**
   * Load the bundle with an optional right-Sidebar host.
   * @param {{ withSidebarRight?: boolean }} options - host shape.
   * @returns {{ registered: any[], slots: string[], tabTypes: any[] }} what the plugin did.
   */
  function boot(options = {}) {
    const { plugin } = loadBundle()
    const registered = []
    const slots = []
    const tabTypes = []
    const services = {
      slots: {
        inject: (key, callback) => { slots.push(key); callback(); return () => {} },
        register: (spec, component) => { registered.push({ spec, component }); return () => {} },
      },
      locale: {
        register: () => () => {},
        getLocale: () => ({ active: 'zh', locales: [], revision: 1 }),
      },
    }
    if (options.withSidebarRight) {
      services.sidebarRightTabs = {
        register: definition => { tabTypes.push(definition); return () => {} },
      }
      services.sidebarRight = { openTab: () => {} }
      services.layout = { selectPanel: () => {} }
      services.conversation = { send: async () => ({ accepted: true }) }
    }
    const ctx = {
      effect: fn => { fn() },
      get: name => services[name],
      slotHost: null,
      ...services,
    }
    plugin.apply(ctx)
    return { registered, slots, tabTypes, services }
  }

  it('registers the tab type and its body when the host offers a right Sidebar', () => {
    const { registered, tabTypes } = boot({ withSidebarRight: true })
    assert.equal(tabTypes.length, 1, 'one tab type is registered')
    const type = tabTypes[0]
    assert.equal(type.id, 'dsh-plugin-earth-online')
    assert.equal(type.kind, 'earth-online')
    assert.equal(type.priority, 'extension')
    assert.equal(type.title(''), '营地实时抽屉')
    assert.equal(type.guide.length, 1, 'the guide offers one entry')
    assert.equal(typeof type.guide[0].title(), 'string')

    // The body is registered under the definition's own id, which is the key
    // the right-Sidebar seat resolves.
    const body = registered.find(entry => entry.spec.name === 'sidebar.right.pane.tab')
    assert.ok(body, 'the drawer body is registered')
    assert.equal(body.spec.key, 'dsh-plugin-earth-online')
    assert.equal(typeof body.component, 'function')

    const title = registered.find(entry => entry.spec.name === 'sidebar.right.pane.tab.title')
    assert.ok(title, 'the tab chip title is registered')
    assert.equal(title.spec.key, 'dsh-plugin-earth-online')
  })

  it('still mounts the camp page when the host has no right Sidebar', () => {
    const { registered, tabTypes, slots } = boot({ withSidebarRight: false })
    assert.equal(tabTypes.length, 0, 'no tab type without a registry')
    const main = registered.find(entry => entry.spec.name === 'main')
    const sidebar = registered.find(entry => entry.spec.name === 'sidebar.panellist')
    assert.ok(main, 'the camp page still mounts')
    assert.ok(sidebar, 'the sidebar row still mounts')
    assert.equal(slots.includes('sidebar.right.pane.tab'), false)
    // The camp page, its sidebar row and the settings section mount; only the
    // right-Sidebar seats are absent.
    const nonToolSlots = slots.filter(key => key !== 'tool.call.toolview')
    assert.deepEqual(nonToolSlots, [
      'main', 'sidebar.panellist', 'settings.section', 'settings.section.icon',
    ])
    assert.equal(slots.filter(key => key === 'tool.call.toolview').length, 3)
  })

  it('carries exactly four quick intents covering the four entry points', () => {
    assert.equal(QUICK_INTENTS.length, 4)
    assert.deepEqual(QUICK_INTENTS.map(intent => intent.id), ['start', 'log', 'settle', 'lost'])
    for (const intent of QUICK_INTENTS) {
      assert.equal(typeof intent.promptZh, 'string')
      assert.equal(intent.promptZh.length > 0, true)
      assert.equal(typeof intent.promptEn, 'string')
    }
    // A user types one short line, never a filled-in form.
    const prompts = QUICK_INTENTS.map(intent => intent.promptZh)
    assert.equal(prompts.includes('Lost Mode'), true)
    assert.equal(prompts.includes('今天启动'), true)
  })

  it('shows a dash and an explicit not-counted line for an all-blank day', () => {
    const blank = { hp: null, mp: null, soul: null, focus: null, will: null }
    for (const key of Object.keys(blank)) {
      assert.equal(drawerReading(blank[key]), '—', `${key} shows a dash`)
      assert.notEqual(drawerReading(blank[key]), '0')
    }
    assert.equal(drawerMeanLine(blank, true), '待报（未计 0）')
    assert.equal(drawerMeanLine(blank, false), 'not reported (not counted as 0)')
    // A recorded day still reads as a number.
    assert.equal(drawerReading(6.5), '6.5')
    assert.equal(drawerMeanLine({ hp: 6, mp: 8 }, true), '7.00')
  })
})

describe('round 4: drawer self-styling, scoped send, and late mounting', () => {
  /** A minimal brief the drawer can render. */
  const BRIEF = {
    localDate: '2026-12-07', weekday: 'Monday', weekCode: '2026-W50',
    timePosition: { day: 7, total: 28, inside: true },
    season: null, archivedSeason: null,
    today: {
      localDate: '2026-12-07', weekCode: '2026-W50',
      readings: { hp: 6, mp: null, soul: null, focus: null, will: null },
      reportedCount: 1, energyMode: null, lifeMode: null,
      todayPlan: null, wrapUpCondition: '够了', wrapUpDone: false,
    },
    baseline: null, rp: { week: 0, season: 0, allTime: 0 },
    pendingUpgradeCount: 0, activeReminders: [],
  }

  /**
   * Boot the plugin with a configurable host.
   * @param {{ services?: object, deferInject?: boolean, onInject?: Function }} [options] - host shape.
   * @returns {any} the harness.
   */
  async function boot(options = {}) {
    const { createFakeReact } = await import('./fake-react.js')
    const harness = createFakeReact()
    // A fresh bundle per boot: its bridge-base cache must not carry over.
    const { plugin } = loadBundle({ React: harness.React })
    resetBridgeBase()
    // The bridge base is cached across the module's life; a stub fetch from an
    // earlier test must not decide this one's address.
    resetBridgeBase()
    const registered = []
    const injected = []
    const deferred = []
    globalThis.fetch = async (url) => {
      if (String(url).includes('today')) return { ok: true, status: 200, json: async () => BRIEF }
      return { ok: true, status: 200, json: async () => ({}) }
    }
    globalThis.EventSource = function () { this.addEventListener = () => {}; this.close = () => {} }

    const base = {
      slots: {
        inject: (key, callback) => { injected.push(key); callback(); return () => {} },
        register: (spec, component) => { registered.push({ spec, component }); return () => {} },
      },
      locale: { register: () => () => {}, getLocale: () => ({ active: 'zh' }) },
      ...(options.services ?? {}),
    }
    const ctx = {
      effect: fn => { fn() },
      get: name => base[name],
      ...base,
    }
    // A host that resolves injected services later, the way ui-sidebar-right
    // may mount after this plugin.
    if (options.deferInject) {
      ctx.inject = (deps, callback) => {
        injected.push(deps.join(','))
        deferred.push(() => callback({
          ...base,
          sidebarRightTabs: options.services?.sidebarRightTabs,
          get: name => ({ ...base, ...(options.services ?? {}) })[name],
        }))
      }
    }
    plugin.apply(ctx)
    return { registered, injected, deferred, base, harness }
  }

  /**
   * Build a drawer with an injected loader, so rendering never touches the
   * bridge: this suite tests the component, not the transport.
   * @param {{ onSend?: Function, sessionId?: string }} [options] - injected pieces.
   * @returns {Promise<{ tree: any, harness: any, sent: any[] }>} the rendered tree.
   */
  async function renderDrawer(options = {}) {
    const { createFakeReact } = await import('./fake-react.js')
    const harness = createFakeReact()
    const sent = []
    const Drawer = createSessionDrawer({
      React: harness.React,
      h: harness.React.createElement,
      t: makeTranslator(ZH),
      chinese: () => true,
      css: CAMP_CSS,
      fetchToday: async () => BRIEF,
      openCampPage: () => true,
      sendPrompt: async (text, sessionId) => {
        sent.push({ text, sessionId })
        if (options.onSend) return options.onSend(text)
        return { ok: true }
      },
    })
    const element = harness.React.createElement(Drawer, { sessionId: options.sessionId ?? null })
    const drive = () => {
      // The element is a component element; calling the component directly is
      // what the harness's cursor reset makes safe.
      return element.type(element.props)
    }
    const settled = await harness.drive(drive, 24)
    const tree = harness.expandTree(settled)
    return { tree, harness, sent }
  }

  /**
   * Walk an expanded tree.
   * @param {any} node - root.
   * @returns {any[]} every element node.
   */
  function allNodes(node) {
    const out = []
    const visit = (current, depth) => {
      if (current === null || current === undefined || depth > 30) return
      if (Array.isArray(current)) { current.forEach(child => visit(child, depth + 1)); return }
      if (typeof current !== 'object') return
      out.push(current)
      if (Array.isArray(current.children)) current.children.forEach(child => visit(child, depth + 1))
    }
    visit(node, 0)
    return out
  }

  /**
   * Concatenated text children of one node.
   * @param {any} node - the node.
   * @returns {string} its own text.
   */
  function nodeText(node) {
    return Array.isArray(node.children)
      ? node.children.filter(child => typeof child === 'string').join('')
      : ''
  }

  it('renders its own stylesheet when no camp page is mounted', async () => {
    const { tree } = await renderDrawer()
    const nodes = allNodes(tree)
    const style = nodes.find(node => node.type === 'style')
    assert.ok(style, 'the drawer renders a <style> element')
    const css = style.children.filter(child => typeof child === 'string').join('')
    assert.ok(css.includes('.eo-drawer'), 'the stylesheet carries the drawer rules')
    assert.ok(css.includes('--dsw-alias-'), 'the rules use host theme tokens')
    assert.ok(nodes.some(node => node.props?.className === 'eo-drawer'), 'the shell is present')
  })

  it('sends a plain string through the resolved session, never a content block', async () => {
    let observed = null
    const { tree, sent } = await renderDrawer({
      sessionId: 'session-42',
      onSend: async () => { observed = { ok: true }; return { ok: true } },
    })
    const buttons = allNodes(tree).filter(node => node.type === 'button')
    const start = buttons.find(node => nodeText(node).includes('今日启动'))
    assert.ok(start, 'the start intent button renders')
    await start.props.onClick()

    assert.equal(sent.length, 1, 'exactly one send happened')
    assert.equal(typeof sent[0].text, 'string', 'the payload is a plain string')
    assert.equal(sent[0].text, '今天启动')
    assert.notEqual(Array.isArray(sent[0].text), true, 'not a content-block array')
    assert.equal(sent[0].sessionId, 'session-42', 'the tab session addresses the send')
  })

  it('registers the drawer when the host injects sidebarRightTabs later', async () => {
    const tabTypes = []
    const sbTabs = { register: definition => { tabTypes.push(definition); return () => {} } }
    const { deferred, registered, injected } = await boot({
      services: { sidebarRightTabs: sbTabs },
      deferInject: true,
    })
    assert.equal(tabTypes.length, 0, 'nothing registers before the service resolves')
    assert.equal(injected.includes('sidebarRightTabs'), true)
    assert.ok(registered.some(entry => entry.spec?.name === 'main'), 'the camp page mounted regardless')

    for (const resolve of deferred) resolve()
    assert.equal(tabTypes.length, 1, 'the drawer registers once the service arrives')
    assert.equal(tabTypes[0].id, 'dsh-plugin-earth-online')
    assert.equal(tabTypes[0].kind, 'earth-online')
  })
})

describe('round 5: conversation-flow tool cards', () => {
  /**
   * Build the three cards on one harness.
   * @returns {Promise<{ cards: any, harness: any, opened: () => number }>} the cards plus the harness.
   */
  async function buildCards() {
    const { createFakeReact } = await import('./fake-react.js')
    const { createChatCards } = await import('../client/chat-cards.js')
    const harness = createFakeReact()
    let opens = 0
    const cards = createChatCards({
      React: harness.React,
      h: harness.React.createElement,
      t: makeTranslator(ZH),
      chinese: () => true,
      css: CAMP_CSS,
      openCampPage: () => { opens += 1; return true },
    })
    return { cards, harness, opened: () => opens }
  }

  /**
   * Render one card through the harness.
   * @param {any} harness - the fake react harness.
   * @param {Function} Component - the card component.
   * @param {object} props - slot props.
   * @returns {Promise<any[]>} the expanded nodes.
   */
  async function renderCard(harness, Component, props) {
    const element = harness.React.createElement(Component, props)
    const settled = await harness.drive(() => element.type(element.props), 16)
    return allNodesOf(harness.expandTree(settled))
  }

  /**
   * Flatten an expanded tree.
   * @param {any} node - root.
   * @returns {any[]} every element node.
   */
  function allNodesOf(node) {
    const out = []
    const visit = (current, depth) => {
      if (current === null || current === undefined || depth > 30) return
      if (Array.isArray(current)) { current.forEach(child => visit(child, depth + 1)); return }
      if (typeof current !== 'object') return
      out.push(current)
      if (Array.isArray(current.children)) current.children.forEach(child => visit(child, depth + 1))
    }
    visit(node, 0)
    return out
  }

  /**
   * All displayed text of a rendered card.
   * @param {any[]} nodes - the nodes.
   * @returns {string} concatenated text.
   */
  function textOf(nodes) {
    return nodes.map(node => (Array.isArray(node.children)
      ? node.children.filter(child => typeof child === 'string').join('')
      : '')).join(' | ')
  }

  /**
   * Wrap a canonical value the way a settled tool call delivers it.
   * @param {object} value - the tool's canonical value.
   * @returns {object} a ToolResultNode.
   */
  function resultBlock(value) {
    return { content: [{ type: 'text', text: JSON.stringify(value) }], isError: false }
  }

  const BRIEF = {
    localDate: '2026-12-07', weekCode: '2026-W50',
    timePosition: { day: 7, total: 28, inside: true },
    season: null, archivedSeason: null,
    today: {
      localDate: '2026-12-07',
      readings: { hp: 6, mp: null, soul: null, focus: null, will: null },
      reportedCount: 1,
    },
    baseline: { localDate: '2026-12-06', readings: { hp: 5, mp: 6 } },
    rp: { week: 10, season: 25, allTime: 58 },
    pendingUpgradeCount: 0,
    activeReminders: ['站起来伸展喝口水'],
  }

  const SETTLE = {
    settled: {
      localDate: '2026-12-07', readings: { hp: null, mp: null, soul: null, focus: null, will: null },
      oneSentenceLog: 'rested properly',
      healingNotes: 'walk', drainingNotes: 'headache', bossNotes: null,
    },
    dayRp: 5,
    layers: {
      action: [{ summary: 'sent one application', rpDelta: 5 }],
      feedback: [{ summary: 'got a reply', rpDelta: 0 }],
      outcome: [],
    },
    upgradeCandidates: [{ nodeId: 'n1', proposedLevel: 1 }],
  }

  const EVENT = {
    event: { id: 'e1', localDate: '2026-12-07', feedbackLayer: 'outcome', eventType: 'result_feedback', summary: 'offer signed', sourceKey: 'job:acme', rpTier: 10, rpDelta: 5 },
    accounting: { rpTier: 10, rpDelta: 5, deduplicated: true, sourceKey: 'job:acme' },
    rp: { week: 5, season: 30, allTime: 63 },
  }

  it('parses the text JSON the tool result carries', () => {
    assert.deepEqual(parseToolPayload(resultBlock({ a: 1 })).value, { a: 1 })
    // Multiple text blocks concatenate before parsing.
    const split = { content: [{ type: 'text', text: '{"a":' }, { type: 'text', text: '2}' }] }
    assert.deepEqual(parseToolPayload(split).value, { a: 2 })
  })

  it('degrades instead of throwing on broken or empty payloads', () => {
    const broken = parseToolPayload({ content: [{ type: 'text', text: '{not json' }] })
    assert.equal(broken.ok, false)
    assert.equal(broken.rawText, '{not json')

    const empty = parseToolPayload({ content: [] })
    assert.equal(empty.ok, false)
    assert.equal(empty.rawText, '')

    assert.equal(parseToolPayload(null).ok, false)
    assert.equal(parseToolPayload(undefined).ok, false)
    // A JSON scalar is not a payload object.
    assert.equal(parseToolPayload({ content: [{ type: 'text', text: '42' }] }).ok, false)
    assert.equal(parseToolPayload({ content: [{ type: 'text', text: '[1,2]' }] }).ok, false)
    // A non-text block is ignored rather than parsed.
    assert.equal(parseToolPayload({ content: [{ type: 'image', data: 'x' }] }).ok, false)
  })

  it('registers the three toolview keys on a host that has the slot', async () => {
    const { plugin } = loadBundle()
    const registered = []
    const slots = []
    const base = {
      slots: {
        inject: (key, callback) => { slots.push(key); callback(); return () => {} },
        register: (spec, component) => { registered.push({ spec, component }); return () => {} },
      },
      locale: { register: () => () => {}, getLocale: () => ({ active: 'zh' }) },
    }
    plugin.apply({ effect: fn => { fn() }, get: name => base[name], ...base })

    const keys = registered
      .filter(entry => entry.spec?.name === 'tool.call.toolview')
      .map(entry => entry.spec.key)
      .sort()
    assert.deepEqual(keys, ['eo_get_startup_brief', 'eo_record_event', 'eo_settle_day'])
    assert.equal(slots.includes('tool.call.toolview'), true)
    // Every registered view is a component.
    for (const entry of registered.filter(item => item.spec?.name === 'tool.call.toolview')) {
      assert.equal(typeof entry.component, 'function')
    }
  })

  it('renders a running line for each card while the tool is still working', async () => {
    const { cards, harness } = await buildCards()
    for (const [Component, expected] of [
      [cards.startupCard, '正在读取今日营地简报'],
      [cards.settleCard, '正在整理今日日结'],
      [cards.eventCard, '正在记入账本'],
    ]) {
      for (const phase of ['preparing', 'start']) {
        const nodes = await renderCard(harness, Component, { phase, toolName: 'x', block: undefined })
        const text = textOf(nodes)
        assert.ok(text.includes(expected), `${expected} shown at ${phase}`)
        assert.ok(nodes.some(node => node.type === 'style'), 'the running card carries its stylesheet')
      }
    }
  })

  it('renders the startup brief with blanks as not reported, never zero', async () => {
    const { cards, harness } = await buildCards()
    const nodes = await renderCard(harness, cards.startupCard, {
      phase: 'result', toolName: 'eo_get_startup_brief', block: resultBlock(BRIEF),
    })
    const text = textOf(nodes)
    assert.ok(text.includes('启动简报'))
    assert.ok(text.includes('只读 · 未写盘'))
    assert.ok(text.includes('待报'), 'unreported dimensions read as pending')
    assert.ok(text.includes('站起来伸展喝口水'), 'the reminder is surfaced')
    assert.ok(text.includes('2026-W50') || text.includes('时间位置'))

    const dims = nodes.filter(node => typeof node.props?.className === 'string'
      && node.props.className.split(/\s+/).includes('eo-chatdim-v'))
    assert.equal(dims.length, 5, 'five dimension cells')
    const zeros = dims.filter(node => node.children.filter(child => child === '0' || child === 0).length > 0)
    assert.equal(zeros.length, 0, 'no dimension is printed as a literal 0')
    assert.ok(nodes.some(node => node.type === 'style'))
  })

  it('separates the three feedback layers on the settle card', async () => {
    const { cards, harness } = await buildCards()
    const nodes = await renderCard(harness, cards.settleCard, {
      phase: 'result', toolName: 'eo_settle_day', block: resultBlock(SETTLE),
    })
    const text = textOf(nodes)
    assert.ok(text.includes('实际行动'))
    assert.ok(text.includes('有效反馈'))
    assert.ok(text.includes('现实成果'))
    assert.ok(text.includes('sent one application'), 'action row shown')
    assert.ok(text.includes('got a reply'), 'feedback row shown')
    // The empty outcome layer says so instead of borrowing another layer's row.
    assert.ok(text.includes('暂无'))
    assert.ok(text.includes('rested properly'), 'the one-sentence log shows')
    assert.ok(text.includes('已收工'))
    assert.ok(text.includes('候选'))

    const layers = nodes.filter(node => node.props?.className === 'eo-chatlayer')
    assert.equal(layers.length, 3, 'three layer columns')
    assert.ok(nodes.some(node => node.type === 'style'))
  })

  it('renders the event receipt with a netting label', async () => {
    const { cards, harness } = await buildCards()
    const nodes = await renderCard(harness, cards.eventCard, {
      phase: 'result', toolName: 'eo_record_event', block: resultBlock(EVENT),
    })
    const text = textOf(nodes)
    assert.ok(text.includes('offer signed'))
    assert.ok(text.includes('同源净补'), 'a top-up is labelled as such')
    assert.ok(text.includes('job:acme'), 'the source key is shown')
    assert.ok(text.includes('现实成果'), 'the outcome class is shown')
    assert.ok(nodes.some(node => node.type === 'style'))
  })

  it('shows a soft error card instead of blanking on a failed call', async () => {
    const { cards, harness } = await buildCards()
    const failed = {
      phase: 'result',
      toolName: 'eo_log_checkin',
      block: { content: [], isError: true, error: { name: 'Error', code: 'zero-reading', reason: 'hp cannot be 0' } },
    }
    for (const Component of [cards.startupCard, cards.settleCard, cards.eventCard]) {
      const nodes = await renderCard(harness, Component, failed)
      const text = textOf(nodes)
      assert.ok(text.includes('这次调用失败了'), 'the error title shows')
      assert.ok(text.includes('hp cannot be 0'), 'the domain reason is shown verbatim')
      assert.ok(nodes.some(node => node.type === 'style'))
      assert.ok(nodes.some(node => typeof node.props?.className === 'string'
        && node.props.className.includes('is-error')), 'the error tone is applied')
    }
  })

  it('offers the camp page button when the host can switch panels', async () => {
    const { cards, harness, opened } = await buildCards()
    const nodes = await renderCard(harness, cards.settleCard, {
      phase: 'result', toolName: 'eo_settle_day', block: resultBlock(SETTLE),
    })
    const button = nodes.find(node => node.type === 'button'
      && Array.isArray(node.children)
      && node.children.filter(child => typeof child === 'string').join('').includes('打开营地页'))
    assert.ok(button, 'the camp page button renders')
    button.props.onClick()
    assert.equal(opened(), 1, 'it calls the host panel switch')
  })
})

describe('round 6: final hardening', () => {
  /**
   * Render the startup card across a phase transition on one mounted instance.
   * @returns {Promise<{ counts: number[], texts: string[] }>} hook counts per render.
   */
  async function phaseTransition() {
    const { createFakeReact } = await import('./fake-react.js')
    const { createChatCards } = await import('../client/chat-cards.js')
    const harness = createFakeReact()
    const cards = createChatCards({
      React: harness.React,
      h: harness.React.createElement,
      t: makeTranslator(ZH),
      chinese: () => true,
      css: CAMP_CSS,
      openCampPage: () => true,
    })
    const brief = {
      localDate: '2026-12-07', weekCode: '2026-W50',
      timePosition: { day: 1, total: 28, inside: true },
      season: null, archivedSeason: null,
      today: { readings: { hp: 6, mp: null, soul: null, focus: null, will: null }, reportedCount: 1 },
      baseline: null, rp: { week: 0, season: 0, allTime: 0 }, activeReminders: [],
    }
    const resultBlock = { content: [{ type: 'text', text: JSON.stringify(brief) }], isError: false }
    const counts = []
    const texts = []
    const element = harness.React.createElement(cards.startupCard, {
      phase: 'start', toolName: 'eo_get_startup_brief', block: undefined,
    })
    // Same instance: start first, then the very same element re-rendered as result.
    for (const props of [
      { phase: 'start', toolName: 'eo_get_startup_brief', block: undefined },
      { phase: 'result', toolName: 'eo_get_startup_brief', block: resultBlock },
    ]) {
      const before = harness.hookCount()
      const nodes = []
      const walk = (node, depth) => {
        if (node === null || node === undefined || depth > 30) return
        if (Array.isArray(node)) { node.forEach(child => walk(child, depth + 1)); return }
        if (typeof node !== 'object') return
        nodes.push(node)
        if (Array.isArray(node.children)) node.children.forEach(child => walk(child, depth + 1))
      }
      walk(harness.expandTree(element.type(props)), 0)
      counts.push(harness.hookCount() - before)
      texts.push(nodes.filter(node => node.type !== 'style')
        .map(node => (Array.isArray(node.children)
          ? node.children.filter(child => typeof child === 'string').join('')
          : '')).join(' | '))
    }
    return { counts, texts }
  }

  it('keeps the hook count identical across the start → result transition', async () => {
    const { counts, texts } = await phaseTransition()
    assert.equal(counts.length, 2)
    assert.equal(counts[0], counts[1], `hook counts differ: ${counts[0]} vs ${counts[1]}`)
    assert.ok(counts[0] > 0, 'the card does use hooks')
    assert.ok(texts[0].includes('正在读取今日营地简报'), 'the running line renders')
    assert.ok(texts[1].includes('启动简报'), 'the result card renders')
    // The day spacing is `第 1/28 天`, not `第 1/28天`.
    assert.ok(/第 1\/28 天/.test(texts[1]), `day spacing: ${texts[1].slice(0, 80)}`)
  })
})

describe('round 6: the settings page', () => {
  /**
   * Flatten a tree.
   * @param {any} node - root.
   * @returns {any[]} every element node.
   */
  function flatten(node) {
    const out = []
    const visit = (current, depth) => {
      if (current === null || current === undefined || depth > 30) return
      if (Array.isArray(current)) { current.forEach(child => visit(child, depth + 1)); return }
      if (typeof current !== 'object') return
      out.push(current)
      if (Array.isArray(current.children)) current.children.forEach(child => visit(child, depth + 1))
    }
    visit(node, 0)
    return out
  }

  it('registers the settings section and its navigation icon', () => {
    const { plugin } = loadBundle()
    const registered = []
    const base = {
      slots: {
        inject: (key, callback) => { callback(); return () => {} },
        register: (spec, component) => { registered.push({ spec, component }); return () => {} },
      },
      locale: { register: () => () => {}, getLocale: () => ({ active: 'zh' }) },
    }
    plugin.apply({ effect: fn => { fn() }, get: name => base[name], ...base })

    const section = registered.find(entry => entry.spec?.name === 'settings.section')
    assert.ok(section, 'the settings section is registered')
    assert.equal(section.spec.id, 'earth-online')
    assert.equal(section.spec.order, 60)
    assert.equal(typeof section.spec.label, 'function')
    assert.equal(typeof section.component, 'function')

    const icon = registered.find(entry => entry.spec?.name === 'settings.section.icon')
    assert.ok(icon, 'the settings icon is registered')
    assert.equal(icon.spec.id, 'earth-online')
  })

  it('renders its own stylesheet and all four setting groups', async () => {
    const { createFakeReact } = await import('./fake-react.js')
    const { createSettingsView } = await import('../client/settings-view.js')
    const harness = createFakeReact()

    // The page reads its configuration through the bridge; stub that one call.
    const config = {
      dataDir: '/home/user/.earth-online',
      dbPath: '/home/user/.earth-online/earth-online.db',
      timezone: 'Asia/Shanghai',
      schemaVersion: 2,
      markdownMirror: { enabled: true, exportDir: '/home/user/.earth-online/md', rollingSummaryDays: 5 },
      ui: { showSessionDrawerByDefault: true, enableChatQuickCheckin: true },
      customReminders: [{ days: [1, 2, 3, 4, 5], startHour: 17, endHour: 19, text: 'stretch and drink water' }],
      dbStats: { daysCount: 3, eventsCount: 7, skillsCount: 2, reviewsCount: 1, seasonsCount: 1 },
    }
    globalThis.fetch = async (url) => {
      const target = String(url)
      if (target.includes('config')) return { ok: true, status: 200, json: async () => config }
      return { ok: true, status: 200, json: async () => ({}) }
    }
    resetBridgeBase()

    const View = createSettingsView({
      React: harness.React,
      h: harness.React.createElement,
      t: makeTranslator(ZH),
      chinese: () => true,
      css: CAMP_CSS,
    })
    const element = harness.React.createElement(View, {})
    const settled = await harness.drive(() => element.type(element.props), 16)
    const nodes = flatten(harness.expandTree(settled))

    assert.ok(nodes.some(node => node.type === 'style'), 'the page carries its stylesheet')
    const text = nodes.filter(node => node.type !== 'style')
      .map(node => (Array.isArray(node.children)
        ? node.children.filter(child => typeof child === 'string').join('')
        : ''))
      .join(' | ')

    // All four groups are present.
    assert.ok(text.includes('存储与数据库状态'), 'storage group')
    assert.ok(text.includes('Markdown 镜像同步'), 'mirror group')
    assert.ok(text.includes('界面偏好'), 'interface group')
    assert.ok(text.includes('自定义顺手轻提醒'), 'reminder group')
    assert.ok(text.includes('仅防忘小提示'), 'the reminder disclaimer is stated')
    // The stats and the read-only data directory are shown.
    assert.ok(text.includes('/home/user/.earth-online'))
    assert.ok(text.includes('v2'))
    assert.ok(nodes.some(node => node.type === 'button'
      && Array.isArray(node.children)
      && node.children.filter(child => typeof child === 'string').join('').includes('保存设置')), 'the save button renders')
  })
})
