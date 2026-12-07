/**
 * EarthOnline Host half: one Cordis plugin that owns the ledger, the model
 * tools, the prompt section, and the browser bridge.
 *
 * The plugin is deliberately dependency-free. Shipped dsh packages resolve
 * from the installation and are never imported here, so the bundle keeps
 * working across dsh upgrades without a matching peer-version matrix.
 */

import { DomainError } from './lib/domain.js'
import { EarthOnlineService, DEFAULT_TREES } from './lib/service.js'
import { openDatabase, schemaVersionOf } from './lib/store.js'
import { buildTools } from './lib/tools.js'
import { registerBridge, BRIDGE_PREFIX } from './lib/bridge.js'
import { writeMirror, writeSnapshot } from './lib/export.js'
import { GitSyncManager } from './lib/git-sync.js'

/** Cordis function-plugin name. */
export const name = 'earth-online'

/** Hard dependencies: the tool registry, the prompt registry, and the HTTP carrier. */
export const inject = ['tools', 'systemPrompt', 'webServer']

/** Default data root when the user configures nothing. */
const DEFAULT_DATA_DIR = '.earth-online'

/**
 * Standard-schema validator for the plugin row's `config`.
 *
 * dsh accepts any Standard Schema, so this stays a plain object with a
 * `~standard` member instead of pulling in a schema library.
 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'earth-online',
    validate(value) {
      const issues = []
      const input = value === null || value === undefined ? {} : value
      if (typeof input !== 'object' || Array.isArray(input)) {
        return { issues: [{ message: 'config must be an object' }] }
      }
      const dataDir = input.dataDir ?? DEFAULT_DATA_DIR
      if (typeof dataDir !== 'string' || dataDir.trim().length === 0) {
        issues.push({ message: 'dataDir must be a non-empty string', path: ['dataDir'] })
      }
      const timezone = input.timezone ?? 'Asia/Shanghai'
      if (typeof timezone !== 'string' || timezone.trim().length === 0) {
        issues.push({ message: 'timezone must be an IANA zone name', path: ['timezone'] })
      }
      const mirrorInput = input.markdownMirror ?? {}
      if (typeof mirrorInput !== 'object' || Array.isArray(mirrorInput)) {
        issues.push({ message: 'markdownMirror must be an object', path: ['markdownMirror'] })
      }
      const mirror = typeof mirrorInput === 'object' && !Array.isArray(mirrorInput) ? mirrorInput : {}
      if (mirror.enabled !== undefined && typeof mirror.enabled !== 'boolean') {
        issues.push({ message: 'markdownMirror.enabled must be a boolean', path: ['markdownMirror', 'enabled'] })
      }
      const rolling = mirror.rollingSummaryDays ?? 5
      if (!Number.isInteger(rolling) || rolling < 1 || rolling > 90) {
        issues.push({ message: 'markdownMirror.rollingSummaryDays must be an integer from 1 to 90', path: ['markdownMirror', 'rollingSummaryDays'] })
      }
      const reminders = input.customReminders ?? []
      if (!Array.isArray(reminders)) {
        issues.push({ message: 'customReminders must be an array', path: ['customReminders'] })
      } else {
        reminders.forEach((reminder, index) => {
          if (reminder === null || typeof reminder !== 'object') {
            issues.push({ message: 'each reminder must be an object', path: ['customReminders', String(index)] })
            return
          }
          if (typeof reminder.text !== 'string' || reminder.text.trim().length === 0) {
            issues.push({ message: 'reminder.text must be a non-empty string', path: ['customReminders', String(index), 'text'] })
          }
        })
      }
      const gitSyncInput = input.gitSync ?? {}
      if (typeof gitSyncInput !== 'object' || Array.isArray(gitSyncInput)) {
        issues.push({ message: 'gitSync must be an object', path: ['gitSync'] })
      }
      const gitSync = typeof gitSyncInput === 'object' && !Array.isArray(gitSyncInput) ? gitSyncInput : {}
      if (gitSync.enabled !== undefined && typeof gitSync.enabled !== 'boolean') {
        issues.push({ message: 'gitSync.enabled must be a boolean', path: ['gitSync', 'enabled'] })
      }
      const syncBranch = typeof gitSync.branch === 'string' && gitSync.branch.trim().length > 0 ? gitSync.branch.trim() : 'main'
      if (/\s/.test(syncBranch)) {
        issues.push({ message: 'gitSync.branch must not contain whitespace', path: ['gitSync', 'branch'] })
      }
      const autoSyncInterval = gitSync.autoSyncIntervalMinutes ?? 5
      if (!Number.isInteger(autoSyncInterval) || autoSyncInterval < 1 || autoSyncInterval > 120) {
        issues.push({ message: 'gitSync.autoSyncIntervalMinutes must be an integer from 1 to 120', path: ['gitSync', 'autoSyncIntervalMinutes'] })
      }
      if (issues.length > 0) return { issues }
      return {
        value: {
          dataDir,
          timezone,
          markdownMirror: {
            enabled: mirror.enabled ?? false,
            exportDir: typeof mirror.exportDir === 'string' && mirror.exportDir.length > 0
              ? mirror.exportDir
              : `${dataDir}/md`,
            rollingSummaryDays: rolling,
          },
          gitSync: {
            enabled: gitSync.enabled ?? false,
            remoteUrl: typeof gitSync.remoteUrl === 'string' ? gitSync.remoteUrl.trim() : '',
            branch: syncBranch,
            repoDir: typeof gitSync.repoDir === 'string' && gitSync.repoDir.trim().length > 0
              ? gitSync.repoDir.trim()
              : `${dataDir}/sync`,
            gitPath: typeof gitSync.gitPath === 'string' && gitSync.gitPath.trim().length > 0
              ? gitSync.gitPath.trim()
              : 'git',
            autoSyncIntervalMinutes: autoSyncInterval,
          },
          ui: {
            showSessionDrawerByDefault: input.ui?.showSessionDrawerByDefault ?? true,
            enableChatQuickCheckin: input.ui?.enableChatQuickCheckin ?? true,
          },
          customReminders: reminders.map(reminder => ({
            days: Array.isArray(reminder.days) ? reminder.days.filter(day => Number.isInteger(day) && day >= 0 && day <= 6) : [],
            startHour: Number.isInteger(reminder.startHour) ? reminder.startHour : 0,
            endHour: Number.isInteger(reminder.endHour) ? reminder.endHour : 0,
            text: reminder.text,
          })),
        },
      }
    },
  },
}

/**
 * Resolve a configured path, expanding a leading `~` to the home directory.
 * @param {string} path - configured path.
 * @param {string} home - the user's home directory.
 * @returns {string} an absolute path.
 */
