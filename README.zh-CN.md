<img src="frontend/public/signal.svg" width="48" alt="SignalFlow">

# SignalFlow 信流

[English](README.md) · Kexuan Hu · [MIT 开源协议](LICENSE)

**v0.3.0** · 内置**一键中文自动翻译**（含本地独立 SQLite 缓存） · 可选 [中文云端部署教程](docs/cloud-deploy.zh-CN.md) · [本地测试报告](docs/cloud-tests.zh-CN.md) · [待确认清单与配额](docs/cloud-review.zh-CN.md)。Google 同步默认关闭。继续使用原目录中的启动器以保留本地知识库，首次升级会在本机备份旧版 v4 库。

**沿用 0.2 版功能** · 点击首页「20 分钟」，优先回看未读收藏、今日入库精选和低互动技术文，最多三篇。建议用 5 分钟扫读、10 分钟核对原文、5 分钟记录行动。未读与已收藏不受推荐评分门槛影响。来源可显示部分成功。导入支持最多 1000 条且不超过 2 MB。

从原始公开渠道收集资讯，按可解释的规则筛选，保留原文链接与来源记录。用笔记、复习日和实践反馈追踪信息带来的实际价值。

![真实采集后的 Windows Edge 首页](docs/overview.png)

[查看手机版截图](docs/mobile.png)

## Windows 启动

双击项目根目录的 **Start-SignalFlow.cmd**，浏览器打开 [信流](http://127.0.0.1:8765/)。网页就绪后启动器会退出，服务在独立的后台进程中运行。再次双击启动器可复用正在运行的服务。首次从纯源码启动需要 Python 3.14（SQLite FTS5）、Node 24 和网络。启动器使用项目内虚拟环境和已有前端构建。改动前端后重新构建。若需要前台运行，请在未启动服务时使用 `.\.venv\Scripts\python.exe scripts\launch.py`，按 Ctrl+C 正常退出。

无法连接时，双击原目录的启动器。可用 `.\.venv\Scripts\python.exe scripts\launch.py --check` 检查就绪状态并查看 `data/server-local-*.log`。Drive 桌面版不可用时仍能读本机库。支持 Service Worker 的浏览器在载入新版后，断线访问首页可显示启动指引，不缓存资讯或笔记。

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock
Set-Location frontend
npm.cmd ci --registry=https://registry.npmjs.org
npm.cmd run build
Set-Location ..
.\.venv\Scripts\python.exe scripts/launch.py
```

Docker 方案为 `docker compose up --build`，仅映射本机端口。当前机器未验证 Docker。其他系统可激活对应虚拟环境后运行 `python -m uvicorn backend.app:app --host 127.0.0.1 --port 8765 --no-access-log`。

## 第一次使用

1. **双轨内容分类（AI 前沿资讯 vs 大佬实用技巧）**：在「信息总览」和「全球发现」顶部可一键切换 **AI 前沿资讯**（大模型发布、GitHub 新开源项目、arXiv 论文）与 **大佬实用技巧**（实操教程、工作流、Prompt 技巧，并内置 Simon Willison、Ethan Mollick《One Useful Thing》、Latent Space、Lil'Log 等顶级实战大佬源），每条卡片自带「前沿 / 技巧」标识。
2. **一键中文翻译**：顶部导航栏默认开启「中文译文」总开关，自动将英文标题、简介、事件专题与 README 线索翻译成中文（保留 GitHub `owner/repo` 仓库原名方便检索），支持单条卡片与阅读详情随时切换原文，译文自动缓存在本地独立的 `data/translations-cache.sqlite3`，二次打开秒出。
2. **信息总览**展示今日入库、分数达标的跨来源精选，可能包括早前发布的内容。点标题看原文摘要、证据、置信度和历史。Ctrl+K 搜索，J/K 切换文章。
3. **全球发现**可以查看低分及摘要缺失的条目。批量勾选两条即可合并专题，人工拆分后不再自动合并。事件中的事实与争议由你核实。
4. **开源项目**按需读取提交和 README 线索。Stars 仅按同一项目有记录的日期比较。关注只保存到本地。如需持续观测，新增 GitHub 来源，配置为 `repo:owner/repo`。
5. **个人知识库**可筛选收藏夹、状态和标签，记录笔记、项目、复习日期。实践页仅呈现相关条目。收入、节省时间等由本人填写。导出当前筛选范围。
6. **Agent 收件箱**支持预览导入。外部模型没有自动互联。可复制[四份提示词](docs/agent-integration.md)。在**信息源管理**里启用或测试备用配置。定时任务只在服务运行时生效。
7. **系统设置**可调整权重和偏好。关闭学习可停止使用历史反馈，原始记录保留。分类和标签用 / 表达层级。简报与近七日复盘按北京时间生成，只保存在本地。

## 数据链路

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

[公开接口与状态](docs/data-sources.md)涵盖 GitHub、HN、DEV、arXiv、RSS/Atom。来源返回的时间或摘要缺失时页面会保留缺失状态。采集成功不保证内容最新，也不代表事实已核实。

[评分规则](docs/ranking-system.md)给来源、原创、实操、密度、匹配、时效、反馈分别分配 20、20、20、15、15、5、5 分。规则分与资料覆盖置信度分开展示。缺失项不计分，模型输出独立保存。

## 维护与限制

查看[架构](docs/architecture.md)、[接口手册](docs/api.md)、[OpenAPI](docs/openapi.json)、[隐私和备份](docs/privacy.md)、[测试方法](docs/testing.md)和[路线图](ROADMAP.md)。

默认仅限单人本机使用，无登录系统，数据库为本地明文。桌面、平板和手机支持响应式布局。回环地址不提供跨设备联网访问。新库没有历史快照，事件算法只比较最近 1,200 条。首页默认限制首批候选量。完整搜索、收藏和知识库仍会分页取回整个匹配集，长期大库需优化。推荐准确率缺少人工标注。

默认没有付费 API 或云服务账单。电脑运行、网络、电力及磁盘由使用者承担。本项目基于 [MIT License](LICENSE) 开源。
