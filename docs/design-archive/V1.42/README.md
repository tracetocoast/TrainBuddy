# V1.42 每日记录近一年回看与五年留存

2026-12-27。沿用 [V1.9](../V1.9/README.md) 的日记摘要与折叠结构，以及 [V1.33](../V1.33/README.md) 的进展周月年节奏。本版没有新的线框入库。[更新说明](../../releases/V1.42.md)

## 设计状态

- 保存：每日记录按近 5 年留存。本版不清理已有更早数据。
- 查看：学员每日记录、进展日历和年热力按最近一年回看。
- 修改：补录窗口保持今天及往前 30 天。
- 课后点评：每日记录展示教练发布到学员当天训练的公开语音或文字内容。
- 新建计划：训练页加号与计划列表一样，先进入本地编辑；保存或发布后才写入服务器。
- 选择动作：常用动作沿用动作库卡片，展示示范图、器械、次数和最近训练日期；未选时底部按钮使用皮肤禁用色。

## 对应代码范围

- 日期窗口：`miniprogram/utils/diaryRange.js`、`server/src/lib/diaryRange.js`
- 每日记录：`miniprogram/pages/diary/*`
- 进展：`miniprogram/pages/growth/*`、`miniprogram/utils/bodyInsights.js`
- 接口：`server/src/services/diaryService.js`、`GET /daily-logs`、`GET /calendar/markers`、`POST /sessions/:id/coach-review`
- 新建计划：`miniprogram/pages/workout/index.{js,wxml}`、`miniprogram/pages/plan-edit/index.js`
- 选择动作：`miniprogram/pages/exercises/index.{js,wxml,wxss}`

## 未纳入 / 未验证

- 未改教练学员档案的近 7 天快捷日期条；教练读取共享日记按 5 年留存窗口。
- 真机、跨年翻页、日期选择器和新建计划返回手势未验收。
