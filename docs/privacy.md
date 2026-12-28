# Privacy, backup and recovery · Draft

Only run on a trusted local computer. The single-user backend has no login, TLS termination or disk encryption. It accepts localhost/127.0.0.1 Host values, requires a same-origin JSON client header for writes, and refuses cross-site browser requests. Other local programs with user access may still read data. Do not expose this port publicly. Docker maps its container listener only to the host loopback port.

The database, WAL, logs, environment, virtual environment, builds, reports, test snapshots and local project notes are ignored by Git. Exports may contain private information. Keep them outside the public source tree. Do not publish a complete working-directory archive. Audit screenshots before sharing.

Requests to public sources reveal normal network metadata and configured public queries. Raw private browser data and login sessions are not used. Custom feeds require HTTPS on 443 and public DNS addresses, checked on every redirect with connection pinning. The fixed built-in host allowlist accommodates 198.18.0.0/15 synthetic IPv4 mappings observed with the local network proxy, under normal TLS certificate validation. Custom hosts with equivalent fake DNS answers will be refused. Do not disable checks to import those feeds. Links opened manually are handled by the browser. Follow [OWASP guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) when extending adapters.

## 本地备份和恢复

从项目根目录执行。备份通过 SQLite 在线备份 API 生成独立文件。恢复到新建文件夹，拒绝覆盖已有目标。原库保留。

```powershell
.\.venv\Scripts\python.exe -m backend.backup
.\.venv\Scripts\python.exe -m backend.backup --restore "data\backups\YYYYMMDD-HHMMSS.sqlite3"
```

将示例名替换为实际备份文件。要切换数据库，结束原服务后，在本地 .env 填入 SF_DATA 指向恢复命令输出的父目录，重新启动。默认数据库位于 data/signalflow.sqlite3。密钥和 .env 需单独保管。请勿用文件复制替代正在写入的 WAL 数据库备份。

## 模型和目录

SF_WATCH 默认空白。不要指定整个个人同步盘。设置前请阅读[收件箱协议](agent-integration.md)。外部数据只作为文本渲染。导入不会自动访问原文。模型接口默认禁用。没有会员额度假设。

只有在决定使用自己的本地或 OpenAI 兼容服务后，才在未跟踪的 .env 设置 SF_MODEL_URL（完整 chat/completions 端点）、SF_MODEL_NAME 与可选 SF_MODEL_KEY。使用 `python -m backend.model 记录编号 分析模式` 会先显示目标、模型和将发送的原文摘录。每次需明确键入 SEND 才会调用。可能发生第三方数据传输及费用。本次交付未调用任何模型端点。无自动发布或邮件通知。

## Optional Drive bridge · 0.3 draft

Keep the entire workspace and all private data out of Drive. Only public batches, public Agent material and operational timestamps belong in the dedicated tree. Drive writes and trigger installation require your approval. Treat any editor of the folder as a potential data producer. Local receipt digests do not authenticate a sender. A directory change, quota exhaustion or a delayed download may cause temporary parallel polling. See [the bridge contract](cloud.md) and [权限与费用核对](cloud-review.zh-CN.md).
