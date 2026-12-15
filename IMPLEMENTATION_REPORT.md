# 实现报告（IMPLEMENTATION_REPORT）

- 项目：`chinese-diceware`（中文 Diceware 单文件离线口令生成器）。
- 文档快照：2026-12-16；验证证据来自 2026-12-15 至 2026-12-16 的本地日志。
- 结论：本地 S1–S4 的交付实现、构建、真实浏览器验证与文档已就位；S5（gh-pages 部署与线上验证）未开始，**未部署**。本报告编写期间没有重新运行测试或构建，验证数字来自已有日志与报告。

## 一、交付快照与结论

- 代码基线阶段最近一次完整 `pnpm verify:release` 在提交 `e177d6f7fcc1407aa7a562e20e7fcb8e8d7aef22` 上通过：工作区干净、候选绑定通过、19 个测试文件 307 项单测通过、82 项 E2E 通过、`check:artifact` 89 项通过。
- 该提交随后经 amend 成为 `1da5ae87bc2e8ce66a9f9d9e70506f369294b219`（报告定稿阶段的 HEAD）。`git reflog` 与 `git diff e177d6f 1da5ae8` 显示，差异仅在 `scripts/verify-release.mjs`：Windows 下把 `pnpm.cmd` 从 `shell` 选项改为通过 `cmd.exe /d /s /c` 显式启动；构建产物未变，相关测试保留。
- 报告定稿时 `reports/release-candidate.json` 曾绑定 `e177d6f7fcc1407aa7a562e20e7fcb8e8d7aef22`；随后在提交 `22fcde911c0ae71b36e299fe336cd21294741e2c`（仅修改 `vite.config.ts`，让 Vitest 排除 `.build/clean-clone-*` 等本地目录）上重新运行完整 `pnpm verify:release` 已通过，退出码 0，19 个测试文件 307 项单测、82 项 E2E、`check:artifact` 89 项（0 失败、1 warning）；最终候选报告绑定 `22fcde9`、`result=PASS`、`sourceClean=true`、HTML SHA-256 仍为 `23a7d660a4004d4bb206c2d197fc52396319c848c3a5ea7f917151b851f0920c`，证据为 `.build/verify-release-final.log`。
- 两次全新克隆复核在提交 `1da5ae87bc2e8ce66a9f9d9e70506f369294b219` 上完成，均 `result=PASS`、`sourceClean=true`，四个关键哈希与主工作区完全一致；详见第五节。
- 本报告在最终文档更新提交前定稿；本次文档更新是最后一个文件改动，提交后仍需在最终 HEAD 再运行一次完整 `pnpm verify:release` 以刷新绑定（本报告不预填该次结果，最终绑定以本地 `reports/release-candidate.json` 为准）。`22fcde9` 的最终门禁已通过，结果见第五节。
- 未创建 Git 远端、未推送、未部署；没有 `gh-pages` 分支，也没有部署或线上验证脚本。Q1 未确认。

## 二、版本与环境

- 工作环境：Windows 10；Node.js `26.15.0`；pnpm `11.24.0`。
- 构建与框架：Vite `8.4.3`；Vue `3.5.47`；TypeScript `6.0.3`；Tailwind CSS `4.3.5`；`vite-plugin-singlefile` `2.3.4`；`parse5` `8.1.1`（以 `package.json` 与锁文件为准）。
- 测试工具：`@playwright/test` `1.66.0`；Vitest `5.1.2`；`@vue/test-utils` `2.6.0`。
- 锁文件：`pnpm-lock.yaml`，`lockfileVersion=9.0`，`packageManager=pnpm@11.24.0`。
- 浏览器实测：Chrome `159.0.8154.58`、Edge `159.0.4402.55`，均为真实浏览器。
- `package.json` 的 `engines` 要求 Node `^26.15.0`、pnpm `^11.24.0`；构建目标为 `es2022`，仅支持现代浏览器（决策 D-09）。
- `gh-pages` `6.3.0` 出现在 `devDependencies`，但目前没有被任何脚本使用；部署相关实现未开始。

