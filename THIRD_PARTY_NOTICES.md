# 第三方许可与署名声明

本文档汇总本项目的许可、上游词表来源与署名，以及随单文件 HTML 分发的第三方代码许可。以下内容依据仓库中已固定的上游资料与本机 `node_modules` 中的实际许可文本编写；本项目未开展独立的著作权或法律审计。

文档状态：S3 阶段先行草稿，S4 最终候选构建前定稿。本文档随单文件 HTML 内嵌展示，并与仓库中的同名文件保持一致。

## 一、本项目自有代码

本项目自行编写的源代码采用 MIT 许可。词表数据不属于本项目自有代码，按第二节的 CC BY 4.0 许可使用；上游程序源码未在本项目中复用。

Copyright (c) 2026 group-e-cloud contributors

```text
MIT License

Copyright (c) 2026 group-e-cloud contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 二、上游词表（CC BY 4.0）

- 来源仓库：`cfbao/chinese-diceware`（https://github.com/cfbao/chinese-diceware）。
- 固定 commit：`5a37230adedf91453d8f255e7826415b034b8562`（上游提交时间 2017-07-04T18:40:16Z）。
- 使用的文件：`pinyin8k.wordlist` 与 `wubi8k.wordlist`（均为上游仓库该 commit 下的 8k 词表，仓库内归档路径为 `data/upstream/pinyin8k.wordlist` 与 `data/upstream/wubi8k.wordlist`）。
- 许可：两份词表（`*.wordlist`）按 Creative Commons Attribution 4.0 International（CC BY 4.0，https://creativecommons.org/licenses/by/4.0/）发布。
- 署名与来源资料：词表取自上游仓库作者整理的中文 Diceware 词表；按上游 README 的说明，词语取材于《现代汉语常用词表》（含 `indiejoseph` 的 gist 与华宇拼音输入法论坛版本），五笔编码表参考 `rime/rime-wubi`（https://github.com/rime/rime-wubi）。词表内容保持上游原样，本项目不对其准确性、完整性或适用性作额外担保。
- 转换方式：将每个原始文件按 UTF-8 解码，按原始行序把两列 TAB 文本（`编码<TAB>提示`）转换为 `[code, word]` 形式的 JSON 条目数组，随后内嵌到单文件 HTML 中。转换不排序、不重排、不去重，不改写编码或中文提示；除封装格式与 HTML 引用方式外，词条内容保持原样。
- 原始文件 SHA-256：
  - `pinyin8k.wordlist`：`0afdec57d3b3cf344cd119e6fa56be701a022d6acafc3607eae5d1e8b6174978`
  - `wubi8k.wordlist`：`32680dc7ea16e48e67c3e8f152c7cb2ddaf705b2b2630f3eea0ec863841533c6`

上游词表的修改与分发遵循 CC BY 4.0 的署名等要求；本项目未将词表改称为自有 MIT 数据。

## 三、上游程序源码（GPL-3.0，未复用）

上游仓库的程序源码按 GNU General Public License v3.0（GPL-3.0，https://www.gnu.org/licenses/gpl-3.0.html）发布。本项目未复制或复用其 C++、Qt 等程序代码，也未将其混入构建产物；仅在 `data/upstream/` 中归档上游 `LICENSE.upstream` 与 `README.upstream.md` 原文，用于来源与许可审查。本项目自行编写的源代码按第一节的 MIT 许可发布，不因此自动继承上游程序源码的 GPL-3.0 许可。

## 四、随 HTML 分发的第三方代码：Vue

本项目使用 Vue `3.5.47`，实际进入构建产物的 `@vue/*` 运行时包为 `@vue/runtime-dom`、`@vue/runtime-core`、`@vue/reactivity` 与 `@vue/shared`（均为 `3.5.47`）。上述代码以 MIT 许可发布：

Copyright (c) 2018-present, Yuxi (Evan) You

```text
The MIT License (MIT)

Copyright (c) 2018-present, Yuxi (Evan) You

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## 五、随 HTML 分发的第三方代码：Tailwind CSS

本项目使用 Tailwind CSS `4.3.5` 生成随单文件 HTML 内嵌的样式，构建产物中保留其许可说明。Tailwind CSS 以 MIT 许可发布：

Copyright (c) Tailwind Labs, Inc.

```text
MIT License

Copyright (c) Tailwind Labs, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 六、构建与测试工具

Vue 与 Tailwind CSS 是实际随构建产物分发的第三方代码。Vite、`@vitejs/plugin-vue`、`@tailwindcss/vite`、TypeScript、vue-tsc、ESLint、Prettier、Vitest、Playwright 等构建与测试工具不随单文件 HTML 分发，因此未在此列出版权与许可全文；其许可信息保存在各自依赖包的 `LICENSE` 文件中。