function resolveDataDir(path, home) {
  if (path.startsWith('~')) return `${home}${path.slice(1)}`
  return path
}

/**
 * Start the Host half.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {Record<string, any>} config - validated configuration.
 */
export function apply(ctx, config) {
  const home = process.env.HOME ?? process.env.USERPROFILE ?? '.'
  const dataDir = resolveDataDir(config.dataDir, home)
  const exportDir = resolveDataDir(config.markdownMirror.exportDir, home)
  const timezone = config.timezone

  const db = openDatabase(dataDir)
  let syncManager = null
  const service = new EarthOnlineService(db, {
    timezone,
    customReminders: config.customReminders,
    onOp: op => syncManager?.recordLocalOp(op),
  })
  const listeners = new Set()

  const baseGitSync = {
    enabled: false,
    remoteUrl: '',
    branch: 'main',
    repoDir: `${dataDir}/sync`,
    gitPath: 'git',
    autoSyncIntervalMinutes: 5,
    ...(config.gitSync ?? {}),
  }

  /**
   * Layer the user's saved overrides over the profile patch.
   *
   * The patch is the deployment default; whatever the settings page saved wins,
   * so a change survives a restart without editing the profile.
   * @returns {Record<string, unknown>} the run-time configuration.
   */
  const composeConfig = () => {
    const overrides = service.loadSettingsOverrides()
    const mirror = { ...config.markdownMirror, ...(overrides.markdownMirror ?? {}) }
    const gitSync = { ...baseGitSync, ...(overrides.gitSync ?? {}) }
    return {
      ...config,
      ...(typeof overrides.timezone === 'string' ? { timezone: overrides.timezone } : {}),
      markdownMirror: {
        ...mirror,
        // Always an absolute path: a `~` in the patch must not reach the
        // filesystem, where it would create a literal tilde directory.
        exportDir: resolveDataDir(
          typeof mirror.exportDir === 'string' && mirror.exportDir.length > 0 ? mirror.exportDir : exportDir,
          home,
        ),
      },
      gitSync: {
        ...gitSync,
        repoDir: resolveDataDir(
          typeof gitSync.repoDir === 'string' && gitSync.repoDir.length > 0 ? gitSync.repoDir : `${dataDir}/sync`,
          home,
        ),
      },
      ui: { ...config.ui, ...(overrides.ui ?? {}) },
      customReminders: Array.isArray(overrides.customReminders) ? overrides.customReminders : config.customReminders,
    }
  }

  let effectiveConfig = composeConfig()

  /**
   * Push the composed configuration into the service the tools and panels read.
   * @returns {void}
   */
  const applyConfigToService = () => {
    service.config.timezone = effectiveConfig.timezone
    service.config.customReminders = effectiveConfig.customReminders
  }
  applyConfigToService()

  /**
   * Broadcast one bridge frame to every open panel.
   * @param {string} event - event name.
   * @param {unknown} payload - event data.
   */
  const broadcast = (event, payload) => {
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload ?? null)}\n\n`
    for (const listener of listeners) {
      try {
        listener(frame)
      } catch {
        // A closed panel must not break a write that already succeeded.
      }
    }
  }

  ctx.effect(() => () => {
    syncManager?.dispose()
    db.close()
  }, 'earth-online: database')

  // Refresh the derived Markdown mirror when remote sync lands new ledger rows.
  const writeDerivedMirror = () => {
    if (!effectiveConfig.markdownMirror.enabled) return
    try {
      writeMirror(service, {
        exportDir: effectiveConfig.markdownMirror.exportDir,
        rollingDays: effectiveConfig.markdownMirror.rollingSummaryDays,
      })
    } catch {
      // A mirror write is derived output: a failure must never break a write.
    }
  }

  syncManager = new GitSyncManager({
    service,
    getConfig: () => effectiveConfig.gitSync,
    onRemoteApplied: (summary) => {
      broadcast('state-changed', { reason: 'git-sync', ...summary })
      writeDerivedMirror()
    },
    onSynced: () => {
      broadcast('state-changed', { reason: 'git-sync-status' })
    },
  })

  // A tool write and a panel click reach the same ledger; both announce the
  // change so whichever view is open refreshes without polling.
  const onMutate = (meta) => {
    broadcast('state-changed', meta ?? { reason: 'write' })
    writeDerivedMirror()
  }

  for (const tool of buildTools(service, { onMutate })) {
    ctx.effect(() => ctx.tools.register(tool), `earth-online: tool ${tool.name}`)
  }

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'earth-online',
    order: 500,
    text: [
      '## EarthOnline',
      '',
      'This profile keeps a growth-and-life-balance ledger in the `eo_*` tools. Their return values are the facts; never restate a number the player did not give and never invent one.',
      '',
      'Match intent to one tool:',
      '',
      '- **Startup** ("start", "today") → `eo_get_startup_brief` only. It writes nothing. Answer briefly, then ask what they want; offer at most one optional suggestion they may decline.',
      '- **Readings or today\'s plan** → `eo_log_checkin` once, with only the dimensions they actually reported, plus their own wrap-up condition.',
      '- **A passing update** (progress, feedback, an outcome, a life experience) → `eo_record_event`.',
      '- **Wrapping up** ("settle", "done for today") → `eo_settle_day`. When they are done, say so plainly and stop there.',
      '- **Weekly or season review** → `eo_get_weekly_review_draft` first, and lay out the computed facts. Leave the last one or two transferable lessons for the player to say in their own words; then call `eo_confirm_weekly_review` with those words verbatim.',
      '- **Feeling stuck** ("lost", "stuck") → `eo_lost_mode`. If they are tired, suggest 15–30 minutes of rest; otherwise offer exactly one 30-minute minimum action.',
      '',
      'Rules that hold in every reply:',
      '',
      '- An unreported dimension is "not reported". It is never 0, and never inferred from mood, sleep, or an earlier day.',
      '- Action is effort, feedback is a real response, outcome is a real consequence. Keep the three apart; a repeat report nets 0 RP, so report the delta the tool returns.',
      '- A skill level changes only after the player confirms a candidate in a review. `eo_settle_day` may propose, never promote.',
      '- Talk like a person. Rest needs no justification and a day may legitimately hold no growth task, so do not lecture about it or recite stock reassurances; bring that up only if the player sounds stressed or self-critical.',
      '- If a tool result carries a non-empty `activeReminders`, mention one naturally at the end. It is a nudge, not a task, and scores nothing.',
      '- Reply in the language the player used.',
    ].join('\n'),
  }), 'earth-online: prompt section')

  /**
   * The configuration view the settings page renders.
   *
   * One function for both the read and the write path: a save that returned a
   * thinner object would blank the database path, the schema version and the
   * row counts the page had just shown.
   *
   * @returns {Record<string, unknown>} the effective configuration plus state.
   */
  const configSnapshot = () => ({
    ...effectiveConfig,
    dataDir,
    dbPath: `${dataDir}/earth-online.db`,
    schemaVersion: schemaVersionOf(db),
    trees: DEFAULT_TREES,
    dbStats: service.dbStats(),
    gitSyncStatus: syncManager.status(),
  })

  /**
   * Validate and persist a settings patch, then hot-apply it.
   *
   * `dataDir` is deliberately read-only here: switching it at run time would
   * strand the open database handle on the old file.
   *
   * @param {Record<string, unknown>} patch - the requested changes.
   * @returns {Promise<Record<string, unknown>>} the effective configuration.
   */
  const updateConfig = async (patch) => {
    const stored = {}

    if (patch.timezone !== undefined) {
      if (typeof patch.timezone !== 'string' || patch.timezone.trim().length === 0) {
        throw new DomainError('invalid-timezone', 'timezone must be a non-empty IANA zone name')
      }
      try {
        new Intl.DateTimeFormat('en-CA', { timeZone: patch.timezone })
      } catch {
        throw new DomainError('invalid-timezone', `${patch.timezone} is not a known time zone`)
      }
      stored.timezone = patch.timezone
    }

    if (patch.markdownMirror !== undefined) {
      const mirror = patch.markdownMirror ?? {}
      const rolling = mirror.rollingSummaryDays
      if (rolling !== undefined && (!Number.isInteger(rolling) || rolling < 1 || rolling > 90)) {
        throw new DomainError('invalid-rolling-days', 'rollingSummaryDays must be an integer from 1 to 90')
      }
      stored.markdownMirror = {
        enabled: mirror.enabled === undefined ? effectiveConfig.markdownMirror.enabled : mirror.enabled === true,
        exportDir: typeof mirror.exportDir === 'string' && mirror.exportDir.length > 0
          ? resolveDataDir(mirror.exportDir, home)
          : resolveDataDir(effectiveConfig.markdownMirror.exportDir, home),
        rollingSummaryDays: rolling === undefined ? effectiveConfig.markdownMirror.rollingSummaryDays : rolling,
      }
    }

    if (patch.ui !== undefined) {
      stored.ui = { ...effectiveConfig.ui, ...(patch.ui ?? {}) }
    }

    if (patch.customReminders !== undefined) {
      if (!Array.isArray(patch.customReminders)) {
        throw new DomainError('invalid-reminders', 'customReminders must be an array')
      }
      for (const reminder of patch.customReminders) {
        if (reminder === null || typeof reminder !== 'object') {
          throw new DomainError('invalid-reminders', 'each reminder must be an object')
        }
        if (typeof reminder.text !== 'string' || reminder.text.trim().length === 0) {
          throw new DomainError('invalid-reminders', 'reminder.text must be a non-empty string')
        }
        for (const day of reminder.days ?? []) {
          if (!Number.isInteger(day) || day < 0 || day > 6) {
            throw new DomainError('invalid-reminders', 'reminder.days must hold integers 0..6')
          }
        }
        for (const key of ['startHour', 'endHour']) {
          const value = reminder[key]
          if (value !== undefined && (!Number.isInteger(value) || value < 0 || value > 23)) {
            throw new DomainError('invalid-reminders', `reminder.${key} must be an integer 0..23`)
          }
        }
      }
      stored.customReminders = patch.customReminders
    }

    if (patch.gitSync !== undefined) {
      const gs = patch.gitSync
      if (gs === null || typeof gs !== 'object' || Array.isArray(gs)) {
        throw new DomainError('invalid-git-sync', 'gitSync must be an object')
      }
      const enabled = gs.enabled === undefined ? effectiveConfig.gitSync.enabled : gs.enabled === true
      const remoteUrl = gs.remoteUrl === undefined
        ? effectiveConfig.gitSync.remoteUrl
        : (typeof gs.remoteUrl === 'string' ? gs.remoteUrl.trim() : '')
      const branch = gs.branch === undefined
        ? effectiveConfig.gitSync.branch
        : (typeof gs.branch === 'string' ? gs.branch.trim() : '')
      if (branch.length === 0 || /\s/.test(branch)) {
        throw new DomainError('invalid-git-branch', 'gitSync.branch must be a non-empty branch name without spaces')
      }
      if (enabled && remoteUrl.length === 0) {
        throw new DomainError('missing-sync-remote', 'gitSync.remoteUrl is required when sync is enabled')
      }
      const interval = gs.autoSyncIntervalMinutes
      if (interval !== undefined && (!Number.isInteger(interval) || interval < 1 || interval > 120)) {
        throw new DomainError('invalid-sync-interval', 'autoSyncIntervalMinutes must be an integer from 1 to 120')
      }
      const repoDirInput = typeof gs.repoDir === 'string' && gs.repoDir.trim().length > 0
        ? resolveDataDir(gs.repoDir.trim(), home)
        : effectiveConfig.gitSync.repoDir
      const gitPathInput = typeof gs.gitPath === 'string' && gs.gitPath.trim().length > 0
        ? gs.gitPath.trim()
        : effectiveConfig.gitSync.gitPath
      stored.gitSync = {
        enabled,
        remoteUrl,
        branch,
        repoDir: repoDirInput,
        gitPath: gitPathInput,
        autoSyncIntervalMinutes: interval === undefined ? effectiveConfig.gitSync.autoSyncIntervalMinutes : interval,
      }
    }

    const prevSync = effectiveConfig.gitSync
    service.saveSettingsOverrides(stored)
    effectiveConfig = composeConfig()
    applyConfigToService()
    if (effectiveConfig.gitSync.enabled) {
      try {
        syncManager.ensureBootstrapped(effectiveConfig.gitSync)
      } catch {
        // Bootstrap errors surface through status/error rather than failing settings save.
      }
      if (!prevSync.enabled || prevSync.remoteUrl !== effectiveConfig.gitSync.remoteUrl) {
        service.setSyncMeta('last_error', '')
        void syncManager.syncNow()
      }
    }
    return configSnapshot()
  }

  registerBridge(ctx, {
    service: () => service,
    config: configSnapshot,
    updateConfig,
    mirrorConfig: () => ({
      exportDir: effectiveConfig.markdownMirror.exportDir,
      rollingSummaryDays: effectiveConfig.markdownMirror.rollingSummaryDays,
    }),
    syncStatus: () => syncManager.status(),
    syncNow: () => syncManager.syncNow(),
    rebuildFromSync: () => syncManager.rebuildFromSync(),
    broadcast,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  })

  // Startup pull/push and periodic sync timer when Git sync is enabled.
  ctx.effect(() => {
    if (effectiveConfig.gitSync.enabled && effectiveConfig.gitSync.remoteUrl) {
      void syncManager.syncNow()
    }
    let lastTickMs = Date.now()
    const syncTimer = setInterval(() => {
      const gs = effectiveConfig.gitSync
      if (gs.enabled !== true || !gs.remoteUrl) return
      const intervalMs = Math.max(1, gs.autoSyncIntervalMinutes ?? 5) * 60 * 1000
      if (Date.now() - lastTickMs < intervalMs) return
      lastTickMs = Date.now()
      void syncManager.syncNow()
    }, 60 * 1000)
    syncTimer.unref?.()
    return () => clearInterval(syncTimer)
  }, 'earth-online: git sync schedule')

  // The timer is always registered: the settings page can turn the mirror on
  // later, and a timer decided at activation time could never notice. Each tick
  // reads the live configuration, so enabling it takes effect without a restart.
  ctx.effect(() => {
    const timer = setInterval(() => {
      if (effectiveConfig.markdownMirror.enabled !== true) return
      try {
        writeMirror(service, {
          exportDir: effectiveConfig.markdownMirror.exportDir,
          rollingDays: effectiveConfig.markdownMirror.rollingSummaryDays,
        })
      } catch {
        // A mirror failure never affects the ledger.
      }
    }, 5 * 60 * 1000)
    return () => clearInterval(timer)
  }, 'earth-online: markdown mirror timer')

  Object.assign(service, {
    /**
     * Render the snapshot for the tool and the bridge.
     * @param {{ outputPath?: string }} [options] - destination override.
     * @returns {{ path: string, bytes: number }} what was written.
     */
    renderSnapshot(options = {}) {
      const destination = effectiveConfig.markdownMirror.exportDir || exportDir
      const path = typeof options.outputPath === 'string' && options.outputPath.length > 0
        ? options.outputPath
        : `${destination}/camp-snapshot-${service.today()}.html`
      return writeSnapshot(service, path)
    },
  })

  ctx.logger?.info?.(`earth-online ready: data ${dataDir}, schema v${schemaVersionOf(db)}, bridge ${BRIDGE_PREFIX}`)
}
