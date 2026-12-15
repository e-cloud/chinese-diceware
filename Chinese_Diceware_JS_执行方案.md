# Chinese Diceware JS 执行方案

> **历史状态说明（2026-12-16）**：本文件是 2026-12-15 的执行方案修订稿，保留作历史记录。用户后续已明确撤销其中第 5.7 节的 `gh-pages` 工具与发布分支方案，改为 **GitHub Actions + GitHub Pages 官方 artifact 工作流**（CI 与 Deploy 职责分离，构建一次、测试与部署复用同一产物，无 `gh-pages` 分支）。当前实现、测试、部署与验收信息以 [README.md](./README.md)、[IMPLEMENTATION_REPORT.md](./IMPLEMENTATION_REPORT.md) 和 `.github/workflows/` 为准。

**技术栈：** Vite + TypeScript + Vue + Tailwind CSS  
**部署（历史方案，已被取代）：** `gh-pages` 工具 → GitHub Pages  
**版本：** v1.1（执行方案修订稿）  
**日期：** 2026-12-15  
**依据：** [Chinese_Diceware_JS_技术方案与实施任务书.md](./Chinese_Diceware_JS_技术方案与实施任务书.md)（v1.0，以下简称「基线」）  
**修订依据：** 用户 2026-12-15 的范围决定，以及用户提供的 ChatGPT 审阅意见（逐项处置见 2.2.1）  
**状态：** 待用户确认 / 待执行（本文件只提供执行依据，不代表代码已实现或验收已通过）

> **阅读约定**
>
> - 「基线」指《Chinese_Diceware_JS 技术方案与实施任务书》；「本方案」指本文件。
> - **已核实**：本次调研直接读取的文件、命令输出或实际探针结果；**待验证**：必须在对应任务的测试或门禁中确认；**决定/建议**：工程选择，可按第 8 章要求确认。
> - 本方案只覆盖执行层设计。产品、安全和验收以基线为准，A01–A15 全部保留；与基线的冲突按第 2 章裁决，不静默忽略。

---

## 0. 执行摘要

1. **产品目标不变。** 交付面向中文母语者的本地随机密码短语生成器：CSPRNG 均匀采样、8192 项拼音/五笔词表、可配置词数/数字/符号/分隔符、理论熵、中文记忆提示、遮蔽与显式复制、5 分钟自动清理，以及可断网打开的单文件 HTML。核心验收 A01–A15 不因技术栈变化而降低。
2. **一套源码、一次构建、两种入口。** 使用 Vite 构建 Vue 应用，经 `vite-plugin-singlefile` 将 JS/CSS 内联为单个 HTML；由最终组装脚本在最终字节上计算 CSP SHA-256 并注入 Meta CSP，产出 `dist/chinese-diceware.html`。同一份字节复制为 `dist/index.html` 供 `gh-pages` 部署，**不另建一套站点运行时**。
3. **技术栈边界清晰。** Vue 3 只负责界面和状态呈现；随机采样、格式、熵与运行时词表轻量校验放在纯 TypeScript 核心中，完整词表校验放在构建脚本。Tailwind CSS 4 仅作为构建期样式生成；不引入 Vue Router、Pinia、组件库、图标库、外部字体或 CDN。运行时零外部依赖、零网络请求；Vue 等第三方运行时代码会内联进单文件，因此不能说“零第三方运行时代码”，其 MIT 许可声明须随 HTML 保留。
4. **安全底线不妥协。** 生产随机源只用 `globalThis.crypto.getRandomValues()`；正式产物禁止测试 RNG 入口；禁止 LocalStorage/SessionStorage/IndexedDB/Cookie/Cache API；隐藏状态不保留秘密的 DOM 副本；CSP 禁止 `unsafe-inline`、`unsafe-eval`，也不放开网络。
5. **本地自行初始化，部署仍是独立门禁。** 用户已授权在本地创建 Git 仓库、按社区实践初始化工程并按阶段提交；当前不创建远端、不推送、不部署。`gh-pages` 只发布经过 `verify:release` 并绑定到已批准 Commit 与 HTML SHA-256 的产物；S5 前需确认仓库地址、可见性、Pages 分支与 URL。
6. **可行性已有局部实证。** 本机 Chrome 159 的最小探针已验证：在 `file://` 下，内联 `<script type="module">` 配合 Meta CSP 的脚本哈希可以执行，`crypto.getRandomValues` 与 `navigator.clipboard.writeText` 均存在。这不能替代 Vue + Tailwind 真实产物的验证；组合兼容性在 S1 探针与 S4 最终产物中验证。
7. **尚未开始实现。** 本文件不包含测试通过结论；用户确认本修订稿后，按第 6 章的 S1–S5 执行，由根 Agent 统筹、子 Agent 承担可隔离的实现/验证任务，并按 6.4 的提交规划逐步提交。
8. **v1.1 的收敛点。** 仅支持现代浏览器；项目代码采用 MIT；词表校验改为“构建期完整严格、运行期轻量结构检查”；实施任务由 T0–T10 收敛为 S1–S5，取消 Q2–Q6 的逐项审批；修正双时钟到期、剪贴板单飞、任务循环依赖、原始字节保护、发布产物绑定、GitHub Pages 同源风险、许可随产物保留、记忆提示暴露语义等审阅问题。

---

## 1. 已核实的基线与环境

### 1.1 工作区与工具链

调研日期 2026-12-15，工作目录为 `E:\github\group-e-cloud\chinese-diceware`。

| 项目 | 已核实结果 | 对执行的含义 |
| --- | --- | --- |
| 工作区文件 | 仅有 `Chinese_Diceware_JS_技术方案与实施任务书.md` 一份文件 | 需从零搭建工程，无既有代码约束 |
| Git 仓库 | `git rev-parse --is-inside-work-tree` 返回非仓库；无 remote | 需先初始化仓库；部署前必须确认远端 |
| Node.js | `v26.15.0` | 满足 Vite/Vitest 当前 Node 要求；S1 记录精确版本 |
| npm / pnpm | npm `10.8.1`；pnpm `11.24.0` | 决定使用 pnpm 并提交 `pnpm-lock.yaml` |
| Git | `2.45.1.windows.1` | `gh-pages` 依赖 Git 身份与凭证；部署前确认 |
| 浏览器 | Chrome `159.0.8154.58`；Edge `159.0.4402.55`（均已安装） | A14 可在本机做真实浏览器验证；移动真机仍需另行验证 |

### 1.2 上游词表事实（调研快照）

上游仓库：<https://github.com/cfbao/chinese-diceware>。2026-12-15 查询其 API 得到的最新提交：

- commit：`5a37230adedf91453d8f255e7826415b034b8562`
- 提交时间：2017-07-04T18:40:16Z
- 提交说明：`Update ReadMe. Wordlists now licensed under CC BY 4.0`
- 默认分支：`master`

对应该 commit 直接读取的两个 8k 原始文件及统计结果：

| 文件 | 字节数 | SHA-256 | 实际结构 | 条目 | 编码长度 | 唯一性/前缀/重复词 |
| --- | ---: | --- | --- | ---: | --- | --- |
| `pinyin8k.wordlist` | 111071 | `0afdec57d3b3cf344cd119e6fa56be701a022d6acafc3607eae5d1e8b6174978` | 2 列，`编码<TAB>汉字`，无骰子序号 | 8192 | 3–6（3 字符 13 项、4 字符 577 项、5 字符 2553 项、6 字符 5049 项；平均 5.5427） | 编码全唯一；相邻排序后无前缀冲突；中文提示无重复；全部行通过正则初筛 |
| `wubi8k.wordlist` | 98304 | `32680dc7ea16e48e67c3e8f152c7cb2ddaf705b2b2630f3eea0ec863841533c6` | 2 列，`编码<TAB>汉字`，无骰子序号 | 8192 | 全部 4 | 编码全唯一；无前缀冲突；全部为双字词且无重复 |

补充事实：

- 两个文件均为 UTF-8（无 BOM）、LF 换行、文件末尾有换行；每行恰好一个 TAB、两列。
- `pinyin8k.wordlist` 第 93 行为 `aqiu\t阿Ｑ`，其中「Ｑ」是 U+FF31（FULLWIDTH LATIN CAPITAL LETTER Q）。因此**不能**把「提示列全部由汉字组成」写成硬断言；本方案允许「汉字 + 全角字母数字」，并记录该词条。不得修改词表或把全角字符替换成 ASCII。
- 词表第一列称为「拼音编码」，它是上游为唯一性与前缀码约束设计的编码，不保证等同普通全拼或输入法结果。界面、说明与测试统一使用「拼音编码」，不得标成「标准全拼」，也不得由汉字动态生成编码；记忆必须以界面显示的原始编码为准。
- 上游 README（<https://github.com/cfbao/chinese-diceware/blob/master/README.md>）明确：
  - 所有 `*.wordlist` 文件按 **CC BY 4.0** 发布；
  - 密码生成器程序源码按 GPL 系列发布（仓库根目录 `LICENSE` 文本为 GPL-3.0）；
  - 词表来源包括《现代汉语常用词表》与五笔编码表 `rime/rime-wubi`；
  - 普通（非 8k）中文词表为「骰子序号 - 编码 - 汉字」三列，但上述 **8k 文件实际为两列**，解析器必须按两列显式实现，不能沿用 README 对普通词表的列数假定。
- 上述是本次调研的对固定 commit 的只读统计，不是正式验收证据。执行阶段 S1 必须重新下载同一 commit 的原始字节、复算 SHA-256 并生成可重复报告；不得以本表代替报告。
- 未进行独立法律审计；公开或交付前如需组织级法律审查，应作为独立事项处理（基线 §2.3）。

### 1.3 候选依赖版本与兼容性约束（2026-12-15 查询）

版本号来源为 npm registry 的 `latest` 与包元数据；**最终版本以 S1 实测后锁定的 `pnpm-lock.yaml` 为准**。项目由官方 `create-vue` 脚手架生成，再按本方案锁定直接依赖；`package.json` 使用精确版本（不使用 `^`/`~`），确保可复现。

| 包/工具 | 调研版本 | 关键约束/说明 |
| --- | --- | --- |
| vite | 8.4.3 | `engines.node: ^20.19.0 \|\| >=22.12.0`；依赖 `rolldown ~1.4.0`（Vite 8 使用 Rolldown），不要假定 Rollup 专用插件天然可用 |
| vue | 3.5.47 | 使用 SFC 预编译、runtime-only 构建 |
| @vitejs/plugin-vue | 6.1.1 | peer `vite ^5–^8`、`vue ^3.2.25` |
| tailwindcss / @tailwindcss/vite | 4.3.5 | 插件 peer `vite ^5.2.0 \|\| ^6 \|\| ^7 \|\| ^8` |
| vite-plugin-singlefile | 2.3.4 | peer `vite ^5.4.21 \|\| ^6 \|\| ^7 \|\| ^8`；`rollup` 是 optional peer；2026-10 更新，解包约 33 KB |
| typescript | 最新 7.0.2；6.0.3 可用 | 由 S1 在 `create-vue` 实际生成并验证通过的稳定版本中锁定；不盲选 latest |
| vue-tsc | 3.4.1 | peer `typescript >=5.0.0`；需与所选 TS 版本实测配合 |
| vitest | 5.1.2 | `engines.node: ^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0`；peer `vite ^6.4 \|\| ^7 \|\| ^8` |
| @vue/test-utils | 2.6.0 | 组件测试 |
| happy-dom / jsdom | 21.0.4 / 31.3.0 | 候选 DOM 环境，S1 选一并锁定；单元测试默认 Node 环境 |
| @playwright/test | 1.66.0 | 可使用系统 Chrome/Edge channel；真机项目另列 |
| gh-pages | 6.3.0 | 已核实 CLI 选项：`-d`、`-b`、`--nojekyll`、`--dotfiles`、`--no-history`、`-m`、`--cname`、`-n` 等 |
| parse5 | 8.1.1 | 仅用于组装阶段解析最终 HTML、定位内联资源与注入 CSP；作为开发依赖 |
| @types/node | 26.6.12 | 与 Node 26 对齐；S1 锁定 |
| ESLint / Prettier 工具链 | 由 `create-vue` 脚手架生成并锁定实际版本 | 社区标准初始化内容；包含 `eslint-plugin-vue`、TypeScript/Prettier 集成；只用于开发校验，不进入运行时 |

兼容性注记：

- Vite 8 的底层为 Rolldown。`vite-plugin-singlefile` 声明支持 Vite 8 且 Rollup peer 为可选，但必须在 S1 用真实的最小编译链路验证；若失败，停止并提交备选方案评估（见 5.2.2），不在本方案内预设自研全局内联。
- Tailwind CSS 4 面向现代 CSS；本项目仅支持现代浏览器（见 2.4），不提供旧 Android WebView 或 IE 兼容路径。
- 构建、数据与部署脚本统一使用 `.mjs`，避免 Node 原生 TypeScript 擦除与跨文件执行的兼容性变量；应用与测试代码仍使用 TypeScript。

### 1.4 可行性探针（已实测，仅限最小场景）

在系统临时目录（工作区外）构造最小 HTML，包含：

- Meta CSP：`default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`；
- 一个内联 `<style>` 与一个内联 `<script type="module">`，哈希按文本 UTF-8 字节计算；
- 脚本在 DOM 中写出运行结果。

用本机 Chrome 159 无头模式以 `file://` 打开并 `--dump-dom`，得到：

```text
pre#result: moduleRan=true, crypto=function, clipboard=function
```

结论与边界：

- **已证实**：在 Chrome 159 的 `file://` 下，内联 module 脚本在带哈希的 Meta CSP 下可执行；`crypto.getRandomValues`、`navigator.clipboard.writeText` 在该环境存在。
- **未证实**：样式哈希实际生效后的计算样式、Vue 3 + Tailwind 4 组合产物、Tailwind 生成的内联样式、剪贴板实际写入权限、用户手势要求、Edge 行为、移动端行为。这些分别由 S1、S3、S4 验证。
- 「`navigator.clipboard` 存在」不等于「写入一定成功」；产品必须按基线处理 Promise 拒绝/不可用。

### 1.5 待验证假设清单

| 编号 | 假设 | 验证任务 | 失败时的处理 |
| --- | --- | --- | --- |
| V1 | Vite 8 + `vite-plugin-singlefile` 能生成无外链的单文件 | S1 | 阻断并提交备选方案评估；未经批准不以自研字符串替换方案替代，不放宽 CSP |
| V2 | Vue 3 运行时在严格 CSP 下不需要 `eval`/`new Function`/`unsafe-inline`，单文件可运行 | S1、S4 | 收紧或替换 Vue 用法（组件/指令层面），仍不得放宽 CSP |
| V3 | 脚手架生成的 TypeScript/Vue 类型检查 + Vitest 组合通过 | S1 | 改用实测通过的组合，记录决定；不将未验证版本带入实施 |
| V4 | gh-pages 可将 `dist/` 发布到目标仓库的 `gh-pages` 分支 | S5 | 修正分支/仓库/权限后再部署；不得跳过验证发布 |
| V5 | 现代浏览器（当前稳定 Chrome/Edge/Firefox/Safari）的 CSS/Clipboard 能力满足需求 | S4 | Chrome/Edge 实测必须通过；其他现代引擎未实测则标 UNVERIFIED，旧浏览器不在支持范围 |

---

## 2. 目标、范围与变更裁决

### 2.1 不可变边界（全程保留）

以下基线要求属于产品与安全承诺，不因技术栈或部署变化而改变：

1. 密码生成只用浏览器 CSPRNG；任何随机失败都「失败即停止」，不得降级到 `Math.random`、时间戳、固定 seed 或第三方 RNG（基线 §4.1、A06）。
2. 两份 8192 项词表固定 commit、原始字节与哈希可追溯；编码唯一且无前缀冲突；数据不合法时阻止正式构建，不自动替换小型词表（基线 §2、A01、A02）。
3. 输出格式、参数范围、预设、熵计算与长度估算按基线执行；默认 `pinyin / 5 / 6 / 0 / none`，默认理论熵约 84.9 bit；低于 75 bit 给出提醒但不阻止（基线 §3、§4.4）。
4. 核心交付物仍是可 `file://` 断网运行的单文件 HTML，包含 HTML/CSS/JS/两份词表/署名/说明，应用运行时无主动网络请求；静态外链署名仅作为明确标注的外部资料在用户主动点击时打开，生成流程不导航、不发请求、不携带秘密（基线 §6.2、§6.3、A12）。
5. 实际密码与中文提示默认遮蔽；隐藏状态下不得有任何秘密明文的 DOM、`data-*`、`title`、隐藏输入框或辅助技术副本。完整记忆提示（词序、汉字、原始编码、数字与符号后缀）足以重建实际密码，因此**任一区域可见即视为完整秘密已暴露**，界面不得给出“密码仍受保护”的误导状态；显示/复制/清除/改参数/重新生成的生命周期符合基线（§5.2、§5.3、A09–A11）。
6. 不使用 LocalStorage、SessionStorage、IndexedDB、Cookie、Cache API、URL 查询/fragment、Service Worker、PWA、遥测（基线 §7）。
7. CSP 不允许 `unsafe-inline`、`unsafe-eval`，不放开 `connect-src`；不新增外部资源（字体、脚本、图标、图片）。
8. 不修改 OnePass 主项目；不集成派生引擎、不读写其存储/协议/PWA 缓存（基线 §1.1）。
9. 词表 CC BY 4.0 署名与许可声明必须保留在源码发行物和单文件的应用内「关于」区域；不使用上游 GPL 程序代码（基线 §2.3）。
10. 本地创建 Git 仓库与按阶段提交已由用户授权；仍不擅自创建远端仓库、不自动推送、不自动部署。正式发布是独立门禁（基线 §6.2、§9）。

### 2.2 用户指令带来的变更登记

用户本次明确指定 Vite + TypeScript + Vue + Tailwind CSS，并指定通过 `gh-pages` 工具部署。相对基线的变更与处理如下：

| 编号 | 基线原文/意图 | 本方案执行方式 | 影响与补充约束 |
| --- | --- | --- | --- |
| D-01 | 「无需 Vue/React/Tailwind；原生 HTML/CSS 即可」；「避免引入额外框架」 | 采用 Vue 3 + Tailwind CSS 4 + Vite + TypeScript 构建 UI | 由用户指令覆盖；视觉风格、交互与验收仍按基线 §5，不扩展功能 |
| D-02 | 「运行时零 npm 依赖」；「首选原生 ES JavaScript + Node.js 标准库构建」 | Vue 运行时与工具代码打包后内联进单文件；运行时不加载任何外部 npm 包、CDN 或网络资源 | 「运行时零 npm 依赖」解释为「运行时零外部依赖/零网络」；产物包含 Vue 等第三方运行时代码，并非“零第三方代码”，需随产物保留 MIT 声明并在实现报告中登记偏离 |
| D-03 | 「允许按实际仓库约定简化目录，不要求照搬」；原生单文件 | 用 Vite 构建，再用单文件插件内联；最终由组装脚本产出 `dist/chinese-diceware.html` | 单文件仍是唯一运行时形态；不得因使用框架而改成多文件部署或外部 JS/CSS |
| D-04 | 「可选静态网站部署只复用同一份产物，不建设第二套运行时架构」；不自动部署 | 将最终单文件字节复制为 `dist/index.html`，用 `gh-pages` 发布 `dist/` | 同一产物服务离线与 Pages；发布前需 `verify:release` 与用户确认 |
| D-05 | 「开发依赖只有确实需要的浏览器自动化工具」 | 由官方 `create-vue` 脚手架生成 ESLint/Prettier/Vitest/Playwright 等社区标准开发工具，并增加 Tailwind、单文件插件、parse5、gh-pages 等必要依赖 | 依赖精确锁定于 `package.json` 与 `pnpm-lock.yaml`；开发工具不进入运行时；禁止引入 UI 库、状态库、路由库等非必要依赖 |
| D-06 | 原方案未指定部署工具 | 使用 `gh-pages@6.3.0` 发布到 `gh-pages` 分支 | 本地 Git 仓库在 S1 创建；远端和 Pages 源在 S5 前由用户确认；部署动作单独执行并留痕 |
| D-07 | 用户 2026-12-15：「远程仓库尚未创建，先本地自行创建并合理组织项目结构」 | S1 在本地 `git init -b main`，按社区实践初始化工程；只做本地提交，不添加远端、不推送 | 取消“等待授权才能本地初始化”的前置；提交规划见 6.4；S5 仍需 Q1 授权与远端 |
| D-08 | 用户 2026-12-15：「采用 MIT」 | 项目自有代码采用 MIT；上游词表仍为 CC BY 4.0；不复制上游 GPL 程序代码 | `LICENSE` 在 S1 写入；Vue 等随 HTML 分发代码的许可声明必须保留在单文件中（见 2.5、5.3.5） |
| D-09 | 用户 2026-12-15：「只支持现代浏览器」 | 以当前稳定 Chrome/Edge/Firefox/Safari 及现代移动浏览器为支持范围；不承诺旧浏览器 | 构建目标 `es2022`；不提供 Tailwind 3.4/旧 Android 路径；Chrome/Edge 本机实测，其他引擎未实测则如实标 UNVERIFIED（见 2.4） |
| D-10 | 用户 2026-12-15：「按需调整校验策略」 | 完整字节、唯一性、前缀码等严格校验只在构建期执行；运行时仅做必要结构检查，失败即关闭 | 消除构建期/运行期两套完整校验器；运行时检查项与构建期检查项分别测试（见 4.1.2、5.1.5） |

**边界说明**：用户「通过 gh-pages 部署」的指令授权的是部署方式与目标，不等于授权向任何未确认的仓库发布。本地建库与提交已获授权；执行到 S5 前必须确认仓库地址、可见性、分支与凭据（见第 8 章 Q1）。

#### 2.2.1 v1.1 审阅意见处置

审阅意见的核心判断成立，本版逐项处置如下；凡涉及运行时的结论仍以 S1/S4 的真实测试为准，不把方案级判断当作已验收结果。

