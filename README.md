<img src="frontend/public/signal.svg" width="48" alt="SignalFlow">

# SignalFlow · 信流

[简体中文](README.zh-CN.md) · Open-source local intelligence reader by Kexuan Hu · [MIT License](LICENSE)

**v0.3.0** · Built-in **Chinese Auto-Translation** with local SQLite cache · Optional [Apps Script & Drive bridge](docs/cloud.md) · [Chinese setup](docs/cloud-deploy.zh-CN.md) · [Local tests](docs/cloud-tests.zh-CN.md) · [Release gates and quotas](docs/cloud-review.zh-CN.md). Google sync is disabled by default. Use the existing local directory to retain your library.

From version 0.2 · The 20-minute view prioritizes a saved unread item, current arrivals and a low-engagement technical article when available. Saved and unread tabs include low-scoring items. The source log distinguishes partial success from complete runs.

Discover, rank, inspect and organize useful information from global AI and developer communities. Start with an original source, inspect the evidence behind its score and record whether it helped in practice.

![Local reader with real collected entries](docs/overview.png)

[Mobile screenshot](docs/mobile.png)

## Run locally

Use Python 3.14 with SQLite FTS5 and Node 24 with npm. On Windows double-click **Start-SignalFlow.cmd**. The first source checkout needs the Internet for dependencies. The launcher reuses the installed virtual environment and existing web build. After editing the frontend, rebuild it. The console launcher exits when the independent local server is ready. Reopen the same launcher to reuse it. Use `.\.venv\Scripts\python.exe scripts\launch.py --check` to verify readiness. For an interactive foreground session run `.\.venv\Scripts\python.exe scripts\launch.py` before any other instance, and press Ctrl+C to stop it. The recovery worker provides instructions on failed home navigations without caching articles, notes or API responses.

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock
Set-Location frontend
npm.cmd ci --registry=https://registry.npmjs.org
npm.cmd run build
Set-Location ..
.\.venv\Scripts\python.exe scripts/launch.py
```

Open [the reader](http://127.0.0.1:8765/). For other platforms, use the equivalent virtual environment executable and run `python -m uvicorn backend.app:app --host 127.0.0.1 --port 8765 --no-access-log` from the repository root after building the web client. A draft Docker configuration is supplied for `docker compose up --build`. Docker was not tested locally.

## Reading workflow

- **Dual-track filtering (`AI Frontier` vs `Expert Tips`)**: Quickly switch between frontier releases/papers/repos and hands-on workflows, tutorials, prompts, and builder blogs (including Simon Willison, Ethan Mollick's One Useful Thing, Latent Space, and Lil'Log).
- **One-click Chinese translation**: Global top-bar toggle (on by default in Chinese UI), per-card translate button, and reader original/translated switch. Keeps GitHub `owner/repo` names intact while translating English titles, summaries, and README cues, persisted in an isolated local SQLite cache (`data/translations-cache.sqlite3`).
- Review today's locally collected picks. Discover shows the broader feed. Use Ctrl+K to search and J/K to navigate. Open a source link to verify the excerpt.
- Save an article, write a note, set a review date and log the actual outcome. Export a filtered selection from Library or Practice.
- Compare a repository's observed star counts, fetch README cues on demand, or group related records from Discover. Check suggestions before treating them as related.
- Import reports from independent assistants through Agent Inbox. No personal accounts or model subscriptions are connected.

## How it works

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

[Adapters](docs/data-sources.md) cover GitHub, Hacker News, DEV, arXiv and RSS/Atom. A successful request may contain older material. Some sources supply only titles. Separate provenance from factual verification.

[Rules](docs/ranking-system.md) allocate 20 / 20 / 20 / 15 / 15 / 5 / 5 points to source, originality, actionability, density, fit, freshness and engagement. Missing evidence earns no points. A confidence indicator records coverage. AI output stays separate.

See [architecture](docs/architecture.md), [API](docs/api.md), [OpenAPI](docs/openapi.json), [Agent prompts](docs/agent-integration.md), [privacy](docs/privacy.md) and [tests](docs/testing.md). Run `python -m unittest discover -s tests -v` with the virtual environment active.

## Boundaries

For one local user. No authentication, no public hosting, no automatic external messages. Data is unencrypted on disk. Sync runs while the server is up. History starts at first observation. The initial overview requests a bounded pool. Full search, saved and library views still page the complete matching collection into memory, and event matching considers the latest 1,200 records. Scores are explainable heuristics. Independent accuracy labels are missing. See the [roadmap](ROADMAP.md) before scaling up.

The default workflow uses free public interfaces without model API bills. Internet access, disk and electricity remain local costs. Released under the [MIT License](LICENSE).
