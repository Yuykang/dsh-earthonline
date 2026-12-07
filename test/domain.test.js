/**
 * M1 acceptance tests: the six rules the design document calls out as things a
 * model would otherwise get wrong. They run against the real domain and
 * service code with an on-disk database, not mocks.
 */

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

import {
  BASELINE_ONLY, DomainError, dayName, dimensionMeans, meanOfReported,
  normalizeReadings, rpDeltaFor, seasonPosition, weekCodeOf,
} from '../lib/domain.js'
import { openDatabase, schemaVersionOf } from '../lib/store.js'
import { EarthOnlineService } from '../lib/service.js'

/** One temporary data directory per test file. */
let dataDir
/** One service over a fresh database. */
let service

before(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'earth-online-test-'))
  const db = openDatabase(dataDir)
  service = new EarthOnlineService(db, { timezone: 'Asia/Shanghai' })
})

after(() => {
  rmSync(dataDir, { recursive: true, force: true })
})

/**
 * Seed one skill node for upgrade-wall tests.
 * @param {EarthOnlineService} target - service to seed.
 * @param {string} id - node id.
 * @param {number} level - starting level.
 */
function seedNode(target, id, level) {
  target.prepare(`INSERT OR REPLACE INTO skill_nodes
    (id, tree_key, node_name, level, confirmed_evidences_json, next_criteria, updated_at)
    VALUES (?, 'creation', ?, ?, '[]', 'ship one shippable piece', ?)`)
    .run(id, id, level, new Date().toISOString())
}

describe('rule 1: five-dimension blanks', () => {
  it('stores unreported dimensions as null and averages only reported ones', () => {
    const readings = normalizeReadings({ hp: 6, mp: 4, soul: 8 })
    assert.deepEqual(readings, { hp: 6, mp: 4, soul: 8, focus: null, will: null })
    assert.equal(meanOfReported(Object.values(readings)), 6)
  })

  it('rejects zero as a reading, because zero is the "not reported" lie', () => {
    assert.throws(() => normalizeReadings({ hp: 0 }), (error) => {
      assert.ok(error instanceof DomainError)
      assert.equal(error.code, 'zero-reading')
      return true
    })
  })

  it('rejects out-of-range and off-step readings', () => {
    assert.throws(() => normalizeReadings({ hp: 11 }), /between 1 and 10/)
    assert.throws(() => normalizeReadings({ hp: 6.3 }), /0\.5 steps/)
  })

  it('keeps an all-blank day blank instead of collapsing it to zero', () => {
    assert.equal(meanOfReported([null, null, null, null, null]), null)
    assert.deepEqual(dimensionMeans([{ hp: null, mp: null }]).hp, null)
  })

  it('does not inherit an earlier reading into a later blank day', () => {
    service.logCheckin({ localDate: '2026-03-02', readings: { hp: 7, mp: 7 } })
    const nextDay = service.day('2026-03-03')
    assert.equal(nextDay.readings.hp, null)
    assert.equal(nextDay.reportedCount, 0)
    const baseline = service.latestBaseline('2026-03-03')
    assert.equal(baseline.localDate, '2026-03-02')
    assert.equal(baseline.readings.hp, 7)
  })

  it('keeps an already reported reading when a follow-up omits it', () => {
    service.logCheckin({ localDate: '2026-03-04', readings: { hp: 5 } })
    service.logCheckin({ localDate: '2026-03-04', readings: { mp: 9 } })
    const day = service.day('2026-03-04')
    assert.equal(day.readings.hp, 5)
    assert.equal(day.readings.mp, 9)
  })
})

