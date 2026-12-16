# 实现报告（IMPLEMENTATION_REPORT）

- 项目：`chinese-diceware`（中文 Diceware 单文件离线口令生成器）。
- 文档快照：2026-12-16；包含 S1–S4 交付、OnePass V1 风格 UI 改造、响应式布局与分类说明区优化，以及 GitHub Actions + GitHub Pages 原生部署接入后的更新。
- 结论：本地实现、构建、测试与真实浏览器核验已就位；UI 已按 OnePass V1 浅色产品家族规范调整，并支持桌面双栏/Tab 与移动单列/Collapse 的响应式交互；部署已改为 GitHub Actions + GitHub Pages 原生 artifact 工作流并移除 `gh-pages` 依赖。远端 `origin`（<https://github.com/e-cloud/chinese-diceware>）已创建并推送，GitHub Pages 的实际线上地址为 <https://e-cloud.github.io/chinese-diceware/>。提交 `cce6098` 的 CI 成功，Deploy 的发布步骤成功且线上 HTML 哈希与候选一致，但部署后的只读核验脚本因桌面空状态残留“生成结果”标题而超时失败；修复与 Actions 升级已就绪，待推送后重新运行 Deploy 复核。最终本地发布门禁在包含本报告的最终 HEAD 上执行，绑定结果以本地 `reports/` 与最终汇报为准。

## 一、交付快照与结论

- 最新代码提交：`cce6098`（稳定 A13 按钮颜色断言）。此前依次为 `1160030`（响应式布局与分类说明区）、`e92d9ce`（响应式文档）、`084a910`（OnePass V1 视觉风格改造）、`ceddbd7`（授权 `file://` 剪贴板测试）、`d1c6338`（GitHub Actions 与部署改造）；其前序基线为 `5ca0b1a`。本次部署核验脚本修复、Actions 版本升级与文档提交位于 `cce6098` 之后。
- 本地验证基线：22 个测试文件 329 项单测、完整本地 E2E 98 项（Chrome 49 + Edge 49）、`check:artifact` 89 项（0 失败、1 warning），HTML 为 `1,095,088` 字节、SHA-256 `b43a9ff9573d0146d3aace4f14e509a5288a0a5eaa4ab46deeacd5a336a599bc`。最终门禁在包含本报告的 HEAD 上以干净工作区执行，候选报告应绑定该 HEAD 且 `sourceClean=true`。
- CI 做检查、一次构建与同一 artifact 的 E2E；Deploy 在 `main` 分支 CI 成功后下载同一 artifact 并部署到 GitHub Pages，再执行线上核验。未新增 PWA、Service Worker、后端或额外运行时依赖；本次响应式改造未改动 `gh-pages` 移除后的部署机制。
- `origin` 为 `git@github.com:e-cloud/chinese-diceware.git`，`main` 已推送；Pages 已通过 Deploy 工作流实际发布，无 `gh-pages` 分支，`package.json`、锁文件与脚本中均无 `gh-pages` 依赖或用法。

## 二、版本与环境

- 工作环境：Windows 10；Node.js `26.15.0`；pnpm `11.24.0`。
- 构建与框架：Vite `8.4.3`；Vue `3.5.47`；TypeScript `6.0.3`；Tailwind CSS `4.3.5`；`vite-plugin-singlefile` `2.3.4`；`parse5` `8.1.1`（以 `package.json` 与锁文件为准）。
- 测试工具：`@playwright/test` `1.66.0`；Vitest `5.1.2`；`@vue/test-utils` `2.6.0`。
- 锁文件：`pnpm-lock.yaml`，`lockfileVersion=9.0`，`packageManager=pnpm@11.24.0`。
- 浏览器实测：Chrome `159.0.8154.58`、Edge `159.0.4402.55`，均为真实浏览器。
- `package.json` 的 `engines` 要求 Node `^26.15.0`、pnpm `^11.24.0`；构建目标为 `es2022`，仅支持现代浏览器（决策 D-09）。
- `gh-pages` 已从 `package.json` 与锁文件移除；部署由 `.github/workflows/deploy.yml` 调用官方 GitHub Pages artifact 上传与部署动作完成。
- `.nvmrc` 固定 Node.js `26.15.0`；CI 使用 Ubuntu runner、`pnpm/action-setup@v6.1.1` 固定 pnpm 版本 `11.24.0`、`actions/setup-node@v7.2.0` 读取 `.nvmrc`。所有 `uses` 均固定 40 位提交：`actions/checkout@v7.0.1`、`actions/setup-node@v7.2.0`、`pnpm/action-setup@v6.1.1`、`actions/upload-artifact@v7.0.2`、`actions/download-artifact@v8.0.2`、`actions/upload-pages-artifact@v5.0.0`、`actions/deploy-pages@v5.0.1`。这些 action 自身使用 Node 24 运行时，与本项目 Node.js `26.15.0` 是两回事；此前固定的 `actions/setup-node@v4.4.0` 与 CI 的 `actions/checkout@v4.4.0` 使用 Node 20 运行时，已升级。

## 三、交付物、哈希与大小

以下为当前主工作区 `dist/` 与锁文件的实际值（单位：字节）：

- `dist/chinese-diceware.html`：`1,095,088` 字节，SHA-256 `b43a9ff9573d0146d3aace4f14e509a5288a0a5eaa4ab46deeacd5a336a599bc`。
- `dist/index.html`：`1,095,088` 字节，SHA-256 与主 HTML 相同。
- `dist/THIRD_PARTY_NOTICES.md`：`7,228` 字节，SHA-256 `71ca2da50cf84695466831e830dcac0d5f353e9bf55f4e6eb8e4fd102781f0d1`。
- `dist/SHA256SUMS.txt`：`254` 字节，SHA-256 `a9650e73da9cec936c1a4c1a34dacb6af2bf2aee36f34d62701ffc8365fa668f`。
- `pnpm-lock.yaml`：`93,422` 字节，SHA-256 `829cc1fb80ba458d70ee1ff1f25d0687db6cf76323e0997565e3e5d4444e1aad`。
- 根目录 `THIRD_PARTY_NOTICES.md` 与 `dist/THIRD_PARTY_NOTICES.md` 字节相同，SHA-256 均为上述 notices 值。

`dist/SHA256SUMS.txt` 的完整内容为以下三行（不包含清单文件自身）：

```text
b43a9ff9573d0146d3aace4f14e509a5288a0a5eaa4ab46deeacd5a336a599bc  chinese-diceware.html
b43a9ff9573d0146d3aace4f14e509a5288a0a5eaa4ab46deeacd5a336a599bc  index.html
71ca2da50cf84695466831e830dcac0d5f353e9bf55f4e6eb8e4fd102781f0d1  THIRD_PARTY_NOTICES.md
```