## 三、交付物、哈希与大小

以下为当前主工作区 `dist/` 与锁文件的实际值（单位：字节）：

- `dist/chinese-diceware.html`：`1,086,291` 字节，SHA-256 `23a7d660a4004d4bb206c2d197fc52396319c848c3a5ea7f917151b851f0920c`。
- `dist/index.html`：`1,086,291` 字节，SHA-256 与主 HTML 相同。
- `dist/THIRD_PARTY_NOTICES.md`：`7,228` 字节，SHA-256 `71ca2da50cf84695466831e830dcac0d5f353e9bf55f4e6eb8e4fd102781f0d1`。
- `dist/SHA256SUMS.txt`：`254` 字节，SHA-256 `adf51e6a13ffb76604b78b3a146f39bff60b89ec5ba51582e9cb42375b3396cc`。
- `pnpm-lock.yaml`：SHA-256 `bcdcc0f82da3d80cfe631fab235180fc4b636154a5a85d72153265cd80d12e18`。
- 根目录 `THIRD_PARTY_NOTICES.md` 与 `dist/THIRD_PARTY_NOTICES.md` 字节相同，SHA-256 均为上述 notices 值。

`dist/SHA256SUMS.txt` 的完整内容为以下三行（不包含清单文件自身）：

```text
23a7d660a4004d4bb206c2d197fc52396319c848c3a5ea7f917151b851f0920c  chinese-diceware.html
23a7d660a4004d4bb206c2d197fc52396319c848c3a5ea7f917151b851f0920c  index.html
71ca2da50cf84695466831e830dcac0d5f353e9bf55f4e6eb8e4fd102781f0d1  THIRD_PARTY_NOTICES.md
```

- 同一 HTML 的压缩大小由 Node `zlib` 只读复核：gzip level 9 为 `176,697` 字节，brotli 默认参数为 `129,335` 字节。压缩值与哈希不写入产物，只作为交付体积说明。
- `dist/` 恰好包含上述四个文件；`dist/index.html` 与 `dist/chinese-diceware.html` 字节级相同，可直接复制任一文件离线打开。
- `reports/release-candidate.json` 记录：`schemaVersion=1`、`result=PASS`、`sourceCommit=e177d6f7fcc1407aa7a562e20e7fcb8e8d7aef22`、`sourceClean=true`、`candidateId=e177d6f7fcc1`、`htmlBytes=1086291`、`warnings=[]`，并包含 HTML/notices/清单/lockfile 哈希与 CSP 哈希。
- `reports/artifact-check.json` 记录：`result=PASS`、89 个检查项全部通过、0 个失败、1 个 warning。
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
- 本次对 README 与 IMPLEMENTATION_REPORT 的更新作为最后一个提交；写入时其提交哈希尚不存在，因此不预填。

与计划的差异：

- 计划的 S2 拆为 C3（核心算法）与 C4（状态控制器），实际合并为 `7f0716a`。
- 计划的 C6–C8 之外增加了 CSP 哈希加引号修复 `af70be0` 与发布门禁 `1da5ae8`；计划中的 C8（README、notices、实现报告）实际只新增 README 与 IMPLEMENTATION_REPORT，`THIRD_PARTY_NOTICES.md` 已在 `6db88b2` 提交。
- 完整门禁日志对应的 `e177d6f` 已被 amend 为 `1da5ae8`，因此不能再用当前 `git log` 找到 `e177d6f`；候选报告中的 `sourceCommit` 仍是旧值，直到最终 HEAD 重新构建。

## 五、验证命令、结果与证据

### 5.1 格式、静态检查与类型

- `pnpm format:check`：通过；证据为 `.build/verify-release.log`。
- `pnpm lint`：0 error、12 条 warning。warning 均为 Playwright 风格：7 条 `no-conditional-in-test` 与 5 条 `prefer-to-have-length`（均为非阻塞；数量来自最终日志的实际输出）。
- `pnpm typecheck`：通过；证据为 `.build/verify-release.log`。

### 5.2 单元、脚本与组件测试

