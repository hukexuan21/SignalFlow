# SignalFlow Web Edition（公网轻量版）部署与运维手册

本文档说明如何以 **0 元新增运营成本** 将 SignalFlow 公网版部署到 Cloudflare Pages，并通过 GitHub Actions 实现每 3 小时自动采集、翻译、质检与无感更新。

## 1. 架构与隔离原则

- **Local Edition（本地完整版）**：运行 `Start-SignalFlow.cmd`，使用 `frontend/dist-v03` + 本机 FastAPI + `data/signalflow.sqlite3`，保留全部私人知识库、笔记、论文拆解工坊与学习计划。
- **Web Edition（公网轻量版）**：由 `npm run build:web` 构建为纯静态目录 `frontend/dist-web`，仅读取 `/data/feed.json` 与 `/data/meta.json`；不包含任何 `/api/*` 请求、不含私人笔记、不含后台管理与写入接口。访客收藏与阅读历史仅保存在浏览器 `localStorage`。

## 2. 一次性免费配置（约 5 分钟）

### 第 1 步：在 Cloudflare 创建 Pages 项目
1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Pages** → **Direct Upload**，项目名建议填 `jofeie-signalflow`（免费子域名即为 `https://jofeie-signalflow.pages.dev`；原默认名 `signalflow.pages.dev` 已被第三方占用，备选：`signalflow-ai`、`signalflow-hu`）。
2. 复制右上角或 Overview 页面的 **Account ID**。
3. 前往 **My Profile → API Tokens → Create Token**，选择自定义模板，仅授予最小权限：`Account → Cloudflare Pages → Edit`，生成 `CLOUDFLARE_API_TOKEN`。
4. （可选）前往 **Analytics & Logs → Web Analytics** 添加站点获取免费 `token`（无需 Cookie、不收集个人隐私，默认不启用）。

### 第 2 步：在 GitHub 仓库配置 Secrets / Variables
打开 `https://github.com/hukexuan21/SignalFlow/settings/secrets/actions`：
- **Repository Secrets（加密）**：
  - `CLOUDFLARE_API_TOKEN`：刚创建的 Cloudflare API Token
  - `CLOUDFLARE_ACCOUNT_ID`：Cloudflare Account ID
- **Repository Variables（公开非敏感）**：
  - `SF_CF_PAGES_PROJECT`：`jofeie-signalflow`（与第 1 步实际创建的项目名保持一致）
  - `SF_SITE_URL`：`https://jofeie-signalflow.pages.dev`（或未来绑定的独立域名）
  - `SF_CF_ANALYTICS_TOKEN`：Cloudflare Web Analytics Token（可选，留空即不启用）

### 第 3 步：首次手动触发验证
合并并推送至 `main` 后，打开 GitHub **Actions → SignalFlow Web Edition — Sync & Deploy → Run workflow**，等待约 2 分钟完成首次公网部署。之后将每 3 小时（UTC `17 */3 * * *`）自动更新。

## 3. 质量门禁与故障回滚

- **自动防覆盖**：当健康信源 `< 4` 个、总条目 `< 25` 条，或条目数较上一轮骤降超过 `60%` 时，`scripts/build_public_feed.py` 返回退出码 `2` 并中止部署，线上仍保留上一版正常站点，同时自动在 GitHub 仓库创建/评论提醒 Issue。
- **长期停更检测**：`.github/workflows/web-stale-watchdog.yml` 每天自动检测线上 `/data/meta.json` 的更新时间，若超过 12 小时未更新即自动开 Issue 预警。
- **一键回滚**：在 Cloudflare Pages → `jofeie-signalflow` → **Deployments** 列表中，找到任意历史正常版本点击 **Rollback to this deployment**，5 秒内生效。

## 4. 免费额度核查（2026）

| 平台 | 免费额度 | 本项目预计用量 | 费用 |
| :--- | :--- | :--- | :--- |
| **GitHub Actions**（公开仓库） | 公开仓库标准 runner **无限免费分钟** | 每 3 小时运行 ~2 分钟（约 480 分钟/月） | **\$0** |
| **Cloudflare Pages** | 无限站点流量、无限带宽、500 次构建/月（Direct Upload 不受 Git 构建次数限制） | 约 240 次/月 Direct Upload | **\$0** |
| **Cloudflare Web Analytics** | 免费无 Cookie 流量统计 | 全站访问统计 | **\$0** |
| **GitHub API（`GITHUB_TOKEN`）** | 1,000–5,000 次/小时 | 每 3 小时仅请求 2 次 | **\$0** |