| 编号 | 意见摘要 | 处置 | 落地 |
| --- | --- | --- | --- |
| P0-01 | 时钟回拨可延长 5 分钟有效期 | 采纳。墙钟 + 单调时钟双检查；任一显示已过期或墙钟倒退即按过期处理 | 4.4.2、5.5.3 |
| P0-02 | 旧剪贴板 Promise 仍可能写入系统剪贴板 | 采纳。写入单飞；未结束前禁用再次复制；清除/到期仍可执行；旧回调不更新新结果 UI；不承诺撤销已提交的写入 | 4.4.2、5.5.3、5.5.4 |
| P0-03 | 原 T0/T2、T6、T8 之间存在循环依赖 | 采纳。收敛为 S1–S5；S1 探针不依赖正式词表；S4 统一完成构建、验收与文档；S5 独立部署 | 第 6 章 |
| P0-04 | Windows Git 换行转换可能破坏词表原始字节 | 采纳。`.gitattributes` 保护原始字节；期望哈希单独存放且 `data:fetch` 不得写入；提交后做干净检出复验 | 3.2、4.1.1、4.1.2、S1 |
| P0-05 | GitHub Pages 项目路径可能与 OnePass 同源，既有 Service Worker 可跨路径控制 | 采纳。记录同源边界；高安全用途优先使用核验过的离线单文件；S5 检查实际部署环境的 Service Worker；不宣称 Pages 提供独立 Origin | 2.6、5.7.1 |
| P1-01 | `TextDecoder` 默认会移除 BOM，不能只靠解码结果拒绝 | 采纳。先检查原始字节首三字节 EF BB BF，再严格解码 | 4.1.2、5.5.2 |
| P1-02 | 构建期与运行期各维护整套词表校验 | 采纳。构建期完整校验；运行期只检查长度、元组形状、编码格式与非空提示等必要结构 | 4.1.2、5.1.5 |
| P1-03 | `validateConfig` 未明确拒绝未知字段 | 采纳。明确拒绝额外键，并与单测一致 | 4.2.1、4.2.2、5.5.2 |
| P1-04 | 对 CSP 拦截样式修改的描述过于绝对 | 采纳。负向测试区分标记内 `style` 属性与 CSSOM 修改；不要求 CSP 拦截 `element.style` 属性赋值；应用不使用运行时 CSSOM 改写 | 5.3.3、5.5.5 |
| P1-05 | 自研内联需处理任意 JS 字面量，复杂且易改语义 | 采纳。`vite-plugin-singlefile` 为唯一内联路径；组装脚本只做解析、CSP 注入与校验，不改写 JS；S1 失败即停止评估 | 5.2 |
| P1-06 | 部署时重建可能脱离已验收产物 | 采纳。发布授权绑定本地 Commit + 最终 HTML SHA-256；部署不重建，只核对批准候选并对现有 `dist` 重跑非构建校验；若重新生成，必须从同一提交形成并重新审阅候选 | 5.7.2、S4/S5 |
| P1-07 | 构建失败后旧 `dist` 可能被误认为本次成功 | 采纳。候选目录构建校验；成功后替换 `dist`；失败保留明确失败状态；发布以候选哈希为准 | 5.3.1、5.7.2 |
| P1-08 | 单文件分发未保留 Vue 等第三方许可 | 采纳。Vue 等实际分发代码的版权/许可文本内嵌 HTML 并写入 `THIRD_PARTY_NOTICES.md`；构建检查失败即阻断 | 2.5、5.3.5、5.4.1 |
| P1-09 | 每个 PARTIAL/UNVERIFIED 都要单独审批 | 采纳。区分不可豁免门禁与环境受限记录；后者如实登记，不逐项请求批准 | 2.7、9.1 |
| P2 | 任务、风险、决策、模块过度膨胀 | 采纳。5 个阶段、精简风险表、仅保留 S5 一个用户审批门禁、合并核心小文件；不放宽 A01–A15 | 第 4/6/7/8 章 |
| 产品-1 | 记忆提示可还原完整密码 | 采纳。任一区域可见即视为完整秘密暴露，禁止误导性保护文案 | 4.3.3、5.5.4 |
| 产品-2 | 拼音编码不一定等于自然全拼；反复筛选影响分布 | 采纳。统一称“拼音编码”，提示须记住原始编码；帮助区说明反复筛选会改变分布 | 1.2、4.3.3、5.5.4 |

### 2.3 本期范围与非目标

**本期范围**

- 词表固定、校验、生成与 provenance。
- 纯 TS 核心：参数校验、随机采样、密码格式、熵、长度估算。
- Vue 界面：参数面板、预设、结果区、中文记忆提示、显示/隐藏/复制/清除、说明与署名。
- 状态生命周期：5 分钟绝对截止、可见性切换、pagehide/BFCache 处理、复制成功/失败、错误处理。
- 构建：单文件 HTML、CSP 哈希、`SHA256SUMS.txt`、产物安全扫描。
- 测试：Vitest 单元/组件测试、Playwright 真实浏览器测试（file:// 与本地 HTTP）、A01–A15 证据。
- 部署：`gh-pages` 发布脚本与线上验证；不发布到 OnePass 仓库。

**明确不做**

- 不新增词表编辑、自建/优化词表、AI 故事生成、联网记忆辅助。
- 不做账号、同步、历史、密码管理、批量生成、自动挑词、逐词重抽、可编辑密码输入框。
- 不做 OnePass 派生/集成/协议改动、PWA、Service Worker、WASM、后端。
- 不做暗色主题切换、复杂导航、动效系统、组件库、国际化（界面以中文为准）。
- 不承诺移动端所有浏览器可用；未在真实设备验证的能力必须标注 `UNVERIFIED`。

### 2.4 浏览器基线（仅现代浏览器）

- **支持范围：** 当前稳定版 Chrome、Edge、Firefox、Safari，以及对应的现代移动浏览器（Android Chrome、iOS Safari）。不承诺旧 Android WebView、IE 或已停止维护的浏览器；不提供旧浏览器降级构建。
- **必须验收：** 本机 Windows Chrome/Edge 的 `file://` 单文件运行、CSP、剪贴板与三视口（320/390/1280 px）检查。Firefox/Safari 与真实移动设备不在本机自动化必需矩阵内，若未实测则标 `UNVERIFIED`，不得写成已通过。
- **构建基线：** `target: 'es2022'`（由 S1 实测锁定），Tailwind CSS 4 与现代 CSS 特性可直接使用；不做 `@layer`/`color-mix()`/`oklch()` 的旧浏览器兼容层。文本内容与核心功能不得依赖 CSS 才能理解。

### 2.5 许可证与署名决策

| 对象 | 处理 |
| --- | --- |
| 词表数据 | 保持上游 CC BY 4.0；`THIRD_PARTY_NOTICES.md` 写明来源仓库、commit、文件、SHA-256、转换方式（TAB 两列 → `[code, word]` JSON 并内嵌 HTML）、许可链接、来源资料（《现代汉语常用词表》、`rime/rime-wubi`） |
| 上游代码 | 不复制 C++/Qt 或生成器代码；上游 `LICENSE`（GPL-3.0）原样归档以便审查，不把其代码混入本项目 |
| 本项目源码许可 | 用户已确认采用 MIT（仅覆盖自有代码）；S1 写入 `LICENSE`；词表仍为 CC BY 4.0，不复制上游 GPL 程序代码 |
| 必要许可文本 | 归档上游 `LICENSE`、上游 README；仓库存放 `data/licenses/CC-BY-4.0.txt` 全文；单文件「关于」区展示可见署名与许可链接 |
| 随 HTML 分发的第三方代码 | Vue 运行时等实际进入产物的第三方代码，其版权与 MIT 许可文本必须内嵌在单文件（如「关于/许可」可展开区）并写入 `THIRD_PARTY_NOTICES.md`；只放在仓库文件中不足以保证离线独立分发合规 |
| 声明边界 | 不把词表声称为自有 MIT 数据；不声称新源码必须继承原程序 GPL；本方案未开展独立法律审计 |

### 2.6 部署边界与发布原则

- `gh-pages` 只发布 `verify:release` 产生且经用户批准的候选产物；发布授权绑定本地 Commit 与最终 HTML SHA-256，部署脚本**不重建**，只核对候选报告、现有 `dist/` 哈希并重跑非构建校验（见 5.7.2）。
- 部署脚本不做自动创建远端、不做自动推送主分支之外的代码仓操作；只把 `dist/` 内容发布到目标仓库的 `gh-pages` 分支（由 `gh-pages` 工具完成）。
- 发布是独立、显式、可审计的动作；任何自动化工作流不得绕过测试门禁发布。
- 失败即不发布；部署后验证失败按第 5.7.4 节处理，不以缓存或延迟为由跳过验证。
- **同源边界：** GitHub Pages 的 `https://<user>.github.io/<repo>/` 项目路径属于同一 Origin；若 OnePass 与 Diceware 最终位于同一 `<user>.github.io` 主机，它们共享 Origin，浏览器不会按路径隔离 localStorage、Cookie 或根作用域的 Service Worker。Diceware 自身不注册 Service Worker、不读写存储，但不能因此宣称拥有独立 Origin。高安全用途优先使用已核验哈希的离线单文件；Pages 定位为公开使用与下载渠道。S5 需记录目标 Origin 及现有 Service Worker 检查结果。

### 2.7 不可豁免门禁与环境限制

- **不可豁免（代码/产物导致不通过即阻断）：** A01–A08 的数据、随机、格式与熵；A09 的默认遮蔽与隐藏时 DOM 无明文；A10 的双时钟到期、操作前检查、旧定时器与页面生命周期契约；A11 的复制内容准确、单飞等待与失败降级；A12 的离线单文件、无应用主动网络与无持久化；A13 的单文件 CSP 与正式产物无测试/调试入口；A14 的本机 Chrome/Edge 三视口与键盘可用性；A15 的可复现、许可完整与产物哈希一致。任何一项失败或核心证据缺失均阻断 S4 完成。
- **环境限制（如实登记，不逐项请求批准）：** 未安装的真实移动设备、Firefox/Safari 未实测部分、屏幕阅读器实际播报、系统剪贴板历史/跨设备同步、OnePass 迁移实际效果、浏览器冻结/休眠期间无法准点执行清理、BFCache 在自动化中未被真实触发等。相应报告项写 `UNVERIFIED` 或 `PARTIAL`，不得算作 PASS；但不得因此阻止本地桌面版交付。若某项不可豁免断言只能由环境限制解释，则按不可豁免处理，不登记为限制。
- 除 S5 部署授权（Q1）外，S1–S4 不设置逐项“用户接受 PARTIAL”门禁；安全边界失败必须修复或停止，不能靠接受风险继续。

---

## 3. 总体架构

### 3.1 数据流与构建流水线

```text
固定上游 commit 的原始词表（data/upstream/，独立期望哈希 data/expected-sha256.json）
        │  S1：显式联网下载/复制，核对独立期望哈希，记录 commit、字节数与 SHA-256
        ▼
构建期完整词表校验（scripts/lib/wordlists.mjs，仅脚本/测试使用）
        ├─ 失败：拒绝生成/构建，不产出正式 HTML
        └─ 通过：data/generated/wordlists.json（提交入库，确定性生成）
                  + reports/wordlist-verification.json（本地产物）
                  │ 静态 import
                  ▼
Vue SFC + 纯 TS 核心 + Tailwind CSS
        │  scripts/build-candidate.mjs 串行编排：
        │  data:check → lint/format/typecheck/test → vite build（.build/web/）
        │  vite-plugin-singlefile：内联 JS/CSS
        ▼
单文件 HTML（此时尚无 CSP Meta；不含构建时间戳或本机路径）
        │  scripts/assemble.mjs
        │  解析最终 HTML → 计算所有内联脚本/样式 SHA-256 → 注入 Meta CSP → 复算校验
        │  scripts/check-artifact.mjs → 安全/形态/许可扫描
        ▼
候选目录（.build/candidate/），全部通过后整体换名为 dist/
  ├─ chinese-diceware.html       离线交付物（file:// 打开）
  ├─ index.html                  与上一行字节完全一致（GitHub Pages 入口）
  ├─ SHA256SUMS.txt              最终 HTML 的 SHA-256（二者均列出）
  └─ THIRD_PARTY_NOTICES.md      署名/许可声明副本（HTML 内同时保留必要声明）
        │  构建报告写入 reports/release-candidate.json：
        │  sourceCommit、sourceClean、htmlSha256、工具/锁文件摘要、构建结果
        │  S4：用户对 Commit + htmlSha256 形成发布候选记录
        └─ S5：核对批准候选与现有 dist（不重建）→ gh-pages --nojekyll → 线上验证
```

流水线原则：

1. **构建不联网。** 只有 `pnpm data:fetch`、`pnpm deploy`、`pnpm verify:deploy` 是联网步骤，且需要显式执行；`pnpm build`、`pnpm test` 只读取仓库内文件与已安装依赖。
2. **装配是最后一步。** CSP 哈希基于最终 HTML 文本计算；注入后不得再改动 HTML。任何后续修改都必须回到装配步骤重新计算并重新生成 `SHA256SUMS.txt`；`check-artifact` 对装配结果只读。
3. **单一产物。** 离线文件与 Pages 入口是同一份字节；不存在第二套 Vue 入口、第二份 CSS 或另一套构建配置。HTML 不嵌入时间戳、绝对路径、随机 ID 等不可复现内容。
4. **成功才存在 `dist/`。** 构建在 `.build/candidate-<id>/` 进行；开始构建时把旧 `dist/` 移到 `.build/previous-dist/<id>/`，失败时 `dist/` 保持不存在并写失败状态，只有全部检查通过才把候选目录换名为 `dist/`。`.build/` 可丢弃，`dist/` 只能由脚本生成，不手工编辑。
5. **证据与源码分离。** `reports/`、`.build/`、`dist/` 均被 Git 忽略；可提交的证据摘要写入 `IMPLEMENTATION_REPORT.md`。S5 的发布记录留在被忽略的 `reports/` 中，不制造“为记录部署而改源码”的新 Commit。

### 3.2 推荐目录结构

```text
chinese-diceware/
├─ Chinese_Diceware_JS_技术方案与实施任务书.md   # 基线原件，不改写
├─ Chinese_Diceware_JS_执行方案.md
├─ LICENSE                       # MIT（自有代码；S1 写入）
├─ README.md                     # 使用、开发、离线与部署说明
├─ IMPLEMENTATION_REPORT.md      # 可提交的实现/验证摘要
├─ THIRD_PARTY_NOTICES.md        # 发布站点与仓库的第三方许可汇总
├─ package.json
├─ pnpm-lock.yaml
├─ .gitignore
├─ .gitattributes                # 上游原始文件 -text；文本统一 LF
├─ .editorconfig
├─ .prettierrc.json
├─ eslint.config.*               # 由 create-vue 脚手架生成后按需补充
├─ tsconfig.json
├─ tsconfig.app.json
├─ tsconfig.node.json
├─ tsconfig.vitest.json
├─ index.html                    # Vite 入口（只含挂载点与标题）
├─ vite.config.ts
├─ vitest.config.ts
├─ playwright.config.ts
├─ data/
│  ├─ expected-sha256.json       # 独立固定的期望哈希；fetch 只读不写
│  ├─ upstream/
│  │  ├─ pinyin8k.wordlist
│  │  ├─ wubi8k.wordlist
│  │  ├─ README.upstream.md      # 上游说明/许可声明原文
│  │  └─ LICENSE.upstream        # 上游 LICENSE 原文（GPL-3.0）
│  ├─ licenses/CC-BY-4.0.txt     # 词表许可全文
│  ├─ provenance.json            # 固定 commit、来源 URL、字节数与 SHA-256
│  └─ generated/wordlists.json   # 脚本生成，纳入版本跟踪
├─ src/
│  ├─ main.ts
│  ├─ App.vue
│  ├─ env.d.ts
│  ├─ components/
│  │  ├─ ConfigPanel.vue
│  │  ├─ ResultPanel.vue
│  │  └─ InfoSection.vue
│  ├─ composables/
│  │  └─ usePassphrase.ts        # 状态、生命周期、剪贴板编排
│  ├─ services/
│  │  └─ clipboard.ts            # 只写剪贴板；不读取、不清除
│  ├─ core/                      # 纯 TS，不导入 Vue/DOM 组件
│  │  ├─ constants.ts            # 词表、预设、限制等常量
│  │  ├─ types.ts
│  │  ├─ config.ts               # 校验、未知字段拒绝与预设
│  │  ├─ random.ts               # 随机源与统一拒绝采样
│  │  ├─ generator.ts            # 生成、格式、熵与长度
│  │  └─ wordlists.ts            # 导入生成 JSON、冻结、运行期轻量结构检查
│  └─ assets/main.css            # Tailwind 入口与最小自定义样式
├─ scripts/                      # 全部为 .mjs，不进入应用 bundle
│  ├─ lib/wordlists.mjs          # 构建期完整校验/解析/确定性生成
│  ├─ lib/csp.mjs                # 内联资源哈希与 Meta CSP 注入
│  ├─ fetch-wordlists.mjs        # 显式联网下载并核对独立期望哈希
│  ├─ build-wordlists.mjs        # --write 生成/--check 只读比对
│  ├─ build-candidate.mjs        # 串行编排候选构建、切换 dist
│  ├─ assemble.mjs               # CSP 注入、最终文件与清单
│  ├─ check-artifact.mjs         # 安全/隐私/产物形态/许可扫描
│  ├─ serve-dist.mjs             # 本地静态服务（仅 dist）
│  ├─ deploy.mjs                 # 校验批准候选/现有 dist（不重建）、发布前检查、调用 gh-pages
│  └─ verify-deploy.mjs          # 线上 HTTP 哈希/CSP/浏览器冒烟
├─ tests/
│  ├─ unit/                      # 核心纯函数（含构建脚本共用的词表逻辑）
│  ├─ scripts/                   # .mjs 校验/CSP/候选构建辅助测试
│  ├─ component/                 # Vue 组件测试
│  ├─ e2e/                       # 真实 Chromium/fixture
│  └─ fixtures/                  # 小型虚构词表与错误样本（不进入产物）
├─ reports/                      # 本地产物（忽略；不含秘密）
├─ .build/                       # 候选/中间/旧 dist（忽略）
└─ dist/                         # 成功构建的最终产物（忽略）
```

说明：

- 工程初始化使用官方 `create-vue` 脚手架（TypeScript + Vitest + Playwright + ESLint + Prettier；不选 Router/Pinia 等无需求项），在临时目录生成后合并进仓库，删除示例代码；最终目录以本表为准。所有直接依赖在 S1 锁定精确版本。
- 构建期词表校验由 `scripts/lib/wordlists.mjs` 提供，脚本与单元测试共用；应用入口不导入脚本，因此完整校验器不进入最终 bundle。运行期 `src/core/wordlists.ts` 只做轻量结构检查，不复制完整校验逻辑。
- `data/generated/wordlists.json` 入库是为了让 `pnpm dev`、`pnpm build` 在无网络时直接工作，并使差异可审查；`data:check` 每次校验原始文件并比较生成结果，防止生成物漂移。
- `data/expected-sha256.json` 是独立固定的期望值，只有人工改动并提交才会变化；`data:fetch` 发现下载内容不符即失败，绝不自动更新期望值。
- `.gitignore` 至少包含：`node_modules/`、`.build/`、`dist/`、`reports/`、`test-results/`、`playwright-report/`、`.spa/` 等临时目录；`data/generated/` 不忽略。`reports/` 证据在本地保留，关键结论写入可提交的 `IMPLEMENTATION_REPORT.md`。

### 3.3 脚本命令（package.json）

| 命令 | 语义 | 关键约束 |
| --- | --- | --- |
| `pnpm data:fetch` | 显式联网下载固定 commit 的原始词表、README、LICENSE 到临时目录，核对 `data/expected-sha256.json` 后原子落盘并写 provenance | 仅人工执行；只读期望文件，不自动改写；与期望不符即失败且不覆盖已有正确文件；不隐式拉取分支 |
| `pnpm data:build` | `node scripts/build-wordlists.mjs --write`：离线完整校验原始字节，确定性地生成词表 JSON 与本地验证报告 | 任意断言失败即非零退出；临时文件+全量成功后替换，不写部分结果、不降级到样例词表 |
| `pnpm data:check` | `node scripts/build-wordlists.mjs --check`：只读校验原始文件、内存重建，比对已提交 JSON 与 provenance | 构建前置；不得修改任何文件；与 data:build 共用 `scripts/lib/wordlists.mjs` |
| `pnpm dev` | Vite 开发服务器（HMR） | 开发模式允许 Vite 注入方式，**不是**验收对象；验收只针对最终单文件 |
| `pnpm lint` | ESLint 检查 Vue/TS 与 `.mjs` 脚本 | 脚手架配置为基线；不得对关键安全规则使用行内禁用 |
| `pnpm format:check` | Prettier 只读格式检查（另有 `pnpm format` 本地修复） | 提交前通过；不改写原始上游文件与生成 JSON 的既有格式 |
| `pnpm typecheck` | `vue-tsc --build` 覆盖应用与测试的 TS 类型检查 | 使用脚手架生成的 tsconfig 引用；脚本 `.mjs` 由 lint 与测试覆盖 |
| `pnpm test` | `vitest run`（unit + scripts + component） | 串行执行；默认 Node 环境，组件测试使用锁定的 DOM 环境 |
| `pnpm build` | `node scripts/build-candidate.mjs`：data:check → vite build → singlefile 内联 → assemble → check-artifact → 切换候选到 `dist/` | 任一阶段失败即非零退出且不留下可误用的新 `dist/`；报告写 `reports/release-candidate.json`；不执行测试、不执行部署 |
| `pnpm serve:dist` | `node scripts/serve-dist.mjs`：在 `127.0.0.1:4173` 静态服务 `dist/` | 只服务最终 dist，不服务 Vite 中间物；不得用 `vite preview` 代替 |
| `pnpm check:artifact` | `node scripts/check-artifact.mjs`：只读检查现有 `dist/` 与候选报告的哈希、清单、CSP、许可与结构 | 不重建、不修改 dist；供 S4 审查与 `deploy` 预检使用 |
| `pnpm test:e2e` | `playwright test`（系统 Chrome/Edge；配置启动本地静态服务器） | 使用已存在且与候选报告一致的 `dist/`；否则失败并提示先 `pnpm build`；浏览器版本写入报告；禁止保留含秘密的截图/trace |
| `pnpm verify:fast` | `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build` | 提交前门禁；`build` 内含 data:check 与产物扫描，不重复执行 data:check |
| `pnpm verify:release` | `pnpm verify:fast && pnpm test:e2e` | 发布前完整门禁；全部通过后 S4 才形成候选记录 |
| `pnpm deploy -- --repo=<owner/repo> --approved-commit=<git-sha> --approved-sha=<html-sha256>` | `node scripts/deploy.mjs`：校验参数/候选报告/干净状态/HEAD → **不重建**，核对报告与 `dist/` → 对现有候选重跑非构建校验 → 发布 `dist/` 到 `gh-pages` | 仅 S5、Q1 明确授权后执行；分支固定 `gh-pages`，`--nojekyll`；任一不符立即中止；不挂接 `install`/`build`/`postinstall` |
| `pnpm verify:deploy -- <url> --approved-commit=<git-sha> --approved-sha=<html-sha256>` | `node scripts/verify-deploy.mjs`：取回根路径与主 HTML，比对候选报告的 SHA-256/CSP，并做无秘密的线上浏览器冒烟 | 需要网络和 Q1 确认的 Pages URL；不重建；不保留秘密截图；结果写 `reports/deploy-verification.json`，不留存凭据 |

构建脚本运行方式：**所有 `scripts/*.mjs` 与 `scripts/lib/*.mjs` 统一由 Node 26 执行**，不依赖 Node 原生 TypeScript 擦除，也不引入 tsx/ts-node 等额外运行器；共享校验逻辑通过 Vitest 的 Node 环境测试覆盖。`package.json` 用 `engines` 与 `packageManager` 固定 Node/pnpm 主版本，锁文件固定工具版本。

### 3.4 模块边界与测试注入边界

- `src/core/**` 不导入 `vue`、不访问 Vue 响应式对象、不直接读写 DOM（随机模块只依赖传入的随机源或 `globalThis.crypto`）；可在 Node 环境独立测试。核心文件按 3.2 合并为 `constants/types/config/random/generator/wordlists` 六个小模块，不再拆出独立 entropy/length 文件。
- `src/composables/usePassphrase.ts` 是唯一编排状态、双时钟、定时器、`document.visibilityState`、`pagehide`/`pageshow`、剪贴板调用与结果生命周期的地方。组件不自行设置定时器、不直接调用 `navigator.clipboard`。
- 依赖注入：核心函数接受显式的 `RandomSource`；控制器接受墙钟、单调时钟、定时器、剪贴板与可见性事件的依赖（工厂/参数），以便组件测试确定性地模拟。生产入口只组装真实依赖，**不**在 `window`、`import.meta.env`、URL 参数或全局对象上暴露测试钩子、种子或「跳过随机」开关。
- 上述接口参数会随代码存在于 bundle，但外部无法控制其取值；A13 的检查对象是「外部可控的测试 RNG 注入入口/不可达调试入口」，而不是禁止内部依赖注入。此边界须在代码审查与产物扫描中同时确认，不能仅靠注释声明。
- 词表数据只由 `src/core/wordlists.ts` 导入生成 JSON 并提供只读视图；组件不得直接读取 `data/` 文件或自行解析词表。
- 完整词表校验（字节、BOM、行数、列数、重复、前缀码）只存在于 `scripts/lib/wordlists.mjs` 与构建脚本；运行期 `src/core/wordlists.ts` 只检查加载对象长度、元组形状、编码格式和提示非空等必要结构。两者职责不同，不共享完整校验器；应用依赖图不得导入 `scripts/`。
- `scripts/assemble.mjs` 只读取、解析、计算哈希、注入 CSP Meta、校验并写出，不改写内联 JavaScript/CSS 语义；内联由 `vite-plugin-singlefile` 完成。`scripts/lib/csp.mjs` 的纯函数由 `tests/scripts/` 覆盖。
- 所有用户可见文本使用 Vue 模板插值（等价于 `textContent`）；禁止 `v-html`、`innerHTML`、`eval`、`new Function`、动态脚本/样式注入。CSS 类名必须静态可分析，不依赖运行时拼接类名生成关键样式。