- `pnpm test`：19 个测试文件、307 项通过；证据为 `.build/verify-release.log`。
- 19 个文件包括：`tests/unit/random.test.ts`（11）、`config.test.ts`（10）、`constants.test.ts`（2）、`generator.test.ts`（12）、`wordlists.test.ts`（7）、`clipboard.test.ts`（6）、`usePassphrase.test.ts`（31）；`tests/component/App.spec.ts`（8）、`ConfigPanel.spec.ts`（8）、`InfoSection.spec.ts`（4）、`ResultPanel.spec.ts`（12）；`tests/scripts/verify-release.test.mjs`（8）、`check-artifact.test.mjs`（45）、`csp-assemble.test.mjs`（41）、`build-candidate.test.mjs`（9）、`build-wordlists.test.mjs`（9）、`wordlist-validation.test.mjs`（69）、`fetch-wordlists.test.mjs`（7）、`wordlists-real.test.mjs`（8）。
- 其中 8 项 `verify:release` 报告校验单测覆盖：干净报告接受、非干净工作区拒绝、旧提交/错误候选 ID 拒绝、`result`/`schemaVersion` 与对象类型拒绝、两个入口哈希、文件白名单与顶层摘要、非法 SHA-256/HEAD、工作区空白输出判定。
- 证据文件：`.build/verify-release.log` 是最终门禁记录；`.build/unit-final.log` 是更早的 18 文件/299 项记录（发生在 `verify-release` 单测加入之前），不作为本报告最终口径。

### 5.3 真实浏览器端到端测试

- `pnpm test:e2e`：82 项通过（Chrome 41 项 + Edge 41 项），约 37.5 秒；`workers: 1`、`retries: 0`、无跳过、无失败。证据为 `.build/verify-release.log`。
- 运行方式：Playwright 以系统 Chrome/Edge 频道加载最终 `dist/` 单文件；串行执行；`trace`、截图、视频全部关闭。
- A10 时钟：关闭浏览器时钟后推进 299,999 ms 仍可显示/复制，再推进 1 ms 后结果为“结果已到期，已清除”，显示/复制/清除按钮消失。
- A10 BFCache：`pageshow.persisted` 全部为 `false`、`navigation.type=back_forward`、`notRestoredReasons=null`，测试环境未实际进入 BFCache；旧结果未复活，刷新后恢复默认且不自动生成，日志标记 `[E2EUNVERIFIED]`。
- A10 可见性：headless 下 `bringToFront` 前后 `visibilityState` 始终为 `visible`，未触发真实 `visibilitychange`；未用合成事件冒充，日志标记 `[E2EUNVERIFIED]`，控制器单元测试覆盖该路径。
- A11 HTTP：隐藏态复制成功；通过 `navigator.clipboard.readText()` 读取的字符串与随后揭示的完整 ASCII 密码相等；重复复制结果一致；清除调用零剪贴板 API 且系统剪贴板内容保留。
- A11 失败注入：`writeText` 拒绝与 `clipboard` 不存在两种场景均显示失败提示与手动复制指引，复制按钮恢复可用，未提示成功，也未自动揭示密码。
- A11 `file://`：真实复制尝试按成功/拒绝分支断言，本机记录为“已复制”；仅验证状态与文案，未比对系统剪贴板内容，日志标记 `[E2EPARTIAL]`。
- A12：`file://` 两个入口文件字节一致；离线流程通过；请求仅主文档；本地/会话存储、Cookie、IndexedDB、Cache 为空或未创建；Service Worker 访问被拒绝（`SecurityError`）；`navigator.onLine=false`；预设与步进器清空结果且不写入存储。
- A13 正向：`file://` 两个入口与 HTTP 的主文件/根路径均加载正常；meta CSP 与候选报告逐字符一致；生成结果正常；计算样式确认 `min-height=44px`、背景内边距生效；零 CSP 违规、零额外请求。
- A13 负向：未授权内联 script、`eval`、`new Function`、静态事件属性、静态 `style` 属性、`javascript:` URL 均被阻止；`fetch`、外部脚本、图片、iframe 被阻止，独立临时服务器只收到夹具主文档请求；授权脚本与授权样式在夹具中实际生效。
- A14：在 320×568、390×844、1280×800 三个视口下，初始、默认隐藏、最大配置隐藏、长密码揭示、记忆提示展开均无横向滚动；全部可见按钮不小于 44×44 px；隐藏占位符固定 12 个圆点，不同长度下尺寸一致；最大五笔配置的 66 字符密码在窄视口换行；12 条记忆提示与低熵提示不溢出。
- A14 键盘/ARIA：Tab 顺序、Enter/Space 激活、焦点指示可见、Esc 不清除、`aria-expanded`/`aria-pressed`/禁用态同步；记忆提示收起后可 Tab 越过信息区到达 body 并回到首个按钮（无陷阱）。
- 独立 HTTP 服务测试：白名单 GET/HEAD 返回原文与安全头；查询串不改变白名单匹配；路径编码、目录列表、源码/构建目录、路径穿越被拒绝；非 GET/HEAD 返回 405；端口被占用时明确失败且不复用已有进程。

