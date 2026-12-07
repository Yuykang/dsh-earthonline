/**
 * Client entry: registers the dictionaries, the camp page, and the sidebar row.
 *
 * Only `react` is required from the host module table; everything else lives in
 * this bundle.
 */

import { CAMP_CSS } from './styles.js'
import { EN, ZH, isChineseLocale, makeTranslator, LOCALE_NS } from './i18n.js'
import { createCampPage } from './camp-page.js'
import { createSessionDrawer } from './session-drawer.js'
import { createChatCards } from './chat-cards.js'
import { createSettingsView } from './settings-view.js'
import { call } from './api.js'

/** Main-panel key; the sidebar list id addresses it one-to-one. */
export const PANEL_ID = 'earth-online'

/** Right-Sidebar tab type identity: the key its body registers under. */
export const DRAWER_ID = 'dsh-plugin-earth-online'

/** Right-Sidebar tab kind: what `openTab` names. */
export const DRAWER_KIND = 'earth-online'

/** Sidebar glyph: a ring with two waves, readable at 16px. */
export function EarthOnlineIcon(props, h) {
  const size = typeof props.size === 'number' ? props.size : 18
  return h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 36 36',
    'aria-hidden': true,
    style: { display: 'block' },
  },
  h('circle', { cx: 18, cy: 18, r: 11.6, fill: 'none', stroke: 'currentColor', strokeWidth: 2 }),
  h('path', {
    d: 'M9 15.2c1.7 0 2.4 1.1 3.8 1.1 1.3 0 1.9-.9 3.2-.9 1.4 0 2 1 3.4 1 1.5 0 2.3-.9 3.9-.9v2.3c-1.6 0-2.4.9-3.9.9-1.4 0-2-1-3.4-1-1.3 0-1.9.9-3.2.9-1.4 0-2.1-1.1-3.8-1.1z',
    fill: 'currentColor',
    opacity: 0.9,
  }),
  h('path', {
    d: 'M9 20.4c1.7 0 2.4 1.1 3.8 1.1 1.3 0 1.9-.9 3.2-.9 1.4 0 2 1 3.4 1 1.5 0 2.3-.9 3.9-.9v2.3c-1.6 0-2.4.9-3.9.9-1.4 0-2-1-3.4-1-1.3 0-1.9.9-3.2.9-1.4 0-2.1-1.1-3.8-1.1z',
    fill: 'currentColor',
    opacity: 0.55,
  }))
}

/**
 * Build the plugin object the browser module loader consumes.
 * @param {(name: string) => any} require - the host module table.
 * @returns {{ inject: string[], apply: (ctx: any) => void }} the plugin.
 */
