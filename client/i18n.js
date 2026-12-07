/**
 * Locale dictionaries and locale detection for the camp page.
 *
 * Standalone: no imports, so this module is directly loadable by Node for the
 * unit tests and is concatenated into the browser bundle by the build script.
 */

/** Locale namespace owned by this plugin. */
export const LOCALE_NS = 'earth-online'

/** Chinese dictionary. */
export const ZH = {
  panel: 'EarthOnline',
  drawerTitle: '营地实时抽屉',
  drawerGuide: '一屏看今日五维、收工线与 RP，并可快捷发话',
  cardStartupTitle: '启动简报',
  cardStartupRunning: '正在读取今日营地简报…',
  cardSettleTitle: '日结卡片 · 已收工',
  cardSettleRunning: '正在整理今日日结…',
  cardEventRunning: '正在记入账本…',
  cardReadOnly: '只读 · 未写盘',
  cardSavedBadge: '已快速落盘',
  cardTier: '档位',
  cardTimePosition: '时间位置',
  cardAction: '实际行动',
  cardFeedback: '有效反馈',
  cardOutcome: '现实成果',
  cardNone: '暂无',
  cardTodayRp: '今日 RP',
  cardNetted: '（去重核账）',
  cardHealing: '回血',
  cardDraining: '掉血',
  cardBoss: '卡点',
  cardCandidates: '已生成 {n} 项技能升级候选（等级未改动，待周复盘确认）',
  cardQuickReport: '快捷报五维',
  cardConfirmReading: '确认报分',
  cardCheckinSaved: '已落盘并同步抽屉 ✓',
  cardSameSourceTopUp: '同源净补',
  cardSameSourceZero: '同源重复 +0 RP',
  cardNoSummary: '（无摘要）',
  cardErrorTitle: '这次调用失败了',
  cardUnknownError: '未知错误',
  cardEmptyPayload: '工具没有返回可读内容。',
  settingsTitle: 'EarthOnline 设置',
  settingsSubtitle: '所有配置存在本地账本里，不写回你的 profile；重启后依然保留。',
  settingsStorage: '存储与数据库状态',
  settingsDataDir: '数据目录',
  settingsDbPath: '数据库路径',
  settingsSchema: 'Schema 版本',
  settingsDays: '已记天数',
  settingsEvents: '事件',
  settingsSkills: '技能节点',
  settingsReviews: '复盘',
  settingsSeasons: '赛季',
  settingsTimezone: '时区',
  settingsDataDirHint: '数据目录只读展示：运行中切换会让已打开的数据库悬空，请改 profile 配置。',
  settingsMirror: 'Markdown 镜像同步',
  settingsMirrorEnable: '启用 Markdown 镜像',
  settingsExportDir: '导出目录',
  settingsRollingDays: '滚动摘要保留天数（1–90）',
  settingsSyncNow: '立即同步一次 Markdown 镜像',
  settingsSyncing: '同步中…',
  settingsMirrorSynced: '已同步',
  settingsFiles: '个文件',
  settingsUi: '界面偏好',
  settingsDrawerDefault: '对话右侧状态抽屉默认展开',
  settingsQuickCheckin: '启动卡片内显示五维快捷点选条',
  settingsReminders: '自定义顺手轻提醒',
  settingsRemindersHint: '仅防忘小提示，不记任务或考核。',
  settingsDayUnit: '生效星期',
  settingsHours: '时段',
  settingsReminderText: '提醒文案',
  settingsRemove: '删除这条提醒',
  settingsNoReminders: '还没有提醒规则。',
  settingsAddReminder: '+ 新增一条提醒',
  settingsSave: '保存设置',
  settingsSaved: '设置已保存并立即生效',
  settingsSync: '多端 Git 同步（可选）',
  settingsSyncScope: '仅同步账本事实（五维、事件、RP、技能、赛季、复盘）；本机路径与偏好设置各设备独立。',
  settingsSyncEnable: '启用多端 Git 同步',
  settingsSyncRemote: '私有同步仓库地址（HTTPS / SSH）',
  settingsSyncBranch: '分支',
  settingsSyncRepoDir: '本地同步目录',
  settingsSyncGitPath: 'Git 可执行文件路径（可选）',
  settingsSyncInterval: '自动同步间隔（分钟，1–120）',
  settingsSyncDevice: '本机设备 ID',
  settingsSyncState: '当前状态',
  settingsSyncLastAt: '上次同步',
  settingsSyncNever: '尚未同步',
  settingsGitSyncNow: '立即同步',
  settingsSyncRebuild: '从日志重建本地库',
  settingsSyncRebuilding: '重建中…',
  settingsSyncDone: '多端同步完成',
  settingsSyncRebuilt: '已从日志重建本地库',
  syncStateDisabled: '未启用',
  syncStateSynced: '已同步',
  syncStatePending: '待同步',
  syncStateSyncing: '同步中…',
  syncStateError: '同步异常',


  liveSync: '实时联动',
  syncedJustNow: '刚刚同步',
  rpCardTitle: 'RP 账本',
  rpCardNote: '不混五维 · 不自动升技能',
  pendingUpgrade: '有 {n} 项待确认技能升级候选',
  openCamp: '打开营地页',
  campUnavailable: '宿主未暴露主面板切换接口',
  noSession: '请在对话会话中使用',
  sending: '发送中…',
  title: 'EarthOnline 营地',
  loading: '读取账本…',
  retry: '重试',
  failed: '读不到账本',
  refresh: '刷新',
  syncing: '同步中…',
  synced: '已同步',

  rangeWeek: '本周 7 天',
  rangeSeason: '本季 28 天',

  rpWeek: '本周 RP',
  rpSeason: '本季 RP',
  rpArchived: '上季归档',
  day: '第',
  ofDays: '/',
  dayUnit: '天',
  notRatio: '时间位置，非完成率',

  todayDims: '今日五维',
  blank: '待报',
  reportedCount: '已自评',
  quickReport: '快速报分',
  quickReportHint: '任意填几项，留空即不记录；步长 0.5，范围 1–10。',
  submit: '提交',
  submitting: '提交中…',
  cancel: '取消',
  baseline: '最近可信基线',
  noBaseline: '还没有可比的历史自评。',
  energyAxis: '能量',
  lifeAxis: '生活',

  trendTitle: '五维连续轨迹',
  trendHint: '留白日虚线桥接 ≠ 0',
  rangeMean: '区间均值',
  trendNeedMore: '至少要有两天自评才能画出轨迹。',
  blankDay: '留白',
  chartIdle: '悬停或点击折线任意一天查看五维明细',
  dayMeanLabel: '当日均值',
  allBlankDay: '全天留白（未自评，不计 0）',

  wrapUp: '收工条件',
  todayPlanLabel: '今日自选安排',
  noWrapUp: '今天还没写收工条件。',
  wrapUpDoneLabel: '今日达标，安心收工',
  wrapUpDoneState: '已达标 · 可安心收工 ✓',
  mainLines: '本季主航道',
  noSeason: '还没有立赛季。',
  saveFailed: '保存失败',

  tabEvents: '近期积累',
  tabSkills: '六棵技能树',
  tabSeason: '赛季章节',
  tabNotes: '白话复盘',

  layerOutcome: '现实成果',
  layerFeedback: '有效反馈',
  layerAction: '外部动作',
  layerInput: '有效输入',
  layerLife: '生活体验 · 0 RP',
  rpNet: '净补',
  rpZero: '0 RP',

  candidateBanner: '待确认升级候选',
  candidateLevel: '当前',
  approve: '确认升级',
  reject: '暂不升级',
  decided: '已记录你的决定',
  evidence: '证据',

  addNode: '+ 添加节点',
  addNodeHint: '新建节点只能是基线或 Lv0；提升等级要走候选确认。',
  nodeId: '节点 ID',
  nodeName: '节点名',
  treeKey: '所属树',
  level: '起始等级',
  baselineOnly: '仅基线',
  save: '保存',

  inspectorIdle: '点击上方任意条目，在这里查看证据与边界。',
  inspectorReadonly: '只读证据',
  inspectorEvent: '事件详情',
  inspectorNode: '节点详情',
  inspectorSeason: '赛季详情',
  inspectorReview: '复盘详情',
  sourceKey: '来源键',
  evidenceRef: '证据链接',
  rpAccounting: 'RP 核账',
  confirmedEvidences: '已确认证据',
  nextCriteria: '下一验收标准',
  none: '暂无',
  noEvidenceYet: '还没有已确认的证据。',
  levelAdvanced: '升到 Lv',
  confirmedAt: '确认于',

  seasonActive: '进行中',
  seasonClosed: '已归档',
  seasonRp: '赛季 RP',
  seasonRange: '周期',
  seasonTheme: '主题',
  seasonLines: '主航道',
  seasonSummary: '收官总结',
  noSummary: '未写收官总结。',

  verbatimNote: '本人白话原话 · 未经润色',
  factsSummary: '当周事实',
  nextTweaks: '下周微调',
  week: '周次',

  emptyEvents: '还没有记录。',
  emptySkills: '还没有节点。',
  emptyReviews: '还没有确认过的复盘。',
  emptySeasons: '还没有赛季。',

  treeSurvival: '基础生存',
  treeCognition: '认知成长',
  treeCreation: '创造输出',
  treeConnection: '关系连接',
  treeResource: '自由资源',
  treeInner: '内在主线',

  energyLow: '低电量',
  energyStandard: '标准能量',
  energyHigh: '高能',
  energyEmergency: '应急',
  lifeAction: '行动模式',
  lifeLife: '纯生活',
  lifeRecovery: '恢复模式',

  weekdays: '周日,周一,周二,周三,周四,周五,周六',
}

