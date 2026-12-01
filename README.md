<div align="right"><a href="./README_EN.md">English</a></div>

<div align="center">
  <img src="./assets/app-icon/c4-pilot-macos.png" width="116" alt="MyReader 图标" />
  <h1>MyReader</h1>
  <p><strong>面向 Calibre 用户与个人书库的 Local-First 跨平台阅读器</strong></p>
  <p>无中心服务器 · 多云端书库接入 · 全格式原生阅读 · AI 分角色朗读 · Automerge 跨端同步</p>

  <p>
    <a href="https://github.com/RyouMon/MyReader/releases/latest"><img src="https://img.shields.io/github/v/release/RyouMon/MyReader?style=flat-square&color=C4622D&label=Release" alt="Latest Release" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/github/license/RyouMon/MyReader?style=flat-square&color=5C5349&label=License" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Android%20%7C%20iOS-5C5349?style=flat-square" alt="Supported Platforms" />
    <img src="https://img.shields.io/badge/Languages-11%20Locales-5C5349?style=flat-square" alt="11 UI Languages" />
  </p>

  <p>
    <a href="#核心特性">核心特性</a>
    · <a href="#界面预览">界面预览</a>
    · <a href="#支持矩阵">支持矩阵</a>
    · <a href="#下载与安装">下载与安装</a>
    · <a href="#技术架构">技术架构</a>
    · <a href="./docs/ROADMAP.md">路线图</a>
    · <a href="./docs/README.md">文档</a>
  </p>
</div>

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/screenshots/zh/desktop-library-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/screenshots/zh/desktop-library-light.png" />
    <img src="./assets/screenshots/zh/desktop-library-light.png" alt="MyReader 桌面端书库界面（支持浅色与深色模式自适应）" width="100%" />
  </picture>
  <p><sub>桌面端书库视图随系统深浅色自动切换。图中示例书目与封面均为虚构测试数据。</sub></p>
</div>

> [!WARNING]
> MyReader 仍在快速迭代中，后续版本仍可能出现破坏性数据迁移。请务必保留原始书库与远端存储的独立备份，不要将测试版作为唯一副本。
>
> 跨设备同步目前仍属试验性功能，尚不稳定，可能出现未知的同步、合并或恢复问题。

## 为什么选择 MyReader

Calibre 是极为出色的电子书库管理工具，但在电脑与手机之间切换继续阅读时，往往仍要反复下载、导入、更换阅读器并手动寻找上次读到的位置；自建 Calibre-Web 虽能缓解，却增加了服务端运维成本，浏览器内的阅读与听书体验也难比原生应用。

MyReader 围绕**本地优先（Local-First）**与**跨端连续性**设计，既可以作为现有 Calibre 书库的原生跨平台阅读终端（始终只读，绝不修改 `metadata.db`），也支持不依赖 Calibre 的轻量 **MyReader 自管理书库**，让你在桌面与手机上用同一套安静、专注的界面浏览书库、沉浸阅读、记下批注与听书。

## 核心特性

- **多书库与多云端接入**：同时管理多个 Calibre 书库（兼容 schema 25–28）与可编辑的 MyReader 自管理书库；统一接入本地目录、WebDAV、OneDrive、Google Drive、Dropbox 与 S3 兼容对象存储，支持按作者、标签、丛书、收藏及多条件组合筛选。
- **全格式原生阅读体验**：支持 EPUB / KEPUB、PDF、CBZ 漫画、无 DRM 的 Kindle（MOBI / AZW3 / KF8）、FB2、TXT、Markdown 与 HTML / HTMLZ；内置 8 套阅读主题与多款阅读字体，提供字号、行高、页边距、对齐、分栏与分页/滚动切换，支持书签、多色高亮与笔记、全文搜索、会话级前进/后退导航历史、图片保存与页面分享。
- **AI 语音朗读与分角色有声剧**：内置系统语音及 7 类云端 TTS 接入（OpenAI 兼容、Qwen、MiniMax、火山引擎 / 豆包语音、ElevenLabs、Fish Audio、Google Gemini），支持模型与音色发现、列表内试听、按句高亮与自适应预生成缓冲；配置 LLM 后可在 EPUB 中开启**分角色朗读**，按书籍或丛书共享人物设定，为旁白与角色分别指定音色和演绎指令，并查看与跳转朗读计划。
- **Local-First 与 Automerge 增量同步**：无中心服务器、无需账号，已缓存图书与批注完全支持离线使用；阅读进度、书签、批注、收藏、阅读统计与 MyReader 自管理书目通过用户自有远端存储基于 **Automerge CRDT** 增量合并同步，并自动执行快照压缩。
- **克制的跨端设计与多语言支持**：采用温暖低干扰的编辑式视觉风格，支持桌面与移动端浅色/深色模式、阅读统计与年度热力图、应用内更新校验，以及 11 种界面语言（简体中文、繁体中文、English、日本語、한국어、Español、Français、Deutsch、Português、Italiano、Русский）。