- 同一 HTML 的压缩大小由 Node `zlib` 只读复核：gzip level 9 为 `179,286` 字节，brotli 默认参数为 `131,560` 字节。压缩值与哈希不写入产物，只作为交付体积说明。
- `dist/` 恰好包含上述四个文件；`dist/index.html` 与 `dist/chinese-diceware.html` 字节级相同，可直接复制任一文件离线打开。
- `reports/release-candidate.json` 在最终门禁后应记录：`schemaVersion=1`、`result=PASS`、`sourceClean=true`、当前 HEAD 的 40 位提交、对应 `candidateId`、`htmlBytes=1095088`、`htmlSha256=b43a9ff9…`，并包含 HTML/notices/清单/lockfile 哈希与 CSP 哈希。该报告被 Git 忽略，以最终运行结果为准。
- `reports/artifact-check.json` 记录：`result=PASS`、89 个检查项全部通过、0 个失败、1 个 warning（通用 Vue 运行时字面量）。
- `reports/wordlist-verification.json` 记录：`result=pass`；pinyin8k 与 wubi8k 均为 8192 项，唯一编码 8192、前缀冲突 0；拼音编码长度 3–6（分布 13/577/2553/5049），五笔编码全部为 4；生成词表 JSON 为 `963,447` 字节，SHA-256 `f07b347dc620dfb63be33ff3b4cd1bc9044c4c4de183a88505eac28cf51c7a60`。
- 上述 `dist/`、`reports/`、`.build/` 均被 `.gitignore` 忽略，不随仓库提交；从仓库克隆后需要本地构建才能得到这些文件。

## 四、提交与阶段对应

当前 `git log` 的本地历史为（从旧到新）：

- `e4b9e7b`：计划中的 C0，初始化仓库、计划书与 MIT `LICENSE`。
- `25af419`：C1，Vite/Vue/TypeScript 脚手架与锁文件。
- `7c868eb`：C2，固定词表来源、原始数据、期望哈希与离线校验。
- `7f0716a`：C3 与 C4 合并；核心算法与双时钟/剪贴板状态控制器在同一提交中落地。
- `6db88b2`：C5，Vue 界面、Tailwind 与 `THIRD_PARTY_NOTICES.md`；关于区与许可文本已在此阶段加入。
- `355a6e0`：C6，单文件构建、CSP/哈希/清单组装与产物检查。
- `af70be0`：计划外修复，为 CSP 哈希源加引号。
- `09f95f0`：C7，Playwright Chrome/Edge 端到端测试与本地白名单静态服务。
- `1da5ae8`：发布门禁脚本 `scripts/verify-release.mjs`、`verify:fast`/`verify:release` 入口与 8 项发布报告校验单测；这是在计划 C8 文档提交之前增加的发布收尾提交。
- `22fcde9`：修复 Vitest 测试收集隔离，排除 `.build/`、`reports/` 等本地目录，避免 `.build/clean-clone-*` 中的测试被重复收集；最终门禁在该提交上通过。
- `5ca0b1a`：S4 文档与最终隔离验证（本次改造前基线）。
- `084a910`：UI 视觉改造，采用 OnePass V1 浅色产品家族规范；保留全部功能、交互逻辑、安全边界与 44px 触控目标。
- `ceddbd7`：新增授权上下文下 `file://` 剪贴板内容一致性的 E2E 测试。
- `d1c6338`：GitHub Actions CI/Deploy、GitHub Pages 原生部署、artifact 绑定与线上核验脚本，移除 `gh-pages` 依赖；同步更新 Playwright CI 项目选择与 `.nvmrc`。
- `1160030`：响应式布局与分类说明区改造；Desktop 双栏与三类说明 Tab、Mobile 单列与生成后滚动、原生 `details` 折叠；新增 `InfoContent.vue`、`infoCategories.ts`、`useMediaQuery.ts`、`useResultAutoScroll.ts` 及对应单测、组件/E2E 更新；未改动核心密码学与部署机制。
- 本次响应式改造后对 README 与 IMPLEMENTATION_REPORT 的更新作为最后一个文档提交；写入时其提交哈希尚不存在，因此不预填，最终以 `git rev-parse HEAD` 与最终汇报为准。

与计划的差异：

- 计划的 S2 拆为 C3（核心算法）与 C4（状态控制器），实际合并为 `7f0716a`；计划 C6–C8 之外增加了 CSP 哈希加引号修复 `af70be0`、发布门禁 `1da5ae8` 与 Vitest 收集隔离修复 `22fcde9`。
- 用户后续追加的响应式布局与说明区优化不在旧计划内，落地为提交 `1160030`；未修改密码算法、词表、默认参数、剪贴板/TTL 行为、CSP 或部署机制。
- 部署机制由计划中的 `gh-pages` 工具与发布分支改为 GitHub Actions + GitHub Pages 原生 artifact 工作流；旧执行方案中的部署章节仅保留为历史记录，并在文档顶部标注已被取代。
- 本次改造新增 UI、CI 与测试提交；最终文档提交之前的所有验证数字以第 1 至 5 节为准。后续发布门禁仍不会自动运行于 GitHub Actions（CI/Deploy 只复用一次构建产物）。

## 五、验证命令、结果与证据

### 5.1 格式、静态检查与类型

- `pnpm format:check`：通过；证据为 `.build/verify-release.log`。
- `pnpm lint`：0 error、12 条 warning。warning 均为 Playwright 风格：7 条 `no-conditional-in-test` 与 5 条 `prefer-to-have-length`（均为非阻塞；数量来自最终日志的实际输出）。
- `pnpm typecheck`：通过；证据为 `.build/verify-release.log`。

### 5.2 单元、脚本与组件测试

- `pnpm test`：22 个测试文件、329 项通过；证据为最终门禁日志 `.build/verify-release.log`。
- 22 个文件包括：`tests/unit/random.test.ts`（11）、`config.test.ts`（10）、`constants.test.ts`（2）、`generator.test.ts`（12）、`wordlists.test.ts`（7）、`clipboard.test.ts`（6）、`usePassphrase.test.ts`（31）、`useResultAutoScroll.test.ts`（6）；`tests/component/App.spec.ts`（12）、`ConfigPanel.spec.ts`（8）、`InfoSection.spec.ts`（7）、`ResultPanel.spec.ts`（12）；`tests/scripts/verify-release.test.mjs`（8）、`check-artifact.test.mjs`（45）、`csp-assemble.test.mjs`（41）、`build-candidate.test.mjs`（9）、`build-wordlists.test.mjs`（9）、`wordlist-validation.test.mjs`（69）、`fetch-wordlists.test.mjs`（7）、`wordlists-real.test.mjs`（8）、`verify-built-artifact.test.mjs`（5）与 `deploy-workflows.test.mjs`（4）。
- 其中 8 项 `verify:release` 报告校验单测覆盖：干净报告接受、非干净工作区拒绝、旧提交/错误候选 ID 拒绝、`result`/`schemaVersion` 与对象类型拒绝、两个入口哈希、文件白名单与顶层摘要、非法 SHA-256/HEAD、工作区空白输出判定。
- 证据文件：`.build/verify-release.log` 是最终门禁记录；`.build/unit-final.log` 是更早的 18 文件/299 项记录（发生在 `verify-release` 单测加入之前），不作为本报告最终口径。

