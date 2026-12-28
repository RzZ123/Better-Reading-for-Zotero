[Better Reading for Zotero](../README.md) · [更新记录](../CHANGELOG.md) · [发布版本](https://github.com/RzZ123/Better-Reading-for-Zotero/releases)

# 构建与验证

Better Reading for Zotero 是 GitHub 项目名。插件在 Zotero 中显示为 **研笺 · Paperleaf**，安装包沿用 `Paperleaf-版本号.xpi`。直接使用插件只需从发布页下载 `.xpi`。

## 构建 1.6.0

需要 Python 3.9 或以上，运行测试建议使用 Node.js 22 或以上。下载源码后，构建和测试可在离线环境中完成，无需安装 npm 包、登录账号或提供 API 密钥。

```sh
git clone --branch v1.6.0 --depth 1 https://github.com/RzZ123/Better-Reading-for-Zotero.git
cd Better-Reading-for-Zotero
python3 build.py
node --test tests/*.test.js
```

生成的安装包位于 `build/Paperleaf-1.6.0.xpi`。在 Windows PowerShell 可以使用 `py -3 build.py` 和 `node --test`。

### 核对安装包

在 macOS 上，运行以下命令核对安装包。Linux 可用 `sha256sum`，Windows 可用 `Get-FileHash -Algorithm SHA256`。

```sh
shasum -a 256 build/Paperleaf-1.6.0.xpi
```

发布包的 SHA-256 为

```text
01d0cf64834ee8f0a7e0f30542b2b06ff990b80e362b2006e26e915e1f2e811e
```

同一套源码、压缩库和构建环境可以复现发布文件。不同的压缩库版本可能产生不同的 ZIP 字节。若校验值不同，请先核对下载来源与版本，再逐项比较包内文件。

构建脚本会读取 `src/manifest.json` 中的版本，校验 `vendor/versions.json` 指定的依赖散列，将面板模板、样式与脚本按固定顺序打包。输出的 XPI 包含 `manifest.json`、`bootstrap.js`、`icon.svg` 和 `THIRD-PARTY-NOTICES.txt`。不包含测试、用户数据或本机配置。

## 源码导航

| 模块 | 主要职责 |
| --- | --- |
| [bootstrap.js](../src/bootstrap.js) · [launcher.js](../src/launcher.js) | Zotero 启停、菜单、划词弹出栏和文献库入口 |
| [panel.html](../src/panel.html) · [panel.css](../src/panel.css) · [panel.js](../src/panel.js) | 侧栏界面和文献状态 |
| [library-sets.js](../src/library-sets.js) · [workspace.js](../src/workspace.js) | 文献选择、切换保护、预览和问答操作 |
| [reading.js](../src/reading.js) · [search.js](../src/search.js) · [continuity.js](../src/continuity.js) | 文字预算、按页查找证据和历史选段 |
| [archive.js](../src/archive.js) · [library.js](../src/library.js) · [topics.js](../src/topics.js) | 独立历史库、话题归属、本组检索和恢复 |
| [chatgpt.js](../src/chatgpt.js) · [services.js](../src/services.js) · [settings.js](../src/settings.js) | 账号授权、凭据、模型与服务设置 |
| [live.js](../src/live.js) · [pdf.js](../src/pdf.js) | 连接内 PDF 会话、完整文件确认和 API 文件复用 |
| [translate.js](../src/translate.js) · [translate-math.js](../src/translate-math.js) | 翻译引擎、分段和公式保护 |
| [rich.js](../src/rich.js) · [core.js](../src/core.js) · [zotero.js](../src/zotero.js) | 排版、引用、附件读取和原生笔记 |
| [vendor](../vendor/) | KaTeX、markdown-it、依赖版本与原许可证 |

## 兼容性

安装包的插件 ID 始终为 `paperleaf@yanjian.local`。最低版本为 `10.0`，最高版本为 `11.*`。在 Zotero 11 中，通过文献库视图的加载和卸载事件管理工具栏，按当前窗口与标签读取列表。Zotero 10 继续使用原有的单一文献库视图。两版沿用相同的登录管理器分区和历史库。[Zotero 11 开发者说明](https://www.zotero.org/support/dev/zotero_11_for_developers)

## 测试范围

`tests/` 包含 114 个离线用例，使用合成数据。覆盖文献范围、话题隔离、上下文选择、凭据分区、服务请求、翻译公式和异常处理。

我们在 macOS 上分别用 Zotero 10.0.11 和 11.0、独立配置及示例文库验证了 1.6.0。账号授权、翻译、模型及文件服务使用本机模拟响应。没有用付费账号进行在线推理，也未实测 Windows 或 Linux。

- 在两版 Zotero 的插件管理器中从 1.5.1 原位升级，核对已打开的 PDF 入口、模型配置、测试账号记录、话题和勾选范围。
- 在 Zotero 11 中切换和固定多个文献库标签，检验两个主窗口、纯阅读器窗口、关闭和重建标签、停用和重新启用后的入口与文献范围。
- 在两版 Zotero 中测试登录管理器的保存、修改、删除和临时凭据。用本机模拟授权响应检验登录回调、刷新、退出和翻译服务调用。
- 使用 1.3.0 保存的 27 轮对话和 32 页示例 PDF，验证重启后能从本机查找证据，使用全文续问时不重传 PDF。
- 重启后以不同顺序选回同组，分别继续最近和更早的话题。核对预览中不含无关组合的问答。
- 只高亮一行、明确多选、切换筛选、勾选文献、切换阅读器和空白草稿。
- 暂停本机保存，验证重启后的保留范围。删除个别话题，验证其他话题仍可打开。
- 译文公式、窄栏、流式输出、引用跳转和原生笔记保存后再次打开。

如需重做桌面检查，建议使用独立的 Zotero 测试配置、示例文献和本机模拟服务。请勿把配置目录、个人文献、调试日志或访问凭据提交到仓库。
