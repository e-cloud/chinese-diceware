# 中文密码短语生成器（Chinese Diceware）

面向中文母语者的本地随机口令生成器。它把拼音/五笔 8k 词表、应用代码与样式内嵌到单个 HTML 文件中，在浏览器内用 Web Crypto 的密码学安全随机源抽取词语、数字和符号。实际密码是 ASCII 编码字符串，不是汉字；界面中的中文词卡只是记忆提示。

当前状态：本地实现与验证已完成；界面已按 OnePass V1 PWA 的浅色视觉规范调整，并支持桌面双栏/Tab 与移动单列/Collapse 的响应式交互；GitHub Actions + GitHub Pages 原生部署已接入并由远端实际发布，线上地址为 <https://e-cloud.github.io/chinese-diceware/>。提交 `cce6098` 的 Deploy 已成功发布产物，但部署后的只读核验步骤失败：`verify-deploy.mjs` 仍等待桌面端“生成结果”标题从 DOM 移除，而响应式桌面端清除后会保留空状态占位。脚本已修正并针对线上站点复核通过，待本次修复提交推送后由 Deploy 重新运行完整核验。详见“持续集成与 GitHub Pages 部署”一节。

## 功能

- 单文件离线运行：构建后得到自包含的 `dist/chinese-diceware.html`；HTML、CSS、JavaScript、两份 8192 条词表、许可文本均内嵌，不依赖外部资源。
- 密码学安全随机源：只使用 `crypto.getRandomValues` 与拒绝采样，不使用 `Math.random`；随机源不可用、连续拒绝次数超限或词表结构异常时失败关闭，不生成结果。
- 两套编码词表：拼音编码与五笔编码，各 8192 条；每个随机词语提供 13 bit 理论随机熵。
- 可配置参数：词语 3–12 个、数字 0–12 个、符号 0–6 个，支持无分隔符、连字符与空格；符号集为 32 个 ASCII 标点。
- 四个预设：均衡、纯词语、增强、128 bit 以上；可查看理论随机熵与预计字符长度；理论熵低于 75 bit 时给出非阻断提醒。
- 结果默认遮蔽：密码与中文记忆提示分别控制显示；任一区域可见都会提示完整秘密已暴露。
- 复制与清除：只写入剪贴板、不读取剪贴板；隐藏状态下也可复制；复制失败时给出明确提示与手动复制指引。
- 生命周期控制：结果自生成起 5 分钟后自动清除；修改参数、刷新或离开页面会移除当前结果；不自动重新生成。
- 严格 CSP 与隐私边界：不主动发起网络请求、不读写持久化存储、不注册 Service Worker、不打印秘密日志；关于区外链仅由用户主动点击打开。
- 可访问性与响应式布局：≥1024px 桌面双栏（左参数、右结果，1:1 顶对齐、最大宽 1120px；未生成时显示空状态；说明区为三类可键盘切换的 Tab），<1024px 单列（不显示空结果卡；生成成功后自动将结果平滑滚入视口；说明区为默认收起的原生 `<details>` 折叠，可多开）。本机 Chrome/Edge 下验证了 320×568、390×844、768×1024、1024×768、1280×800、1440×900 六个视口，以及键盘操作、焦点可见、ARIA 状态同步、触控目标尺寸与长文本换行。
- 产品家族视觉：采用 OnePass V1 的蓝灰主色、浅色渐变背景、卡片、按钮与提示样式规范，保留本工具自身的信息结构。
- 自动化交付：CI 只构建一次产物，浏览器验收与 Pages 部署复用同一 artifact；不使用 `gh-pages` 分支。

## 快速开始

### 环境要求

- Node.js `^26.15.0`（已验证 `26.15.0`）。
- pnpm `^11.24.0`（已验证 `11.24.0`）。
- 现代浏览器。本机实测使用 Chrome `159.0.8154.58` 与 Edge `159.0.4402.55`；不承诺旧浏览器。
- 本地完整端到端测试需要系统已安装 Chrome 与 Edge；Playwright 配置只使用系统浏览器频道，不下载额外浏览器。CI 中只运行 Chrome（GitHub 托管 runner 不保证安装 Edge），由 `CI` 环境变量自动选择项目。
- 当前验证环境为 Windows；构建与运行不依赖 Windows 专有接口，其他平台未做同等验证。

