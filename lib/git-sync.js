/**
 * Conflict-free multi-device Git sync for the EarthOnline ledger.
 *
 * Syncs only ledger facts (five-dimension records, events and RP, skill nodes
 * and upgrade decisions, weekly reviews, and seasons). Device configuration
 * such as local paths, time zones, UI toggles and reminders stays per machine.
 *
 * Each device appends JSON-lines to its own `ops/<deviceId>/<YYYY-MM>.jsonl`
 * directory inside a local clone of the user's private sync repo. Because no
 * two machines ever write to the same file, `git pull --rebase` never collides.
 */

import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Committed inside the sync repo so machine-local author emails never leak. */
const SYNC_COMMITTER_NAME = 'EarthOnline Sync'
const SYNC_COMMITTER_EMAIL = 'sync@earth-online.local'

/** Default delay after a local write before pushing in the background. */
const DEFAULT_DEBOUNCE_MS = 3000

/**
 * Deterministic total ordering over operation envelopes.
 *
 * Pre-sync bootstrap snapshots always precede normal operations; everything
 * else sorts by ISO-8601 UTC timestamp, breaking identical-millisecond ties
 * by opId so every machine replays the exact same sequence.
 *
 * @param {{ kind?: string, ts: string, opId: string }} left - first op.
 * @param {{ kind?: string, ts: string, opId: string }} right - second op.
 * @returns {number} standard comparator result.
 */
export function compareOps(left, right) {
  const leftBoot = left.kind === 'bootstrap_snapshot' ? 0 : 1
  const rightBoot = right.kind === 'bootstrap_snapshot' ? 0 : 1
  if (leftBoot !== rightBoot) return leftBoot - rightBoot
  if (left.ts !== right.ts) return left.ts < right.ts ? -1 : 1
  if (left.opId !== right.opId) return left.opId < right.opId ? -1 : 1
  return 0
}

/**
 * Derive `<YYYY-MM>.jsonl` filename from an op timestamp.
 * @param {string} ts - ISO timestamp.
 * @returns {string} file name inside `ops/<deviceId>/`.
 */
function monthFileName(ts) {
  const match = /^(\d{4}-\d{2})/.exec(String(ts ?? ''))
  return `${match ? match[1] : 'unknown'}.jsonl`
}

/**
 * Run one `git` command without invoking a shell or blocking on prompts.
 * @param {string} gitPath - path or command name for `git`.
 * @param {string[]} args - argument vector.
 * @param {string} cwd - working directory.
 * @returns {Promise<string>} trimmed stdout on success.
 */
export function runGit(gitPath, args, cwd) {
  const bin = typeof gitPath === 'string' && gitPath.trim().length > 0 ? gitPath.trim() : 'git'
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      {
        cwd,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
        timeout: 30_000,
        maxBuffer: 8 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve(String(stdout ?? '').trim())
          return
        }
        if (error.code === 'ENOENT') {
          reject(new Error(`git executable not found (${bin})`))
          return
        }
        const detail = String(stderr ?? '').trim() || String(stdout ?? '').trim() || error.message
        reject(new Error(detail.split('\n').slice(0, 4).join(' ')))
      },
    )
  })
}

/**
 * Read and merge all operation envelopes under `<repoDir>/ops/`.
 * @param {string} repoDir - local clone directory.
 * @returns {Array<{ v: number, opId: string, deviceId: string, ts: string, kind: string, payload: Record<string, unknown> }>} sorted ops.
 */
