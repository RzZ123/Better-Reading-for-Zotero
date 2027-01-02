<p align="center"><img src="src/icon.svg" width="72" height="72" alt="Paperleaf book icon"></p>
<h1 align="center">Better Reading for Zotero</h1>
<p align="center">Compare papers, follow citations back to the PDF, and keep equations intact in translations and Zotero notes.</p>
<p align="center">
  <strong><a href="https://github.com/RzZ123/Better-Reading-for-Zotero/releases/download/v1.7.3/Paperleaf-1.7.3.xpi">Download v1.7.3 (.xpi)</a></strong> ·
  <a href="https://github.com/RzZ123/Better-Reading-for-Zotero/releases/latest">Latest release</a> ·
  <a href="https://zotero-chinese.com/plugins/RzZ123/Better-Reading-for-Zotero">Chinese plugin directory</a> ·
  <a href="README.md">简体中文</a>
</p>

<p align="center">
  <a href="docs/images/compare.png"><img src="docs/images/compare.png" width="32%" alt="Comparison table with clickable page citations"></a>
  <a href="docs/images/translation.png"><img src="docs/images/translation.png" width="32%" alt="Translated paragraph with a typeset equation"></a>
  <a href="docs/images/note.png"><img src="docs/images/note.png" width="32%" alt="Bilingual Zotero note preview"></a>
</p>
<p align="center"><sub>Click an image to enlarge. Screenshots use a sample library and simulated model responses.</sub></p>

