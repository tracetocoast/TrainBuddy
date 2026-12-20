# V1.30 设计与实施归档

2026-11-29。品牌标志换成圆形头盔。学员首页在问候下方增加训练搭子，本周统计改为三列。训练执行仍沿用 [V1.29](../V1.29/README.md) 的摩天轮。

- [版本更新](../../releases/V1.30.md)

## 落地范围

- `brand-logo` 使用压缩后的 `miniprogram/assets/trainbuddy-logo-agamemnon-circle-chibi-v2.png`，按圆形裁切。
- 学员首页可在五种搭子间切换，选择记在本机；「问问搭子」进入 AI 页。
- 下一节课、今天的训练、积分中心保留现有页面入口。
- 移除未引用的旧 `brand-logo.svg`、`brand-mark.svg`、`workout-figure.svg`、`body-map.svg` 和侧面图标。

## 未纳入

- 全尺寸标志原图和首页原型大图留在本机，不入库。
- 未改服务端积分规则。

## 未验证

- 微信开发者工具官方编译和真机首页未在本机完成。