### 5.4 发布门禁

- 代码基线阶段完整记录：`.build/verify-release.log` 显示在 `e177d6f7fcc1407aa7a562e20e7fcb8e8d7aef22` 上开始且工作区干净；`verify:fast` 通过（19 文件 307 项单测、候选构建成功）；候选绑定通过（`sourceClean=true`、HTML SHA-256 一致）；E2E 使用现有候选（不重建）通过 82 项；`check:artifact` 通过；最后再次确认 E2E 未改变候选报告与 dist 哈希。
- 最终门禁：在提交 `22fcde911c0ae71b36e299fe336cd21294741e2c` 上运行 `pnpm verify:release` 退出码 0；HEAD 干净，候选报告 `sourceCommit=22fcde9`、`sourceClean=true`，HTML SHA-256 为 `23a7d660a4004d4bb206c2d197fc52396319c848c3a5ea7f917151b851f0920c`、字节数 `1,086,291`；19 个测试文件 307 项单测、82 项 E2E、`check:artifact` 89 项、0 失败、1 warning。日志为 `.build/verify-release-final.log`。
- 发布的严格前提由脚本实现：开始时 `git status --porcelain --untracked-files=all` 必须为空；`verify:fast` 后与 E2E 后再次检查；候选报告必须满足 schema、`result=PASS`、`sourceClean=true`、`sourceCommit=当前 HEAD`、`candidateId=HEAD 前 12 位`、四个文件白名单与摘要一致；`dist/chinese-diceware.html` 实际哈希必须等于报告。
- **时点说明**：`e177d6f` 与 `1da5ae8` 的记录用于说明代码基线阶段；最终代码提交 `22fcde9` 的门禁通过记录见上。本次文档更新提交之后还会在最终 HEAD 再运行一次门禁；该次结果不写入本报告，以本地候选报告与运行日志为准。

### 5.5 两次全新克隆复核

- 在 `.build/clean-clone-1` 与 `.build/clean-clone-2` 中分别执行：`git clone --no-hardlinks`、`pnpm install --frozen-lockfile --offline`、`pnpm build`。
- 两次结果均 `PASS`、`sourceClean=true`、`sourceCommit=1da5ae87bc2e8ce66a9f9d9e70506f369294b219`、`candidateId=1da5ae87bc2e`。
- 两次的 `dist/chinese-diceware.html`、`dist/index.html`、`dist/THIRD_PARTY_NOTICES.md`、`dist/SHA256SUMS.txt` 与 `pnpm-lock.yaml` 的哈希均与主工作区一致；完整哈希见第三节。
- 证据文件：`.build/clean-clone-1/reports/release-candidate.json`、`.build/clean-clone-2/reports/release-candidate.json`、各自 `reports/build-status.json` 与 `dist/SHA256SUMS.txt`。

### 5.6 未执行的命令

