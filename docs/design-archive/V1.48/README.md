# V1.48 MySQL 与 CDN 后端改造

2027-01-02。本版是后端存储和媒体链路改造，页面布局沿用 [V1.47](../V1.47/README.md) 及此前各页设计，没有新的界面稿。[更新说明](../../releases/V1.48.md) · [改造计划](../../backend-mysql-cdn-plan.md)

## 设计状态

业务接口路径和返回字段保持不变。存储从 JSON 文件改为 MySQL。用户图改为对象存储直传，动作示范图改为自有媒体域名或 CDN。

```text
小程序
  -> /api/v1 业务接口
  -> 上传意图 / 直传对象存储 / 完成登记
  -> 下载 CDN 或本地媒体地址

API
  -> MySQL 业务表
  -> 对象存储元数据
```

## 对应代码范围

- 计划：`docs/backend-mysql-cdn-plan.md`
- 存储：`server/src/store/mysqlStore.js`、`server/src/db/`
- 媒体：`server/src/services/mediaService.js`、`server/src/lib/objectStorage.js`
- 小程序上传：`miniprogram/services/aiApi.js`、体态/饮食/目标图页

## 未纳入 / 未验证

- 真实腾讯云 COS、CDN 和微信合法域名未配置，不能视为生产媒体已接通
- 真机上传和多尺寸观感未验收
- 本机官方编译脚本已通过 43 个 WXML、51 个 WXSS；微信开发者工具 CLI 服务端口未开启，工具内自动编译未执行
- 本地媒体闭环和 873 张公开示范图同步已在本机验证；真实 COS/CDN 仍未接通