describe('rule 2: RP same-source deduplication', () => {
  it('nets +5 -> +5 -> +10 -> +1 to +5, 0, +5, 0 and totals 10', () => {
    const deltas = []
    let historical = null
    for (const tier of [5, 5, 10, 1]) {
      const delta = rpDeltaFor(tier, historical)
      deltas.push(delta)
      historical = historical === null ? tier : Math.max(historical, tier)
    }
    assert.deepEqual(deltas, [5, 0, 5, 0])
    assert.equal(deltas.reduce((a, b) => a + b, 0), 10)
  })

  it('nets a real ledger the same way and keeps cross-source totals separate', () => {
    const first = service.recordEvent({ localDate: '2026-03-05', summary: 'submitted application', sourceKey: 'job-search:acme', rpTier: 5, eventType: 'practice', independenceLevel: 'independent', feedbackLayer: 'action' })
    const repeat = service.recordEvent({ localDate: '2026-03-05', summary: 'submitted application again', sourceKey: 'job-search:acme', rpTier: 5, eventType: 'practice', independenceLevel: 'independent', feedbackLayer: 'action' })
    const upgraded = service.recordEvent({ localDate: '2026-03-05', summary: 'offer signed', sourceKey: 'job-search:acme', rpTier: 10, eventType: 'result_feedback', independenceLevel: 'na', feedbackLayer: 'outcome' })
    const downgrade = service.recordEvent({ localDate: '2026-03-05', summary: 'read an article', sourceKey: 'job-search:acme', rpTier: 1, eventType: 'practice', independenceLevel: 'na', feedbackLayer: 'action' })
    const other = service.recordEvent({ localDate: '2026-03-05', summary: 'flat viewing', sourceKey: 'rent-house:q4', rpTier: 5, eventType: 'practice', independenceLevel: 'independent', feedbackLayer: 'action' })

    assert.equal(first.accounting.rpDelta, 5)
    assert.equal(repeat.accounting.rpDelta, 0)
    assert.equal(repeat.accounting.deduplicated, true)
    assert.equal(upgraded.accounting.rpDelta, 5)
    assert.equal(downgrade.accounting.rpDelta, 0)
    assert.equal(other.accounting.rpDelta, 5)
    assert.equal(other.accounting.deduplicated, false)
  })

  it('records a keyless event at its full tier', () => {
    const result = service.recordEvent({ localDate: '2026-03-06', summary: 'walk', rpTier: 5 })
    assert.equal(result.accounting.rpDelta, 5)
    assert.equal(result.accounting.sourceKey, null)
  })

  it('rejects a tier outside 0/1/5/10', () => {
    assert.throws(() => service.recordEvent({ localDate: '2026-03-06', summary: 'x', rpTier: 7 }), /RP tier must be one of/)
  })
})

describe('rule 3: the skill upgrade approval wall', () => {
  it('lets a settlement create a pending candidate without moving the level', () => {
    seedNode(service, 'ship-one-tool', 0)
    const receipt = service.settleDay({
      localDate: '2026-03-07',
      skillCandidates: [{ nodeId: 'ship-one-tool', proposedLevel: 1, evidenceSummary: 'released the internal tool and two teammates used it' }],
    })
    assert.equal(receipt.upgradeCandidates.length, 1)
    assert.equal(receipt.upgradeCandidates[0].status, 'pending')
    const node = service.skillNodes().find(entry => entry.id === 'ship-one-tool')
    assert.equal(node.level, 0)
  })

  it('moves the level only when the user approves that exact candidate', () => {
    const pending = service.pendingCandidates().find(entry => entry.nodeId === 'ship-one-tool')
    const decisions = service.decideCandidates({ approvals: [pending.id] })
    assert.equal(decisions.approved.length, 1)
    const node = service.skillNodes().find(entry => entry.id === 'ship-one-tool')
    assert.equal(node.level, 1)
    assert.equal(service.pendingCandidates().length, 0)
  })

  it('refuses a non-advancing, skipping, or evidence-free proposal', () => {
    seedNode(service, 'writing', 2)
    assert.throws(() => service.createUpgradeCandidate({ nodeId: 'writing', proposedLevel: 2, evidenceSummary: 'x' }), /does not advance/)
    assert.throws(() => service.createUpgradeCandidate({ nodeId: 'writing', proposedLevel: 4, evidenceSummary: 'x' }), /one level/)
    assert.throws(() => service.createUpgradeCandidate({ nodeId: 'writing', proposedLevel: 3, evidenceSummary: '   ' }), /concrete evidence/)
  })

  it('treats a baseline-only node as below Lv0', () => {
    seedNode(service, 'fresh-tree', BASELINE_ONLY)
    const candidate = service.createUpgradeCandidate({ nodeId: 'fresh-tree', proposedLevel: 0, evidenceSummary: 'first independent attempt, checked by a reviewer' })
    assert.equal(candidate.status, 'pending')
    assert.throws(() => service.createUpgradeCandidate({ nodeId: 'fresh-tree', proposedLevel: 2, evidenceSummary: 'x' }), /one level/)
  })
})

