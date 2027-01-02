# TrainBuddy 开发接手指南

更新：2027-01-02。当前工作区在 `main`，代码记录到 [V1.48](releases/V1.48.md)。未特别指定分支时，协作仍沿用已有 `main`；用户指定 `srz_release` 或 `hyy_release` 时使用已有分支，不自行新建。先读本文，再读 [V1.48 MySQL 与 CDN 后端改造](design-archive/V1.48/README.md)、[改造计划](backend-mysql-cdn-plan.md)、[V1.47 教练上课时间规则](design-archive/V1.47/README.md)、[V1.46 教练学员页概览与移除学员档案](design-archive/V1.46/README.md)、[V1.45 课后记录实时出字与停止关闭](design-archive/V1.45/README.md)、[V1.44 课后记录 Qwen 实时出字](design-archive/V1.44/README.md)、[V1.43 课后记录上下卡片](design-archive/V1.43/README.md)、[V1.42 每日记录回看窗口](design-archive/V1.42/README.md)、[V1.41 课后记录、工作台与玫瑰金](design-archive/V1.41/README.md)、[V1.40 页面配色](design-archive/V1.40/README.md)、[V1.39 本阶段汇总](design-archive/V1.39/README.md)、[V1.38 计划草稿拦截与编辑页](design-archive/V1.38/README.md)、[V1.37 计划生效时间](design-archive/V1.37/README.md)、[V1.36 教练自然周课表](design-archive/V1.36/README.md)、[V1.35 冗余清理](design-archive/V1.35/README.md)、[V1.34 教练学员转盘](design-archive/V1.34/README.md)、[V1.33 训练页与进展节奏](design-archive/V1.33/README.md)、[V1.32 学员约课](design-archive/V1.32/README.md)、[V1.31 弹窗与首页叠层](design-archive/V1.31/README.md)、[V1.30 首页搭子](design-archive/V1.30/README.md) 与 [V1.27 品牌色](design-archive/V1.27/README.md)。动作库仍为固定搜索、左侧分类、顶部器械和双列卡片，结果分页由内部 scroll-view 触底驱动，不能只依赖页面 onReachBottom。选择动作页里，「常用动作」只统计公开目录动作，忽略旧预设库短 ID（如 squat / hip_thrust），并以动作库卡片展示示范图和器械。分页查询使用末尾 bodyPart，视口分类 activeBodyPart 仅用于导航高亮；sectionHistory 保存已完成分类，不要将两者混用。关键词搜索不自动跨分类。本文件记录接手步骤，不代表生产发布验收。早期 V1.3–V1.6 的设计细节仍在对应归档里。

## 新电脑第一次启动（Windows PowerShell）

准备 Git、Node.js（已验证 v24.22.1）、随 Node 安装的 npm、微信开发者工具。当前引擎声明 >=18，但本轮没有验证全部 Node 版本。GitHub 私有仓库需要你自己的已有访问权限；不要把密码或令牌写进仓库。

```powershell
git clone https://github.com/tracetocoast/TrainBuddy.git
cd TrainBuddy
git switch srz_release
npm ci --prefix server
docker compose -p trainbuddy up -d mysql
node scripts/start-local.cjs
```

macOS 使用同一条 `node scripts/start-local.cjs`。健康检查可改为 `curl -fsS http://127.0.0.1:8787/health`。

保持该终端运行。另开终端在仓库根目录检查：

```powershell
Invoke-RestMethod http://127.0.0.1:8787/health
```

应返回 ok=true、service=trainbuddy-api、db=mysql。首次使用空库会自动建表并生成演示数据；不需要先执行 seed/reset。工作机已有 `server/data/store.json` 时不删除、不重置；如需迁入旧 JSON，运行 `node server/src/db/import-store-json.js`。公开动作示范图可运行 `node scripts/import-exercise-images.cjs` 同步到本地对象目录或已配置的 COS。换电脑不会自动带走旧电脑的本地数据库、缓存和登录会话。

首次离线依赖安装需要 npm 镜像可达；失败先检查公司代理或 registry。npm ci 在 server 中运行（或使用上面的 --prefix），根目录没有 package.json。端口占用时先确认哪个进程在用，勿随意结束其他服务。重启后仍需运行上述启动命令，目前没有安装系统开机服务。

## 微信开发者工具