### 安装与构建

```sh
pnpm install --frozen-lockfile
pnpm build
```

- 首次安装依赖通常需要访问 package registry，或使用已有的 pnpm 缓存。
- `pnpm build` 只读取仓库内文件与已安装依赖，不联网、不部署、不运行测试。
- 构建成功时生成恰好四个文件：`dist/chinese-diceware.html`、`dist/index.html`、`dist/THIRD_PARTY_NOTICES.md`、`dist/SHA256SUMS.txt`。
- 不要手工编辑 `dist/`；它由构建脚本生成，失败时不会留下可被误用的新产物。
- `dist/`、`reports/` 与 `.build/` 均被 Git 忽略，仓库不提交它们；克隆后必须本地构建。

### 离线打开

1. 将 `dist/chinese-diceware.html` 复制到任意目录（也可以在 `dist/` 中直接使用）。
2. 用 Chrome 或 Edge 以 `file://` 方式打开该文件。
3. 无需运行服务器或连接网络；应用在浏览器内生成并显示结果。

`dist/index.html` 与 `dist/chinese-diceware.html` 字节完全相同，复制任一文件即可。仓库根目录的 `index.html` 是 Vite 的源入口，不是最终产物，不能代替 `dist/` 中的单文件。

在 `file://` 下，浏览器可能限制剪贴板写入。若复制失败，界面会提示点击“显示”后手动复制；这不会自动显示密码。

### 本地 loopback 备用方式

```sh
pnpm serve:dist
```

然后打开 `http://127.0.0.1:4173/`。该本地静态服务只绑定 `127.0.0.1:4173`，只提供 `dist/` 的四个白名单文件，不提供目录列表、源码或构建目录，端口被占用时直接失败，也不支持修改端口。它仅用于本地访问和浏览器剪贴板权限验证，不是部署入口，也不是安全隔离边界。

## 界面使用

### 参数、范围与预设

- 编码方式：`拼音编码` 或 `五笔编码`。
- 随机词语：默认 `5` 个，允许 `3–12` 个。
- 随机数字：默认 `6` 个，允许 `0–12` 个；可包含前导零。
- 随机符号：默认 `0` 个，允许 `0–6` 个；符号为 32 个 ASCII 标点。
- 词间分隔符：默认 `无`，可选 `连字符`（`-`）或 `空格`；只在词与词之间插入，数字与符号后缀之后不添加。
- 默认配置为：拼音编码、5 个随机词、6 个数字、0 个符号、无分隔符。

四个预设只覆盖词语、数字、符号三个数量，保留当前编码方式与分隔符：

- 均衡：5 个词、6 个数字、0 个符号。
- 纯词语：7 个词、0 个数字、0 个符号。
- 增强：6 个词、6 个数字、0 个符号。
- 128 bit 以上：10 个词、0 个数字、0 个符号（10 个词 = 130 bit 词表熵）。

理论随机熵按“词语数 × 13 bit + 数字数 × log₂(10) + 符号数 × log₂(32)”计算；分隔符不增加熵。默认配置的理论熵约为 84.9 bit。界面按一位小数显示，低于 75 bit 时给出非阻断提醒。预计字符长度来自当前模式词表的实际最小/最大编码长度，不是平均值。

### 生成、显示与提示

- 点击“生成密码短语”生成结果；已有结果时按钮显示为“重新生成”。修改编码方式、数量、分隔符或点击任意预设会清空当前结果，但不会自动重新生成；点击当前已选预设也会清空结果。把编码方式或分隔符重复选中为相同值不视为变更。
- 结果默认遮蔽，密码位置显示固定占位符，不暗示真实长度；字符长度与生成时熵单独显示。
- 点击“显示”显示实际 ASCII 密码；点击“隐藏”恢复遮蔽。点击“展开记忆提示”按原始抽取顺序显示词卡、编码、中文提示、模式标签，以及单独列出的数字与符号后缀。
- 密码与记忆提示分别控制可见性，但**任一部分可见都等于完整秘密已暴露**。界面会同时给出琥珀色警告，提醒注意周围环境与屏幕记录。
- 记忆提示用于记忆辅助，不是密码的另一份等价表示，但**中文记忆提示本身也是秘密**；实际输入的是 ASCII 编码字符串。“拼音编码”不保证等同于自然全拼或输入法结果，请以界面显示的原始拼音编码为准，不要按输入法习惯改写。
- 反复重新生成并挑选“更好记”的结果会改变随机分布，使所选结果不再具有理论熵保证；本工具不设生成次数上限，但请知悉这一点。

