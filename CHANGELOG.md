# Unreleased · Local draft

## 0.3.0 • 2026-12-28 reader recovery draft

- Windows 启动器检查网页资源、等待本机库就绪并复用已有服务。后台服务可在启动窗口退出后继续运行。新增断线指引和重连，统计或 Drive 未就绪时仍可阅读本地资讯。
- 首页新增按北京时间筛选的今日入库、近七天精选及 Google Drive 最近批次时间。保留用户原始阅读和笔记数据。
- The Windows launcher checks the web build, waits for readiness and reuses one background server. The reader reconnects after interruptions and works independently of analytics and Drive.
- The home view now offers today's arrivals in UTC+8, recent highlights and the last Drive batch time. No database migration is required.

## 0.3.0 • Google Drive acceptance draft

- 私有目录、真实 cloud 批次、本机自动导入及整批重扫已验收。个别 GitHub 来源返回 403，单独记录为失败。
- Verified a real Apps Script run, private Drive delivery, automatic local import and idempotent rescan. Some GitHub sources reported HTTP 403.

## 0.3.0 • 2026-12-27 reader update draft

- 增加中英文即时切换、五组学习专题、七天复习计划、20 分钟阅读清单和来源核查。原文和笔记不翻译。
- 改进笔记冲突保护、翻页稳定性、同步积压恢复、盘符变更后的回执复用及配额日志校验。未改变 SQLite v5 结构。
- Added a bilingual interface, five study tracks, seven-day review planning, a focused reading list and source trails. Original content stays intact.
- Protected concurrent note edits, anchored pagination, improved inbox recovery after remounts and validated run logs. SQLite remains at v5.

## 0.3.0 • deployment preparation draft

- Replaced DriveApp with the advanced Drive v3 service. Initial collection uses drive.file and external requests. Trigger code and scope are separate until local acceptance.
- 用受限文件权限创建并校验专用目录。授权、写入和定时任务分步确认。旧版全盘权限清单请勿用于部署。

## 0.3.0 • local integration draft

- Added an opt-in public feed collector for Apps Script and immutable Drive JSON batches. Default schedule is three hours after manual installation.
- Added a local sync page and CLI, transactional inbox receipts, retry and quarantine, per-source fallback, capture-time GitHub snapshots and a pre-migration backup.
- Added isolated transport, browser, replay and migration checks. Live Google authorization and scheduling are pending.
- 新增可选的云端公开资讯采集、本机只读同步、故障回退及隔离测试。未执行云端部署。

## 0.2.0 review build

- Captured observed URL variants and separate Agent records. Migrated legacy data without inventing unavailable links.
- Aligned preview and insert counting, extended batch size to 1,000 and added validation for ambiguous files.
- Isolated source refreshes, exposed partial batches and improved offline errors.
- Revised scoring, version conflicts and multilingual review suggestions. Added a bounded home query, saved-item visibility and a 20-minute reading view.
- Added ten regression checks, synthetic pressure tests and a private browser replay.

## 0.1.0 initial build

- Phase 0. Probed public feeds and selected a local React, FastAPI and SQLite architecture.
- Phase 1. Added bounded source adapters, transactional storage, provenance, rule scores, source status, search and reading state. Verified the collection-to-reader path.
- Phase 2. Added TF-IDF event suggestions, manual grouping, author profiles, repository snapshots, structured imports and isolated Agent schema.
- Phase 3. Added notes, folders, practice, feedback, configurable preferences, export, Beijing-time briefs and seven-day reviews.
- Phase 4. Added opt-in model and repository text clients, responsive layouts, themes, browser checks and automated regression tests. Corrected LangChain feed URL and compressed feed handling.
- Phase 5. Added bilingual documentation, real pre-interaction screenshots, lockfiles, migrations, local launcher, backup utility, Docker drafts and release review notes. No release has been published.