/** English dictionary. */
export const EN = {
  panel: 'EarthOnline',
  drawerTitle: 'Camp drawer',
  drawerGuide: 'Today\'s readings, wrap-up line and RP in one column, with quick intents',
  cardStartupTitle: 'Startup brief',
  cardStartupRunning: 'Reading today\'s camp brief…',
  cardSettleTitle: 'Settle card · day closed',
  cardSettleRunning: 'Assembling today\'s settlement…',
  cardEventRunning: 'Writing to the ledger…',
  cardReadOnly: 'read-only · nothing written',
  cardSavedBadge: 'saved',
  cardTier: 'tier',
  cardTimePosition: 'Time position',
  cardAction: 'Action taken',
  cardFeedback: 'Real feedback',
  cardOutcome: 'Real outcome',
  cardNone: 'none',
  cardTodayRp: 'RP today',
  cardNetted: ' (netted)',
  cardHealing: 'restored',
  cardDraining: 'drained',
  cardBoss: 'recurring obstacle',
  cardCandidates: '{n} upgrade candidate(s) proposed (levels unchanged until your review)',
  cardQuickReport: 'Quick report',
  cardConfirmReading: 'Confirm readings',
  cardCheckinSaved: 'Saved and synced to the drawer ✓',
  cardSameSourceTopUp: 'same-source top-up',
  cardSameSourceZero: 'same-source repeat +0 RP',
  cardNoSummary: '(no summary)',
  cardErrorTitle: 'This call failed',
  cardUnknownError: 'unknown error',
  cardEmptyPayload: 'The tool returned no readable content.',
  settingsTitle: 'EarthOnline settings',
  settingsSubtitle: 'Everything lives in the local ledger, never in your profile; changes survive a restart.',
  settingsStorage: 'Storage and database',
  settingsDataDir: 'Data directory',
  settingsDbPath: 'Database path',
  settingsSchema: 'Schema version',
  settingsDays: 'Days',
  settingsEvents: 'Events',
  settingsSkills: 'Skill nodes',
  settingsReviews: 'Reviews',
  settingsSeasons: 'Seasons',
  settingsTimezone: 'Time zone',
  settingsDataDirHint: 'The data directory is read-only here: switching it at run time would strand the open database. Change it in the profile instead.',
  settingsMirror: 'Markdown mirror',
  settingsMirrorEnable: 'Enable the Markdown mirror',
  settingsExportDir: 'Export directory',
  settingsRollingDays: 'Rolling summary days (1-90)',
  settingsSyncNow: 'Sync the Markdown mirror now',
  settingsSyncing: 'Syncing…',
  settingsMirrorSynced: 'Synced',
  settingsFiles: 'file(s)',
  settingsUi: 'Interface',
  settingsDrawerDefault: 'Open the conversation drawer by default',
  settingsQuickCheckin: 'Show the quick reading bar in the startup card',
  settingsReminders: 'Passing reminders',
  settingsRemindersHint: 'A nudge so you do not forget; it is never a task or a score.',
  settingsDayUnit: 'on these days',
  settingsHours: 'hours',
  settingsReminderText: 'Reminder text',
  settingsRemove: 'Remove this reminder',
  settingsNoReminders: 'No reminder rules yet.',
  settingsAddReminder: '+ Add a reminder',
  settingsSave: 'Save settings',
  settingsSaved: 'Saved and applied immediately',
  settingsSync: 'Multi-device Git sync (optional)',
  settingsSyncScope: 'Syncs ledger facts only (readings, events, RP, skills, seasons, reviews); local paths and preferences stay per machine.',
  settingsSyncEnable: 'Enable multi-device Git sync',
  settingsSyncRemote: 'Private sync repository URL (HTTPS / SSH)',
  settingsSyncBranch: 'Branch',
  settingsSyncRepoDir: 'Local sync directory',
  settingsSyncGitPath: 'Git executable path (optional)',
  settingsSyncInterval: 'Auto-sync interval (minutes, 1–120)',
  settingsSyncDevice: 'Device ID',
  settingsSyncState: 'Status',
  settingsSyncLastAt: 'Last synced',
  settingsSyncNever: 'Not yet',
  settingsGitSyncNow: 'Sync now',
  settingsSyncRebuild: 'Rebuild local DB from logs',
  settingsSyncRebuilding: 'Rebuilding…',
  settingsSyncDone: 'Sync complete',
  settingsSyncRebuilt: 'Rebuilt local ledger from logs',
  syncStateDisabled: 'Off',
  syncStateSynced: 'Synced',
  syncStatePending: 'Pending sync',
  syncStateSyncing: 'Syncing…',
  syncStateError: 'Sync error',


  liveSync: 'synced live',
  syncedJustNow: 'just synced',
  rpCardTitle: 'RP ledger',
  rpCardNote: 'never mixed with readings · never upgrades a skill',
  pendingUpgrade: '{n} upgrade candidate(s) awaiting you',
  openCamp: 'Open camp page',
  campUnavailable: 'the host exposes no panel switch',
  noSession: 'Use this inside a conversation',
  sending: 'sending…',
  title: 'EarthOnline camp',
  loading: 'Reading the ledger…',
  retry: 'Retry',
  failed: 'Cannot read the ledger',
  refresh: 'Refresh',
  syncing: 'Syncing…',
  synced: 'Synced',

  rangeWeek: 'This week · 7 days',
  rangeSeason: 'This season · 28 days',

  rpWeek: 'RP this week',
  rpSeason: 'RP this season',
  rpArchived: 'Archived last season',
  day: 'Day',
  ofDays: '/',
  dayUnit: '',
  notRatio: 'a time position, not a completion ratio',

  todayDims: 'Today',
  blank: 'not reported',
  reportedCount: 'Self-reported',
  quickReport: 'Quick report',
  quickReportHint: 'Fill any subset; an empty box records nothing. Steps of 0.5, range 1–10.',
  submit: 'Submit',
  submitting: 'Submitting…',
  cancel: 'Cancel',
  baseline: 'Latest trusted baseline',
  noBaseline: 'No earlier self-report to compare yet.',
  energyAxis: 'Energy',
  lifeAxis: 'Life',

  trendTitle: 'Five-dimension trend',
  trendHint: 'blank days bridge with a dashed line, never 0',
  rangeMean: 'Range mean',
  trendNeedMore: 'Two self-reported days are needed to draw a trend.',
  blankDay: 'blank',
  chartIdle: 'Hover or click any day on the line to see its readings',
  dayMeanLabel: 'Day mean',
  allBlankDay: 'No self-report that day (not counted as 0)',

  wrapUp: 'Done enough for today',
  todayPlanLabel: 'Today\'s own plan',
  noWrapUp: 'No wrap-up condition yet today.',
  wrapUpDoneLabel: 'Met for today — rest easy',
  wrapUpDoneState: 'Met · you may stop here ✓',
  mainLines: 'Season main lines',
  noSeason: 'No season declared yet.',
  saveFailed: 'Save failed',

  tabEvents: 'Recent entries',
  tabSkills: 'Six skill trees',
  tabSeason: 'Season chapters',
  tabNotes: 'Own words',

  layerOutcome: 'outcome',
  layerFeedback: 'feedback',
  layerAction: 'external action',
  layerInput: 'useful input',
  layerLife: 'life experience · 0 RP',
  rpNet: 'net top-up',
  rpZero: '0 RP',

  candidateBanner: 'Upgrade candidate awaiting your decision',
  candidateLevel: 'current',
  approve: 'Confirm upgrade',
  reject: 'Not now',
  decided: 'Decision recorded',
  evidence: 'Evidence',

  addNode: '+ Add node',
  addNodeHint: 'A new node starts at baseline or Lv0; raising a level goes through a confirmed candidate.',
  nodeId: 'Node id',
  nodeName: 'Node name',
  treeKey: 'Tree',
  level: 'Start level',
  baselineOnly: 'baseline only',
  save: 'Save',

  inspectorIdle: 'Select any entry above to inspect its evidence and boundaries here.',
  inspectorReadonly: 'read-only evidence',
  inspectorEvent: 'Event detail',
  inspectorNode: 'Node detail',
  inspectorSeason: 'Season detail',
  inspectorReview: 'Review detail',
  sourceKey: 'Source key',
  evidenceRef: 'Evidence link',
  rpAccounting: 'RP accounting',
  confirmedEvidences: 'Confirmed evidence',
  nextCriteria: 'Next acceptance criterion',
  none: 'none',
  noEvidenceYet: 'No confirmed evidence yet.',
  levelAdvanced: 'raised to Lv',
  confirmedAt: 'confirmed',
  seasonActive: 'in progress',
  seasonClosed: 'archived',
  seasonRp: 'Season RP',
  seasonRange: 'Period',
  seasonTheme: 'Theme',
  seasonLines: 'Main lines',
  seasonSummary: 'Closing summary',
  noSummary: 'No closing summary written.',

  verbatimNote: 'the player\'s own words · unedited',
  factsSummary: 'Week facts',
  nextTweaks: 'Next week\'s tweaks',
  week: 'Week',

  emptyEvents: 'Nothing recorded yet.',
  emptySkills: 'No nodes yet.',
  emptyReviews: 'No confirmed review yet.',
  emptySeasons: 'No seasons yet.',

  treeSurvival: 'Basic survival',
  treeCognition: 'Cognitive growth',
  treeCreation: 'Creative output',
  treeConnection: 'Connection',
  treeResource: 'Free resources',
  treeInner: 'Inner mainline',

  energyLow: 'Low battery',
  energyStandard: 'Standard energy',
  energyHigh: 'High energy',
  energyEmergency: 'Emergency',
  lifeAction: 'Action mode',
  lifeLife: 'Pure life',
  lifeRecovery: 'Recovery',

  weekdays: 'Sun,Mon,Tue,Wed,Thu,Fri,Sat',
}