### 复制、清除与 5 分钟到期

- “复制”只把当前生成的完整 ASCII 密码写入系统剪贴板，不附加换行，不读取剪贴板，不重试，也不会自动显示密码。隐藏状态下同样可以复制。
- 复制进行中按钮显示“正在复制…”并禁用再次复制；写入完成后显示“已复制”。写入被拒绝或剪贴板不可用时，会显示“复制失败，请点击「显示」后手动复制”，复制按钮恢复可用，密码不会被自动揭示。
- “清除”移除当前结果、隐藏状态与到期计时器，并显示“结果已清除”。它不会读取或清空系统剪贴板；复制和清除都无法撤回已经写入剪贴板的内容。
- 结果从生成时起最多存活 5 分钟（`300000 ms`）。计时同时使用墙钟与单调时钟，取两者剩余时间的较小值；不会因显示、复制或其他操作而续期。墙钟回拨、单调时钟倒退或任一钟达到 5 分钟时，结果按到期处理。在显示、复制、修改配置等操作前也会检查到期。
- 到期后结果自动清除并显示“结果已到期，已清除”，显示、复制、清除按钮随结果一起消失。
- 刷新页面会恢复默认参数并丢失结果；刷新后不会自动生成，也不会恢复旧结果。

### 响应式布局与说明区

- 桌面（视口宽度 ≥1024px）：页面最大宽度 1120px，内容为两个等宽、顶部对齐的列；左列为生成参数，右列为生成结果。未生成时右列显示“尚未生成密码短语”的空状态；生成成功不会自动滚动页面，结果保持默认遮蔽。说明区横跨底部，为“使用与记忆 / 安全说明 / 关于及署名”三个 Tab，默认选中“使用与记忆”，支持点击与左右方向键、Home、End 切换，始终只渲染一个说明面板。
- 移动与平板（<1024px）：只显示单列参数卡和结果卡；没有结果时不渲染空结果卡。点击“生成密码短语”或“重新生成”成功后，如果结果顶部未处于视口顶部附近，会调用一次 `scrollIntoView` 将结果平滑滚入视口（保留 16px 顶部滚动留白）；若结果顶部已位于视口顶部以下且不超过视口高度约 35% 的区域，则跳过重复滚动。系统启用 `prefers-reduced-motion: reduce` 时改为即时滚动。
- 自动滚动只发生在结果生成成功时；生成失败、修改参数、预设、清除、到期、切换说明面板、切换 Tab/Collapse 或跨越 1024px 断点均不会触发滚动，也不会显示密码、延长 5 分钟到期时间或改变结果状态。若视口已无法继续向下滚动，结果只需进入视口即可，不要求其顶部到达固定位置。
- 说明区三类内容共用同一份静态内容：桌面端渲染为单面板 Tab，移动端渲染为三个默认收起的原生 `<details>` 折叠项（点击整行标题展开，可独立展开/收起并允许多开；“关于及署名”的许可全文为嵌套 `<details>`）。折叠/展开状态与当前 Tab 只保存在内存，刷新后恢复默认；说明区无外部资源、无网络请求。
- 跨越 1024px 断点时，已生成的结果和遮蔽状态保留，参数与结果在双栏/单列之间切换，不自动滚动。所有布局下的按钮和折叠标题均保持至少 44×44px 触控目标，长密码与长提示不产生横向滚动。

## 安全模型与明确限制

### 设计边界

