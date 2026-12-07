/**
 * Optional derived exports: a single-file HTML camp snapshot and a Markdown
 * mirror of the rolling state.
 *
 * Both are projections of the ledger. Losing either costs nothing; neither is
 * ever read back as truth.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DIMENSIONS, BASELINE_ONLY, shiftDate } from './domain.js'

/** Dimension labels in display order, with their Chinese names. */
const DIMENSION_LABEL = {
  hp: ['HP', '身体'],
  mp: ['MP', '精力'],
  soul: ['SOUL', '生活满足感'],
  focus: ['FOCUS', '专注'],
  will: ['WILL', '行动力'],
}

/**
 * Escape text for HTML body use.
 * @param {unknown} value - raw text.
 * @returns {string} escaped text.
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/**
 * Render one reading, keeping blanks visibly blank.
 * @param {number | null} value - the reading.
 * @returns {string} display text.
 */
function readingText(value) {
  return value === null || value === undefined ? '待报' : String(value)
}

/**
 * Build the camp snapshot document.
 * @param {import('./service.js').EarthOnlineService} service - the ledger.
 * @returns {string} a self-contained HTML document.
 */
export function renderSnapshotHtml(service) {
  const brief = service.startupBrief()
  const today = brief.today
  const season = brief.season
  const position = brief.timePosition
  const recent = service.recentEvents({ limit: 20 })
  const nodes = service.skillNodes()
  const pending = service.pendingCandidates()

  const readingCells = DIMENSIONS.map((dimension) => {
    const [short, long] = DIMENSION_LABEL[dimension]
    const value = today.readings[dimension]
    const blank = value === null
    return `<div class="reading${blank ? ' blank' : ''}">
      <span class="tag">${short}</span>
      <span class="value">${escapeHtml(readingText(value))}</span>
      <span class="long">${long}</span>
    </div>`
  }).join('')

  const trendDays = []
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = shiftDate(brief.localDate, -offset)
    const day = service.day(date)
    trendDays.push({ date, day })
  }
  const trendRows = trendDays.map(({ date, day }) => `<tr>
      <td>${date}</td>
      ${DIMENSIONS.map((dimension) => {
        const value = day.readings[dimension]
        return value === null
          ? '<td class="blank">留白</td>'
          : `<td>${escapeHtml(value)}</td>`
      }).join('')}
    </tr>`).join('')

  const eventRows = recent.map(event => `<tr>
      <td>${escapeHtml(event.localDate)}</td>
      <td><span class="layer ${escapeHtml(event.feedbackLayer)}">${escapeHtml(event.feedbackLayer)}</span></td>
      <td>${escapeHtml(event.summary)}</td>
      <td class="num">${event.rpDelta === event.rpTier ? `+${event.rpDelta}` : `+${event.rpDelta} (净补)`}</td>
    </tr>`).join('')

  const nodeRows = nodes.map(node => `<tr>
      <td>${escapeHtml(node.treeKey)}</td>
      <td>${escapeHtml(node.nodeName)}</td>
      <td class="num">${node.level === BASELINE_ONLY ? '仅基线' : `Lv${node.level}`}</td>
      <td>${escapeHtml(node.nextCriteria ?? '')}</td>
    </tr>`).join('')

  const candidateRows = pending.length === 0
    ? '<p class="muted">没有待确认的升级候选。</p>'
    : pending.map(candidate => `<div class="candidate">
        <strong>${escapeHtml(candidate.nodeId)}</strong> → Lv${candidate.proposedLevel}
        <p>${escapeHtml(candidate.evidenceSummary)}</p>
      </div>`).join('')

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>EarthOnline 营地表 · ${escapeHtml(brief.localDate)}</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #fbfbfd; --fg: #1b1b1f; --muted: #6b6b76; --line: #e3e3ea;
    --card: #ffffff; --accent: #247bbf; --blank: #9a9aa5;
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #17171b; --fg: #ececf1; --muted: #9a9aa5; --line: #2c2c33; --card: #1f1f25; --accent: #6fb3e8; --blank: #6b6b76; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: var(--bg); color: var(--fg);
    font: 14px/1.55 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 28px 0 10px; color: var(--muted); font-weight: 600; }
  .sub { color: var(--muted); margin-bottom: 20px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; }
  .reading { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 2px; }
  .reading .tag { font-size: 11px; letter-spacing: .08em; color: var(--muted); }
  .reading .value { font-size: 22px; font-weight: 650; }
  .reading.blank .value { color: var(--blank); font-size: 15px; font-weight: 500; }
  .reading .long { font-size: 12px; color: var(--muted); }
  .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; border: 1px solid var(--line); font-size: 12px; margin-right: 6px; }
  table { width: 100%; border-collapse: collapse; background: var(--card); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
  th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--line); font-size: 13px; }
  th { color: var(--muted); font-weight: 600; }
  tr:last-child td { border-bottom: none; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.blank, .blank { color: var(--blank); font-style: italic; }
  .layer { font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--line); }
  .layer.outcome { color: var(--accent); border-color: var(--accent); }
  .candidate { background: var(--card); border: 1px solid var(--accent); border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
  .candidate p { margin: 4px 0 0; color: var(--muted); }
  .muted { color: var(--muted); }
  footer { margin-top: 28px; color: var(--muted); font-size: 12px; }
</style>
</head>
<body>
  <h1>🌍 EarthOnline 营地表</h1>
  <p class="sub">${escapeHtml(brief.localDate)} · ${escapeHtml(brief.weekday)} · ${escapeHtml(brief.weekCode)}
    ${season ? ` · ${escapeHtml(season.name)}${position.day === null ? '' : ` · 第 ${position.day}/${position.total} 天（时间位置，不是完成率）`}` : ''}</p>

  <h2>今日五维</h2>
  <div class="grid">${readingCells}</div>
  <p class="sub">${today.reportedCount === 0 ? '今天还没有自评，全部留白。' : `已自评 ${today.reportedCount} 项；未报项保持留白，不按 0 计。`}</p>

  <h2>近期坐标</h2>
  <p><span class="pill">本周 RP ${brief.rp.week}</span><span class="pill">本季 RP ${brief.rp.season}</span><span class="pill">累计 RP ${brief.rp.allTime}</span></p>
  ${today.wrapUpCondition ? `<p><strong>收工条件：</strong>${escapeHtml(today.wrapUpCondition)}${today.wrapUpDone ? ' · 已达标，可安心收工' : ''}</p>` : '<p class="muted">今天还没有写收工条件。</p>'}

  <h2>近 7 天五维轨迹</h2>
  <table>
    <thead><tr><th>日期</th>${DIMENSIONS.map(dimension => `<th>${DIMENSION_LABEL[dimension][0]}</th>`).join('')}</tr></thead>
    <tbody>${trendRows}</tbody>
  </table>

  <h2>近期积累</h2>
  <table>
    <thead><tr><th>日期</th><th>层级</th><th>事件</th><th class="num">RP</th></tr></thead>
    <tbody>${eventRows || '<tr><td colspan="4" class="muted">还没有记录。</td></tr>'}</tbody>
  </table>

  <h2>技能树</h2>
  <table>
    <thead><tr><th>树</th><th>节点</th><th class="num">等级</th><th>下一验收标准</th></tr></thead>
    <tbody>${nodeRows || '<tr><td colspan="4" class="muted">还没有节点。</td></tr>'}</tbody>
  </table>

  <h2>待确认升级候选</h2>
  ${candidateRows}

  <footer>由 EarthOnline 逐日账本导出 · 留白即留白 · RP 不冒充技能经验</footer>
</body>
</html>
`
}

/**
 * Write the camp snapshot to disk.
 * @param {import('./service.js').EarthOnlineService} service - the ledger.
 * @param {string} path - destination HTML path.
 * @returns {{ path: string, bytes: number }} what was written.
 */
export function writeSnapshot(service, path) {
  const html = renderSnapshotHtml(service)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, html, 'utf8')
  return { path, bytes: Buffer.byteLength(html, 'utf8') }
}

/**
 * Build the rolling Markdown mirror.
 *
 * `current.md` keeps only the most recent days, so it stays a navigation entry
 * point instead of growing without bound; the weekly file keeps the detail.
 *
 * @param {import('./service.js').EarthOnlineService} service - the ledger.
 * @param {{ rollingDays: number }} options - mirror settings.
 * @returns {{ current: string, weekly: string, weeklyPath: string }} the documents.
 */
export function renderMirror(service, options) {
  const brief = service.startupBrief()
  const rollingDays = Math.max(1, Number(options.rollingDays) || 5)
  const lines = [
    '# EarthOnline · 当前状态',
    '',
    `> 由插件导出于 ${new Date().toISOString()}。这里是导航镜像，逐日账本以数据库为准。`,
    '',
    `- 今天：${brief.localDate}（${brief.weekday}，${brief.weekCode}）`,
    brief.season ? `- 赛季：${brief.season.name}（${brief.season.seasonCode}）` : '- 赛季：尚未立项',
    ...(brief.timePosition.day === null
      ? []
      : [`- 位置：第 ${brief.timePosition.day}/${brief.timePosition.total} 天（时间位置，不是完成率）`]),
    `- RP：本周 ${brief.rp.week} · 本季 ${brief.rp.season} · 累计 ${brief.rp.allTime}`,
    '',
    '## 五维',
    '',
    '| 维度 | 今日 |',
    '| --- | --- |',
    ...DIMENSIONS.map((dimension) => `| ${DIMENSION_LABEL[dimension][0]}（${DIMENSION_LABEL[dimension][1]}） | ${readingText(brief.today.readings[dimension])} |`),
    '',
    brief.today.wrapUpCondition ? `**收工条件**：${brief.today.wrapUpCondition}` : '**收工条件**：今天还没写。',
    '',
    '## 最近几天',
    '',
  ]
  for (let offset = rollingDays - 1; offset >= 0; offset -= 1) {
    const date = shiftDate(brief.localDate, -offset)
    const day = service.day(date)
    const readings = DIMENSIONS.map(dimension => `${DIMENSION_LABEL[dimension][0]} ${readingText(day.readings[dimension])}`).join(' · ')
    lines.push(`### ${date}（${day.phase}）`, '', readings, '')
    if (day.oneSentenceLog) lines.push(`> ${day.oneSentenceLog}`, '')
    const events = service.recentEvents({ limit: 50, since: date }).filter(event => event.localDate === date)
    for (const event of events) {
      lines.push(`- [${event.feedbackLayer}] ${event.summary}（RP +${event.rpDelta}）`)
    }
    if (events.length > 0) lines.push('')
  }
  // The weekly file holds exactly one week. Selecting by week_code keeps a
  // trailing day of the previous week out of this week's archive, which a
  // "last 7 days" window cannot promise.
  const weekDays = service.prepare('SELECT * FROM daily_records WHERE week_code = ? ORDER BY local_date ASC')
    .all(brief.weekCode)
  const weekEvents = service.prepare('SELECT * FROM events_and_rp WHERE week_code = ? ORDER BY local_date ASC, created_at ASC')
    .all(brief.weekCode)
  const weeklyLines = [`# EarthOnline · ${brief.weekCode}`, '']
  if (weekDays.length === 0 && weekEvents.length === 0) {
    weeklyLines.push('本周还没有记录。', '')
  } else {
    for (const row of weekDays) {
      const readings = DIMENSIONS.map(dimension => {
        const value = row[dimension]
        return `${DIMENSION_LABEL[dimension][0]} ${value === null || value === undefined ? '待报' : String(value)}`
      }).join(' · ')
      weeklyLines.push(`## ${row.local_date}（${row.phase}）`, '', readings, '')
      if (row.one_sentence_log) weeklyLines.push(`> ${row.one_sentence_log}`, '')
      const dayEvents = weekEvents.filter(event => event.local_date === row.local_date)
      for (const event of dayEvents) {
        weeklyLines.push(`- [${event.feedback_layer}] ${event.summary}（RP +${event.rp_delta}）`)
      }
      if (dayEvents.length > 0) weeklyLines.push('')
    }
    // Events dated inside the week but without a daily record still belong here.
    const orphaned = weekEvents.filter(event => !weekDays.some(row => row.local_date === event.local_date))
    if (orphaned.length > 0) {
      weeklyLines.push('## 仅有事件、无当日记录的日期', '')
      for (const event of orphaned) {
        weeklyLines.push(`- ${event.local_date} [${event.feedback_layer}] ${event.summary}（RP +${event.rp_delta}）`)
      }
      weeklyLines.push('')
    }
  }
  const weekly = weeklyLines.join('\n')
  return {
    current: `${lines.join('\n')}\n`,
    weekly,
    weeklyPath: `${brief.weekCode}-weekly-log.md`,
  }
}

/**
 * Write the Markdown mirror into a directory.
 * @param {import('./service.js').EarthOnlineService} service - the ledger.
 * @param {{ exportDir: string, rollingDays: number }} options - mirror settings.
 * @returns {{ files: string[] }} written paths.
 */
export function writeMirror(service, options) {
  const rendered = renderMirror(service, options)
  mkdirSync(options.exportDir, { recursive: true })
  const currentPath = join(options.exportDir, 'current.md')
  const weeklyPath = join(options.exportDir, rendered.weeklyPath)
  writeFileSync(currentPath, rendered.current, 'utf8')
  writeFileSync(weeklyPath, rendered.weekly, 'utf8')
  return { files: [currentPath, weeklyPath] }
}