---

## 4. 关键设计

### 4.1 词表供应链与校验

#### 4.1.1 获取与固定

- `data/upstream/` 归档固定 commit `5a37230adedf91453d8f255e7826415b034b8562` 下的两个 8k 文件、上游 `README.md`、上游 `LICENSE`。文件保持原始 UTF-8 字节，不重新编码、不手工改动。根目录 `.gitattributes` 设置 `* text=auto eol=lf` 与 `data/upstream/** -text`，避免 Windows 的 autocrlf 改写原始文件；S1 提交后必须在全新克隆/检出目录中复算 SHA-256。
- `data/expected-sha256.json` 是独立固定的期望哈希清单（至少覆盖两个词表原始文件及其字节数），已提交且是 `data:fetch` 的信任锚。期望值由人工/S1 从固定 commit 独立核对后写入并提交；`data:fetch` **只读**该清单，下载不符即失败，绝不自动更新期望值。
- `scripts/fetch-wordlists.mjs` 使用显式计算为 `raw.githubusercontent.com` 的 commit URL；只有 `data:fetch` 会联网下载词表，且不得回退到 `master`。它先下载到临时目录，全部文件与期望哈希和字节数匹配后才原子移入 `data/upstream/`；不符时不覆盖已有正确文件。若使用离线副本，同样必须通过期望哈希校验。
- 生成 `data/provenance.json`：仓库 URL、固定 commit、commit 日期、每个原始文件的路径/字节数/SHA-256、期望哈希、许可声明、上游 README/LICENSE 的 SHA-256、转换方式（两列 TAB → `[code, word]` 数组、顺序保留）、已知特殊词条（`aqiu / 阿Ｑ`）。不写入网络获取时间或构建时间戳等会破坏复现性的字段；需要审计下载时间时写本地 `reports/` 日志。
- 升级上游词表属于独立变更：先人工更新固定 commit、`data/expected-sha256.json` 与 provenance，再复核全部校验、更新报告和本文件的「调研快照」说明；不得仅改 JSON，也不得让脚本自动追逐新版本。

#### 4.1.2 构建期严格校验规则（S1 必须全部实现并测试）

| 规则 | 具体要求 | 失败行为 |
| --- | --- | --- |
| 字节与来源 | 原始文件 SHA-256/字节数与 `data/expected-sha256.json` 的独立固定值一致；provenance 声明的路径、commit、字节数、哈希与该次校验结果一致 | 阻止构建并报告期望/实际值；不自动“修复”期望清单 |
| 字符编码 | **先检查原始字节前 3 字节是否为 `EF BB BF`，是则拒绝 BOM**；再用 `TextDecoder('utf-8', { fatal: true })` 严格解码；拒绝控制字符、零宽/方向控制字符 | 阻止构建；不能只靠解码结果判断 BOM（`TextDecoder` 默认会移除 BOM） |
| 行结构 | 按 LF 切分；只允许文件末尾一个换行；拒绝空行与单独 CR；每行恰好两个 TAB 分隔字段（两列） | 阻止构建，不「宽松修复」 |
| 条目数量 | 恰为 8192 条数据行 | 阻止构建 |
| 编码列 | 匹配 `^[a-z]+$`；拼音长度 3–6，五笔长度恰为 4；保留原样，不转写 | 阻止构建 |
| 提示列 | 非空；只允许汉字与全角字母/数字（兼容 `阿Ｑ` 的 U+FF31）；拒绝空白、控制字符、隐藏格式字符与 HTML 元字符（尖括号、引号、`&`、反引号、反斜杠等） | 阻止构建；不得修改词条 |
| 编码唯一 | 8192 个编码互不相同 | 阻止构建 |
| 前缀码 | 在唯一性检查后，对编码排序副本检查相邻项 `next.startsWith(previous)`，不得命中 | 阻止构建并列出冲突对（截断输出但不隐藏数量） |
| 中文重复 | 统计相同提示对应不同编码的情况；本项目固定版本要求为 0，否则报告并阻止 | 阻止构建，交由人工确认记忆歧义，不自动去重 |
| 顺序与索引 | 无骰子序号列；不对条目排序或重排；数组索引即原始行序（0–8191） | 结构不符即阻止；如未来上游改结构，必须显式改解析器与文档 |

实际数据上的预期断言（来自本次调研，S1 重算确认）：拼音 8192 项、编码 3–6、唯一且无前缀冲突、提示无重复、1 个非纯汉字词条（`阿Ｑ`）；五笔 8192 项、编码全 4、唯一且无前缀冲突、提示无重复。若实际重算与这些值不一致，按基线要求报告真实差异并阻断，不编造替代词表。

**职责拆分（避免双份完整校验器）：**

- 以上字节、BOM、行结构、数量、唯一性、前缀码、提示唯一性等完整校验只在 `scripts/lib/wordlists.mjs` 中实现，由 `data:build`/`data:check` 与 Vitest 的 Node 测试调用，并随生成报告留存结果。
- 运行期 `src/core/wordlists.ts` 只做防误用/防损坏的必要结构检查：两个模式均存在；`entries` 为长度 8192 的数组；每项为两个非空字符串 `[code, word]`；`code` 匹配 `^[a-z]+$`；`stats.count === 8192`、最小/最大编码长度与 `stats` 一致。它**不**重算全表重复与前缀码（那由构建期保证），也**不**接受少于 8192 项的夹具或回退到内置样例；失败即生成失败并按 4.2.4 清空旧结果。
- 单元测试中可构造小型假数据测试核心算法；但凡是“正式词表”的入参路径，`generatePassphrase` 一律执行上述 8192 项轻量检查，不能以测试便利绕过。完整校验器通过共享的 `scripts/lib/wordlists.mjs` 单测覆盖，应用依赖图中不得出现它。

#### 4.1.3 生成物与报告

`data/generated/wordlists.json`（示意，正式文件包含完整条目）：

```json
{
  "formatVersion": 1,
  "sourceCommit": "5a37230adedf91453d8f255e7826415b034b8562",
  "lists": {
    "pinyin": {
      "entries": [["aba", "阿爸"], ["afuhan", "阿富汗"]],
      "stats": { "count": 8192, "minCodeLength": 3, "maxCodeLength": 6 }
    },
    "wubi": {
      "entries": [["aaad", "工期"], ["aaan", "工艺"]],
      "stats": { "count": 8192, "minCodeLength": 4, "maxCodeLength": 4 }
    }
  }
}
```

- 生成物保持 `entries` 顺序为原始文件顺序；转换阶段不重新转拼音、不自动去重、不修改编码、不丢弃任何行。
- `reports/wordlist-verification.json` 记录：每个原始文件的字节数/SHA-256、条目数、编码长度分布与最小/最大长度、唯一编码数、前缀冲突数、重复提示数、非纯汉字词条列表、最终生成物 SHA-256（若列入报告）、校验结果。报告不包含用户秘密（词表是公开数据）。
- `data:check` 在内存中重新执行校验与转换并与入库 JSON 逐项比较；不一致即失败，提示重新运行 `data:build` 并审查变化。

### 4.2 核心模块设计（纯 TypeScript）

#### 4.2.1 类型与函数边界

```ts
export type Mode = 'pinyin' | 'wubi';
export type Separator = 'none' | 'dash' | 'space';

export interface PassphraseConfig {
  mode: Mode;
  wordCount: number;
  digitCount: number;
  symbolCount: number;
  separator: Separator;
}

export type WordEntry = readonly [code: string, word: string];

export interface VerifiedWordlist {
  readonly mode: Mode;
  readonly entries: readonly WordEntry[];
  readonly minCodeLength: number;
  readonly maxCodeLength: number;
}

export type RandomSource = Pick<Crypto, 'getRandomValues'>;

export interface GeneratedPassphrase {
  readonly config: PassphraseConfig;
  readonly selected: readonly WordEntry[];
  readonly digits: string;
  readonly symbols: string;
  readonly password: string;
  readonly entropyBits: number;
  readonly length: number;
}

export function validateConfig(input: unknown): PassphraseConfig;
export function randomBelow(n: number, source: RandomSource): number;
export function randomChars(alphabet: string, count: number, source: RandomSource): string;
export function generatePassphrase(
  config: PassphraseConfig,
  wordlists: Readonly<Record<Mode, VerifiedWordlist>>,
  source: RandomSource
): GeneratedPassphrase;
export function calculateEntropy(config: PassphraseConfig): number;
export function estimateLengthRange(
  config: PassphraseConfig,
  wordlists: Readonly<Record<Mode, VerifiedWordlist>>
): { min: number; max: number };
```

规则：

- `validateConfig` 必须接收 `unknown`。输入必须是普通对象（非 null、非数组、非类实例），必须恰好包含 `mode/wordCount/digitCount/symbolCount/separator` 五个自有键；缺少键或出现任何未知键一律拒绝，禁止“只取需要的五个字段、忽略其余键”。随后显式检查 `typeof === 'number'`、`Number.isInteger`、范围、枚举；禁止 `==`、`Number(...)`、字符串转数字、布尔转数字等隐式转型。合法时返回仅含五个字段的新对象；非法时 `TypeError`/`RangeError`，错误消息不包含任何密码或随机值。
- `generatePassphrase`、`calculateEntropy`、`estimateLengthRange` 都必须先经 `validateConfig`（未知字段同样拒绝）。`generatePassphrase` 还检查 `wordlists[config.mode]` 存在、`mode` 字段对应、`entries.length === 8192` 及 4.1.2 定义的运行期轻量结构；对非 8192 的伪造正式词表抛错。测试中需要走生成路径时，使用测试代码构造的 8192 项虚构夹具（固定、可重复，不进入正式构建）；只测 `randomBelow` 等不含词表的纯函数时才允许更小数据。
- 生产随机源只有在调用生成时读取 `globalThis.crypto`；缺失、无 `getRandomValues`、调用抛异常均向上抛出，由控制器清除旧结果并显示不含秘密的错误。不得在模块加载时捕获并缓存一个伪造随机源。
- 只依赖传入的 `RandomSource`；测试传入可控假源，生产入口不暴露该参数给外部调用者；不得新增 `Math.random`、时间戳、seed、设备指纹等回退路径。

#### 4.2.2 参数、预设与默认值

| 参数 | 合法值 | 默认 |
| --- | --- | --- |
| `mode` | `pinyin` / `wubi` | `pinyin` |
| `wordCount` | 整数 3–12 | 5 |
| `digitCount` | 整数 0–12 | 6 |
| `symbolCount` | 整数 0–6 | 0 |
| `separator` | `none` / `dash` / `space` | `none` |

预设（保留当前 `mode` 与 `separator`，覆盖三个数量；切换预设立即作废旧结果但不自动生成）：

| 预设 | 词数 | 数字 | 符号 | 内部熵值（bit） | 显示（一位小数） |
| --- | ---: | ---: | ---: | ---: | ---: |
| 均衡（默认） | 5 | 6 | 0 | 84.931568… | 84.9 |
| 纯词语 | 7 | 0 | 0 | 91 | 91.0 |
| 增强 | 6 | 6 | 0 | 97.931568… | 97.9 |
| 128 bit 以上 | 10 | 0 | 0 | 130 | 130.0 |

- `validateConfig` 边界示例：`wordCount=3`、`12` 合法；`2`、`13`、`5.5`、`"5"` 非法；`digitCount=0`、`12` 合法；`symbolCount=0`、`6` 合法；枚举之外的分隔符非法。
- 未知字段拒绝的示例：`{ ...合法配置, extra: 1 }`、`{ ...合法配置, wordCount: 5, __proto__: ... }`（后者按自有键/原型规则处理）必须失败；“复制合法字段后再校验”不能成为绕过未知键检查的内部实现。
- 低于 75 bit 的提醒按**当前配置的理论熵**判断（严格 `< 75`）。它是产品提醒，不阻止生成；不得宣称普适安全阈值。默认组合 84.9 bit 不触发提醒。
- 设置只驻留内存；刷新恢复默认值。UI 状态、预设高亮与核心校验使用同一份常量与逻辑，避免界面与核心范围不一致。

#### 4.2.3 随机采样与输出格式

1. **固定字符集**：`DIGITS = '0123456789'`；`SYMBOLS` 为 ASCII 33–126 中非字母、非数字的 32 个标点（不含空格），应在模块加载时断言长度为 32、逐项唯一，并由单元测试固定完整集合。完整集合如下（代码块仅为数据展示）：

```text
!"#$%&'()*+,-./:;<=>?@[\]^_`{|}~
```

2. **`randomBelow(n, source)`**：仅接受整数 `1 ≤ n ≤ 65536`；取一个 16 位随机值；`limit = Math.floor(65536 / n) * n`；若 `value < limit` 返回 `value % n`，否则重抽；单次调用最多尝试 1024 次，耗尽抛出错误（失败即停止，绝不返回偏置值）；缓冲在 `finally` 中清零。不得使用 `Math.random()`；不得改用未经证明的取模捷径。对 `n = 8192` 等价于低 13 位（全 65536 个值均接受，每个索引恰好对应 8 个原始值）；对 `n = 10` 接受 0–65529，拒绝 65530–65535；对 `n = 32` 全部接受。
3. **抽取**：按 `wordCount` 次独立、有放回地从当前模式词表取 `entries[randomBelow(8192)]`；随后依次生成长度 `digitCount` 的数字串、长度 `symbolCount` 的符号串；每一步都使用新的随机取值。允许重复词、重复数字、前导零；不得去重、过滤、重抽或按「更好记」挑选。
4. **格式化**：`password = codes.join(separatorText) + digits + symbols`；`separatorText` 分别为 `''`、`'-'`、`' '`（U+0020）。固定后缀顺序，数字与符号后不加分隔符。不得 trim、大小写转换、Unicode 规范化、排序或插入额外字符。中文提示与实际编码一一对应，按原抽取顺序展示；界面统一称「拼音编码/五笔编码」，不得称为「标准全拼」或声称等同输入法结果，也不得由汉字反向生成编码。UI 必须明确「实际密码是 ASCII 编码，不是汉字」。
5. **结果**：构造函数返回 `{ config, selected, digits, symbols, password, entropyBits, length }`，其中 `entropyBits` 为完整浮点（显示层格式化），`length = password.length`（全部字符均为 ASCII，符合长度定义）。核心不持有定时器或全局状态。
6. **熵**：`H = wordCount × 13 + digitCount × log2(10) + symbolCount × 5`；使用完整浮点计算，界面保留一位小数（`toFixed(1)` 规则）。分隔符、词表选择、固定格式不增加熵。不得展示「破解年限」「军用级」等无依据表述；熵只是生成过程的理论值。
7. **长度估算**：生成前显示范围：

```text
min = wordCount × minCodeLength + (separator === 'none' ? 0 : wordCount - 1) + digitCount + symbolCount
max = wordCount × maxCodeLength + (separator === 'none' ? 0 : wordCount - 1) + digitCount + symbolCount
```

词表最小/最大编码长度来自验证后的生成元数据（当前实际：拼音 3–6，五笔 4；默认组合为 21–36 字符），不得把平均长度当作确定长度；生成后按实际 `password.length` 显示。

#### 4.2.4 安全错误处理

- 随机源缺失、抛错、连续拒绝超限：生成失败，清空旧结果与定时器，UI 回到未生成状态并显示非敏感提示（例如「当前浏览器无法提供安全随机数，未生成结果」）。错误提示不含秘密、随机字节或配置以外的敏感内容。
- 运行期词表轻量结构检查失败时走同一条失败路径：清空旧结果与定时器，不生成、不回退到样例词表或部分数据，提示「词表数据无法通过完整性检查，未生成结果」。完整哈希/前缀码校验不在运行期重复执行，其保证来自构建期校验和产物扫描。
- 任何错误都不得保留旧的可见密码或中文提示；不得以「显示上次成功结果」兜底。
- 核心与 UI 均不得把密码、中文提示、随机字节写入 `console`、日志、异常消息、测试报告、截图或分析数据。

### 4.3 界面与交互设计（Vue + Tailwind）

#### 4.3.1 组件划分

```text
App.vue
├─ 页面标题与副标题（中文密码短语生成器 / 本地随机生成 · 不联网 · 不保存）
├─ ConfigPanel.vue
│  ├─ 词表/编码方式：拼音编码 / 五笔编码（分段按钮）
│  ├─ 快捷配置：均衡 / 纯词语 / 增强 / 128 bit 以上
│  ├─ 随机词语、随机数字、随机符号（− / 数值 / + 步进器）
│  ├─ 词间分隔符：无 / 连字符 / 空格（分段按钮）
│  ├─ 理论随机熵（一位小数）与「预计长度」范围
│  └─ 低于 75 bit 时的非阻断提示
├─ 生成按钮（未生成时「生成密码短语」，已有结果时「重新生成」）
├─ ResultPanel.vue（仅在已生成时渲染）
│  ├─ 实际密码：默认固定占位遮蔽；[显示/隐藏] [复制/正在复制…（禁用）] [清除]
│  ├─ 字符长度与生成时熵
│  ├─ 中文记忆提示：默认隐藏；[展开/收起记忆提示]
│  │  └─ 编号词卡：汉字 + 对应编码；后缀（数字/符号）单独列出
│  └─ 提示：实际密码是拼音/五笔编码（ASCII 小写），不是汉字；任一区域可见即完整秘密已暴露
└─ InfoSection.vue
   ├─ 使用说明（生成后尽快记忆并建立离线备份；不可恢复）
   ├─ 安全边界（剪贴板历史/跨设备同步、OnePass 主密码更换影响、无网络/不保存、反复筛选会改变分布）
   ├─ 记忆说明（提示显示「拼音编码」；编码不保证等同自然全拼或输入法结果，以界面显示为准）
   └─ 关于及署名（上游词表、commit、CC BY 4.0、自有代码 MIT、内嵌第三方许可、静态外链声明）
```

组件职责约束：

- `ConfigPanel` 只读当前配置与派生熵/长度，通过事件请求变更；不直接修改结果对象；预设和数量变更统一交给 `usePassphrase.ts` 失效旧结果。
- `ResultPanel` 只负责展示与触发动作（显示/隐藏、提示展开、复制、清除）；不自行计时、不直接访问剪贴板、不额外复制/缓存/持久化秘密。它由 props 渲染秘密，但不把密码副本写入组件自己的状态、`data-*` 或存储；复制按钮的禁用状态来自控制器的 `copyInFlight`。
- `App.vue` 只负责组装布局、把控制器状态与动作传给组件，不增加第二份秘密状态、不自行处理定时器或剪贴板。
- `usePassphrase.ts` 持有唯一的结果状态、双时钟与定时器，所有敏感动作先经过到期检查；复制单飞状态也由它统一维护。
- `InfoSection` 只包含静态说明和外部资料链接；链接使用普通 `<a href>`，仅用户显式点击时导航，不加载远程内容、不自动预取、不在页面内嵌 iframe/脚本/图片。填入的固定说明包括许可、拼音编码命名与反复筛选的统计影响。

#### 4.3.2 布局与视觉约束

- 单页中文界面；桌面白色卡片居中，移动端单列；浅色背景、白色卡片、青蓝主色；不做暗色主题切换、复杂导航、强装饰。
- 不引入外部字体、图标库或图片资源；使用系统字体栈与纯文本按钮（必要时使用内联 SVG 符号，但不产生外部请求）。唯一的图形是内联 `data:` favicon，由 5.1.2/5.3 明确以 `img-src data:` 允许，不引入网络域名。
- 表单控件都有明确的 `<label>`/`aria-label`；分组使用 `fieldset`/`legend` 或等效可访问名称；预设按钮使用 `aria-pressed` 表达当前状态；步进器禁用态正确设置 `disabled`。
- 触控目标尽量不小于 44px（如 Tailwind `min-h-11` 或更高）；窄屏 320/390px 无横向滚动；长密码与长提示可换行。
- 密码以等宽字体展示，使用 `white-space: pre-wrap` 并允许任意断行（如 `overflow-wrap: anywhere` / `break-all`），确保含空格的密码在视觉上保持空格且不插入真实换行字符；视觉换行不得修改文本。`password.length` 与复制内容都以原始字符串为准。
- 遮蔽占位使用固定文字（例如 `••••••••••••`），不带 `data-*`、`title`、`aria-label` 中的秘密，也不暗示真实长度；长度通过独立字段显示。
- 低熵提醒、错误、复制状态与到期提示不得包含密码或提示词内容。`aria-live` 仅播报动作结果（如「已复制」「复制失败」「结果已清除」），不得播报秘密本身。
- 首屏聚焦参数和生成动作；初次加载不自动生成。结果出现后默认仍遮蔽；用户显式点击才显示。键盘 Tab 顺序自然，显示/隐藏、复制、清除均可键盘操作，焦点可见。

#### 4.3.3 结果展示契约

- 生成结果包含：实际 ASCII 密码、按抽取顺序的中文词卡（编号、汉字、原始编码）、完整后缀（数字与符号）、字符长度、生成时熵。
- **秘密暴露模型：** 实际密码与完整中文记忆提示（词序、汉字、原始编码、数字/符号后缀）任一部分都足以或共同足以重建密码；两者默认都隐藏，可以分别控制显示，但**任一区域可见即按“完整秘密已暴露”处理**。界面不得在只显示密码或只展开提示时显示“另一部分仍受保护”“密码安全”等误导性状态，只可提示这属于完整秘密的一部分。
- 任何显示/展开动作必须先通过截止时间检查（墙钟与单调时钟）；隐藏动作本身不要求未到期，清除始终可用。
- 隐藏状态：
  - 不渲染密码或提示词文本；不得在 `data-*`、`title`、`value`、隐藏 `<input>`、`aria-label`/`aria-describedby`、注释或 `display:none` 节点中保留明文副本。
  - 不通过 CSS 隐藏仍然存在于 DOM 的明文（如仅加 `hidden` 类）；必须用条件渲染（`v-if`）真正移除节点。
  - 遮蔽状态与「尚未生成」状态不同：前者可操作复制/显示/清除，后者不显示结果动作。
- 显示状态：密码通过插值渲染；中文词卡按原顺序渲染，编号从 1 开始；后缀单列，不混入词卡顺序；中文提示与编码一一对应；界面统一显示「拼音编码」「五笔编码」标签，不写成「标准全拼」。
- 复制只复制 `result.password`（完整 ASCII 字符串，不加换行、不复制词卡、说明或格式）。复制成功必须等 `clipboard.writeText()` 的 Promise 兑现；不得在点击时立即显示「已复制」。
- **复制单飞与不可撤销性：** `copyInFlight` 为真时复制按钮保持禁用并显示「正在复制…」，不发起第二次写入；新的生成/清除/到期仍可执行且不等待旧复制结束，但旧复制未兑现前不得再次复制。旧请求的 Promise 完成后只能：清除全局 `copyInFlight`；若其 generationId 仍匹配当前结果、结果仍存在且未过期，才可显示「已复制」或失败提示；否则不改变新结果/已清除状态的 UI。Promise 被拒绝时不重试自动写入。**已提交给浏览器的 `writeText()` 无法由应用取消，清除/到期/重新生成都不能保证系统剪贴板中的旧秘密被撤销或覆盖**；页面必须如实说明，不宣称已清空剪贴板。
- 「复制」不得读取或清除系统剪贴板；不自动加「清除剪贴板」等额外行为；不通过读取剪贴板“验证”写入。失败时不显示成功状态，并提示用户点击「显示」后手动选择复制；不得自动揭示明文。
- 清除只移除 UI 与内存中的引用、DOM 节点和可控缓冲；复制在途时也允许清除，但无法撤回已经提交的系统剪贴板写入。不宣称能擦除 JavaScript 字符串、浏览器进程内存、系统剪贴板、交换文件或截图。说明文字须与基线一致。
- 静态文案必须包含：生成结果无法由工具恢复，记忆确认前应在安全环境建立离线应急备份；剪贴板历史/跨设备同步可能记录秘密；对已在使用的 OnePass 账户，更换主密码意味着需要重新迁移网站密码；实际密码为 ASCII 编码而非汉字；记忆提示中的「拼音编码/五笔编码」不保证等同自然全拼或输入法结果，必须以界面显示的编码为准；反复重新生成并挑选“更好记”的结果会改变随机分布，工具不设次数上限但用户应知悉这一点；可提示「先随机抽取，再用画面或故事记忆，不能先编故事再选词」。UI 不提供 AI 辅助或联网能力。

### 4.4 状态与生命周期设计

#### 4.4.1 状态机

```text
idle（未生成）
  │ 点击生成 / 重新生成（先销毁旧结果与定时器）
  ├─ 成功 → ready（result 存在；passwordVisible=false；hintVisible=false；记录 wallStart=now()、monoStart=monoNow()）
  └─ 失败 → idle（保留非敏感错误提示）