- 文档编写子代理在撰写本报告时未运行 `pnpm test`、`pnpm test:e2e`、`pnpm build`、`pnpm verify:*`、安装或部署命令，只做了只读文件和 Git 检查、Prettier 只读检查，以及 Node `zlib`/SHA-256 只读复核；主代理随后执行了 `22fcde9` 的完整发布门禁（见 5.4）。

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
- **A10 生命周期：PARTIAL。** 双时钟边界、墙钟回拨、单调钟暂停/倒退、定时器提前/延后、旧定时器、`visibilitychange`、`pagehide`、`pageshow`（含 BFCache 恢复路径）均由 31 项控制器单测覆盖；E2E 验证 299,999/300,000 ms 边界与导航/刷新不复活旧结果。但浏览器级 BFCache 未实际发生、真实 `visibilitychange` 未触发，两项在 E2E 中明确记为 `UNVERIFIED`。因此 A10 整体记 `PARTIAL`。
- **A11 复制：PARTIAL。** 单元测试覆盖精确写入一次、单飞禁用、Promise 未兑现/拒绝/永不结算、清除/到期/新生成交叉、不自动揭示、失败降级；组件测试覆盖复制禁用与不触碰剪贴板；E2E 在 HTTP 下通过浏览器 Clipboard API 比对隐藏态复制的完整密码，并验证失败注入与清除不清空剪贴板。`file://` 仅验证成功/拒绝状态与文案，未比对系统剪贴板内容；HTTP 比对也通过 `navigator.clipboard.readText()`，不是操作系统级读取。因此 A11 记 `PARTIAL`。
- **A12 离线及隐私：PASS。** E2E 在断网 `file://` 下打开两个入口并生成拼音/五笔结果；请求仅主文档；本地/会话存储、Cookie、IndexedDB、Cache 为空或未创建；Service Worker 访问被拒绝（`SecurityError`）；`navigator.onLine=false`；预设与步进器清空结果且不写入存储。独立 HTTP 服务测试覆盖白名单、路径穿越与端口占用。证据为 `tests/e2e/a12-offline.spec.ts`、`serve-dist.spec.ts` 与产物检查。
- **A13 安全构建：PASS。** `pnpm check:artifact` 89 项通过、0 失败、1 warning；13 条源码负面规则与 9 条最终 HTML 调试标识规则全部 0 命中；生产产物无测试 RNG 注入、调试入口、HMR 客户端、source map 或本机路径；CSP 正向在 `file://`/HTTP 均执行，未授权内联 script、`eval`、`new Function`、静态事件/style 属性、`javascript:` URL 与外部 fetch/脚本/图片/iframe 均被阻止；最终 HTML 中仅存在 Vue 运行时通用字面量提示（`info-html-sink: 7`、`info-style-mutation: 7`），不构成失败。静态外链解析局限与未点击验证见第八节。
- **A14 可用性：PASS（限已测试环境）。** 本机真实 Chrome/Edge 在 320×568、390×844、1280×800 下完成布局、触控目标尺寸、长密码/长提示换行与占位符固定尺寸检查；键盘 Tab 顺序、Enter/Space、焦点可见、Esc、无焦点陷阱、ARIA 状态同步均通过。未验证项（真实触屏手势、Firefox/Safari、真实移动设备、屏幕阅读器、外部链接实际点击）只作为限制记录，不扩大为本项通过范围。
- **A15 交付与可复现：PASS（截至 `22fcde9` 最终门禁；文档提交后的复跑另见说明）。** 已有证据：完整 `verify:release` 在 `e177d6f` 通过；最终 `verify:release` 在 `22fcde9` 通过（HEAD 干净、候选绑定、19 文件 307 项单测、82 项 E2E、`check:artifact` 89 项/0 失败/1 warning，日志 `.build/verify-release-final.log`）；两次 clean clone 在 `1da5ae8` 重建 PASS 且四个哈希一致；候选报告的 HTML 哈希与 `dist/` 一致；清单/报告/许可/来源已交叉核对。本次文档更新提交后将在最终 HEAD 再复跑一次门禁，其绑定以本地 `reports/release-candidate.json` 为准；本报告不预填该次结果。

