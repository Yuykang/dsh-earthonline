/**
 * Durable storage for EarthOnline: one SQLite file under the configured data
 * directory, with a versioned migration and a schema that enforces the
 * rules the domain also enforces at the wire.
 *
 * SQLite is the only hard source of truth. The optional Markdown mirror is a
 * derived export, so a lost mirror costs nothing and a lost database is the
 * only real data loss.
 */

import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

/** Current schema version; bump together with a new entry in {@link MIGRATIONS}. */
export const SCHEMA_VERSION = 3

/**
 * Every migration, applied in order inside one transaction.
 * Each entry upgrades the database from `version - 1` to `version`.
 * @type {Array<{ version: number, statements: string[] }>}
 */
const MIGRATIONS = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS player_profile (
        id TEXT PRIMARY KEY,
        timezone TEXT NOT NULL,
        active_season_code TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS seasons (
        season_code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        theme TEXT,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        main_lines_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'closed')),
        closed_summary TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS daily_records (
        local_date TEXT PRIMARY KEY,
        season_code TEXT,
        week_code TEXT NOT NULL,
        phase TEXT NOT NULL CHECK (phase IN ('not_started', 'started', 'settled')),
        hp REAL CHECK (hp IS NULL OR (hp >= 1 AND hp <= 10)),
        mp REAL CHECK (mp IS NULL OR (mp >= 1 AND mp <= 10)),
        soul REAL CHECK (soul IS NULL OR (soul >= 1 AND soul <= 10)),
        focus REAL CHECK (focus IS NULL OR (focus >= 1 AND focus <= 10)),
        will REAL CHECK (will IS NULL OR (will >= 1 AND will <= 10)),
        energy_mode TEXT CHECK (energy_mode IS NULL OR energy_mode IN ('low', 'standard', 'high', 'emergency')),
        life_mode TEXT CHECK (life_mode IS NULL OR life_mode IN ('action', 'life', 'recovery')),
        today_plan TEXT,
        wrap_up_condition TEXT,
        wrap_up_done INTEGER NOT NULL DEFAULT 0 CHECK (wrap_up_done IN (0, 1)),
        one_sentence_log TEXT,
        healing_notes TEXT,
        draining_notes TEXT,
        boss_notes TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS events_and_rp (
        id TEXT PRIMARY KEY,
        local_date TEXT NOT NULL,
        season_code TEXT,
        week_code TEXT NOT NULL,
        event_type TEXT NOT NULL CHECK (event_type IN ('practice', 'capability_evidence', 'result_feedback', 'maintenance_recovery')),
        independence_level TEXT NOT NULL CHECK (independence_level IN ('independent', 'guided', 'ai_assisted', 'na')),
        feedback_layer TEXT NOT NULL CHECK (feedback_layer IN ('action', 'feedback', 'outcome')),
        summary TEXT NOT NULL,
        evidence_ref TEXT,
        source_key TEXT,
        rp_tier INTEGER NOT NULL CHECK (rp_tier IN (0, 1, 5, 10)),
        rp_delta INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS events_by_source ON events_and_rp (source_key, rp_tier)`,
      `CREATE INDEX IF NOT EXISTS events_by_date ON events_and_rp (local_date)`,
      `CREATE TABLE IF NOT EXISTS skill_nodes (
        id TEXT PRIMARY KEY,
        tree_key TEXT NOT NULL,
        node_name TEXT NOT NULL,
        level INTEGER NOT NULL CHECK (level >= -1 AND level <= 5),
        confirmed_evidences_json TEXT NOT NULL DEFAULT '[]',
        next_criteria TEXT,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS skill_upgrade_candidates (
        id TEXT PRIMARY KEY,
        node_id TEXT NOT NULL,
        proposed_level INTEGER NOT NULL CHECK (proposed_level >= 0 AND proposed_level <= 5),
        evidence_summary TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
        created_at TEXT NOT NULL,
        decided_at TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS weekly_reviews (
        week_code TEXT PRIMARY KEY,
        season_code TEXT,
        stats_json TEXT NOT NULL,
        facts_summary TEXT,
        verbatim_takeaways_json TEXT NOT NULL DEFAULT '[]',
        next_tweaks_json TEXT NOT NULL DEFAULT '[]',
        confirmed_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 2,
    statements: [
      // User overrides for the plugin's own configuration, kept in the ledger
      // so they survive restarts without touching the profile patch.
      `CREATE TABLE IF NOT EXISTS plugin_settings (
        id TEXT PRIMARY KEY,
        settings_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ],
  },
  {
    version: 3,
    statements: [
      // Device-local log of which sync operations have already been applied, so
      // replaying across pulls is idempotent and out-of-order history triggers
      // a clean local rebuild.
      `CREATE TABLE IF NOT EXISTS sync_applied_ops (
        op_id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        op_ts TEXT NOT NULL,
        applied_at TEXT NOT NULL
      )`,
      // Local sync metadata (generated deviceId, bootstrap marker, last sync).
      // Kept separate from ledger tables so a rebuild never wipes device identity.
      `CREATE TABLE IF NOT EXISTS sync_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`,
    ],
  },
]

/**
 * Open (and migrate) the database at `dataDir/earth-online.db`.
 * @param {string} dataDir - absolute directory holding the database file.
 * @returns {DatabaseSync} the open connection, in WAL mode with foreign keys on.
 */
export function openDatabase(dataDir) {
  mkdirSync(dataDir, { recursive: true })
  const db = new DatabaseSync(join(dataDir, 'earth-online.db'))
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  migrate(db)
  return db
}

/**
 * Apply every pending migration.
 * @param {DatabaseSync} db - an open connection.
 * @returns {number} the resulting schema version.
 */
export function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`)
  const row = db.prepare(`SELECT value FROM schema_meta WHERE key = 'version'`).get()
  let version = row ? Number(row.value) : 0
  for (const migration of MIGRATIONS) {
    if (migration.version <= version) continue
    db.exec('BEGIN')
    try {
      for (const statement of migration.statements) db.exec(statement)
      db.prepare(`INSERT INTO schema_meta (key, value) VALUES ('version', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(migration.version))
      db.exec('COMMIT')
      version = migration.version
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return version
}

/**
 * Current schema version of an open database.
 * @param {DatabaseSync} db - an open connection.
 * @returns {number} the stored version, or 0 before the first migration.
 */
export function schemaVersionOf(db) {
  const row = db.prepare(`SELECT value FROM schema_meta WHERE key = 'version'`).get()
  return row ? Number(row.value) : 0
}