### 5.3 真实浏览器端到端测试

- `pnpm test:e2e`：完整本地运行 98 项通过（Chrome 49 项 + Edge 49 项）；`workers: 1`、`retries: 0`、无跳过、无失败。证据为最终门禁日志 `.build/verify-release.log`。CI 中由 Playwright 配置的 `CI` 条件只运行 Chrome 项目（新增 file 剪贴板测试与响应式用例同步在 Chrome 运行）。
- 运行方式：Playwright 以系统 Chrome/Edge 频道加载最终 `dist/` 单文件；串行执行；`trace`、截图、视频全部关闭。
- A10 时钟：关闭浏览器时钟后推进 299,999 ms 仍可显示/复制，再推进 1 ms 后结果为“结果已到期，已清除”，显示/复制/清除按钮消失。
- A10 BFCache：`pageshow.persisted` 全部为 `false`、`navigation.type=back_forward`、`notRestoredReasons=null`，测试环境未实际进入 BFCache；旧结果未复活，刷新后恢复默认且不自动生成，日志标记 `[E2EUNVERIFIED]`。
- A10 可见性：headless 下 `bringToFront` 前后 `visibilityState` 始终为 `visible`，未触发真实 `visibilitychange`；未用合成事件冒充，日志标记 `[E2EUNVERIFIED]`，控制器单元测试覆盖该路径。
- A11 HTTP：隐藏态复制成功；通过 `navigator.clipboard.readText()` 读取的字符串与随后揭示的完整 ASCII 密码相等；重复复制结果一致；清除调用零剪贴板 API 且系统剪贴板内容保留。
- A11 失败注入：`writeText` 拒绝与 `clipboard` 不存在两种场景均显示失败提示与手动复制指引，复制按钮恢复可用，未提示成功，也未自动揭示密码。
- A11 `file://`：真实复制尝试按成功/拒绝分支断言，本机记录为“已复制”；新增测试在授予 `clipboard-read`/`clipboard-write` 权限的无头 Chrome/Edge 独立上下文中，验证隐藏态复制后浏览器 Clipboard API `readText()` 的返回字符串与随后揭示的完整 ASCII 密码一致（布尔比较，不输出秘密），并确认复制前页面 HTML 不包含密码、清除后 DOM 不残留密码（提交 `ceddbd7`）。未授予权限的 `file://` 内容比对仍标记 `[E2EPARTIAL]`；未做操作系统级读取。
- A12：`file://` 两个入口文件字节一致；离线流程通过；请求仅主文档；本地/会话存储、Cookie、IndexedDB、Cache 为空或未创建；Service Worker 访问被拒绝（`SecurityError`）；`navigator.onLine=false`；预设与步进器清空结果且不写入存储。
- A13 正向：`file://` 两个入口与 HTTP 的主文件/根路径均加载正常；meta CSP 与候选报告逐字符一致；生成结果正常；计算样式确认 `min-height=44px`、背景内边距生效；零 CSP 违规、零额外请求。
- A13 负向：未授权内联 script、`eval`、`new Function`、静态事件属性、静态 `style` 属性、`javascript:` URL 均被阻止；`fetch`、外部脚本、图片、iframe 被阻止，独立临时服务器只收到夹具主文档请求；授权脚本与授权样式在夹具中实际生效。
- A14：在 320×568、390×844、1280×800 三个视口下，初始、默认隐藏、最大配置隐藏、长密码揭示、记忆提示展开均无横向滚动；全部可见按钮不小于 44×44 px；隐藏占位符固定 12 个圆点，不同长度下尺寸一致；最大五笔配置的 66 字符密码在窄视口换行；12 条记忆提示与低熵提示不溢出。
- A14 键盘/ARIA：Tab 顺序、Enter/Space 激活、焦点指示可见、Esc 不清除、`aria-expanded`/`aria-pressed`/禁用态同步；记忆提示收起后可 Tab 越过信息区到达 body 并回到首个按钮（无陷阱）。
- 独立 HTTP 服务测试：白名单 GET/HEAD 返回原文与安全头；查询串不改变白名单匹配；路径编码、目录列表、源码/构建目录、路径穿越被拒绝；非 GET/HEAD 返回 405；端口被占用时明确失败且不复用已有进程。
- 响应式布局与说明区（`tests/e2e/responsive-layout.spec.ts`，每个浏览器 7 项）：六视口列数/空状态/说明形态/触控目标/无横向溢出；生成成功后的移动端滚动与桌面不滚动；桌面说明 Tab 的默认项、点击与 ArrowRight/Home/End 切换、单面板与许可全文；移动端说明 `<details>` 默认收起、可多开、整行触控与嵌套许可；`prefers-reduced-motion` 即时滚动；1280→390→1280 断点切换保留结果且不滚动；说明区展开不产生网络请求或 CSP 违规。

### 5.4 发布门禁

- 本次改造后的最终门禁：在包含本报告的最终 HEAD 上、工作区干净时运行 `pnpm verify:release`。流程为：干净树检查 → `verify:fast`（Lint/格式/类型/22 个文件 329 项单测/一次构建）→ 候选报告与当前 HEAD 绑定校验 → 不重建候选运行完整本地 E2E（98 项）→ 再次确认候选报告与 `dist/` 未变化 → `check:artifact`（89 项、0 失败、1 warning）。候选报告应绑定该 HEAD、`sourceClean=true`，HTML SHA-256 应与磁盘文件 `b43a9ff9…` 一致；最终结果以本地运行日志与 `reports/release-candidate.json` 为准。
- 发布的严格前提由脚本实现：开始时 `git status --porcelain --untracked-files=all` 必须为空；`verify:fast` 后与 E2E 后再次检查；候选报告必须满足 schema、`result=PASS`、`sourceClean=true`、`sourceCommit=当前 HEAD`、`candidateId=HEAD 前 12 位`、四个文件白名单与摘要一致；`dist/chinese-diceware.html` 实际哈希必须等于报告。
- **时点说明**：`1da5ae8`、`22fcde9` 等记录属于 UI/部署改造之前的基线阶段；响应式改造后的最终门禁在包含本报告的最终 HEAD 上执行一次，结果不写回本报告，以本地 `reports/release-candidate.json`、运行日志与最终汇报为准。

### 5.5 两次全新克隆复核

