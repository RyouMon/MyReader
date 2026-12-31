# 质量工程与验证入口

本文是测试策略、QA 命令和债务管理的维护入口。包的 `package.json`、各工具配置和
`.gitea/workflows/quality.yml` 是执行权威；Agent 规则只负责引导，不另存一套配置示例。

## 两条质量检查路径

| 触发条件 | 检查内容 |
|---|---|
| 普通 MR | 轻轨。检查工作流、改动文件格式、QA 脚本和生成文件。按改动选择文档、类型、Lint、依赖边界、绑定、单测和覆盖率 |
| 进入 `main` 的 `release/*` MR 或手动运行 Quality | 重轨。运行完整静态 QA、六个 JS 包、整个 Cargo workspace、Swift 和 Android 原生测试、Clippy、变异、依赖审计以及 iOS 无缓存解析。发布 MR 还需同一提交的候选包证明 |
| Gitea 正式发布成功后 | 独立运行桌面及移动 E2E。异常汇总到该版本的 Issue，由人工判断是否修复 |

合入 `main` 后不再重复执行 Quality。更新同一 MR 会取消旧提交的检查。运行器用 MR 的共同祖先到当前
HEAD 的完整差异选包，重命名同时考虑新旧路径。具体规则见
[改动分类](../scripts/quality/changed-areas.mjs)和[执行计划](../scripts/quality/ci.mjs)。

改动桌面或移动 JS 时运行对应包的完整单测。共享包还会带上所有直接和间接使用方。
根依赖清单和锁文件单独变动时覆盖六个 JS 包。Rust 适配器单独改动时只测对应 crate，
内核和共享契约改动覆盖整个 workspace。Swift、Android 按原生源码、补丁及构建输入选择。
纯文档变更跳过应用测试和覆盖率采集。手动运行 Quality 可补做全量检查。

### 合入门禁

Gitea 保留 `Quality / QA (pull_request)`、`Quality / Unit tests (pull_request)` 和
`Quality / Changed-line coverage (pull_request)`。三个检查共用一次检出和安装，按实际步骤结果分别判定。
计算计划失败、必需步骤取消、缺失或意外跳过均无法通过，手动运行也不能代替 MR 门禁。
每个选中包只运行一轮带覆盖率的单测。JS/TS、Rust、Swift、Java/Kotlin 的改动行覆盖率各自必须达到
80%，直接比较行数，不对百分比取整。总覆盖率仅供参考。满足下限后仍需覆盖重要行为并由人工审阅。

## Gitea 运行器

- `mbpm5m` 是当前 Mac 的专属标签。Quality、镜像、移动构建和发布编排均使用该机。
  保持宿主模式、并发数 1 和同一用户。仅同仓 MR 能使用这个执行环境。需要 Node、锁定版 pnpm、
  Rust 和 LLVM 工具、actionlint、Lychee、Xcode、CocoaPods、JDK 17 和 Android SDK。
  Swift 使用临时 iOS 26.5 模拟器。Android 使用无界面的 API 35 arm64 模拟器。
- [运行器准备脚本](../scripts/quality/runner.sh)在 `~/Library/Caches/MyReader-ci/quality` 检出已验证的提交。
  不在开发目录执行检出或清理。Node 版本、架构、pnpm、包清单、补丁及锁文件决定依赖能否复用。
  依赖树独立，pnpm store、Cargo registry、Gradle 和 CocoaPods 使用当前用户的缓存。
  Cargo 优先使用 `CARGO_TARGET_DIR`，其次使用 `$MYREADER_DEV_ROOT/target`（默认 `~/Projects/MyReader/target`），
  不存在时用 CI 缓存目录。编译缓存可复用，覆盖率报告每次重新采集。
- WorkPC 构建 Windows 安装程序，需要 MSVC、WebView2、Git Bash 和 Rust 1.95.0。
  两台专机预装 Node、项目指定的 pnpm、Rust 和 Python。只有 `macmini` 和
  `wen-work-pc-windows` 可以执行原生桌面测试。测试会打开窗口、抢占焦点并写入系统剪贴板。
  `reader_images_native` 需要 `e2e` feature 和 `MYREADER_NATIVE_DESKTOP=1`，只在发布后专机任务中开启。
  无可用专机时按[发布手册](./RELEASE.md)跳过该机。

## 日常命令

从仓库根目录执行；使用 `packageManager` 指定的 pnpm 和 `pnpm install --frozen-lockfile`。