ready（已生成、默认遮蔽）
  ├─ 显示/隐藏密码、展开/收起提示：先检查到期；未到期则切换对应标志并更新 DOM
  ├─ 复制：先检查到期且 copyInFlight=false；置 copyInFlight=true；Promise 兑现后才在仍匹配当前结果时提示「已复制」，失败按同一条件提示手动复制
  ├─ 清除 → idle（允许在复制在途时执行；copyInFlight 保持到旧 Promise 结束）
  ├─ 改参数/换模式/点预设/重新生成 → 先销毁旧结果，再进入对应流程（重新生成见上）
  ├─ 双时钟任一判定到期（定时器触发、任意操作前、visibility/pageshow 恢复）→ idle（提示已到期）
  ├─ visibilitychange 隐藏 → 保持 ready，但两个可见标志立即置 false；可见后保持遮蔽并检查到期
  ├─ pagehide → idle
  └─ pageshow（含 BFCache 恢复）→ 若仍有结果，一律清除，不复活旧结果
```

#### 4.4.2 控制器字段与规则

控制器（`usePassphrase.ts`）至少维护：

| 字段 | 含义与规则 |
| --- | --- |
| `config` | 当前五个配置参数；仅驻留内存；变更通过 `validateConfig`/预设逻辑；刷新恢复默认 |
| `result` | `GeneratedPassphrase \| null`；秘密只在内存中；idle 时必须为 `null` |
| `passwordVisible`、`hintVisible` | 独立布尔；默认 `false`；清除/失效/隐藏页面时置 `false` |
| `wallStart` | 生成成功时注入墙钟的读数；期限 300000 ms |
| `monoStart` | 生成成功时注入单调时钟的读数；期限 300000 ms |
| `generationId` | 每次生成/清除/失效递增；定时器回调、复制回调、异步完成后都必须核对，防止旧任务影响新结果 |
| `copyInFlight` | 剪贴板单飞标志；只有 `writeText()` 的 Promise 结束（兑现或拒绝）才复位；新生成、清除、到期、可见性变化都不得提前复位 |
| `timerId` | 当前到期定时器；任何失效/清除/重新生成/卸载都必须 `clearTimeout` |
| `errorMessage` | 仅非敏感信息；生成失败回到 idle；不保留旧结果 |
| `statusMessage` | 复制成功/失败、已清除、已到期等非秘密提示；不得包含秘密 |

规则细化：

1. **生成前先失效。** `generate()` 首先销毁旧结果、清定时器并递增 `generationId`；再调用核心生成。复制在途时不得把 `copyInFlight` 置回 `false`（该写入无法取消）。新结果成功时记录本次唯一的 `generationId`、默认遮蔽，令 `wallStart = wallNow()`、`monoStart = monoNow()`，并按双时钟安排到期检查；失败时保持 idle，旧结果不得恢复。
2. **到期由双时钟共同权威判定。** 使用注入的两个时钟：

   ```text
   TTL = 300000
   wallElapsed = wallNow() - wallStart
   monoElapsed = monoNow() - monoStart
   expired = wallElapsed < 0 || wallElapsed >= TTL
          || monoElapsed < 0 || monoElapsed >= TTL
   ```

   `wallElapsed < 0` 表示墙钟回拨，按过期立即清除（fail closed），不等待单调时钟；`monoElapsed < 0` 表示注入时钟异常，同样关闭。`performance.now()` 在部分平台的系统休眠/节流期间可能暂停，因此不得以“单调时钟还没到 5 分钟”为由跳过墙钟检查；反过来墙钟回拨也不能延长寿命，由单调时钟兜底。定时器只是主动清理手段：生成后按两时钟剩余时间的较小值安排；触发时重新调用同一判定，若未到期（例如定时器提前触发）则按剩余时间重排，不得仅凭“定时器触发”就提前清除。任何显示、隐藏、展开、收起、复制、可见性恢复等操作前都必须调用该判定。后台节流、系统休眠或页面被冻结会推迟定时器回调，无法保证恰在第 300 秒执行清理；恢复后的下一次触发/操作立即检查并清除，这属于如实记录的环境边界，不宣称冻结期间准点擦除。
3. **旧定时器不得误清。** 定时器回调捕获 `generationId`，只有仍匹配当前 generation 且双时钟判定过期时才允许清除；所有失效路径也同时 `clearTimeout`，双重防护。页面卸载/测试销毁时解除监听并清定时器。
4. **参数变化。** 调整词数/数字/符号/分隔符/模式、点击任意预设均先销毁旧结果与定时器并递增 `generationId`，再应用新值；不自动生成。不改变结果对象的边界点击（步进器已到边界应禁用，点击禁用控件不产生任何事件）不得清除结果；点击当前已选预设按“切换/应用预设”语义先清除旧结果（需组件测试固定该行为）。复制在途状态不因参数变化复位。
5. **页面可见性。** `visibilitychange` 为隐藏时立即把 `passwordVisible` 与 `hintVisible` 置为 `false`，保持 `result`、双时钟起点与定时器；重新可见时保持遮蔽并立即检查是否到期。隐藏/恢复都不取消复制写入，也不提前复位 `copyInFlight`；复制 Promise 可能仍在后台兑现。不要假设后台定时器按时触发。
6. **页面离开与恢复。** `pagehide` 清除结果、可见标志、定时器并递增 `generationId`；`pageshow`（含 BFCache 恢复）时只要 `result` 非空就立即清除，确保不复活旧秘密。`copyInFlight` 只能在旧 Promise 结束后复位；若页面进入 BFCache 而 Promise 永不兑现，复制能力在恢复后保持禁用，直到真正重载页面。这是不引入第二个并发写入与不假设“超时即未写入”的代价。监听器在应用卸载/测试销毁时解除。
7. **复制单飞与竞态。** 复制仅允许在 `result` 存在、未到期且 `copyInFlight === false` 时发起：捕获当时 `generationId`，将 `copyInFlight` 置 `true`，调用唯一的 `clipboard.writeText(result.password)`。无论 Promise 兑现或拒绝，最终都复位 `copyInFlight`（因为期间不存在第二次写入）；只有在该 `generationId` 仍匹配、`result` 仍存在且结算时仍未到期时，才允许更新“已复制/复制失败”的状态。若结算时已到期，则执行清理解除结果，不显示成功。清除、到期、重新生成、页面隐藏、参数变化都不能取消已提交的写入或使其 Promise 提前结束；旧回调不得改变新结果状态。复制提示不得包含密码。Promise 永不结算时不得用超时释放单飞锁（超时无法证明写入没有发生）。
8. **异步、时钟与定时器测试。** `wallNow`、`monoNow`、`setTimeout/clearTimeout`、剪贴板 `writeText` 以及可见性/pageshow/pagehide 事件处理都通过可注入依赖测试；生产分别使用 `Date.now`、`performance.now`、`setTimeout/clearTimeout`、`navigator.clipboard.writeText` 和真实页面事件。测试必须能分别制造：墙钟回拨、墙钟前跳、单调时钟暂停、单调时钟达到 TTL 而墙钟未到、定时器提前触发、定时器大幅延迟。测试依赖注入不得暴露到 `window`、URL、`import.meta.env` 或全局对象。
9. **无持久化。** 不调用任何存储、Cookie、IndexedDB、Cache API；不把配置或结果写入 URL（查询/hash）；不使用 `history.pushState` 保存结果；刷新即回默认。
10. **JS 内存边界。** `randomBelow` 的 16 位缓冲在 `finally` 清零；结果清除时解除引用并移除 DOM。说明与报告必须承认 JS 字符串不可变、无法保证彻底擦除内存；不得声称「内存已彻底清零」或「机密已被安全擦除」。
11. **不读剪贴板。** 不调用 `clipboard.readText()`、不调用清除剪贴板的 API，不通过粘贴/输入框“确认”复制结果；单飞只是避免并发写入，不代表能撤销或读取剪贴板内容。

### 4.5 隐私与安全约束的代码落地

| 约束 | 代码层要求 | 验证方式 |
| --- | --- | --- |
| 随机源唯一 | `Math.random`、时间戳、seed、设备信息、第三方 RNG 不得参与生成；生产只取 `globalThis.crypto.getRandomValues` | 单元测试（A06）+ 源码审查 + 产物扫描 |
| 无外部请求 | 应用不调用 `fetch`/XHR/WebSocket/EventSource/`sendBeacon`；无外部脚本/样式/字体/图片/iframe；无远程模块导入。普通 `<a href>` 静态外链不算应用请求，只在用户显式点击时导航，不自动预取 | 产物扫描（A13）+ E2E 请求监听（A12） |
| 无持久化 | 无 `localStorage`/`sessionStorage`/`indexedDB`/`document.cookie`/`caches`/Service Worker；无存储调用 | 组件测试 spy + E2E 存储检测（A12） |
| 无动态执行 | 无 `eval`、`new Function`、动态 `<script>`/`<style>` 注入；无 `v-html`/`innerHTML`；无动态 import | 源码审查 + 产物扫描 + CSP 负向测试 |
| 无模板样式属性/运行时 CSSOM 改写 | 不使用 `:style` 绑定、内联 `style` 属性、`v-show`（它写内联样式）或运行时拼接关键 CSS 类；不用会注入 `<style>` 的 CSS-in-JS；不使用 `element.style` 等 CSSOM 写入；不假设 CSP 会阻止 CSSOM 修改 | 模板/源码审查 + 产物 `<style>` hash 检查 + CSP 负向测试只针对 HTML 样式属性与标记内联样式，不把 CSSOM 测试误当 CSP 阻断 |
| 秘密不进 DOM（隐藏时）与暴露语义 | 遮蔽分支不渲染秘密节点；不使用隐藏输入框、`title`/`data-*`/注释存储明文；密码与提示分别隐藏，但界面明确任一可见即完整秘密已暴露，不显示“仍受保护” | 组件 DOM 文本/属性断言（A09）+ E2E DOM 检查 + 文案断言 |
| 剪贴板只写、单飞 | 只调用 `clipboard.writeText(result.password)`；不读取、不清除剪贴板；`copyInFlight` 期间禁用再次复制；清除/到期不假装取消已提交的写入 | 控制器测试（A11，含挂起 Promise/旧 generation）+ 组件禁用态测试 + E2E |
| 秘密不进日志/报告 | 不自写 `console` 输出秘密；测试不打印秘密；Playwright 不保留揭开状态截图/trace；错误消息只描述失败 | 测试审查 + 失败产物检查 |
| 依赖受控 | 运行时代码只有 Vue（内联）与自身代码；开发依赖由脚手架与必要工具组成、精确锁定并审查；不引入未知 postinstall 脚本 | `pnpm-lock.yaml` 审查、构建产物扫描、S1 安装记录 |
| 许可随产物保留 | 自有代码 MIT；词表 CC BY 4.0 归属完整；Vue 等实际分发代码的版权/MIT 文本内嵌 HTML 并汇总到 `THIRD_PARTY_NOTICES.md`；不复制上游 GPL 程序代码 | 产物许可扫描（A15）+ 许可文本人工核对 + S4 报告 |
| 无 OnePass 关联 | 不导入 OnePass 代码、不读写其数据、不跳转填充、不修改其仓库 | 文件范围审查 + 人工确认 |

## 5. 构建、验证与部署

### 5.1 Vite + Vue + TypeScript + Tailwind CSS 构建配置

#### 5.1.1 依赖与锁版本

- **工程初始化方式：** S1 用官方 `pnpm create vue@latest` 在临时目录生成标准工程（TypeScript、Vitest、Playwright、ESLint、Prettier；不选 Router/Pinia），把生成结果合并进仓库并删除示例组件、示例测试与演示路由。直接依赖的最终版本以脚手架实际生成、S1 安装并通过检查的 `pnpm-lock.yaml` 为准；第 1.3 节的版本只作调研候选，不写死到方案执行逻辑中。
- `package.json` 声明 `"type": "module"`、`"packageManager": "pnpm@11.24.0"`，直接依赖写精确版本（不带 `^`/`~`），并提交 `pnpm-lock.yaml`。运行时 `dependencies` 只有 `vue`；不得引入 Router、Pinia、组件库、图标库、日期库或 UI 工具库。Vue 编译后内联，不产生网络请求。
- `devDependencies` 由脚手架生成的社区标准工具加最小必要项组成：脚手架提供的 Vite、`@vitejs/plugin-vue`、TypeScript、`vue-tsc`、Vitest、`@vue/test-utils`、DOM 环境（`happy-dom` 或 `jsdom` 仅选一个）、`@playwright/test`、ESLint/Vue 与 Prettier 集成、`@types/node` 等；新增 `tailwindcss`、`@tailwindcss/vite`、`vite-plugin-singlefile`、`parse5`、`gh-pages`。不引入额外打包器、CSS-in-JS、`tsx`/`ts-node` 或第二套 lint 框架。
- **Node/pnpm 版本：** S1 使用并验证当前环境 Node `26.15.0` 与 pnpm `11.24.0`，在 `engines`、`packageManager` 和实现报告中记录；若要改换 Node 主版本，先作为环境变更重新跑 S1 与 S4，不在执行中静默切换。
- 不配置 `preinstall`/`install`/`postinstall`/`prepare` 自动执行项目脚本。pnpm 默认拦截依赖安装脚本；对必需的依赖安装脚本，逐项检查后只允许明确名单并记录理由，禁止为图省事全局放开，也不使用 `--ignore-scripts` 掩盖问题。
- 构建与测试阶段不允许访问远程 CDN、下载浏览器、拉取词表或安装包（`pnpm install` 与 S1 的一次性词表获取属于独立准备步骤，必须在执行报告中单独记录其网络行为；部署阶段的网络行为单独记录）。

#### 5.1.2 入口 HTML

`index.html` 只提供最小挂载点与静态元信息，作为 Vite 输入（最终 CSP 由 5.3 的组装脚本注入）：

- `<html lang="zh-CN">`；UTF-8 字符集（置于 `<head>` 最前，满足 1024 字节内要求）；响应式 `viewport`；中文标题。
- 静态 favicon 使用内联 `data:image/svg+xml`（URI 编码、无脚本、无外部请求），配合 CSP 的 `img-src data:`；避免浏览器在 GitHub Pages 上自动探测 `/favicon.ico` 产生额外请求。S4 的 E2E 网络监听必须确认不产生 `/favicon.ico` 请求。
- 无外部字体、图片、脚本、样式链接，无第三方分析、无预加载、无 Service Worker 注册、无额外内联脚本。
- `<div id="app">` 与指向 `src/main.ts` 的 module 脚本入口；真正的 CSP meta 不手写在源 `index.html` 中，而由 5.3 的组装脚本在所有内联资源生成后注入，避免源模板与最终哈希不一致。
- 可添加 `<meta name="referrer" content="no-referrer">`；外链（仅“关于”区）使用 `rel="noopener noreferrer"` 与 `target="_blank"`，并在点击前提示将打开外部网站。除这些用户主动点击的外链外，页面运行不访问网络。

#### 5.1.3 Vite 配置目标形态

配置目标（具体字段名与组合以 Vite 8 实际 schema 和 S1 实测为准）：

- 插件：`@vitejs/plugin-vue`、`@tailwindcss/vite`、`vite-plugin-singlefile`。
- `base: './'`（单文件无外部资源，相对基地址仍是防御性约束）；`build.outDir` 设为 `.build/web`，禁止直接输出到 `dist` 作为最终发布物；`emptyOutDir: true`。
- 生产构建：关闭 sourcemap；CSS 合并（不拆分）；禁止动态导入，保证只有一个 JS chunk；不生成 modulepreload / preload 标签；不自动复制 `public/` 中不可信资源（本项目不建立 `public/` 目录，favicon 在 `index.html` 内联）。
- 目标：`target: 'es2022'`（用户已确认仅支持现代浏览器，不再等待浏览器基线审批）。Vite 8 默认使用较新的 baseline；Tailwind 4 输出同样面向现代浏览器，不提供旧 Android/IE 兼容构建。
- 源码保持可读，安全保证不依赖混淆或压缩；生产构建可使用 Vite 默认压缩以减小体积，但不启用字符串加密、控制流混淆等不可审查手段。关闭 sourcemap，避免额外文件/调试信息进入 dist。
- `define` 不注入任何秘密、路径、机器名、用户名、构建时间或自定义调试开关；不使用 `.env`/`import.meta.env` 承载配置。项目不需要自定义环境变量。
- 开发服务器只用于编码调试，不承担验收；最终验收只加载 `.build` 组装后的 `dist/chinese-diceware.html` 或用 `file://` 打开它。禁止用 `vite preview` 的结果代替最终单文件验收（它不执行 5.3 的最终 CSP 组装）。
- 不启用 PWA、Service Worker、Workbox、bundle 分析器上报、远程 manifest 等。若确需排查产物体积，可使用本地分析命令，但不得进入发布链。
- Vite 8 的底层是 Rolldown：不得假设任意 Rollup 专用插件都可用；配置中避免依赖未验证的 Rollup-only 选项。`vite-plugin-singlefile` 的 `useRecommendedBuildConfig` 可能修改输出配置；S1 必须检查它最终产出的标签与哈希，不盲信默认值。

#### 5.1.4 Tailwind CSS 4

- 主样式文件 `src/assets/main.css` 使用 `@import "tailwindcss" source(none);` 关闭 Tailwind 4 的自动来源探测，再用 `@source "../**/*.{vue,ts}";` 显式限定到 `src/` 下的组件与类名代码，避免扫描 `tests/`、`scripts/`、`node_modules/` 或词表数据导致 CSS 膨胀或意外纳入测试字符串。该语法及实际扫描结果由 S1 验证；若版本行为不同，记录并以 `tests/` 类名验证不进入最终 CSS。
- 主题只使用 `@theme` 定义少量设计令牌（主色、背景、文字、圆角、字体族），不引入外部字体。常见视觉约束：浅色背景、白色卡片、青蓝主色、无暗色切换、无复杂动效、无阴影过重。
- 所有关键 class 使用静态完整字符串（如 `"min-h-11"`），不得运行时拼接（如 `` `bg-${color}-500` ``）；Tailwind 4 的扫描不会为拼接字符串生成类。条件类名使用完整字面量映射，且不承担“隐藏秘密”的唯一职责（隐藏使用 `v-if`）。
- 禁止 `@apply` 到运行时注入的样式、禁止内联 `style` 属性、`:style` 绑定、`v-show`、CSS-in-JS 与 `<style>` 运行时注入；否则会破坏纯哈希样式 CSP 与“隐藏时无 DOM 明文”的保证。
- 使用系统字体栈（含中文 UI 字体回退）与等宽字体栈；不打包字体文件。密码展示采用 `white-space: pre-wrap` + 允许断行，视觉换行不改变原始字符串。
- Tailwind 4 生成的现代 CSS（例如 `@property`、`color-mix()`、`oklch()`、cascade layers）在 Chrome/Edge 159 桌面版可用，但必须由 S4 在真实产物上验证；仅面向 2.4 节的现代浏览器，不承诺旧 Android WebView。

#### 5.1.5 TypeScript 与 Vue

- TypeScript 采用严格模式：`strict: true`，开启 `noUncheckedIndexedAccess`、`noImplicitOverride`、`noFallthroughCasesInSwitch`、`verbatimModuleSyntax`；模块解析使用 `bundler`；`vue-tsc --build`（脚手架生成的 `typecheck` 调用）作为类型检查门禁。若某个选项（如 `exactOptionalPropertyTypes`）在 Vue 类型或第三方声明上造成无意义阻碍，记录理由后调整，不得降低核心输入校验。
- 使用脚手架生成的 `tsconfig.json` 引用 `tsconfig.app.json`、`tsconfig.node.json`、`tsconfig.vitest.json`；核心模块不得引用 Vue、DOM 全局（`crypto` 通过参数注入，类型使用 `Crypto` 子集接口）。`scripts/*.mjs` 不纳入 TS 类型检查，由 ESLint、`node --check` 与 Vitest 脚本测试覆盖；不得擅自改成 `.ts` 构建脚本。
- Vue 使用 Composition API 与 `<script setup lang="ts">`，SFC 模板全部预编译为 render 函数，生产包只包含 runtime（不包含 runtime compiler）；不配置 Options API 兼容以缩小产物（若 Vue 插件默认影响可保持默认，不为此增加复杂性）。
- 不使用 `v-html`、`innerHTML`、`outerHTML`、`insertAdjacentHTML`、动态组件（`<component :is>`）、动态 import、递归异步组件；不使用 Vue Router/Pinia；不挂全局调试对象。结果状态只存在于 `usePassphrase` 闭包与组件 props 中。
- **词表 JSON 嵌入：** 目标方式为 `import rawWordlists from '../../data/generated/wordlists.json?raw'`，在 `src/core/wordlists.ts` 中 `JSON.parse`，随后执行 4.1.2 的运行期轻量结构检查并冻结；这样做避免 TypeScript 对 16,384 个元组推导巨型字面量类型，也避免依赖 JSON import 的构建器转换细节。`JSON.parse` 不是 `eval`，在严格 CSP 下可用；其输入来自已提交、已构建期校验的静态文本。不得用 `as` 绕过检查；若 S2 实测该方式不可行，需记录原因并选择同样只引入轻量结构检查的方案，不得退回完整校验器进入 bundle 或放松检查。运行期检查失败时生成失败并显示非敏感错误，不得降级到其他词表。
- 构建产物禁止包含测试辅助函数、测试 RNG、窗口/URL/环境变量调试入口、测试用固定输出或隐藏路由；生产入口只把真实词表与 `globalThis.crypto` 注入核心。

### 5.2 单文件内联方案

#### 5.2.1 唯一内联路径：vite-plugin-singlefile

- 使用 `vite-plugin-singlefile`（版本以 S1 锁文件为准，调研候选 `2.3.4`）将 Vite 产出的 JS/CSS 内联进 HTML。它是本方案唯一的内联实现路径。配置目标为 `useRecommendedBuildConfig: true`、`removeViteModuleLoader: true`（项目没有动态导入，移除 Vite 动态导入装载器是合理的；若实测提示该选项产生额外内联脚本，须纳入哈希清单并检查）。
- Vite 8 + Rolldown + 该插件组合**尚未在本环境实测**。S1 必须用同时包含 Vue SFC、Tailwind CSS、中文文本、完整符号集与 JSON 词表的最小应用执行完整流水线，并确认：
  1. 输出 HTML 中不存在 `<script src>`、`<link rel="stylesheet" href>`、`modulepreload`/`preload`、外链字体或图片；
  2. 只有一个内联 module 脚本和一个内联 style（或所有内联脚本/样式都被 5.3 采集并哈希）；
  3. `file://` 下 Chrome 159 可运行，样式实际生效；
  4. 无 Vite 开发客户端、HMR 代码或测试代码混入；
  5. 重复构建字节一致（或差异已被定位并消除）。