- 历史记录（改造前基线）：在 `.build/clean-clone-1` 与 `.build/clean-clone-2` 中分别执行 `git clone --no-hardlinks`、`pnpm install --frozen-lockfile --offline`、`pnpm build`，两次均 `PASS`、`sourceClean=true`、`sourceCommit=1da5ae87bc2e8ce66a9f9d9e70506f369294b219`，四个产物与锁文件哈希一致；这些哈希属于旧基线，不代表当前 HTML。
- 本次改造后的可复现性由 CI/Deploy 的每次全新 Ubuntu runner 构建与同一 artifact 复用覆盖；本次未重复执行干净克隆重建。
- 历史证据文件：`.build/clean-clone-1/reports/release-candidate.json`、`.build/clean-clone-2/reports/release-candidate.json`、各自 `reports/build-status.json` 与 `dist/SHA256SUMS.txt`。

### 5.6 本次改造的补充真实浏览器验证

- 标签页切换（真实有界面 Chrome `159.0.8154.58`，独立 CDP，不经过 Playwright 焦点模拟）：
  - 生成并揭示密码后，用 CDP 打开同窗口的新标签；原标签 `visibilityState=hidden`，已揭示密码立即从 DOM 消失并恢复 `span.select-none` 占位，界面重新出现“显示”按钮。
  - 切回原标签后页面恢复 `visible`，生成结果仍在但保持遮蔽，记忆提示也不可见，不会因切回而自动揭示。
  - 证据：`.build/manual-tab-switch-result.json` 与 `.build/manual-tab-switch.log`；脚本为 `.build/manual-tab-switch.mjs`。这是手工辅助验证，不纳入 CI。
- 5 分钟到期（真实有界面 Chrome，真实等待，无时钟加速）：
  - 生成后显示密码并展开记忆提示，等待结果区域消失；显示后约等待 `299,903 ms`，结果标题、密码与记忆提示均从 DOM 移除，状态变为“结果已到期，已清除”。
  - 证据：`.build/manual-expiry-result.json`、`.build/manual-expiry.log` 与 `.build/manual-expiry.mjs`；脚本不输出密码或提示内容。
- 剪贴板环境限制：当前工具会话中的有界面 Chrome 无法读取系统剪贴板（独立探针的 HTTP `writeText` → `readText` 往返为空，PowerShell `Get-Clipboard` 也为空），因此有界面环境的复制只验证到成功/失败状态与提示文案；`file://` 内容一致性由授权上下文的 E2E 验证（见 5.3）。
- 响应式界面截图：无头 Chrome `159.0.8154.58` 打开最终 `dist` 单文件，在 `1280×900` 与 `390×844` 下截取 6 张审阅截图：桌面初始空状态、生成后遮蔽、安全说明 Tab；移动初始、生成后滚动到结果、说明多开并展示嵌套许可。截图中均未显示明文密码或展开记忆提示；文件位于 `.build/screenshots/`（Git 忽略，不随源码提交）。

### 5.7 GitHub Actions 与部署改造的本地验证

- `tests/scripts/deploy-workflows.test.mjs`（4 项通过）：无 `gh-pages` 依赖/锁文件残留；CI 只构建一次、E2E 按 artifact-id 下载且不重建；Deploy 仅在 `main` 的 CI 成功后运行、下载同一 artifact 并使用 Pages 官方动作；全部 `uses` 固定 40 位提交且 Playwright 配置含 `CI` 条件。
- `tests/scripts/verify-built-artifact.test.mjs`（5 项通过）：覆盖 artifact 报告与预期提交绑定、产物与报告哈希一致、脏工作区/错误提交/篡改产物拒绝等。
- 两个工作流文件已通过 PyYAML 解析，所有 `uses` 均固定提交；CI 的 `check`/`build`/`e2e` 与 Deploy 的 `workflow_run` 触发条件经本地静态核对。实际运行：CI run `49739219305`（提交 `cce6098`）成功；Deploy run `49739493586` 已触发并完成部署，`actions/deploy-pages` 步骤成功，线上站点已可访问且 HTML 为 `1,095,088` 字节、SHA-256 `b43a9ff9573d0146d3aace4f14e509a5288a0a5eaa4ab46deeacd5a336a599bc`，与候选报告一致；该运行最终失败于部署后的只读核验步骤。
- 核验失败根因：`scripts/verify-deploy.mjs` 点击“清除”后仍等待 `生成结果` 标题从 DOM 移除，但桌面双栏在无结果时保留空状态占位及同名标题，导致超时；这是核验脚本的过时断言，不是发布失败或页面故障。修复为等待密码/记忆提示节点清空，并断言桌面空状态“尚未生成密码短语”可见；随后在本地针对线上 URL 执行同一脚本通过：HTTP 第 1 次尝试哈希一致，浏览器基本功能正常、CSP 零违规、仅 1 个主文档请求、零页面错误，Service Worker `controller=null`、`registrations=[]`（只读，不修改注册）。该修复待推送后由 Deploy 复验。

## 六、A01–A15 逐项状态

