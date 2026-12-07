/**
 * Round-1 hardening tests: the defects found in review, each pinned so it
 * cannot come back.
 *
 * Every test runs against the real service over a real database file — the
 * silent-loss bug in particular only appears when a real UPDATE matches no row.
 */

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

import { BASELINE_ONLY, DomainError, matchReminders } from '../lib/domain.js'
import { openDatabase } from '../lib/store.js'
import { EarthOnlineService } from '../lib/service.js'
import { buildTools } from '../lib/tools.js'

/** Isolated data directory for this file. */
let dataDir
/** The service under test. */
let service

before(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'eo-round1-'))
  const db = openDatabase(dataDir)
  service = new EarthOnlineService(db, { timezone: 'Asia/Shanghai', customReminders: [] })
})

after(() => {
  rmSync(dataDir, { recursive: true, force: true })
})

/**
 * Seed one skill node directly, bypassing the approval wall.
 * @param {string} id - node id.
 * @param {number} level - starting level.
 * @param {string} [treeKey] - owning tree.
 */
function seedNode(id, level, treeKey = 'creation') {
  service.prepare(`INSERT OR REPLACE INTO skill_nodes
    (id, tree_key, node_name, level, confirmed_evidences_json, next_criteria, updated_at)
    VALUES (?, ?, ?, ?, '[]', NULL, ?)`).run(id, treeKey, id, level, new Date().toISOString())
}

describe('item 1: settling a day that was never checked in', () => {
  it('creates the row instead of silently losing the settlement', () => {
    // A pure rest day: no check-in happened, so no row exists yet.
    const date = '2026-04-01'
    assert.equal(service.day(date).phase, 'not_started')

    const receipt = service.settleDay({
      localDate: date,
      oneSentenceLog: 'rested all day, read a novel',
      healingNotes: 'long walk after lunch',
      drainingNotes: 'low-grade headache',
      bossNotes: 'kept checking the phone',
      wrapUpDone: true,
    })

    assert.equal(receipt.settled.phase, 'settled')
    assert.equal(receipt.settled.oneSentenceLog, 'rested all day, read a novel')
    assert.equal(receipt.settled.healingNotes, 'long walk after lunch')
    assert.equal(receipt.settled.drainingNotes, 'low-grade headache')
    assert.equal(receipt.settled.bossNotes, 'kept checking the phone')
    assert.equal(receipt.settled.wrapUpDone, true)
  })

  it('leaves every reading null on a day that never reported one', () => {
    const day = service.day('2026-04-01')
    assert.deepEqual(day.readings, { hp: null, mp: null, soul: null, focus: null, will: null })
    assert.equal(day.reportedCount, 0)
    // The row exists but must never have been repaired into zeros.
    const raw = service.prepare('SELECT hp, mp, soul, focus, will FROM daily_records WHERE local_date = ?').get('2026-04-01')
    for (const value of Object.values(raw)) assert.equal(value, null)
  })

  it('fills the season code and week code when it creates the row', () => {
    service.startSeason({ seasonCode: 'T-R1', name: 'Round one', startDate: '2026-04-01', endDate: '2026-05-01' })
    service.settleDay({ localDate: '2026-04-02', oneSentenceLog: 'quiet day' })
    const day = service.day('2026-04-02')
    assert.equal(day.seasonCode, 'T-R1')
    assert.equal(day.weekCode, day.weekCode)
    assert.match(day.weekCode, /^\d{4}-W\d{2}$/)
  })

  it('keeps an existing day\'s readings and plan when it settles', () => {
    const date = '2026-04-03'
    service.logCheckin({
      localDate: date,
      readings: { hp: 6, mp: 7.5 },
      energyMode: 'low',
      lifeMode: 'recovery',
      todayPlan: 'only the one report',
      wrapUpCondition: 'finish the report then stop',
    })
    const receipt = service.settleDay({ localDate: date, oneSentenceLog: 'shipped it' })
    assert.equal(receipt.settled.readings.hp, 6)
    assert.equal(receipt.settled.readings.mp, 7.5)
    assert.equal(receipt.settled.readings.soul, null)
    assert.equal(receipt.settled.energyMode, 'low')
    assert.equal(receipt.settled.lifeMode, 'recovery')
    assert.equal(receipt.settled.todayPlan, 'only the one report')
    assert.equal(receipt.settled.wrapUpCondition, 'finish the report then stop')
    assert.equal(receipt.settled.phase, 'settled')
  })

  it('keeps a previously settled note when a later settlement omits it', () => {
    const date = '2026-04-04'
    service.settleDay({ localDate: date, oneSentenceLog: 'first note' })
    const again = service.settleDay({ localDate: date, healingNotes: 'a nap' })
    assert.equal(again.settled.oneSentenceLog, 'first note')
    assert.equal(again.settled.healingNotes, 'a nap')
  })

  it('orders recent events by day before insert time', () => {
    // Record today's event first, then a backdated one: the backdated entry must
    // not float above today's just because it was written last.
    service.recordEvent({ localDate: '2026-04-10', summary: 'today thing' })
    service.recordEvent({ localDate: '2026-04-09', summary: 'yesterday thing' })
    const recent = service.recentEvents({ limit: 2 })
    assert.equal(recent[0].summary, 'today thing')
    assert.equal(recent[1].summary, 'yesterday thing')
  })
})

