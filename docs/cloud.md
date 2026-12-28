# Cloud bridge · 0.3 review draft

The existing desktop reader remains the system of record. The optional [Apps Script](../cloud/SignalFlow.gs) writes public material and delivery metadata to private Drive folders. Google credentials stay out of the desktop application. The initial manifest uses Drive v3 with drive.file and script.external_request. The separate trigger-stage manifest adds script.scriptapp only after local import acceptance. Review the [manifest](../cloud/appsscript.json) before any authorization. No live Google operation was performed for this build.

## Setup and recovery

1. Keep the project, .env, SQLite database, backups, exports and reports outside all synced folders. Stop any earlier server before running the original Start-SignalFlow.cmd. Migration from schema 4 makes a local SQLite backup, then adds version 5 metadata.
2. Only after explicit approval, create a private standalone Apps Script project, copy the .gs file into the editor and apply the manifest. Set CHANNELS to public YouTube IDs, EXTRA_GITHUB to public repo:owner/name or release:owner/name strings, and ENABLE or DISABLE to exact catalog names. Set PAUSED to true to stop further collection while retaining the installed trigger.
3. After separate permission review, run authorizeSignalFlow. It checks consent without writing files. Check My Drive manually for any same-name folders outside the app's visibility. With separate approval, run setupSignalFlow to create the five private folders, then collectSignalFlow for one trial. Check each result and verify the Drive desktop mirror. No web deployment is needed. Do not share folder edit access. File digests detect duplicate delivery, not authorship.
4. Choose the local SignalFlow root on the Cloud sync page or run Configure-Drive.cmd. Only after successful local import, separately approve adding [Trigger.gs](../cloud/Trigger.gs) to the same project and the [trigger manifest](../cloud/appsscript-trigger.json), run authorizeTriggerAccess to review the additional scope, and with explicit installation approval run installThreeHourTrigger once. Do not grant full Drive access. Test a powered-off interval. Desktop imports start when the local service starts. Windows login startup remains an optional user setting.
5. Recovery uses the original immutable JSON, a new batch ID for corrected files and [local SQLite backups](privacy.md). Disabling local sync does not stop cloud triggers. Large archives need capacity monitoring. There is no automatic cleanup.

[中文教程](cloud-deploy.zh-CN.md) · [实测范围](cloud-tests.zh-CN.md) · [授权及配额](cloud-review.zh-CN.md)

## Local configuration

Run these from the project root. Replace the example with your private local sync directory. The check does not change configuration. The set, status and off commands initialize the local schema if needed. The local UI and CLI store a path override in SQLite. With no override the service can use SF_DRIVE_ROOT from the environment. An explicit off overrides the environment until a path is saved again.

```powershell
.\.venv\Scripts\python.exe -X utf8 scripts/drive_config.py --check "G:\My Drive\SignalFlow"
.\.venv\Scripts\python.exe -X utf8 scripts/drive_config.py --set "G:\My Drive\SignalFlow"
.\.venv\Scripts\python.exe -X utf8 scripts/drive_config.py --status
.\.venv\Scripts\python.exe -X utf8 scripts/drive_config.py --off
```

The same-origin API exposes GET /api/cloud, POST /api/cloud/config with a JSON path field (empty to disable), and POST /api/cloud/scan with an empty JSON object. Writes require the existing X-SignalFlow header set to 1. The reader accepts local paths only, requires all five direct subfolders and rejects database overlap and links. No upload or Drive modification endpoint exists.

## Transport

- Each incoming UTF-8 JSON file has schema signalflow/1, a unique id, run UUID, ISO timestamp at, kind, config, status, error, requests, skipped and up to 20 items. Logs contain schema, id, at, requests, ms, pending and results. See [strict validation](../backend/cloud_schema.py) and the [public source catalog](../integrations/cloud-sources.json). Changes to the embedded CATALOG and the local file must match. Source identity uses kind and config, independent of redirect-free transport URLs.
- New files are named with a UTC timestamp and UUID. A source completes its checkpoint only after a successful write. Dedup uses a bounded history of payload digests and conditional RSS requests. GitHub repository snapshots also include the Beijing observation day. The adapters poll bounded lists, so short-lived or older records outside a polling window can be missed. A shared lock prevents overlapping script executions. A cursor rotates the next starting source after interruption.
- After download, incoming, agents and logs are read directly. processed and backups are reserved. Local SQLite receipts and content digests prevent re-import. Never sync SQLite or copy it into Drive backups. Keep SF_WATCH on a separate local directory for existing flat-file imports. Both paths share the Agent parser, import digest convention, normalization, scoring and evidence storage.
- Each accepted file and its receipt commit together. SQLite or filesystem failures remain eligible for retry. Invalid payloads are quarantined logically by digest and local filename without writing back. Damaged files remain in place. Metadata checks assume immutable filenames. A corrected file should have a fresh ID and name. Files wait 20 seconds and have a 2,000,000-byte limit. Scans process up to 128 changed files per pass. Automatic requests skip sources with a matching successful delivery from the last four hours. Pausing local requests does not edit the script or block inbound files. Manual single-source checks deliberately bypass suppression.
- Only registered local sources can take over. To add a local backup for a cloud-only GitHub organization or SDK, create a GitHub source with the exact config from the catalog. The YouTube equivalent is the public feed URL as an RSS source, subject to local network policy. API access, host limits and item availability may differ by network. No model provider is used.

## Agent handoff

Place only public JSON in agents after explicit authorization. Keep private notes, keys and local exports out of Drive. Use the [existing schema](../integrations/agent.schema.json) and [integration guide](agent-integration.md). The collected_by field can identify Grok Bot, 豆包, WorkBuddy or Gemini. An array, a single record or an items wrapper is accepted. The maximum is 1,000 records per file. External text cannot assign a local score, invoke a model or change settings. A provider label is self-reported. No bot integration, credentials or automatic outgoing messages are configured.

多 Agent 接入沿用原有字段。将 collected_by 设为相应工具名，只传公开原文链接和必要的公开资料。不要在文件中加入私人批注或访问凭据。文件应使用独立名称并一次性完整写入。当前只验证了本机文件交接，没有连接任何机器人。
