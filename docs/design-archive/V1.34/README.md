# V1.34 教练学员转盘与档案历史

2026-12-13。视觉沿用 [V1.33](../V1.33/README.md) 与教练端既有 token，无新线框入库；草图与红线示意仅作会话内参考。[更新说明](../../releases/V1.34.md)

## 设计状态

- 学员列表页改为「内容区 + 右侧圆弧转盘」：转盘效果参考 beUI cylinder-carousel，毛玻璃覆盖为贴右半椭圆弧。
- 档案页训练历史改为预览 + 弹层，不改权限与数据源。

## 对应代码范围

- `miniprogram/pages/students/*`、`miniprogram/components/arc-picker/*`
- `miniprogram/pages/student-profile/*`
- `server/src/seed.js`、`server/src/app.js`（演示学员补齐，幂等）

## 未纳入 / 未验证

- 未提交首页原型与 logo 草稿。
- 官方微信编译与真机手感未验收；毛玻璃在部分基础库上的 `backdrop-filter` 表现可能有差异。
