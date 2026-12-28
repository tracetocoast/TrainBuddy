# V1.44 课后记录走 Qwen 实时出字

2026-12-28。沿用 [V1.43](../V1.43/README.md) 的上下卡片布局，只补个人账号可用的实时识别通道。[更新说明](../../releases/V1.44.md)

## 设计状态

- 页面布局、录音按钮、删除和 AI 总结沿用 V1.43。
- 当前语音供应商为 Qwen 且已配置密钥时，录音过程中把识别文字写入点评框。实时通道使用 PCM 分帧，整段回退识别仍可用原来的上传格式。
- 个人主体不能添加微信同声传译插件，本版不依赖该插件。

## 对应代码范围

- 课后记录：`miniprogram/pages/record/*`、`miniprogram/utils/speechComposer.js`、`miniprogram/utils/liveAsr.js`
- 实时通道：`WS /api/v1/voice/live`，服务端转发 Qwen 流式识别
- 总结仍沿用现有 `voice_structure` 提示词，未改提示词正文

## 未纳入 / 未验证

- 未改提示词内容。
- 真机麦克风、实时出字延迟、弱网回退和完整多尺寸观感未验收。