/** Tree keys in canonical display order, paired with their dictionary keys. */
export const TREES = [
  ['survival', 'treeSurvival'],
  ['cognition', 'treeCognition'],
  ['creation', 'treeCreation'],
  ['connection', 'treeConnection'],
  ['resource', 'treeResource'],
  ['inner', 'treeInner'],
]

/**
 * Whether a locale snapshot is Chinese.
 *
 * The locale registry publishes `{ active, locales, revision }`; `active` is
 * the field that actually carries the current locale id. Older or hand-made
 * snapshots sometimes expose `id` or `locale` instead, so those are accepted as
 * fallbacks rather than treated as the primary shape.
 *
 * @param {{ active?: unknown, id?: unknown, locale?: unknown } | null | undefined} snapshot - a locale snapshot.
 * @returns {boolean} whether the active locale is Chinese.
 */
export function isChineseLocale(snapshot) {
  if (snapshot === null || snapshot === undefined) return false
  if (typeof snapshot === 'string') return snapshot.toLowerCase().startsWith('zh')
  const value = snapshot.active ?? snapshot.id ?? snapshot.locale
  return typeof value === 'string' && value.toLowerCase().startsWith('zh')
}

/**
 * Weekday index (0 = Sunday) of a `YYYY-MM-DD` calendar date.
 * @param {string} date - the date.
 * @returns {number | null} the index, or null when the date is unreadable.
 */