## 七、负面断言、静态扫描范围、检索式与命中数

### 7.1 源码负面扫描（`reports/artifact-check.json`）

- 扫描范围：`src/` 下 13 个文件（`App.vue`、`ConfigPanel.vue`、`InfoSection.vue`、`ResultPanel.vue`、`usePassphrase.ts`、`config.ts`、`constants.ts`、`generator.ts`、`random.ts`、`types.ts`、`wordlists.ts`、`main.ts`、`clipboard.ts`）。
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
- 在 `package.json` 与整个 `scripts/` 目录检索 `deploy|verify:deploy|gh-pages`：唯一命中为 `package.json` 第 47 行的依赖版本 `"gh-pages": "6.3.0"`；没有部署脚本或脚本入口。`git remote -v` 为空，`git branch -a` 只有 `main`，不存在 `gh-pages` 分支。因此“S5 未开始、未部署”有仓库级与 Git 级证据。
- 上述负面断言均有明确检索范围；未把“在某个文件中没搜到”扩展成对整个运行环境的绝对保证。

## 八、已知限制与未验证项

- **BFCache 与真实可见性切换**：浏览器 E2E 未实际发生 BFCache，headless 下未触发真实 `visibilitychange` 到 `hidden`；这两条浏览器生命周期路径为 `UNVERIFIED`，仅由控制器单元测试覆盖。
- **`file://` 剪贴板内容**：只验证成功/拒绝状态与文案，未比对系统剪贴板中的实际字符串（`PARTIAL`）。
- **HTTP 剪贴板读取层级**：E2E 通过浏览器 Clipboard API 的 `readText()` 比对，不是操作系统级读取；未覆盖剪贴板历史与跨设备云同步。
- **浏览器/设备覆盖**：未在 Firefox、Safari、真实移动设备或屏幕阅读器上测试；未模拟真实触屏手势；未在真实 Android/iOS 上验证文件打开方式、移动端剪贴板权限或后台节流。
- **外链点击**：E2E 未实际点击关于区外链；只由组件测试验证地址、`target`、`rel` 与提示文案。
- **部署与同源**：未部署，因此没有真实 GitHub Pages Origin、没有实际检查目标 Origin 的 Service Worker 注册，也没有线上 HTML 哈希/浏览器冒烟。若未来部署，同主机其他项目与本项目共享 Origin，路径不是安全边界。
- **内存残留**：JavaScript 字符串、浏览器进程内存、交换文件、崩溃转储与屏幕截图不能保证被清除；清除仅移除应用引用。
- **无独立安全审计**：项目未经过第三方安全审计；`THIRD_PARTY_NOTICES.md` 也明确其不是独立著作权/法律审计。不得宣称“绝对安全”“完全安全”或“不可破解”。
- **静态扫描边界**：源码规则是文本匹配，注释被忽略、字符串会被扫描；最终 HTML 的通用运行时字面量出现 7 次 `innerHTML`/`outerHTML`/`insertAdjacentHTML` 与 7 次 `.style` 字样，被记录为 warning。外链静态解析为空不代表无外链（见 7.4）。
- **浏览器启用环境**：`pnpm dev`、`vite preview` 不能替代最终单文件 CSP/离线验收；只有 `file://` 与 `127.0.0.1:4173` 的最终 `dist/` 被用于验收。
- **未测的系统级因素**：已安装的恶意浏览器扩展、键盘记录器、输入法、屏幕录制、共享剪贴板或云同步工具、其他同源项目的行为，不在本工具保证范围内。

## 九、决策记录

- **D-07 本地 Git**：按用户已确认的方向，S1 在本地 `git init -b main`，只做本地提交；不创建远端、不推送、不部署。当前 `git remote -v` 为空、唯一分支为 `main`，与该决策一致。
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

## 十、计划偏离与未实现项