1. 导入仓库根目录，读取根目录 project.config.json，miniprogramRoot 为 miniprogram/。
2. 仓库 AppID 是游客占位符，不是有效的正式项目身份。使用你有开发权限的小程序 AppID，并在工具中完成微信登录；AppID 与服务端正式微信登录配置应一致。不要复制旧电脑的登录缓存、AppSecret 或开发者私钥。
3. 本地调试时由开发者在工具的本地设置启用“不校验合法域名”等开发选项；该选项不代表正式发布可使用 HTTP。
4. scripts/start-local.cjs 按当前电脑网卡生成 miniprogram/config.generated.js；该文件被 Git 忽略，不能复制旧电脑 192.168.x.x 地址当固定配置。然后点击编译。
5. 网卡选错或使用多网卡时，在启动终端设置 `$env:TB_DEV_HOST='当前电脑局域网IP'` 后运行脚本。手机与电脑连同一 Wi-Fi，手机浏览器先访问该 IP 的 /health；必要时由开发者检查本机防火墙。
6. 开发、体验、正式地址由 config.generated.js 的 develop/trial/release 配置；trial/release 需要真实 HTTPS API，空值不会自动变成可用生产环境。不要把 localhost 写死到业务页面。

登录页可使用本地演示账号验证界面。教练入口必须是已授予教练角色的账号；学生不能靠切换按钮自升权限。双角色从首页头像进入个人中心切换。

## 环境与数据

- 没有 .env 也能启动本地演示 API。默认 AI_PROVIDER=unavailable，VOICE_ASR_PROVIDER=mock；界面存在不代表真实 AI/ASR 已开通。
- 如需环境文件，复制 server/.env.example 为 server/.env，仅填写自己的授权配置。真实微信登录、图片和语音供应商密钥只放服务端；不要发到聊天、客户端或 GitHub。此次没有迁移或配置旧电脑密钥。
- 当前默认是 Node.js/Express＋Docker MySQL（本机端口 3307）。旧 `server/data/store.json` 只作备份，不再作为运行时存储。媒体默认 `MEDIA_STORAGE=local`；配置腾讯云 COS 密钥后才走真实对象存储和 CDN。历史部署讨论和独立分支文档不能替代当前运行证据。
- .env、server/data、node_modules、config.generated.js、project.private.config.json 不随 Git 同步。需要真实历史数据时单独做授权备份与恢复，不用演示数据覆盖。
- project.config.json 若被本机工具修改，提交前用 git diff 检查；不要顺手把全部本机设置上传。

## 验证与日常协作

```powershell
git status --short
git pull --ff-only origin srz_release
node --test --test-concurrency=4 server/test/*.test.js
node scripts/check-interaction-build.cjs
```

拉取前先检查未提交内容。ff-only 失败表示分叉，先审查差异，不强推或覆盖。测试为每个用例创建独立 MySQL database 并启动本机端口；系统或沙箱拦截临时文件/监听时记录环境失败，不把它当业务通过。编译脚本默认读取官方微信编译器：Windows 为 `wcc.exe`/`wcsc.exe`，macOS 为 `wcc`/`wcsc`。安装位置不同时设置 `WECHAT_COMPILER_DIR` 为对应的 `wcc-exec` 目录。

本轮干净副本：npm 10.9.2 安装锁文件依赖成功（72 包），165 项测试通过，35 WXML/41 WXSS 编译成功；不含本机密钥和已有业务数据。真实手机、弱网、录音中断和完整多尺寸验收仍未完成。

日常在当前 `srz_release` 上继续；未指定分支时沿用已有 `main`，用户明确要求 HYY 时使用已有 `hyy_release`，不自行新增分支。每版提交同时维护 docs/releases/V版本号.md 和 docs/design-archive/V版本号/，说明具体改动、测试及未验证事项。前端改完同步微信开发者工具。某次任务明确禁止推送时遵守该次限制。

## 文件地图及协作边界