## 界面预览

### 桌面端：沉浸阅读与 AI 分角色朗读

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./assets/screenshots/zh/desktop-reader.png" alt="MyReader 桌面端阅读器与排版主题设置" />
      <br />
      <sub><b>沉浸阅读与排版定制</b> · 8 套阅读主题、内置中文字体与多色批注</sub>
    </td>
    <td width="50%" align="center">
      <img src="./assets/screenshots/zh/desktop-narration.png" alt="MyReader 桌面端 EPUB 分角色朗读设置" />
      <br />
      <sub><b>AI 分角色朗读</b> · 同丛书共享人物设定，为角色分别绑定云端音色</sub>
    </td>
  </tr>
</table>

### 移动端：随身续读、书库与原生阅读

<table>
  <tr>
    <td width="33%" align="center">
      <img src="./assets/screenshots/zh/mobile-home.png" alt="MyReader 移动端主页与阅读统计热力图" />
      <br />
      <sub><b>主页与阅读统计</b> · 一键续读与阅读热力图</sub>
    </td>
    <td width="33%" align="center">
      <img src="./assets/screenshots/zh/mobile-library.png" alt="MyReader 移动端书库封面网格" />
      <br />
      <sub><b>书库浏览</b> · 封面网格、进度与分类检索</sub>
    </td>
    <td width="33%" align="center">
      <img src="./assets/screenshots/zh/mobile-reader.png" alt="MyReader 移动端原生阅读器界面" />
      <br />
      <sub><b>原生阅读器</b> · 基于 Readium 原生引擎</sub>
    </td>
  </tr>
</table>

<details>
<summary>展开查看更多界面（深色模式书库 / AI 语音与模型供应商设置）</summary>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./assets/screenshots/zh/desktop-library-dark.png" alt="MyReader 桌面端深色模式书库" />
      <br />
      <sub><b>暖色调深色模式</b> · 适配夜间低干扰浏览</sub>
    </td>
    <td width="50%" align="center">
      <img src="./assets/screenshots/zh/desktop-ai-providers.png" alt="MyReader AI 供应商设置界面" />
      <br />
      <sub><b>统一 AI 供应商管理</b> · 原生云端 TTS 与自定义 LLM 集中配置</sub>
    </td>
  </tr>
</table>

</details>

## 支持矩阵

### 数据源支持

| 数据源 | 状态 | 平台范围与说明 |
|---|---|---|
| 本地目录 | 已支持 | 桌面端支持本地目录；iOS / iPadOS 支持应用内部书库与持久授权外部目录；Android 当前仅支持应用内部书库 |
| WebDAV | 已支持 | 桌面端、iOS / iPadOS、Android；支持子路径与 Automerge 同步 |
| OneDrive | 已支持 | 桌面端、iOS / iPadOS、Android；OAuth 授权与增量同步 |
| Google Drive | 已支持 | 桌面端、iOS / iPadOS、Android；OAuth / PKCE 授权与目录浏览 |
| Dropbox | 已支持 | 桌面端、iOS / iPadOS、Android；OAuth / PKCE 授权与目录浏览 |
| S3 兼容对象存储 | 已支持 | 桌面端、iOS / iPadOS、Android；支持路径风格与虚拟主机风格（如 R2、MinIO 等） |