- **A01 词表来源：PASS。** `data/provenance.json` 固定 `cfbao/chinese-diceware` 的 commit `5a37230adedf91453d8f255e7826415b034b8562`（2017-07-04T18:40:16Z），记录 pinyin8k（111,071 字节，SHA-256 `0afdec57d3b3cf344cd119e6fa56be701a022d6acafc3607eae5d1e8b6174978`）与 wubi8k（98,304 字节，SHA-256 `32680dc7ea16e48e67c3e8f152c7cb2ddaf705b2b2630f3eea0ec863841533c6`）、上游 README/LICENSE 与 CC BY 4.0 许可文本的来源与哈希；`data/expected-sha256.json` 独立保存期望清单；`.gitattributes` 将原始词表与生成数据标记为 `-text`；`reports/wordlist-verification.json` 结果 `pass`，并确认无 UTF-8 BOM、严格 UTF-8、LF 行结构。
- **A02 数据质量：PASS。** 两份词表各 8192 项；唯一编码各 8192；前缀冲突各 0；拼音编码长度 3–6、五笔 4；提示重复 0；拼音 1 个非纯汉字提示（`aqiu` 的“阿Ｑ”，U+FF31），按上游原样保留。`tests/scripts/wordlist-validation.test.mjs` 69 项与 `wordlists-real.test.mjs` 8 项覆盖正/负向、篡改、异常夹具与不合规拒绝；`pnpm data:check` 为常规构建前置。
- **A03 8192 索引：PASS。** `tests/unit/random.test.ts` 穷举 65,536 个 16 位输入，覆盖 `n=8192`（每个索引 8 次）、`n=10/32/65536/1` 的映射与计数；索引边界与偏置零错误。该测试使用单缓冲 `Uint16Array(1)` 并在 `finally` 清零。
- **A04 数字采样：PASS。** 同一穷举测试覆盖 `n=10` 接受全部 65,530 个值、每个数字 6,553 次；65530–65535 被拒绝并以新值重试；另测接受边界、1024 次拒绝耗尽及第 1024 次接受仍成功。
- **A05 符号采样：PASS。** 同一测试覆盖 `n=32`，每个索引 2,048 次；`tests/unit/constants.test.ts` 核对 32 个 ASCII 标点集合与逐项唯一性；源码模块加载时也断言长度为 32 且互不重复。
- **A06 随机源失败：PASS。** 随机源缺失、类型不符、抛错、拒绝耗尽（1024 次）均失败关闭；不降级 `Math.random`，缓冲清零；控制器在随机源缺失或生成失败时清除旧结果、旧定时器与旧标志；`Math.random` 在测试中被 mock 并确认从未调用。证据为 `tests/unit/random.test.ts`、`generator.test.ts`、`usePassphrase.test.ts`。
- **A07 参数与格式：PASS。** `tests/unit/config.test.ts` 与 `generator.test.ts` 覆盖严格配置校验（缺键/未知键/访问器/非普通对象拒绝）、3/12 边界、零后缀、有放回重复词、前导零、重复符号、三种分隔符、后缀后不分隔、不 trim、拼音与五笔两模式、非法配置/词表失败关闭；生成顺序固定为“词语 → 数字 → 符号”。
- **A08 熵：PASS。** 四个预设、最小/最大配置与独立数学计算一致；完整浮点内部值保留、界面按一位小数显示；分隔符不增加熵；默认配置与低熵门槛两侧均覆盖；生成结果携带生成时熵与长度；长度估算使用词表实际最小/最大编码长度而非平均值。证据为 `config.test.ts`、`generator.test.ts`、`constants.test.ts`。
- **A09 UI 状态：PASS。** 组件测试确认默认完全遮蔽时密码、词卡、编码、后缀与提示文本不存在于 DOM 与属性；显示/隐藏、展开/收起后会渲染并移除对应秘密；仅密码可见或仅提示可见都提示完整秘密暴露；参数修改、预设、清除、错误会清除旧结果；复制进行中禁用再次复制；错误在 alert 区域显示。证据为 `tests/component/ResultPanel.spec.ts`、`App.spec.ts`、`ConfigPanel.spec.ts`、`InfoSection.spec.ts` 与 `tests/unit/usePassphrase.test.ts`。
- **A10 生命周期：PARTIAL（已知非阻塞限制）。** 双时钟边界、墙钟回拨、单调钟暂停/倒退、定时器提前/延后、旧定时器、`visibilitychange`、`pagehide`、`pageshow`（含 BFCache 恢复路径）均由 31 项控制器单测覆盖；E2E 验证 299,999/300,000 ms 边界与导航/刷新不复活旧结果。本次补充的真实有界面 Chrome 原始 CDP 标签切换验证通过（切走后 `hidden` 且立即遮蔽/恢复占位，切回后保持遮蔽、不自动揭示），真实等待约 300 秒的到期验证通过（结果/密码/提示移除，状态为“结果已到期，已清除”）。浏览器级 BFCache 未实际发生、headless E2E 未触发真实 `visibilitychange`，两项仍记为 `UNVERIFIED`；因此 A10 整体保持 `PARTIAL`。
- **A11 复制：PARTIAL（已知非阻塞限制）。** 单元测试覆盖精确写入一次、单飞禁用、Promise 未兑现/拒绝/永不结算、清除/到期/新生成交叉、不自动揭示、失败降级；组件测试覆盖复制禁用与不触碰剪贴板；E2E 在 HTTP 下通过浏览器 Clipboard API 比对隐藏态复制的完整密码，并验证失败注入与清除不清空剪贴板。新增授权上下文 `file://` 测试在无头 Chrome/Edge 中断言隐藏态复制后的 `navigator.clipboard.readText()` 结果与随后揭示的完整密码布尔相等；未授予权限的 `file://` 场景仍标记 `PARTIAL`，未做操作系统级读取，有界面工具环境无法读取系统剪贴板。因此 A11 记 `PARTIAL`。
- **A12 离线及隐私：PASS。** E2E 在断网 `file://` 下打开两个入口并生成拼音/五笔结果；请求仅主文档；本地/会话存储、Cookie、IndexedDB、Cache 为空或未创建；Service Worker 访问被拒绝（`SecurityError`）；`navigator.onLine=false`；预设与步进器清空结果且不写入存储。独立 HTTP 服务测试覆盖白名单、路径穿越与端口占用。证据为 `tests/e2e/a12-offline.spec.ts`、`serve-dist.spec.ts` 与产物检查。
- **A13 安全构建：PASS。** `pnpm check:artifact` 89 项通过、0 失败、1 warning；13 条源码负面规则与 9 条最终 HTML 调试标识规则全部 0 命中；生产产物无测试 RNG 注入、调试入口、HMR 客户端、source map 或本机路径；CSP 正向在 `file://`/HTTP 均执行，未授权内联 script、`eval`、`new Function`、静态事件/style 属性、`javascript:` URL 与外部 fetch/脚本/图片/iframe 均被阻止；最终 HTML 中仅存在 Vue 运行时通用字面量提示（`info-html-sink: 7`、`info-style-mutation: 7`），不构成失败。静态外链解析局限与未点击验证见第八节。
- **A14 可用性：PASS（限已测试环境）。** 本机真实 Chrome/Edge 在 320×568、390×844、768×1024、1024×768、1280×800、1440×900 六个视口下完成布局、触控目标尺寸、长密码/长提示换行与占位符固定尺寸检查；桌面双栏/空状态、移动单列/无空结果卡、说明区 Tab 与 `<details>` 折叠、生成后移动端滚动（含 reduced-motion 与断点动态切换）均通过；键盘 Tab 顺序、Enter/Space、焦点可见、Esc、无焦点陷阱、ARIA 状态同步及说明 Tab 的方向键/Home/End 切换通过。未验证项（真实触屏手势、Firefox/Safari、真实移动设备、屏幕阅读器、外部链接实际点击）只作为限制记录，不扩大为本项通过范围。
- **A15 交付与可复现：PASS（以最终 HEAD 门禁为准）。** 当前证据：22 个测试文件 329 项单测、完整本地 E2E 98 项、`check:artifact` 89 项/0 失败/1 warning、产物哈希 `b43a9ff9…`；最终 `pnpm verify:release` 在包含本报告的 HEAD 干净工作树上执行，候选报告绑定该 HEAD 且 `sourceClean=true`；CI 每次在全新 Ubuntu runner 上构建唯一产物，E2E 与 Pages 部署复用同一 artifact；`verify-built-artifact` 与 `verify-deploy` 脚本及本地冒烟已就绪；CI 已实际成功（run `49739219305`），Deploy 已实际发布同一产物到 Pages（run `49739493586`），部署后核验脚本的桌面空状态断言已修复并在本地对线上站点复核通过，待推送复验。

## 七、负面断言、静态扫描范围、检索式与命中数

### 7.1 源码负面扫描（`reports/artifact-check.json`）