export function createPlugin(require) {
  const React = require('react')
  const h = React.createElement

  return {
    inject: ['slots', 'locale'],
    apply(ctx) {
      const locale = ctx.locale

      ctx.effect(() => {
        const disposeZh = locale.register(LOCALE_NS, 'zh', ZH)
        const disposeEn = locale.register(LOCALE_NS, 'en', EN)
        return () => {
          disposeZh()
          disposeEn()
        }
      }, 'earth-online: dictionaries')

      // The locale registry publishes `{ active, locales, revision }`; reading
      // `.id` or `.locale` alone left the page stuck in English.
      const chinese = () => {
        try {
          return isChineseLocale(locale.getLocale ? locale.getLocale() : null)
        } catch {
          return false
        }
      }

      // Translate against whichever dictionary is active, so the page follows a
      // language switch without re-registering anything.
      const t = key => makeTranslator(chinese() ? ZH : EN)(key)

      const CampPage = createCampPage({ React, h, t, chinese, css: CAMP_CSS })
      const Icon = props => EarthOnlineIcon(props, h)

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: LOCALE_NS,
      }, CampPage))

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        locale: LOCALE_NS,
        label: () => t('panel'),
      }, Icon))

      /**
       * Resolve the session the send should land in.
       *
       * The tab knows its own session; the right Sidebar knows which session it
       * currently draws; the session service knows the selection. Any of those
       * is a valid anchor, and a send without one cannot succeed.
       *
       * @param {string | null} tabSessionId - the drawer tab's own session.
       * @returns {string | null} the session to address.
       */
      const resolveSessionId = (tabSessionId) => {
        if (tabSessionId) return tabSessionId
        try {
          const mounted = ctx.get ? ctx.get('sidebarRight') : undefined
          const drawn = mounted?.mounted?.getSnapshot?.()
          if (typeof drawn === 'string' && drawn.length > 0) return drawn
        } catch {
          // A host without a mounted-session face simply has no opinion.
        }
        try {
          const sessions = ctx.get ? ctx.get('sessions') : undefined
          const selected = sessions?.selected?.getSnapshot?.()
          if (typeof selected === 'string' && selected.length > 0) return selected
        } catch {
          // Same: fall through to the unscoped fallback.
        }
        return null
      }

      /**
       * Send one short intent to a conversation.
       *
       * `conversation.send` is `send(text: string)` and it is a method on a
       * service, so it must be called through its receiver: destructuring it
       * would detach `this` and the call would throw. A root context has no
       * session scope, so the scoped face comes first and only an unscoped host
       * falls back to the root service.
       *
       * @param {string} text - the message to send.
       * @param {string | null} [tabSessionId] - the drawer tab's own session.
       * @returns {Promise<{ ok: boolean, message?: string }>} the outcome.
       */
      const sendPrompt = async (text, tabSessionId) => {
        const sessionId = resolveSessionId(tabSessionId)

        try {
          const sessions = ctx.get ? ctx.get('sessions') : undefined
          if (sessionId && typeof sessions?.scope === 'function') {
            const scopedContext = sessions.scope(sessionId)
            const scopedConversation = scopedContext?.conversation
            if (scopedConversation && typeof scopedConversation.send === 'function') {
              await scopedConversation.send(text)
              return { ok: true }
            }
          }
          if (sessionId && typeof sessions?.binding === 'function') {
            const binding = sessions.binding(sessionId)
            if (binding && binding.session && typeof binding.session.prompt === 'function') {
              await binding.session.prompt([{ type: 'text', text }], 'queue')
              return { ok: true }
            }
          }
        } catch (error) {
          return { ok: false, message: error && error.message ? error.message : t('noSession') }
        }

        try {
          const conversation = ctx.get ? ctx.get('conversation') : undefined
          if (conversation && typeof conversation.send === 'function') {
            // Called on its receiver, never on a detached reference.
            await conversation.send(text)
            return { ok: true }
          }
        } catch (error) {
          return { ok: false, message: error && error.message ? error.message : t('noSession') }
        }

        return { ok: false, message: t('noSession') }
      }

      /**
       * Register the right-Sidebar drawer against a context that provides it.
       * @param {any} subCtx - the context carrying `sidebarRightTabs`.
       * @returns {void}
       */
      const registerDrawer = (subCtx) => {
        const tabs = subCtx?.sidebarRightTabs ?? (subCtx?.get ? subCtx.get('sidebarRightTabs') : undefined)
        if (!tabs || typeof tabs.register !== 'function') return

        const SessionDrawer = createSessionDrawer({
          React, h, t, chinese,
          css: CAMP_CSS,
          fetchToday: () => call('today'),
          openCampPage,
          sendPrompt,
        })

        // Stage one: what the drawer IS. Stage two registers the body under the
        // definition's own id, which is the key the seat looks up.
        ctx.effect(() => tabs.register({
          id: DRAWER_ID,
          kind: DRAWER_KIND,
          priority: 'extension',
          title: () => t('drawerTitle'),
          guide: [{
            id: DRAWER_ID,
            order: 30,
            title: () => t('drawerTitle'),
            description: () => t('drawerGuide'),
            icon: Icon,
          }],
        }), 'earth-online: drawer tab type')

        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: DRAWER_ID,
          locale: LOCALE_NS,
        }, SessionDrawer))

        ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: DRAWER_ID,
          locale: LOCALE_NS,
        }, () => t('drawerTitle')))
      }

      // The settings centre is optional too: a host without it simply never
      // renders this page, and the camp page is unaffected.
      const SettingsView = createSettingsView({ React, h, t, chinese, css: CAMP_CSS })
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: PANEL_ID,
        order: 60,
        locale: LOCALE_NS,
        label: () => t('panel'),
      }, SettingsView))

      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: PANEL_ID,
        locale: LOCALE_NS,
      }, Icon))

      // Conversation-flow cards for the high-frequency tools. The slot may be
      // absent in a minimal composition, so each injection is guarded and a
      // failure here never disturbs the camp page.
      const openCampPage = () => {
        const layout = ctx.get ? ctx.get('layout') : undefined
        if (!layout || typeof layout.selectPanel !== 'function') return false
        try {
          layout.selectPanel(PANEL_ID)
          return true
        } catch {
          return false
        }
      }

      const cards = createChatCards({ React, h, t, chinese, css: CAMP_CSS, openCampPage })
      const toolViews = [
        ['eo_get_startup_brief', cards.startupCard],
        ['eo_settle_day', cards.settleCard],
        ['eo_record_event', cards.eventCard],
      ]
      for (const [key, component] of toolViews) {
        ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
          name: 'tool.call.toolview',
          key,
          locale: LOCALE_NS,
        }, component))
      }

      // The right Sidebar is an optional part of the composition and may mount
      // after this plugin, so the drawer waits for its registry instead of
      // reading it once and giving up forever.
      if (typeof ctx.inject === 'function') {
        try {
          ctx.inject(['sidebarRightTabs'], (subCtx) => { registerDrawer(subCtx) })
        } catch {
          // A host whose inject rejects leaves the camp page alone.
        }
      } else {
        const tabs = ctx.get ? ctx.get('sidebarRightTabs') : undefined
        if (tabs && typeof tabs.register === 'function') registerDrawer({ sidebarRightTabs: tabs })
      }
    },
  }
}