| 区域 | 入口 | 接手要点 |
| --- | --- | --- |
| 三导航与角色 | components/bottom-nav、utils/role、utils/guard | 教练工作台/学员/日程，学员首页/训练/进展；权限由服务端授予 |
| 品牌与皮肤 | components/brand-logo、styles/tokens.wxss、styles/skin-dark.wxss、styles/skin-rose.wxss、utils/theme.js | 圆形头盔标志；白金为白底黑字配驼金青铜，黑金为近黑底，玫瑰金为浅粉底配玫瑰金强调。个人中心可切换三套皮肤。减少动效的开关在个人中心 |
| 教练记录 | pages/record、utils/speechComposer、utils/liveAsr | 从学员页或今日课程进入，不再在课后页选学员。页面是上下卡片：上方按计划查看当天动作和组次，下方固定语音/文字点评。Qwen 通道下说话时经 `/api/v1/voice/live` 实时出字；个人账号不依赖微信同声传译插件。完成后可选用现有提示词生成 AI 总结，再发布给学员。工作台不再放「记录训练」入口。 |
| 学员页概览 | pages/students、utils/studentOverview、bodyMeasurementService | 概览与计划只为当前选中学员加载，切换学员后丢弃旧响应。`GET /coach/students/:id/body-summary` 需独立授权 `body_metrics`，只返回最近体重、体脂及较上次变化；完整测量仍仅本人可见。本周目标只统计 once/weekly/monthly 计划，permanent/range 每天开放，不计入目标。课后评价区固定 300rpx，同日多条记录在区内切换 |
| 学员档案（已移除） | 原 pages/student-profile | 页面与学员页「档案」按钮已删除，工作台学员卡片改跳 pages/students。共享日记与饮食点评的服务端接口和数据保留，教练端暂无入口 |
| 工作台/日程 | pages/home、booking、schedule-rules | 工作台保留今日课程、待确认、已完成，并统计今日待跟进、超一周未上课和本月新增学员。学员状态概览默认前 3 人，优先展示最近有锻炼记录的学员，查看更多进入学员页。原辅助工具改称快捷入口。学员页内容横向铺满；右侧转盘以覆盖层弹出，毛玻璃只作用在圆盘区域，不再挤窄布局。教练日视图看当天时间轴，周视图看自然周课表摘要；待确认不是预约成功。日程页「上课时间」可编辑周规则和日期例外，保存前核对待确认、已确认和上课中的课程，已有课不会被自动取消。演示排班仅 develop 且 demo=1 的显式入口 |
| 体态 | pages/ai?tool=posture | 直达模式；照片仍归当前登录账号，不自动变成所选学员的照片或评估 |
| 动作库 | pages/exercises、exercise-detail、server/src/data/exercise-catalog.json | 公开目录 800+；筛选分页；示范图走自有媒体地址或 CDN；自定义动作不进公开列表。选择动作页的常用动作忽略旧预设短 ID，并沿用动作库卡片 |
| 样式 | styles/tokens、styles/skin-dark、styles/skin-rose、页面 WXSS | 白金 / 黑金 / 玫瑰金语义色；不靠连续追加覆盖修样式 |
| API 与数据 | server/src/routes、services、store、db；miniprogram/services | 业务数据在 MySQL。课后记录改为读取学员当天训练；绑定教练可修正已完成组的重量和次数，并通过 `/sessions/:id/coach-review` 发布点评。旧课后训练表接口仍保留，但新页面不再创建。用户图先申请上传再直传对象存储。 |
| AI/语音协作 | server 的供应商、Prompt 与 ASR 模块 | 若芷负责的接口和 Prompt 不在前端视觉调整中顺手修改；真实服务验收单独记录 |

## 下一步先解决什么

### 微信工具白屏：Babel 辅助模块加载失败

2026-11-04 本机复现 `@babel/runtime/helpers/arrayWithHoles.js is not defined`，界面白屏，但官方 WXML/WXSS 与 JS 语法检查通过。使用工具官方 CLI 关闭当前项目再重新打开后，实际学员列表恢复，控制台未再显示该红色错误；API /health 正常。此结果表明项目重载可以恢复本次异常，尚不能断言所有同类错误都仅由缓存引起。

遇到同类问题先记录第一条红色错误，检查 miniprogramRoot、当前导入目录、工具版本及编译结果，再关闭并重开项目。不要为修复编译产物而清空业务数据或登录缓存，也不要直接修改业务流程或上传本机配置。若重开仍失败，继续检查模块路径和增强编译器输出。

**P0：新课次复用旧 session。** createCoachDraftSession 的固定 cdraft_学生ID 键会命中 24h 响应缓存；还存在草稿恢复语义。前端已补最新 GET，避免已完成记录伪装草稿，但这没有解决创建下一次记录。先按 [接口提案](design-archive/V1.3/audit-plan.md)确认“创建意图、恢复草稿、修订、并发、TTL”再实现，不用时间戳重进就乱建记录。新增真实 HTTP 测试复核了缓存重放和最新查询契约，没有把该问题标为修复。

**P1：同步前自动完成 pending。** record 页先逐组 PATCH done 再 finalize，可能记入未实练组，也可能只完成了一部分就失败。本轮仅逐项披露后果，未改业务规则；需要服务端确认状态语义与事务边界。

随后做真实微信与手机验收：新建有效课次→语音→核对→逐组调整→共享→学员查看；320/375/430px、键盘最后字段、断网重试、录音暂停/中断和角色切换，记录实际设备、时间、截图与失败点。没有真实证据前，不宣称“所有功能可上线”。

## V1.24 学员报告接手补充（2026-11-09）

V1.24 起独立 training-report 详情重新 GET 授权并以 trainingReport 白名单投影展示；教练课后记录须 shared_at 有效。只用 public_note。原 `report-history` 组件已在 V1.35 删除，历史列表改由训练页枢纽 / 学员档案等入口承接。见 docs/design-archive/student-report-p0/README.md、docs/releases/V1.24.md 与 docs/releases/V1.35.md。肌群图/导出/分享未实施。API/ASR/Prompt 不变。
