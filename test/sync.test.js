/**
 * v0.3 Multi-device Git sync test suite:
 * - Schema v3 migration from v2 without data loss
 * - Two-device end-to-end sync through a real local bare Git repository
 * - Offline concurrent edits, out-of-order replay, and same-source RP netting
 * - Pre-sync ledger bootstrap snapshot & zero settings cross-leakage
 * - Disaster rebuild from synced op-logs while preserving local settings
 * - Clean failure handling on unreachable remote + recovery
 * - Privacy checks on commits and UI integration (SettingsView + CampPage pill)
 */

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { openDatabase, schemaVersionOf, SCHEMA_VERSION } from '../lib/store.js'
import { EarthOnlineService } from '../lib/service.js'
import { GitSyncManager, readAllOps, runGit } from '../lib/git-sync.js'
import { createFakeReact } from './fake-react.js'
import { createSettingsView } from '../client/settings-view.js'
import { createCampPage } from '../client/camp-page.js'
import { makeTranslator, ZH } from '../client/i18n.js'
import { CAMP_CSS } from '../client/styles.js'
import { resetBridgeBase } from '../client/api.js'

/** Create an isolated workspace and clean it up afterwards. */
async function withSyncEnv(body) {
  const root = mkdtempSync(join(tmpdir(), 'eo-sync-'))
  try {
    await body(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** Spin up one simulated device (DB + service + GitSyncManager). */
function createDevice(baseDir, cfg) {
  const db = openDatabase(baseDir)
  let manager = null
  const config = { ...cfg }
  const service = new EarthOnlineService(db, {
    timezone: 'Asia/Shanghai',
    onOp: op => manager?.recordLocalOp(op),
  })
  manager = new GitSyncManager({
    service,
    getConfig: () => config,
    debounceMs: 0,
  })
  return {
    db,
    service,
    manager,
    config,
    close() {
      manager.dispose()
      db.close()
    },
  }
}

/** Recursively flatten fake-react elements. */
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

/** Concatenate rendered text strings (excluding stylesheets). */
function textOf(nodes) {
  return nodes
    .filter(node => node.type !== 'style')
    .map(node => (Array.isArray(node.children) ? node.children.filter(c => typeof c === 'string').join('') : ''))
    .join(' | ')
}

describe('v0.3: schema v3 migration and device identity', () => {
  it('migrates cleanly from v2 to v3 without losing settings or ledger rows', async () => {
    await withSyncEnv(async (root) => {
      const db = openDatabase(root)
      db.exec('DROP TABLE sync_applied_ops; DROP TABLE sync_meta;')
      db.prepare("UPDATE schema_meta SET value = '2' WHERE key = 'version'").run()
      const svcV2 = new EarthOnlineService(db, { timezone: 'Asia/Shanghai' })
      svcV2.saveSettingsOverrides({ timezone: 'Asia/Tokyo' })
      svcV2.logCheckin({ localDate: '2026-12-07', readings: { hp: 7 } })
      assert.equal(schemaVersionOf(db), 2)
      db.close()

      const reopened = openDatabase(root)
      try {
        assert.equal(SCHEMA_VERSION, 3)
        assert.equal(schemaVersionOf(reopened), 3)
        const svc = new EarthOnlineService(reopened, { timezone: 'Asia/Shanghai' })
        assert.equal(svc.loadSettingsOverrides().timezone, 'Asia/Tokyo')
        assert.equal(svc.day('2026-12-07').readings.hp, 7)
        const firstId = svc.deviceId()
        assert.match(firstId, /^dev-[0-9a-f]{8}$/)
        assert.equal(svc.deviceId(), firstId, 'deviceId stays stable across reads')
      } finally {
        reopened.close()
      }
    })
  })
})

describe('v0.3: multi-device sync over a bare Git repository', () => {
  it('syncs readings, blanks, skill approvals and verbatim reviews between two devices', async () => {
    await withSyncEnv(async (root) => {
      const remoteDir = join(root, 'remote.git')
      execFileSync('git', ['init', '--bare', remoteDir])

      const devA = createDevice(join(root, 'devA-data'), {
        enabled: true,
        remoteUrl: remoteDir,
        branch: 'main',
        repoDir: join(root, 'devA-repo'),
      })
      const devB = createDevice(join(root, 'devB-data'), {
        enabled: true,
        remoteUrl: remoteDir,
        branch: 'main',
        repoDir: join(root, 'devB-repo'),
      })

      try {
        // Local preferences must stay strictly isolated per machine.
        devA.service.saveSettingsOverrides({ timezone: 'Asia/Shanghai', customReminders: [{ days: [1], startHour: 9, endHour: 10, text: 'A only' }] })
        devB.service.saveSettingsOverrides({ timezone: 'America/Los_Angeles', customReminders: [{ days: [2], startHour: 11, endHour: 12, text: 'B only' }] })

        // Device A creates a season, partial check-in, skill node, candidate & approval.
        devA.service.startSeason({ seasonCode: 'S07', name: 'Quiet Iteration', startDate: '2026-12-01', endDate: '2026-12-28', mainLines: ['Ship v0.3'] })
        devA.service.logCheckin({ localDate: '2026-12-07', readings: { hp: 8, mp: 7 }, wrapUpCondition: 'finish tests' })
        devA.service.upsertSkillNode({ id: 'sync-arch', treeKey: 'creation', nodeName: 'Distributed Ledger Sync', level: 0 })
        const cand = devA.service.createUpgradeCandidate({ nodeId: 'sync-arch', proposedLevel: 1, evidenceSummary: 'Shipped v0.3 sync engine' })
        devA.service.confirmWeeklyReview({
          weekCode: '2026-W50',
          verbatimTakeaways: ['Keep blanks null and logs append-only'],
          decisions: { approvals: [cand.id] },
        })

        const syncA = await devA.manager.syncNow()
        assert.equal(syncA.ok, true)
        assert.equal(syncA.state, 'synced')

        // Brand-new Device B pulls from remote and replays A's op-log.
        const syncB = await devB.manager.syncNow()
        assert.equal(syncB.ok, true)
        assert.equal(syncB.rebuilt || syncB.appliedCount > 0, true)

        assert.equal(devB.service.activeSeason().seasonCode, 'S07')
        const dayB = devB.service.day('2026-12-07')
        assert.equal(dayB.readings.hp, 8)
        assert.equal(dayB.readings.mp, 7)
        assert.equal(dayB.readings.soul, null, 'unreported soul stays null, never 0')
        assert.equal(dayB.wrapUpCondition, 'finish tests')

        const nodeB = devB.service.skillNode('sync-arch')
        assert.equal(nodeB.level, 1)
        assert.equal(nodeB.confirmedEvidences.length, 1)
        assert.equal(nodeB.confirmedEvidences[0].evidence, 'Shipped v0.3 sync engine')

        const reviewsB = devB.service.reviews({ limit: 1 })
        assert.deepEqual(reviewsB[0].verbatimTakeaways, ['Keep blanks null and logs append-only'])

        // Verify local settings never crossed devices.
        assert.equal(devB.service.loadSettingsOverrides().timezone, 'America/Los_Angeles')
        assert.equal(devB.service.loadSettingsOverrides().customReminders[0].text, 'B only')

        // Verify anonymous commit author & zero settings in synced ops.
        const commitMeta = await runGit('git', ['log', '-1', '--format=%an <%ae>'], join(root, 'devB-repo'))
        assert.equal(commitMeta, 'EarthOnline Sync <sync@earth-online.local>')
        const syncedOps = readAllOps(join(root, 'devB-repo'))
        assert.ok(syncedOps.length > 0)
        assert.equal(JSON.stringify(syncedOps).includes('America/Los_Angeles'), false)
        assert.equal(JSON.stringify(syncedOps).includes('A only'), false)
      } finally {
        devA.close()
        devB.close()
      }
    })
  })

  it('merges offline concurrent edits with zero conflict and preserves same-source RP netting', async () => {
    await withSyncEnv(async (root) => {
      const remoteDir = join(root, 'remote.git')
      execFileSync('git', ['init', '--bare', remoteDir])

      const devA = createDevice(join(root, 'devA-data'), { enabled: true, remoteUrl: remoteDir, branch: 'main', repoDir: join(root, 'devA-repo') })
      const devB = createDevice(join(root, 'devB-data'), { enabled: true, remoteUrl: remoteDir, branch: 'main', repoDir: join(root, 'devB-repo') })

      try {
        // Both start with a shared base check-in + skill candidate created earlier in time.
        devA.service.upsertSkillNode({ id: 'shared-skill', treeKey: 'cognition', nodeName: 'Conflict Handling', level: 0, updatedAt: '2026-12-07T08:00:00.000Z' })
        const sharedCand = devA.service.createUpgradeCandidate({ nodeId: 'shared-skill', proposedLevel: 1, evidenceSummary: 'Hand-off check', createdAt: '2026-12-07T08:05:00.000Z' })
        devA.service.logCheckin({ localDate: '2026-12-07', readings: { hp: 7 }, updatedAt: '2026-12-07T08:10:00.000Z' })
        assert.equal((await devA.manager.syncNow()).ok, true)
        assert.equal((await devB.manager.syncNow()).ok, true)

        // Go "offline" on both: Device A writes an earlier tier-5 event; Device B writes a later tier-10 event on the SAME sourceKey.
        devA.service.recordEvent({
          localDate: '2026-12-07',
          summary: 'Draft submitted',
          sourceKey: 'thread:shared',
          rpTier: 5,
          feedbackLayer: 'action',
          createdAt: '2026-12-07T09:00:00.000Z',
        })
        devA.service.decideCandidates({ approvals: [sharedCand.id], decidedAt: '2026-12-07T09:05:00.000Z' })

        devB.service.logCheckin({ localDate: '2026-12-07', readings: { soul: 8.5 }, updatedAt: '2026-12-07T10:00:00.000Z' })
        devB.service.recordEvent({
          localDate: '2026-12-07',
          summary: 'Offer signed',
          sourceKey: 'thread:shared',
          rpTier: 10,
          feedbackLayer: 'outcome',
          createdAt: '2026-12-07T10:30:00.000Z',
        })
        // Device B ALSO tries to approve the same candidate offline (idempotent merge).
        devB.service.decideCandidates({ approvals: [sharedCand.id], decidedAt: '2026-12-07T10:35:00.000Z' })

        // B pushes first so B had seen T2 (10:30) BEFORE pulling A's T1 (09:00)!
        assert.equal((await devB.manager.syncNow()).ok, true)
        assert.equal((await devA.manager.syncNow()).ok, true)
        // B pulls A's earlier 09:00 op -> must detect out-of-order and rebuild B's ledger deterministically!
        const finalB = await devB.manager.syncNow()
        assert.equal(finalB.ok, true)
        assert.equal(finalB.rebuilt, true, 'out-of-order op triggers clean deterministic rebuild on Device B')

        // Both devices must converge on identical RP totals (10 net, NOT 15 or 5) and identical combined readings.
        assert.equal(devA.service.rpTotals('2026-12-07').allTime, 10)
        assert.equal(devB.service.rpTotals('2026-12-07').allTime, 10)

        const eventsA = devA.service.recentEvents({ limit: 10 }).map(e => e.rpDelta).sort((a, b) => a - b)
        const eventsB = devB.service.recentEvents({ limit: 10 }).map(e => e.rpDelta).sort((a, b) => a - b)
        assert.deepEqual(eventsA, [5, 5])
        assert.deepEqual(eventsB, [5, 5])

        assert.equal(devA.service.day('2026-12-07').readings.hp, 7)
        assert.equal(devA.service.day('2026-12-07').readings.soul, 8.5)
        assert.equal(devA.service.day('2026-12-07').readings.focus, null)
        assert.equal(devB.service.day('2026-12-07').readings.hp, 7)
        assert.equal(devB.service.day('2026-12-07').readings.soul, 8.5)
        assert.equal(devB.service.day('2026-12-07').readings.focus, null)

        assert.equal(devB.service.skillNode('shared-skill').level, 1)
      } finally {
        devA.close()
        devB.close()
      }
    })
  })

  it('bootstraps pre-existing local history when sync is enabled later, and rebuilds after ledger loss', async () => {
    await withSyncEnv(async (root) => {
      const remoteDir = join(root, 'remote.git')
      execFileSync('git', ['init', '--bare', remoteDir])

      const devA = createDevice(join(root, 'devA-data'), {
        enabled: false,
        remoteUrl: remoteDir,
        branch: 'main',
        repoDir: join(root, 'devA-repo'),
      })

      try {
        // History written BEFORE sync was ever turned on.
        devA.service.startSeason({ seasonCode: 'S06', name: 'Pre-sync Season', startDate: '2026-11-01', endDate: '2026-11-28' })
        devA.service.logCheckin({ localDate: '2026-11-20', readings: { hp: 6.5 } })
        devA.service.recordEvent({ localDate: '2026-11-20', summary: 'Old win', rpTier: 5 })

        // Now turn sync ON.
        devA.config.enabled = true
        const resA = await devA.manager.syncNow()
        assert.equal(resA.ok, true)

        const bootFile = join(root, 'devA-repo', 'ops', devA.service.deviceId(), '0000-bootstrap.jsonl')
        assert.ok(readFileSync(bootFile, 'utf8').includes('bootstrap_snapshot'))

        // Device B pulls pre-sync history, then suffers a ledger wipe and recovers cleanly.
        const devB = createDevice(join(root, 'devB-data'), {
          enabled: true,
          remoteUrl: remoteDir,
          branch: 'main',
          repoDir: join(root, 'devB-repo'),
        })
        try {
          devB.service.saveSettingsOverrides({ timezone: 'Europe/Paris' })
          assert.equal((await devB.manager.syncNow()).ok, true)
          assert.equal(devB.service.day('2026-11-20').readings.hp, 6.5)
          assert.equal(devB.service.rpTotals('2026-11-20').allTime, 5)

          // Simulate corrupted/wiped ledger rows on Device B, then rebuild.
          devB.service.clearLedgerTablesForRebuild()
          assert.equal(devB.service.dbStats().daysCount, 0)
          const rebuilt = await devB.manager.rebuildFromSync()
          assert.equal(rebuilt.ok, true)
          assert.equal(rebuilt.dbStats.daysCount, 1)
          assert.equal(rebuilt.dbStats.eventsCount, 1)
          assert.equal(devB.service.loadSettingsOverrides().timezone, 'Europe/Paris', 'local settings survive rebuild')
        } finally {
          devB.close()
        }
      } finally {
        devA.close()
      }
    })
  })

  it('degrades gracefully on unreachable remote and pushes queued ops once restored', async () => {
    await withSyncEnv(async (root) => {
      const realRemote = join(root, 'real-remote.git')
      execFileSync('git', ['init', '--bare', realRemote])
      const brokenRemote = join(root, 'missing-remote.git')

      const devA = createDevice(join(root, 'devA-data'), {
        enabled: true,
        remoteUrl: brokenRemote,
        branch: 'main',
        repoDir: join(root, 'devA-repo'),
      })

      try {
        devA.service.logCheckin({ localDate: '2026-12-07', readings: { mp: 7.5 } })
        assert.equal(devA.service.day('2026-12-07').readings.mp, 7.5, 'local ledger writes succeed even when remote is down')
        assert.equal(devA.manager.status().state, 'pending')

        const failed = await devA.manager.syncNow()
        assert.equal(failed.ok, false)
        assert.equal(failed.state, 'error')
        assert.ok(typeof failed.error === 'string' && failed.error.length > 0)

        // Restore valid remote and re-sync.
        devA.config.remoteUrl = realRemote
        const recovered = await devA.manager.syncNow()
        assert.equal(recovered.ok, true)
        assert.equal(recovered.state, 'synced')
        assert.equal(recovered.lastError, null)

        // Confirm queued op actually landed in the real remote.
        const heads = execFileSync('git', ['ls-remote', '--heads', realRemote], { encoding: 'utf8' })
        assert.ok(heads.includes('refs/heads/main'))
      } finally {
        devA.close()
      }
    })
  })
})

describe('v0.3: bridge endpoints and UI sync card/pills', () => {
  it('exposes /sync-status, /sync-now and /sync-rebuild and hot-validates gitSync', async () => {
    await withSyncEnv(async (root) => {
      const mod = await import('../index.js')
      const validated = mod.Config['~standard'].validate({
        dataDir: join(root, 'data'),
        timezone: 'Asia/Shanghai',
      })
      assert.equal(validated.issues, undefined)

      const routes = new Map()
      const disposers = []
      mod.apply({
        effect(fn) { const d = fn(); disposers.push(d); return () => d?.() },
        logger: { info() {} },
        tools: { register() { return () => {} } },
        systemPrompt: { section() { return () => {} } },
        webServer: { register(route) { routes.set(route.path, route.handler); return () => {} } },
      }, validated.value)

      const request = (method, path, payload) => new Promise((resolve, reject) => {
        const handler = routes.get('/earth-online/api')
        const chunks = payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))]
        const req = {
          method,
          url: path,
          headers: { 'content-type': 'application/json' },
          on() {},
          async *[Symbol.asyncIterator]() { for (const c of chunks) yield c },
        }
        const res = {
          statusCode: 0,
          writeHead(code) { this.statusCode = code },
          write() {},
          end(text) {
            try { resolve({ status: this.statusCode, body: JSON.parse(text) }) } catch (e) { reject(e) }
          },
        }
        Promise.resolve(handler(req, res)).catch(reject)
      })

      try {
        const st = await request('GET', '/earth-online/api/sync-status')
        assert.equal(st.status, 200)
        assert.equal(st.body.enabled, false)
        assert.equal(st.body.state, 'disabled')

        const rejected = await request('POST', '/earth-online/api/config', {
          gitSync: { enabled: true, remoteUrl: '', branch: 'main' },
        })
        assert.equal(rejected.status, 400)
        assert.equal(rejected.body.error, 'missing-sync-remote')

        const dash = await request('GET', '/earth-online/api/dashboard')
        assert.equal(dash.status, 200)
        assert.equal(dash.body.syncStatus.state, 'disabled')

        const rebuild = await request('POST', '/earth-online/api/sync-rebuild', {})
        assert.equal(rebuild.status, 200)
        assert.equal(rebuild.body.ok, true)
      } finally {
        for (const dispose of disposers.reverse()) {
          try { await dispose?.() } catch { /* torn down */ }
        }
      }
    })
  })

  it('renders the Git sync card in SettingsView and shows the CampPage pill only when enabled', async () => {
    const harness = createFakeReact()
    const syncCalls = []
    const config = {
      dataDir: '/home/user/.earth-online',
      dbPath: '/home/user/.earth-online/earth-online.db',
      timezone: 'Asia/Shanghai',
      schemaVersion: 3,
      markdownMirror: { enabled: false, exportDir: '/home/user/.earth-online/md', rollingSummaryDays: 5 },
      gitSync: { enabled: true, remoteUrl: 'https://github.com/user/sync.git', branch: 'main', repoDir: '/home/user/.earth-online/sync', gitPath: 'git', autoSyncIntervalMinutes: 5 },
      gitSyncStatus: { enabled: true, state: 'synced', deviceId: 'dev-1234abcd', lastSyncedAt: '2026-12-07T10:00:00.000Z', lastError: null },
      ui: { showSessionDrawerByDefault: true, enableChatQuickCheckin: true },
      customReminders: [],
      dbStats: { daysCount: 1, eventsCount: 2, skillsCount: 0, reviewsCount: 0, seasonsCount: 0 },
    }
    globalThis.fetch = async (url, init) => {
      const target = String(url)
      if (target.includes('sync-now')) {
        syncCalls.push(target)
        return { ok: true, status: 200, json: async () => ({ ok: true, appliedCount: 1 }) }
      }
      if (target.includes('config')) return { ok: true, status: 200, json: async () => config }
      return { ok: true, status: 200, json: async () => ({}) }
    }
    resetBridgeBase()

    const Settings = createSettingsView({
      React: harness.React,
      h: harness.React.createElement,
      t: makeTranslator(ZH),
      chinese: () => true,
      css: CAMP_CSS,
    })
    const settingsTree = await harness.drive(() => Settings({}), 16)
    const settingsNodes = flatten(harness.expandTree(settingsTree))
    const settingsText = textOf(settingsNodes)
    assert.ok(settingsText.includes('多端 Git 同步（可选）'))
    assert.ok(settingsText.includes('dev-1234abcd'))
    assert.ok(settingsText.includes('仅同步账本事实'))
    const syncBtn = settingsNodes.find(n => n.type === 'button' && Array.isArray(n.children) && n.children.includes('立即同步'))
    assert.ok(syncBtn, 'SettingsView has Sync now button')
    syncBtn.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(syncCalls.length, 1)

    // CampPage hides pill when disabled, shows pill when enabled.
    let campSyncEnabled = false
    globalThis.fetch = async (url) => {
      const target = String(url)
      if (target.includes('dashboard')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            brief: {
              localDate: '2026-12-07',
              weekCode: '2026-W50',
              timePosition: { day: null, total: null, inside: false },
              season: null,
              today: { localDate: '2026-12-07', readings: { hp: null, mp: null, soul: null, focus: null, will: null }, reportedCount: 0, wrapUpDone: false },
              rp: { week: 0, season: 0, allTime: 0 },
              baseline: null,
            },
            trend: [],
            events: [],
            skills: [],
            pendingCandidates: [],
            reviews: [],
            seasons: [],
            syncStatus: campSyncEnabled ? { enabled: true, state: 'pending', deviceId: 'dev-1' } : { enabled: false, state: 'disabled' },
          }),
        }
      }
      return { ok: true, status: 200, json: async () => ({}) }
    }
    resetBridgeBase()
    const h2 = createFakeReact()
    const CampDisabled = createCampPage({
      React: h2.React,
      h: h2.React.createElement,
      t: makeTranslator(ZH),
      chinese: () => true,
      css: CAMP_CSS,
    })
    const treeDisabled = await h2.drive(() => CampDisabled({}), 12)
    assert.equal(flatten(h2.expandTree(treeDisabled)).some(n => String(n.props?.className ?? '').includes('eo-syncpill')), false)

    campSyncEnabled = true
    const h3 = createFakeReact()
    const CampEnabled = createCampPage({
      React: h3.React,
      h: h3.React.createElement,
      t: makeTranslator(ZH),
      chinese: () => true,
      css: CAMP_CSS,
    })
    const treeEnabled = await h3.drive(() => CampEnabled({}), 12)
    const pill = flatten(h3.expandTree(treeEnabled)).find(n => String(n.props?.className ?? '').includes('eo-syncpill'))
    assert.ok(pill, 'CampPage shows sync pill when enabled')
    assert.equal(textOf([pill]), '待同步')
  })
})
