# 练搭子后端改造计划：MySQL 与 CDN

日期：2027-01-02。对应版本：[V1.48](releases/V1.48.md)。设计归档：[V1.48](design-archive/V1.48/README.md)。

本文先梳理当前全量功能，再给出 MySQL 库表、接口调用和腾讯云 COS + CDN 的三步改造。它是实施依据，不代表生产发布验收。

## 1. 当前系统

练搭子是微信小程序加 Express API。业务前缀 `/api/v1`，实时语音 `WS /api/v1/voice/live`，运营页 `/ops`。

改造前，业务数据全部放在进程内存，并整份写入 `server/data/store.json`。`store.tx()` 只做进程内排队，失败不回滚。公开动作目录在 `server/src/data/exercise-catalog.json`。用户图上传仍是 mock 地址，真实识别像素走请求体 base64。动作示范图走 jsDelivr。

已确认约束：

- 数据库使用 MySQL；开发和测试都走 Docker MySQL
- 对象存储和 CDN 使用腾讯云 COS + CDN
- 对外继续 `/api/v1`，字符串 ID、嵌套训练/计划快照、现有列表形状保持不变
- 不改若芷负责的 Prompt 文案
- 不重置本机 `server/data/store.json`；迁库用导入，原文件只作备份

## 2. 全量功能

| 域 | 能力 | 主要接口 |
| --- | --- | --- |
| 登录与角色 | 演示登录、微信登录、教练申请、个人资料 | `POST /auth/wechat-session`、`GET /me`、`POST /auth/apply-coach` |
| 教练绑定 | 邀请、预览、接受、解绑、授权范围 | `/coach/invitations`、`/bindings/*`、`/coach/students` |
| 好友 | 邀请、接受、近 7 天训练、点评、解除 | `/friends/*` |
| 约课排班 | 周规则、日期例外、冲突预览、预约确认/改期/出勤 | `/coaches/:id/availability`、`/bookings/*` |
| 训练计划 | 草稿、发布、个人计划加动作、按计划开练 | `/plans/*` |
| 训练执行 | 自由训练、加减动作和组、完成/放弃、教练点评 | `/sessions/*` |
| 课后语音 | 供应商状态、整段转写、实时 PCM 识别 | `/voice/providers`、`/sessions/:id/voice-tasks`、`WS /voice/live` |
| 日记成长 | 饮食、饮水、身体状态、共享、日历、成长摘要 | `/daily-logs`、`/meals`、`/waters`、`/shares`、`/growth/summary` |
| 身体测量 | 按日保存、追加记录、教练体重体脂摘要 | `/body-measurements`、`/coach/students/:id/body-summary` |
| 动作库 | 筛选分页、详情、自定义动作、示范图 | `/exercises`、`/exercises/:id` |
| AI 与媒体 | 上传意图、体态、目标图、饮食识别、咨询 | `/media/*`、`/ai-tasks`、`/posture-reports`、`/goal-groups`、`/consultations` |
| 积分权益 | 积分、成就、兑换、额度、支付占位 | `/points`、`/rewards`、`/redemptions`、`/entitlements` |
| 通知运营 | 站内通知、outbox、账号审核、额度发放 | `/notifications`、`/admin/*`、`/ops` |

小程序只通过 `miniprogram/services/*` 发请求。通知、时间线、部分语音合并和全部 admin 接口目前页面未接，迁库时仍保留。

横切约定保持不变：

- 鉴权：`Authorization: Bearer <sessionToken>`，也接受 `x-session-token`
- 幂等：写操作头 `Idempotency-Key`；同键同体复用，同键异体 `IDEMPOTENCY_CONFLICT`
- 版本：`base_revision` / `If-Match`，冲突 `409 REVISION_CONFLICT`
- 成功 `{ data, request_id }`，失败 `{ error:{ code, message, retryable, fields }, request_id }`
- 业务日 `Asia/Shanghai`

## 3. 目标架构

```text
小程序 --HTTPS /api/v1--> Express API --SQL--> Docker MySQL
   |                         |
   | wx.uploadFile           | 预签名 / HEAD / 删除
   v                         v
腾讯云 COS ----------------> 腾讯云 CDN --downloadFile--> 小程序
```

接口调用内容：

1. 业务读写仍走现有 `/api/v1` 路径和字段。
2. 媒体改为：申请上传意图 → 客户端直传 COS → complete 校验对象 → 用 CDN 或短时签名 URL 访问。
3. AI 任务优先传 `media_id`，服务端从对象存储取图；请求体 base64 只作过渡兼容。
4. 动作示范图改为自有 CDN 地址，不再把 jsDelivr 地址返回给小程序。

## 4. MySQL 库表

主键继续使用现有字符串 ID，例如 `u_stu_001`、`coach_001`、`bk_...`、`sess_...`、`plan_...`。JSON 列只留给体积可控的半结构化字段。

账号与会话：

- `users`：账号、显示名、微信主体、状态、教练资料 JSON
- `user_roles`：用户角色
- `sessions`：只存 token hash，不存明文 token

关系：