- 扫描范围：`src/` 下 17 个文件（`App.vue`、`ConfigPanel.vue`、`InfoContent.vue`、`InfoSection.vue`、`ResultPanel.vue`、`usePassphrase.ts`、`useMediaQuery.ts`、`useResultAutoScroll.ts`、`infoCategories.ts`、`config.ts`、`constants.ts`、`generator.ts`、`random.ts`、`types.ts`、`wordlists.ts`、`main.ts`、`clipboard.ts`）。
- 明确跳过：`src/assets/main.css`（由产物结构检查覆盖）与 `src/env.d.ts`（纯类型声明，无运行时逻辑）。
- 扫描口径：脚本规则在 JS/TS 与 Vue `<script>` 中执行；模板规则与脚本规则同时扫描 Vue `<template>`；注释区间内的命中被忽略；字符串/模板字符串内容仍参与扫描（fail-closed）。来源为 `scan.source.notes`。
- 13 条规则及实际命中数（正则按 JSON 解码后的 `pattern` 记录；所有规则 `hits=0`）：
  - `no-math-random`（script）：`\bMath\s*\.\s*random\b`，0 命中。
  - `no-web-storage`（script）：`\b(?:localStorage|sessionStorage|indexedDB)\b`，0 命中。
  - `no-network-api`（script）：`\b(?:fetch\s*\(|XMLHttpRequest\b|WebSocket\b|EventSource\b|sendBeacon\b)`，0 命中。
  - `no-dynamic-eval`（script）：`\b(?:eval\s*\(|new\s+Function\b)`，0 命中。
  - `no-html-sink`（script）：`\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b`，0 命中。
  - `no-clipboard-read`（script）：`\bnavigator\s*\.\s*clipboard\s*\.\s*read(?:Text)?\b`，0 命中。
  - `no-exec-command`（script）：`\bdocument\s*\.\s*execCommand\b`，0 命中。
  - `no-document-cookie`（script）：`\bdocument\s*\.\s*cookie\b`，0 命中。
  - `no-runtime-style`（script）：`(?:\.style\b|setAttribute\s*\(\s*['\"]style['\"])`，0 命中。
  - `no-v-html`（template）：`\bv-html\b`，0 命中。
  - `no-v-show`（template）：`\bv-show\b`，0 命中。
  - `no-style-binding`（template）：`(?:^|[^A-Za-z0-9_-])(?::style|v-bind:style)\s*=`，0 命中。
  - `no-style-attr`（template）：`(?:^|[\s<])style\s*=`，0 命中。
- 汇总字段 `scan.source.totalHits=0`。这些是静态文本匹配，不代表对所有动态运行路径的证明；其通过需与单元测试、组件测试、CSP 夹具和 E2E 一起理解。

### 7.2 最终 HTML 调试/测试标识扫描

`scan.htmlDebug` 的 9 条规则均 `count=0`、`ok=true`：

- `debug-test-marker`：`__TEST__|__DEV_HOOK__`，0。
- `debug-fixture-path`：测试/夹具路径模式，0。
- `debug-test-rng`：测试 RNG 模块名模式，0。
- `debug-vite-client`：`vite/client` 或 `@vite/env`，0。
- `debug-hmr`：`import.meta.hot`、`__vite__`、`import.meta.env`，0。
- `debug-source-map`：`sourceMappingURL=`，0。
- `debug-local-absolute-path`：盘符/用户目录绝对路径，0。
- `debug-localhost`：`localhost`/`127.0.0.1`，0。
- `debug-workspace-path`：项目根或用户目录字面量，0。

### 7.3 最终 HTML 运行时通用字面量提示

`scan.htmlRuntimeInfo` 是对最终 HTML 的通用字面量计数，仅作定位提示，不单独判定失败：

- `info-math-random`：0。
- `info-storage`：0。
- `info-network-api`：0。
- `info-dynamic-eval`：0。
- `info-html-sink`：7。
- `info-style-mutation`：7。

最终 `pnpm check:artifact` 因此给出 1 条 warning（`html-runtime-literals`），提示这些通常来自 Vue 运行时，需结合源码扫描与 CSP 人工确认；本报告如实保留该 warning，不写成“全部零命中”。

### 7.4 外链静态解析的局限

- `reports/artifact-check.json` 的 `externalLinks` 为空数组，`external-links:about-only` 通过；但这**不能**读作“产物没有外链”。最终 HTML 是客户端渲染的 Vue SPA，关于区 `<a>` 锚点位于内嵌脚本字符串中，parse5 静态解析无法把它们识别为运行时链接。
- 真实外链由组件测试 `tests/component/InfoSection.spec.ts` 验证：恰好 4 个链接，分别指向 `cfbao/chinese-diceware` 仓库、固定 commit、CC BY 4.0 与 GPL-3.0 说明；均位于“关于及署名”区，`target="_blank"`、`rel="noopener noreferrer"`，并带有“以下链接将在新窗口打开外部网站”的提示。
- 浏览器 E2E 没有实际点击外链；本报告不宣称已完成外链点击或新窗口行为的浏览器级验证。

### 7.5 补充源码检索与未实现项核对

- 在 `src/` 中检索 `serviceWorker|\bcaches\b|console\.`：0 命中，支持“不注册 Service Worker、不使用 Cache API、无秘密控制台日志”的源码层断言；浏览器级存储/Service Worker 结果由 A12 E2E 提供。
- 在 `package.json`、`pnpm-lock.yaml`、`scripts/`、`tests/scripts/` 与 `.github/workflows/` 中检索 `gh-pages`：除明确断言其不存在的测试用例外，无依赖、命令或部署分支用法；旧部署方案仅存在于已标注为历史记录的 `Chinese_Diceware_JS_执行方案.md`。`git remote -v` 显示 `origin` 指向 `github.com:e-cloud/chinese-diceware.git`，`git branch -a` 只有 `main`，不存在发布分支。
- 在 `.github/workflows/` 检索官方 Pages 动作：`actions/upload-pages-artifact` 与 `actions/deploy-pages` 各 1 处，均固定 40 位提交；部署作业不执行 `pnpm build`，只下载 CI artifact、校验绑定后发布。`tests/scripts/deploy-workflows.test.mjs` 以契约测试固化“只构建一次、同 artifact 验收与部署、部署仅限 main 成功 CI”等约束。
- 上述负面断言均有明确检索范围；未把“在某个文件中没搜到”扩展成对整个运行环境的绝对保证。

## 八、已知限制与未验证项

