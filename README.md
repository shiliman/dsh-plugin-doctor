# dsh-plugin-doctor

DSH 插件体检：核对 profile 里「装了没挂 / 挂了没装 / 入口坏了 / 钉死版本 / 客户端没激活」的插件。只读，不改任何插件、不装不卸。

## 它查什么

| 检查项 | 含义 |
| --- | --- |
| 装了没挂载（失效） | 在 `dependencies` 里，但不在 `dsh.profile.bundles` —— 装了包但没挂进 profile，插件等于不存在 |
| 挂了但没安装（悬空行） | 在 `dsh.profile.bundles` 里，但不在 `dependencies` —— `pnpm reconcile` 会连行带包一起清掉 |
| 挂了但形状坏 | `main`、bundle patch、`exports["./client"]`、client id 有缺失或对不上，挂上也启不来 |
| 版本门风险（精确钉版） | `engines.dsh` 或 `@deepseek-ai/dsh-*` peer 写成完整 `x.y.z`，宿主升级后会被 incompatible-version 拒绝启用 |
| 客户端 boot 异常 | 读本次启动的 `web-boot` 日志，报「N entries did not activate」这类客户端模块加载失败 |

## 安装

在 DSH 里用插件管理器装本地包：

```
plugin_manager install_bundle(file:E:/path/to/dsh-plugin-doctor)
```

或手动写进 profile 的 `package.json`：

```json
{
  "dependencies": { "dsh-plugin-doctor": "file:E:/path/to/dsh-plugin-doctor" },
  "dsh": { "profile": { "bundles": ["dsh-plugin-doctor"] } }
}
```

然后 `pnpm install`；新装插件要完整重启一次客户端（引导清单多了一项，刷新页面不够）。

## 使用

- **界面**：「插件」页标签行最右会多一个「插件体检」。打开即自动扫描一次，右上角「重新扫描」可手动再跑。
- **工具**：
  - `plugin_doctor` —— 跑一次扫描，返回汇总与差异表；参数 `profile` 可选，默认取当前会话 profile。
  - `plugin_doctor_last` —— 读上次扫描结果（不重跑）。

## 判读

- 前四类为空、只有「正常挂载」有数，说明装/挂两边一致。
- 有「悬空行」赶紧处理：下次 `pnpm reconcile` 会把它清掉。
- 「精确钉版」列出的是会拒绝新宿主版本的包，升级 DSH 前先看这一栏。

## 边界

- 只读：只读 profile 的 `package.json` 与各包的 `package.json`、`lib/` 入口文件、`web-boot` 日志；不写任何插件配置。
- 判断依赖「装的目录」：`file:`/`link:` 按路径解析，npm 包按 `node_modules` 解析；`node_modules` 里的实际文件与源目录是否同步不在检查范围内（那是安装步骤的问题）。
- web-boot 日志只在本次启动有崩溃时存在；正常启动不落日志，「客户端 boot」一栏显示「无法判定」属正常。

## 许可

MIT
