---
name: MyReader
description: >
  兼容 Calibre 工作流的 Local-First 跨平台阅读产品。采用安静的编辑式书房风格，
  为桌面与移动端的长时间阅读和从容书库管理而设计。
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink-inverse}"
    rounded: "6px"
    height: "36px"
    padding: "8px 16px"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.ink-inverse}"
    rounded: "6px"
    height: "36px"
    padding: "8px 16px"
  button-destructive:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.ink-inverse}"
    rounded: "6px"
    height: "36px"
    padding: "8px 16px"
  input-default:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink-1}"
    rounded: "6px"
    height: "36px"
    padding: "4px 12px"
  badge-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink-inverse}"
    rounded: "9999px"
    padding: "2px 8px"
  mobile-button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink-inverse}"
    rounded: "9999px"
    height: "48px"
    padding: "8px 16px"
  mobile-form-field:
    backgroundColor: "{colors.bg-secondary}"
    textColor: "{colors.ink-1}"
    rounded: "24px"
    padding: "0px 16px"
colors:
  primary: "#9e5218"
  secondary: "#866047"
  bg: "#f5efe6"
  bg-secondary: "#f0e8db"
  ink-1: "#3b2f2f"
  ink-2: "#706255"
  ink-inverse: "#faf5ef"
  success: "#307452"
  warning: "#8b6008"
  danger: "#ad4637"
  border: "#ddd2c0"
  border-strong: "#d9cebb"
  brand-onedrive: "#0078d4"
  data-source-local: "#5a697e"
  data-source-webdav: "#0f766e"
  window-close-background: "#c42b1c"
  window-close-foreground: "#ffffff"

---

<div align="right"><a href="./DESIGN_EN.md">English</a></div>

# Design System: MyReader

## Overview

**Creative North Star: "The Quiet Editorial Study"**

MyReader 是兼容 Calibre 工作流的 Local-First 跨平台阅读系统。界面以私人书房与叠放纸张为参照：首先是耐读的阅读空间，其次才是书库与朗读工具。卡片与侧栏采用略深于画布的叠纸色阶，让封面与正文占据中心。

语气平静直白，异常提示面向恢复。拒绝高眩光纯白/纯黑后台感、多强调色徽章堆砌、厚重投影嵌套及争夺阅读注意力的工具栏。

**Key Characteristics:**

- **暖纸叠层：** 暖纸画布（`#f5efe6`）配叠纸表面（`#f0e8db`），深色为暖炭褐（`#1f1b17` / `#2a2520`）。
- **单一陶土焦点：** 暖陶土色（`#b5651d`）仅用于每屏单一主行动、进度与聚焦态。
- **仅管控颜色：** 设计系统只管理语义颜色；间距、圆角、阴影与字号委托 Tailwind v4 / NativeWind v5。
- **阅读排版独立：** UI 用系统无衬线栈，阅读正文由 8 套阅读主题与 `@my-reader/fonts` 驱动。
- **原生平台直觉：** 桌面采用 shadcn/Radix 键盘原语，移动端遵循 iOS HIG 与 Android Material。

### 代码权威来源

- `.agents/skills/myreader-design-system/colors_and_type.css`：规范颜色真源。
- `my-reader/src/design-tokens.css`、`my-reader/src/index.css`、`my-reader/src/reader.css`：桌面颜色与阅读主题。
- `my-reader-mobile/src/design/tokens.tsx`、`my-reader-mobile/src/design/reader-tokens.ts`：移动调色板与阅读器 chrome。

---

## Colors

暖纸中性色搭配单一陶土强调色，两级墨色建立文本层级，克制语义色传达状态。

### Primary & Secondary

- **Warm Terracotta — `primary`** (`#b5651d` / 深色 `#d4803a`)：主按钮、进度、聚焦环、激活态与链接。
- **Warm Taupe — `secondary`** (`#A87E62` / 深色 `#B8895A`)：次级徽章、辅助操作与移动主按钮按压底色。