- 插件在构建日志中的体积提示不是失败条件；最终体积实测记录在报告中。词表原始字节约 209 KB，加上 Vue 运行时、Tailwind 输出与 JSON/字符串封装，预计单文件在亚 MB 到低 MB 级，但以实测为准。

#### 5.2.2 插件失败时的阻断与评估

- 若 `vite-plugin-singlefile` 在 S1/S4 不能产出“无外链、可 file:// 打开、严格哈希 CSP 下可运行、重复构建一致”的单文件，**立即停止并提交实测失败证据与备选方案评估**，由用户决定是否改用其他经验证的维护中方案或调整技术路线；不得由执行 Agent 临时编写一套自研全局内联/打包器，也不得为了让流程继续而放宽 CSP、引入 CDN、改成多文件发布。
- 备选评估必须至少比较：是否仍有单一独立 HTML、对 `<script>` 原始文本边界的处理是否由成熟实现负责、是否支持 Vue 运行时与严格 CSP、是否能在 `data:`/`file:` 下运行、维护状态与版本锁定。未重新批准前不改变本方案。
- 无论插件内部如何转义，S4 都必须用包含 `</script`、`<!--`、完整符号集与 `<`/`>` 的夹具/真实词表在浏览器中执行验证，不能只做字符串替换或只检查 HTML 字符串。组装脚本（5.3）**不重写内联 JS**；它只解析最终 HTML、计算哈希、注入 CSP 并验证结构。若需要重写 JS 才能产出，视为该插件不满足本方案，走本节的阻断/评估流程。

### 5.3 最终组装、CSP、哈希与完整性清单

#### 5.3.1 流水线

```text
node scripts/build-wordlists.mjs --check    # 原始字节 + 独立期望哈希 + 完整校验 + JSON 比对
pnpm exec vite build                       # 输入 index.html + src → .build/web（singlefile 插件内联）
node scripts/assemble.mjs                  # 解析 → CSP 哈希注入 → 确定性序列化
                                           # → 写 .build/candidate-<id>/chinese-diceware.html 与 index.html
                                           # → 复制 THIRD_PARTY_NOTICES.md → SHA256SUMS.txt
node scripts/check-artifact.mjs            # 对候选负向/正向扫描，见 5.4
# 以上由 node scripts/build-candidate.mjs 串行编排；全部通过后把候选目录换名为 dist/
# 同时写 reports/release-candidate.json（sourceCommit、sourceClean、HTML/文件哈希、工具版本、结果）
```

`assemble.mjs` 必须是不依赖当前 shell 工作目录的确定性脚本（用模块路径定位项目根，显式 UTF-8 读写、LF 输出）；Vite 中间产物不是发布物。发布物只有一份 HTML 字节流：`dist/chinese-diceware.html` 与 `dist/index.html` 必须是**字节级相同**（用复制而非重新序列化，避免差异）。

构建候选的切换规则：

1. 开始构建时若存在 `dist/`，先把它整体移到 `.build/previous-dist/<id>/`；从此到本次成功前 `dist/` 不存在，避免失败后旧产物被误认为本次成功。
2. `build-candidate.mjs` 顺序执行 data:check、Vite 构建、singlefile 内联、assemble、check-artifact；任一步非零退出即停止，写 `reports/build-status.json` 为 FAILED（记录失败阶段与已存在报告，不含秘密），不改动 `.build/previous-dist` 为 `dist`。
3. 全部成功后才把 `.build/candidate-<id>/` 整体换名为 `dist/`；若换名失败，保持失败状态并向用户报告路径，不能手工拼出一个“部分成功”的 dist。
4. `reports/release-candidate.json` 只在成功时写出，至少包含：完整 `sourceCommit`（`git rev-parse HEAD`）、`sourceClean`（构建时跟踪文件是否干净）、HTML 字节数与 SHA-256、`SHA256SUMS.txt`/NOTICES 哈希、Node/pnpm/工具版本、lockfile 哈希、构建结果。HTML 本体不得含时间戳、本机路径或构建号。报告中的时间戳只可出现在 `reports/`，不进入发布物。

#### 5.3.2 结构约束（组装输入与输出）

- 解析 HTML 后检查：
  - 所有 `<script>` 无 `src`，至多一个 module 脚本（当前设计恰为一个）；无内联事件处理器属性（`on*`）；无 `javascript:` URL。
  - 所有样式为 `<style>` 内联块；无 `style` 属性、无 `<link rel="stylesheet">`、无 `@import` 远程地址、无 CSS `url(http...)`；唯一可能的资源引用是 `data:` favicon。
  - 无 `<iframe>`、`<object>`、`<embed>`、`<base>`、`<form>`（若未来必须使用表单，先重新评估 CSP 与提交行为）、`<meta http-equiv="refresh">`；无指向外部的脚本/样式/预加载/字体/图片标签。
  - 允许的 `<a href>` 仅限“关于”区的许可/来源资料外链，须带 `rel="noopener noreferrer"` 且不自动触发导航；其他 `<a>` 仅使用 `#` 或不使用。
- 解析/序列化使用 parse5。组装后再次解析最终 HTML，与要求的结构逐项比对；任一不符合即失败。候选目录按 5.3.1 管理，失败时 `dist/` 不存在，旧产物仅位于 `.build/previous-dist/`，不会被误认为本次结果。
- 在最终 HTML 的 `<head>` 最前部（字符集之后，任何脚本/样式之前）注入唯一一个 CSP meta。字符集必须仍在文档前 1024 字节内。

#### 5.3.3 CSP 目标策略

目标 CSP（所有指令按 5.3.4 计算实际哈希后填充）：

```text
default-src 'none';
script-src 'sha256-…' [其余内联脚本哈希…];
style-src 'sha256-…' [其余内联样式哈希…];
connect-src 'none';
object-src 'none';
base-uri 'none';
form-action 'none';
img-src data:;
font-src 'none';
media-src 'none';
frame-src 'none';
worker-src 'none';
manifest-src 'none';
script-src-attr 'none';
style-src-attr 'none'
```

- 不出现 `'unsafe-inline'`、`'unsafe-eval'`、`'wasm-unsafe-eval'`、`strict-dynamic`、`http:`、`https:`、`*`。若实际产物需要额外资源类型（如 data favicon），只按最小范围显式放开，并在报告中说明理由。
- `frame-ancestors`、`report-uri` 等不支持通过 meta 生效的指令不写入 meta。GitHub Pages 不提供项目级响应头，故无法在托管层添加 `X-Frame-Options`/完整 CSP 头；这是静态托管限制，写入报告，不宣称已具备点击劫持防护。页面本身无敏感输入表单、无登录态、无后端，但仍需如实记录。
- 不使用 `nonce`（离线静态文件无法动态生成，随机 nonce 会破坏可复现）；不使用 `'unsafe-hashes'`（不允许事件属性）。若以后新增第二个内联脚本，必须由组装器自动加入哈希，禁止人工维护哈希表。
- **`style-src-attr 'none'` 的边界：** 它约束 HTML 样式属性/标记式内联样式，不会阻止 JavaScript 通过 CSSOM（如 `element.style.color = ...`）修改样式。应用代码禁止使用任何运行时 CSSOM 样式写入（由模板/源码审查与测试确认），CSP 负向测试不能把“JS 设置 element.style 未被拦截”当作缺陷，也不能把它当作 CSP 有效的证明；测试只验证样式属性/标记内联样式被正确约束以及应用不使用 CSSOM 改写。CSP 是纵深防御，不替代代码约束。
- 当前环境只证明 Chrome 159 的最小探针支持“内联 module + 哈希 CSP”；Vue/Tailwind 最终产物的样式计算、非法内联执行阻断、事件处理器阻断、fetch 阻断等由 S4 验证。S4 若发现某个受预期保护的负向场景未被阻断，必须修复或阻断发布，不能用放宽策略了事。

#### 5.3.4 哈希计算与复核

1. 从待发布 HTML 中取每个 `<script>` 与 `<style>` 的文本内容（原始字符，不含标签）；按 UTF-8 字节计算 SHA-256，base64 编码，加 `sha256-` 前缀。
2. 将哈希集合写入 CSP meta；集合保持确定性顺序（按文档出现顺序）并去重。
3. 序列化最终 HTML，重新用 parse5 解析：
   - 枚举所有内联脚本/样式并重算哈希，与 CSP meta 中集合**逐项相等**；如有差异立即失败。
   - 再核对脚本/样式之外的 `style`、`on*` 属性为 0，外链资源标签为 0，CSP meta 数量为 1，`script-src`/`style-src` 不含放宽关键字。
4. 将最终 HTML 以 UTF-8 无 BOM、LF 写出；再读回字节计算 HTML SHA-256，作为 `SHA256SUMS.txt` 的内容。

哈希不是安全签名，只用于浏览器 CSP 放行与发布完整性比对；需要真实供应链签名时另行立项，不纳入本期。

#### 5.3.5 发布目录与清单

`dist/` 只含白名单文件：

```text
dist/
├─ chinese-diceware.html      # 唯一主产物
├─ index.html                 # 与主产物字节相同，供 GitHub Pages 根路径默认索引
├─ THIRD_PARTY_NOTICES.md     # 第三方许可与词表署名/固定来源
└─ SHA256SUMS.txt             # 上述文件的 SHA-256（sha256sum 格式，LF）
```

- `.nojekyll` 由 `gh-pages --nojekyll` 在发布时生成，不放在 `dist/` 作为手工文件（避免与工具行为、哈希清单重复维护）；发布检查确认远端根目录存在该文件。
- `SHA256SUMS.txt` 记录相对文件名与 64 位小写十六进制哈希；不记录当前时间或随机值。HTML 与 NOTICES 重命名/调整时同步更新。
- **许可随 HTML 保留：** 单文件 HTML 自身（“关于/许可”可展开区域）必须携带 Vue 等实际随 HTML 分发代码的版权与 MIT 许可文本、词表 CC BY 4.0 归属及来源、自有代码 MIT 声明；`THIRD_PARTY_NOTICES.md` 是同一份声明的仓库/站点副本。可由 `InfoSection` 以 `?raw` 方式静态引入该文件（或等效的确定性内嵌），由 `check-artifact` 验证这些文本实际出现在 HTML 中，不能只把许可放在旁边的文件里。`THIRD_PARTY_NOTICES.md` 必须在 S4 最终候选构建前定稿。
- 不将报告、测试截图、开发依赖、`.build`、源码或词表数据放入 `dist/`；从而减少 Pages 暴露面。`IMPLEMENTATION_REPORT.md` 等留在仓库/交付包，不提交 `dist/`，也不发布到 Pages；发布候选身份由 `reports/release-candidate.json`（本地）和源码提交 SHA 说明。最终报告摘要写入已提交的 `IMPLEMENTATION_REPORT.md`，无需额外审批。
- 记录最终 HTML 字节数、压缩前后估算/实测大小、`SHA256SUMS.txt` 自身内容于实现报告；不得包含密码样例或真实运行输出秘密。

### 5.4 产物安全扫描与可复现构建

#### 5.4.1 `check-artifact.mjs` 检查项（正反向同时做）

1. 文件白名单与 `index.html` 字节一致；哈希清单可被 `sha256sum -c` 验证（或 Node 等价复核）。
2. 结构：唯一 CSP、唯一（或明确枚举的）内联脚本/样式；哈希集合匹配；无外部资源标签；无 `unsafe-inline`/`unsafe-eval`；无 `style`/`on*` 属性；无 `javascript:` URL；HTML 字符集为 UTF-8 且在首 1024 字节内。
3. 文本扫描：对**本项目源码与最终 HTML** 检查发布不应出现的字符串/标记，包括测试与调试标识（如 `__TEST__`、`__DEV_HOOK__`、测试 RNG/固定种子模块名、测试夹具路径、`vite/client`、`@vite` HMR 客户端、sourceMappingURL）、开发端口与本地路径、`console.log` 输出秘密的调用模式。由于 Vue 运行时可能自带合法内部标识，不能把对大体积第三方代码的通用字符串命中当作自动成败依据；命中必须人工定位并记录。最终 HTML 中允许出现静态外链 `<a href>`，不得出现自动加载这些 URL 的资源标签。
4. 源码负向审查：对 `src/core/**`、`src/composables/**`、`src/services/**`、`src/components/**` 与自研脚本，使用类型/静态检查与测试确认不存在：生产随机路径中的 `Math.random`、存储 API、网络 API、`eval`/`new Function`、`v-html`/`innerHTML`/`insertAdjacentHTML`、`navigator.clipboard.read*`、自动剪贴板清理、通知/地理位置/设备指纹、外链资源注入。对 Vue 运行时自身可能出现的通用 DOM/随机/字符串 API 实现（如内部 `Math.random`、`innerHTML`），不得仅凭最终单文件出现这些字面量就判失败，也不能仅凭未出现就判安全；以自研源码规则、模板静态检查、组件测试、核心单测 spy 与浏览器 CSP 负向验证的组合结果为准，命中与排除均记录依据。
5. 外链与可见文本：只允许 About 区的来源/许可外链，输出其 URL 清单人工核对；确保没有 `fetch`/XHR/WebSocket/EventSource/sendBeacon 发起入口，没有自提交表单。
6. 词表来源与许可呈现：最终 HTML 的 About/许可区包含上游仓库、固定 commit、两份词表 CC BY 4.0、上游源码 GPL-3.0 未复用的说明、项目代码 MIT、Vue 等实际分发代码的版权/MIT 文本；许可与来源文件与 `data/provenance.json` 一致。任一声明缺失即失败。

扫描失败必须非零退出；构建脚本不能忽略扫描结果。`check-artifact.mjs` 不能被产品代码导入，也不能进入生产 bundle。

#### 5.4.2 可复现性

- 固定输入：`data/upstream/` 原始字节、`data/expected-sha256.json`、`data/generated/wordlists.json`、锁定的依赖与 lockfile、源码与脚本。S1 之后构建绝不访问网络。
- 固定输出：不写时间戳、随机 ID、构建机路径、用户名、Git 分支名到产物；关闭 sourcemap；不写 `import.meta.env` 自定义值；词表与 JSON 键序保持稳定。
- 验证流程（S4 发布前）：从同一已提交 Commit 的干净检出（两次分别使用全新克隆、相同 Node/pnpm 与 `pnpm install --frozen-lockfile`）删除各自 `.build`/`dist` 后执行 `pnpm build`（或在门禁中执行 `pnpm verify:release` 的构建部分），比较两次 HTML、`SHA256SUMS.txt` 与 `THIRD_PARTY_NOTICES.md` 的 SHA-256；不一致则排查并记录，未消除前不得形成发布候选。报告文件可以包含本地时间，但不得进入上述比较或 HTML。不得为了“哈希一致”而修改文件时间戳等伪复现做法。
- 从固定原始词表重建另算：`data:check` 只用已归档原始字节重算并重建内存数据，不联网，也不执行上游脚本。报告中记录 commit、SHA-256 与命令输出摘要。
- S1 必须记录安装后 `pnpm-lock.yaml` 的解析依赖与任何安装脚本审批；最终候选报告记录实际的 Node/pnpm/Vite/Vue/Tailwind/TypeScript/插件版本，不能只抄本计划的候选版本。报告 `reports/release-candidate.json` 绑定 `sourceCommit`、`sourceClean`、lockfile 哈希、HTML 哈希与文件清单；`sourceClean=false` 时不得作为发布候选。

### 5.5 测试策略与 A01–A15 验收映射

#### 5.5.1 分层与目录

```text
tests/
├─ unit/          # 纯核心：配置、随机、生成、熵、长度、运行期轻量结构（Vitest，Node 环境）
├─ scripts/       # .mjs 完整词表校验、期望哈希、CSP 组装纯函数（Vitest，Node 环境）
├─ component/     # Vue 组件与状态控制器（Vitest + @vue/test-utils + 选定 DOM 环境）
├─ e2e/           # 真实浏览器：file:// 离线、HTTP 剪贴板、CSP、视口、键盘
├─ fixtures/      # CSP 负向夹具、与正式构建隔离的合成词表/恶意变体；不含真实秘密
└─ helpers/       # 确定性随机源、双时钟、假调度器、可控剪贴板、禁止秘密日志辅助
```

- 单元/组件测试通过注入依赖构造确定场景：`RandomSource` 替身、独立的墙钟/单调时钟与调度器、可控 Promise 剪贴板、假事件目标。生产代码不得为测试新增全局钩子、URL 开关、隐藏按钮或固定种子分支。
- 组件测试使用真实生产的 `App.vue`/子组件与 `usePassphrase`，只在依赖边界注入上述替身；不得 mock 掉隐藏规则、生命周期或复制逻辑本身。
- `pnpm test` 只运行 Vitest（Node 环境 unit/scripts + 选定 DOM 环境 component，按项目配置）；`pnpm test:e2e` 只运行 Playwright，且必须基于已构建的最终 `dist` 与最新候选报告。两类测试不并发执行；一次只运行一个测试命令，失败后先分析再修改。
- 报告与终端不打印密码或提示词。测试断言失败时使用“秘密不等”“DOM 不含明文”等通用信息，不把实际秘密作为 expected/received 展示；涉及秘密比较时使用不会输出原文的比较辅助（例如先计算否定/相等结果再断言布尔值）。任何测试夹具也不得使用真实用户密码。

#### 5.5.2 单元测试清单（对应 S1/S2/S3）

**配置、熵与长度**

- `validateConfig` 接受全部合法整数与枚举；拒绝非普通对象（null、数组、类实例）、缺字段、额外未知字段、字符串数字、布尔、NaN、Infinity、小数、空值、错误枚举；`Object.keys` 多一个键即失败并保持错误消息不带输入值；默认值与边界（词语 3/12，数字 0/12，符号 0/6）全部覆盖。`generatePassphrase`/`calculateEntropy`/`estimateLengthRange` 均验证同样拒绝未知字段。
- 四套预设分别得到固定参数与预期熵：均衡 5/6/0→84.93 bit（显示 84.9），纯词语 7/0/0→91，增强 6/6/0→97.93（97.9），128 bit+ 10/0/0→130；预设只改词数/数字/符号，不改 `mode` 与 `separator`；点击预设不触发自动生成（由组件测试覆盖）。
- 熵按 `13*W + log2(10)*D + 5*S` 独立数学计算，允许内部完整浮点、显示一位小数；门槛 75 bit 的“低于才提醒”在两侧都有测试。分隔符不参与熵。
- 熵与独立数学计算对照至少覆盖四个预设、最小配置（3 词/0 数字/0 符号）与最大配置（12 词/12 数字/6 符号），并核对生成时 `entropyBits` 字段；显示一位小数、内部保留完整浮点。
- 预计长度范围按拼音 3–6 字符/词与固定 4 字符五笔词计算，再加数字与符号数及分隔符长度；实际长度由生成结果验证，不替代预计范围。

**随机源与边界（A03/A04/A05/A06）**

- 使用确定性 16 位字序列的替身，逐项核对 `randomBelow`：`n=10` 时 0–65529 接受、65530–65535 拒绝并重试（重试后成功）；`n=32` 全范围接受；`n=8192` 时低 13 位等价映射到 0–8191；非法 `n`（0、负数、非整数、>65536）拒绝。
- 穷举式测试：对 `n=10` 的 65,536 个 16 位输入按实现语义验证映射/拒绝，并核对每个数字被接受 6,553 次（0–9 各 6,553 个，共 65,530 个接受值）；对 `n=32` 验证每个索引 2,048 次；对 `n=8192` 验证每个索引 8 次，且输入不参与取模偏差计算。可用参数化/循环穷举，不依赖真实随机。
- 数字集严格为 `0123456789`；符号集严格为 ASCII 33–126 中 32 个非字母数字标点（含引号、反斜杠、不含空格），逐字符核对集合内容与索引；对每个索引验证生成结果字符与集合一致（例如每个索引 2,048 次抽样）。
- 拒绝次数达到 1024 次上限时抛错；恰好 1024 次内接受的行为按定义测试；`getRandomValues` 缺失、抛错、返回缓冲长度异常、类型不符均导致失败关闭，不吞错、不重试到无限、不回退到 Math.random。
- 对生成路径 spy Math.random、Date、性能计时、设备信息等非随机来源，证明整个生成过程只调用注入的 RandomSource；spy 的 `getRandomValues` 记录调用次数与缓冲清零（`finally` 清零可在可观察缓冲上断言，且原始结果不进入异常信息）。
- 核心错误类型/消息不带随机字节、密码、中文词或词表内容；测试断言异常消息只含非敏感上下文。

**生成器与格式（A07/A08）**

- 固定随机替身下，拼音与五笔分别生成可人工推导的预期串；验证顺序、分隔符 `none`/`-`/空格、数字与符号后缀、字母小写、允许重复词、允许前导零与重复符号、不去重/不去空白/不规范化 Unicode。
- 覆盖 `wordCount=3`、12，`digitCount=0`、12，`symbolCount=0`、6 及组合边界；`separator` 为空/连字符/空格；含引号、反斜杠、空格时输出仍符合 `join + digits + symbols` 规则，完整保存特殊字符。
- 生成时检查词表长度恰为 8192 且 mode 对应；传入错误长度/不匹配词表/损坏条目时拒绝，不静默修正、不回退。
- 输出长度等于实际字符串 `.length` 且与预测范围一致；实际熵字段在生成时计算，不随之后配置变化（结果在配置变更时被清除，双重保证）。
- 用测试代码生成的、长度恰为 8192 的合成词表做索引边界测试（索引 0 与 8191 使用已知词），防止实现误用 `% 8191` 等偏移；非 8192 项、坏元组、空编码/空提示必须被生成入口拒绝。真实词表数据完整性由 S1 的构建期校验独立覆盖。

**词表校验（A01/A02，S1）**

- 原始字节验证：两个文件 SHA-256/字节数与 `data/expected-sha256.json` 的独立固定值一致；先检查原始字节前 3 字节拒绝 `EF BB BF`（另做“严格解码本身会移除 BOM”的对照测试，防止只检查解码结果）；UTF-8 解码严格（非法字节拒绝）、无 BOM、LF、末尾换行、无 CR、每行恰好一个 TAB 两列、无空行、恰 8192 行；编码列格式与长度（拼音 3–6、五笔 4）；编码唯一与排序后无前缀冲突；提示列字符集允许 `阿Ｑ` 的全角 Q、拒绝控制/零宽/HTML 元字符/首尾空白；重复中文提示为 0。
- 内存变体负向夹具（不修改原始文件）：行数 8191/8193、重复编码、前缀冲突、重复提示、BOM、CRLF、空行、多列、少列、编码大写/含数字、提示含 `<`/`&`/控制字符、非 UTF-8、编码长度越界、额外空白。每个变体都必须以明确错误被拒绝，且不生成可用词表、不自动修复、不降级为小词表。
- 校验顺序与错误定位信息包含行号与字段（非秘密）；原始字节读取前后哈希不变；校验只作用于固定 commit 的词表。
- `data:check` 用归档原始字节重建并比对当前 `wordlists.json` 的内容摘要；若生成文件被手工改动可被检测；源/生成文件的哈希与行数写入报告。`data:fetch` 对错误内容失败且不覆盖正确文件、不修改期望清单；错误预期哈希不会被自动“纠正”。
- **校验职责边界测试：** `src/core/wordlists.ts` 的轻量结构检查只覆盖模式存在、8192 项、元组形状、编码格式与 stats 一致性，并对这些失败分别抛错；对“重复编码/前缀冲突”等完整校验只在 `scripts/lib/wordlists.mjs` 测试中验证。应用源码/依赖图测试确认未导入 `scripts/`，bundle 不包含完整校验器。非法 `?raw` JSON、缺少 lists、少于 8192 项、坏元组都在 S2/S3 测试中走失败关闭路径。

#### 5.5.3 状态控制器测试（A09/A10/A11，S3）