- `coach_invitations`、`coach_bindings`
- `friend_invitations`、`friend_relations`、`friend_comments`

排班：

- `coach_schedule_packs`、`coach_schedule_rules`、`coach_schedule_exceptions`
- `bookings`（`rules_snapshot` 用 JSON）、`booking_changes`

训练：

- `training_plans`、`training_plan_revisions`
- `training_plan_revision_exercises`、`training_plan_revision_sets`
- `training_sessions`、`training_session_exercises`、`training_session_sets`
- `training_finalize_keys`、`training_next_plan_keys`

日记与测量：

- `diary_daily_logs`、`diary_meals`、`diary_waters`、`diary_body_states`、`diary_feedbacks`、`diary_day_shares`
- `body_measurement_days`、`body_measurement_entries`、`body_measurement_intents`

动作库：

- `exercise_catalog_meta`、`exercises`、`custom_exercises`、`exercise_favorites`、`exercise_reviews`

积分成就兑换：

- `points_accounts`、`points_ledger`、`points_rules`
- `achievement_definitions`、`achievement_grants`
- `reward_catalog`、`reward_orders`

媒体与 AI：

- `media_assets`：只存元数据和对象键，不存 data URL
- `media_cleanup_tasks`、`ai_tasks`、`ai_callback_dedup`
- `posture_reports`、`goal_groups`、`goal_group_nodes`
- `voice_tasks`、`voice_merge_logs`

其他：

- `nutrition_prefs`、`consultations`、`notifications`、`outbox`
- `entitlement_balances`、`entitlement_ledger`、`subscriptions`
- `ops_audits`、`ops_config`、`http_idempotency`、`app_meta`

不进业务主表的内容：媒体 data URL、目标图 preview base64、幂等整包大响应、明文会话 token。

## 5. 三步实施

### 第一步：Docker MySQL 与库表

- 用 Docker Compose 启动 MySQL 8，库名 `trainbuddy`，本机端口 `3307`，避开已被占用的 `3306`。目录名含中文时使用 `docker compose -p trainbuddy up -d mysql`
- 增加 `mysql2`、连接池、迁移和 `schema.sql`
- `MysqlStore` 继续提供 `state` / `tx()` / `persist()` / `reset()`，现有 service 先按原状态树读写
- `tx()` 改为真实 MySQL 事务，失败回滚内存和数据库
- 空库自动建表并 seed 演示账号；提供 `store.json` 导入脚本，不删除原 JSON
- 测试为每个用例创建独立 database

验收：Docker MySQL 可启动；空库可 seed；`/health` 能反映数据库可用。

### 第二步：接口落库与事务

- 登录会话按 token hash 查找，重启后仍可校验未过期会话
- 幂等记录写入 `http_idempotency`
- 预约、训练完成、积分兑换、权益预占/核销继续走同一 `tx()`，由 MySQL 事务提交
- 列表接口继续返回现有全量数组；动作库保持 `total/page/limit`
- 演示账号 ID 和邀请码 `LINYE7D` 保持不变

验收：全量自动化测试通过；预约冲突、计划 revision、训练 finalize、兑换幂等与现在一致。

### 第三步：腾讯云 COS + CDN

- 服务端签发预签名 PUT，complete 时 HEAD 校验对象，访问返回 CDN 或短时签名 URL
- 目标图结果上传对象存储，不再把 data URL 写入库
- 饮食/体态任务优先用 `media_id` 取图
- 动作示范图改为 CDN 或本地媒体域名；可用 `node scripts/import-exercise-images.cjs` 预同步公开示范图
- 测试默认 `MEDIA_STORAGE=local`，用本地对象目录模拟 COS 契约
- 配置了 COS 密钥时走真实 COS + CDN；未配置时本地可演示，这不是生产 CDN
- 小程序在 intent 之后真实上传，再 complete

微信后台需配置：

- request 合法域名：业务 API 的 HTTPS 域名
- uploadFile 合法域名：COS 桶域名
- downloadFile 合法域名：CDN 域名
- socket 合法域名：实时语音通道，与图片 CDN 分开

trial/release 必须使用已备案 HTTPS 域名。

## 6. 本地启动

```bash
docker compose -p trainbuddy up -d mysql
npm ci --prefix server
node scripts/start-local.cjs
```

健康检查：`curl -fsS http://127.0.0.1:8787/health`。应返回 `ok=true`、`service=trainbuddy-api`、`db=mysql`。

环境变量只放本机 `server/.env`，模板见 `server/.env.example`，不提交真实密码或密钥。

导入旧 JSON：

```bash
node server/src/db/import-store-json.js
```

该脚本读取 `server/data/store.json` 写入 MySQL，不删除原文件。导入时把 JSON 里的内嵌图片落到本地对象目录，库中只保留媒体元数据。

## 7. 未验证事项

- 真实腾讯云 COS 桶、CDN 域名和微信合法域名，需提供配置后才能做线上验收
- 真机上传、弱网重试和正式 download 域名
- 多实例部署下的会话与幂等；当前仍是单 API 进程加 MySQL
