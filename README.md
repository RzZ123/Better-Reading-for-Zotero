<p align="center">
  <img src="src/icon.svg" width="72" height="72" alt="研笺的绿色书本图标">
</p>
<h1 align="center">Better Reading for Zotero</h1>
<p align="center">用「研笺」对照多篇论文，点页码核对原文，在译文和笔记里保留公式。</p>
<p align="center">
  <strong><a href="https://github.com/RzZ123/Better-Reading-for-Zotero/releases/download/v1.7.3/Paperleaf-1.7.3.xpi">下载研笺 1.7.3（.xpi）</a></strong> ·
  <a href="https://github.com/RzZ123/Better-Reading-for-Zotero/releases/latest">最新发布</a> ·
  <a href="https://zotero-chinese.com/plugins/RzZ123/Better-Reading-for-Zotero">中文插件商店</a> ·
  <a href="docs/guide.md">图解指南</a> ·
  <a href="docs/privacy.md">数据与隐私</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="docs/images/compare.png"><img src="docs/images/compare.png" width="32%" alt="多篇问答用表格比较论文 A 和 B，可点击页码回查原文"></a>
  <a href="docs/images/translation.png"><img src="docs/images/translation.png" width="32%" alt="翻译结果保留均方误差公式和变量"></a>
  <a href="docs/images/note.png"><img src="docs/images/note.png" width="32%" alt="双语笔记预览，含公式和保存到 Zotero 按钮"></a>
</p>
<p align="center"><sub>多篇对照 · 公式翻译 · 双语笔记　|　点击查看大图。截图来自示例文库，使用模拟回答。</sub></p>