- 初始为 idle，无 result、无定时器、无自动生成；生成成功后 result 写入且 `passwordVisible`/`hintVisible` 均 false，并记录两个时钟起点；重复生成先失效旧结果与旧定时器，但不提前复位仍在途的 `copyInFlight`。
- **双时钟边界：** 使用可独立推进的 `wallNow` 与 `monoNow` 注入：在 299,999 ms 且两个时钟均未到 TTL 时显示/复制仍可用；墙钟恰好 300,000 ms（即使单调时钟暂停或只走了 1 ms）必须过期；单调时钟恰好 300,000 ms（即使墙钟未到）必须过期；墙钟回拨使 `wallElapsed < 0` 时立即过期，即使单调时钟尚未到 TTL；单调时钟注入负值/异常时同样失败关闭。不得只断言某一种时钟。
- **定时器与节流：** 定时器被刻意延后（模拟后台节流）但当前双时钟判定已过 TTL 时，任何操作/回调和可见性恢复都立即清除；定时器提前触发但两个时钟都未到期时不得提前清除，应重排；复制/显示/清除均先经同一到期检查。
- **旧定时器陷阱：** 保留旧 generation 的回调，再生成新结果并触发旧回调；新结果不得被误清。新结果超出自己的期限时，旧新定时器分别按 generationId 与双时钟判定工作。
- **参数变化：** 修改词数/数字/符号/模式/分隔符、应用预设均先清结果、清定时器、递增 generationId、重置可见标志；不自动生成。非法参数被整体拒绝（不允许产生半更新配置），原有结果/定时器的处理按统一的“先校验、通过后才失效”还是不通过保持原状，由实现固定一种并在单测中锁定，不能出现未定义状态。预设切换即使数值相同也清除旧结果；步进器在越界禁用时不产生变化、不清结果。
- **失败关闭：** 随机源缺失、抛错、拒绝超限、返回缓冲异常，以及运行期词表轻量结构检查失败时，均回到 idle；旧结果已销毁，只显示非敏感错误；复制/显示不可对失败状态操作。老结果不得在失败后恢复。
- **显示/隐藏与提示展开/收起：** 各自独立；切换不复制秘密、不增加计时；到期或页面隐藏时全部复位；清除后不调用剪贴板读取、清除或存储 API。
- **可见性/页面生命周期：** 事件目标注入或可控 DOM 事件下模拟 `visibilitychange` 隐藏，两个可见标志立即 false 且 result 保留，恢复可见后仍遮蔽并先检查双时钟；超期立即清空。`pagehide` 清除结果、定时器并递增 generationId；`pageshow`（含 `persisted=true`，即使 result 因实现路径仍非空）不复活旧结果。监听器与定时器在卸载/销毁时移除。
- **复制单飞基础：** 第一次复制在可控 Promise 未兑现前，`copyInFlight=true`；再次调用复制直接返回，不多次调用 `writeText`；在 Promise 未兑现前不显示“已复制”；拒绝时按匹配条件显示失败且不自动显示密码、不自动重试。Promise 兑现后 `copyInFlight` 复位；若同一 generation、result 仍存在且未到期，才显示“已复制”。
- **复制与清除/到期/重新生成的交叉：** 复制在途时允许清除、到期或重新生成；旧 Promise 稍后兑现时不得显示成功、不得改变新结果状态，也不得复位新一次写入（因为单飞下新写入原本就不会并发发起）；挂起时新结果的复制保持禁用，直到旧 Promise 结束。结算时若结果已到期，应走清空路径。
- **复制永不结算：** Promise 永不兑现/拒绝时，`copyInFlight` 在整个页面生命周期保持 true；不得用超时强制释放（超时不能证明旧写入没有发生），页面重载后自然消失；该边界在报告中如实记录。
- **不读不擦：** 所有 API 调用（存储、剪贴板读取/清除、网络）用 spy 证明未被调用；剪贴板写入仅在合法复制动作发生时调用一次且参数为完整密码。
- 生命周期监听移除与过期回调容错；组件卸载不影响测试隔离；测试期间 spy `console.*`，确保不出现秘密或生成结果对象；错误对象不携带结果字符串。

#### 5.5.4 组件测试（A09/A11，S3）

- 首屏渲染：中文标题、五个参数标签、四预设、生成按钮存在；无自动生成、无结果区域；初始没有秘密节点/值，也没有显示/复制/清除按钮；低熵警告与参数联动展示。
- 使用确定性随机源生成已知密码与提示：结果默认遮蔽；在 DOM 文本、`outerHTML`、可访问名称、`title`、`data-*`、输入框值、注释中均找不到密码与提示词（对隐藏分支不存在节点）；固定占位符可见；长度与生成时熵作为独立字段显示。
- 显示密码只揭示密码，不揭示提示；展开提示只展示编号词卡（按顺序、编号从 1 开始、汉字与编码对应），后缀单列；标题/说明使用「拼音编码」，信息区说明反复筛选与概率的关系；隐藏后对应节点真正移除；禁用 `v-show` 相关回归。任一片段可见（密码文本或提示词卡）都按完整秘密暴露处理，提示可见时明确警示，不得显示“提示安全”“仅提示可见但密码保密”等误导文案。
- 复制单飞：注入可控 Promise 的 `clipboard.writeText`；点击后调用一次且参数恰为完整密码（无换行/提示/格式）；Promise 未结算前按钮为禁用/复制中状态且不显示成功；成功后仅在结果仍有效时提示；拒绝/不可用显示手动复制指引且密码仍隐蔽，不自动重试；不调用剪贴板读取/清除、不自动显示密码。第一次写入挂起时第二次点击不调用 `writeText`；清除/重新生成后旧 Promise 兑现不显示成功且不禁用已结算的新复制状态。
- 清除、失效、到期使结果区域与所有秘密节点消失；按钮状态正确（无结果时没有显示/复制/清除动作或不可用）。
- 参数交互：步进器加减、边界禁用、模式切换、分隔符切换、预设应用（保留 mode/separator）、相同预设再次点击清空结果、所有参数变更清空旧结果且不自动生成。
- 信息区与许可：项目 MIT、词表 CC BY 4.0、上游源码 GPL-3.0 未复用说明、Vue 等随产物分发代码的 MIT 文本与版权声明均在可访问的许可/信息区域可见（未折叠到不可发现的位置，或折叠按钮可访问且默认可见其标题）；外部链接为静态 `<a>`，组件不主动请求网络。
- 可访问性：label 关联、`aria-pressed`/`aria-expanded` 正确更新、错误/状态消息有合适的 live region、不把秘密放进 aria-live；键盘可操作、焦点顺序符合预期（在 DOM 环境能验证的部分）。
- Tailwind 关键 class 为静态字面量；模板不含 `v-html`、`:style`、`v-show`（模板静态检查测试）；组件不导入存储/网络 API。

#### 5.5.5 E2E 测试（真实 Chrome/Edge，A12/A13/A14，S4）

**运行方式**

- 使用 `@playwright/test` 的系统 Chrome/Edge channel（当前环境已验证安装）；不安装或使用远程下载浏览器。项目名可取 `chrome`、`msedge`，对应 `channel: 'chrome'` 与 Playwright 的 Edge 通道名（通常为 `'msedge'`，以 1.66.0 实际支持值为准）；E2E 串行执行（`workers: 1` 或按项目串行，避免剪贴板/系统快捷键互相干扰），一次只启动一个 E2E 命令。
- 关闭所有可能保留秘密的产物：`trace: 'off'`、`video: 'off'`、`screenshot: 'off'`；不使用会打印页面内容的断言/日志。失败时只保留非秘密结构信息（如测试名、通用错误）。测试内若需要密码比较，只返回布尔结果/哈希相等结果，不输出原值。
- 页面加载地址分两类：`file://`（离线主场景，通过 `pathToFileURL` 构造）与本地 `http://127.0.0.1:4173`（仅用于剪贴板权限和 HTTP 静态服务验证；由 `scripts/serve-dist.mjs` 提供，不使用 `vite preview`）。两类都加载 `dist` 最终文件且须与 `reports/release-candidate.json` 的 `sourceCommit`/HTML 哈希一致，不加载源码或 `.build` 中间物。
- 网络与存储监听：对每个相关页面记录 `request`/`response`/`requestfailed`、`console` 错误与 CSP 违规；测试结束断言除文档本身（以及用户主动点击的外链，若有）外没有请求、没有失败连接、没有 CSP 违规。读取 `localStorage`/`sessionStorage`/Cookie/IndexedDB/Cache/Service Worker 状态为空或未创建；不得用禁用同源策略等浏览器安全 flag 绕过问题。

**离线与基本功能（A12）**

- 在 offline 上下文中分别加载 `chinese-diceware.html` 与 `index.html`（两者字节一致）；对拼音/五笔分别生成；验证结果出现、长度/熵显示、参数变更清空等基本流程；无网络请求、无外部资源。
- 用户生成第二次（重新生成）后旧结果不在 DOM；清除后 DOM 无秘密；即使在后文通过显示/剪贴板获知旧秘密，旧值不再出现在页面。
- 对 `file://` 剪贴板实测：Grant 权限策略下记录实际结果；无论成功或拒绝，都只能走 5.5.4 约定的成功/失败分支。若 file:// 写入不可用，属于浏览器权限环境差异，不修改产品逻辑，报告里明确记录并验证手动复制降级提示。

**剪贴板（A11）**

- 在 `http://127.0.0.1:4173` 授予 `clipboard-read`/`clipboard-write` 权限：生成后不显示密码，先点击复制并读取系统剪贴板；读取到的字符串必须等于随后揭示的完整 ASCII 密码（逐字节/逐字符比较，无换行、无提示、无前后空白），且复制成功提示出现。此流程同时证明“隐藏态可复制且 DOM 无明文”。
- 重新复制时内容不变；清除后系统剪贴板不被程序读取或擦除（只验证应用未发起相应调用/行为，不试图保证用户复制后系统剪贴板状态）。
- 失败：通过 `page.addInitScript` 在应用加载前注入拒绝的 `writeText`（返回 rejected Promise）与不可用的 `navigator.clipboard`（undefined 两种场景）；点击复制不显示成功、不自动揭示密码、给出显式显示后手动复制的提示；点击显示仍可工作。
- 在测试中覆盖“Promise 延迟/永不结算”与单飞禁用可通过可控 Promise 注入（组件测试必做；E2E 若注入困难不降低组件测试要求）。对权限拒绝、非用户手势、浏览器不支持等情况使用同一产品分支，不添加静默重试或 hidden textarea 回退。

**生命周期（A10，浏览器级）**

- 使用 Playwright 的时钟 API（或等效测试注入）推进时间：生成后推进至 5 分钟，结果自动消失、提示清除、后续显示/复制不可用；在 299,999 ms 时仍可操作。精确双时钟边界、墙钟回拨、单调时钟暂停/异常与定时器提前/延后均由 5.5.3 注入测试覆盖；E2E 只验证端到端计时与清理，不能仅凭 `page.clock` 声称双时钟已验证。
- 尝试通过切换到其他标签/窗口验证 `visibilitychange` 后遮蔽；若 headless 下可见性事件不稳定，则 E2E 记录为“浏览器级 visibility/BFCache 未完整验证”，不得伪造；控制器组件测试覆盖实现契约，报告中说明证据边界。
- 导航到 `about:blank` 再返回，验证旧结果不复活；同时记录浏览器是否实际进入 BFCache（若未进入，BFCache 分支只由组件测试覆盖）。`pagehide`/`pageshow` 事件行为在组件测试中必须有确定证据。
- 浏览器页面加载时不得自动生成；刷新后恢复默认参数并无结果。

**CSP 正向/负向（A13）**

- 生产产物正向：加载后无 CSP 违规；允许的内联脚本与样式生效；CSP meta 字段与哈希经 `check-artifact` 后再由浏览器确认实际执行；不能出现“只写在 meta 里但被绕过”的结论。
- 负向夹具（`tests/fixtures` 生成，绝不进入 dist）：使用同一 CSP 生成逻辑与一个小型被哈希的内联脚本，该脚本在自身执行时尝试：
  1. 再插入未授权的内联 `<script>`；
  2. `eval`/`new Function`（应被 `script-src` 无 `unsafe-eval` 阻止）；
  3. 设置并触发内联事件处理器（应被 `script-src-attr 'none'` 阻止）；
  4. 在负向夹具的静态标记中放入未授权内联 `style` 属性（应被 `style-src-attr 'none'` 阻止；不通过脚本动态写 `element.style` 断言被阻止，因为 CSSOM 不受 `style-src-attr` 约束），并验证授权 `<style>` 的计算样式仍生效；
  5. `fetch` 到测试服务器、加载外部脚本/图片、创建 iframe（应被 `connect-src`/`img-src`/`script-src`/`frame-src` 等阻止且服务器未收到请求）；
  6. 使用 `javascript:` URL（应被阻止）。
  测试断言允许的脚本已运行、允许的样式已生效，而上述每个动作均未生效；CSP 违规日志可用于辅助判断，但不仅依赖日志。
- 通过 `file://` 与 HTTP 加载生产产物分别做一次 CSP 正常加载；浏览器若因自动 favicon/扩展产生无关请求，需先消除原因（favicon 已内联），不得以“忽略即可”掩盖。

**布局、可访问性与浏览器矩阵（A14）**

- Chrome/Edge 两项目分别覆盖 320×568、390×844、1280×800 视口：无横向滚动（`scrollWidth <= clientWidth`）、主要按钮/步进器/显示复制清除控件可点击且触控目标不小于 44×44px（允许的例外需说明）、长密码/长提示换行不溢出、固定占位不泄露长度；采用系统字体与浅色主题一致。
- 键盘操作：Tab 顺序自然、可聚焦显示/隐藏/复制/清除/展开提示/生成/清除；Enter/Space 可激活按钮；焦点可见；Esc 不误清除密码（除非另行定义）；无键盘陷阱。`aria-expanded`/`aria-pressed`/禁用态和行为同步。
- 用实际键盘/焦点脚本与语义断言检查，不安装额外审计框架；屏幕阅读器真实播报不在自动化可证实范围，报告中列为未验证限制。
- 对 320px 等窄屏的按钮文字、长字符串和中文换行做实际元素边界检查；截图仅允许在默认/遮蔽状态，禁止捕获揭示密码后的画面。是否保存遮蔽示意图由交付需要决定，且不进入含秘密的报告。
- 若系统 Chrome/Edge 不存在或无法启动，E2E 必须报告失败/未执行而不是跳过并宣称通过；当前环境已确认两者存在，但 S4 需记录实际版本。

#### 5.5.6 A01–A15 验收映射（实施后按实际结果填写）

| 验收 | 主要证据（测试/脚本） | 状态记录规则 |
| --- | --- | --- |
| A01 | S1 重新获取固定 commit 原始文件；原始字节 BOM 检查；`reports/wordlist-verification.json` 与 provenance 核对；词表来源/哈希/`.gitattributes` 单测 | 未重新实测前不得写 PASS |
| A02 | 词表校验器正/负向单测；异常夹具；`data:check` 失败路径 | 任一变体未被拒绝即 FAIL |
| A03 | `randomBelow` 穷举 65,536 个 16 位输入（每个索引 8 次）、索引边界与偏置检查 | 记录用例数与结果 |
| A04 | 数字穷举与 65530–65535 拒绝重试单测（每数字 6,553 次） | 记录用例数与结果 |
| A05 | 32 符号集合核对与逐字符/逐索引测试（每索引 2,048 次） | 以实际循环断言为准 |
| A06 | 随机源缺失/抛错/耗尽/缓冲清零与失败关闭测试；旧结果清理 | 不得有降级通过路径 |
| A07 | 配置矩阵、格式/边界/重复/前导零/特殊字符/三分隔符/五笔与拼音单测 | 覆盖清单逐项记录 |
| A08 | 四个预设与最小/最大配置的独立数学计算对照；熵显示/内部值/门槛测试；生成时熵字段；固定分隔符不增加熵 | 内部完整浮点与一位显示分别测 |
| A09 | 组件/控制器状态测试；DOM 无明文；参数/预设/清除/错误 | 记录具体 DOM 断言 |
| A10 | 双时钟边界（墙钟回拨/单调暂停/负值）、定时器提前与延后、旧定时器、visibility/pagehide/BFCache 组件测试；E2E 计时与导航（边界见上） | 浏览器级未证实项必须标 PARTIAL/UNVERIFIED |
| A11 | 剪贴板精确内容、单飞禁用、等待/拒绝/永不结算、清除与重新生成交叉、失败降级、不自动揭示；E2E 权限测试 | file:// 结果单独记录 |
| A12 | file:// offline 两模式、无网络、无持久化、两入口字节一致 | 用请求/存储监听证据 |
| A13 | `check-artifact` 结构/哈希/负向扫描；CSP 正负向夹具；生产产物无调试/测试标识 | 失败即阻断 |
| A14 | Chrome/Edge × 三视口布局、键盘、语义与可访问性 | 真机/读屏未验证需列限制 |
| A15 | `verify:release` 全过；两次干净克隆重建哈希一致；候选报告绑定 sourceCommit/HTML 哈希；清单/报告/许可/来源交叉核对 | 报告与候选产物哈希一致才算完成；非干净工作区产物不得成为候选 |

**当前状态声明：** 上表是待执行的验收映射，不是通过记录。截至目前只完成了环境调研、最小 CSP/module 探针与本执行方案的审阅修订；实现、正式词表验证、单元/组件/E2E 与发布检查均尚未执行。`IMPLEMENTATION_REPORT.md` 中的每个 PASS/FAIL/PARTIAL/UNVERIFIED 必须由实际运行证据生成，禁止预填 PASS；未运行的检查写 UNVERIFIED 或留空，不得写“预计通过”。

### 5.6 浏览器自动化与真实环境

- Playwright 1.66.0 使用系统通道 `chrome` 与 Edge 的系统通道（在 Playwright 中通常写作 `msedge`，以实际支持值为准）；`playwright.config.ts` 指定 `channel`，不默认下载 Chromium 二进制。S4 首步确认 `playwright install --list`/启动是否可用，并记录系统浏览器版本（当前调研为 Chrome 159.0.8154.58、Edge 159.0.4402.55，执行时可能已更新，以当时记录为准）。
- 默认 headless 运行；剪贴板等权限敏感项若在 headless 与真实浏览器有差异，可在 S4 增加 headed 验证作为补充，但不能用浏览器安全 flag 关闭同源/CSP/权限检查。所有运行模式与结果都写入报告。
- `file://` 页面通过 `pathToFileURL` 访问；Windows 下重点测试本地盘路径，并可选测试含空格/中文的临时路径（不修改工作区源文件），以验证无外部相对资源依赖。HTTP 测试使用 `scripts/serve-dist.mjs` 绑定 `127.0.0.1:4173`，只提供 `dist/` 白名单文件，设置 `Cache-Control: no-store` 与正确的 `text/html; charset=utf-8`，不添加 SPA fallback，不代理外部网络。端口占用时脚本失败并提示，测试不得抢占或并发重复启动。
- 测试时钟使用 Playwright `page.clock` 或等效受控时间注入；使用后不影响其他页面。测试浏览器不支持时钟时，端到端超时测试降级为仅组件假时钟证据，并在报告中标记，不伪造端到端结果。
- 移动端：当前环境没有真实 Android/iOS 设备/浏览器，最多进行 Chrome 桌面视口仿真（320/390 宽与触摸模拟），必须标注为“桌面 Chromium 视口仿真”，不能写成真机通过。本期只承诺现代浏览器；若未来另行要求旧 Android/iOS 支持，须提供设备/浏览器并重新评估 CSS 基线与测试矩阵，不在本期用桌面仿真冒充。
- 屏幕阅读器、系统级剪贴板历史、跨设备同步、OnePass 迁移实际效果、浏览器进程内存/交换文件清除均无法由本仓库自动化充分证实，在实现报告中列为环境限制或 UNVERIFIED；说明文档应提示用户而非给出绝对保证。
- 反例优先：对关键保证（随机失败、CSP 违规、隐藏时无 DOM 明文、复制失败、时钟越界、BFCache 不复活、无网络/无持久化）必须有失败路径测试；仅测成功路径不足以判定对应验收 PASS。

### 5.7 gh-pages 部署设计与线上验证

#### 5.7.1 前置条件与授权门禁

- 当前工作区尚未初始化 Git 仓库，且没有 `origin`/GitHub 仓库信息（已由 `git rev-parse` 与文件清单核实）。计划阶段不初始化、不创建远端、不推送或部署；实施 S1 按 D-07 仅执行本地 `git init -b main` 与本地提交，远端创建、推送与 Pages 仍由 Q1 授权。
- S5 前必须得到用户确认的 Q1：GitHub 仓库地址（`owner/repo`）、可见性（Pages 与仓库权限的匹配）、默认源分支（建议 `main`）、Pages 分支（固定 `gh-pages`）与根目录、目标站点 URL、是否已有远端 `origin`、部署授权人，以及批准发布的 Commit 与 HTML SHA（本地验收后生成）。未确认则 S5 保持 BLOCKED；S1–S4 的本地实现与验证不受影响。
- 同源边界：Pages 站点位于 `https://<owner>.github.io/<repo>/`，与同一 `<owner>.github.io` 主机下的其他项目共享 Origin（Cookie、localStorage 按主机而非路径隔离，根作用域 Service Worker 可覆盖同主机路径）。本应用不注册 Service Worker、不持久化秘密，因此保护不依赖站点自身；但部署无法阻止同主机其他项目的代码，也不能把“GH Pages 路径隔离”写成安全边界。面向高安全场景优先交付离线单文件；如用户要求严格隔离，需使用独立自定义域名或离线文件，并单独评审。
- S5 同源检查（只读）：部署前用目标 Origin 的浏览器会话记录该 Origin 已注册的 Service Worker（`navigator.serviceWorker.getRegistrations()` 的 scope 与脚本 URL）以及当前页面是否被控制；不注册、不注销、不更新、不干扰其他项目的 Service Worker。若发现 OnePass 或其他共享根作用域的注册，登记到部署记录并提醒用户风险；用户可选择离线单文件或独立域名，不把该情况写成 Diceware 已实现 Origin 隔离。
- 部署的 Git 身份与认证由操作者环境提供（Git Credential Manager/SSH 等）。脚本不得接收、打印、写入或提交 token/密码；不把认证信息放进 package.json、日志、报告或环境变量示例。
- 免费 GitHub Pages 通常要求公开仓库（组织计划可能支持私有 Pages，依账号而定）；仓库公开意味着源码、测试与构建脚本公开。本应用没有用户数据，但词表与许可必须已合规；由用户在 Q1 中确认。不自动创建仓库、不修改组织权限、不购买/变更套餐。

#### 5.7.2 部署脚本行为（`scripts/deploy.mjs`）

1. **只发布已批准的候选，不重建。** 调用形式为 `pnpm deploy -- --repo=<owner/repo> --approved-commit=<sha> --approved-sha=<html-sha>`，必须显式提供参数，缺失则失败。先核对 `reports/release-candidate.json`：`sourceCommit` 等于 `--approved-commit` 且等于当前 HEAD，`sourceClean=true`，`htmlSha256` 等于 `--approved-sha`，`dist/chinese-diceware.html` 与 `dist/SHA256SUMS.txt` 的实际哈希与报告/清单一致；随后对现有候选重跑非构建校验 `pnpm check:artifact`、`pnpm test`、`pnpm test:e2e`（这些命令不得改写 `dist`、不得重建），任何失败立即终止。若候选报告缺失、哈希不一致或 E2E 因缺少候选报告拒绝运行，都停止而不是重新构建覆盖。测试不得与部署并行。
2. 检查 Git 状态：工作区无未提交的跟踪文件变更（`git status --porcelain` 为空；`.build/`、`dist/`、`reports/`、测试输出在 `.gitignore` 中）。记录 HEAD SHA、当前分支与远端域名；确认当前分支为约定的源码分支且 HEAD 等于已推送到 `origin` 的对应提交（若远端分支不存在则要求操作者先完成首次推送，不自动强推）。若远端有更新而本地落后，停止并让用户合并/变基，不自动 pull 覆盖、不 reset。若 HEAD 不是 `--approved-commit`，不得在部署时切换、重写或重建来“凑”批准版本，应回到原批准提交重新形成可复现候选。
3. 核对远端 `origin` URL 与 `--repo`（及 Q1 确认值）一致；确认不是错误仓库/组织；核对 Pages 目标分支为 `gh-pages`、无未授权自定义域名参数。解析 `gh-pages` 版本为 lockfile 中锁定版本，记录到部署记录。
4. 再跑 `check-artifact.mjs`：确认 `dist` 仅白名单文件、`index.html` 与主 HTML 字节相同、哈希清单有效、CSP 与结构符合 5.3/5.4。发布源目录为 `dist`，发布目标为 `gh-pages` 分支根目录。
5. 调用 lockfile 中锁定的 gh-pages（候选 6.3.0，以 S1 实际锁定为准）：

