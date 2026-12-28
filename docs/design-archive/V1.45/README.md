# V1.45 课后记录实时出字与停止关闭

2026-12-29。沿用 [V1.43](../V1.43/README.md) 的上下卡片布局和 [V1.44](../V1.44/README.md) 的 Qwen 实时通道，本版没有新的线框入库。[更新说明](../../releases/V1.45.md)

## 设计状态

- 页面布局、录音按钮、删除和 AI 总结沿用 V1.43。
- 说话过程中把识别文字写入点评框；点停止后结束本次识别会话。
- 个人主体不能添加微信同声传译插件，本版继续不依赖该插件。

## 对应代码范围

- 课后记录：`miniprogram/pages/record/*`、`miniprogram/utils/speechComposer.js`、`miniprogram/utils/liveAsr.js`
- 实时通道：`WS /api/v1/voice/live`，服务端转发 Qwen 流式识别
- 总结仍沿用现有 `voice_structure` 提示词，未改提示词正文

## 未纳入 / 未验证

- 未改提示词内容。
- 真机已核对边说边出字和停止关闭；弱网回退、Mac 模拟器录音和完整多尺寸观感未作为本版验收。