export function weekdayIndexOf(date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''))
  if (!match) return null
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay()
}

/**
 * Localized short weekday for a calendar date.
 * @param {string} date - the date.
 * @param {boolean} chinese - whether to answer in Chinese.
 * @param {(key: string) => string} t - dictionary lookup.
 * @returns {string} the weekday label, or an empty string for an unreadable date.
 */
export function weekdayLabel(date, chinese, t) {
  const index = weekdayIndexOf(date)
  if (index === null) return ''
  const names = t('weekdays').split(',')
  return names[index] ?? ''
}

/**
 * Map a `syncStatus` snapshot into one badge label and style suffix.
 * @param {{ state?: string } | null | undefined} syncStatus - status from `/sync-status` or `/dashboard`.
 * @param {boolean} syncingNow - whether a local sync action is in flight.
 * @param {(key: string) => string} t - dictionary lookup.
 * @returns {{ state: string, className: string, label: string }} pill display props.
 */
export function syncBadgeInfo(syncStatus, syncingNow, t) {
  const state = syncingNow ? 'syncing' : (syncStatus?.state ?? 'disabled')
  if (state === 'syncing') return { state, className: 'eo-syncpill', label: t('syncStateSyncing') }
  if (state === 'error') return { state, className: 'eo-syncpill is-err', label: t('syncStateError') }
  if (state === 'pending') return { state, className: 'eo-syncpill is-pending', label: t('syncStatePending') }
  if (state === 'synced') return { state, className: 'eo-syncpill is-ok', label: t('syncStateSynced') }
  return { state: 'disabled', className: 'eo-syncpill', label: t('syncStateDisabled') }
}

/**
 * Build a translate function over one dictionary.
 * @param {Record<string, string>} dictionary - the chosen dictionary.
 * @returns {(key: string) => string} the lookup, falling back to the key itself.
 */
export function makeTranslator(dictionary) {
  return function translate(key) {
    const value = dictionary[key]
    return typeof value === 'string' ? value : key
  }
}
