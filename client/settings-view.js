/**
 * The EarthOnline settings page.
 *
 * It is a right-hand settings section, so it follows the host's form patterns:
 * labelled rows, real inputs, and one primary save at the bottom. Every value
 * it shows comes from the bridge; every write goes back through it, so the
 * page never holds a second copy of the configuration.
 */

import { call } from './api.js'
import { syncBadgeInfo } from './i18n.js'

/** Weekday labels in the order the reminder rule uses (0 = Sunday). */
const WEEKDAYS = [
  ['0', '日', 'Sun'],
  ['1', '一', 'Mon'],
  ['2', '二', 'Tue'],
  ['3', '三', 'Wed'],
  ['4', '四', 'Thu'],
  ['5', '五', 'Fri'],
  ['6', '六', 'Sat'],
]

/**
 * Build the settings page component.
 * @param {{ React: any, h: Function, t: (key: string) => string, chinese: () => boolean, css: string }} deps - react and locale.
 * @returns {Function} the React component.
 */
export function createSettingsView(deps) {
  const { React, h, t, chinese, css } = deps

  /** @returns {any} the settings page. */
  return function SettingsView() {
    const [state, setState] = React.useState({ phase: 'loading', config: null, error: null })
    const [timezone, setTimezone] = React.useState('')
    const [mirrorEnabled, setMirrorEnabled] = React.useState(false)
    const [exportDir, setExportDir] = React.useState('')
    const [rollingDays, setRollingDays] = React.useState('5')
    const [syncEnabled, setSyncEnabled] = React.useState(false)
    const [syncRemoteUrl, setSyncRemoteUrl] = React.useState('')
    const [syncBranch, setSyncBranch] = React.useState('main')
    const [syncRepoDir, setSyncRepoDir] = React.useState('')
    const [syncGitPath, setSyncGitPath] = React.useState('git')
    const [syncInterval, setSyncInterval] = React.useState('5')
    const [syncStatus, setSyncStatus] = React.useState(null)
    const [drawerDefault, setDrawerDefault] = React.useState(true)
    const [quickCheckin, setQuickCheckin] = React.useState(true)
    const [reminders, setReminders] = React.useState([])
    const [busy, setBusy] = React.useState(null)
    const [notice, setNotice] = React.useState(null)
    const [failure, setFailure] = React.useState(null)
    const [mirrorResult, setMirrorResult] = React.useState(null)

    const hydrate = React.useCallback((config) => {
      setTimezone(config.timezone ?? '')
      setMirrorEnabled(config.markdownMirror?.enabled === true)
      setExportDir(config.markdownMirror?.exportDir ?? '')
      setRollingDays(String(config.markdownMirror?.rollingSummaryDays ?? 5))
      const gs = config.gitSync ?? {}
      setSyncEnabled(gs.enabled === true)
      setSyncRemoteUrl(gs.remoteUrl ?? '')
      setSyncBranch(gs.branch ?? 'main')
      setSyncRepoDir(gs.repoDir ?? '')
      setSyncGitPath(gs.gitPath ?? 'git')
      setSyncInterval(String(gs.autoSyncIntervalMinutes ?? 5))
      setSyncStatus(config.gitSyncStatus ?? null)
      setDrawerDefault(config.ui?.showSessionDrawerByDefault !== false)
      setQuickCheckin(config.ui?.enableChatQuickCheckin !== false)
      setReminders(Array.isArray(config.customReminders) ? config.customReminders : [])
    }, [])

    const load = React.useCallback(async () => {
      try {
        const config = await call('config')
        hydrate(config)
        setState({ phase: 'ready', config, error: null })
      } catch (error) {
        setState({ phase: 'failed', config: null, error: error.message })
      }
    }, [hydrate])

    React.useEffect(() => { void load() }, [load])

    const save = async () => {
      setBusy('save')
      setNotice(null)
      setFailure(null)
      try {
        const next = await call('config', {
          method: 'POST',
          body: {
            timezone,
            markdownMirror: {
              enabled: mirrorEnabled,
              exportDir,
              rollingSummaryDays: Number(rollingDays),
            },
            gitSync: {
              enabled: syncEnabled,
              remoteUrl: syncRemoteUrl,
              branch: syncBranch,
              repoDir: syncRepoDir,
              gitPath: syncGitPath,
              autoSyncIntervalMinutes: Number(syncInterval),
            },
            ui: {
              showSessionDrawerByDefault: drawerDefault,
              enableChatQuickCheckin: quickCheckin,
            },
            customReminders: reminders,
          },
        })
        hydrate(next)
        setState({ phase: 'ready', config: next, error: null })
        setNotice(t('settingsSaved'))
      } catch (error) {
        setFailure(error.message)
      } finally {
        setBusy(null)
      }
    }

    const syncMirror = async () => {
      setBusy('mirror')
      setNotice(null)
      setFailure(null)
      try {
        const result = await call('mirror-sync', { method: 'POST', body: {} })
        setMirrorResult(result)
        setNotice(`${t('settingsMirrorSynced')} ${result.files?.length ?? 0} ${t('settingsFiles')}`)
      } catch (error) {
        setFailure(error.message)
      } finally {
        setBusy(null)
      }
    }

    const runGitAction = async (busyKey, endpoint, formatNotice) => {
      setBusy(busyKey)
      setNotice(null)
      setFailure(null)
      try {
        const result = await call(endpoint, { method: 'POST', body: {} })
        const fresh = await call('config')
        hydrate(fresh)
        setState({ phase: 'ready', config: fresh, error: null })
        if (result?.ok === false) {
          setFailure(result.error ?? t('syncStateError'))
        } else {
          setNotice(formatNotice(result))
        }
      } catch (error) {
        setFailure(error.message)
      } finally {
        setBusy(null)
      }
    }

    const runGitSync = () => runGitAction('git-sync', 'sync-now', (result) => {
      const suffix = result?.appliedCount > 0 ? ` (+${result.appliedCount})` : ''
      return `${t('settingsSyncDone')}${suffix}`
    })

    const runGitRebuild = () => runGitAction(
      'git-rebuild',
      'sync-rebuild',
      result => `${t('settingsSyncRebuilt')} (${result?.replayedOps ?? 0})`,
    )

    const addReminder = () => {
      setReminders(previous => [...previous, { days: [1, 2, 3, 4, 5], startHour: 17, endHour: 19, text: '' }])
    }

    const removeReminder = (index) => {
      setReminders(previous => previous.filter((_, position) => position !== index))
    }

    const patchReminder = (index, patch) => {
      setReminders(previous => previous.map((reminder, position) => (
        position === index ? { ...reminder, ...patch } : reminder
      )))
    }

    const toggleDay = (index, day) => {
      setReminders(previous => previous.map((reminder, position) => {
        if (position !== index) return reminder
        const days = Array.isArray(reminder.days) ? reminder.days : []
        const next = days.includes(day) ? days.filter(value => value !== day) : [...days, day].sort((a, b) => a - b)
        return { ...reminder, days: next }
      }))
    }

    if (state.phase === 'loading') {
      return h('div', { className: 'eo-settings' },
        h('style', null, css),
        h('p', { className: 'eo-setnote' }, t('loading')))
    }
    if (state.phase === 'failed') {
      return h('div', { className: 'eo-settings' },
        h('style', null, css),
        h('div', { className: 'eo-setempty' },
          h('p', null, `${t('failed')}: ${state.error}`),
          h('button', { className: 'eo-setbtn', onClick: () => { void load() } }, t('retry'))))
    }

    const config = state.config
    const stats = config.dbStats ?? {}

    /** @returns {any} the storage card. */
    const storageCard = h('section', { className: 'eo-setcard' },
      h('div', { className: 'eo-setcard-t' }, t('settingsStorage')),
      h('div', { className: 'eo-setrow' },
        h('span', { className: 'eo-setk' }, t('settingsDataDir')),
        h('code', { className: 'eo-setcode' }, config.dataDir ?? '—')),
      h('div', { className: 'eo-setrow' },
        h('span', { className: 'eo-setk' }, t('settingsDbPath')),
        h('code', { className: 'eo-setcode' }, config.dbPath ?? '—')),
      h('div', { className: 'eo-setrow' },
        h('span', { className: 'eo-setk' }, t('settingsSchema')),
        h('span', { className: 'eo-setv' }, `v${String(config.schemaVersion ?? '?')}`)),
      h('div', { className: 'eo-setstats' },
        h('span', null, `${t('settingsDays')} `, h('b', null, String(stats.daysCount ?? 0))),
        h('span', null, `${t('settingsEvents')} `, h('b', null, String(stats.eventsCount ?? 0))),
        h('span', null, `${t('settingsSkills')} `, h('b', null, String(stats.skillsCount ?? 0))),
        h('span', null, `${t('settingsReviews')} `, h('b', null, String(stats.reviewsCount ?? 0))),
        h('span', null, `${t('settingsSeasons')} `, h('b', null, String(stats.seasonsCount ?? 0)))),
      h('label', { className: 'eo-setfield' },
        h('span', null, t('settingsTimezone')),
        h('input', {
          className: 'eo-setinput',
          value: timezone,
          placeholder: 'Asia/Shanghai',
          onChange: event => setTimezone(event.target.value),
        })),
      h('p', { className: 'eo-setnote' }, t('settingsDataDirHint')))

    /** @returns {any} the mirror card. */
    const mirrorCard = h('section', { className: 'eo-setcard' },
      h('div', { className: 'eo-setcard-t' }, t('settingsMirror')),
      h('label', { className: 'eo-settoggle' },
        h('input', {
          type: 'checkbox',
          checked: mirrorEnabled,
          onChange: event => setMirrorEnabled(event.target.checked),
        }),
        h('span', null, t('settingsMirrorEnable'))),
      h('label', { className: 'eo-setfield' },
        h('span', null, t('settingsExportDir')),
        h('input', {
          className: 'eo-setinput',
          value: exportDir,
          onChange: event => setExportDir(event.target.value),
        })),
      h('label', { className: 'eo-setfield' },
        h('span', null, t('settingsRollingDays')),
        h('input', {
          className: 'eo-setinput',
          type: 'number',
          min: 1,
          max: 90,
          value: rollingDays,
          onChange: event => setRollingDays(event.target.value),
        })),
      h('div', { className: 'eo-setactions' },
        h('button', {
          className: 'eo-setbtn',
          disabled: busy === 'mirror',
          onClick: () => { void syncMirror() },
        }, busy === 'mirror' ? t('settingsSyncing') : t('settingsSyncNow'))),
      mirrorResult
        // One row per written file: a joined string would rely on newline
        // rendering and collapse a short path onto the label.
        ? h('ul', { className: 'eo-setfiles' },
          (mirrorResult.files ?? []).map((file, index) => h('li', { key: index }, file)))
        : null)

    const syncStateText = syncBadgeInfo(syncStatus, busy === 'git-sync', t).label

    /** @returns {any} the multi-device Git sync card. */
    const gitSyncCard = h('section', { className: 'eo-setcard' },
      h('div', { className: 'eo-setcard-t' }, t('settingsSync')),
      h('p', { className: 'eo-setnote' }, t('settingsSyncScope')),
      h('label', { className: 'eo-settoggle' },
        h('input', {
          type: 'checkbox',
          checked: syncEnabled,
          onChange: event => setSyncEnabled(event.target.checked),
        }),
        h('span', null, t('settingsSyncEnable'))),
      h('label', { className: 'eo-setfield' },
        h('span', null, t('settingsSyncRemote')),
        h('input', {
          className: 'eo-setinput',
          value: syncRemoteUrl,
          placeholder: 'https://github.com/user/earth-online-sync.git',
          onChange: event => setSyncRemoteUrl(event.target.value),
        })),
      h('div', { className: 'eo-setgrid2' },
        h('label', { className: 'eo-setfield' },
          h('span', null, t('settingsSyncBranch')),
          h('input', {
            className: 'eo-setinput',
            value: syncBranch,
            onChange: event => setSyncBranch(event.target.value),
          })),
        h('label', { className: 'eo-setfield' },
          h('span', null, t('settingsSyncInterval')),
          h('input', {
            className: 'eo-setinput',
            type: 'number',
            min: 1,
            max: 120,
            value: syncInterval,
            onChange: event => setSyncInterval(event.target.value),
          }))),
      h('label', { className: 'eo-setfield' },
        h('span', null, t('settingsSyncRepoDir')),
        h('input', {
          className: 'eo-setinput',
          value: syncRepoDir,
          onChange: event => setSyncRepoDir(event.target.value),
        })),
      h('label', { className: 'eo-setfield' },
        h('span', null, t('settingsSyncGitPath')),
        h('input', {
          className: 'eo-setinput',
          value: syncGitPath,
          placeholder: 'git',
          onChange: event => setSyncGitPath(event.target.value),
        })),
      syncStatus
        ? h('div', { className: 'eo-setstats' },
          h('span', null, `${t('settingsSyncDevice')} `, h('code', { className: 'eo-setcode' }, syncStatus.deviceId ?? '—')),
          h('span', null, `${t('settingsSyncState')} `, h('b', null, syncStateText)),
          h('span', null, `${t('settingsSyncLastAt')} `, h('b', null, syncStatus.lastSyncedAt ?? t('settingsSyncNever'))))
        : null,
      syncStatus?.lastError
        ? h('p', { className: 'eo-setnote err' }, syncStatus.lastError)
        : null,
      h('div', { className: 'eo-setactions' },
        h('button', {
          className: 'eo-setbtn',
          disabled: busy === 'git-sync' || busy === 'git-rebuild',
          onClick: () => { void runGitSync() },
        }, busy === 'git-sync' ? t('syncStateSyncing') : t('settingsGitSyncNow')),
        h('button', {
          className: 'eo-setbtn',
          disabled: busy === 'git-sync' || busy === 'git-rebuild',
          onClick: () => { void runGitRebuild() },
        }, busy === 'git-rebuild' ? t('settingsSyncRebuilding') : t('settingsSyncRebuild'))))

    /** @returns {any} the interface card. */
    const uiCard = h('section', { className: 'eo-setcard' },
      h('div', { className: 'eo-setcard-t' }, t('settingsUi')),
      h('label', { className: 'eo-settoggle' },
        h('input', {
          type: 'checkbox',
          checked: drawerDefault,
          onChange: event => setDrawerDefault(event.target.checked),
        }),
        h('span', null, t('settingsDrawerDefault'))),
      h('label', { className: 'eo-settoggle' },
        h('input', {
          type: 'checkbox',
          checked: quickCheckin,
          onChange: event => setQuickCheckin(event.target.checked),
        }),
        h('span', null, t('settingsQuickCheckin'))))

    /** @returns {any[]} one row per reminder. */
    const reminderRows = reminders.map((reminder, index) => {
      const days = Array.isArray(reminder.days) ? reminder.days : []
      return h('div', { key: index, className: 'eo-setreminder' },
        h('div', { className: 'eo-setdays' },
          WEEKDAYS.map(([value, zh, en]) => h('label', {
            key: value,
            className: `eo-setday${days.includes(Number(value)) ? ' is-on' : ''}`,
          },
          h('input', {
            type: 'checkbox',
            checked: days.includes(Number(value)),
            onChange: () => toggleDay(index, Number(value)),
          }),
          h('span', null, chinese() ? zh : en))),
          h('span', { className: 'eo-setnote inline' }, t('settingsDayUnit'))),
        h('div', { className: 'eo-setfill' },
          h('span', { className: 'eo-setnote' }, t('settingsHours')),
          h('input', {
            className: 'eo-setinput small',
            type: 'number',
            min: 0,
            max: 23,
            value: String(reminder.startHour ?? 0),
            onChange: event => patchReminder(index, { startHour: Number(event.target.value) }),
          }),
          h('span', { className: 'eo-setnote' }, '–'),
          h('input', {
            className: 'eo-setinput small',
            type: 'number',
            min: 0,
            max: 23,
            value: String(reminder.endHour ?? 0),
            onChange: event => patchReminder(index, { endHour: Number(event.target.value) }),
          })),
        h('div', { className: 'eo-setfill' },
          h('input', {
            className: 'eo-setinput',
            value: reminder.text ?? '',
            placeholder: t('settingsReminderText'),
            onChange: event => patchReminder(index, { text: event.target.value }),
          }),
          h('button', {
            className: 'eo-setbtn ghost',
            onClick: () => removeReminder(index),
            'aria-label': t('settingsRemove'),
          }, '✕')))
    })

    /** @returns {any} the reminder card. */
    const reminderCard = h('section', { className: 'eo-setcard' },
      h('div', { className: 'eo-setcard-t' }, t('settingsReminders')),
      h('p', { className: 'eo-setnote' }, t('settingsRemindersHint')),
      reminderRows.length === 0
        ? h('div', { className: 'eo-setempty' }, t('settingsNoReminders'))
        : h('div', { className: 'eo-setlist' }, reminderRows),
      h('button', { className: 'eo-setbtn', onClick: addReminder }, t('settingsAddReminder')))

    return h('div', { className: 'eo-settings' },
      h('style', null, css),
      h('h2', { className: 'eo-settitle' }, t('settingsTitle')),
      h('p', { className: 'eo-setnote' }, t('settingsSubtitle')),
      storageCard,
      mirrorCard,
      gitSyncCard,
      uiCard,
      reminderCard,
      h('div', { className: 'eo-setfoot' },
        notice ? h('span', { className: 'eo-setnote ok' }, notice) : null,
        failure ? h('span', { className: 'eo-setnote err' }, failure) : null,
        h('button', {
          className: 'eo-setbtn primary',
          disabled: busy === 'save',
          onClick: () => { void save() },
        }, busy === 'save' ? t('submitting') : t('settingsSave'))))
  }
}
