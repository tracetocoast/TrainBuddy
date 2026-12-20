# V1.35 冗余死代码清理

2026-12-14。无视觉/交互设计调整，沿用 [V1.34](../V1.34/README.md) 与既有页面结构；本版仅删除无引用页面、组件与残留逻辑。[更新说明](../../releases/V1.35.md)

## 设计状态

- 不新增线框或原型。
- 训练报告详情页 `training-report`、日记双入口、教练页饮食入口均保留，不在本版清理范围内。

## 对应代码范围

- 删除：`miniprogram/pages/new-workout/*`、`miniprogram/components/report-history/*`、`miniprogram/components/training-picker/*`、`miniprogram/components/role-switcher/*`
- 调整：`miniprogram/app.json`、`pages/students`、`pages/workout`、`services/trainingApi.js`、`server/src/services/bookingService.js`、相关测试与 `docs/ui-system-rollout/page-manifest.json`

## 未纳入 / 未验证

- 第 3 档双源配置（排班 scheduleConfig / presentBooking 投影）与第 4 档功能重叠面未动。
- 官方微信编译与真机未验收。