- **BFCache 与真实可见性切换**：浏览器 E2E 未实际发生 BFCache，headless 下未触发真实 `visibilitychange` 到 `hidden`，仍为 `UNVERIFIED`，由控制器单元测试覆盖合成路径；另有真实有界面 Chrome 原始 CDP 标签切换手工验证通过（不纳入 CI）。
- **剪贴板验证范围**：HTTP 与授权上下文的 `file://` 无头 Chrome/Edge 测试通过浏览器 Clipboard API 的 `readText()` 比对隐藏态复制内容，不是操作系统级读取；未授予权限的 `file://` 场景与有界面环境只验证状态与提示（有界面工具环境的系统剪贴板不可读）；未覆盖剪贴板历史或云同步。
- **线上部署状态**：CI 与 Deploy 已实际运行；Deploy 的发布步骤成功，线上 HTML 哈希与候选一致，但首次 Deploy 最终在部署后只读核验步骤失败（脚本仍断言桌面端不保留空结果标题）。修复后的脚本已在本地对线上站点通过，GitHub 上的 Deploy 复验需在修复提交推送后进行；当前线上 Service Worker 状态为无控制器、无注册。
- **浏览器/设备覆盖**：未在 Firefox、Safari、真实移动设备或屏幕阅读器上测试；未模拟真实触屏手势；未在真实 Android/iOS 上验证文件打开方式、移动端剪贴板权限或后台节流。
- **响应式与说明区验证范围**：桌面双栏、移动单列、三类说明 Tab/原生 `<details>` 折叠、生成后滚动与 `prefers-reduced-motion` 只在 Windows 本机 Chrome/Edge 中通过 Playwright 验证，未在真实手机、平板、Firefox、Safari 或屏幕阅读器上验证；reduced-motion 由浏览器媒体查询模拟触发，未验证操作系统级设置切换。截图由无头 Chrome 生成，仅用于审阅视觉结果，不替代上述设备覆盖。
- **外链点击**：E2E 未实际点击关于区外链；只由组件测试验证地址、`target`、`rel` 与提示文案。
- **部署与同源**：实际部署后，同一主机其他项目与本项目共享 Origin，路径不是安全边界；部署后的脚本会只读记录 Service Worker 控制器与注册状态，不注销或修改注册。对线上站点的本地复核记录到 `controller=null`、`registrations=[]`，仅代表该次浏览器上下文中的状态。
- **内存残留**：JavaScript 字符串、浏览器进程内存、交换文件、崩溃转储与屏幕截图不能保证被清除；清除仅移除应用引用。
- **无独立安全审计**：项目未经过第三方安全审计；`THIRD_PARTY_NOTICES.md` 也明确其不是独立著作权/法律审计。不得宣称“绝对安全”“完全安全”或“不可破解”。
- **静态扫描边界**：源码规则是文本匹配，注释被忽略、字符串会被扫描；最终 HTML 的通用运行时字面量出现 7 次 `innerHTML`/`outerHTML`/`insertAdjacentHTML` 与 7 次 `.style` 字样，被记录为 warning。外链静态解析为空不代表无外链（见 7.4）。
- **浏览器启用环境**：`pnpm dev`、`vite preview` 不能替代最终单文件 CSP/离线验收；只有 `file://` 与 `127.0.0.1:4173` 的最终 `dist/` 被用于验收。
- **未测的系统级因素**：已安装的恶意浏览器扩展、键盘记录器、输入法、屏幕录制、共享剪贴板或云同步工具、其他同源项目的行为，不在本工具保证范围内。

## 九、决策记录

- **D-07 本地 Git**：按用户已确认的方向，S1 在本地 `git init -b main`，只做本地提交；不代用户创建远端、推送或部署。后续由用户创建远端并推送，D-12 与本次修复记录实际部署/复验状态。
- **D-08 MIT**：本项目自有代码采用 MIT；词表仍为 CC BY 4.0；不复制上游 GPL-3.0 程序代码，只在 `data/upstream/` 归档上游 LICENSE/README 用于来源审查；Vue 与 Tailwind 的 MIT 许可文本随 HTML 内嵌。证据为根目录 `LICENSE`、`THIRD_PARTY_NOTICES.md` 与产物许可检查。
- **D-09 仅现代浏览器**：构建目标 `es2022`，不提供旧 Android/Tailwind 3.4 路径；本机只实测 Chrome/Edge，其他现代引擎未实测，按限制登记。
- **D-10 校验策略拆分**：构建期执行完整字节、唯一性、前缀码等严格校验；运行时只做必要结构检查，失败即关闭。本地静态服务 `pnpm serve:dist`（`scripts/serve-dist.mjs`）固定绑定 `127.0.0.1:4173`，仅服务 `dist/` 四个白名单文件，端口被占用即失败，不提供改端口参数。
- **TypeScript 6.0.3 与解析器版本**：`package.json` 精确锁定 TypeScript `6.0.3`；`parse5` 实际为 `8.1.1`（不是 `8.1.11`），以 `package.json` 与 `reports/release-candidate.json` 的 `toolVersions` 为准。
- **`dist/` 与 `reports/` 不提交**：`.gitignore` 将 `dist/`、`reports/`、`.build/`、`test-results/`、`playwright-report/` 等排除；可提交结论写入本报告，原始候选与日志保留本地。这样避免把本地产物伪装成源码，也避免构建/报告回写制造脏工作区。
- **保留上游异常词条“阿Ｑ”**：`pinyin8k` 第 93 行为 `aqiu` 与“阿Ｑ”，其中 `Ｑ` 为 U+FF31；`data/provenance.json`、`reports/wordlist-verification.json` 与 `tests/unit/wordlists.test.ts` 均记录/断言该条目，不替换为 ASCII `Q`，不修改原始词表。
- **仅写剪贴板、单飞复制**：剪贴板服务只调用一次 `writeText`，不读取、不清空、不重试、不加换行；复制在途时禁用再次复制，失败时降级为手动复制，不自动揭示。
- **结果默认遮蔽且任一可见即完整暴露**：密码与提示分别控制，但界面明确提示任一部分可见即等于完整秘密已暴露，不显示“另一部分仍受保护”的误导性文案。
- **发布门禁采用更强包装**：实际 `verify:release` 不是简单执行 `verify:fast && test:e2e`，而是先强制干净工作区、再执行 `verify:fast`、验证候选报告与当前 HEAD/磁盘一致、在候选不重建的情况下执行 E2E、最后再次检查候选与工作区并运行 `check:artifact`。
- **静态外链扫描范围限制被接受并登记**：不把 `externalLinks=[]` 当作无外链证明，由组件测试补足链接属性验证，并在限制中登记未在 E2E 实际点击。
- **D-11 OnePass V1 视觉规范**：UI 采用 OnePass V1 的浅色产品家族配色、渐变背景、卡片、按钮、徽标、提示与结果面板规范，保留 Chinese Diceware 自身信息结构、全部功能/交互逻辑、密码学设计与 44px 触控目标；不照搬 OnePass 的布局或版本管理机制。
- **D-12 GitHub Actions 原生 Pages 部署**：撤销 `gh-pages` 工具与发布分支，改用 GitHub Actions + GitHub Pages 官方 artifact 工作流；CI 只构建一次，E2E 与 Deploy 复用同一 artifact；不在部署阶段重建产物，不新增 PWA、Service Worker、后端或额外运行时依赖；远端创建、推送与 Pages 仓库设置由维护者完成。
- **D-13 响应式布局与说明区**：以 1024px 为断点，桌面采用参数/结果 1:1 双栏（最大宽 1120px）与三类说明 Tab，移动采用单列、生成成功后一次结果滚动与原生 `<details>` 折叠；空结果卡只在桌面渲染；说明内容合并为 `InfoContent.vue`/`infoCategories.ts` 共用；滚动判定使用 `useMediaQuery`/`useResultAutoScroll`，结果顶部已在视口约 35% 安全区内时跳过重复滚动，并尊重 `prefers-reduced-motion`；布局与说明状态只保存在内存，不新增持久化、依赖或核心逻辑改动。

