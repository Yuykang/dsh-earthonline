/**
 * Final-round tests: the v2 settings migration, its persistence across
 * connections, week-exact mirror archiving, and the settings page.
 */

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { openDatabase, schemaVersionOf, SCHEMA_VERSION } from '../lib/store.js'
import { EarthOnlineService } from '../lib/service.js'
import { renderMirror } from '../lib/export.js'

/**
 * Run one body against a temporary data directory.
 * @param {(dir: string) => Promise<void> | void} body - the work.
 * @returns {Promise<void>} resolves when the directory is cleaned up.
 */
async function withDataDir(body) {
  const dir = mkdtempSync(join(tmpdir(), 'eo-r6-'))
  try {
    await body(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('round 6: schema v2 settings', () => {
  it('reports version 2 and creates the settings table', async () => {
    await withDataDir(async (dir) => {
      const db = openDatabase(dir)
      try {
        assert.ok(SCHEMA_VERSION >= 2)
        assert.equal(schemaVersionOf(db), SCHEMA_VERSION)
        const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'plugin_settings'").get()
        assert.equal(table?.name, 'plugin_settings')
      } finally {
        db.close()
      }
    })
  })

  it('upgrades an existing v1 database without losing rows', async () => {
    await withDataDir(async (dir) => {
      // Build a v1-shaped database by hand: schema v2 minus the settings table.
      const db = openDatabase(dir)
      db.exec('DROP TABLE plugin_settings')
      db.prepare("UPDATE schema_meta SET value = '1' WHERE key = 'version'").run()
      db.prepare(`INSERT INTO daily_records (local_date, week_code, phase, updated_at)
        VALUES ('2026-05-01', '2026-W18', 'started', '2026-05-01T00:00:00.000Z')`).run()
      assert.equal(schemaVersionOf(db), 1)
      db.close()

      // Reopening runs the pending migration only.
      const reopened = openDatabase(dir)
      try {
        assert.equal(schemaVersionOf(reopened), SCHEMA_VERSION)
        const kept = reopened.prepare('SELECT phase FROM daily_records WHERE local_date = ?').get('2026-05-01')
        assert.equal(kept?.phase, 'started', 'existing rows survive the upgrade')
        const table = reopened.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'plugin_settings'").get()
        assert.equal(table?.name, 'plugin_settings')
      } finally {
        reopened.close()
      }
    })
  })

  it('keeps saved settings readable from a brand-new connection', async () => {
    await withDataDir(async (dir) => {
      const first = openDatabase(dir)
      const service = new EarthOnlineService(first, { timezone: 'Asia/Shanghai' })
      service.saveSettingsOverrides({
        timezone: 'Europe/Berlin',
        markdownMirror: { enabled: true, exportDir: '/tmp/mirror', rollingSummaryDays: 9 },
        customReminders: [{ days: [1, 3], startHour: 8, endHour: 10, text: 'stretch and drink water' }],
      })
      first.close()

      const second = openDatabase(dir)
      const reopened = new EarthOnlineService(second, { timezone: 'Asia/Shanghai' })
      try {
        const saved = reopened.loadSettingsOverrides()
        assert.equal(saved.timezone, 'Europe/Berlin')
        assert.equal(saved.markdownMirror.enabled, true)
        assert.equal(saved.markdownMirror.rollingSummaryDays, 9)
        assert.equal(saved.customReminders.length, 1)
        assert.equal(saved.customReminders[0].text, 'stretch and drink water')
        assert.deepEqual(saved.customReminders[0].days, [1, 3])
      } finally {
        second.close()
      }
    })
  })

  it('merges a patch instead of replacing the stored settings', async () => {
    await withDataDir(async (dir) => {
      const db = openDatabase(dir)
      const service = new EarthOnlineService(db, { timezone: 'Asia/Shanghai' })
      try {
        service.saveSettingsOverrides({ timezone: 'Europe/Berlin' })
        service.saveSettingsOverrides({ ui: { enableChatQuickCheckin: false } })
        const saved = service.loadSettingsOverrides()
        assert.equal(saved.timezone, 'Europe/Berlin', 'the earlier key survives')
        assert.equal(saved.ui.enableChatQuickCheckin, false)
      } finally {
        db.close()
      }
    })
  })

  it('counts every table for the settings summary', async () => {
    await withDataDir(async (dir) => {
      const db = openDatabase(dir)
      const service = new EarthOnlineService(db, { timezone: 'Asia/Shanghai' })
      try {
        service.logCheckin({ localDate: '2026-12-07', readings: { hp: 6 } })
        service.recordEvent({ localDate: '2026-12-07', summary: 'a thing', rpTier: 5 })
        service.upsertSkillNode({ id: 'n1', treeKey: 'creation', nodeName: 'Ship one thing' })
        service.startSeason({ seasonCode: 'S01', name: 'One', startDate: '2026-12-01', endDate: '2026-12-31' })
        service.confirmWeeklyReview({ weekCode: '2026-W50', verbatimTakeaways: ['my own words'] })
        const stats = service.dbStats()
        assert.equal(stats.daysCount, 1)
        assert.equal(stats.eventsCount, 1)
        assert.equal(stats.skillsCount, 1)
        assert.equal(stats.seasonsCount, 1)
        assert.equal(stats.reviewsCount, 1)
      } finally {
        db.close()
      }
    })
  })
})

describe('round 6: the weekly mirror archives exactly one week', () => {
  it('holds this week and excludes the previous week', async () => {
    await withDataDir(async (dir) => {
      const db = openDatabase(dir)
      const service = new EarthOnlineService(db, { timezone: 'Asia/Shanghai' })
      try {
        service.logCheckin({ localDate: '2026-12-07', readings: { hp: 6 }, oneSentenceLog: 'this week note' })
        service.recordEvent({ localDate: '2026-12-07', summary: 'this week event', rpTier: 5 })
        // The previous ISO week: one day before this week's Monday.
        service.logCheckin({ localDate: '2026-12-06', readings: { hp: 9 }, oneSentenceLog: 'last week note' })
        service.recordEvent({ localDate: '2026-12-06', summary: 'last week event', rpTier: 10 })

        const mirror = renderMirror(service, { rollingDays: 5 })
        assert.equal(mirror.weeklyPath, '2026-W50-weekly-log.md')
        assert.ok(mirror.weekly.includes('this week event'), 'this week is archived')
        assert.ok(mirror.weekly.includes('this week note'))
        assert.ok(!mirror.weekly.includes('last week event'), 'the previous week is excluded')
        assert.ok(!mirror.weekly.includes('last week note'))
        assert.ok(!mirror.weekly.includes('2026-12-06'), 'no previous-week date leaks in')
      } finally {
        db.close()
      }
    })
  })

  it('names the file after the target week even when that week is empty', async () => {
    await withDataDir(async (dir) => {
      const db = openDatabase(dir)
      const service = new EarthOnlineService(db, { timezone: 'Asia/Shanghai' })
      try {
        const mirror = renderMirror(service, { rollingDays: 3 })
        assert.match(mirror.weeklyPath, /^\d{4}-W\d{2}-weekly-log\.md$/)
        assert.equal(mirror.weekly.includes('本周还没有记录'), true)
      } finally {
        db.close()
      }
    })
  })
})
