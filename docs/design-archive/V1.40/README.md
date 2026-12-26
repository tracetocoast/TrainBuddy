# V1.40 页面配色统一为黑金青铜

2026-12-20。本版只调整颜色，不改页面结构和业务流程。沿用 [V1.27](../V1.27/README.md) 的黑金青铜色板。[更新说明](../../releases/V1.40.md)

## 设计状态

- 当前一致色：浅色白底黑字，深色近黑底，强调色驼金 `#c7a45a`、青铜 `#9a7142`。
- 原 Field Notes 陶土红 `#AB584A`、暗色陶土 `#cf8d7d` 视为酒红色系，已替换。
- 错误、失败仍使用既有危险红，不改成金色。

## 对应代码范围

- `miniprogram/styles/field-notes.wxss`、`miniprogram/styles/skin-dark.wxss`
- `miniprogram/components/voice-input/index.wxss`
- `miniprogram/app.js`、`miniprogram/utils/theme.js`、窗口底色配置

## 未纳入 / 未验证

- 未改布局、圆角和衬线标题。
- 真机与完整多尺寸验收未完成。