- 随机源：生产代码只读取 `globalThis.crypto` 的 `getRandomValues`。词条索引与数字/符号均使用拒绝采样；16 位随机缓冲在 `finally` 中清零。随机源缺失、抛错或拒绝耗尽时失败关闭，不降级到不安全随机源，不返回旧结果。
- 无应用主动网络：源码中没有 `fetch`、`XMLHttpRequest`、`WebSocket`、`EventSource`、`sendBeacon`，没有外部脚本、样式、字体、图片、iframe 或远程模块；CSP 设置 `default-src 'none'`、`connect-src 'none'`，仅允许哈希白名单中的内联脚本与样式。关于区的外链只在用户主动点击时打开新窗口，生成流程不会自动导航或携带秘密。
- 无持久化：不读写 `localStorage`、`sessionStorage`、`indexedDB`、Cookie 或 Cache，不注册 Service Worker。浏览器端测试确认在显式断网的 `file://` 测试上下文中，只出现主文档请求、存储为空或未创建、`navigator.onLine` 为 `false`，Service Worker 访问被拒绝；在 HTTP 本地服务下也没有应用主动发起的额外请求。
- 无秘密日志：生成流程不把密码、词卡或后缀写入控制台、URL、`data-*`、`title`、隐藏输入框或持久化存储。
- 隐藏态不渲染明文：组件测试确认默认遮蔽时，密码、词卡、编码、后缀与提示文本都不存在于 DOM 与属性中；显示或展开后才渲染对应秘密。
- 许可随产物保留：Vue 与 Tailwind CSS 的版权及 MIT 许可文本随单文件 HTML 分发，并汇总到根目录与 `dist/` 中的 `THIRD_PARTY_NOTICES.md`。

### 明确限制

- **界面可见即暴露**：显示密码或展开记忆提示后，秘密会出现在屏幕上，可能被周围人员、屏幕共享、录屏或浏览器扩展看到。本工具无法防止这些观察。
- **剪贴板不可撤回**：复制后秘密进入系统剪贴板。浏览器、操作系统或第三方工具的剪贴板历史、跨设备同步、云剪贴板都可能记录它。清除应用结果、自动到期或关闭页面都不能清除已经写入系统剪贴板的内容。
- **内存不能保证擦除**：清除只移除当前界面与控制器持有的引用；JavaScript 字符串、浏览器进程内存、交换文件、崩溃转储或截图无法保证被彻底擦除。
- **剪贴板验证范围有限**：HTTP 本地服务及授予剪贴板权限的 `file://` 无头 Chrome/Edge 测试均通过浏览器 Clipboard API 读取并比对隐藏态复制的完整密码；未做操作系统级读取，也未覆盖剪贴板历史或云同步。当前工具执行环境中的有界面 Chrome 无法读取系统剪贴板，因此该环境只验证到复制成功/失败状态与提示。
- **浏览器生命周期覆盖有限**：自动化测试中 BFCache 没有实际发生，headless E2E 未触发真实的 `visibilitychange` 到 `hidden`；这些路径由控制器单元测试覆盖。另用独立的有界面 Chrome 与 CDP 完成一次真实标签页切换验证：切走后 `visibilityState=hidden`，密码与提示立即隐藏并恢复固定占位符；切回后保持遮蔽且不自动揭示（辅助验证，不纳入 CI）。真实后台节流、移动端页面切换与浏览器进程挂起未实测。
- **平台与辅助技术覆盖有限**：未在 Firefox、Safari、真实移动设备或屏幕阅读器上测试；未模拟真实触屏手势。外部链接在浏览器 E2E 中未实际点击，仅由组件测试验证 4 个链接的地址、`target="_blank"` 与 `rel="noopener noreferrer"`。键盘、ARIA 与 320/390/768/1024/1280/1440 六视口检查只覆盖本机 Chrome/Edge；响应式布局、说明区 Tab/Collapse 与 `prefers-reduced-motion` 通过 Playwright 在 Chromium 系系统浏览器中模拟验证，未做真实移动端操作系统级验证。
- **代码审查边界**：源码静态扫描覆盖 `src/` 下的 17 个脚本/组件文件（含新增 `InfoContent.vue`、`infoCategories.ts`、`useMediaQuery.ts`、`useResultAutoScroll.ts`），主样式与纯类型声明由产物结构检查或类型系统覆盖；静态文本匹配不等于对所有运行路径的证明，运行时通用字面量提示仍需结合 CSP 与人工审查判断。
- **GitHub Pages 同源边界**：部署后项目路径与同一主机下的其他 GitHub Pages 项目共享 Origin；Cookie、`localStorage` 与根作用域 Service Worker 按主机而不是按路径隔离。本项目自身不注册 Service Worker、不持久化秘密，但不能把路径隔离宣称为安全边界。部署后校验脚本只读记录 `navigator.serviceWorker` 的控制器与注册列表，不注销或清理其他项目的注册。高安全用途应优先使用经过哈希核验的离线单文件。
- **未经第三方安全审计**：本项目及其第三方许可说明均未经过独立安全审计或独立法律审计；不应把本工具描述为“绝对安全”或“不可破解”。本工具不能替代对高价值资产的综合密钥管理与设备安全措施。

