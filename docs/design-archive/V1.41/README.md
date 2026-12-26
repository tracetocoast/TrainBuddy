# V1.41 教练课后记录、工作台与玫瑰金皮肤

2026-12-27。配色底盘沿用 [V1.40](../V1.40/README.md) 的黑金青铜；学员转盘沿用 [V1.34](../V1.34/README.md) 的右侧圆弧。本版没有新的线框入库，学员状态卡片只参考会话内截图的头像、姓名、状态、进度条结构，不采用截图中的性别、年龄和训练目标。[更新说明](../../releases/V1.41.md)

## 设计状态

- 课后记录：进入前已选定学员；当天训练直接列出，组行收成重量、次数、状态；点评与当天训练合成一次课后记录。
- 工作台：课程三项统计保留，下方增加学员三项统计；今日课程之后是学员状态概览，默认前 3 人。
- 「一场学员」按「超过一周未上课」落地，界面文案为「超一周未上课」。
- 学员页：内容区横向铺满；转盘打开时不改布局，毛玻璃只覆盖圆盘，并带弹出动效。
- 玫瑰金：浅粉底 `#fffafa`，强调色 `#c4898e`，辅色 `#9d6670`。白金、黑金保持原样。错误提示仍用危险红。

## 对应代码范围

- 课后记录：`miniprogram/pages/record/*`、`server/src/services/trainingService.js`、`POST /sessions/:id/coach-review`
- 工作台：`miniprogram/pages/home/*`
- 学员页：`miniprogram/pages/students/*`
- 皮肤：`miniprogram/styles/skin-rose.wxss`、`miniprogram/utils/theme.js`、`miniprogram/pages/profile/*`

## 未纳入 / 未验证

- 未把截图中的性别、年龄、训练目标和每周 4 次目标写进学员卡片。
- 真机、完整多尺寸和玫瑰金实机观感未验收。