**New in 1.7.3** — [Copy a passage](#copying-part-of-a-conversation) from a question or reply. Once ChatGPT starts answering, the timer stops. If the connection drops, you can keep the partial answer and [continue writing](#working-with-long-papers) in supported chats.

## Install

Zotero lists the plugin as **研笺 · Paperleaf**. **The same installer works with Zotero Desktop 10 and 11.** The interface is in Simplified Chinese. [See the test coverage](docs/development.md#测试范围).

1. Download [Paperleaf-1.7.3.xpi](https://github.com/RzZ123/Better-Reading-for-Zotero/releases/download/v1.7.3/Paperleaf-1.7.3.xpi) and leave it intact. The source archives are for developers.
2. In Zotero, open **Tools → Plugins** and drag the file into the window. Alternatively, use the gear menu → **Install Plugin From File…**. [Zotero plugin instructions](https://www.zotero.org/support/plugins)
3. Click the green book to the left of the library search box. The gear in the sidebar opens **模型设置** (model settings).

**Upgrading from an earlier version**

Save drafts and translations you want to keep. Install the new `.xpi` over the existing plugin, even if Zotero 11 marks it as incompatible. This preserves saved settings, chats and Zotero notes. Temporary keys and active PDF connections expire during the update.

**In Zotero 11**

Each library tab has its own green book button. The sidebar follows the current filtered list and selection. In a window with only a PDF, click **研笺** on the reader toolbar.

## Connect a model

- **ChatGPT · 账号登录** — Click **Continue with ChatGPT**, authorize Paperleaf in your browser, return to Zotero, choose a model, and click **保存设置**. This option uses eligible [ChatGPT plan access](https://developers.openai.com/siwc/token-sharing-open-source). No separate API key is needed. Available models, reasoning levels and limits depend on the account and workspace.
- **OpenAI API · 密钥** or **DeepSeek** — Supply the provider’s key and model ID. OpenAI API usage is [billed separately](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) from a ChatGPT subscription.
- **Ollama · 本机** — Start Ollama and enter the installed model name. The default base URL is `http://127.0.0.1:11434/v1`.
- **自定义 · OpenAI 兼容** — Enter a Chat Completions compatible endpoint, model ID and any required credentials. Use HTTPS for remote endpoints.

Model settings apply to Q&A and AI translation. Some models offer Low, Medium or High reasoning effort. Choose the model default if a provider rejects a setting.

## Read and compare

| Task | Where to start |
| --- | --- |
| Ask about one paper | Open the PDF and click **研笺** in its toolbar, or right-click an item in the library and choose **研笺 · 只问这篇**. |
| Compare papers | Select two or more items in the library, then click the green book. Check **文献清单** (paper list) and **发送预览** (request preview). Click page references such as **A · 第 2 页** to check the source. |
| Resume a conversation | Open the same paper or select the same group in any order. Click **继续最近对话** to resume the most recent topic, or use the search field to find an earlier question. |
| Translate a passage | Select text in a PDF and choose **翻译**. Click **源码** for the editable LaTeX or **排版** for the typeset view. |
| Save a note | Click **加入笔记 → 预览 → 保存到 Zotero**. Each save creates a new native note. Save before closing the window. |

With zero or one item highlighted, the library shortcut opens the entire filtered list if it contains 2–12 papers. A longer list opens a picker. When continuing a saved topic, Paperleaf restores which members were checked last time. If A, B and C formed the group, reselect all three even if only A and C were used for the last answer.

Try asking a question that makes the comparison explicit.

> Can these two studies be compared directly? Give the dataset, sample size, metric, and PDF page for each. Mark missing information as “not reported” and explain which differences affect the comparison.

AI translation uses the selected model. Google Translate, Volcano, iCIBA, CNKI and Bing use [Translate for Zotero](https://github.com/windingwind/zotero-pdf-translate). Google Cloud Translation and Youdao can be configured directly in the translation panel. Check important formulas, citations and claims against the original.

## Copying part of a conversation

Select text in a question or reply and click **复制选中** (Copy selection), or press **⌘C** on macOS or **Ctrl+C** on Windows and Linux. The selection keeps editable LaTeX for formulas and tabs between table cells. For a Markdown fragment, click **源码** first. Clear the selection and click **复制** under a reply for its complete Markdown source. [See the example](docs/images/copy-selection.png).

## Working with long papers

Press **Enter** to send a chat message and **Shift + Enter** for a new line. Any required review or attachment confirmation still opens first. Click **新对话** while an answer is streaming to start an independent conversation. Return through **本文对话** or **本组对话**. Once ChatGPT starts returning answer text, Paperleaf removes its ten-minute initial wait limit. Pauses during an answer have no plugin timer. Network interruptions and provider limits can still end a response.

If you stop a reply or lose the connection, Paperleaf keeps the text it received and marks the answer **未完成** (incomplete). Saving follows your local history preference. Partial answers are excluded from future questions unless you select **接着写** (continue writing) for a compatible ChatGPT conversation. Review the suggested prompt and send when ready. This uses local full-text retrieval and does not resend the PDF file.

Click **上下文** below the input. The **长文** preset allows up to 120,000 source characters and excerpts from 12 matching exchanges. The two selectors go up to 480,000 source characters shared across the selected papers and 24 exchanges. The provider sets its own token and file limits. Large inputs may increase cost and latency.

An initial PDF session can fail when the server rejects a connection parameter. Use **预览单次发送** to review a one-time upload of the full PDF. Paperleaf waits for **确认发送 PDF** before submitting the file again. Character counts in the preview cover the accompanying text only.

If an attachment is rejected, choose **预览文字** to review locally extracted text and confirm before sending. In a ChatGPT PDF preview, **降低图片细节** reduces visual detail while still sending the full file. **仅这次发送 PDF** uses a single HTTP request over the same account, then switches back to local text retrieval. There is no automatic retry.

## What leaves the computer

**全文续问** searches locally and sends selected text, instructions, the question and relevant prior exchanges to the selected provider. A short paper may fit entirely, and relevant passages can be sent again. This mode works after a restart without uploading the PDF file. Use **发送预览** to review the material before sending.

Full-PDF modes require confirmation. A ChatGPT **PDF 会话** can reuse context on the same connection. That connection ends on restart. **PDF 复用** uses a separate OpenAI API key and uploaded file IDs. Review uploaded files in **全部历史 → 云端文件**.

History is stored locally in `paperleaf-history.sqlite` in the Zotero profile, without additional application-level encryption. It does not sync through Zotero. Saved notes follow the library’s own sync and sharing settings. Use **全部历史** to pause saving or remove a topic. Removing a topic does not delete notes, PDFs or remote files.

## Build and support

Run `python3 build.py` with Python 3.9+ to create `build/Paperleaf-1.7.3.xpi`. Use `node --test tests/*.test.js` with Node.js 22+ to run the offline tests. The source includes the runtime dependencies.

[Illustrated guide (Chinese)](docs/guide.md) · [Offline guide (Chinese)](https://github.com/RzZ123/Better-Reading-for-Zotero/releases/download/v1.7.3/Paperleaf-1.7.3-guide.zh-CN.html) · [Data handling (Chinese)](docs/privacy.md) · [Build notes (Chinese)](docs/development.md) · [Report an issue](https://github.com/RzZ123/Better-Reading-for-Zotero/issues)

Please remove credentials, sign-in URLs, private papers and conversation text from issue reports.

Better Reading for Zotero is an independent project distributed under the [MIT License](LICENSE). Bundled [KaTeX](vendor/katex-LICENSE.txt) and [markdown-it](vendor/markdown-it-LICENSE.txt) retain their own licenses.
