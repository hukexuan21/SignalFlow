# Architecture · Draft

```mermaid
flowchart LR
  A[Public APIs and feeds] --> B[Adapters]
  U[Files and links] --> P[Validate and preview]
  B --> D[Normalize and deduplicate]
  P --> D
  D --> R[Rules and event matching]
  R --> S[(SQLite and FTS5)]
  S <--> F[FastAPI]
  F <--> W[React reader]
  W --> K[Notes and feedback]
  K --> F
```

## Runtime and persistence

React and TypeScript build with Vite. FastAPI serves the compiled bundle and structured JSON from one origin. No runtime CDN, client token or public bind is required. One worker owns scheduled polling. Never start multiple schedulers against the same database.

The Python standard library SQLite adapter uses WAL, explicit write transactions, FTS5 triggers, indexed canonical URLs and a migration runner based on PRAGMA user_version. Numbered scripts live in backend/migrations. Back up before upgrading. A database adapter and separate search migration would be needed for PostgreSQL.

Source tasks run in a shared six-worker pool. Per-host locks limit concurrency. Source IDs are reserved independently. A stalled single-source refresh does not reserve the entire scheduler. Each batch commits independently. RSS supports conditional validators. Other adapters poll bounded recent windows and upsert only observed data. This cannot reconstruct missed windows. Source failures are recorded in runs and isolated. Restarting after an overdue sync records the gap and attempts the next batch. The service cannot distinguish shutdown from other interruptions.

The home request selects a bounded pool of ranked candidates plus saved and inbox slots. Other views retain full result paging. The aggregation pass compares title and excerpt vectors separately. Manual grouping and splits lock records. Reports cache a daily selection and a trailing seven-day summary keyed by Beijing date, refreshed on sync, startup and date changes. Live counts reflect current reading state. No notification transport is installed.

## Module guide

- backend/db.py, migrations · local persistence
- backend/net.py, collectors.py, pipeline.py · requests, parsing, provenance and incremental updates
- backend/ranking.py, events.py, reports.py · scoring, clustering, analytics
- backend/imports.py, model.py, repos.py · untrusted text and optional enrichment
- backend/app.py, extra.py · HTTP contract, scheduling and host validation
- frontend/src/main.tsx, extra.tsx, style.css · reader and workspaces
- tests and frontend/browser-test.mjs · isolated checks

The production interface is built with npm run build from frontend. No external search, analytics or tracking script is embedded.