export function readAllOps(repoDir) {
  const opsRoot = join(repoDir, 'ops')
  if (!existsSync(opsRoot)) return []
  const byId = new Map()
  for (const deviceEntry of readdirSync(opsRoot, { withFileTypes: true })) {
    if (!deviceEntry.isDirectory()) continue
    const deviceDir = join(opsRoot, deviceEntry.name)
    for (const fileEntry of readdirSync(deviceDir, { withFileTypes: true })) {
      if (!fileEntry.isFile() || !fileEntry.name.endsWith('.jsonl')) continue
      const content = readFileSync(join(deviceDir, fileEntry.name), 'utf8')
      for (const line of content.split('\n')) {
        const trimmed = line.trim()
        if (trimmed.length === 0) continue
        try {
          const parsed = JSON.parse(trimmed)
          if (parsed && typeof parsed.opId === 'string' && typeof parsed.kind === 'string' && typeof parsed.ts === 'string') {
            byId.set(parsed.opId, parsed)
          }
        } catch {
          // Skip a partial trailing line if the writer exited mid-flush.
        }
      }
    }
  }
  return [...byId.values()].sort(compareOps)
}

/**
 * Coordinator for local op-log persistence, remote Git sync, and rebuilds.
 */
export class GitSyncManager {
  /**
   * @param {{
   *   service: import('./service.js').EarthOnlineService,
   *   getConfig: () => {
   *     enabled?: boolean,
   *     remoteUrl?: string,
   *     branch?: string,
   *     repoDir?: string,
   *     gitPath?: string,
   *     autoSyncIntervalMinutes?: number,
   *   },
   *   onRemoteApplied?: (summary: { appliedCount: number, rebuilt: boolean }) => void,
   *   debounceMs?: number,
   * }} options - sync collaborator hooks.
   */
  constructor(options) {
    this.service = options.service
    this.getConfig = options.getConfig
    this.onRemoteApplied = options.onRemoteApplied
    this.onSynced = options.onSynced
    this.debounceMs = Number.isInteger(options.debounceMs) ? options.debounceMs : DEFAULT_DEBOUNCE_MS
    this._inFlight = null
    this._syncing = false
    this._disposed = false
    this._timer = null
  }

