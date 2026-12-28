# SignalFlow 0.3 ｜ 从零开始配置云端采集（草稿）

**本页仅为待确认的操作说明。** 正式服务升级、上传脚本、Google 授权、云端写入、本机导入、触发器和登录自启逐步确认。本次没有执行这些操作。使用本目录新版文件，旧压缩包中的全盘权限清单已停用。全程无需发布网站、开放端口或填写模型密钥。

## 1　先确认使用的是原有知识库

1. 在原项目目录找 `Start-SignalFlow.cmd` 和 `data`。如果设置过 `SF_DATA`，以原来的目录为准。源码压缩包没有个人数据。直接打开另一份解压目录会得到另一个工作区。
2. 如果旧服务仍在运行，先在原启动窗口按 Ctrl+C 正常退出。启动器遇到其他版本占用 8765 会提示，避免两个版本同时操作一个库。不要强行结束不明进程。
3. 双击原目录的 [Start-SignalFlow.cmd](../Start-SignalFlow.cmd)。首次从 v4 升级会先用 SQLite 在线备份在本机 `data/backups/before-v5-时间.sqlite3` 留一份副本，然后新增 v5 同步表和观测时间字段。备份失败会停止升级。检查 [本机网站](http://127.0.0.1:8765/) 的知识库、收藏、笔记和左侧「云端同步」。新版 Windows 启动器在服务就绪后自动退出，后台服务继续运行。全新安装环境见 [中文说明](../README.zh-CN.md)。
4. 暂时不接云端时到此即可。默认路径为空，原有本地采集和 Agent 收件箱照常使用。项目、备份、导出和 .env 必须位于所有云同步目录之外。

## 2　审核脚本和账号权限

只有明确同意上传脚本后，才在浏览器打开 [Apps Script](https://script.google.com/home)，使用你自己控制的账号新建独立项目，名称可用 SignalFlow。不要共享项目，不要建立 Web 应用。

1. 将 [SignalFlow.gs](../cloud/SignalFlow.gs) 的**全文**复制到新项目的 Code.gs 编辑区。只保留这一份主程序，避免重复定义。不要上传本地项目文件夹。
2. 点左侧齿轮「项目设置」，勾选在编辑器中显示 appsscript.json。回到编辑器，在这个新项目的清单文件里填入 [appsscript.json](../cloud/appsscript.json) 全文，保存。参见 [Google 清单说明](https://developers.google.com/apps-script/concepts/manifests)。
3. 首次只使用 appsscript.json，核对高级服务 Drive v3 与两项权限。drive.file 允许访问应用创建的或由用户明确交给应用的特定文件。script.external_request 用于公开来源请求。不要预先使用后续触发器清单。上传时不要运行任何函数。若仍显示整个云盘读写，暂停并核对清单，不接受额外权限。[Google 权限说明](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
4. 单独确认授权后，由本人在 Apps Script 选择 **authorizeSignalFlow** 并点击运行。核对账号与 Drive 桌面版一致，检查授权页，按需由本人同意上述两项。此函数不创建目录、不采集、不写文件。若看到组织限制或无法核实的警告，停止，不绕过提示。
5. 顶部 `CHANNELS` 默认是空数组。要加 YouTube，把已确认的公开频道 ID 放进数组，例如 `const CHANNELS = ["UC_x5XG1OV2P6uZZ5FSM9Ttw"];`。这只是测试示例。只填以 UC 开头的 24 位 ID，不填频道昵称、Cookie 或私人订阅列表。[YouTube 频道订阅说明](https://developers.google.com/youtube/v3/guides/push_notifications)
6. 增加公开项目可编辑 `EXTRA_GITHUB`，例如 `["repo:owner/project","release:owner/project"]`，将占位名称换成实际项目。用 `DISABLE` 按目录中的完整名称停用来源，例如 `["Hacker News"]`。用 `ENABLE` 选择默认关闭的内置来源。来源合计限 1–26 个。其他自定义 RSS 继续在本地信息源管理中添加。

## 3　授权后先手动运行一次

1. 单独确认创建目录之前，请在网页「我的云端硬盘」根目录确认没有同名 SignalFlow 文件夹。drive.file 无法可靠看见其他应用或用户创建的同名目录。发现同名目录时停止，不接管或删除。确认无冲突后，在原脚本项目运行 **setupSignalFlow**。脚本为根目录与五个子目录预留 ID，按 ID 校验归属、私有标记与父子关系。勿清空脚本属性或复制为新项目后重新初始化。
2. 在「我的云端硬盘」查看以下结构。保持为私有目录。不要把本地项目、SQLite、密钥或导出文件拖进去。

| 目录 | 用途 |
| --- | --- |
| SignalFlow/incoming | 每个来源每轮独立批次，文件名为 UTC 时间戳和随机 ID。没有变化也有状态记录 |
| SignalFlow/logs | 每轮一份来源结果、请求数、耗时及未执行数量 |
| SignalFlow/agents | 预留给公开资料的 Agent JSON，禁止包含私人资料 |
| SignalFlow/processed | 预留给今后经确认的公开批次归档。本机回执已在 SQLite，无须移动原文件 |
| SignalFlow/backups | 仅预留公开数据备份空间，禁止放知识库和本机备份 |

3. 需另行确认公开采集和云端写入。运行 `collectSignalFlow`，查看编辑器「执行记录」及 logs。默认 17 个来源全跑完预计产生 17 份批次和 1 份日志。逐个检查 status、error、delta 和 pending。部分成功不能当成全部成功。若没有任何完整成功来源，脚本不会首次放行触发器安装。
4. 不需要点「部署」。先完成下面的本地导入验证，再安排定时器。

## 4　把云端 JSON 下载到本机

1. 确认允许安装或登录后，使用 [Google Drive 桌面版](https://support.google.com/drive/answer/10838124?hl=zh-Hans)。只选择需要的账号。**不要**把 SignalFlow 项目或 data 目录加到「我的电脑」备份列表。
2. 在资源管理器打开云端建立的 SignalFlow 目录，等待五个子目录出现。可以使用已有镜像，或在流式模式下让该专用目录离线可用。镜像整个云盘可能占用大量本机空间。更改文件会同步到其他设备，请先看 [Google 的同步说明](https://support.google.com/drive/answer/13401938?hl=zh-Hans)。
3. 在资源管理器地址栏单击并复制完整路径，选择 **SignalFlow 这一层**。不能只选择 incoming，也不能填浏览器网址、网络共享路径、符号链接或整个云盘。
4. 在网站左侧「云端同步」粘贴路径，点击「保存并导入」。另一种入口是双击 [Configure-Drive.cmd](../Configure-Drive.cmd)，粘贴路径，输入 YES。任选一种。使用命令行配置后等下一轮或点「立即检查」。该工具不会登录账号。
5. JSON 修改时间距现在需满 20 秒，每轮最多处理 128 个新文件。正常空闲时约 58 秒检查一次；采集耗时或积压可能延后。刚启动若文件还在同步，会短暂等待再试。对照原文链接和各来源状态，再点一次「立即检查」，没有新文件时本次新增应为 0。

![隔离回放的桌面截图](cloud-desktop.png)

[手机宽度截图](cloud-mobile.png) · 截图来自隔离目录和真实公开响应回放，不能据此判断账号已连接。

## 5　确认后开启每三小时自动采集

仅在本地自动导入验收通过后，单独确认上传[触发器脚本](../cloud/Trigger.gs)到同一项目的新增 Trigger.gs 文件，并更新云端清单。使用[触发器阶段清单](../cloud/appsscript-trigger.json)全文替换原 Apps Script 项目中的 appsscript.json。新增 script.scriptapp，允许管理此脚本的触发器。再次确认授权后，由本人运行 authorizeTriggerAccess 并核对新增权限。此函数不安装触发器。最后单独确认创建一个触发器，再运行一次 installThreeHourTrigger。在左侧「触发器」核对函数为 collectSignalFlow，时间驱动、每 3 小时。安装函数不会重复创建同名处理器，也不会自动改写已有的错误周期。只用同一位所有者操作。实际触发时间可能有偏移。[Google 时间驱动触发器](https://developers.google.com/apps-script/guides/triggers/installable)

关机跨过一次计划运行，开机登录后先看 logs 的时间，再看本机导入时间。只有跨关机验收通过，才能确认整条链路可用。触发器尚未安装时，关机期间没有自动采集。

**登录后自动启动是可选的 Windows 设置。** 需单独确认。让 Drive 桌面版在登录时启动。按 Win+R，输入 `shell:startup`，在打开的当前用户启动文件夹里新建指向原项目 Start-SignalFlow.cmd 的快捷方式。仅放快捷方式。下次登录时它会启动本地服务并打开浏览器。没有设置这一步时，需要自己打开 SignalFlow，启动后仍会自动扫描。[微软启动项说明](https://support.microsoft.com/en-us/windows/configure-startup-applications-in-windows-115a420a-0bff-4a6f-90e0-1934c844e473)

## 6　排查与安全暂停

- **停用本机同步**会停止读目录，保留历史数据。云端独立运行。已确认要暂停云端时，可在已授权的脚本里把 `PAUSED` 改为 true 并保存，后续触发会直接返回，触发器本身仍存在。无需删除数据。
- **目录不可用**时检查是否已登录、文件是否已下载、五个目录是否齐全、路径是否与 SF_WATCH 冲突。本机已有数据可继续读。普通本地来源和云端成功来源的接替规则见[测试报告](cloud-tests.zh-CN.md)。
- **隔离**采用本机回执标记，原文件不动。检查格式、时区、链接和 2 MB 上限。修正后使用新文件名及新批次 ID。不要直接重写旧批次。磁盘或数据库临时失败会留待重试。
- **HTTP_403 / HTTP_429** 时等待并降低请求频率。TIMEOUT 表示请求超时。NETWORK 表示网络故障。EMPTY、FORMAT 和 INVALID_ITEMS 说明结构或内容需要复核。WRITE 需检查云盘空间、目录 ID 和写入权限。BUDGET 表示本轮保护阈值已到。
- **恢复旧版**前先关闭服务。按[本地恢复说明](privacy.md)把迁移前备份恢复到新目录，配合保留的旧版源码使用。不要让旧程序直接打开已升级的库。

命令行参数、数据格式及开发接入见 [技术说明](cloud.md)。[授权前清单与费用](cloud-review.zh-CN.md)
