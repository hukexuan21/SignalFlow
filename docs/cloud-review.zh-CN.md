# 授权前核对、配额与成本（草稿）

## 当前决定

目标为新增 **0 元**。普通采集只访问公开端点，不调用付费模型，不依赖 GitHub Actions、Grok Bot 或常开个人电脑。没有购买、绑卡、修改权限、创建云端资源或公开发布。个人账户剩余云盘空间、已有脚本占用和组织策略均缺失。只有现有免费额度足够时才能保持 0 元。额度不足时优先暂停或缩小采集范围，无自动付费路径。

## 必须逐项确认后再做的验收

- [ ] 确认只上传[主程序](../cloud/SignalFlow.gs)与[初始清单](../cloud/appsscript.json)到新建的私人脚本项目。禁止使用旧版全盘授权清单。
- [ ] 单独确认由本人运行 authorizeSignalFlow。仅接受 drive.file 和 script.external_request。目标是限定文件范围，不能自动排除存在其他应用创建的同名目录。先人工核对根目录。[Drive 文件级权限](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [ ] 确认创建 SignalFlow 私有根目录及五个子目录。核实没有外链共享，没有上传数据库、收藏、笔记、账号、密钥、导出或测试副本。脚本不扫描现有文件内容。
- [ ] 确认首轮公开采集及 JSON 写入。逐个对照[实测表](cloud-tests.zh-CN.md)，记录 Google 出口的 HTTP 状态、解析条数、失败原因、请求和耗时。尤其复核 GitHub 共享出口限流、HN 明细可用性、arXiv 间隔、XML 命名空间、规范地址和用户指定频道。
- [ ] 在 Drive 网页端检查批次与运行日志，对照本地下载结果。此时不启用本机同步。
- [ ] 单独确认本机连接专用目录并导入。核对原文、入库、重启复扫与本地接替规则。自动导入通过后才能进入触发器阶段。
- [ ] 经确认在同一项目添加[触发器脚本](../cloud/Trigger.gs)，用[触发器清单](../cloud/appsscript-trigger.json)更新 appsscript.json，单独授权 script.scriptapp，再单独确认后安装一个 3 小时时间驱动触发器。观察至少一个完整周期，检查运行人、实际间隔、异常及是否存在其他脚本重复请求。时间驱动任务会有偏移。[定时接口](https://developers.google.com/apps-script/reference/script/clock-trigger-builder) · [安装式触发器](https://developers.google.com/apps-script/guides/triggers/installable)
- [ ] 另行确认 Windows 登录自启。关机跨过一次执行时间，开机后核对文件云端时间、下载时间、入库统计、原文和本地备用列表。这一项仍未实测。
- [ ] 实际运行 24 小时后比对 Google 执行记录和本机页面的估算，对比 7 天实际存储增长。没有确认前不要改权限、清理原文件或开通付费服务。

## 每日参考估算

下表按个人消费账号、每天约 8 轮完整执行、不含人工补跑估算。限额由 Google 决定，可能变化，以账号实际情况为准。[Google Apps Script 官方配额](https://developers.google.com/apps-script/guides/services/quotas)

| 项目 | 配置或推算 | 个人账号参考上限 |
| --- | --- | --- |
| URL Fetch | 17 路各 1 次，HN 额外 10 个详情，共 27 次/轮，约 216 次/日。每加一个频道约增加 8 次/日 | 20,000 次/日 |
| 本脚本请求保护 | 单轮最多 60 次，8 轮合计至多 480 次，约占 2.4% | 多个脚本按用户共享 |
| 单次运行 | 250 秒调度预算，开始下一来源前留余量，慢写入和运行时中断仍可能超限 | 6 分钟/次 |
| 触发器运行 | 按每轮用满 250 秒算约 33 分 20 秒/日。即使每轮 6 分钟也约 48 分钟，未含其他脚本 | 90 分钟/日 |
| 时间触发器 | 1 个 | 每用户每脚本 20 个 |
| 脚本属性 | 每来源保留最近 160 个短摘要、少量条件请求头。默认正常每轮约 56 次属性操作，日约 448 次。长期更换来源会遗留旧键 | 50,000 次读写/日，单值 9 KB，属性库 500 KB |
| Drive API v3 | 正常每轮校验 6 个目录并新建 18 个文件，8 轮约 192 次方法调用，首次初始化及人工检查另计 | 单独计算，保持 Standard Tier，不开通付费层 |
| 文件量 | 默认每轮 17 份数据加 1 份日志，每日约 144 份，每年约 52,560 份 | 实际目录性能与可用空间待测 |

- [Drive API 配额及计费说明](https://developers.google.com/workspace/drive/api/guides/quotas)说明标准层不产生 Google Cloud 账单。页面请求数只统计 UrlFetch，未包含高级 Drive 服务方法。不要开通付费层。
- 18 路含示例频道的本地回放首轮约 161,481 字节，无变化的第二轮约 6,993 字节。假设每轮都达到首轮观测量，全年约 472 MB。实际容量受条目长度、更新量、日志、重试与其他文件影响，该数值不构成大小上限。Google 个人账号免费空间通常与 Gmail、相册共享，不能假设全可用。[Google 存储说明](https://support.google.com/drive/answer/2375123?hl=zh-Hans)
- 接口单次请求设 14 秒，网络异常和可重试服务端错误最多再试一次。遇到 403、429 或含 Retry-After 的服务端错误，本轮暂停该主机后续请求。每轮请求顺序执行，arXiv 请求至少间隔 3.3 秒。请求来自 Google 网络，匿名 GitHub 接口受出口 IP 等限制。[UrlFetchApp 参数](https://developers.google.com/apps-script/reference/url-fetch/url-fetch-app) · [GitHub 限流](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) · [arXiv 使用条款](https://info.arxiv.org/help/api/tou.html)
- 页面只能统计已抵达的最近 24 小时日志，无法查看账号真实余额、其他脚本、平台中断前未写日志的执行或 Drive 的剩余空间。Google 配额重置时间和本地滚动窗口可能不同。