- **S5 未开始**：没有创建远端、没有推送、没有 `gh-pages` 分支；没有实现计划中的 `scripts/deploy.mjs`、`scripts/verify-deploy.mjs` 或 `pnpm deploy`、`pnpm verify:deploy` 入口。当前 `package.json` 无部署脚本，`scripts/` 目录中也没有对应实现。
- **提交规划合并/增补**：S2 的 C3/C4 合并为 `7f0716a`；S4 额外增加 CSP 哈希引号修复 `af70be0` 与发布门禁 `1da5ae8`；文档作为最后一个提交。计划 C8 的 `THIRD_PARTY_NOTICES.md` 实际在 C5（`6db88b2`）已写入，文档提交只新增 README 与实现报告。
- **`verify:release` 额外包装**：计划定义是 `verify:fast && test:e2e`；实现为首个干净树检查、候选绑定、E2E 不重建、候选不可变检查与最终 `check:artifact` 的严格包装，并增加了 8 项报告校验单测；这是有意的加固，但构成了计划偏离。
- **静态外链扫描局限**：`check-artifact` 的 `external-links:about-only` 通过，但 `externalLinks` 为空，原因是客户端渲染锚点在脚本字符串中；实际链接验证依赖组件测试，浏览器未点击验证。
- **最终文档提交后的门禁复跑**：本次文档更新提交之后仍需在最终 HEAD 复跑一次门禁以刷新绑定；`22fcde9` 的最终门禁已通过（见 5.4）。最终绑定信息不会写入本报告，而写入本地被忽略的 `reports/release-candidate.json`。
- **未提供的部署 URL**：Q1 未确认，本文档不写占位地址，也不把 S5 写成已开始或已完成。

## 十一、最终门禁与复现说明

- 复现要求：所有源码、测试、文档与固定数据先提交，确保 `git status --porcelain --untracked-files=all` 为空；依赖按锁文件安装（可复用本机 pnpm store 时用 `pnpm install --frozen-lockfile --offline`）；然后执行 `pnpm verify:release`。该命令会重新构建候选，因此候选报告将绑定执行时的 HEAD。
- 若只做开发期验证：`pnpm build` 生成候选与 `dist/`；`pnpm test:e2e` 只读校验并使用已有候选，不重建；`pnpm check:artifact` 只读检查现有 `dist/` 与报告。任何提交变化后都必须先重新构建，才能让候选重新绑定当前 HEAD。
- 两次干净克隆的复现方式：在两次全新克隆中分别执行 `git clone --no-hardlinks`、`pnpm install --frozen-lockfile --offline`、`pnpm build`，比较 HTML、`THIRD_PARTY_NOTICES.md`、`SHA256SUMS.txt` 与 `pnpm-lock.yaml` 的 SHA-256；结果见 5.5 节，哈希见第三节。
- 本报告不写伪时间戳或本机构建路径；所有时间与版本均来自 `reports/` 与 `.build/` 的实际记录，摘要证据路径均为仓库相对路径。
- 当前本地候选报告、产物检查报告、测试日志、`dist/` 与 `.build/clean-clone-*` 均为被忽略的本地产物，不提交；提交后可复现的关键数字与结论已写入本报告。包含本报告的最终提交之后，仍需在最终 HEAD 重跑完整门禁并以其本地候选报告为准。

## 十二、Q1 部署状态

- **状态：未部署，S5 未开始。** 仓库没有远端、没有推送、没有 Pages 分支，也没有部署脚本；`gh-pages` 仅作为未使用的开发依赖存在。
- **Q1 未确认。** 开始 S5 前需要用户明确确认：仓库地址（`owner/repo`）、可见性、源码分支、Pages 分支与根目录、目标站点 URL、是否已有远端与可用凭据、部署授权人，以及批准发布的 Commit 与 HTML SHA-256。
- 在 Q1 确认前不创建远端、不推送、不执行部署；本报告与 README 均不写占位部署地址，不将部署描述为已完成或即将发生。
- 高安全用途优先使用经过哈希核验的离线单文件。若未来部署到 GitHub Pages，同一主机下的项目共享 Origin，路径隔离不能替代 Origin 隔离；部署前必须在目标 Origin 只读记录现有 Service Worker 注册，并在部署与线上验证中避免重建或修改已批准的候选产物。