describe('item 2: skill node management behind the approval wall', () => {
  it('creates a node at baseline when no level is given', () => {
    const created = service.upsertSkillNode({ id: 'node-new', treeKey: 'cognition', nodeName: 'Read papers' })
    assert.equal(created.created, true)
    assert.equal(created.node.level, BASELINE_ONLY)
    assert.equal(created.node.treeKey, 'cognition')
    assert.equal(created.node.nodeName, 'Read papers')
  })

  it('allows a new node to start at Lv0 but not above', () => {
    const zero = service.upsertSkillNode({ id: 'node-zero', treeKey: 'survival', nodeName: 'Cook weekly', level: 0 })
    assert.equal(zero.node.level, 0)
    assert.throws(() => service.upsertSkillNode({ id: 'node-high', treeKey: 'survival', nodeName: 'x', level: 2 }), (error) => {
      assert.equal(error.code, 'approval-wall')
      return true
    })
  })

  it('rejects a tree key outside the six trees', () => {
    assert.throws(() => service.upsertSkillNode({ id: 'node-bad-tree', treeKey: 'made-up', nodeName: 'x' }), /treeKey must be one of/)
  })

  it('rejects a missing node name on create', () => {
    assert.throws(() => service.upsertSkillNode({ id: 'node-no-name', treeKey: 'inner' }), /needs a nodeName/)
  })

  it('refuses to raise an existing level directly', () => {
    seedNode('node-existing', 1)
    assert.throws(
      () => service.upsertSkillNode({ id: 'node-existing', level: 2 }),
      (error) => {
        assert.equal(error.code, 'approval-wall')
        assert.match(error.message, /confirm/i)
        return true
      },
    )
    // The level must be untouched after the refusal.
    assert.equal(service.skillNode('node-existing').level, 1)
  })

  it('allows editing the name and criteria without touching the level', () => {
    seedNode('node-edit', 2, 'resource')
    const updated = service.upsertSkillNode({
      id: 'node-edit',
      nodeName: 'Renamed node',
      nextCriteria: 'two independent runs',
      level: 2,
    })
    assert.equal(updated.created, false)
    assert.equal(updated.node.nodeName, 'Renamed node')
    assert.equal(updated.node.nextCriteria, 'two independent runs')
    assert.equal(updated.node.level, 2)
  })

  it('refuses to move an existing node to another tree', () => {
    seedNode('node-tree', 0, 'creation')
    assert.throws(() => service.upsertSkillNode({ id: 'node-tree', treeKey: 'inner' }), /already belongs to tree/)
  })

  it('shows readable node names on pending candidates', () => {
    seedNode('node-readable', 0, 'connection')
    service.upsertSkillNode({ id: 'node-readable', nodeName: 'Run a retro with a peer' })
    const candidate = service.createUpgradeCandidate({
      nodeId: 'node-readable',
      proposedLevel: 1,
      evidenceSummary: 'ran two retros, notes shared',
    })
    const pending = service.pendingCandidates().find(entry => entry.id === candidate.id)
    assert.equal(pending.nodeName, 'Run a retro with a peer')
    assert.equal(pending.treeKey, 'connection')
    assert.equal(pending.currentLevel, 0)
  })

  it('appends the confirmed evidence when a candidate is approved', () => {
    seedNode('node-evidence', 0, 'creation')
    const candidate = service.createUpgradeCandidate({
      nodeId: 'node-evidence',
      proposedLevel: 1,
      evidenceSummary: 'shipped the tool and two peers used it',
    })
    service.decideCandidates({ approvals: [candidate.id] })

    const node = service.skillNode('node-evidence')
    assert.equal(node.level, 1)
    assert.equal(node.confirmedEvidences.length, 1)
    assert.equal(node.confirmedEvidences[0].evidence, 'shipped the tool and two peers used it')
    assert.equal(node.confirmedEvidences[0].level, 1)
    assert.equal(node.confirmedEvidences[0].candidateId, candidate.id)
  })

  it('rolls the whole decision back when one candidate is invalid', () => {
    seedNode('node-rollback', 0, 'inner')
    const good = service.createUpgradeCandidate({ nodeId: 'node-rollback', proposedLevel: 1, evidenceSummary: 'real evidence' })
    assert.throws(() => service.decideCandidates({ approvals: [good.id, 'no-such-candidate'] }), /no pending candidate/)
    // Neither the candidate nor the level may have moved.
    assert.equal(service.skillNode('node-rollback').level, 0)
    assert.equal(service.skillNode('node-rollback').confirmedEvidences.length, 0)
    assert.equal(service.pendingCandidates().some(entry => entry.id === good.id), true)
  })
})