### Neutral & Semantic

- **Warm Paper — `bg`** (`#f5efe6` / `#1f1b17`) 与 **Layered Parchment — `bg-secondary`** (`#f0e8db` / `#2a2520`)：主画布与叠纸层；桌面 `--sidebar` (`#ebe3d3`)、`--popover` (`#f7f1e8`)、`--accent` (`#e2d8c8`) 同色系。
- **Espresso Ink — `ink-1`** (`#3b2f2f` / `#f5efe6`)、**Muted Umber — `ink-2`** (`#7a6b5d` / `#b8afa6`)、**Warm Ivory — `ink-inverse`** (`#faf5ef` / `#3b2f2f`)：主文本、元数据与反白文字。
- **Paper Hairline — `border`** (`#ddd2c0` / `rgba(245, 239, 230, 0.12)`) 与 **Deckle Edge — `border-strong`** (`#d9cebb` / `rgba(245, 239, 230, 0.22)`)：常规与强分隔线。
- **Feedback & Identity**：`success` (`#3A7D5A` / `#5AAD7E`)、`warning` (`#C4922D` / `#D4A844`)、`danger` (`#b44a3a` / `#d46a5a`) 及 14%–18% 浅底色；`brand-onedrive` (`#0078d4`)、`data-source-local` (`#64748b` / `#a8b3c1`)、`data-source-webdav` (`#0f766e` / `#5cc8be`)；Windows 关闭按钮 `window-close-*` (`#c42b1c` / `#ffffff`)。

### Named Rules

**The Single Terracotta Voice Rule.** 每屏仅一个核心主行动使用实心 `primary` 填充，其余退回中性纸色或幽灵样式。

**The Layered Paper Rule.** 浅色以略深于 `bg` 的 `bg-secondary` 表达叠纸层级，避免纯白卡片堆叠；深色从 `#1f1b17` 抬升至 `#2a2520`。

**The Semantic-Only Color Rule.** 统一消费语义 token 与 `color-mix()`，禁止使用原始 Tailwind 色阶或硬编码色值。

---

## Typography

**UI Sans Stack:** UI 使用系统无衬线栈（Windows 标题栏用 `"Segoe UI Variable", "Segoe UI", system-ui, sans-serif`）；阅读正文由阅读主题独立控制。

### Hierarchy

- **Headline** (`font-semibold`，`20px`+，行高 `1.14`–`1.25`)：书籍详情与一级标题。
- **Section Title** (`font-semibold` / `font-medium`，`16px`–`18px`)：分组、弹窗标题与移动主按钮。
- **Body & Controls** (`400` / `500`，桌面 `14px`，移动输入 `16px`)：列表、表单与说明。
- **Label & Metadata** (`400` / `500`，`12px`，`ink-2`)：作者、格式胶囊、进度与徽章。

**The Two-Register Typography Rule.** 单个非阅读界面最多用两种字重；文学衬线体仅用于阅读视口内。

---

## Layout

- **网格：** 桌面 4pt 网格 / 8pt 主节奏；移动 8pt 网格 / 4pt 微调与 44pt–48pt 触控热区。
- **容器断点（桌面）：** 工具栏 `540px` 折叠排序文字、`360px` 折叠搜索框；详情英雄区 `900px` 下移附加栏、`760px` 双列紧凑化、`559px` 切换封面顶栏；格式表 `440px` 紧凑化进度条。
- **阅读表面：** 流式栏宽 `66ch`，边距 `clamp(24px, 8vw, 96px)`。

---

## Elevation & Depth

优先通过**纸张色调分层 + 细边框**建立深度，仅悬浮层使用阴影。

### Shadow Vocabulary

