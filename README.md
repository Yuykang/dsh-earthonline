# EarthOnline for DeepSeek Harness

A growth-and-life-balance ledger plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).
It keeps five daily readings honest, nets RP per real-world thread, and only
moves a skill level when you confirm it.

中文说明见下方 [中文](#中文说明)。

## What it does

- **Blanks stay blank.** `hp`, `mp`, `soul`, `focus`, `will` are stored exactly
  as reported. A dimension you skipped stays `null` and renders as
  "not reported" — never `0`, never inferred from yesterday or from tone.
- **RP nets per thread.** One real-world thread is one `sourceKey`. Going
  +5, +5, +10, +1 on the same thread credits 5, 0, 5, 0 — ten in total — so a
  repeated report never pays twice.
- **Skill levels have an approval wall.** A settlement only proposes a
  candidate. The level moves after you confirm that exact candidate, and the
  evidence is appended to the node's confirmed list.
- **Seasons keep separate ledgers.** A new season starts at zero RP; the closed
  season keeps its own frozen total.
- **Your words stay yours.** Weekly takeaways are stored verbatim, unedited.

## Four native interface modules

| Module | Where it lives | What it shows |
| --- | --- | --- |
| **Camp page** | Left sidebar row → main panel | Coordinate bar, today's five readings, an SVG trend chart with dashed bridges over blank days, the wrap-up line, a 42/58 two-column board with four tabs and a fixed inspector |
| **Session drawer** | Right sidebar tab | A one-screen summary for a 260–380px column: readings, wrap-up toggle, RP ledger, four quick intents, live refresh |
| **Chat cards** | Conversation flow | Replaces the raw JSON of `eo_get_startup_brief`, `eo_settle_day` and `eo_record_event` with compact themed cards |
| **Settings page** | Settings centre | Storage and database stats, time zone, Markdown mirror controls, interface preferences, passing reminders |

## The ten tools

| Tool | Writes | Purpose |
| --- | --- | --- |
| `eo_get_startup_brief` | no | Today's position, readings, labelled baseline, RP, pending count |
| `eo_log_checkin` | yes | Store the readings and plan you just gave |
| `eo_record_event` | yes | Record an action, feedback, outcome, or life experience |
| `eo_settle_day` | yes | Close the day and propose upgrade candidates |
| `eo_upsert_skill_node` | yes | Create a node, or rename one; never raises a level |
| `eo_get_weekly_review_draft` | no | Computed weekly facts |
| `eo_confirm_weekly_review` | yes | Store the review and apply confirmed upgrades |
| `eo_manage_season` | yes | Start or close a season |
| `eo_lost_mode` | no | Triage facts when you feel stuck |
| `eo_render_camp_snapshot` | file | Export a single-file HTML snapshot |

## Install

The plugin ships as one bundle package with no external dependencies.

1. Point the bundle at this directory:

   ```sh
   dsh plugin install /path/to/dsh-plugin-earth-online
   ```

   Or use **Plugins → Add plugin** on the Web GUI and choose this directory.

2. It activates with its default configuration and appears immediately in the
   left sidebar and the settings centre.

Rebuild the browser half after editing `client/`:

```sh
node scripts/build-client.mjs
```

## Configuration

Edit the row's `config` in your profile patch:

```yaml
- id: earth-online
  name: dsh-plugin-earth-online
  config:
    dataDir: ~/.earth-online
    timezone: Asia/Shanghai
    markdownMirror:
      enabled: false
      exportDir: ~/.earth-online/md
      rollingSummaryDays: 5
    gitSync:
      enabled: false
      remoteUrl: ''
      branch: main
      repoDir: ~/.earth-online/sync
      gitPath: git
      autoSyncIntervalMinutes: 5
    ui:
      showSessionDrawerByDefault: true
      enableChatQuickCheckin: true
    customReminders: []
```

The settings page writes its own overrides into the ledger
(`plugin_settings`), which take precedence over this patch and survive a
restart. `dataDir` stays read-only on that page: switching it at run time would
strand the open database handle.

- `dataDir` holds `earth-online.db`, the only hard source of truth.
- `markdownMirror` is derived output: `current.md` plus one file per ISO week.
  Losing it costs nothing.
- `customReminders` entries are `{ days: [1..5], startHour, endHour, text }`.
  They are passing nudges, never scored tasks.

## Multi-device private Git sync

Enable **Multi-device Git sync** in Settings and point each computer at the same
empty **private** Git repository (HTTPS or SSH):

- Each device writes only to its own append-only log directory
  (`ops/<deviceId>/<YYYY-MM>.jsonl`), so offline edits on two machines never
  conflict on `git pull --rebase`.
- Only ledger facts (readings, events, RP, skill trees, seasons and reviews)
  are synced. Device paths, time zones, UI toggles and reminders stay local to
  each machine.
- Enabling sync on a machine with existing data emits a one-time bootstrap
  snapshot first, so your past history moves over too.
- Commits inside the sync repo use a fixed anonymous author
  (`EarthOnline Sync <sync@earth-online.local>`), leaving your global Git
  email untouched.

## Zero hardcoded privacy

The source, tests, default configuration and documentation contain no personal
name, employer, internal domain, private path or health detail. Every user
value lives in `dataDir` or the plugin configuration. Test fixtures use only
generic placeholders such as `job:acme`.

## Data model

| Table | Holds |
| --- | --- |
| `daily_records` | One row per day: readings (nullable), modes, plan, wrap-up line, notes |
| `events_and_rp` | Events with their feedback layer, source key, tier and net delta |
| `skill_nodes` | Six-tree nodes with level and confirmed evidence |
| `skill_upgrade_candidates` | Pending / approved / rejected proposals |
| `weekly_reviews` | Per-week computed stats and verbatim takeaways |
| `seasons` | Season lines and their independent ledgers |
| `plugin_settings` | Settings-page overrides (schema v2) |

## Shape

- `lib/domain.js` — pure rules: blanks, RP netting, the approval wall, seasons,
  verbatim storage, reminder windows. No I/O, no dsh, no browser.
- `lib/store.js` — SQLite schema, constraints, versioned migrations.
- `lib/service.js` — the use cases both the tools and the panels call.
- `lib/tools.js` — the ten model tools, thin adapters over the service.
- `lib/bridge.js` — `/earth-online/api` routes and the change stream.
- `lib/export.js` — the HTML snapshot and the Markdown mirror.
- `lib/git-sync.js` — conflict-free multi-device op-log sync over a private Git repository.
- `client/` — browser modules, bundled into `client.js` by the build script.

## Tests

```sh
node --test 'test/*.test.js'
```

The suite covers blank readings, RP deduplication, the approval wall, a
write-free startup brief, season isolation, verbatim takeaways, chart geometry
including dashed bridges, locale detection, the drawer, the chat cards and the
settings page. The plugin has no runtime dependencies, so the tests need no
install step.

## License

MIT — see [LICENSE](LICENSE).

---

## 中文说明

**EarthOnline 是成长与生活平衡账本，不是 KPI 打卡机。** 核心是不断线、可回归、有成长感、低摩擦。

### 它保证什么

- **留白就是留白**：没报的维度存为 `null`，显示「待报」，绝不写 `0`，也绝不从语气或昨天推算。
- **RP 按主线去重**：同一现实主线共用一个 `sourceKey`，只补差额。+5 → +5 → +10 → +1 实记 5 / 0 / 5 / 0，合计 10。
- **技能升级有审批墙**：日结只能生成候选，等级必须由你在复盘中确认那一条才变动，并把证据追加进节点。
- **赛季独立分账**：新赛季从 0 RP 起算，旧赛季独立封存。
- **原话不经润色**：周复盘的大白话原样归档。

### 四个原生界面模块

| 模块 | 位置 | 内容 |
| --- | --- | --- |
| **营地主页** | 左侧导航 → 主区 | 坐标条、今日五维、带留白虚线桥接的 SVG 折线图、收工线，42/58 双栏 + 四标签 + 底部固定检视窗 |
| **实时抽屉** | 右侧边栏标签页 | 260–380px 窄栏一屏摘要：五维、收工勾选、RP 账本、四个快捷对话入口，写入后 1 秒内自动刷新 |
| **对话流卡片** | 对话流内 | 把 `eo_get_startup_brief` / `eo_settle_day` / `eo_record_event` 的原始 JSON 换成紧凑主题卡片 |
| **设置页** | 设置中心 | 存储与数据库统计、时区、Markdown 镜像、界面偏好、顺手轻提醒 |

### 安装与构建

```sh
dsh plugin install /path/to/dsh-plugin-earth-online
node scripts/build-client.mjs          # 改完 client/ 后重新打包
node --test 'test/*.test.js'           # 全量单测
```

插件零第三方 npm 运行依赖，零构建工具链，纯 JavaScript。

### 隐私

源码、测试、默认配置与文档中不含任何真实姓名、公司、内部域名、私有路径或健康隐私；所有用户数据只落在 `dataDir` 与插件配置里。测试数据一律使用 `job:acme` 这类通用占位。

设置页写入的配置覆盖存在账本 `plugin_settings` 表中，优先于 profile patch，重启后依然生效；`dataDir` 在该页只读展示，避免热切换导致数据库悬空。

### 多端私有 Git 同步

如果在公司与家里等多台电脑上都使用本地 DeepSeek Harness，可在**设置页 → 多端 Git 同步**中指向同一个**私有 GitHub 仓库**：

- **零冲突原理**：插件绝不推送二进制 SQLite 文件，而是让每台设备仅向自己的 `ops/<deviceId>/<YYYY-MM>.jsonl` 目录追加操作记录；`git pull --rebase` 在文件层天然零冲突。
- **同步范围**：只同步账本事实（五维、事件、RP、技能树与审批、赛季、周复盘）；本地目录、Git 路径、时区与顺手提醒各设备独立。
- **已有历史自动衔接**：首次开启同步会自动打包本机已有账本为初始化快照；同源 RP 去重与留白规则在合并重放后依然完全一致。
- **匿名提交隔离**：同步仓内自动使用 `EarthOnline Sync <sync@earth-online.local>` 提交，不会带出本机全局邮箱。

### 许可

MIT，见 [LICENSE](LICENSE)。