describe('item 3: mutations notify the panel, reads never do', () => {
  /**
   * Collect the mutation notices raised while running one tool.
   * @param {string} name - tool name.
   * @param {Record<string, unknown>} args - tool arguments.
   * @returns {Promise<{ notices: object[], value: unknown }>} what happened.
   */
  async function runTool(name, args) {
    const notices = []
    const tools = buildTools(service, { onMutate: meta => notices.push(meta) })
    const tool = tools.find(entry => entry.name === name)
    assert.ok(tool, `tool ${name} is registered`)
    const value = await tool.execute(args)
    return { notices, value }
  }

  it('notifies for all six writing tools', async () => {
    seedNode('node-notify', 0, 'creation')

    const checkin = await runTool('eo_log_checkin', { localDate: '2026-04-20', readings: { hp: 5 } })
    assert.equal(checkin.notices.length, 1)
    assert.equal(checkin.notices[0].reason, 'checkin')

    const event = await runTool('eo_record_event', { localDate: '2026-04-20', summary: 'a thing', rpTier: 1 })
    assert.equal(event.notices.length, 1)
    assert.equal(event.notices[0].reason, 'event')

    const settle = await runTool('eo_settle_day', { localDate: '2026-04-20', oneSentenceLog: 'done' })
    assert.equal(settle.notices.length, 1)
    assert.equal(settle.notices[0].reason, 'settle')

    const node = await runTool('eo_upsert_skill_node', { id: 'node-notify-2', treeKey: 'cognition', nodeName: 'Notify node' })
    assert.equal(node.notices.length, 1)
    assert.equal(node.notices[0].reason, 'skill-node')

    const review = await runTool('eo_confirm_weekly_review', {
      weekCode: '2026-W17',
      verbatimTakeaways: ['my own words'],
    })
    assert.equal(review.notices.length, 1)
    assert.equal(review.notices[0].reason, 'weekly-review')

    const season = await runTool('eo_manage_season', {
      action: 'start',
      seasonCode: 'T-NOTIFY',
      name: 'Notify season',
      startDate: '2026-04-20',
      endDate: '2026-05-20',
    })
    assert.equal(season.notices.length, 1)
    assert.equal(season.notices[0].reason, 'season')
  })

  it('never notifies for a read-only tool', async () => {
    for (const [name, args] of [
      ['eo_get_startup_brief', {}],
      ['eo_get_weekly_review_draft', {}],
      ['eo_lost_mode', {}],
    ]) {
      const { notices } = await runTool(name, args)
      assert.deepEqual(notices, [], `${name} must not notify`)
    }
  })

  it('does not notify when a writing tool is refused', async () => {
    seedNode('node-refused', 1, 'creation')
    const notices = []
    const tools = buildTools(service, { onMutate: meta => notices.push(meta) })
    const tool = tools.find(entry => entry.name === 'eo_upsert_skill_node')
    await assert.rejects(() => tool.execute({ id: 'node-refused', level: 2 }))
    assert.deepEqual(notices, [])
  })

  it('exposes seasons with their main lines and own RP total', () => {
    const seasons = service.listSeasons()
    const season = seasons.find(entry => entry.seasonCode === 'T-R1')
    assert.ok(season)
    assert.ok(Array.isArray(season.mainLines))
    assert.equal(typeof season.rp, 'number')
  })
})