## 十、计划偏离与未实现项

- **部署方案变更**：用户后续明确撤销 `gh-pages` 工具与发布分支，改用 GitHub Actions + GitHub Pages 原生 artifact 工作流；旧执行方案中的部署实现（`scripts/deploy.mjs`、`pnpm deploy`、发布分支等）不再实现，旧依赖已移除。旧执行方案保留为历史记录，并在顶部标注部署方案已被取代。
- **提交规划合并/增补**：S2 的 C3/C4 合并为 `7f0716a`；S4 额外增加 CSP 哈希引号修复 `af70be0`、发布门禁 `1da5ae8` 与 Vitest 收集隔离修复 `22fcde9`；本次改造增加 `084a910`、`ceddbd7`、`d1c6338` 及文档提交。计划 C8 的 `THIRD_PARTY_NOTICES.md` 实际在 C5（`6db88b2`）已写入。
- **`verify:release` 额外包装**：本地仍保留干净树、候选绑定、E2E 不重建与最终 `check:artifact` 的严格门禁及 8 项报告校验单测；GitHub Actions 不重复执行该本地包装，而由 CI 唯一构建 artifact、Deploy 下载同一 artifact 并校验绑定来落实 Build Once / Test Same Artifact / Deploy Same Artifact。
- **静态外链扫描局限**：`check-artifact` 的 `external-links:about-only` 通过，但 `externalLinks` 为空，原因是客户端渲染锚点在脚本字符串中；实际链接验证依赖组件测试，浏览器未点击验证。
- **实际部署与核验修正**：用户已创建远端并推送，CI run `49739219305` 成功，Deploy run `49739493586` 发布成功（线上 HTML 哈希与候选一致）；该运行在部署后的 `verify-deploy` 步骤失败，原因是脚本在“清除”后等待桌面端结果标题卸载，而响应式桌面端保留空状态占位。已将脚本修正为检查秘密节点清空与空状态可见，并在本地对线上 URL 复核通过；同时把 Actions 升级到使用 Node 24 运行时的当前主版本（`setup-node@v7.2.0`、`checkout@v7.0.1`、`pnpm/action-setup@v6.1.1`）。GitHub 上的 Deploy 复验以修复提交推送后的运行结果为准。
- **响应式需求追加**：用户后续提出的桌面双栏/移动单列、分类说明区、移动端生成后滚动与说明折叠不在原计划内，提交 `1160030` 实现；未修改密码算法、词表、默认参数、剪贴板/TTL、安全策略或 CI/部署配置，新增组件/组合式函数与测试随该提交加入。
- **已知非阻塞限制**：BFCache 完整自动化验证、移动端全量真机、Firefox/Safari 兼容矩阵与 Vue 运行时通用字面量 warning 继续如实登记，不再作为发行阻塞条件。

## 十一、最终门禁与复现说明

- 本地复现：所有源码、测试、文档与固定数据先提交，确保 `git status --porcelain --untracked-files=all` 为空；按锁文件安装依赖（`pnpm install --frozen-lockfile`），然后执行 `pnpm verify:release`。该命令会重新构建候选，因此候选报告绑定执行时的 HEAD；开发期可用 `pnpm build`、`pnpm test:e2e`、`pnpm check:artifact` 分步验证，提交变化后须先重建候选。
- GitHub Actions 复现：`push`/`pull_request` 到 `main` 触发 CI；`check` 运行静态检查与单测，`build` 只构建一次并上传 `dist/` 与候选报告，`e2e` 下载同一 artifact 运行 Playwright（CI 只用 Chrome）。`main` 分支 CI 成功后由 `workflow_run` 触发 Deploy；Deploy 下载同一 artifact 校验绑定后使用官方 Pages 动作发布并运行 `verify-deploy.mjs`。
- 历史干净克隆证据见 5.5；本次改造后的可复现性由 CI 全新 runner 构建与同一 artifact 复用验证。被忽略的 `reports/`、`dist/`、`.build/` 不提交；本报告定稿后，最终门禁在包含本报告的 HEAD 上执行，最终绑定以本地候选报告与运行日志为准。
- 本报告不写伪时间戳或本机构建路径；时间、版本与证据路径均来自本地实际记录。

## 十二、部署授权与当前状态

- **状态：已创建远端、已推送并实际部署。** `origin` 为 `git@github.com:e-cloud/chinese-diceware.git`，Pages 通过 GitHub Actions 发布，线上地址为 <https://e-cloud.github.io/chinese-diceware/>；没有 `gh-pages` 分支。CI run `49739219305`（`cce6098`）成功；Deploy run `49739493586` 的发布步骤成功，线上 HTML `1,095,088` 字节、SHA-256 `b43a9ff9573d0146d3aace4f14e509a5288a0a5eaa4ab46deeacd5a336a599bc` 与候选一致。
- **首次 Deploy 失败原因与修复**：失败发生在部署后的 `verify-deploy.mjs` 步骤，不是 Pages 发布；脚本仍等待桌面端“生成结果”标题 `detached`，而桌面双栏清除后保留空状态占位及标题，导致超时。脚本已改为等待密码/记忆提示节点清空，并断言桌面空状态“尚未生成密码短语”可见；在本地对线上 URL 复核通过（HTTP 哈希、基本功能、CSP、仅 1 个主文档请求、零页面错误、Service Worker 只读状态）。修复提交推送后需由 GitHub Deploy 重新运行并确认结果。
- **Actions 运行时升级**：`actions/setup-node` 从 v4.4.0 升到 v7.2.0（Node 24 运行时），CI 的 `actions/checkout` 从 v4.4.0 升到 v7.0.1，`pnpm/action-setup` 从 v4.4.0 升到 v6.1.1；项目仍按 `.nvmrc` 使用 Node.js `26.15.0`。这消除了 GitHub 对 `setup-node@v4.4.0` 仍以 Node 20 为运行时目标的弃用警告。
- **同源边界**：GitHub Pages 上同一主机下的项目共享 Origin，路径隔离不能替代 Origin 隔离；部署后校验只读记录 `navigator.serviceWorker` 控制器与注册，不修改注册。高安全用途优先使用经过哈希核验的离线单文件。
