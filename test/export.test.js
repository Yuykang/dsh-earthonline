/**
 * Export tests: the HTML snapshot and the Markdown mirror must present blanks
 * as blanks and must never be mistaken for the ledger itself.
 */

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

import { openDatabase } from '../lib/store.js'
import { EarthOnlineService } from '../lib/service.js'
import { renderMirror, renderSnapshotHtml, writeSnapshot, writeMirror } from '../lib/export.js'

let dataDir
let service
let exportDir

before(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'eo-export-'))
  exportDir = join(dataDir, 'md')
  const db = openDatabase(dataDir)
  service = new EarthOnlineService(db, { timezone: 'Asia/Shanghai' })
  service.startSeason({
    seasonCode: 'S08', name: 'Mirror season', startDate: '2026-12-01', endDate: '2027-01-05', mainLines: ['line-a'],
  })
  service.logCheckin({ localDate: '2026-12-07', readings: { hp: 6, mp: 5 }, wrapUpCondition: '写完这段就够了' })
  service.recordEvent({ localDate: '2026-12-07', summary: 'sent one application', sourceKey: 'job:acme', rpTier: 5, feedbackLayer: 'action' })
})

after(() => {
  rmSync(dataDir, { recursive: true, force: true })
})

describe('HTML snapshot', () => {
  it('shows unreported dimensions as pending rather than as zero', () => {
    const html = renderSnapshotHtml(service)
    assert.equal((html.match(/待报/g) ?? []).length >= 3, true)
    assert.equal(html.includes('class="reading blank"'), true)
    // A blank cell must never be rendered as the number 0.
    assert.equal(/class="value">0</.test(html), false)
  })

  it('marks a fully unreported day as blank in the trend table', () => {
    const html = renderSnapshotHtml(service)
    assert.equal(html.includes('留白'), true)
  })

  it('labels the season position as a time position, not a completion ratio', () => {
    const html = renderSnapshotHtml(service)
    assert.equal(html.includes('时间位置，不是完成率'), true)
  })

  it('is self-contained, so it opens without the plugin', () => {
    const html = renderSnapshotHtml(service)
    assert.equal(html.startsWith('<!doctype html>'), true)
    assert.equal(/<script/i.test(html), false)
    assert.equal(/https?:\/\//.test(html), false)
  })

  it('writes to disk and reports its size', () => {
    const path = join(exportDir, 'snapshot.html')
    const result = writeSnapshot(service, path)
    assert.equal(result.path, path)
    assert.equal(result.bytes > 1000, true)
    assert.equal(readFileSync(path, 'utf8').includes('EarthOnline'), true)
  })
})

describe('Markdown mirror', () => {
  it('keeps blank readings visible as pending', () => {
    const mirror = renderMirror(service, { rollingDays: 3 })
    assert.equal(mirror.current.includes('待报'), true)
    assert.equal(mirror.current.includes('HP（身体） | 6'), true)
  })

  it('keeps Markdown structure intact, with real blank lines', () => {
    const mirror = renderMirror(service, { rollingDays: 2 })
    assert.equal(mirror.current.startsWith('# EarthOnline · 当前状态\n\n'), true)
    assert.equal(mirror.current.includes('\n## 五维\n'), true)
    assert.equal(mirror.current.includes('| --- | --- |'), true)
  })

  it('rolls only the requested number of days into current.md', () => {
    const short = renderMirror(service, { rollingDays: 1 })
    const long = renderMirror(service, { rollingDays: 5 })
    const countDays = text => (text.match(/^### /gm) ?? []).length
    assert.equal(countDays(short.current), 1)
    assert.equal(countDays(long.current), 5)
  })

  it('writes both documents and names the weekly file after the week', () => {
    const written = writeMirror(service, { exportDir, rollingDays: 3 })
    assert.equal(written.files.length, 2)
    assert.equal(written.files[0], join(exportDir, 'current.md'))
    assert.equal(written.files[1].endsWith('-weekly-log.md'), true)
    assert.equal(readFileSync(written.files[0], 'utf8').includes('EarthOnline'), true)
  })
})
