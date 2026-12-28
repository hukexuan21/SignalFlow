# Testing · Draft

## 2026-12-28 · 本机恢复验收 / Local recovery checks

58 项 Python 测试、脚本模拟、隔离浏览器测试和 Windows 重复启动验证通过。两个并发启动器和后续一次重复启动只产生一个监听进程。停掉隔离服务后，支持恢复页的浏览器显示启动说明，Cache Storage 为空。未重启电脑，未把模拟测试作为云端定时执行的证据。

The isolated browser suite exercises the feed, bilingual layouts, the arrivals filter, missing analytics, recovery after a failed first request and startup guidance while an isolated server is stopped. A public batch replay verifies duplicate handling. The Windows launcher was also checked after its parent process exited. Login after reboot and an actual Google scheduled run require separate observation.

Use the root of the local checkout after building the web client.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe scripts/verify.py
node frontend/browser-test.mjs
```

The first command uses isolated SQLite directories under reports. Its fixtures exercise deduplication, same-topic and conflicting-body matches, filtering unsafe addresses, malformed input, manual split locks, weights, feedback history, persistence, search, Agent file formats, watching, simulated outages, daily counts and online backups. Intentional timeouts and simulated model unavailability use synthetic records. Run `python scripts/audit.py` for an isolated stress pass. It stores raw metrics under reports/audit in a new directory and never calls a model over the network.

The second command reads local observations and computes warm processing medians on that machine. Label the ten reported IDs in a private data/relevance.json object using string IDs and Boolean values to calculate Precision@10 for this **rule-score ordering**. Do not extrapolate that number to the personalized mixed feed. For independent dedup and event precision, label candidate pairs and negative controls without seeing the model decisions. Record true positive, false positive and false negative pairs before reporting rates.

The third command needs installed Edge and a populated library. It copies the selected database into a private test folder, disables automatic sync and drives a headless browser on an ephemeral loopback port. Set SF_DATA to a populated private replay directory to avoid copying the live library. Keep screenshots and database copies out of Git. For an entirely synthetic reader test run `node frontend/study-test.mjs`. See [reader update](reader-update.md).

For the optional Windows replay, use an offline SQLite snapshot at reports/audit/original.sqlite3 (created by the backup utility). The script assumes an existing readable feed. Run `node frontend/audit.mjs` with port 18772 free. For the baseline comparison, place a matching previous source tree and its compiled frontend under reports/audit/v1 and add --before to use port 18771. Both use separate private copies and add 1,000 synthetic links. Never publish replay artifacts.

To check an actual source, use the Source page's individual test action. A successful empty 304 differs from a rejected feed. Collectors write run durations including network waits. Network and processing times must be reported separately.

For a clean reproduction, copy only the versioned source manifest into a new directory, install the lockfiles, build, then run with SF_TEST=1 to suppress automatic network requests. Confirm that the homepage and API respond and that no synthetic records appear. Test with public data only after an explicit choice to enable polling.
