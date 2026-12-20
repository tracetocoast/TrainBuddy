# V1.39 本阶段清理、日程与计划编辑汇总

2026-12-20。本目录汇总尚未推送的 V1.35 至 V1.38 实现，以及计划编辑按钮文字居中。教练工作台首页概念稿只作视觉参考，未改小程序代码。[更新说明](../../releases/V1.39.md)

## 设计状态

- 沿用 [V1.35](../V1.35/README.md)、[V1.36](../V1.36/README.md)、[V1.37](../V1.37/README.md)、[V1.38](../V1.38/README.md) 的分项设计。
- 计划编辑 / 查看页按钮文字水平垂直居中，见 V1.38 勘误。
- 教练工作台首页概念稿：本目录 `coach-workbench-concept.png`、`coach-workbench-concept.svg`。未落地到 `pages/home`。

## 对应代码范围

- 清理：`pages/new-workout`、`report-history`、`training-picker`、`role-switcher` 及相关残留
- 日程：`miniprogram/pages/booking/index.{js,wxml,wxss}`
- 计划：`miniprogram/pages/plans/index.{js,wxml,wxss}`、`miniprogram/pages/plan-edit/index.{js,wxml,wxss}`
- 弹窗：`miniprogram/components/ui-dialog/index.{wxml,wxss}`

## 未纳入 / 未验证

- 教练工作台首页改版未实施。
- 真机与完整多尺寸验收未完成。
