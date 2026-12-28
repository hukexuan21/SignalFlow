# 本地阅读更新 · 草稿 / Local reading update · Draft

- “今日入库”按北京时间当天首次加入本地库的时间排列，排除已归档内容。文章可能早于今天发布。精选会标明入库时间范围，今天缺少合适内容时可显示近七天的高分未读文章。
- 首页 Drive 状态来自本地扫描和收到的批次。超过四小时未更新时，先检查桌面版与同步目录，再查看 Apps Script 的执行记录。旧批次本身不足以判断出错原因。
- 如果网页连不上，请双击原目录的 Start-SignalFlow.cmd。页面已打开时保留当前标签，等待自动重连。支持 Service Worker 且已访问过新版的浏览器，在本机服务离线时重新打开首页也能看到启动提示。恢复页不保存文章和笔记。

- 页面顶部 EN / 中文可即时切换界面。文章和笔记保留原文。设置中也可切换。
- “20 分钟”固定当天最多三篇。计时手动开始，可暂停。点开文章会标为已读，清单完成需要手动勾选。编号、进度和计时只留在当前浏览器。清除站点数据后清单会丢失。
- “学习专题”按标题、标签和摘要匹配财会、数据分析、自动化、商业和校园主题，显示匹配位置。结果可能交叉，不能据此断定文章质量或机会仍有效。
- “复习计划”按北京时间列出逾期、当天及后续日程，可选择日期。保存后日程在本机库中。未保存笔记仅在当前标签页暂存，关闭前请保存。遇到并发修改先对照、合并再保存。
- “核对来源”显示规范链接和采集时地址。域名数不等于独立证据数。复制引用前请核对作者、日期和原文。
- 云端同步页只反映本地收到的文件。执行与授权需在 Apps Script 中确认。部署见 [中文指南](cloud-deploy.zh-CN.md)。

## English

Today's arrivals use the local insertion date in UTC+8 and exclude archived items. Publication dates may be earlier. Highlights can fall back to recent unread articles. The Drive indicator reflects local receipts. Check Drive for desktop and the Apps Script execution history if the last batch is more than four hours old.

If the local server stops, run Start-SignalFlow.cmd in the original folder. Keep the current tab open to reconnect without losing in-page drafts. After visiting the updated site, supported browsers can show startup help when the home page is unreachable. The recovery worker stores no articles, notes or API responses.

Switch languages from the header or settings. Articles and notes retain their language. The 20-minute session keeps up to three IDs and progress in the current browser for the day. Start the optional timer and mark each item done separately from its read status.

Study tracks show keyword matches in public fields. Results can overlap. Schedule review dates in Beijing time. Save notes before leaving the tab. Reconcile conflicts with the saved version before retrying. Check source URLs and dates before using a draft citation. Different hosts can repeat the same report.

Cloud status reflects local files only. Check authorization and triggers in Apps Script.

## 隔离复测 / Isolated checks

After building the frontend, run from the project root with local Python dependencies, Node, and Edge installed.

```powershell
.\.venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests -q
node tests/cloud-runtime.mjs
node frontend/study-test.mjs
```

Browser tests use private directories under reports and an ephemeral loopback port. Script doubles run locally. Neither provides evidence of a real Google execution.