## 开发与测试

### 常用命令

- `pnpm install --frozen-lockfile`：按锁文件安装精确依赖。首次安装可能需要 registry 或 pnpm 缓存。
- `pnpm dev`：Vite 开发服务器，仅用于编码调试；不加载最终单文件与 CSP 组装产物，不能作为离线或安全验收证据。
- `pnpm build`：运行 `scripts/build-candidate.mjs`，依次执行词表只读检查、Vite 构建、单文件内联、最终组装（CSP、哈希、许可、`SHA256SUMS.txt`）与 `check:artifact`，全部通过后才切换到 `dist/`；同时写入本地候选报告。
- `pnpm data:check`：离线校验原始词表字节、期望哈希、来源与生成数据的一致性。
- `pnpm data:fetch`：联网重新获取固定 commit 的上游词表；仅在显式复核来源时使用，不参与常规构建与测试。
- `pnpm data:build`：按固定原始文件重新生成 `data/generated/wordlists.json`、`provenance.json` 与校验报告。
- `pnpm lint`：ESLint，包含 Vue 与 Playwright 规则。
- `pnpm format:check`：Prettier 只读检查；`pnpm format` 会改写文件。
- `pnpm typecheck`：`vue-tsc --build`。
- `pnpm test`：Vitest，覆盖单元、脚本与组件测试。
- `pnpm test:e2e`：Playwright，使用当前已构建的 `dist/` 与 `reports/release-candidate.json`。
- `pnpm check:artifact`：只读检查现有 `dist/`、候选报告、CSP、哈希、许可与负面扫描。
- `pnpm serve:dist`：启动仅监听 `127.0.0.1:4173` 的本地静态服务。
- `pnpm verify:fast`：`pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`。
- `pnpm verify:release`：发布门禁脚本，详见下文。
- `node scripts/verify-built-artifact.mjs --artifact-root <dir> --expected-commit <sha>`：校验构建或下载的 artifact 中候选报告、产物哈希与指定提交绑定；CI 与 Pages 部署复用。
- `node scripts/verify-deploy.mjs --url <url> --report <report>`：部署后核对线上 HTML 哈希、基本功能、CSP、网络请求与 Service Worker 只读状态。

### 清理前提与发布门禁

- `pnpm verify:fast` 可在日常开发中运行，不强制工作区干净；但 `pnpm build` 会把 `sourceClean` 写入候选报告。脏工作区生成的候选会被标记 `sourceClean=false`，只能用于开发与 E2E，不能作为发布候选。
- 发布前必须先把全部改动（包括文档）提交，使 `git status --porcelain --untracked-files=all` 的输出为空，再运行 `pnpm verify:release`。该脚本在开始前、`verify:fast` 后和 E2E 后都会检查工作区；候选报告必须绑定当前 HEAD、`sourceClean=true`，且 HTML、`index.html`、`THIRD_PARTY_NOTICES.md`、`SHA256SUMS.txt` 的哈希与磁盘一致。
- `pnpm verify:release` 会先执行 `verify:fast`（因此会重新构建候选），再在**不重建**候选的情况下运行完整 E2E，最后运行 `check:artifact`；E2E 期间候选报告或产物不得变化。
- `pnpm test:e2e` 本身不会重建 `dist/`。若候选报告缺失、`sourceCommit` 与当前 HEAD 不一致、`dist/` 哈希不匹配或 `check:artifact` 未通过，前置校验会失败并提示先运行 `pnpm build`。候选报告允许 `sourceClean=false` 用于开发期 E2E，但发布门禁另行要求干净工作区。
- Playwright 配置使用系统 Chrome 与 Edge，双项目串行执行（`workers: 1`、`retries: 0`），不保留 trace、截图或视频，避免取证物包含秘密。
- `pnpm dev` 与 `vite preview` 的结果不能替代最终单文件、CSP 与离线验收；不要同时运行多个测试命令。
- GitHub Actions 不运行本地的 `verify:release` 包装（它会重新构建候选），而是由 `CI` 的 `build` 作业只构建一次，`e2e` 与 `Deploy` 复用同一份 artifact；触发方式与权限见“持续集成与 GitHub Pages 部署”一节。