| 命令 | 用途 | 定位 |
|---|---|---|
| `pnpm qa` | Lint、六个 JS 包类型检查、依赖边界、未使用代码、重复率、文档、生成漂移、QA 脚本测试 | 重轨全量，轻轨按改动选择 |
| `pnpm qa:docs` | markdownlint 格式与 Lychee 本地链接、图片引用、标题锚点 | 离线门禁；需安装 Lychee |
| `pnpm test:unit` | 六个 JS 包的完整单元测试及 QA 脚本测试 | 回归门禁 |
| `pnpm qa:coverage` | 六个 JS 包的完整测试及显式源码范围的 Vitest/Jest 覆盖率 | 基线报告，非合入硬指标 |
| `pnpm qa:mutation` | 共享路径、进度、计时、TTS 状态与语言逻辑的 Stryker 变异测试 | 重轨测试有效性门禁 |
| `pnpm bindings:check` | 在临时目录比对移动 JSI、原生注册和桌面 TS 绑定 | 相关移动契约改动时校验 JSI，桌面随 Cargo 测试执行 |
| `pnpm qa:rust` | rustfmt、Clippy、Cargo workspace 完整测试 | Rust 门禁 |
| `pnpm qa:rust:complexity` | Rust 认知复杂度检查 | 超限返回非零；同时纳入 Rust 门禁 |
| `pnpm qa:rust:coverage` | 绑定生成器、Core 与移动 FFI 的 cargo-llvm-cov LCOV | PR 报告；需工具及 llvm-tools-preview |
| `node scripts/quality/coverage-reports.mjs` | 校验并合并 CI 制品，统一路径和原生补丁行号 | 缺少或损坏的必需报告返回非零 |
| `pnpm qa:unused` | Knip 扫描未使用文件、依赖、导出与未解析引用 | 重轨门禁，新增发现需核实用途 |
| `pnpm lint:report` | 输出原始 ESLint JSON | 有发现时返回非零 |
| `pnpm qa:security` | npm 生产依赖漏洞审计 | 重轨门禁，中危及以上返回非零 |
| `pnpm qa:rust:security` | Cargo 锁文件通告与撤包状态审计 | 重轨门禁，需 cargo-audit 和联网 |
| `pnpm qa:workflows` | actionlint 校验 Actions 语法、表达式与 action 输入 | 使用本机 actionlint |
| `ruby scripts/quality/readium-ios-dependencies.rb` | 从 Readium.podspec 读取版本，在空 specs、下载缓存和无锁文件的目录执行 CocoaPods 安装 | 重轨联网门禁，使用本机 CocoaPods |
| `pnpm format:check` | Biome 全仓格式检查 | PR 检查改动文件；历史差异单独治理 |

PR 的 Biome 格式门禁使用 `pnpm exec biome format --changed --since=origin/main --no-errors-on-unmatched`
（工作流使用 MR 目标提交 SHA），检查本次改动的受支持文件。Rust 格式由 rustfmt 检查，
Markdown 格式由 markdownlint 检查；不通过重写全仓格式或扩大排除范围处理历史差异。

`reports/` 和包内 `coverage/` 是忽略的本地报告。Gitea Actions 上传报告制品，不上传源码到
SonarCloud、Codecov 或 Stryker Dashboard。Knip 报告不能直接用作删除原生模块、动态路由、
生成绑定或对外契约的依据；隐藏 UI 控件也不意味着后端能力可以删除。

Knip 的入口包含 Expo 路由、原生模块和字体准备脚本；动态加载的字体资源、原生构建 CLI
在配置中说明保留原因。模块内部仍在使用的导出、共享 UI/CSS 适配器接口和明确的语义别名
不作为死代码删除。单纯去掉 `export` 不代表性能或安全提升；确认无人使用的实现应连同
失去用途的导入一起移除，再经过类型检查、全包测试及适用的平台构建。