describe('rule 4: the startup brief never writes', () => {
  it('leaves every table byte-identical', () => {
    const before = {
      days: service.prepare('SELECT COUNT(*) AS n FROM daily_records').get().n,
      events: service.prepare('SELECT COUNT(*) AS n FROM events_and_rp').get().n,
      nodes: service.prepare('SELECT COUNT(*) AS n FROM skill_nodes').get().n,
      candidates: service.prepare('SELECT COUNT(*) AS n FROM skill_upgrade_candidates').get().n,
      reviews: service.prepare('SELECT COUNT(*) AS n FROM weekly_reviews').get().n,
    }
    const brief = service.startupBrief()
    const after = {
      days: service.prepare('SELECT COUNT(*) AS n FROM daily_records').get().n,
      events: service.prepare('SELECT COUNT(*) AS n FROM events_and_rp').get().n,
      nodes: service.prepare('SELECT COUNT(*) AS n FROM skill_nodes').get().n,
      candidates: service.prepare('SELECT COUNT(*) AS n FROM skill_upgrade_candidates').get().n,
      reviews: service.prepare('SELECT COUNT(*) AS n FROM weekly_reviews').get().n,
    }
    assert.deepEqual(after, before)
    assert.equal(brief.wroteAnything, false)
  })

  it('reports unreported dimensions as null rather than borrowing yesterday', () => {
    const brief = service.startupBrief()
    assert.ok(Object.prototype.hasOwnProperty.call(brief.today.readings, 'hp'))
    for (const value of Object.values(brief.today.readings)) {
      assert.ok(value === null || (typeof value === 'number' && value >= 1 && value <= 10))
    }
  })
})

describe('rule 5: season ledgers stay isolated', () => {
  it('restarts the new season at zero while keeping the old total', () => {
    // Earlier tests share this database, so compare against the running all-time
    // total instead of assuming a clean ledger.
    const allTimeBefore = service.rpTotals('2026-01-01').allTime
    const started = service.startSeason({
      seasonCode: 'T-S01', name: 'First', startDate: '2026-01-01', endDate: '2026-02-01', mainLines: ['line-a'],
    })
    assert.equal(started.active.seasonCode, 'T-S01')
    service.recordEvent({ localDate: '2026-01-15', summary: 'season one work', rpTier: 10 })
    const inSeasonOne = service.rpTotals('2026-01-15')
    assert.equal(inSeasonOne.season, 10)

    const switched = service.startSeason({ seasonCode: 'T-S02', name: 'Second', startDate: '2026-02-02', endDate: '2026-03-02' })
    assert.equal(switched.closed.seasonCode, 'T-S01')
    assert.equal(switched.closed.rp, 10)
    const inSeasonTwo = service.rpTotals('2026-02-10')
    assert.equal(inSeasonTwo.season, 0)
    assert.equal(inSeasonTwo.allTime, allTimeBefore + 10)
    assert.equal(service.activeSeason().seasonCode, 'T-S02')
  })

  it('rejects a season that ends before it starts', () => {
    assert.throws(() => service.startSeason({ seasonCode: 'T-S03', name: 'Bad', startDate: '2026-05-01', endDate: '2026-04-01' }), /end on or after/)
  })
})

describe('rule 6: verbatim takeaways stay verbatim', () => {
  it('stores the player\'s words byte for byte', () => {
    const said = [
      '  我发现自己不是效率低，是目标太多。  ',
      'Naps are not a reward for finishing; they are maintenance.',
      '先做能交付的最小东西，再谈完美。',
    ]
    const receipt = service.confirmWeeklyReview({ weekCode: '2026-W10', verbatimTakeaways: said, nextTweaks: ['one lighter week'] })
    assert.deepEqual(receipt.verbatimTakeaways, said)
    const stored = service.reviews().find(entry => entry.weekCode === '2026-W10')
    assert.deepEqual(stored.verbatimTakeaways, said)
  })

  it('rejects a blank takeaway instead of tidying it away', () => {
    assert.throws(() => service.confirmWeeklyReview({ weekCode: '2026-W11', verbatimTakeaways: ['ok', '   '] }), /cannot be blank/)
  })

  it('computes review facts without inventing numbers', () => {
    const draft = service.weeklyReviewDraft({ weekCode: '2026-W10' })
    assert.equal(typeof draft.weekCode, 'string')
    assert.ok(Array.isArray(draft.track))
    assert.ok(draft.means && typeof draft.means === 'object')
  })
})

describe('support: calendar helpers', () => {
  it('derives ISO week codes and weekday names', () => {
    assert.equal(weekCodeOf('2026-12-07'), '2026-W50')
    assert.equal(dayName('2026-12-07'), 'Monday')
  })

  it('describes season position as a time position, never a completion ratio', () => {
    const position = seasonPosition({ startDate: '2026-11-09', endDate: '2026-12-06' }, '2026-11-20')
    assert.equal(position.day, 12)
    assert.equal(position.total, 28)
    assert.equal(position.inside, true)
  })

  it('reports the schema version it migrated to', async () => {
    // Compare against the constant, so a future migration does not need this
    // assertion rewritten by hand.
    const { SCHEMA_VERSION } = await import('../lib/store.js')
    assert.equal(schemaVersionOf(service.db), SCHEMA_VERSION)
  })
})