**1.7.3 新功能**　拖选问题或回答中的一段文字，点 [复制选中](docs/guide.md#复制部分问答)。ChatGPT 开始回答后不再倒计时。连接中断时，可以保留已收到的文字，在支持的会话中点 [接着写](docs/guide.md#回答很慢或中途断开)。

## 安装

**Zotero 10 和 11 共用同一个安装包。** 插件列表中显示为 **研笺 · Paperleaf**，界面为简体中文。[查看兼容性与测试范围](docs/development.md#测试范围)

1. 下载 [Paperleaf-1.7.3.xpi](https://github.com/RzZ123/Better-Reading-for-Zotero/releases/download/v1.7.3/Paperleaf-1.7.3.xpi)，保留原扩展名，无需解压。GitHub 上的 `Source code` 压缩包供开发者使用。
2. 在 Zotero 打开 **工具 → 插件**，将 `.xpi` 拖入窗口。也可以点右上角齿轮，选择 **Install Plugin From File…**。[Zotero 安装说明](https://www.zotero.org/support/plugins)
3. 回到文献库，点搜索框左侧的绿色书本 **研笺**。在侧栏右上角点齿轮，打开 **模型设置**。

**从旧版升级**　先保存草稿和需要保留的译文，再把新版安装包拖入插件管理器，直接覆盖旧版。即使 Zotero 11 已将旧版标为不兼容，也无需先卸载。已保存的设置、问答和 Zotero 笔记会保留。临时密钥和当前 PDF 连接会结束。

**在 Zotero 11 中使用**　可以在两个文献库标签页里分别打开不同的论文组合。每个标签页都有绿色书本，切换时侧栏会跟随当前列表和选区。单独打开 PDF 窗口时，直接点阅读器工具栏的 **研笺**。

## 第一次提问

用 ChatGPT 账号时，选择 **ChatGPT · 账号登录**，点 **Continue with ChatGPT**，在浏览器中完成授权。回到 Zotero，选择可用模型并点 **保存设置**。这条路径无需另配 API 密钥，能否使用取决于账号和工作区权限。[查看设置截图](docs/images/account.png)

| 想做什么 | 从哪里开始 |
| --- | --- |
| 读一篇论文 | 打开 PDF，点阅读器工具栏的 **研笺**。也可在文献库右键选 **研笺 · 只问这篇**。 |
| 对照多篇论文 | 按住 `⌘` 或 `Ctrl` 多选，点绿色书本或右键选 **研笺 · 多篇问答**。在 **文献清单** 核对 A、B、C 各是哪篇。 |
| 继续上次的话题 | 选回同一篇或同一组文献。在 **本文对话** 或 **本组对话** 点 **继续最近对话**，也可以搜索过去的问题。 |
| 翻译和记笔记 | 在 PDF 中划选文字，点 **翻译**。检查译文与公式后点 **加入笔记 → 预览 → 保存到 Zotero**。 |

> [!TIP]
> 文献库里只高亮一行时，如果当前筛选结果有 **2–12 篇**，绿色书本会打开整组论文。想只读高亮的那一篇，可以直接打开它的 PDF。超过 12 篇时，侧栏会先让你挑选。

试着选两篇论文，输入下面的问题，点 **发送预览** 核对原文片段，再确认发送。

> 这两篇论文的实验结果可以直接比较吗？请按论文列出数据集、样本量、评价指标和对应页码。原文没有给出的信息标为「未报告」，最后说明哪些差异会影响比较。

回答中的 **A · 第 2 页** 等链接可以打开对应 PDF，方便核对证据。页码按 PDF 实际顺序计算。模型可能误读原文，引用和数值请逐项核对。

## 只复制一段回答

在问题或回答里拖选需要的文字，点浮出的 **复制选中**，也可以按 **⌘C** 或 **Ctrl+C**。公式会保留成可编辑的 LaTeX。需要 Markdown 片段时，先点 **源码** 再拖选。取消选区后，点回答下方的 **复制** 可取整条回答。

[查看操作示例](docs/guide.md#复制部分问答) · [查看截图](docs/images/copy-selection.png)

## 长论文和连续提问

- 在聊天框按 **Enter** 发送，按 **Shift + Enter** 换行。需要核对文献或首次上传 PDF 时，Enter 先打开预览。
- 在输入框下方点 **上下文**。试用 **长文** 档可以把原文上限调到 12 万字符，历史最多带 12 轮。也可分别选择，最高 48 万字符和 24 轮。多篇共用原文上限。实际能接收多少取决于模型。
- ChatGPT 问答只在首段正文出现前等待，最长 10 分钟。开始回答后，研笺不再限制时长。断线或点 **停止回答** 时，已收到的文字标记为 **未完成**。可以点 **接着写**，核对续写提示后再发送。
- 回答过程中可以点 **新对话**。原回答在后台继续，点 **本文对话** 或 **本组对话** 可切回查看。新话题不继承旧问题或 PDF 连接。
- 如需检查原图，选择 **PDF 会话**，确认前核对文件大小和页数。预览中的附加文字字符数不含 PDF。长连接建不起来时，可选择 **仅这次发送 PDF**，仍会发送完整附件。
- PDF 太大或模型不接收时，点 **预览文字**，确认页码、选段与问题后再发。要看图，可在 ChatGPT 首次文件预览中选择 **降低图片细节**。这会降低图像用量，上传的仍是完整文件。

[查看上下文设置](docs/images/context.png) · [查看 PDF 发送选项](docs/images/pdf-options.png) · [排查文件拒收](docs/guide.md#长文与-pdf-拒收)

## 重启后接着问

研笺默认把历史保存在本机。同一组文献的选择顺序可以改变，单篇、不同组合和不同话题各自保存。第一次打开没有历史的组合时，直接显示提问框。

- **找回对话**　选回原组，点击一张历史卡片。`3 / 4 篇` 表示这组有 4 篇，上次用了其中 3 篇。打开话题会恢复之前的勾选。
- **继续查全文**　ChatGPT 账号下选择 **全文续问**。每次在本机 PDF 中找相关文字，结合匹配的对话片段提问。重启后也能用，不上传 PDF 文件。
- **另开话题**　点 **新对话**。要找其他组合，点工具栏的时钟或 **全部历史**。

[查看本组对话](docs/images/history.png) · [查看发送预览](docs/images/preview.png) · [了解完整 PDF 会话的区别](docs/privacy.md)

## 模型与翻译

| 选择 | 需要准备 |
| --- | --- |
| ChatGPT 账号 | 浏览器授权。使用账号可用的模型和用量，支持的模型可以选 Low、Medium、High 等推理强度。 |
| OpenAI API 或 DeepSeek | 对应服务商的 API 密钥和模型。OpenAI API 与 ChatGPT 套餐[单独计费](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)。 |
| Ollama 或自定义服务 | 选择本机 Ollama，或填写兼容 Chat Completions 的地址和模型 ID。 |
| AI 翻译 | 沿用问答模型和推理强度。 |
| Google 翻译、火山、金山词霸、知网、微软必应 | 安装并启用 [Translate for Zotero](https://github.com/windingwind/zotero-pdf-translate)，在研笺的翻译页选引擎。 |
| Google Cloud Translation 或有道智云 | 在翻译页的齿轮中配置对应服务凭据，可独立使用。 |

## 发送前请留意

**全文续问会发送选中的文字。** 短论文可能包含全部可提取文字，追问也可能重复引用同一段。只有在选择完整 PDF 模式并确认后，研笺才会发送 PDF 文件。ChatGPT 的 **PDF 会话** 在连接结束后失效，重启后可以改用全文续问。

历史不随 Zotero 同步，保存成 Zotero 笔记后则遵循文库的同步和共享设置。[查看各模式发送的内容、保存位置和删除方法](docs/privacy.md)

## 更多资料

- [图解指南和常见问题](docs/guide.md) · [下载离线中文指南](https://github.com/RzZ123/Better-Reading-for-Zotero/releases/download/v1.7.3/Paperleaf-1.7.3-guide.zh-CN.html) · [数据与隐私](docs/privacy.md)
- [从源码构建与测试](docs/development.md) · [更新记录](CHANGELOG.md) · [反馈问题](https://github.com/RzZ123/Better-Reading-for-Zotero/issues)
- 反馈时请附上 Zotero 与研笺版本、系统和复现步骤。请勿上传密钥、登录链接、未公开的论文或私人对话。

Better Reading for Zotero 是独立的第三方项目，研笺采用 [MIT 许可证](LICENSE)。公式和 Markdown 排版分别使用 [KaTeX](vendor/katex-LICENSE.txt) 与 [markdown-it](vendor/markdown-it-LICENSE.txt)。