### 阅读格式支持

| 格式 | 状态 | 说明 |
|---|---|---|
| EPUB / KEPUB | 已支持 | 全平台原生 Readium 引擎，完整支持主题、字体、高亮批注、全文搜索与 AI 分角色朗读 |
| PDF | 已支持 | 桌面端基于 PDF.js，移动端基于 Readium PDF Navigator |
| CBZ | 已支持 | 全平台固定版式 / 漫画阅读，支持单双页、阅读方向切换与图片保存分享 |
| Kindle | 已支持 | 无 DRM 的 MOBI、组合 MOBI、KF8 / AZW3（AZW、PRC 按文件内容识别）；KFX、AZW4 暂不支持 |
| FictionBook | 已支持 | FB2、FBZ、FB2.ZIP |
| 文本与 Markdown | 已支持 | TXT、TXTZ、MD、MARKDOWN |
| HTML | 已支持 | HTML、HTM、XHTML、HTMLZ（支持内嵌图片与样式） |
| CBR | 待规划 | 尚未实现，压缩包解析方案评估中 |

### AI 朗读与分析供应商

| 类型 | 支持范围 | 关键能力 |
|---|---|---|
| 本地系统语音 | 桌面端 & 移动端内置 | 零配置离线朗读、语速调节、句子高亮与 Locator 跳转 |
| 云端 TTS 供应商 | OpenAI 兼容、Qwen、MiniMax、火山引擎 / 豆包语音、ElevenLabs、Fish Audio、Google Gemini | 区域感知默认地址、模型/音色自动发现、列表试听、音频缓存与自适应预生成缓冲 |
| LLM 供应商 | OpenAI Chat Completions / Responses 协议兼容服务 | EPUB 章节流式分析、人物导入与整理（书中介绍 / 百科 / 提示词）、分角色朗读计划 |

> [!NOTE]
> 所有凭据（云端存储令牌、TTS / LLM API Key）仅保存在各平台系统安全存储中，不写入书库同步文档。更细的跨平台支持矩阵见 [路线图](./docs/ROADMAP.md)，隐私边界见 [隐私说明](./docs/PRIVACY.md)。

## 下载与安装

