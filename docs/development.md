[Better Reading for Zotero](../README.md) · [更新记录](../CHANGELOG.md) · [发布版本](https://github.com/RzZ123/Better-Reading-for-Zotero/releases)

# 构建与验证

Better Reading for Zotero 是 GitHub 项目名。插件在 Zotero 中显示为 **研笺 · Paperleaf**，安装包沿用 `Paperleaf-版本号.xpi`。直接使用插件只需从发布页下载 `.xpi`。

## 构建 1.5.1

需要 Python 3.9 或以上，运行测试建议使用 Node.js 22 或以上。下载源码后，构建和测试可在离线环境中完成，无需安装 npm 包、登录账号或提供 API 密钥。

```sh
git clone --branch v1.5.1 --depth 1 https://github.com/RzZ123/Better-Reading-for-Zotero.git
cd Better-Reading-for-Zotero
python3 build.py
node --test tests/*.test.js
```

生成的安装包位于 `build/Paperleaf-1.5.1.xpi`。在 Windows PowerShell 可以使用 `py -3 build.py` 和 `node --test`。

### 核对安装包

在 macOS 上，运行以下命令核对安装包。Linux 可用 `sha256sum`，Windows 可用 `Get-FileHash -Algorithm SHA256`。

```sh
shasum -a 256 build/Paperleaf-1.5.1.xpi
```

发布包的 SHA-256 为

```text
e1205f21164fa29dd1278775e47416b92f8bab978ca577b844bf4283fec299cc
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

## 测试范围

`tests/` 包含 104 个离线用例，使用合成数据。覆盖文献范围、话题隔离、上下文选择、凭据分区、服务请求、翻译公式和异常处理。

1.5.1 另外在 macOS 的 Zotero 10.0.11 隔离文库中做过以下检查。模型响应采用本机模拟服务，真实账号用量、在线服务可用性和其他平台兼容性仍需按实际环境核实。

- 从 1.5.0 升级，核对原有设置、话题、勾选范围和问答轮数。
- 重启后以不同顺序选回同组，分别继续最近和更早的话题。核对预览中不含无关组合的问答。
- 只高亮一行、明确多选、切换筛选、勾选文献、切换阅读器和空白草稿。
- 暂停本机保存，验证重启后的保留范围。删除个别话题，验证其他话题仍可打开。
- 译文公式、窄栏、流式输出、引用跳转和原生笔记保存后再次打开。

如需重做桌面检查，建议使用独立的 Zotero 测试配置、示例文献和本机模拟服务。请勿把配置目录、个人文献、调试日志或访问凭据提交到仓库。