### 当前验证快照

2026-12-16 的本地验证记录显示：

- `pnpm format:check` 通过；`pnpm lint` 为 0 error、12 条非阻塞 Playwright 风格 warning；`pnpm typecheck` 通过。
- `pnpm test`：22 个测试文件、329 项通过（含新增的 artifact 绑定校验 5 项、工作流契约 4 项、`useResultAutoScroll` 6 项，以及更新后的 App/InfoSection 组件测试）。
- `pnpm test:e2e`：本地完整运行 98 项通过（Chrome 49 项 + Edge 49 项）；新增响应式用例每个浏览器 7 项（六视口布局、生成后滚动/不滚动、桌面 Tab、移动 Collapse、reduced-motion、断点切换、说明区无网络依赖）；CI 中只运行 Chrome 项目。
- `pnpm check:artifact`：89 个检查项、0 个失败、1 个 warning（最终 HTML 中通用 Vue 运行时字面量；源码扫描 0 命中）。
- 线上部署核验（2026-12-16）：Deploy 已把 `cce6098` 的产物发布到 <https://e-cloud.github.io/chinese-diceware/>，实际响应与候选均为 `1,095,088` 字节、SHA-256 `b43a9ff9…`；首次部署后核验因“清除”步骤断言桌面标题卸载而失败，修正脚本后在本地对线上站点复核通过（HTTP 哈希一致、CSP 零违规、仅 1 个主文档请求、零页面错误、Service Worker 控制器为空且注册列表为空）。CI 上 A13 按钮背景过渡误报已由 `cce6098` 修复，本地门禁在 `cce6098` 上通过（329 项单测、98 项 E2E）。
- 真实有界面 Chrome 中通过原始 CDP 完成标签页切换核验：切走后页面 `hidden`、密码与提示立即隐藏并恢复占位，切回后保持遮蔽且不自动揭示；另以真实等待方式完成 5 分钟到期核验（见实现报告）。响应式界面另在最终单文件上用 Chrome 实际渲染，并核对 1280×900 与 390×844 两种视口下的遮蔽结果截图（`.build/screenshots/`，不含秘密）。
- 完整 `pnpm verify:release` 在最终 HEAD 上执行；发布门禁要求工作区干净，候选报告绑定当前提交且 `sourceClean=true`，随后在不重建候选的情况下运行 E2E 与 `check:artifact`。最终绑定信息、提交与产物 SHA-256 以本地被忽略的 `reports/release-candidate.json` 和最终汇报为准。

更细的逐项状态、证据文件、扫描检索式与限制见 [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md)。这些报告与证据不随源码提交；`reports/` 只保留在本地。

## 词表来源与许可

