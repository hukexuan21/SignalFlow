# Local API · Draft

Base URL [127.0.0.1:8765](http://127.0.0.1:8765/). [Live OpenAPI](http://127.0.0.1:8765/openapi.json) and [bundled schema](openapi.json) describe request fields. Writes require Content-Type application/json and X-SignalFlow set to 1. Host must be localhost or 127.0.0.1, and browser requests must be same-origin. Body limit 2.5 MB. Data files are limited to 2 MB.

|Method|Path|Result|
|---|---|---|
|GET|/api/health|Service name, version and local SQLite readiness. Returns 503 if the library is unavailable. Does not contact Drive or return personal data.|
|GET|/api/overview?today_only=true|Non-archived items added today in UTC+8, newest first. Takes precedence over home=true. counts.today covers the library independently of the query. drive reports the last local scan and batch without reading the mount.|
|GET|/api/overview?q=agent&offset=0|Up to 500 matching records, optional home=true selects a bounded initial pool (up to 122), counts, more flag, source state, preferences and scheduler timestamps|
|GET|/api/items/{i}|Record, provenance aliases with original_url when observed, agent_records, rule history, activity, analyses, README evidence and star history|
|GET|/api/extras|Events, suggestions, current summaries, authors, keywords, growth and last 50 source attempts|
|GET|/api/reports/{YYYY-MM-DD}|Local snapshots if present|
|GET|/api/schema|Agent contract|
|POST|/api/source|Create with kind, name and config or pass id to update config and enabled. Returns id|
|POST|/api/sync?sid=0|Schedule all enabled collectors. Nonzero sid targets one. Poll overview.busy and sources|
|POST|/api/change|1–1000 ids plus saved, state, grade, folder, category, tags, review, notes, practice, project or feedback. Returns count|
|POST|/api/settings|Full preference object with seven weights totaling 100. Recomputes scores|
|POST|/api/import|text, fmt and commit. Up to 1,000 entries within 2 MB.  Returns preview entries and duplicate count. Defaults to preview|
|POST|/api/author|name, platform, optional home, specialty, level and notes|
|POST|/api/events|ids, optional title and notes. Set split to true to detach selected items|
|POST|/api/analysis|item, mode and output. Stores unverified external text without calling a model|
|POST|/api/repos/{i}|Fetch commit and README excerpts from GitHub for an existing repository|

Example preview with PowerShell

```powershell
$body = @{fmt='links';text='https://example.org/';commit=$false} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8765/api/import' -ContentType 'application/json' -Headers @{'X-SignalFlow'='1'} -Body $body
```

Times use ISO 8601 with UTC+08:00. Empty metadata may be null. Source status partial means usable data and incomplete processing. A 403 rejects host, header or origin, 404 indicates missing records, 409 indicates busy, 413 indicates excessive size and 422 indicates validation failure. The detail field reports the error. Collector errors are asynchronous and recorded per source.

## Local cloud management · 0.3 draft

GET /api/cloud reads local receipts. POST /api/cloud/config saves an absolute path or an empty path to disable. POST /api/cloud/scan checks downloaded files. The write guard applies to both POST routes. See [the transport contract](cloud.md) and [OpenAPI](openapi.json).