- **Micro-Lift (`shadow-xs`)：** 桌面描边按钮与输入框边界承托。
- **Floating (`shadow-sm` / `shadow-md` / `shadow-lg`)：** 菜单、Popover、Dialog 与 Sheet。
- **Focus & Scrims：** 3px 半透明 `primary` 聚焦环；遮罩 `--overlay`（`0.22` / 深色 `0.38`）与 `--overlay-strong`（`0.50` / 深色 `0.65`）；封面渐变 `--cover-scrim-rest`（`0.15`）与 `--cover-scrim-hover`（`0.45`）。

**The Receding Chrome Rule.** 阅读时控件退隐；桌面随 8 套主题切换 `--reader-chrome-*`，移动端与固定版式常驻深色遮罩（`#110D0A` / `rgba(17, 13, 10, 0.82)`）。

---

## Shapes

遵循**建筑式温和感**，同屏不混用直角与胶囊：桌面控件 `6px`（Windows 标题栏 `4px`）、图书卡 `8px`、徽章 `rounded-full`；移动按钮与筛选片用 `rounded-full`，`FormTextField` 与大图标按钮用 `24px`。

---

## Components

- **Buttons（`my-reader/src/components/ui/button.tsx`、`my-reader-mobile/src/components/ui/button.tsx`）：** 桌面高 `36px`（工具栏 `32px`）；移动端为 `48px` 胶囊 `TouchableHighlight`（图标热区 `44px`–`48px`），移动表单内 `danger` 仅用红色文字，不可逆操作须确认。
- **Inputs & Mobile Forms（`my-reader/src/components/ui/input.tsx`、`my-reader-mobile/src/components/ui/form-text-field.tsx`）：** 桌面高 `36px` 配 3px 聚焦环；移动端用 `24px` 圆角、`surface` 底色的浮动标签 `FormTextField`，坚持**页面 + 控件两层表面**（不外套有色卡片），标题右侧放添加/获取操作，选择行用原生锚定菜单（iOS 复用 `IosSelectMenu`）。
- **Badges & Navigation（`my-reader/src/components/ui/badge.tsx`）：** 胶囊徽章与 `FilterChip`；桌面侧栏 `--sidebar`，Android 标题左对齐用 `ANDROID_HEADER_TITLE_STYLE` 与单一 `AndroidHeaderActions`，同步入口仅在主页、书库根页与设置页展示。
- **Book Card & Reader Chrome：** `2:3` 封面配黑渐变遮罩与 `#faf5ef` 叠字；8 套阅读主题并在阅读态退隐 chrome。

---

## Do's and Don'ts

### Do:

- **Do** 将 `primary`（`#b5651d` / `#d4803a`）保留给每屏单一主行动、进度或聚焦态。
- **Do** 统一使用语义颜色 token，修改 `colors_and_type.css` 后运行 `pnpm sync:design-tokens`。
- **Do** 满足正文 WCAG AA 对比度并为非必要动画提供 `prefers-reduced-motion: reduce` 降级。
- **Do** 保持移动端表单仅有页面与 `FormTextField` 两层表面，复用共享 `Button` 与原生菜单。

### Don't:

- **Don't** 使用 `bg-black`、`text-white`、`emerald-500` 等原始 Tailwind 颜色类或硬编码色值。
- **Don't** 在浅色模式堆叠纯白卡片或在移动端输入框外套有色背景卡片。
- **Don't** 在单个非阅读界面使用超过两种字重，或将衬线/装饰字体用于应用 UI。
- **Don't** 让阅读器控制栏、同步指示或次级删除操作在视觉上与阅读正文竞争。

---

## Decision Log

| 日期 | 决策 | 理由 |
| --- | --- | --- |
| 2026-04-07 | 确立安静编辑式方向并拆分跨端层 | 兼顾可读性与原生规范 |
| 2026-04-23 | 升级 frontmatter 并接入颜色同步 | 建立单一颜色真源 |
| 2026-06-27 | 收敛为仅管理语义颜色 | 复用 Tailwind 默认原语 |
| 2026-12-23 | 对齐 Impeccable 并生成 sidecar | 确立北极星并消除色值漂移 |