```text
pnpm exec gh-pages -d dist -b gh-pages -o origin \
  -m "Deploy <短 commit> <html-sha 前 8 位> <UTC 时间>" --nojekyll
```

   - 使用默认历史保留行为，不传 `--no-history`（保留回滚/审计轨迹）；不传 `--add`（发布内容应与 `dist` 白名单完全一致，而不是在旧文件上叠加）；不传 `--cname`（域名变更另议）；不使用 `--no-push` 进行正式发布。提交信息包含源码 Commit 与 HTML SHA 前缀。
   - `.nojekyll` 由工具在发布分支生成；不手工编辑 gh-pages 分支文件。若远端分支保护策略拒绝推送，停止并向用户报告，不绕过、不强推、不修改保护设置。
   - gh-pages 只负责发布静态内容；不让它执行构建、安装或下载。脚本不从 `package.json` 的 `predeploy` 钩子隐式触发（防止 `npm publish`/误触触发部署）；`pnpm deploy` 是唯一显式入口。
6. 将 gh-pages 推送结果、远端 gh-pages 提交 SHA（`git ls-remote origin refs/heads/gh-pages` 或工具输出）、发布时间写入部署记录；认证失败/网络失败以非零退出，不伪装成功。

首次部署的人工/操作者步骤（脚本不自动执行）：

1. 由 S4 在已提交的干净检出中运行 `pnpm verify:release`（可先在本地仓库中完成，**不依赖远端已创建**），生成 `reports/release-candidate.json` 与候选 `dist`；人工审阅其 `sourceCommit`、`sourceClean`、HTML SHA 与未验证项，形成待批准的发布候选。
2. 按 Q1 创建/确认 GitHub 仓库与本地 `origin`，完成源码分支（建议 `main`）的首次提交与推送；确认仓库可见性、许可证文件已存在。核对远端源分支提交等于批准候选的 `sourceCommit`、本地 HEAD 相同、工作区干净后，由 S5 运行 `pnpm deploy -- --repo=<owner/repo> --approved-commit=<sha> --approved-sha=<html-sha>` 发布 `gh-pages` 分支。部署脚本不重建；若从头重跑，必须从同一提交重新生成并重新审阅候选。
3. 在 GitHub 仓库 Settings → Pages → Build and deployment，将 Source 设为“Deploy from a branch”，Branch 选 `gh-pages`、目录 `/ (root)`，保存。若分支列表暂未出现，等待推送完成后刷新页面再选；不使用 GitHub Actions 部署（与本计划 gh-pages 工具目标一致）。
4. 等待 Pages 构建/发布完成；提供目标 URL（个人/组织页 `https://<owner>.github.io/<repo>/`，仓库名为 `<owner>.github.io` 时为根站点）。自定义域名、HTTPS 证书变更与 Pages 权限设置不在本期范围。

#### 5.7.3 线上验证与证据

- `pnpm verify:deploy -- <site-url> --approved-commit=<sha> --approved-sha=<html-sha>`（即 `node scripts/verify-deploy.mjs`）：通过 HTTPS 请求站点根路径与 `chinese-diceware.html`，使用不缓存请求（`cache: 'no-store'`、合理 `Cache-Control` 头、可加唯一查询参数辅助探测）；校验：
  - HTTP 200、内容类型为 HTML、CSP meta 存在且与本地组装策略一致（至少检查 meta 原文/哈希一致）；
  - 响应体 UTF-8 无 BOM 的 SHA-256 与本地 `dist/chinese-diceware.html`、`--approved-sha` 及候选报告中的 `htmlSha256` 完全一致；`/`（或 `/index.html`）与本地 `dist/index.html` 一致；
  - 根目录存在 `.nojekyll` 的验证（请求 `/.nojekyll` 可能返回 404，因空文件/CDN 策略未必可取；以发布分支的 git 文件列表与 `gh-pages --nojekyll` 结果作为主要证据，网络检查为补充，不把不确定的 404 当成功或失败的唯一依据）；
  - 响应中的许可证/署名可见文本存在（不输出秘密，无秘密可输出）。
- 由于 GitHub Pages CDN/发布延迟，允许有界重试（例如最多若干次、总时长不超过 10 分钟，指数间隔），记录每次尝试的状态码/哈希/时间；超时仍不一致则记为**验证失败/UNVERIFIED**，不宣称部署成功。不得无限轮询。
- 浏览器线上冒烟：用 Playwright 系统 Chrome（Edge 可选）打开部署 URL，执行只读/无秘密泄露的检查：加载无 CSP 违规、无外部网络请求、生成两种模式（遮蔽态）、可隐藏/清除；如需检查复制，按部署实际权限执行并沿用通用比较。同一会话只读记录目标 Origin 的 Service Worker 注册（scope/脚本 URL/是否控制页面），不注册、不注销、不更新任何 Service Worker；存在共享 Origin 或未知根作用域注册时写入记录，不改动其他项目。不要开启截图/trace 保存含秘密页面。该测试由同一个 `pnpm verify:deploy -- <site-url> --approved-commit=<sha> --approved-sha=<html-sha>` 命令执行（HTTP 校验后接浏览器冒烟，不拆成两个并行入口），不属于本地 `verify:release`。
- 发布证据写入 `IMPLEMENTATION_REPORT.md`（增量追加）与独立部署记录：源码提交 SHA、分支、远端、gh-pages 提交 SHA、gh-pages 版本、操作时间 UTC/本地、目标 URL、本地/远端 HTML SHA-256、HTTP 状态与响应头摘要（不记录敏感认证头/凭证）、每次重试结果、浏览器版本、执行人与最终状态（PASS/FAIL/UNVERIFIED）。若未执行任何部署，报告必须明确写“未部署”，不能填写占位 URL。

#### 5.7.4 失败处理与回滚

- 预检失败（verify、git 状态、远端不符、产物校验）不产生任何推送；修复根因后重跑，不跳过检查。
- gh-pages 推送失败（认证、网络、权限、分支保护）：记录失败，不更改 Pages 设置、不绕过分支保护；认证/权限问题交给用户在 GitHub 侧处理。
- 推送成功但网页验证失败：
  1. 先排除 Pages 构建延迟、错误 Pages source/分支、CDN 缓存与错误 URL；用有界重试与 GitHub Pages 页面状态判断；
  2. 若为产物/配置错误，从已确认源码提交修复并重新走完整 verify → deploy → verify:deploy，不做“带失败产物”的放行；
  3. 若必须回到上一个已批准版本：在源码分支用 `git revert <commit>` 生成新提交（不 reset、不 force push、不破坏历史），重新构建、重跑门禁、重新发布 gh-pages；或在确认上一版产物与清单哈希后以同一流程重新发布上一批准版本。所有回滚动作保留记录；不得用 `git restore`/`git checkout --` 覆盖工作区改动（遵守用户规则），也不强推 gh-pages 历史。
- 静态托管没有服务器端回滚/自定义响应头；回滚同样受 CDN 延迟影响。用户浏览器可能短暂命中旧缓存；无 Service Worker，不承诺瞬时失效。影响范围、时间与最终哈希写入部署记录。
- 部署成功后仍不得修改 dist 或 gh-pages 分支上的文件而不重新发布；任何内容修改必须回源码、重建、复验、再部署。

## 6. 实施任务分解（S1–S5）

### 6.1 执行方式（subagent driven）

- 主代理负责范围与顺序、接口裁定、Git 提交、跨包集成、最终审查、向用户汇报和 S5 部署；实现工作按阶段委托给子代理。用户确认本方案后，S1 首先在本地执行 `git init -b main`（D-07），不创建远端、不推送。
- 每个子代理任务包必须自包含：目标与对应方案章节、拥有的文件/目录（单写者，禁止改他人文件）、必须遵循的接口、先写的失败测试或检查、允许运行的命令、禁止事项（不提交/推送、不建远端、不改权限、不用命令行批量改源码、不删 `.history`）、交付格式（改动文件、命令与结果、未验证项、阻塞点）。子代理不继承主对话上下文，不能假定它读过本方案。
- **同一时刻只允许一个写入子代理；测试、构建、部署命令始终串行。** 可并行的是只读审查或资料任务，且不得与测试命令同时运行。默认不为了并行而拆分这个小型应用；减少协调和合并成本优先。所有提交由主代理在该包审查和相关测试通过后完成。
- 主代理必须复核子代理的 diff 并自己运行相关验证，不能以子代理“已通过”的陈述作为证据；子代理完成即可，不要求它同时运行全套 E2E。若测试大面积失败或同一问题反复失败，停止修改并输出根因分析，等待审阅，禁止盲目试错。
- 对随机数、双时钟、剪贴板单飞、CSP、离线与安全相关行为采用测试先行（红→绿→重构）；文档、配置整理和简单展示改动使用可执行检查或明确的审查清单，不为了形式给每个小改动套 TDD。
- 子代理不得修改本执行方案来“对齐实现”；发现方案缺口时返回问题与建议，由主代理在集成时统一修订并说明。阶段交接必须有实际命令、退出码/摘要和证据文件，未运行的检查不得写 PASS。

### 6.2 阶段总览

| 阶段 | 目标 | 主要交付 | 依赖与退出条件（摘要） |
| --- | --- | --- | --- |
| S1 | 工程与数据基线 | 本地 Git、官方脚手架项目、锁文件、Vite/Vue/TS/Tailwind/singlefile 最小验证、固定词表与期望哈希、构建期词表校验器与生成数据、初始测试与 `.gitattributes` | 最小链路可构建/类型检查/测试且 Chrome/Edge 以 `file://` 可运行；A01/A02 通过；版本与锁文件已记录；外部基线无误 |
| S2 | 核心算法与状态控制器 | 配置/随机/生成/熵/长度纯 TS 模块、运行期词表形状检查、双时钟状态控制器、单飞只写剪贴板服务及单元/控制器测试 | S1 通过；A03–A11 的纯核心与控制器部分通过；无生产测试钩子；不引入 Vue/DOM/Node 模块到纯核心 |
| S3 | Vue 界面与 Tailwind | 组件、布局、结果遮蔽/提示、参数与预设、错误状态、无障碍、信息/许可区、组件测试 | S2 通过；A09/A11 组件部分通过；默认遮蔽且隐藏分支无 DOM；组件不复制业务规则 |
| S4 | 构建、浏览器验证与文档 | 单文件插件配置、CSP/哈希/清单组装、产物扫描、Playwright Chrome/Edge 测试、README、THIRD_PARTY_NOTICES、IMPLEMENTATION_REPORT、候选报告 | S3 通过；`verify:release` 通过；两次干净克隆重建哈希一致；Chrome/Edge 与三视口证据齐全；A12–A15 通过，PARTIAL/UNVERIFIED 明确登记 |
| S5 | 部署与线上验证（可选） | gh-pages 发布、线上哈希与浏览器冒烟、部署记录 | S4 通过且有 Q1 批准（仓库、Commit、HTML SHA）；`pnpm deploy` 只发布已批准候选；线上内容与批准哈希一致；未获授权则停在 S4 |

### 6.3 各阶段工作包

#### S1：工程与数据基线

1. **工程初始化（子代理 A1，主代理复核）**：按 1.3 的版本候选用官方 `create-vue` 在临时目录生成 TypeScript 工程，合并所需配置、删除示例；安装并锁定依赖；建立 `.gitignore`、`.gitattributes`（原始词表/数据文件禁止换行与编码转换）、Prettier/ESLint、tsconfig、Vitest 与 Playwright 基础配置、`scripts/` 的 `.mjs` 骨架。初始提交由主代理完成（见 6.4）。
2. **供应链与词表（子代理 A2）**：实现 `fetch-wordlists.mjs`，仅从固定 commit 下载原始字节及 README/LICENSE，写入前核对独立固定的 `data/expected-sha256.json`；实现 `scripts/lib/wordlists.mjs` 完整校验与 `build-wordlists.mjs`，生成 `data/generated/wordlists.json`、`data/provenance.json`（不含获取时间等易变字段）与 `reports/wordlist-verification.json`；拒绝 BOM/CR/坏行/重复/前缀冲突并测试；生成物不手改。本任务明确“构建期完整校验/运行期轻量校验”边界。
3. **兼容性与最小链路**：验证 Vite 8 + Vue + TS + Tailwind 4 + `vite-plugin-singlefile`（S1 先用最小应用 spike，最终配置在 S4 完成）；系统 Chrome/Edge 以 `file://` 打开有效；`pnpm typecheck`、`pnpm test`、最小构建通过；确定 DOM 测试环境（happy-dom 或 jsdom）与 TS 版本，记录 Node/pnpm/依赖解析结果及安装脚本审批。插件若不兼容，按 5.2.2 停止并评估，不引入自研备用实现。
4. **退出证据**：`reports/wordlist-verification.json`、锁文件、版本记录、最小构建/浏览器记录、A01/A02 单测；提交 C0–C2（数据校验脚本与数据就绪）。

#### S2：核心算法与状态控制器

1. **纯核心（子代理 B1）**：按 4.2 实现配置（仅普通对象、恰好五键、缺键/未知键/非普通对象均拒绝）、`randomBelow`、生成、熵、长度计算；实现 `src/core/wordlists.ts` 的轻量结构检查与 `?raw` 加载，不导入 `scripts/`。先写并覆盖 A03–A08 的测试，包括非法配置、失败关闭、旧结果不复活、Wordlists 形状异常。
2. **控制器与剪贴板（子代理 B2，可在 B1 的接口冻结后接续；或由同一实现者连续完成）**：在 `usePassphrase.ts` 与 `clipboard.ts` 实现 4.4：墙钟 `wallStart` 与单调钟 `monoStart`、`copyInFlight`、`wallElapsed<0` 立即过期、任一超限过期、定时器提前重排/延后与可见性恢复立即检查；`visibilitychange`/`pagehide`/`pageshow` 清理；剪贴板只提供单飞写入、只写完整密码、不读不擦。测试覆盖 5.5.3 全部双时钟、单飞、永不结算、旧回调、参数/预设失效、错误路径。
3. **退出证据**：A03–A11 的控制器/核心测试用例数与结果、无生产测试钩子的静态检索、依赖注入绑定审查；主代理运行 `pnpm typecheck` 与相关测试后提交 C3、C4。

#### S3：Vue 界面与 Tailwind

1. **界面（子代理 C1）**：实现 `App.vue`、ConfigPanel、ResultPanel、InfoSection、`main.ts`、`assets/main.css`；用 `v-if` 隐藏秘密节点，结果默认遮蔽；提供显示密码/展开提示（提示可见即完全暴露）、复制、清除、参数与预设联动、低熵提示、错误提示；信息区包含“拼音编码”说明、反复筛选说明、MIT、两词表 CC BY 4.0、上游 GPL 不复用说明与随产物分发的第三方许可文本（可直接 `?raw` 引入 `THIRD_PARTY_NOTICES.md`，该文件允许 S3 先行起草、S4 定稿）。
2. **测试与约束**：按 5.5.4 先写组件测试；模板静态检查无 `v-html`、`:style`、`v-show`、动态关键 Tailwind class；不新增存储/网络；键盘与可访问名称符合 4.3；复制禁用态/单飞状态可见。
3. **退出证据**：A09/A11 组件测试、模板检查、无障碍静态断言；主代理运行相关测试后提交 C5。

#### S4：构建、浏览器验证与文档

1. **构建与组装（子代理 D1）**：按 5.1–5.4 完成最终 Vite 配置、`assemble.mjs`、`check-artifact.mjs`、对 `.mjs` 脚本的测试。串行流水线使用 `.build/candidate-<id>/`，全部通过后换名 `dist/`；任一失败写 `reports/build-status.json` 且不留 `dist`；CSP 注入、哈希、`SHA256SUMS.txt`、第三方许可内嵌、单文件字节相同；失败路径不得保留旧候选冒充新产物。验证 `vite-plugin-singlefile` 为唯一内联路径，不使用备用自研实现。
2. **浏览器验证（子代理 D2）**：按 5.5.5 建 Playwright Chrome/Edge 项目并串行运行；`serve-dist.mjs` 仅服务白名单 `dist/`；验证 `file://` 离线、无网络/无存储、CSP 正负向、剪贴板权限/失败、双时钟端到端清理、生命周期、三视口与键盘；关闭 trace/video/screenshot；实际版本与未验证项写入报告，不伪造 BFCache 或真机证据。
3. **文档（子代理 D3；可与 D2 串行或只读并行）**：按 5.4/5.7 与 2.5 完成 README（含离线单文件与本地 loopback 备用方式）、`THIRD_PARTY_NOTICES.md`、`IMPLEMENTATION_REPORT.md`（A01–A15 实际状态、负面断言检索范围与命中数、限制）；不写未确认的部署 URL，不宣称绝对安全。
4. **发布候选与门禁**：主代理在干净提交上运行一次串行 `pnpm verify:release`，生成 `reports/release-candidate.json`；在两个全新克隆中分别重建并比较 HTML/清单/许可哈希；独立只读复核子代理按 A01–A15 与门禁清单检查证据，主代理复跑关键断言。退出前不得遗留测试钩子、spike、秘密或未关闭的阻断项；提交 C6–C8。

#### S5：gh-pages 部署与线上验证（需 Q1 明确授权）

1. **授权与前置**：确认 Q1 的仓库/可见性/源分支/目标 URL/操作者授权，且 `--approved-commit` 与 `--approved-sha` 是 S4 报告中的候选；源分支 HEAD 已推送且工作区干净；否则 BLOCKED，不自动建远端、不加 remote、不推送源码。
2. **发布与验证**：主代理按 5.7.2 执行 `pnpm deploy`（只发布已有候选，不重建；前置校验与测试对现有 `dist` 运行）；随后按 5.7.3 执行合并的 `pnpm verify:deploy`（HTTP 哈希与浏览器冒烟串行），有界等待 Pages/CDN；证据写入部署记录与 `IMPLEMENTATION_REPORT.md`。不执行部署时明确写“未部署”。
3. **退出证据**：部署日志摘要（无凭证）、gh-pages 提交 SHA、目标 URL、远端/本地 HTML 哈希一致、浏览器冒烟结果、失败/回滚记录（如有）。任何门禁失败、哈希不一致或页面错误都阻断成功标记；按 5.7.4 修复并从源码提交重新形成候选。

### 6.4 变更提交规划

- 分支与规则：本地 `main`；Conventional Commits 风格的英文标题，正文使用简体中文说明动机、范围、验证命令与结果；只提交源码、配置、测试、文档与固定数据，不提交 `.history/`、`.build/`、`dist/`、`reports/`、临时 spike、token 或秘密。禁止 `git add -A` 式盲加，禁止 amend/force/reset 改写已推送历史。
- 原子提交：每个提交应处于相关检查通过的状态；TDD 的失败态只留在本地调整，不提交红态。跨包修复用 `fix(scope): ...` 单独提交并在正文记录回归用例。每个阶段结束由主代理运行该阶段门禁，最后一个提交完成后再进入下一阶段。
- 建议序列（标题固定英文；正文点出关键决策与验证，不粘贴冗长日志）：

| 序号 | 提交标题 | 内容与正文要点 |
| --- | --- | --- |
| C0 | `chore: initialize repository with plans and MIT license` | 建立 `.git`、`.gitignore`/`.gitattributes`，纳入用户基线方案、本执行方案与 MIT LICENSE；本阶段不创建远端。 |
| C1 | `chore: scaffold Vite Vue TypeScript project` | 官方脚手架合并结果、锁文件、工具版本、脚手架与 TS/lint 配置；验证最小构建与测试。 |
| C2 | `feat(data): pin wordlists and add offline verification` | 固定 commit 词表、独立期望哈希、构建期校验/生成/数据检查、许可与来源；记录 A01/A02 结果。 |
| C3 | `feat(core): implement passphrase generation and entropy calculation` | 配置校验、随机源与拒绝采样、词表运行期校验、生成/熵/长度；记录单测与失败路径。 |
| C4 | `feat(state): add dual-clock lifecycle and single-flight clipboard controller` | 双时钟、生命周期、单飞复制与可控依赖注入；记录 A03–A11 控制器测试结果。 |
| C5 | `feat(ui): build accessible passphrase interface` | Vue 组件、Tailwind、遮蔽与提示、信息/许可、组件测试；记录无 DOM 明文与键盘检查。 |
| C6 | `feat(build): generate self-contained HTML and verify artifacts` | 单文件插件、组装/CSP/哈希/产物扫描、`.mjs` 脚本检查；记录单文件与失败关闭证据。 |
| C7 | `test(e2e): cover offline, CSP, clipboard, and lifecycle behavior` | Playwright Chrome/Edge、CSP 负向夹具、离线/无网络/无持久化与视口；记录实际版本与限制。 |
| C8 | `docs: add user guide, notices, and verification report` | README、THIRD_PARTY_NOTICES、实现报告、候选证据；正文注明 A01–A15 状态、UNVERIFIED 与未部署状态。 |




## 7. 风险登记册

等级表示在当前证据下的相对严重度与不确定性；不是对发生概率的精确统计。「阻断条件」是必须触发人工决策或停止发布的硬条件。

