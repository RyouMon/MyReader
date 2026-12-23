<div align="right"><a href="./CHANGELOG_EN.md">English</a></div>

# 更新日志

MyReader 的重要变更均记录于此。
格式基于 [Keep a Changelog](https://keepachangelog.com/)，版本号遵循 [Semantic Versioning](https://semver.org/)。

## [0.24.1] - 2026-12-22

### Added

- 多角色朗读新增全局 8 槽位年龄 × 性别通用音色配置（男童、女童、少年、少女、成年男、成年女、老年男、老年女，`通配 -> 音色`），支持角色绑定至通用音色或具体模型音色（`人物 -> 通配/音色`），并在智能分配通用音色时自动生成区分度朗读指令（[#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)）。
- 智能分配角色音色新增供应商 / 模型 / 音色树状多选目录，支持按范围批量分配并支持随时查看、微调或重分配章节朗读计划（[#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)）。
- OpenAI 兼容 TTS 服务新增 `/api/voice-profiles` 自定义音色自动发现回退支持（[#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)）。

### Changed

- 重构移动端与桌面端朗读（TTS）设置及供应商导航布局，采用原生分组卡片收纳朗读引擎、默认音色、全局通用配音及语速音调控制，并提供独立的通用音色选择弹层与实时试听（[#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)）。
- 统一书籍人物提取流程并默认保留历史章节朗读计划，采用滑窗流式分析加快多角色朗读起播响应（[#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)）。
- 将持续集成、端到端测试与多平台发布流水线迁移至自托管 Gitea Actions，GitHub 仓库仅镜像 `main` 主分支与正式版本标签（[#1](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/1)）。

### Fixed

- 精确切分角色对话引号内外文本，确保仅引号内台词使用角色音色而引号外叙述归属旁白，并增强单姓与中日韩译名变体的人物出场匹配准确度（[#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)）。
- 为不支持 `response_format` JSON Schema 的大模型服务补充提示词内嵌 Schema 与自动降级重试，避免人物提取与朗读规划报错（[#2](https://gitea.mini.ryoumon.fun/public/MyReader/pulls/2)）。

## [0.24.0] - 2026-11-30

### Added

- 新增五家原生云端 TTS 供应商（MiniMax、火山引擎 / 豆包语音、ElevenLabs、Fish Audio、Google Gemini），覆盖共享核心、桌面端与移动端，并支持区域感知默认服务地址、空白地址建议、模型/音色自动发现、凭据行内校验以及供应商缩写图标（[#158](https://github.com/RyouMon/MyReader/pull/158)）。
- 阅读器新增 TXT/TXTZ、Markdown、HTML/HTM/XHTML/HTMLZ、FB2/FBZ/FB2.ZIP、MOBI/AZW/AZW3/KF8/PRC 与 KEPUB/KEPUB.EPUB 格式支持，保留统一的定位、书签、标注、搜索高亮与朗读流程（[#154](https://github.com/RyouMon/MyReader/pull/154)）。

### Changed

- 移动端设置将「书库管理」与「数据源管理」统一收纳至「资源」分组，支持原生弹层选择并添加数据源，同时整理移动端模型发现为原生 `formSheet` 界面、移除桌面端保存朗读供应商后的常驻成功横幅（[#151](https://github.com/RyouMon/MyReader/pull/151)、[#158](https://github.com/RyouMon/MyReader/pull/158)）。
- 移除 TTS 供应商配置中的默认音色字段，收敛音色目录与模型管理流程（[#153](https://github.com/RyouMon/MyReader/pull/153)）。

### Performance and Internals

- 同步层对超过 256 个小对象的增量积压自动执行全量压缩，降低新设备首次同步的下载次数与等待时间（[#152](https://github.com/RyouMon/MyReader/pull/152)）。
- 移动端 TTS 供应商表单接入 `FlatList` 虚拟化与输入项记忆化，优化包含上百个音色目录的打开与编辑性能（[#158](https://github.com/RyouMon/MyReader/pull/158)）。

### Fixed

- 启用 iOS 基于视图控制器的状态栏外观控制（`UIViewControllerBasedStatusBarAppearance`），修复导航切换与阅读工具栏显隐时的状态栏同步问题（[#157](https://github.com/RyouMon/MyReader/pull/157)）。
- 修复移动端 TTS 试听在静音模式或加载超时下一直转圈无声、iOS 单行地址截断及重复触发密码保存提示的问题，并规范化 Windows 下的 SQLite 文件 URL（[#158](https://github.com/RyouMon/MyReader/pull/158)）。
- 修复并加固本地与 CI 发布校验流程：支持 Maestro 2.12.1 驱动校验、隔离桌面端 E2E 端口、补齐中英文更新日志正文检查，并自动清理发布临时 worktree。

### Security

- 更新 `cookie`、`url` 与 `i18next` 依赖至安全补丁版本（[#158](https://github.com/RyouMon/MyReader/pull/158)）。

## [0.23.1] - 2026-11-20

- 自本版起停止发布 Linux 的 AppImage、DEB 和 RPM 安装包。历史版本的安装包仍可在对应的 GitHub Release 下载。
- 新增 Google Drive、Dropbox 和 S3 书库，延续 0.23.0 的桌面长路径与移动阅读器工具栏修复。修复 Android 已销毁的 WebView 回调，并更新 Rust ZIP 依赖的安全补丁。

## [0.23.0] - 2026-11-20

### Added

- 新增 Google Drive、Dropbox 和 S3 数据源，支持桌面与移动端的 OAuth/PKCE 授权、目录浏览、文件夹创建和书库接入（[#145](https://github.com/RyouMon/MyReader/pull/145)）。

### Fixed

- 修复桌面端长书库路径的下载处理（[#142](https://github.com/RyouMon/MyReader/pull/142)）。
- 稳定 iOS 与 Android 阅读器的安全区和工具栏布局，修复不同设备上的阅读控件位置与可用性问题（[#146](https://github.com/RyouMon/MyReader/pull/146)）。

## [0.22.0] - 2026-11-10

### Added

- 桌面 EPUB 阅读器支持使用鼠标滚轮、方向键和 Page Up/Page Down 翻页，并按阅读方向处理左右方向键（[#140](https://github.com/RyouMon/MyReader/pull/140)）。

### Fixed

- 修复关闭阅读器菜单后键盘翻页仍被菜单拦截的问题（[#140](https://github.com/RyouMon/MyReader/pull/140)）。

## [0.21.0] - 2026-11-04

### Added

- 新增 LLM 供应商与多模型配置，和 TTS 供应商集中到 AI 供应商设置；支持连接测试和模型发现，密钥保存在系统安全存储中（[#133](https://github.com/RyouMon/MyReader/pull/133)）
- EPUB 支持分角色朗读，人物可分别设置模型、音色和朗读指令；同一丛书共享人物配置，支持手动录入、从书中介绍或 Wikipedia 导入，以及通过提示词整理人物（[#133](https://github.com/RyouMon/MyReader/pull/133)）
- 新增可查看、清除、试听和跳转的朗读计划，以及可选的正文人物标记；人物导入与计划分析显示实时输出并支持取消，重复姓名支持繁简与格式规范化后识别（[#133](https://github.com/RyouMon/MyReader/pull/133)）
- 音色支持可选显示名称和列表内试听，模型或音色删除前提示受影响的引用，并恢复到当前默认朗读配置（[#133](https://github.com/RyouMon/MyReader/pull/133)）

### Changed

- 统一桌面与移动端的表单、错误提示和设置组件，整理阅读配置、人物编辑、书签与笔记的导航和批量选择操作（[#133](https://github.com/RyouMon/MyReader/pull/133)）
- Qwen 收敛为一个可配置入口，按填写的 API 地址获取支持的模型和账号自建音色；系统音色由用户填写和编辑（[#133](https://github.com/RyouMon/MyReader/pull/133)）
- 重整中英文架构文档，以组件关系和运行时序图说明系统边界、数据权威、同步及 AI 朗读流程。

### Performance and Internals

- LLM 分析按章节和模型预算分批处理，保存历史、摘要和与音色无关的分析缓存；修改角色配音时动态解析已有计划，减少重复分析（[#133](https://github.com/RyouMon/MyReader/pull/133)）
- 远端 TTS 从真实合成耗时和音频时长学习性能，自动调整文本分段和预生成缓冲，兼顾首次播放延迟与连续朗读；缓存命中不参与测速（[#133](https://github.com/RyouMon/MyReader/pull/133)）

### Fixed

- 修复 iOS EPUB 阅读器中央点击无法唤起阅读工具栏的问题。
- 修复 Windows 阅读器中文字选区操作菜单被生产 CSP 阻止的问题，恢复高亮和笔记入口（[#139](https://github.com/RyouMon/MyReader/pull/139)）。
- 修复 iOS 已取消的朗读任务仍发起音频请求、将暂停界面误切换为加载状态的问题。
- 修复 Qwen 按需计费端点路由错误，以及 LLM 连接测试成功后人物整理仍因固定总超时失败的问题（[#133](https://github.com/RyouMon/MyReader/pull/133)）
- 对齐 Core 和跨端桥接的语音合成等待时间，支持较慢的模型冷启动；停止或切换后取消过期请求，避免迟到结果继续播放（[#133](https://github.com/RyouMon/MyReader/pull/133)）
- 修复 iOS 暂停远端朗读后切换段落未定位、Android 表单输入被键盘遮挡、数据源列表空白，以及移动音色选择列表的嵌套滚动错误（[#133](https://github.com/RyouMon/MyReader/pull/133)）
- 桌面开发启动时可在默认端口被占用后选择可用端口；修复草稿 Release 上传后的验证方式（[#133](https://github.com/RyouMon/MyReader/pull/133)、[#128](https://github.com/RyouMon/MyReader/pull/128)）

### Security

- 更新存在已知漏洞的传递依赖，并修复跨端组件依赖解析问题（[#133](https://github.com/RyouMon/MyReader/pull/133)）

## [0.19.0] - 2026-10-24

### Added

- Windows、macOS、Linux 和 Android 新增应用更新检查、更新日志与安装包下载，默认每天检查一次，支持手动检查和可选的自动下载；按平台、架构与安装格式选择安装包，校验大小及 SHA-256 后由用户手动打开安装程序，下载完成不会自动安装或重启。iOS 继续通过 App Store 更新（[#127](https://github.com/RyouMon/MyReader/pull/127)）

### Changed

- 桌面设置页统一使用完整内容宽度；Android 更新说明在独立原生面板内展示，并补齐 11 种语言文案（[#127](https://github.com/RyouMon/MyReader/pull/127)）
- Android 底部 Tab 的按压波纹、选中背景和图标文字随应用主题切换，保持暖色主题与浅色、深色模式下的可读性（[#118](https://github.com/RyouMon/MyReader/pull/118)）

### Fixed

- iOS 阅读器在创建时直接恢复最新保存位置，保留跨设备精确定位信息，避免 EPUB、PDF 先打开第一页再跳转及产生多余导航历史；开书前已有的远端位置不会成为新的历史入口（[#119](https://github.com/RyouMon/MyReader/pull/119)）
- 修复 Android 重开图书空白、退出时阅读位置未及时保存和 Release 包访问 HTTP WebDAV 的问题，以及 iOS 阅读器零尺寸容器加载、首次分页、字体切换与安全区异常（[#125](https://github.com/RyouMon/MyReader/pull/125)）
- 修复迟到翻页回调干扰朗读导航、删除图书后旧缓存恢复图书，以及桌面缺少 Web Speech API 时的异常（[#125](https://github.com/RyouMon/MyReader/pull/125)）

### Security

- 更新 Rust TLS 证书验证、根证书和 Zod 依赖，移除未使用的 TLS 功能，修复依赖审计问题且未新增审计豁免（[#119](https://github.com/RyouMon/MyReader/pull/119)、[#125](https://github.com/RyouMon/MyReader/pull/125)）

### Build and Distribution

- 自动串联多平台 Release 构建、质量检查、完整移动端及 Windows/macOS E2E、安装包核验、TestFlight 提交与发布。E2E 失败保留报告和候选包，经复核确认非功能原因后可发布同一批产物；质量检查、构建和产物完整性仍为硬门禁，Linux 安装包继续构建但暂不运行 Release E2E（[#125](https://github.com/RyouMon/MyReader/pull/125)）

## [0.18.0] - 2026-10-21

### Added

- macOS、Windows、iOS 和 Android 阅读器支持复制与保存 EPUB、CBZ 图片，并分享 EPUB、PDF、CBZ 的当前可见页面；单页分享一张、双页分享两张，EPUB／CBZ 图片操作保留原始资源，文件按“作者-书名-N”命名。桌面 PDF 另支持图片复制与保存；移动 PDF 仅支持页面分享，Linux 暂不支持这些功能（[#117](https://github.com/RyouMon/MyReader/pull/117)）

### Changed

- 统一移动端主页和书库根页的标题栏操作，集中提供书库切换、同步状态与搜索；Android 导航标题、返回按钮与操作按钮采用一致的原生布局，iOS 工具栏按钮独立显示背景（[#112](https://github.com/RyouMon/MyReader/pull/112)）

### Fixed

- 修复从主页或书库根页进入搜索时输入框偶发无法聚焦、无法弹出键盘，以及重复搜索后返回层级不正确的问题；关闭后可以重新打开搜索，从阅读器返回时不会意外重开（[#112](https://github.com/RyouMon/MyReader/pull/112)）
- 修复慢速同步完成后立即被判定为过期、排队检查重复拉取的问题；同步新鲜度以拉取完成时间计算，同书库自动检查等待正在进行的同步结束后再决定是否拉取（[#120](https://github.com/RyouMon/MyReader/pull/120)）

### Performance and Internals

- 桌面端和移动端复用已下载或发布的 Automerge 数据块，仅下载远端新增或本地损坏的块，重启后仍可复用；避免 OneDrive 在远端无变化时反复下载全部对象，并通过并行目录列举和最多四个并发下载加速同步准备（[#120](https://github.com/RyouMon/MyReader/pull/120)）

### Security

- 将 ZIP 依赖升级至 9.0.4、rbook 升级至 0.7.12，修复 RUSTSEC-2026-0367、RUSTSEC-2026-0368 和 RUSTSEC-2026-0369，并补充 CBZ 解压目录边界回归测试（[#120](https://github.com/RyouMon/MyReader/pull/120)）

### Build and Distribution

- PR 覆盖率报告扩展到 JS／TS、Rust、Swift 和 Java／Kotlin，每种语言分别执行 80% 变更行覆盖率门禁，并统一报告与门禁的计数（[#117](https://github.com/RyouMon/MyReader/pull/117)）

## [0.17.0] - 2026-10-16

### Added

- 桌面端和移动端新增作者、标签与丛书浏览入口，作者和标签支持字母索引，丛书以最多四张封面展示；点击图书详情中的作者、标签或丛书可查看相关图书（[#103](https://github.com/RyouMon/MyReader/pull/103)）
- 书库搜索支持从建议中选择作者、标签与丛书作为筛选条件，多个条件同时生效，并保留文本搜索、排序、分页和当前集合范围；已选条件可单独移除（[#103](https://github.com/RyouMon/MyReader/pull/103)）

### Fixed

- 修复 Android 重新打开 EPUB、PDF 和 CBZ 时无法恢复上次阅读位置的问题；在原生阅读器创建时传入续读位置，避免恢复过程产生额外的后退／前进历史（[#104](https://github.com/RyouMon/MyReader/pull/104)）

### Security

- 将 rustls 升级至 0.23.46，修复依赖审计发现的 RUSTSEC-2026-0346 至 RUSTSEC-2026-0349 安全问题（[#103](https://github.com/RyouMon/MyReader/pull/103)）

### Build and Distribution

- iOS Readium Swift Toolkit 固定到可用的 3.11.0 版本，修复全新构建环境因旧版本标签缺失而安装失败；新增无缓存依赖安装检查并纳入 QA 门禁（[#101](https://github.com/RyouMon/MyReader/pull/101)）

## [0.16.1] - 2026-10-13

### Changed

- 语音生成、凭据与跨端桥接等待、桌面音频启动增加 20 秒超时，并取消或丢弃过期请求，避免听书一直停留在生成状态；移除桌面端冗余的“正在生成下一条语音”提示（[#99](https://github.com/RyouMon/MyReader/pull/99)）
- 正文朗读与试听保留服务端原始错误及原因链，过滤凭据，并在本地化说明和原始错误之间留一行空行，便于排查失败原因（[#99](https://github.com/RyouMon/MyReader/pull/99)）

### Fixed

- 修复移动端点击播放立即出现 `TypeError: undefined is not a function`，以及桌面端重新打开阅读器后使用相同配置无法开始朗读的问题（[#99](https://github.com/RyouMon/MyReader/pull/99)）
- 修复 Qwen Token Plan WebSocket 连接卡住，按接口区分可用模型，并保留旧配置的编辑能力（[#99](https://github.com/RyouMon/MyReader/pull/99)）
- 修复正文朗读高亮失效，以及翻页后返回朗读位置的识别不稳定；改进跨页句子、特殊元素编号与空白文本的定位，并阻止过期回调覆盖当前页面状态（[#99](https://github.com/RyouMon/MyReader/pull/99)）

## [0.16.0] - 2026-10-13

### Added

- 桌面端和移动端的 EPUB、PDF、CBZ 阅读器新增会话导航历史，目录、链接等显式跳转后可多级后退和前进；普通翻页持续更新当前位置，关书后清空导航历史并保留正常续读进度（[#96](https://github.com/RyouMon/MyReader/pull/96)）
- 同步收到其他设备的阅读位置时提供可选的前进入口，保留现有导航历史且不移动当前页面；临时提示在翻页后隐藏，打开阅读工具栏后可再次使用（[#96](https://github.com/RyouMon/MyReader/pull/96)）

### Changed

- 桌面书库将搜索、视图切换、排序和详情操作集中到主窗口标题栏，窄窗口自动收起搜索框；macOS 保留原生红绿灯，Windows 使用右侧窗口控制，并调整宽屏详情的封面背景与对齐（[#95](https://github.com/RyouMon/MyReader/pull/95)）
- 多设备并发阅读时自动确定续读位置，阅读进度保存持续参与同步，无需先手动解决位置冲突（[#96](https://github.com/RyouMon/MyReader/pull/96)）

### Fixed

- 修复 Windows 恢复旧窗口状态后可能出现双标题栏，以及书目相对路径使用平台分隔符导致跨端结果不一致的问题（[#95](https://github.com/RyouMon/MyReader/pull/95)）
- 修复桌面 EPUB 恢复其他设备的位置时，因位置编号超出本机范围而无法跳转；保留精确定位信息，并避免本机自动保存覆盖刚收到的远端导航入口（[#96](https://github.com/RyouMon/MyReader/pull/96)）

### Performance and Internals

- 将远端同步的校验、合并和投影计算放到独立后台任务中，提交时检查并发本地修改，减少启动同步对缓存图书打开和阅读进度保存的阻塞（[#96](https://github.com/RyouMon/MyReader/pull/96)）

### Build and Distribution

- Rust 质量门禁覆盖 Linux 与 Windows 的完整 workspace 测试，修复 Windows 测试进程启动和数据库夹具清理问题（[#95](https://github.com/RyouMon/MyReader/pull/95)）

## [0.15.0] - 2026-10-11

### Added

- 桌面端支持复制本地图书文件路径、在文件管理器中显示文件和另存为（[#81](https://github.com/RyouMon/MyReader/pull/81)）

### Changed

- 统一桌面端和移动端的同步、传输、书库、数据源与听书错误提示，按错误类别显示本地化标题和说明，并保留可复制的原始错误类型、消息及原因链；同步错误移到状态图标下方，恢复策略不再依赖诊断文本（[#83](https://github.com/RyouMon/MyReader/pull/83)、[#84](https://github.com/RyouMon/MyReader/pull/84)、[#85](https://github.com/RyouMon/MyReader/pull/85)）
- 移动端下载远程图书成功后留在书库，再次点击图书才进入阅读器（[#82](https://github.com/RyouMon/MyReader/issues/82)、[#92](https://github.com/RyouMon/MyReader/pull/92)）

### Fixed

- 桌面 EPUB 搜索结果跳转后保留搜索面板、查询和选中结果，便于连续查找（[#69](https://github.com/RyouMon/MyReader/issues/69)、[#90](https://github.com/RyouMon/MyReader/pull/90)）
- 重复打开已有阅读窗口时恢复最小化状态并聚焦，避免依赖平台的隐式窗口恢复行为（[#70](https://github.com/RyouMon/MyReader/issues/70)、[#91](https://github.com/RyouMon/MyReader/pull/91)）
- Windows 阅读器改用右侧最小化、最大化／还原和关闭按钮，支持双击标题栏切换最大化，按钮状态随窗口变化更新（[#68](https://github.com/RyouMon/MyReader/issues/68)、[#93](https://github.com/RyouMon/MyReader/pull/93)）
- 修复桌面端移除书库时未先释放数据库连接的问题；删除失败时保留书库记录（[#77](https://github.com/RyouMon/MyReader/pull/77)）

### Performance and Internals

- 将同步 SQLite、Automerge 和锁等待移到有界阻塞任务中，按书库排队，减少对异步执行器响应的影响（[#86](https://github.com/RyouMon/MyReader/pull/86)）
- 阅读进度、收藏、书签、批注和阅读记录变更仅更新相关领域的数据库投影，避免小变更重建整份书目；本机 1,000 本书 Core 基准的阅读写入耗时减少约 84%–85%，不代表移动设备或真实网络性能（[#87](https://github.com/RyouMon/MyReader/pull/87)）
- 统一书库身份、路径与数据库生命周期管理，消除 service 双向依赖，并加强文件状态、书库来源和同步身份的类型约束；现有数据库、同步和平台序列化格式保持兼容（[#88](https://github.com/RyouMon/MyReader/pull/88)、[#89](https://github.com/RyouMon/MyReader/pull/89)）

## [0.14.0] - 2026-10-10

### Added

- 桌面端和移动端界面语言扩展为 11 种：英文、简体中文、繁体中文、日语、韩语、西班牙语、法语、德语、巴西葡萄牙语、意大利语和俄语（[#79](https://github.com/RyouMon/MyReader/pull/79)）
- 按系统语言偏好匹配界面语言，支持手动选择；日期、相对时间、书籍数量和听书试听文案随语言切换，不支持的语言和缺失译文回退到英文（[#79](https://github.com/RyouMon/MyReader/pull/79)）
- Calibre 书库按数据库实际字段适配新旧版本，覆盖 schema 25–28；兼容的未知版本仍可读取，缺少必要字段时提供明确诊断（[#78](https://github.com/RyouMon/MyReader/pull/78)）

### Fixed

- 修复 Calibre 书库因缺少已废弃的 `books.isbn` 等字段而同步失败；远程数据库校验失败时保留已有缓存（[#76](https://github.com/RyouMon/MyReader/pull/76)、[#78](https://github.com/RyouMon/MyReader/pull/78)）
- 修复 EPUB 重新打开时阅读位置偏移、关闭阅读器时丢失最后进度，以及书签落在当前页面之外的问题
- 修复 iOS 阅读器边缘点击无法翻页，以及 Android 顶部操作按钮无法响应点击的问题
- 修复 Android PDF 阅读位置恢复被初次布局覆盖，以及页码和末页进度记录不准确的问题
- 修复听书停止后迟到的回调更新播放状态，以及桌面端上传进度未及时清除、下载开始阶段无法取消的问题

### Build and Distribution

- 移动端升级至 Expo 57，适配 Xcode 27；更新依赖并补齐质量门禁，发布构建统一使用仓库声明的 pnpm 版本
- 修复 EAS 归档遗漏工作区包清单，导致移动端构建的冻结依赖安装失败的问题

## [0.13.0] - 2026-10-07

### Added

- 桌面端和移动端支持 EPUB 听书，提供系统语音、OpenAI 兼容服务和 Qwen TTS；Qwen 支持 Token Plan、千问按量付费及阿里云 DashScope
- 支持朗读句子高亮、播放与暂停、上下句切换、语速调整，以及选中文字后“从此处朗读”
- 听书期间可以独立翻页浏览，播放按钮根据页面位置切换操作，支持返回朗读位置或从当前可见文字开始朗读，包括跨页句子的截断处
- 新增朗读与语音设置、阅读器内听书设置和统一试听，支持供应商管理、声音选择及自定义 OpenAI 兼容音色
- 网络语音支持后续句子预生成、音频缓存和过期请求取消，并提供生成状态与失败提示

## [0.12.4] - 2026-09-08

### Fixed

- 修复生产构建中字体、字号、页边距和行高设置无法应用到 EPUB 阅读正文的问题（[#51](https://github.com/RyouMon/MyReader/issues/51)、[#74](https://github.com/RyouMon/MyReader/pull/74)）

## [0.12.3] - 2026-09-07

### Fixed

- 修复部分 EPUB 的内联强制颜色与背景样式覆盖阅读主题，导致深色主题下正文仍显示白底黑字
  （[#51](https://github.com/RyouMon/MyReader/issues/51)、
  [#71](https://github.com/RyouMon/MyReader/pull/71)）

### Build and Distribution

- 修复下载的 Windows 或 Linux 产物保留格式子目录时，桌面端 Release 归档无法上传安装包

## [0.12.2] - 2026-08-19

### Fixed

- 修复同步压缩与并发写入竞态可能遗漏 Automerge 变更，导致多台设备持续出现
  `DATA_INTEGRITY_ERROR`；当某台设备仍保留完整历史时，完整同步现在可发布修复快照
  （[#66](https://github.com/RyouMon/MyReader/issues/66)、
  [#67](https://github.com/RyouMon/MyReader/pull/67)）
- 修复桌面端 WebDAV 服务器地址中的路径被错误拆分，导致带子路径的服务无法连接
  （[#62](https://github.com/RyouMon/MyReader/issues/62)、
  [#65](https://github.com/RyouMon/MyReader/pull/65)）
- 修复移动端删除图书后，“最近阅读”仍显示已删除图书
  （[#57](https://github.com/RyouMon/MyReader/issues/57)、
  [#63](https://github.com/RyouMon/MyReader/pull/63)）

### Upgrade Notes

- 若现有书库已出现 `DATA_INTEGRITY_ERROR`，升级后请先在最可能仍保存完整同步历史的设备上
  手动同步一次，再让其他设备重试。若所有设备和备份均已缺失相关变更，则仍需从完整备份恢复

### Build and Distribution

- 修复未检出仓库的归档任务无法上传桌面端和 Android Release 产物
  （[#60](https://github.com/RyouMon/MyReader/pull/60)）

## [0.12.1] - 2026-08-15

### Fixed

- 修复 Windows 从 OneDrive 书库打开图书时无法加载阅读资源
  （[#49](https://github.com/RyouMon/MyReader/issues/49)、[#52](https://github.com/RyouMon/MyReader/pull/52)、
  [#55](https://github.com/RyouMon/MyReader/pull/55)）
- 修复 macOS EPUB 阅读样式未应用到正文
  （[#51](https://github.com/RyouMon/MyReader/issues/51)、[#54](https://github.com/RyouMon/MyReader/pull/54)、
  [#55](https://github.com/RyouMon/MyReader/pull/55)）
- 修复移动端添加书库后的切换提示可能不出现，以及切换后未可靠跳转到新书库
  （[#50](https://github.com/RyouMon/MyReader/issues/50)、[#58](https://github.com/RyouMon/MyReader/pull/58)）

### Privacy

- 移动端诊断上报改为默认关闭，仅在用户从设置中主动启用后开始收集新的错误诊断

### Build and Distribution

- 正式发布统一由 `v*` 标签工作流构建桌面与移动端；桌面、移动候选仍可手动独立构建，用于快速
  验证单端产物；正式构建并行执行并在各端完成后独立归档，所有产物确认后再手动发布 GitHub 草稿
  Release

## [0.12.0] - 2026-08-12

### Highlights

- 新增可编辑的 MyReader 书库，可在本地、WebDAV 或 OneDrive 导入、阅读和管理 EPUB、PDF、CBZ；
  Calibre 书库继续保持只读
- 完成跨平台正式交付：iOS 内部 TestFlight、Android 签名 APK，以及 macOS、Windows、Linux
  桌面安装包

### Breaking Changes

- MyReader catalog 升级为 v2 schema；仅使用过 0.12.0 早期开发构建的用户需要删除并重建当时
  创建的 MyReader 书库
- Android 不再支持早期开发构建中的 SAF 外部目录书库，需改用应用内部存储；iOS 外部本地目录
  继续通过 security-scoped bookmark 持久授权

> 正常从 0.11.0 升级的 Calibre 书库不受影响，也无需转换为 MyReader 书库。

### Managed MyReader Libraries

- 支持在本地、WebDAV 和 OneDrive 创建或打开多个 MyReader 书库，并导入、编辑和删除
  EPUB、PDF、CBZ
- 自动提取图书元数据与封面；新增跨端一致的书集、远程下载、后台上传、进度和失败重试
- catalog 与阅读数据统一通过 Automerge 同步；正文使用稳定路径和 SHA-256 校验，远程导入采用
  本地优先和确认后发布
- 删除远程图书时先同步 tombstone；删除应用内部书库会清理完整容器，移除外部或远程书库时
  保留源文件
- 修复上传漏调度、OneDrive 大文件重试冲突和并发导入覆盖

### Mobile

- iOS 和 Android 支持应用内部 MyReader 书库；iOS 还支持持久授权的外部 MyReader / Calibre
  目录
- 新增 iOS Share Extension、Android 系统分享和文件选择器导入，以及元数据编辑、删除、书集、
  传输和同步状态
- 新增手动同步与凭据恢复入口；修复 Android 文件导入与覆盖写入、同步生命周期和添加书库问题

### Desktop

- 支持在本地、WebDAV 和 OneDrive 创建或打开书库，并进行本地优先导入、编辑、删除、上传与重试
- 新增书集、传输状态和同步面板；完善路径与凭据恢复、下载状态、表单浮层和无障碍支持

### Branding and Shared Core

- 桌面端、移动端、安装包和窗口显示名称统一为 `MyReader`，并更新各平台图标与启动画面
- 共享 Rust Core 统一管理书库校验、catalog、内容传输和同步调度，并扩展跨端合同与中英文文案

### Build and Distribution

- 新增 GitHub Actions 发布流水线：完整测试通过后并行构建；手动运行只验证候选，`v*` 标签才
  创建 GitHub Release
- macOS 生成已签名和公证的 Intel / Apple Silicon DMG；Windows 生成 MSI / NSIS；Linux 生成
  AppImage、DEB 和 RPM
- Android 通过 EAS 生成签名 APK 与 SHA-256 校验文件；iOS 通过 EAS Build / Submit 自动上传
  内部 TestFlight

## [0.11.0] - 2026-07-31

### Breaking Changes

- 应用配置改由 `my-reader-core` 的单一 `config.json` 管理；移动端旧版 Zustand 配置以及开发期的
  `device-registry.json` / `device-library-state.json` 不会迁移，升级后需重新添加或授权数据源、
  书库，并检查本机偏好
- 远端 sidecar 改用 `.myreader/automerge/<document_id>/<kind>/<hash>` StorageKey 布局；旧远端
  sidecar 与本地传输状态不再读取或迁移，旧目录也不会自动删除；已有本地 Automerge 文档与业务
  数据会保留，并在新空间首次同步时发布完整 snapshot

### Mobile

#### Changed

- 书库注册、Calibre 书目、内容状态、阅读数据、下载和同步统一切换到共享 Rust Core，通过生成的
  UniFFI/JSI typed binding 调用
- 移除 TypeScript 数据库、repository 和旧同步后端，由 Core 统一执行 SQLite migration、事务和
  连接生命周期
- 阅读完成、格式选择、进度换算、Locator 规范化与阅读 session 批处理改用跨端一致规则

#### Fixed

- 修复 OneDrive 根目录浏览、书库注册与当前 sandbox 路径解析
- 修复首页无阅读记录时的空状态、封面缓存复用，以及删除书库和数据源后的状态收敛

#### Build

- 修复 EAS iOS / Android production 构建所需的 Rust target、Cargo NDK、Core binding、MMKV
  Pod 配置和 Sentry 上传流程

### Desktop

#### Changed

- Tauri Commands 收敛为共享 Core 的平台适配层，统一数据源、书库、书目、阅读、下载和同步语义
- 应用数据库、配置持久化与 sidecar 同步改由 Core 统一管理

### Shared

#### Added

- 新增模块化 `my-reader-core`，集中维护跨端数据库、书库、Calibre catalog、内容、阅读与同步业务
- 新增共享 `@my-reader/i18n` 资源，统一桌面端和移动端中英文文案
- 建立 Core runtime、生成 binding 和跨端合同的验收基线

#### Changed

- MyReader 数据库 schema 与 migration 权威迁移到 Rust / SeaORM，并为旧移动 Drizzle migration
  状态提供一次性 handoff
- sidecar 同步采用 automerge-repo StorageKey、内容寻址 snapshot / incremental 与并发安全压缩
- 自动同步时机、远端目标解析、下载协调和阅读数据投影统一由 Core 管理

## [0.10.0] - 2026-07-27

### Breaking Changes

- 书库 sidecar 同步切换为 Automerge；旧 `.myreader/changes/` 和
  `.myreader/changes-v4/` 不再读取
- 升级会保留本机现有业务数据，但不会迁移旧同步状态和远端变更；既有记录在下次修改后才会进入
  Automerge 同步

### Mobile

#### Added

- sidecar 变化后自动安排上传，并支持应用进入后台后继续完成上传

#### Changed

- 通过原生 UniFFI/JSI bridge 在 Hermes 上运行 Automerge
- 阅读进度、收藏、书签、批注和阅读统计由 Automerge document 与本地 SQLite projection
  原子更新
- 数据库 migration 改为事务执行，失败后完整回滚并可重试

### Desktop

#### Added

- 从应用启动、书库切换、阅读器关闭和本地写入事件自动安排 sidecar 同步
- 同步跨设备阅读统计，并保留并发阅读位置供后续选择

### Shared

#### Added

- 基于 Automerge 的跨设备阅读进度、收藏、书签、批注、阅读会话与完成记录同步
- 持久化 document、不可变增量、outbox、receipt 和 projection metadata，支持崩溃恢复与幂等重放
- 同步诊断快照，以及跨 Rust、TypeScript 和原生 bridge 的互操作 fixture

#### Changed

- 以 Automerge 因果历史和冲突保留取代自研 HLC/JSON segment 合并
- 同步改为事件驱动调度，合并 debounce、single-flight、重试和 pull/push 模式升级
- 根据应用生命周期、书库上下文和网络状态触发 pull，并每分钟轮询活跃书库的远端变化

## [0.9.0] - 2026-07-23

### Breaking Changes

- 桌面端旧版远程缓存与 Entity-First 数据库不再迁移，受影响的本地状态需重新创建
- 桌面端 OneDrive refresh token 改用数据源 ID 命名，已有数据源需重新授权或创建
- 书签升级为正文范围锚点；旧版书签键和同步游标不再读取，已有远程书库需移除后重新添加

### Mobile

#### Added

- 阅读统计：阅读时长、趋势、年度热力图与完成记录
- 首页最近阅读书架与卡片样式设置
- 书籍收藏与筛选、格式文件分享、默认阅读格式持久化
- 固定版式阅读偏好、阅读进度拖动，以及更自然的原生开合书过渡

#### Changed

- Readium 集成由外部 fork 迁移为自维护 Expo Module，开放出版物、解析器与后续扩展能力
- 重设计书籍详情与自适应封面 Hero；阅读器面板迁移为原生 Sheet
- 优化封面缩略图缓存、骨架屏与列表渲染，降低冷启动和滚动开销

#### Fixed

- 修复预览版 EAS 构建、Android 详情页按钮和首页菜单交互
- 修复嵌套目录定位、iOS PDF 缩放与滚动条、Sheet 状态卡住
- 启动时立即应用已保存语言；添加远程书库时同步阅读进度

### Desktop

#### Added

- OneDrive 数据源、目录浏览与远程书库支持
- 自适应列表—详情工作区、最近阅读、收藏、默认格式和逐格式下载状态
- 浅色/深色/跟随系统主题与界面语言设置
- 沉浸式 EPUB/PDF/CBZ 阅读窗口；PDF/CBZ 支持触控板、滚轮、捏合、拖动和双击缩放

#### Changed

- 统一远程存储与同步编排，Tauri 命令下沉到服务层，应用数据库查询迁移至 SeaORM
- 重做设置、侧边栏、书籍详情与封面加载流程
- 批量缓存封面、文件状态和分页书目，改善大型书库加载与窗口缩放性能

#### Fixed

- 修复 EPUB 图片跨页断裂、PDF 页面缩放/旋转错误和 Windows 阅读器 Chrome
- 保持详情切换与窗口变化时的书库滚动锚点
- 修复重复下载、缺失远程封面缓存与 OneDrive 并发凭证读取

### Shared

#### Added

- 跨桌面与移动端的书签、全文搜索、高亮和笔记
- 按内容语言提供阅读字体选项

#### Changed

- 统一跨端阅读主题、目录定位与可见正文锚点；字体和版式变化后恢复原阅读位置
- 阅读显示进度与 Readium Locator 分离，短书按实际位置显示一致百分比
- 设计系统收敛为颜色 token，并更新为暖中性色与陶土色强调色

#### Fixed

- 书签改用精确 DOM 范围，避免相邻页误判并提升重排后的定位稳定性
- 标注按全书位置排序，笔记标记兼容 XHTML

## [0.8.0] - 2026-06-13

### Mobile

#### Added

- Expo SDK 55 → 56 升级
- 设置页 SettingsRow 图标、书库添加通知
- 书库搜索移至原生 Header
- OneDrive OAuth scheme 分离、登录后进度反馈

#### Changed

- 统一屏幕 Header 策略（Android/iOS）
- 远程目录浏览器合并、设置分区简化

#### Fixed

- Readium NDK27 C++ 编译
- Dynamic Type 布局漂移、SettingsRow 按压/分隔线
- Android 隐藏本地书库选项、Reader chrome 原生 onTap

### Shared

#### Build

- `react-native-readium` git submodule

#### Fixed

- 浅色背景层级 token 对调

## [0.7.0] - 2026-05-30

### Mobile

#### Added

- OneDrive 远程书库（OAuth、目录浏览、书籍下载）
- i18n（zh/en）
- RemoteBackend 统一接口（WebDAV + OneDrive）
- AuthCache、CoverMirror、etag 增量 metadata 检测
- ESLint 三层边界规则（domain/features/services）
- 下载进度环动画

#### Changed

- Zustand 数据态迁移至 React Query
- 架构重构：domain → repos → services
- 凭证集中至 SecureStore
- 封面改为 remote URL；每库数据目录 `libraries/{id}`

#### Fixed

- OneDrive 书籍下载、metadata.db 404 路径重复前缀
- 书库切换阻塞、React 19 ReactNode 类型错误

### Desktop

#### Changed

- Zustand 数据态迁移至 React Query
- 凭证存储迁移至 macOS Keyring

### Shared

#### Added

- OneDrive 数据源类型定义（`packages/tools`；Desktop 仅有查询层映射，非完整集成）

## [0.6.0] - 2026-05-17

### Desktop

#### Added

- WebDAV Calibre 书库导入

#### Changed

- Rust 后端 tracing、结构化错误、IPC 瘦身
- RTL-safe 布局（logical CSS）

### Shared

#### Added

- pnpm workspaces monorepo（`my-reader` / `my-reader-mobile` / `packages/*`）
- `packages/db` 共享 Calibre metadata.db schema（SeaORM）
- per-library 阅读进度 DB + LWW 同步

#### Changed

- 共享类型移入 `@my-reader/tools`

#### Build

- Husky + lint-staged

## [0.5.0] - 2026-05-13

### Mobile

#### Added

- EPUB/PDF/CBZ 全面迁移至 Readium

#### Changed

- feature-based 目录 + NativeWind 迁移

#### Fixed

- Android Readium desugaring / networkSecurityConfig / abiFilters

#### Test

- Maestro 阅读器 chrome E2E

### Desktop

#### Added

- Readium 集成（publication/manifest/locator 进度）
- 阅读器滚动模式、主题预设、设置控件
- i18n 基础设施 + ARIA + reduced-motion

#### Changed

- 后端引入 Repository + Service 分层
- 前端统一 tauri-specta 生成 API

#### Test

- Playwright + Gherkin BDD 测试框架

### Shared

#### Changed

- 移除自研 reader-core / foliate-js 遗留引擎
- 阅读进度统一为 Readium Locator

## [0.4.0] - 2026-04-23

### Mobile

#### Added

- WebDAV 远程书库、原生传输队列、直链格式下载
- 书籍详情 Modal 滑动分页、原生菜单操作

#### Test

- Maestro/Jest 测试管线

#### Fixed

- WebDAV 连接探测、同步生命周期、连接测试 UX

### Desktop

#### Added

- WebDAV 数据源管理（TanStack Form）
- Sync Phase 2 完整 rollout
- 书库 grid/list 视图、骨架屏、下载菜单

#### Fixed

- WebDAV 表单死锁、添加书库死锁、中文乱码

### Shared

#### Added

- 设计系统 token 全量对齐 + 自动 sync 脚本

## [0.3.0] - 2026-04-12

### Mobile

#### Added

- Expo 移动应用（SDK 55）、NativeWind
- 本地 Calibre 书库浏览、书库详情、删除书库
- iOS Security-Scoped Bookmarks
- FixedLayout 阅读器、EPUB/PDF/CBZ 移动阅读
- 阅读器 Chrome UI、原生漫画阅读器
- Dev Client / EAS 构建链

#### Changed

- `react-native-pdf` 替换 pdf.js
- 仅 iOS/Android（移除 Web 支持）

#### Fixed

- 路由层级、PDF/CBZ 阅读器、iOS CBZ 解压黑屏
- 固定版式捏合/点按手势误触
- EAS iOS 归档 Metro/RN prebuilt 问题

### Shared

#### Added

- `@my-reader/tools` 共享包抽取

#### Changed

- Reader V2 架构六阶段迁移（A–F），移除 ArrayBuffer 书源

## [0.2.0] - 2026-04-08

### Desktop

#### Added

- 独立窗口阅读模式
- 阅读进度恢复、全书加权进度
- 滚动/分页锚点同步
- Zustand 阅读偏好持久化
- 双列渲染、窗口 resize 防抖 + 骨架屏
- 日志插件（前后端同步）

#### Changed

- 阅读器组件重构（TextReader/ComicReader 统一接口）
- 目录/书签位置调整

#### Fixed

- 章节解析、书内超链接跳转
- 漫画滚动模式高度裁切

### Shared

#### Added

- 设计文档与语义 token 初版

## [0.1.0] - 2026-04-01

### Desktop

#### Added

- Tauri 2 + React + Vite 项目初始化
- Calibre 书库主界面、设置、书籍详情
- 后端分页 + 前端虚拟滚动
- EPUB / PDF / CBZ 自研阅读器初版
- 渐进式分页系统与 benchmark 页

#### Fixed

- Sidebar 横向滚动问题
