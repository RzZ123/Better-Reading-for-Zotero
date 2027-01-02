[Better Reading for Zotero](../README.md) · [更新记录](../CHANGELOG.md) · [发布版本](https://github.com/RzZ123/Better-Reading-for-Zotero/releases)

# 构建与验证

Better Reading for Zotero 是 GitHub 项目名。插件在 Zotero 中显示为 **研笺 · Paperleaf**，安装包沿用 `Paperleaf-版本号.xpi`。使用插件可直接下载 [Paperleaf-1.7.3.xpi](https://github.com/RzZ123/Better-Reading-for-Zotero/releases/download/v1.7.3/Paperleaf-1.7.3.xpi)。

## 构建 1.7.3

需要 Python 3.9 或以上，运行测试建议使用 Node.js 22 或以上。获取源码后，构建和测试均可离线完成，无需安装 npm 包、登录账号或提供 API 密钥。使用发布页的源码压缩包时，在解压后的项目目录运行最后两行。

```sh
git clone --branch v1.7.3 --depth 1 https://github.com/RzZ123/Better-Reading-for-Zotero.git
cd Better-Reading-for-Zotero
python3 build.py
node --test tests/*.test.js
```

生成的安装包位于 `build/Paperleaf-1.7.3.xpi`。在 Windows PowerShell 可以使用 `py -3 build.py` 和 `node --test`。

### 核对安装包

在 macOS 上，运行以下命令核对安装包。Linux 可用 `sha256sum`，Windows 可用 `Get-FileHash -Algorithm SHA256`。

```sh
shasum -a 256 build/Paperleaf-1.7.3.xpi
```

正式安装包的 SHA-256 如下，也可在 [SHA256SUMS](https://github.com/RzZ123/Better-Reading-for-Zotero/releases/download/v1.7.3/SHA256SUMS) 中核对。

```text
0e0457ee0ee5aeacc392571939ad28d35f768ec9213ba9092b7750878185f0f0
```

同一套源码、压缩库和构建环境可以复现这个文件。不同的压缩库版本可能产生不同的 ZIP 字节。若校验值不同，请先核对下载来源与版本，再逐项比较包内文件。

构建脚本会读取 `src/manifest.json` 中的版本，校验 `vendor/versions.json` 指定的依赖散列，将面板模板、样式与脚本按固定顺序打包。输出的 XPI 包含 `manifest.json`、`bootstrap.js`、`icon.svg` 和 `THIRD-PARTY-NOTICES.txt`。不包含测试、用户数据或本机配置。

## 源码导航

| 模块 | 主要职责 |
| --- | --- |
| [bootstrap.js](../src/bootstrap.js) · [launcher.js](../src/launcher.js) | Zotero 启停、菜单、划词弹出栏和文献库入口 |
| [panel.html](../src/panel.html) · [panel.css](../src/panel.css) · [panel.js](../src/panel.js) | 侧栏界面和文献状态 |
| [library-sets.js](../src/library-sets.js) · [workspace.js](../src/workspace.js) | 文献选择、切换保护、预览和问答操作 |
| [chat-copy.js](../src/chat-copy.js) | 问答选区、纯文本导出、流式排版时的选区恢复与复制快捷键 |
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

`tests/` 包含 161 个离线用例，使用合成数据。覆盖文献范围、话题隔离、上下文选择、凭据分区、服务请求、翻译公式和异常处理。

1.7.3 在 macOS 的 Zotero 10.0.12 独立文库中从 1.7.2 覆盖升级，复查已保存的对话和两个预览入口。使用合成论文和本机模拟回答，验证拖选问题、跨段、行内和独立公式、表格、代码、流式更新、未完成回答和多篇问答。在独立文库中使用原版 XPI 恢复单篇和多篇历史，验证浮动按钮、快捷键和取消选区后的整条复制。测试使用内存剪贴板和临时 DataTransfer。未在 Windows、Linux 或 Zotero 11 桌面版复测本补丁。

[选区测试](../tests/chat-copy.test.js) 覆盖快捷键、输入框和选区边界、格式、面板销毁与新话题隔离。

### 1.7.2 已有验证

开发版 1.7.2 在 macOS 的 Zotero 10.0.12 独立文库中由 1.7.1 原位升级。已验证阅读器入口、配置保留、文字和 PDF 预览。测试副本使用回环地址和合成响应，首段到达后暂停 186 秒再完成。另测断线、手动停止、末段保留、后台话题、重启恢复、显式续写预览及自动排除未完成回答。账号请求与真实论文均未用于这些验证。Zotero 11 本次运行了离线兼容测试，未在桌面版上复测。

[流式响应测试](../tests/stream-lifetime.test.js) 用模拟时钟验证首次正文前的 10 分钟等待、收到正文后跨天暂停、显式停止及并行计时隔离。[PDF 会话测试](../tests/pdf-session.test.js) 使用内存中的 WebSocket 事件，覆盖空闲连接回收、回答中断和确认后单次发送。

### 1.7.1 已有验证

开发版 1.7.1 在 macOS 上用 Zotero 10.0.11 的独立文库完成原位升级，验证了已打开阅读器、配置保留和完整 PDF 预览。另用仅指向本机回环地址的测试副本传输一份 11 页合成附件，验证首次确认、连接内追问、拒绝提示和重新确认后单次发送。没有使用真实账号向新版长连接发送文献。这一补丁没有单独复测 Zotero 11。

每个话题已有专用 WebSocket。首次提交和后续追问都使用默认流，省略 `stream_id`。保持 `store: false`，只在同一连接内传递 `previous_response_id`。详见 [WebSocket 模式](https://developers.openai.com/api/docs/guides/websocket-mode) 和 [ChatGPT 账号接口限制](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)。

### 1.7.0 已有验证

我们在 macOS 上分别用 Zotero 10.0.11 和 11.0、独立配置及示例文库验证了 1.7.0。账号授权、翻译、模型及文件服务使用本机模拟响应。没有用付费账号进行在线推理，也未实测 Windows 或 Linux。

- 在独立侧栏触发 Enter、Shift + Enter、合成输入事件和长按事件，核对实际请求次数。首个问题慢速返回时打开第二个话题，检查后台完成、失败恢复、草稿和重启后的历史归属。
- 用超过 50 MB 的本机示例文件检查发送前拦截和改发文字的预览。通过回环服务分别检查图片细节、单次 HTTP、长连接复用、文件不受支持、请求体过大、上下文超限和单次精简。
- 用 165 页合成 PDF 验证 480,000 字符的原文上限、连续 100 页与单页的指定范围，以及 24 轮历史。保存 26 轮后重启，复查第 1 轮和第 163 页。账号测试把服务指向本机模拟端点，使用虚构的授权信息。
- 在两版 Zotero 的插件管理器中从 1.6.0 原位升级，核对已打开的 PDF 入口、模型配置、测试账号记录、话题和勾选范围。
- 在 Zotero 11 中切换和固定多个文献库标签，检验两个主窗口、纯阅读器窗口、关闭和重建标签、停用和重新启用后的入口与文献范围。
- 在两版 Zotero 中测试登录管理器的保存、修改、删除和临时凭据。用本机模拟授权响应检验登录回调、刷新、退出和翻译服务调用。
- 使用 1.3.0 保存的 27 轮对话和 32 页示例 PDF，验证重启后能从本机查找证据，使用全文续问时不重传 PDF。
- 重启后以不同顺序选回同组，分别继续最近和更早的话题。核对预览中不含无关组合的问答。
- 只高亮一行、明确多选、切换筛选、勾选文献、切换阅读器和空白草稿。
- 暂停本机保存，验证重启后的保留范围。删除个别话题，验证其他话题仍可打开。
- 译文公式、窄栏、流式输出、引用跳转和原生笔记保存后再次打开。

如需重做桌面检查，建议使用独立的 Zotero 测试配置、示例文献和本机模拟服务。Word 和 LibreOffice 的集成目录可跨配置共享。启动前在临时测试配置的 `user.js` 里设置以下选项，避免测试版本自动改写日常使用的模板。

```js
user_pref("extensions.zoteroMacWordIntegration.skipInstallation", true);
user_pref("extensions.zoteroOpenOfficeIntegration.skipInstallation", true);
```

请勿把配置目录、个人文献、调试日志或访问凭据提交到仓库。