| 编号 | 风险/触发条件 | 影响 | 等级 | 缓解措施与验证 | 阻断条件 |
| --- | --- | --- | --- | --- | --- |
| R-01 | `vite-plugin-singlefile`、Vite 8、Vue/Tailwind 产物与严格 CSP 不兼容，或产物产生运行时内联脚本/样式/属性 | 无法得到离线单文件；为运行被迫放宽 CSP | 高（未验证） | S1 用官方脚手架和最小真实应用实测插件；S4 在真实产物上做 CSP 正负向验证；只保留插件单一内联路径，不自行实现备用；失败即停止并提交证据供选择 | 需要 `unsafe-inline`、`unsafe-eval` 或外部源；CSP 负向夹具未被阻断 |
| R-02 | HTML 解析/序列化、内联转义或哈希计算漂移；升级改变标签结构 | CSP 哈希不匹配或带错误哈希的产物被发布 | 中高 | 在最终序列化文本上计算哈希并重解析复核；测试 `</script`/`<!--` 等序列；组装器自检；两次干净克隆重建比较；不手工维护哈希 | 重解析哈希不一致；清洁重建不稳定且原因未消除 |
| R-03 | 剪贴板权限、用户手势或浏览器差异导致失败；`copyInFlight` 挂起/永不结算造成长期禁用 | 自动复制失败、误导成功或界面卡在复制中 | 中高 | 单飞只写服务；以 Promise 兑现作为成功依据；挂起不超时解锁、不并发写入；失败给出手动复制指引且不自动显示密码；组件/控制器/E2E 覆盖权限与失败；不宣称所有环境自动复制必成功 | 失败仍提示成功、自动揭示密码、并使用不安全回退伪造复制 |
| R-04 | 墙钟回拨、单调时钟暂停、后台节流、系统休眠、BFCache、旧定时器与复制/生命周期交叉导致超 5 分钟仍可用 | 违背自动清理承诺，旧结果或旧复制状态干扰新结果 | 高 | 双时钟任一超限或回拨立即过期；每次操作与恢复可见前检查；generationId；`pagehide`/`pageshow` 清结果；单飞跨清除/重建不并发；测试覆盖双时钟、提前/延后定时器、旧回调与生命周期；区分组件契约与真实浏览器实测 | 超期仍可显示/复制；旧回调清除新结果；未验证行为被写成已验证 |
| R-05 | 无法彻底擦除 JS 字符串、浏览器进程内存、交换文件、剪贴板历史/云同步与系统截图 | 用户误以为“零痕迹”，低估威胁模型 | 中（固有残留） | 减少持有副本与时间（无存储/日志、`v-if` 移除、可清零缓冲清零、清除引用）；文档明确固有残留与备份/OnePass 提醒；不展示保护性误导文案 | 文案或报告宣称“已彻底擦除内存/剪贴板/绝对安全” |
| R-06 | 测试或调试把运行秘密写进终端、断言、截图、trace 或报告 | 秘密进入工程记录 | 中高 | 生产无日志；关闭 screenshot/trace/video；比较辅助不打印原值；不保存揭示态画面；报告中只放统计/哈希/公开词表；S4 审查产物与报告 | 交付物/报告/测试产物中出现运行密码或可还原副本；无法定位来源即阻断 |
| R-07 | 词表异常（`阿Ｑ` 全角 Q）或数据规则误改；CC BY/许可证/随产物分发代码许可缺失，或误复制 GPL 代码 | 数据不一致或许可合规风险 | 中 | 保留原始字节与 8192 条，不静默改词；本地 MIT（D-08）与词表 CC BY 4.0、上游 GPL 不复用；`THIRD_PARTY_NOTICES.md` 与 Vue 等随产物许可嵌入 HTML；S1 归档来源与独立期望哈希；异常与统计写入报告 | 分发时许可/署名缺失；修改上游词表；复制来源不明代码 |
| R-08 | 依赖数量、安装脚本、Node/pnpm 或 TypeScript 版本与工具链不兼容，或版本漂移 | 构建不可复现或任意代码执行 | 中 | 官方脚手架 + 精确锁版 + `pnpm-lock.yaml`；S1 实测并记录 Node/pnpm/TS/Vite/Vue/Vitest/Playwright 版本；检查安装脚本；不自动跟 latest 升级；Node 主版本变化须重跑 S1/S4 | 未经审查的 postinstall/全局依赖；升级后未重跑门禁；来源哈希不可解释 |
| R-09 | 未确认 Q1、错误仓库/分支、误推源码或产物；Pages 同源共享 Origin 带来隔离误判 | 部署阻塞、错误公开或因同源其他项目影响安全边界 | 高（对 S5） | S1 仅本地 Git；Q1 明确仓库/可见性/分支/授权人；deploy 校验 HEAD 已推送且与批准 Commit/HTML SHA 一致；不自动建远端或强推；文档写明同站点共享 Origin、不注册 SW、高安全优先离线单文件 | Q1 未确认；远端与确认值不符；工作区不干净或 HEAD 未推送；认证/权限不足 |
| R-10 | Pages CDN 延迟/缓存、Jekyll/Pages 设置错误、发布后验证失败，或回滚时破坏 Git 历史 | 页面不可用/旧产物、验证误判或丢失改动 | 中 | `.nojekyll`；发布分支保留历史且不叠加旧文件；有界轮询并对比远端哈希；失败按 5.7.4 从源码修复或 revert；禁止 reset/restore/checkout/强推；发布后不得手改 dist | 远端哈希持续不一致或 404 超时；分支保护阻止发布；出现破坏性 Git 操作 |
| R-11 | 未执行的测试被写成通过、跳过/重试掩盖失败、负面断言或“无网络/无存储”结论只查单文件 | 虚假交付信心，遗漏回归或安全缺陷 | 中高 | 实际证据与 PASS/FAIL/PARTIAL/UNVERIFIED 状态；不跳过必需断言；负面断言全仓检索并列出路径/检索式/命中数；S4 独立复核；预期文档请求与用户点击外链需单独记录，不隐藏自动外联 | 无证据的 PASS；关键负向路径未测；未解释的跳过；负面断言缺检索范围 |
| R-12 | 当前无真实移动设备、屏幕阅读器或其他浏览器引擎；headless 下 BFCache/可见性无法完整触发 | 证据边界不清，被夸大为“全环境验证” | 中 | 本期只承诺现代浏览器；桌面 Chrome/Edge 必验 + 三视口仿真；组件测试与 E2E 证据分开；其他环境/读屏/真实 BFCache 结果明确写 UNVERIFIED/PARTIAL，不冒充真机或全浏览器通过 | 把仿真写成真机通过，把组件测试写成浏览器已实测，或声称覆盖未测浏览器 |
| R-13 | 单文件含 16,384 条词表与 Vue/Tailwind，体积或解析开销在低端设备/慢盘上偏大 | 首屏慢或低端设备卡顿 | 中低 | 只保留必要运行时；记录最终字节数与首次运行观察；CSS 限定扫描；不用远程资源“优化”；S4 如实报告性能观察，不预填结论 | 目标设备无法加载使用且无可行缓解，仍以外部资源规避单文件约束 |
| R-14 | 需求/环境/上游事实变化（Q1、浏览器版本、GitHub 政策、npm 版本、词表获取）未重新评估 | 方案与执行脱节 | 中 | S1/S4/S5 前重跑环境、版本、远端与哈希探测；决策日志写明日期与依据；文档为 2026-12-15 调研快照，不作为永久事实 | 继续使用未经复核的关键外部事实；依赖/远端/浏览器变化后未重跑门禁即发布 |

## 8. 待确认决策

截至 v1.1，只有 **Q1（部署授权）** 需要在 S5 前由用户明确；它不阻塞 S1–S4 的本地实现与验证。其余原 Q2–Q6 已按用户指令或审阅建议确定，随本方案整体确认生效，不再逐项设置审批门禁。

| 编号 | 问题 | 当前方案与影响 |
| --- | --- | --- |
| Q1 | 部署目标：`owner/repo` 是什么？仓库公开还是私有（Pages 与仓库可见性的匹配）？源分支是否 `main`、`origin` 指向该仓库、Pages Source 为 `gh-pages` 分支根目录？目标站点 URL 是什么？是否已有远端与可用凭证？由谁授权部署？S4 产出的批准 Commit 与 HTML SHA 是什么？ | 建议：公开仓库、源码分支 `main`、`origin` 指向该仓库、Pages Source 为 `gh-pages` 分支 `/ (root)`、不使用自定义域名。**这是 S5 的唯一外部硬门禁**：未确认不得创建远端、推送源码、添加远端或部署；S1 可按用户授权执行本地 `git init -b main`，S1–S4 可继续。公开仓库意味着源码、脚本、测试与说明将公开，许可与来源需在首次公开前齐备。 |

**已按输入/审阅确定的事项（随本方案确认生效）：**

- **许可证：** 本项目自有代码采用 MIT（D-08）；词表保持 CC BY 4.0；上游程序源码 GPL-3.0 仅作来源归档、不复用；随 HTML 分发的 Vue 等第三方运行时代码的许可与版权文本必须内嵌并出现在产物中。构建工具不随产物分发，不作为产物许可主体。
- **浏览器：** 只支持现代浏览器（D-09，`es2022`）；当前稳定桌面 Chrome/Edge 必验，现代移动浏览器按真实能力验证或以仿真并标注；不引入旧 Android/Tailwind 3.4 路径。真实设备、读屏与其他引擎未覆盖项如实登记为 UNVERIFIED/PARTIAL。
- **TypeScript 与工具版本：** S1 使用官方 `create-vue` 脚手架并实测后锁定验证稳定的 TypeScript 版本（不预设升级到 7）；同时锁定 Node 主版本、pnpm、Vite、Vue、Tailwind、单文件插件、Vitest、Playwright 与 DOM 测试环境，记录在锁文件与报告中。
- **产物分层：** `dist/`、`.build/`、`reports/` 与浏览器测试产物不提交源码分支；提交源码、测试、脚本、锁文件、固定词表原始字节、`data/expected-sha256.json`、`data/generated/wordlists.json`、provenance 与文档。最终候选由 `reports/release-candidate.json` 与 HTML SHA 绑定，S5 只发布经批准的候选。
- **`阿Ｑ` 例外：** 保留上游原样与 8192 条数据，不删除/替换；校验规则允许汉字与全角字母数字（`阿Ｑ` 为已确认例外），并在校验报告、来源说明与界面说明中记录。
- **本地 Git：** 用户已授权 S1 在本地初始化仓库并提交（D-07），但本方案确认前不执行；远端、推送与 Pages 仅由 Q1 授权。

实施中出现技术偏离（例如 S1 发现单文件插件不可用、锁定兼容补丁版本）时，先记录决定依据与证据；涉及范围、安全或产品边界的偏离回到用户确认，不静默变更基线。

## 9. 完成定义、交付物与执行入口

### 9.1 完成定义（Definition of Done）

实现阶段结束（S4 通过）必须同时满足：

1. **产品契约**：单文件 HTML 在断网 `file://` 下可运行；拼音/五笔 8192 词表、五参数与预设、理论熵、中文记忆提示、遮蔽/显式显示、仅复制 ASCII 密码、5 分钟绝对截止清理等基线行为全部实现。
2. **验收证据**：A01–A15 逐项具有真实运行证据和报告状态；对应安全与功能保证的必需项必须为 PASS；仅环境依赖限制可按 2.7 记为 PARTIAL/UNVERIFIED 并写清不可验证的边界，不得把此类状态写成通过；未运行、失败或跳过的检查不得静默略过。
3. **安全底线**：生产只使用 `crypto.getRandomValues`；正式产物无测试 RNG、调试入口、存储/网络 API 与秘密日志；隐藏态 DOM/属性无明文；双时钟与单飞复制契约有注入测试；CSP 无 `unsafe-inline`/`unsafe-eval`，负向夹具证明未授权脚本/内联事件/内联样式/网络被阻断；全仓检索与运行时证据支持所有负面断言。
4. **数据与许可**：原始词表字节、独立期望哈希、provenance 与固定 commit 可追溯；异常失败关闭；MIT LICENSE、CC BY 4.0、上游 GPL-3.0 未复用说明、`THIRD_PARTY_NOTICES.md`、随 HTML 分发代码的许可/版权与关于区署名齐备；未复制上游 GPL 代码。
5. **可复现与候选绑定**：版本锁定、`pnpm-lock.yaml` 提交、`pnpm verify:release` 通过、来自同一提交的两次全新克隆重建 HTML/清单/许可哈希一致、`dist/SHA256SUMS.txt` 与候选报告一致且 `sourceClean=true`；报告中的命令、版本、哈希、限制可被复核。
6. **门禁与授权**：`IMPLEMENTATION_REPORT.md` 如实记录已确定的许可/浏览器/产物/类型版本决策、Q1 状态、偏离与未解决问题；S1–S4 按实际结果自动判定门禁，不设逐项审批；Q1 未确认时不执行 S5。
7. **部署（如授权执行）**：S5 通过——`gh-pages` 发布成功、Pages 设置正确、线上响应 HTML 的 SHA-256 与批准候选一致、浏览器冒烟无 CSP/网络问题、部署记录完整。未执行部署时交付止于 S4，并明确标注“未部署”。

### 9.2 交付物清单

| 类别 | 路径/位置 | 内容与状态要求 |
| --- | --- | --- |
| 依据与方案 | `Chinese_Diceware_JS_技术方案与实施任务书.md`、`Chinese_Diceware_JS_执行方案.md` | 基线原文保持；执行方案本文件为 v1.1 审阅修订版，待用户确认后执行；后续实施偏离增量记录 |
| 源码与配置 | `.gitignore`、`.gitattributes`、`package.json`、`pnpm-lock.yaml`、`index.html`、`vite.config.ts`、`tsconfig*.json`、`vitest.config.*`、`playwright.config.*`、`eslint.config.*`、`.prettierrc*`、`src/**` | 完整可构建、可类型检查、可测试的 Vue + TypeScript 工程；MIT LICENSE；中文注释；无未跟踪临时文件；`dist`/`.build`/`reports` 不提交 |
| 词表数据 | `data/upstream/*.wordlist`、`data/upstream/README*`、`data/upstream/LICENSE*`、`data/expected-sha256.json`、`data/licenses/CC-BY-4.0.txt`、`data/provenance.json`、`data/generated/wordlists.json` | 原始固定字节与独立期望哈希；官方许可；provenance 不含易变时间/本机路径；生成数据可离线校验；不得改写上游文本 |
| 脚本 | `scripts/fetch-wordlists.mjs`、`scripts/build-wordlists.mjs`、`scripts/lib/wordlists.mjs`、`scripts/lib/csp.mjs`、`scripts/build-candidate.mjs`、`scripts/assemble.mjs`、`scripts/check-artifact.mjs`、`scripts/serve-dist.mjs`、`scripts/deploy.mjs`、`scripts/verify-deploy.mjs` | 数据获取（唯一联网、固定 commit、只读期望值）；离线构建/组装/检查/本地验证/部署与上线核对；脚本由 Node 26 直接执行；无隐式自动部署钩子 |
| 测试 | `tests/unit/**`、`tests/scripts/**`、`tests/component/**`、`tests/e2e/**`、`tests/fixtures/**` | 覆盖 A01–A15 与负向路径；验证构建期/运行期校验边界；不含真实用户秘密；测试结果可复现；无可能泄露秘密的截图/trace 留存 |
| 发布物 | `dist/chinese-diceware.html`、`dist/index.html`、`dist/SHA256SUMS.txt`、`dist/THIRD_PARTY_NOTICES.md`、`reports/release-candidate.json` | 主 HTML 与索引字节相同；哈希清单与文件一致；只有白名单文件；第三方许可/版权内嵌于 HTML；候选绑定 sourceCommit/HTML SHA 于 S4 后冻结 |
| 文档 | `README.md`、`LICENSE`（MIT）、`THIRD_PARTY_NOTICES.md`、`IMPLEMENTATION_REPORT.md` | 使用说明、限制、许可、逐项验收状态与证据、版本与决策记录；状态只用 PASS/FAIL/PARTIAL/UNVERIFIED 并解释；不夸大安全保证；部署 URL 仅在 Q1 确认后写入 |
| 证据/报告 | `reports/wordlist-verification.json`、`reports/release-candidate.json`、`reports/build-status.json`、非秘密验证日志、部署记录（执行 S5 时） | 公开词表统计、哈希、候选绑定、测试统计与运行证据；不存秘密/凭证；与报告一致；报告文件不提交源码分支 |
| Pages 分支 | `gh-pages`（仅 S5 授权执行后） | 包含上述 `dist` 白名单 + `.nojekyll`；保留历史；发布提交可追溯；不手工编辑绕过构建 |

不在交付范围：Vue Router/Pinia、后端或 API、账号系统、云端同步、遥测、OnePass 集成、AI 生成/记忆辅助、移动原生应用、浏览器扩展、PWA/Service Worker、GitHub Actions 部署流水线。若后续提出这些需求，作为新任务评估，不得混入本期导致安全边界变化。

### 9.3 执行入口与命令顺序

以下命令在执行阶段才可用，当前不作为已执行结果：

```text
# 首次环境准备（需要包仓库；之后不依赖网络构建）
pnpm install --frozen-lockfile

# 词表：显式获取只在需要重新核对来源时使用（网络）
pnpm data:fetch        # 固定 commit；不要在普通构建中自动调用
pnpm data:build        # 显式重建 data/generated/wordlists.json（离线）
pnpm data:check        # 原始字节/provenance/生成数据一致性（离线）

# 开发与本地验证（一次只运行一个测试命令）
pnpm dev               # 仅编码调试，不是验收入口
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test              # Vitest：unit + scripts + component
pnpm build             # build-candidate.mjs：data:check → vite build → singlefile → assemble → check-artifact → 候选切 dist
pnpm check:artifact    # 只读检查现有 dist 与候选报告（不重建）
pnpm test:e2e          # Playwright：最终 dist、真实浏览器
pnpm verify:fast       # lint + format:check + typecheck + test + build
pnpm verify:release    # verify:fast + test:e2e（发布前完整门禁）

# 仅在 Q1 确认、S4 通过并获部署授权后
pnpm deploy -- --repo=<owner/repo> --approved-commit=<sha> --approved-sha=<html-sha256>
pnpm verify:deploy -- <site-url> --approved-commit=<sha> --approved-sha=<html-sha256>
# verify:deploy 在一次显式命令中依次完成 HTTP 哈希校验与无秘密浏览器冒烟
```

- `pnpm dev` 不加载最终 CSP 组装产物，不能作为 A12/A13 证据；`vite preview` 同样不能替代最终单文件。`pnpm verify:fast` 只用于日常加速，发布前必须跑 `pnpm verify:release`；`pnpm test` 与 `pnpm test:e2e` 不并发执行。
- `data:fetch` 的网络访问仅为重新获取/复核固定 commit 的来源；常规构建、测试、部署预检都不得依赖它。若重新获取无法再现已归档哈希，停止并报告，不得覆盖归档。
- `deploy` **不重建、不运行 `verify:release`**；它先核对批准 Commit/HTML SHA 与候选报告、`dist` 实际哈希、Git 状态与远端，并对现有候选重跑非构建校验（`check:artifact`、`test`、`test:e2e`），任一不符立即中止；部署后的验证失败按 5.7.4 处理。未得到 Q1 授权时，该命令不得执行，也不得配置为自动触发。

### 9.4 变更控制与当前交付状态

- 产品/安全边界、验收项、技术栈、部署方式或本方案章节若需变更，先记录变更理由、影响与验证方案，再增量更新本文档与实现报告；仅涉及新增外部授权（Q1）或产品边界变化时回到用户确认，其余按第 8 章已确定事项执行。不得把“计划阶段未实现”写成已完成，也不得把未执行检查写成 PASS。
- 实施阶段的临时调研文件只放在工作区内受 `.gitignore` 保护的目录或测试临时目录；清理时仅处理本项目生成物并先确认绝对路径，不删除工作区外文件，不删除基线文档或用户文件。
- **当前交付状态（2026-12-15）：** 本文件是执行方案 v1.1（审阅修订版，待用户确认）；已完成技术栈定稿、审阅意见处置、S1–S5 阶段与子代理/提交规划、双时钟与复制单飞契约、构建期/运行期校验拆分、候选绑定与部署脚本修正。尚未初始化 Git、未创建工程、未安装依赖、未下载/生成正式词表数据、未编写或运行产品测试、未构建 `dist`、未创建 Git 远端、未部署。只有第 1 章记录的调研与最小探针结果属于已核实事实。下一步是用户确认本方案后从 S1 开始实施；Q1 只需在 S5 前确认。

## 10. 参考与证据索引

### 10.1 外部来源

访问/查询日期均为 2026-12-15（上游 commit 日期为 2017-07-04）；网络内容与包版本会变化，实施时以固定 commit、锁文件与重新探测结果为准。

| 编号 | 来源 | 用途 |
| --- | --- | --- |
| S1 | <https://github.com/cfbao/chinese-diceware> | 上游仓库、默认分支/提交/词表与许可事实 |
| S2 | <https://github.com/cfbao/chinese-diceware/commit/5a37230adedf91453d8f255e7826415b034b8562> | 固定 commit 与提交说明（Wordlists now licensed under CC BY 4.0） |
| S3 | <https://raw.githubusercontent.com/cfbao/chinese-diceware/5a37230adedf91453d8f255e7826415b034b8562/pinyin8k.wordlist> | 拼音词表原始字节（SHA-256/结构/`阿Ｑ` 例外统计对象） |
| S4 | <https://raw.githubusercontent.com/cfbao/chinese-diceware/5a37230adedf91453d8f255e7826415b034b8562/wubi8k.wordlist> | 五笔词表原始字节（SHA-256/结构统计对象） |
| S5 | <https://github.com/cfbao/chinese-diceware/blob/5a37230adedf91453d8f255e7826415b034b8562/README.md> | 词表 CC BY 4.0、程序 GPL、普通词表列数说明 |
| S6 | <https://github.com/cfbao/chinese-diceware/blob/5a37230adedf91453d8f255e7826415b034b8562/LICENSE> | 上游 `LICENSE`（GPL-3.0 文本）归档依据 |
| S7 | <https://creativecommons.org/licenses/by/4.0/legalcode> | CC BY 4.0 官方许可文本来源（S1 归档，具体 URL 以实际获取记录为准） |
| S8 | <https://github.com/tschaub/gh-pages> | `gh-pages` 工具用法与选项（本地另已用 6.3.0 `--help` 核实） |
| S9 | <https://www.npmjs.com/package/vite>、<https://www.npmjs.com/package/vue>、<https://www.npmjs.com/package/tailwindcss>、<https://www.npmjs.com/package/vite-plugin-singlefile>、<https://www.npmjs.com/package/gh-pages> 等包页面 | npm `latest`/依赖与 engines/peer 信息查询入口（实际版本以 S1 锁定的 registry 元数据和 `pnpm-lock.yaml` 为准） |
| S10 | <https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy>、<https://playwright.dev/docs/clock> | CSP Meta/指令限制与 Playwright 时钟能力的实施参考（最终以实际浏览器行为验证为准） |

### 10.2 本地证据与调研记录

| 编号 | 位置/记录 | 内容 |
| --- | --- | --- |
| L1 | `E:\github\group-e-cloud\chinese-diceware\Chinese_Diceware_JS_技术方案与实施任务书.md` | 基线文档（产品、安全、A01–A15、交付要求） |
| L2 | 本文件第 1 章 | 2026-12-15 的工作区、工具版本、上游统计、npm 版本、探测结果与边界 |
| L3 | 环境命令输出快照（调研阶段） | `git rev-parse`（非仓库）→ Node/npm/pnpm/Git/Chrome/Edge 版本、`gh-pages --help`、npm registry 查询、上游 API/原始文件哈希/词表统计、Chrome file:// CSP 探针 `moduleRan=true, crypto=function, clipboard=function` |
| L4 | `C:\dev-temp\diceware-probe\`（临时目录，非项目交付物） | 上游词表分析脚本、CSP 探针 HTML/生成脚本；用于第 1 章最小实证，不替代正式测试 |
| L5 | 实施后生成：`reports/wordlist-verification.json`、`reports/release-candidate.json`、`IMPLEMENTATION_REPORT.md`、`dist/SHA256SUMS.txt`、部署记录（S5 时） | 正式证据；必须由实际执行产生并保持可复核；当前尚未生成 |

### 10.3 语句与事实边界

- 本方案以基线的要求为验收标准；第 1 章的最小探针与依赖查询是**已核实的调研事实**，不代表 Vue/Tailwind 组合、生产产物或验收已通过。
- 本方案中所有“计划”“将”“必须”“测试应”均指实施阶段待执行动作；与实际执行结果冲突时，以实际证据为准并更新文档，不掩盖失败。
- 上游词表统计（8192 条、哈希、`阿Ｑ` 等）为固定 commit 的调研快照；S1 必须重新下载并完成构建期正式校验后才算正式验收证据。npm 版本为 2026-12-15 的 `latest`；S1 以安装后锁文件为准。

---

**修订记录：**

| 版本 | 日期 | 说明 |
| --- | --- | --- |
| v1.1 | 2026-12-15 | 按用户指令与 ChatGPT 审阅意见修订：确定 MIT、本地 Git、仅现代浏览器与官方脚手架；校验拆分为构建期完整校验与运行期轻量结构检查；配置严格拒绝未知键；双时钟（回拨立即过期）与剪贴板单飞/永不结算契约；`style-src-attr` 与 CSSOM 边界；原始字节 BOM 检查；单文件插件为唯一内联路径且失败阻断评估（删除自研备用）；候选绑定 Commit/HTML SHA、gh-pages 同源边界、部署不重建并从干净克隆核对；任务改为 S1–S5，补充 subagent 执行方式与提交规划，精简风险与决策项 |
| v1.0 | 2026-12-15 | 基于基线文档与当日环境/上游/依赖调研撰写的执行方案初稿，覆盖架构、关键设计、构建与 CSP、测试与 A01–A15 映射、gh-pages 部署、T0–T10 任务、风险与待确认决策；仅计划，未实施、未部署 |