请前往 [GitHub Releases](https://github.com/RyouMon/MyReader/releases/latest) 选择与平台和架构对应的安装包，同时提供 SHA-256 校验值：

| 平台 | 状态 | 安装包与更新方式 |
|---|---|---|
| macOS | 可下载 | Apple Silicon (`aarch64.dmg`) / Intel (`x64.dmg`)，支持应用内更新检查与 SHA-256 校验下载 |
| Windows | 可下载 | x64 NSIS (`x64-setup.exe`) / MSI (`x64_en-US.msi`)，支持应用内更新检查与校验下载 |
| Android | 可下载 | Release 签名 APK（含 SHA-256），支持应用内更新检查与下载 |
| iOS / iPadOS | 准备审核中 | 外部 TestFlight 通过审核后开放 |

自 v0.23.1 起停止发布 Linux 安装包，历史 Linux 安装包仍保留在原版本 Release 中。

> [!NOTE]
> Release 文件名包含版本号。请先打开最新 Release 页面，再按平台和架构选择对应安装包。

## 技术架构

MyReader 采用**共享 Rust 内核 + 平台原生渲染与集成**的架构：业务规则、书目查询、持久化、OpenDAL 云端传输、Automerge 同步与 AI 编排全部收敛在进程内 `my-reader-core` 中，各端独立呈现符合平台直觉的交互体验。

```mermaid
flowchart TB
    subgraph Desktop["桌面端 · Tauri 2 + React"]
        DUI["React / Tailwind CSS 4"]
        DReader["Readium Web · PDF.js"]
        DUI <--> DReader
    end
    subgraph Mobile["移动端 · Expo / React Native"]
        MUI["Expo Router / NativeWind 5"]
        MReader["Readium Swift / Kotlin"]
        MUI <--> MReader
    end
    Core["共享 Rust 内核 · my-reader-core<br/>SeaORM · SQLite · Automerge · OpenDAL"]
    Local[("本地数据与缓存")]
    Sources["书库数据源<br/>本地目录 · WebDAV · OneDrive · Google Drive · Dropbox · S3"]
    AI["TTS / LLM 供应商"]
    Desktop --> Core
    Mobile --> Core
    Core --> Local
    Core <--> Sources
    Core <--> AI
```

| 层级 | 主要技术栈 | 职责范围 |
|---|---|---|
| 桌面端 (`my-reader`) | Tauri 2、React 18、TypeScript、Vite 6、Tailwind CSS 4 | 桌面界面、窗口集成、Readium Web 与 PDF.js 渲染 |
| iOS / iPadOS (`my-reader-mobile`) | Expo 57、React Native 0.86、Expo Router、NativeWind 5、Swift | 移动界面、原生 Readium Swift Toolkit 与系统集成 |
| Android (`my-reader-mobile`) | Expo 57、React Native 0.86、Expo Router、NativeWind 5、Kotlin | 移动界面、原生 Readium Kotlin Toolkit 与系统集成 |
| 共享内核 (`my-reader-core`) | Rust、SeaORM、SQLite、Automerge、OpenDAL | 书目查询、阅读数据、格式转换、CRDT 同步、云端传输与 AI 朗读编排 |
| 共享包 (`packages/*`) | TypeScript | 跨端稳定类型与算法 (`tools`)、11 语种资源 (`i18n`)、阅读字体 (`fonts`)、格式解析 (`reader-formats`) |

完整系统边界、数据所有权与并发同步时序图见 [架构文档](./docs/ARCHITECTURE.md)。

## 本地开发

如果你想从源码运行或参与贡献，环境要求、Rust / 移动端绑定构建与完整验证门禁详见 [开发指南](./docs/DEVELOPMENT.md)：

```bash
git clone https://github.com/RyouMon/MyReader.git
cd MyReader
pnpm install

# 启动桌面端开发模式
pnpm dev:desktop

# 运行静态质量门禁与全量单元测试
pnpm qa && pnpm test:unit
```

## 路线图与项目边界

**后续重点方向：**

- 多端 Automerge 同步的长期稳定性、兼容与异常恢复验证
- 远端 TTS 后台播放与更多阅读格式的朗读扩展
- ComfyUI 创意生成集成（如选段插图与视觉参考）
- 更多数据源与阅读格式（如 CBR）支持

**明确的非目标：** MyReader 不会写入或替代 Calibre 的 `metadata.db`，不承诺在 Calibre 书库与 MyReader 自管理书库之间互相转换或建立映射，自管理书库也不以复刻 Calibre 完整元数据管理为目标。

更完整的版本演进记录请查看 [更新日志](./CHANGELOG.md) 与 [路线图](./docs/ROADMAP.md)。

## 参与贡献

MyReader 由个人维护，欢迎边界清晰的 Issue 与 Pull Request。开始前请先阅读：

- [贡献指南](./.github/CONTRIBUTING.md)
- [社区行为准则](./.github/CODE_OF_CONDUCT.md)
- [开发指南](./docs/DEVELOPMENT.md) · [质量工程](./docs/QUALITY.md) · [设计系统](./docs/DESIGN.md)

安全漏洞请按 [安全策略](./.github/SECURITY.md) 私下报告。

## 许可与第三方声明

MyReader 自有代码与资产采用 [MIT License](./LICENSE)。移动端 Readium 适配与随包字体的第三方许可声明见 [my-reader-mobile/modules/readium/NOTICE](./my-reader-mobile/modules/readium/NOTICE)。本地示例书库已从版本控制中移除，不属于仓库分发内容。

Calibre、OneDrive、Google Drive、Dropbox 及各 AI 服务商的名称与标识归各自权利人所有。MyReader 是独立开源项目，未获得上述项目或厂商的认可；兼容性说明不代表从属、合作或背书关系。