describe('item 4: reminder windows', () => {
  // 2026-04-20 is a Monday. Shanghai is UTC+8, so 09:30Z is 17:30 local.
  const mondayEvening = new Date('2026-04-20T09:30:00Z')
  const weekday = [{ days: [1, 2, 3, 4, 5], startHour: 17, endHour: 19, text: 'stretch and drink water' }]

  it('matches inside the configured day and hour window', () => {
    assert.deepEqual(matchReminders(weekday, mondayEvening, 'Asia/Shanghai'), ['stretch and drink water'])
  })

  it('does not match outside the hour window', () => {
    assert.deepEqual(matchReminders(weekday, new Date('2026-04-20T08:30:00Z'), 'Asia/Shanghai'), [])
  })

  it('does not match on a weekday outside the configured days', () => {
    // Same local hour, but Sunday 2026-04-19 17:30 local.
    assert.deepEqual(matchReminders(weekday, new Date('2026-04-19T09:30:00Z'), 'Asia/Shanghai'), [])
  })

  it('treats both window ends as inclusive', () => {
    const atStart = new Date('2026-04-20T09:05:00Z') // 17:05 local
    const atEnd = new Date('2026-04-20T11:05:00Z') // 19:05 local
    assert.equal(matchReminders(weekday, atStart, 'Asia/Shanghai').length, 1)
    assert.equal(matchReminders(weekday, atEnd, 'Asia/Shanghai').length, 1)
  })

  it('evaluates the window in the configured zone, not UTC', () => {
    // 2026-04-20T21:30Z is already Tuesday 05:30 in Shanghai: day and hour both change.
    assert.deepEqual(matchReminders(weekday, new Date('2026-04-20T21:30:00Z'), 'Asia/Shanghai'), [])
    // The same instant is Monday 17:30 in UTC, so a UTC-configured reminder fires.
    const utcReminder = [{ days: [1], startHour: 17, endHour: 19, text: 'utc reminder' }]
    assert.deepEqual(matchReminders(utcReminder, new Date('2026-04-20T17:30:00Z'), 'UTC'), ['utc reminder'])
  })

  it('returns nothing for an empty or malformed configuration', () => {
    assert.deepEqual(matchReminders([], mondayEvening, 'Asia/Shanghai'), [])
    assert.deepEqual(matchReminders(undefined, mondayEvening, 'Asia/Shanghai'), [])
    assert.deepEqual(matchReminders([{ days: [1], startHour: 17, endHour: 19 }], mondayEvening, 'Asia/Shanghai'), [])
  })

  it('reaches the brief and the settlement when configured', () => {
    const configured = new EarthOnlineService(service.db, {
      timezone: 'Asia/Shanghai',
      customReminders: [{ days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 23, text: 'standing nudge' }],
    })
    assert.deepEqual(configured.activeReminders(), ['standing nudge'])
    assert.deepEqual(configured.startupBrief().activeReminders, ['standing nudge'])
    assert.deepEqual(configured.settleDay({ localDate: '2026-04-21' }).activeReminders, ['standing nudge'])
    // An unconfigured service reports none.
    assert.deepEqual(service.activeReminders(), [])
  })
})

describe('item 5: neighbouring guarantees still hold', () => {
  it('still refuses a zero reading', () => {
    assert.throws(() => service.logCheckin({ readings: { hp: 0 } }), (error) => {
      assert.equal(error.code, 'zero-reading')
      return true
    })
  })

  it('still marks a DomainError with its own name', () => {
    assert.equal(new DomainError('x', 'y').name, 'DomainError')
  })
})