- 上游仓库：[cfbao/chinese-diceware](https://github.com/cfbao/chinese-diceware)。
- 固定 commit：[5a37230adedf91453d8f255e7826415b034b8562](https://github.com/cfbao/chinese-diceware/tree/5a37230adedf91453d8f255e7826415b034b8562)。
- 使用文件：`pinyin8k.wordlist` 与 `wubi8k.wordlist`，各 8192 条，均按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 发布。
- 转换方式：把原始 UTF-8 两列 TAB 文本（编码 `<TAB>` 提示）按原始行序转换为 `[code, hint]` JSON 条目并内嵌到 HTML；不排序、不重排、不去重、不改写编码或提示。拼音词表第 93 行 `aqiu` 的提示“阿Ｑ”含全角大写 Q（U+FF31），按上游原样保留。
- 上游程序源码按 [GPL-3.0](https://www.gnu.org/licenses/gpl-3.0.html) 发布；本项目未复用其 C++/Qt 程序代码，仅在 `data/upstream/` 归档上游 `LICENSE` 与 `README` 用于来源审查，不将其混入构建产物。上游词表不属于本项目自有的 MIT 数据。
- 本项目自有代码采用 MIT 许可，见根目录 `LICENSE`。Vue `3.5.47` 与 Tailwind CSS `4.3.5` 的版权声明和完整 MIT 许可文本，以及本项目自有代码的许可声明，随单文件 HTML 内嵌；根目录与 `dist/` 另有 `THIRD_PARTY_NOTICES.md`。本项目未开展独立著作权或法律审计。

## 目录结构

```text
.
├─ .github/workflows/
│  ├─ ci.yml               检查、单次构建、同一 artifact 的 E2E 验收
│  └─ deploy.yml           main 分支 CI 成功后的 Pages 部署与线上核验
├─ src/
│  ├─ core/                 纯 TypeScript 配置、常量、随机、生成、词表结构校验
│  ├─ composables/          usePassphrase 控制器、useMediaQuery 与 useResultAutoScroll
│  ├─ components/           配置、结果、说明分类/内容（InfoContent）与许可
│  ├─ services/             只写剪贴板服务
│  ├─ assets/               Tailwind 入口样式
│  ├─ App.vue
│  └─ main.ts
├─ scripts/
│  ├─ build-candidate.mjs   构建候选、报告与 dist 切换
│  ├─ assemble.mjs          单文件组装、CSP、哈希与清单
│  ├─ check-artifact.mjs    只读产物检查与负面扫描
│  ├─ verify-release.mjs    干净提交上的发布门禁
│  ├─ verify-built-artifact.mjs  校验 artifact 与提交、候选报告绑定
│  ├─ verify-deploy.mjs     部署后 HTML 哈希、CSP、请求与 SW 只读核验
│  ├─ serve-dist.mjs        127.0.0.1:4173 本地静态服务
│  ├─ build-wordlists.mjs   词表校验与生成
│  ├─ fetch-wordlists.mjs   固定 commit 词表获取
│  └─ lib/                  脚本共用模块
├─ data/
│  ├─ upstream/             固定 commit 的原始词表、README、LICENSE
│  ├─ licenses/             CC BY 4.0 许可文本
│  ├─ expected-sha256.json  独立期望哈希清单
│  ├─ provenance.json       来源与转换记录
│  └─ generated/            生成的词表 JSON（随源码提交）
├─ tests/
│  ├─ unit/                 随机、配置、生成、词表、控制器与剪贴板单测
│  ├─ component/            Vue 组件测试
│  ├─ scripts/              构建、校验与发布门禁脚本测试
│  └─ e2e/                  Chrome/Edge 真实浏览器端到端测试
├─ dist/                    构建产物（Git 忽略，不提交）
├─ reports/                 本地候选与验证报告（Git 忽略，不提交）
├─ .build/                  构建中间物与候选（Git 忽略，不提交）
├─ README.md
├─ IMPLEMENTATION_REPORT.md
├─ THIRD_PARTY_NOTICES.md
├─ LICENSE
├─ package.json
├─ pnpm-lock.yaml
├─ .nvmrc                   CI 使用的 Node.js 版本
├─ vite.config.ts
├─ playwright.config.ts
├─ Chinese_Diceware_JS_执行方案.md
└─ Chinese_Diceware_JS_技术方案与实施任务书.md
```

`node_modules/`、`dist/`、`reports/`、`.build/`、`test-results/`、`playwright-report/` 等均在 `.gitignore` 中；提交源码时只提交源码、测试、脚本、固定词表数据、来源清单与文档。

## 持续集成与 GitHub Pages 部署

当前 `origin` 指向 <https://github.com/e-cloud/chinese-diceware>，`main` 已推送；仓库 **Settings → Pages → Build and deployment** 的 **Source** 为 **GitHub Actions**，线上地址为 <https://e-cloud.github.io/chinese-diceware/>。首次部署的页面与产物正确，Deploy 标红来自部署后核验脚本对桌面空状态的过时断言，修复说明见下文“验证步骤修正”。

### 当前配置与重新启用

1. 在 GitHub 创建仓库，并将本地 `main` 分支推送到 `origin`（本仓库已完成）。
2. 打开仓库 **Settings → Pages → Build and deployment**，将 **Source** 设为 **GitHub Actions**；不要选择分支部署，也不创建 `gh-pages` 分支。
3. 若远程默认分支不是 `main`，需同步调整工作流中的分支条件。
4. 仓库无需额外 PAT secret；工作流使用 GitHub 内置令牌，所需权限已在各工作流内声明。

### 工作流职责

- `.github/workflows/ci.yml`：在 `push` 到 `main` 与针对 `main` 的 `pull_request` 时运行。`check` 执行 Lint、格式检查、类型检查与单元/组件测试；`build` 只构建一次，校验产物与当前提交绑定后上传 `dist/` 与 `reports/release-candidate.json` 为 `release-<run_id>` artifact（保留 7 天）；`e2e` 下载同一 artifact 后运行 Playwright（CI 只运行 Chrome）。
- `.github/workflows/deploy.yml`：在 CI 完成后触发，且必须同时满足 CI 成功、事件为 `push`、分支为 `main`。它通过 `workflow_run` 下载同一次 CI 运行的 artifact，校验候选报告绑定、封装并上传 GitHub Pages artifact，再调用官方 `actions/deploy-pages` 发布；部署完成后运行 `scripts/verify-deploy.mjs` 核对线上 HTML 哈希、基本功能、CSP、网络请求与 Service Worker 只读状态。任何验证失败都会使工作流失败，不会把发行标记为成功。
- CI 与 Deploy 职责分离，不创建 `gh-pages` 发布分支，也不需要部署阶段重建产物。`Build Once / Test Same Artifact / Deploy Same Artifact` 由 artifact 的上传、按 ID 下载与部署前绑定校验共同保证。
- 离线交付保持不变：`dist/chinese-diceware.html` 与 `dist/index.html` 字节级一致，Pages 根路径提供同一 HTML；复制 `dist/chinese-diceware.html` 离线打开的使用方式不受部署影响。
- 所有工作流 `uses` 均固定到 40 位提交：`actions/checkout` v7.0.1、`actions/setup-node` v7.2.0、`pnpm/action-setup` v6.1.1、`actions/upload-artifact` v7.0.2、`actions/download-artifact` v8.0.2、`actions/upload-pages-artifact` v5.0.0、`actions/deploy-pages` v5.0.1。项目 Node.js 版本由 `.nvmrc` 固定为 `26.15.0`，与 action 自身的 Node 24 运行时无关。

### 验证步骤修正

- 原先 `verify-deploy.mjs` 在点击“清除”后等待 `生成结果` 标题从 DOM 移除；桌面双栏为保持布局会保留空结果占位及其标题，因此脚本在发布成功后超时失败，页面本身没有问题。
- 现在脚本等待密码/记忆提示相关节点清空，并确认桌面空状态“尚未生成密码短语”可见。
- 修正后在本地对线上页面复核通过：HTTP `1,095,088` 字节、SHA-256 `b43a9ff9…` 与候选报告一致，浏览器基本功能正常、CSP 零违规、仅 1 个主文档请求、零页面错误，Service Worker 控制器为空且注册列表为空。

### 同源与安全说明

- GitHub Pages 上同一主机下的不同项目共享 Origin，路径不能隔离 Cookie、`localStorage` 或根作用域 Service Worker；本项目不注册 Service Worker 也不能改变这一点。
- 部署后的核验只读取并记录 `navigator.serviceWorker` 控制器与注册信息，不注销、不修改其他项目的注册。
- 高安全用途优先使用经过哈希核验的离线单文件；GitHub Pages 主要适合作为公开使用与下载渠道。
- 部署不会改变本地应用“不主动联网、不持久化”的自身边界，但站点主机上其他项目的行为不由本项目控制。