文档门禁与 `pnpm test:qa` 使用真实的 Lychee CLI。当前验证版本为 **0.24.2**；macOS 可用
`brew install lychee`，其他平台使用 [官方安装方式](https://lychee.cli.rs/guides/getting-started/)
安装同一版本。CI 使用宿主机版本。工具缺失、配置错误或扫描失败都会
返回非零，不会静默跳过；升级版本时应重新运行 `pnpm test:qa` 和 `pnpm qa:docs`。

## 每个指标回答什么

| 检查 | 能回答的问题 | 不能证明的事情 |
|---|---|---|
| ESLint / Clippy | 是否触犯明确的语言、Hooks 和代码规范 | 业务结果必然正确 |
| TypeScript / Rust 类型检查 | 调用、数据形状和类型是否一致 | 数据来自网络时一定有效 |
| 覆盖率 | 哪些语句、分支、函数和行执行过 | 断言足够强；执行过不等于测对了 |
| 圈复杂度 | 单个函数有多少独立控制流路径 | 代码是否易懂；可选链也会增加计数 |
| 认知复杂度 | 嵌套、分支等控制流给阅读增加多少负担 | 算法运行速度或产品质量总分 |
| jscpd | 是否存在足够长的重复 token 片段 | 两段跨语言代码的业务语义一定相同 |
| dependency-cruiser | 导入是否越过边界、出现运行时循环或解析失败 | Rust 内部语义分层、运行时调用图正确 |
| Knip | 是否存在静态不可达文件、导出、依赖 | 动态加载、FFI 或插件注册一定不需要它 |
| Stryker | 故意改坏比较符、返回值等之后，测试能否失败 | 所有现实故障都已覆盖 |
| 生成漂移 / 文档校验 | 提交的派生文件和链接是否仍可复现 | 文档描述的功能已经在设备上验证 |
| actionlint | 工作流语法、表达式、action 参数是否合法 | 托管 runner 上的实际构建已成功 |

例如，覆盖率 100% 的 `return price > 0`，如果测试只断言返回值存在，变成 `price >= 0`
后仍可能通过。变异测试会暴露这种断言缺口。等价变异需人工解释，不能为了提高分数机械地
添加断言或屏蔽整个文件。

## 基线与新增问题

- ESLint 历史问题已清零，不保留 `eslint-suppressions.json`；所有启用规则直接以 `error`
  阻断新增问题。`pnpm lint:report` 输出未经豁免的原始结果，不能通过重建基线接受超限。
- 覆盖率基线来自全包实测，四项指标保留原有参考值；未运行文件也计入。独立覆盖率命令
  未达参考值仍返回非零以便发现回退。CI 通过 Vitest CLI 将四项数值门槛设为零、Jest CLI
  使用空 `coverageThreshold`，只取消数值阻断，保留测试失败的退出码并要求报告存在。
  既有桌面 70/65/60/70 目标并未达到，仍作为后续提升方向，不能把基线通过宣称为该目标达标。
- 重复扫描阈值、最小片段和排除项见 `.jscpd.json`。生成绑定、实体、翻译表、第三方 UI
  模板与独立测试文件不进入产品重复率。Rust 内联测试仍随源文件参与扫描。
- 圈复杂度阈值 22，TS 认知复杂度 16；Rust 认知复杂度阈值 27。
  项目选择在原阈值 20/15/25 上最多提高 10%，整数阈值向下取整，实际增幅分别为
  10%/6.7%/8%，容纳合理的分支密度，避免机械拆分；这不是已被评测证明的 AI 能力增幅。
  [相关研究](https://arxiv.org/abs/2602.07882) 未给出可通用换算的阈值比例。
  超限整改应分离职责、降低嵌套并保留行为测试，不继续提高阈值以消除剩余发现。
- Rust 使用 Clippy 官方 `cognitive_complexity`，在本地与 CI 显式设为 `deny`。
  [Clippy 的说明](https://rust-lang.github.io/rust-clippy/rust-1.95.0/index.html#cognitive_complexity)
  明确指出它不能准确衡量理解难度；其计数方式也不同于 SonarJS。这里将其作为项目的函数拆分
  信号，不将分数解释为人的认知负担，也不跨语言比较分数。

覆盖率分母采用配置中的 authored source：排除声明、测试和生成文件；桌面端公共 UI 组件与
移动端 Expo Router 路由装配均纳入采集。i18n 排除翻译 JSON 与入口 re-export。没有被测试
导入的范围内源码仍计入分母。纯声明与 re-export 文件没有可执行计数，不视为报告缺失；
同一文件新增可执行代码时仍需覆盖率报告。i18n 的翻译完整性另有单元测试，100% 覆盖率
不表示翻译质量已经验证。Rust LCOV 来自该 Mac 上选中的 crate，包含对应平台可执行的代码。
actionlint 当前仅校验工作流本身，显式关闭其可选 ShellCheck / Pyflakes 集成，以保持本地与 CI 范围一致。
无补丁的已接受风险按通告编号配置在 `pnpm-workspace.yaml` 的 `audit.ignore` 和
`.cargo/audit.toml`，本地与 CI 使用相同配置；升级依赖时复核并移除已解决的豁免。
其他漏洞继续按原严重度门槛阻断，扫描失败和网络错误仍返回非零。
若 registry 撤包查询超时，可在已刷新漏洞库后使用 `cargo audit --no-fetch --no-yanked` 单独检查
已知漏洞，并明确记录没有检查撤包状态，不能将其称为完整的联网安全检查。

dependency-cruiser 使用独立的 `scripts/quality/tsconfig.mobile.json` 适配 Expo 的路径解析；
它继承应用配置，只为分析器提供 baseUrl，不改变移动应用的编译配置。

## PR 覆盖率报告与主分支基准

Gitea Actions 将归一化的 LCOV 和各语言计数保存为 `normalized-coverage-reports`。
报告任务回下载当前制品并核对计数，仅与最近一次手动运行 `main` 时同范围的成功报告比较。
同仓 PR 更新一条汇总评论。按语言独立检查增量覆盖率是否达到 80%，全量百分比只供参考。
`Changed-line coverage` 仅由 PR 事件产生；手动执行使用独立的 `Coverage report integrity`
检查名，不能用没有 PR 差异的手动运行覆盖增量门禁结果。

采集范围：

- JS / TS：本次选中包的 Vitest / Jest 源码范围，不额外运行一套报告专用测试。
- Rust：Core / FFI 与 Tauri 的 LLVM 行覆盖率，采集时不打开桌面窗口。
- Swift：完整 `Readium-Unit-Tests` scheme，插桩 Readium 和 ExpoSharing，
  从 Xcode 生成的 LLVM profile 导出 LCOV。运行入口见 [原生测试](../my-reader-mobile/modules/readium/README.md#native-tests)。
- Android：Readium、Google Authorization 与 patched ExpoSharing 的完整 JVM 测试，以及模拟器上的 Readium 设备测试。
  使用 Android Gradle Plugin 的 JaCoCo 任务，合并同一源码行的 JVM / 设备命中，不重复计数。

Swift / Android 暂不代表 book-transition、security-scoped-bookmarks 或生成的 Core binding。
原生测试、生成文件和 Readium 上游 Toolkit 不计入产品行覆盖率。桌面浏览器集成测试文件也不计入产品分母；
共享的图片长按脚本纳入 JS 采集，继续由手势测试保护。对 expo-sharing 只计入
仓库补丁新增的可执行行，并将已安装源码的命中映射回 `.patch` 文件，便于 PR 中定位。
跨 runner 的绝对路径转换为仓库路径，使主分支和 PR 可以比较。

主分支首次运行前显示 `No base report`，不把缺失基准解释成零变化。之后报告任务比较最近可用的
主分支报告；这是主分支报告间的比较，不保证基准恰好是 PR 的共同祖先。增量按本次 PR 的实际
改动行计算。没有测得新增可执行行时，汇总评论显示 N/A。变更的手写产品源码如果没有报告会失败，
不能把漏采文件当作 N/A；不包含可执行逻辑的类型声明、模块声明、翻译表和生成文件除外。
尚未采集的模块有代码变更时，必须先补采集。
要刷新基准，在 `main` 手动运行 Quality。

报告任务使用 `GITEA_TOKEN` 读取 Actions 制品并更新本仓 PR 评论。
外部 fork 不在开发机上运行。
制品上传失败、缺失必需的语言报告或增量低于 80% 均阻断合入。

`native-coverage.py` 的 `prepare-swift` 和 `swift-llvm` 子命令用于准备插桩 scheme、导出 Xcode
profile；前者也更新 CocoaPods 生成的测试宿主，使其使用 iOS 27 SDK 要求的 Scene 生命周期。
`jacoco` 子命令导出指定 Java / Kotlin 源码根目录的行命中。
Android 采集通过 `scripts/quality/android-coverage.init.gradle` 显式开启，不改变日常构建和渲染。
CI 中的完整采集命令以 `.gitea/workflows/quality.yml` 为准。

PR 报告仅要求本次选中的语言制品和状态，未运行的语言明确标为 `Not run`。
Swift 任务复用本机 CocoaPods 下载和独立的 Xcode DerivedData。每次执行 `pod install`
以更新源文件列表和生成代码，并运行完整原生测试。
覆盖率数据在测试前清空，编译失败也保存已完成的编译缓存，后续修复可以复用；缓存不代替测试结果。

## 按风险选择验证

- 桌面 React：完整 `pnpm test:desktop`；交互流程使用现有 Playwright + IPC mock。
  成功发布后 Windows、macOS 还运行 `test:integration:frontend`、`test:e2e:frontend` 和 `test:e2e:native`。
  原生套件通过可选 `e2e` Cargo feature 操作独立 Release 应用、真实 Core 和窗口；生产包不含测试服务。
  桌面 Rust 单元测试和 `e2e` 构建仅在进程内保存凭据，退出即清空。系统钥匙串和文件对话框需要另行人工验证。
- 移动 React Native：完整 `pnpm test:mobile`；日常使用 dev build 直接操作模拟器/真机。
  E2E 开发与发布使用完整 Release 包执行完整 Maestro 清单；测试放在路由目录之外。
  [Maestro runbook](../my-reader-mobile/e2e/README.md) 维护 fixture、选择器、平台差异和已知限制。
- Rust / FFI：`cargo test --locked --workspace`。Swift/Kotlin 改动还需原生单元测试及消费端编译；
  详见 [开发指南](./DEVELOPMENT.md) 和 [Readium 模块](../my-reader-mobile/modules/readium/README.md)。
- 数据库、Automerge、文件路径与校验、TTS 终态/取消属于高价值测试对象。先确定行为或合同，
  再决定测试层；不为每个组件强制建测试，不固定容易调整的像素或 utility class。
- 改动包必须运行完整单元套件。聚焦测试可用于开发，不能替代最终全包回归。

发布后 E2E 失败或缺失报告时，按版本在 Gitea Issue 记录警告。
质量检查、构建及产物校验是合并门禁。具体步骤见[发布手册](./RELEASE.md)。

当前变异集合只覆盖配置中指定的共享 TS 模块（实际列表见
[`packages/tools/stryker.config.json`](../packages/tools/stryker.config.json)），不代表全部 UI、Rust、
Swift/Kotlin 都经过变异测试。原生 E2E、跨设备收敛和性能评测也不能由 JS 单元测试替代。

## 文档与 Agent 信息分工

- README：项目介绍和开始使用；DEVELOPMENT：环境与实际操作；ARCHITECTURE：当前所有权。
- ADR：历史背景、决策和替代关系。保留历史正文；旧源文件链接不能被理解为当前模块位置。
- AGENTS：短小、跨工具的项目约束；`.agents/rules/`：按路径加载的项目差异。
- SKILL：按任务加载的工作流；导入技能保留来源，本地技能引用当前项目文档。
- `.claude` 用符号链接复用共享内容；`.cursor` 的入口只链接权威文件。
- Markdown 格式由 markdownlint-cli2 检查；本地引用、图片目标和标题锚点由 Lychee 检查。
  配置位于 `.lychee.toml`；`scripts/quality/docs.mjs` 只选择输入、调用 CLI 和传递失败退出码，
  不再自行解析文档或判定链接。
- 编号 ADR 沿用历史源码引用不阻断的边界，由 `scripts/quality/lychee-adr.toml` 配置实现；
  文档间链接和标题锚点仍检查。上游技能教程的示例路径不当成仓库真实文件。
- `offline = true` 阻止网络请求，外部网址可用性不属于这个门禁。
- 暂不扫描技能元数据、跨文件重名或技能锁文件与安装目录的一致性。

## 官方依据

- [圈复杂度定义](https://eslint.org/docs/latest/rules/complexity)
- [Vitest 覆盖率范围](https://vitest.dev/guide/coverage.html)
- [Stryker Vitest runner](https://stryker-mutator.io/docs/stryker-js/vitest-runner/)
- [dependency-cruiser](https://github.com/sverweij/dependency-cruiser)
- [jscpd](https://github.com/kucherenko/jscpd)
- [Knip monorepo 配置](https://knip.dev/features/monorepos-and-workspaces)
- [actionlint 官方用法](https://github.com/rhysd/actionlint/blob/main/docs/usage.md)
- [markdownlint-cli2](https://github.com/DavidAnson/markdownlint-cli2)
- [Lychee CLI：离线、锚点与配置](https://lychee.cli.rs/guides/cli/)
- [Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
- [Codex skills](https://learn.chatgpt.com/docs/build-skills)