  /** Cancel any pending background push timer and block future timers. */
  dispose() {
    this._disposed = true
    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = null
    }
  }

  /**
   * Read the resolved local configuration slice with safe defaults.
   * @returns {{ enabled: boolean, remoteUrl: string, branch: string, repoDir: string, gitPath: string, autoSyncIntervalMinutes: number }} normalized config.
   */
  _cfg() {
    const raw = this.getConfig?.() ?? {}
    return {
      enabled: raw.enabled === true,
      remoteUrl: typeof raw.remoteUrl === 'string' ? raw.remoteUrl.trim() : '',
      branch: typeof raw.branch === 'string' && raw.branch.trim().length > 0 ? raw.branch.trim() : 'main',
      repoDir: typeof raw.repoDir === 'string' ? raw.repoDir.trim() : '',
      gitPath: typeof raw.gitPath === 'string' && raw.gitPath.trim().length > 0 ? raw.gitPath.trim() : 'git',
      autoSyncIntervalMinutes: Number.isInteger(raw.autoSyncIntervalMinutes) ? raw.autoSyncIntervalMinutes : 5,
    }
  }

  /** Schedule a background sync if enabled and a remote URL is present. */
  _scheduleSync() {
    if (this._timer) clearTimeout(this._timer)
    if (this._disposed) return
    const cfg = this._cfg()
    if (!cfg.enabled || cfg.remoteUrl.length === 0 || cfg.repoDir.length === 0) return
    if (this.debounceMs <= 0) return
    this._timer = setTimeout(() => {
      this._timer = null
      if (!this._disposed) void this.syncNow()
    }, this.debounceMs)
    this._timer.unref?.()
  }

  /**
   * Persist one one-time bootstrap snapshot if the ledger already held rows
   * before Git sync was turned on.
   * @param {{ repoDir: string }} cfg - sync config.
   */
  ensureBootstrapped(cfg) {
    if (this.service.getSyncMeta('bootstrapped') === '1') return
    if (!cfg.repoDir) return
    const stats = this.service.dbStats()
    const totalRows = stats.daysCount + stats.eventsCount + stats.skillsCount + stats.reviewsCount + stats.seasonsCount
    if (totalRows > 0) {
      const deviceId = this.service.deviceId()
      const dir = join(cfg.repoDir, 'ops', deviceId)
      mkdirSync(dir, { recursive: true })
      const envelope = {
        v: 1,
        opId: randomUUID(),
        deviceId,
        ts: '1970-01-01T00:00:00.000Z',
        kind: 'bootstrap_snapshot',
        payload: this.service.exportLedgerSnapshot(),
      }
      appendFileSync(join(dir, '0000-bootstrap.jsonl'), `${JSON.stringify(envelope)}\n`, 'utf8')
      this.service.prepare(`INSERT OR IGNORE INTO sync_applied_ops (op_id, device_id, op_ts, applied_at)
        VALUES (?, ?, ?, ?)`).run(envelope.opId, deviceId, envelope.ts, new Date().toISOString())
      this.service.setSyncMeta('sync_dirty', '1')
    }
    this.service.setSyncMeta('bootstrapped', '1')
  }

  /**
   * Append a newly executed local operation to this device's op-log file.
   * Called synchronously right after the SQLite write commits.
   * @param {{ kind: string, ts: string, payload: Record<string, unknown> }} opEvent - the committed operation.
   */
  recordLocalOp(opEvent) {
    const cfg = this._cfg()
    if (!cfg.enabled || cfg.repoDir.length === 0) return
    try {
      this.ensureBootstrapped(cfg)
      const deviceId = this.service.deviceId()
      const dir = join(cfg.repoDir, 'ops', deviceId)
      mkdirSync(dir, { recursive: true })
      const envelope = {
        v: 1,
        opId: randomUUID(),
        deviceId,
        ts: opEvent.ts,
        kind: opEvent.kind,
        payload: opEvent.payload,
      }
      appendFileSync(join(dir, monthFileName(envelope.ts)), `${JSON.stringify(envelope)}\n`, 'utf8')
      this.service.prepare(`INSERT OR IGNORE INTO sync_applied_ops (op_id, device_id, op_ts, applied_at)
        VALUES (?, ?, ?, ?)`).run(envelope.opId, deviceId, envelope.ts, new Date().toISOString())
      this.service.setSyncMeta('sync_dirty', '1')
      this._scheduleSync()
    } catch (error) {
      // A sync-disk error must never erase a committed SQLite write.
      try {
        this.service.setSyncMeta('last_error', error?.message ?? String(error))
      } catch {
        // Ignore secondary meta errors if DB is closed.
      }
    }
  }

  /**
   * Replay remote (or out-of-order) ops into the local database inside one transaction.
   * @param {Array<Record<string, any>>} allOps - sorted ops from `readAllOps`.
   * @param {{ forceRebuild?: boolean }} [options] - force a clean wipe-and-replay.
   * @returns {{ appliedCount: number, rebuilt: boolean }} replay summary.
   */
  applyRemoteOps(allOps, options = {}) {
    const forceRebuild = options.forceRebuild === true
    const appliedRows = this.service.prepare('SELECT op_id, op_ts FROM sync_applied_ops').all()
    const appliedIds = new Set(appliedRows.map(row => row.op_id))

    let maxApplied = null
    for (const row of appliedRows) {
      const candidate = { kind: row.op_ts === '1970-01-01T00:00:00.000Z' ? 'bootstrap_snapshot' : 'op', ts: row.op_ts, opId: row.op_id }
      if (!maxApplied || compareOps(candidate, maxApplied) > 0) maxApplied = candidate
    }

    const unseen = allOps.filter(op => !appliedIds.has(op.opId))
    if (!forceRebuild && unseen.length === 0) return { appliedCount: 0, rebuilt: false }

    const needsRebuild = forceRebuild
      || unseen.some(op => op.kind === 'bootstrap_snapshot')
      || (maxApplied !== null && unseen.some(op => compareOps(op, maxApplied) < 0))

    const toReplay = needsRebuild ? allOps : unseen
    const insertApplied = this.service.prepare(`INSERT OR IGNORE INTO sync_applied_ops (op_id, device_id, op_ts, applied_at)
      VALUES (?, ?, ?, ?)`)
    const now = new Date().toISOString()

    this.service.db.exec('BEGIN')
    try {
      if (needsRebuild) this.service.clearLedgerTablesForRebuild()
      for (const op of toReplay) {
        this.service.applyReplayOp(op)
        insertApplied.run(op.opId, op.deviceId ?? 'unknown', op.ts, now)
      }
      this.service.db.exec('COMMIT')
    } catch (error) {
      this.service.db.exec('ROLLBACK')
      throw error
    }

    return { appliedCount: toReplay.length, rebuilt: needsRebuild }
  }

  /**
   * Ensure `<repoDir>` is an initialized Git working tree targeting `remoteUrl`
   * with an anonymous repository-local author.
   * @param {{ repoDir: string, branch: string, remoteUrl: string, gitPath: string }} cfg - normalized config.
   */
  async ensureRepo(cfg) {
    mkdirSync(cfg.repoDir, { recursive: true })
    if (!existsSync(join(cfg.repoDir, '.git'))) {
      try {
        await runGit(cfg.gitPath, ['init', '-b', cfg.branch], cfg.repoDir)
      } catch {
        // Older Git builds lack `init -b`; initialize then point HEAD cleanly.
        await runGit(cfg.gitPath, ['init'], cfg.repoDir)
        await runGit(cfg.gitPath, ['symbolic-ref', 'HEAD', `refs/heads/${cfg.branch}`], cfg.repoDir)
      }
    }

    const remotes = await runGit(cfg.gitPath, ['remote'], cfg.repoDir)
    const remoteList = remotes.split(/\s+/).filter(Boolean)
    if (!remoteList.includes('origin')) {
      await runGit(cfg.gitPath, ['remote', 'add', 'origin', cfg.remoteUrl], cfg.repoDir)
    } else {
      const currentUrl = await runGit(cfg.gitPath, ['remote', 'get-url', 'origin'], cfg.repoDir)
      if (currentUrl !== cfg.remoteUrl) {
        await runGit(cfg.gitPath, ['remote', 'set-url', 'origin', cfg.remoteUrl], cfg.repoDir)
      }
    }

    // Repo-local anonymous author prevents leaking global work emails into sync history.
    await runGit(cfg.gitPath, ['config', 'user.name', SYNC_COMMITTER_NAME], cfg.repoDir)
    await runGit(cfg.gitPath, ['config', 'user.email', SYNC_COMMITTER_EMAIL], cfg.repoDir)
  }

  /**
   * Stage and commit any local op-log changes owned by this device.
   * @param {{ repoDir: string, branch: string, gitPath: string }} cfg - normalized config.
   * @returns {Promise<boolean>} whether a new commit was created.
   */
  async _commitLocalOps(cfg) {
    const deviceId = this.service.deviceId()
    const relDir = `ops/${deviceId}`
    if (!existsSync(join(cfg.repoDir, relDir))) return false
    const status = await runGit(cfg.gitPath, ['status', '--porcelain', '--', relDir], cfg.repoDir)
    if (status.trim().length === 0) return false
    await runGit(cfg.gitPath, ['add', '--', relDir], cfg.repoDir)
    await runGit(cfg.gitPath, ['commit', '-m', `sync: ${deviceId}`], cfg.repoDir)
    return true
  }

  /**
   * Pull remote commits into `<repoDir>` if the remote branch already exists.
   * @param {{ repoDir: string, branch: string, gitPath: string }} cfg - normalized config.
   * @returns {Promise<{ hasLocalHead: boolean, hasRemoteBranch: boolean }>} post-pull ref flags.
   */
  async _pullIfRemoteExists(cfg) {
    let hasLocalHead = false
    try {
      await runGit(cfg.gitPath, ['rev-parse', '--verify', 'HEAD'], cfg.repoDir)
      hasLocalHead = true
    } catch {
      hasLocalHead = false
    }

    if (hasLocalHead) {
      await runGit(cfg.gitPath, ['branch', '-M', cfg.branch], cfg.repoDir)
    }

    const remoteHeads = await runGit(cfg.gitPath, ['ls-remote', '--heads', 'origin', `refs/heads/${cfg.branch}`], cfg.repoDir)
    const hasRemoteBranch = remoteHeads.trim().length > 0
    if (!hasRemoteBranch) return { hasLocalHead, hasRemoteBranch }

    await runGit(cfg.gitPath, ['fetch', 'origin', `+refs/heads/${cfg.branch}:refs/remotes/origin/${cfg.branch}`], cfg.repoDir)
    if (!hasLocalHead) {
      await runGit(cfg.gitPath, ['checkout', '-B', cfg.branch, `origin/${cfg.branch}`], cfg.repoDir)
      hasLocalHead = true
    } else {
      await runGit(cfg.gitPath, ['pull', '--rebase', 'origin', cfg.branch], cfg.repoDir)
    }
    return { hasLocalHead, hasRemoteBranch }
  }

  /**
   * Execute one full pull -> replay -> push sync cycle, coalescing concurrent calls.
   * @returns {Promise<Record<string, unknown>>} resulting status and counts.
   */
  syncNow() {
    if (this._inFlight) return this._inFlight
    this._inFlight = this._runSync().finally(() => {
      this._inFlight = null
    })
    return this._inFlight
  }

  /** @returns {Promise<Record<string, unknown>>} internal serialized sync run. */
  async _runSync() {
    const cfg = this._cfg()
    if (!cfg.enabled) {
      return { ok: true, appliedCount: 0, rebuilt: false, ...this.status() }
    }
    if (cfg.remoteUrl.length === 0) {
      const error = 'remoteUrl is required when git sync is enabled'
      this.service.setSyncMeta('last_error', error)
      return { ok: false, appliedCount: 0, rebuilt: false, ...this.status(), error }
    }

    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = null
    }
    if (this._disposed) return { ok: true, appliedCount: 0, rebuilt: false, ...this.status() }
    this._syncing = true
    try {
      await this.ensureRepo(cfg)
      this.ensureBootstrapped(cfg)
      await this._commitLocalOps(cfg)

      const { hasLocalHead, hasRemoteBranch } = await this._pullIfRemoteExists(cfg)
      if (this._disposed) return { ok: false, appliedCount: 0, rebuilt: false, error: 'sync disposed' }
      let applied = this.applyRemoteOps(readAllOps(cfg.repoDir))
      if (applied.appliedCount > 0) this.onRemoteApplied?.(applied)

      if (hasLocalHead) {
        let shouldPush = !hasRemoteBranch
        if (hasRemoteBranch) {
          const ahead = await runGit(cfg.gitPath, ['rev-list', '--count', `origin/${cfg.branch}..HEAD`], cfg.repoDir)
          shouldPush = Number(ahead) > 0
        }
        if (shouldPush) {
          try {
            await runGit(cfg.gitPath, ['push', '-u', 'origin', cfg.branch], cfg.repoDir)
          } catch {
            // One concurrent push retry after rebasing onto the newer remote tip.
            await runGit(cfg.gitPath, ['fetch', 'origin', `+refs/heads/${cfg.branch}:refs/remotes/origin/${cfg.branch}`], cfg.repoDir)
            await runGit(cfg.gitPath, ['rebase', `origin/${cfg.branch}`], cfg.repoDir)
            if (this._disposed) return { ok: false, appliedCount: 0, rebuilt: false, error: 'sync disposed' }
            const retryApplied = this.applyRemoteOps(readAllOps(cfg.repoDir))
            if (retryApplied.appliedCount > 0) {
              applied = {
                appliedCount: applied.appliedCount + retryApplied.appliedCount,
                rebuilt: applied.rebuilt || retryApplied.rebuilt,
              }
              this.onRemoteApplied?.(retryApplied)
            }
            await runGit(cfg.gitPath, ['push', '-u', 'origin', cfg.branch], cfg.repoDir)
          }
        }
      }

      if (this._disposed) return { ok: false, appliedCount: 0, rebuilt: false, error: 'sync disposed' }
      this.service.setSyncMeta('last_synced_at', new Date().toISOString())
      this.service.setSyncMeta('last_error', '')
      this.service.setSyncMeta('sync_dirty', '0')
      this._syncing = false
      const summary = { ok: true, ...applied, ...this.status() }
      this.onSynced?.(summary)
      return summary
    } catch (error) {
      this._syncing = false
      const message = error?.message ?? String(error)
      if (!this._disposed) {
        try {
          this.service.setSyncMeta('last_error', message)
        } catch {
          // Ignore if DB already closed during shutdown.
        }
      }
      const summary = { ok: false, appliedCount: 0, rebuilt: false, ...(this._disposed ? {} : this.status()), error: message }
      if (!this._disposed) this.onSynced?.(summary)
      return summary
    } finally {
      this._syncing = false
    }
  }

  /**
   * Wipe local ledger tables and rebuild deterministically from all op-logs.
   * Pulls the latest remote commits first when sync is configured.
   * @returns {Promise<Record<string, unknown>>} rebuild outcome and new stats.
   */
  async rebuildFromSync() {
    const cfg = this._cfg()
    if (cfg.repoDir.length === 0) {
      return { ok: false, replayedOps: 0, error: 'sync repoDir is not configured', status: this.status() }
    }
    this._syncing = true
    try {
      if (cfg.enabled && cfg.remoteUrl.length > 0) {
        await this.ensureRepo(cfg)
        this.ensureBootstrapped(cfg)
        await this._commitLocalOps(cfg)
        await this._pullIfRemoteExists(cfg)
      }
      const allOps = readAllOps(cfg.repoDir)
      const applied = this.applyRemoteOps(allOps, { forceRebuild: true })
      this.onRemoteApplied?.(applied)
      this.service.setSyncMeta('last_error', '')
      if (cfg.enabled && cfg.remoteUrl.length > 0) {
        this.service.setSyncMeta('last_synced_at', new Date().toISOString())
      }
      return {
        ok: true,
        replayedOps: applied.appliedCount,
        dbStats: this.service.dbStats(),
        status: this.status(),
      }
    } catch (error) {
      const message = error?.message ?? String(error)
      try {
        this.service.setSyncMeta('last_error', message)
      } catch {
        // Ignore secondary meta errors.
      }
      return { ok: false, replayedOps: 0, error: message, status: this.status() }
    } finally {
      this._syncing = false
    }
  }

  /**
   * Cheap synchronous snapshot for panels and status indicators (zero network I/O).
   * @returns {Record<string, unknown>} sync state.
   */
  status() {
    const cfg = this._cfg()
    const deviceId = this.service.deviceId()
    const lastSyncedAt = this.service.getSyncMeta('last_synced_at')
    const lastError = this.service.getSyncMeta('last_error') ?? ''
    const pendingLocalChanges = this.service.getSyncMeta('sync_dirty') === '1'

    let state = 'disabled'
    if (cfg.enabled) {
      if (this._syncing) state = 'syncing'
      else if (lastError.length > 0) state = 'error'
      else if (pendingLocalChanges || !lastSyncedAt) state = 'pending'
      else state = 'synced'
    }

    return {
      enabled: cfg.enabled,
      state,
      deviceId,
      branch: cfg.branch,
      remoteUrl: cfg.remoteUrl,
      repoDir: cfg.repoDir,
      lastSyncedAt,
      lastError: lastError.length > 0 ? lastError : null,
      pendingLocalChanges,
    }
  }
}
