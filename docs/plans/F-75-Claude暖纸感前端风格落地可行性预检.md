# F-75 Claude 暖纸感前端风格落地与明暗开关占位 可行性预检

> **状态**：已完成（2026-12-27 按用户拍板的方案 A 完成开发并全部测试通过；已随 `v3.2.0` 纯版本控制标签提交发布，未建 GitHub Release）
> **关联编号**：`F-75`（本需求）；属 V4.0.0「先把前端做好并定下来 → 再优化框架服务主题切换（`F-60`）」大方向的第一步核心落地；为后续框架预埋「变量化 token + 单源明暗状态」占位，**不在本次做完整主题系统**
> **预检日期**：2026-12-27
> **原则声明**：预检全程只在仓库外临时目录（`D:\Thrid_D\dev-test-vault\`）做原型探针（Vite 内存转换产品样式模块打包，**磁盘产品代码 `src/` 一字未改**、未升版本号、未 git）。探针运行时不发任何合成鼠标/键盘事件，不打扰用户操作；临时探针文件在预检收尾后清理。

---

## 一、用户已定稿的视觉组合（严格照此落地，不再变动）

用户从 `草稿/F-75-前端整体视觉三风格预览.html` 中挑选并发回定稿组合，并补充说明「我们现在只做一版，当然还包括明暗开关这种设计，虽然我平时只会用亮色主题，搞这个明暗开关主要是用来占位的，到时候方便我们设计框架」：

| 维度 | 定稿值 | 备注 |
| --- | --- | --- |
| 基础风格 | **风格 1：Claude 暖纸感 × Obsidian** | 唯一落地的视觉体系，不做三套风格并存 |
| 明暗变体（默认） | **浅色**（`light`） | 奶油纸底 `#faf9f5`、暖沙侧栏 `#f0ede6`、陶土橘 `#d97757` |
| 标签外观 | **悬浮圆点胶囊（`pill`）** | 高 27px 左右、圆角 999px、激活为淡暖色软底 + 左侧 5px 圆点指示 + 主题色文字；替代 `F-73` 当前的圆角矩形描边小框外观（**保留 `F-73`/`F-74` 全部拖拽功能与顶层浮层跟手逻辑**，仅改静态外观类样式与浮层卡片色值） |
| 侧栏排布 | **当前经典三段式（`classic`）** | 保留「仓库名 + 切换仓库」「图标工具行」「文件 / 搜索分段按钮」三段结构与位置，视觉材质换成 Claude 暖纸感 |
| 正文版心 | **铺满全宽（`full`）** | 不加居中限宽版心（用户明确选铺满全宽，与预览稿默认推荐不同，以用户定稿为准） |
| 正文字体 | **书卷衬线正文** | 正文与标题用 **`'Noto Serif SC', Georgia, serif`（思源宋体，本机已装字体文件 `NotoSerifSC-VF.ttf`）**；**代码块、行内代码、行号 gutter 保持等宽 `Consolas / JetBrains Mono` 不变** |
| 侧栏宽度 | **参考 248px** | 现有默认/持久化侧栏宽度机制沿用（本次不改默认宽度逻辑，保持用户已有侧栏宽度；新装默认宽度仍为原值或对齐 248px 由开发时核原值，不强制覆盖用户已存宽度） |
| 明暗开关（框架占位） | **必须包含、真实可用、持久化** | 两档：`light`（Claude 暖纸浅色，默认）与 `dark`（**Claude 暖墨深色 `#272623` + 陶土橘**，同一 Claude 体系的暗色变体；**不保留旧紫黑深色作为第三档**，守住「只做一版」原则） |

### 明暗开关入口与设置数量（需用户在拍板时一并确认的 1 个小点）
- **推荐方案（省事且顺手）**：设置面板「外观与侧栏」分类下新增第 **12 项**下拉设置 `界面明暗外观`（选项：`Claude 暖纸浅色（默认）` / `暖墨深色（框架占位）`），**同时**在副栏「实时预览」模式胶囊旁放一枚小太阳/月亮图标按钮，两者调用**同一个** `updateSettingAction({ colorMode })`。
  - 好处：设置从 **11 项变 12 项**（用户已在本次点名要求加明暗开关，视为明确拍板新增这一项）；平时在浅色下若想瞄一眼暗色占位效果，不用打开设置面板点一下小图标即可；而且直接预演后续主题框架的核心模式——**「设置状态只有一份，多个入口各自订阅并触发同一 action」**。
  - 「恢复默认」自动把明暗重置回浅色（`DEFAULT_SETTINGS.colorMode = 'light'`），随 `vault-state.json` 的 `settings` 字段持久化，重启后保持用户上次选择。
- **备选精简方案**：只在设置面板加这 1 项（设置同样 11 → 12 项），副栏不加小图标。用户若偏好副栏干净，回复时说一句即可。

---

## 二、5 项精简可行性预检（每项均有源码侦察 + 实测探针依据）

### 预检 1：样式现状有多散？能不能在不碰功能逻辑的前提下完成换肤？

**结论：能。颜色分布已摸清，词法扫描器与装饰纯规则可做到 100% 零改动。**

只读扫描 `src/renderer` 全部 49 个源码文件的结果：
- 共 **20 个文件**含 hex / `rgb()` 字面量（合计约 370 处），但其中 `configFormatHighlightRules.ts`、`devopsHighlightRules.ts` 里的 4 个 hex 是 **JSDoc 注释文字**而非颜色代码。
- 真正含样式色的文件集中在 **17 个文件**：
  - **8 个 Vue 组件**：`Sidebar.vue`（约 71 处色值，含文件树小图标彩色 hex 与 10 处 SVG `stroke="#..."` 属性）、`SidebarSearchPanel.vue`（约 50 处 + 1 处 SVG 属性色）、`SettingsModal.vue`（43 处）、`WindowTitleBar.vue`（38 处 + 3 处 SVG 属性色）、`App.vue`（23 处 + 3 处 SVG 属性色）、`EditorPane.vue`（20 处）、`QuickOpen.vue`（18 处）、`PromptDialog.vue`（16 处）。
  - **7 个编辑器 TS 文件**：`baseExtensions.ts`（`panelTheme` + `oneDark` 引用）、`extraLivePreview.ts`、`blockLivePreview.ts`、`inlineLivePreview.ts`、`searchSetup.ts`、`codeCopyButton.ts`（`baseTheme` 内紫霄渐变字符串）、`tabDragEngine.ts`（顶层拖拽浮层通过 JS 写死的 3 处内联颜色 `#2c2c38`/`#f0f0f5` 等——Chromium 的 `el.style.background = 'var(--x)'` 原生支持变量，改成变量字符串即可）。
  - **2 个全局 CSS**：`assets/main.css` 与 `assets/base.css`（`body` 背景色、滚动条默认色）。
- **巨大的现成红利（当年「占位色表」设计兑现）**：全软件 **43 个语言标签**的高亮全部只映射到 6 个语义角色类（`.lp-code-kw/.lp-code-str/.lp-code-cmt/.lp-code-num/.lp-code-const/.lp-code-special`）+ 角标 `.lp-code-lang`；它们的色值由 `extraLivePreview.ts` 读取 `syntaxTheme.ts` 的 `DEFAULT_SYNTAX_TOKEN_COLORS` 注入（**全局只有 `extraLivePreview.ts` 一处 import 该常量**）。因此只需把 `syntaxTheme.ts` 里 `DEFAULT_SYNTAX_TOKEN_COLORS` 的 7 个 hex 值改为 `'var(--syn-code-kw)'` 等 CSS 变量字符串（接口名与类型完全不变），**`extraLivePreview.ts` 该行代码不用改、14 个语言扫描器与 `pythonHighlightRules.ts`/`extraRules.ts` 等全部词法纯规则零改动**，43 种语言 + HTML/Vue 内嵌 `<script>`/`<style lang="scss">` 高亮立刻全部跟随主题变量！探针已实测内嵌 SCSS `$main` 变量在浅色下正确显示为 teal `rgb(28, 116, 114)`。

### 预检 2：换掉 `oneDark` 与 CM6 内部高优先级默认样式会不会踩坑？（本批探针最有价值的排雷区）

**结论：能做，四个隐藏大坑已全部在探针里踩出并验证了干净的解法（不用 `!important`）。**

1. **`oneDark` 必须整体退役换成「变量驱动的 Markdown HighlightStyle」**：
   - 现状 `baseExtensions.ts` 直接挂载 `oneDark`（它同时带了深底背景 `#282c34`、浅灰正文色 `#abb2bf` 和一组写死深底用的十六进制语法色类），`searchSetup.ts` 的 `searchDarkTheme` 与 `panelTheme` 还传了 `{ dark: true }`。
   - 实测源码确认 CM6 的 **`EditorView.darkTheme` 是「或运算」**：只要任何一个扩展传 `{ dark: true }`，整台编辑器就会被标为暗色基座（套用 CM6 自带的暗色基座规则）。因此正式实现必须把 `panelTheme`、`searchSetup.ts` 等处的 `dark: true` 全部改为 `false` 或直接移除（探针实测转换后 `view.state.facet(EditorView.darkTheme) === false`）。
   - 替换方案：`baseExtensions.ts` 移除 `oneDark`，改为新增的一个本地 `HighlightStyle.define`（例如直接放在 `baseExtensions.ts` 内，或建一个小模块 `editor/markdownHighlightStyle.ts`）+ `syntaxHighlighting(style, { fallback: true })`，所有 `color` 字段直接写 `'var(--md-heading)'` 等 CSS 变量。**探针已验证 CM6 原样把 `var(...)` 写进生成的 `<style>` 规则并正确解析为计算颜色**：源码模式下 `#` 等标记色实测 `rgb(163,155,142)`（暖石灰）、标题为墨色 `rgb(43,41,38)`，**不再漏 `oneDark` 深底亮色**，切回 Live Preview 也无残留。
2. **`drawSelection` 自绘光标与选区的两条特殊规则**（不实测必踩）：
   - **光标**：`drawSelection()` 会把 `.cm-content` 的 `caret-color` 设为透明（探针实测 `rgba(0,0,0,0)`），自己画 `<div class="cm-cursor">` 光标线。只改 `caretColor` 会让浅色下光标看不见或颜色不变！解法是在编辑器主题里给 **`.cm-cursor`** 设置 `borderLeftColor: 'var(--cm-caret)'`——探针实测浅色为陶土橘 `rgb(217,119,87)`，切深色后立即变为 `rgb(235,140,109)`。
   - **选区背景**：`drawSelection` 聚焦态选区默认规则是 **5 个类的高优先级深路径选择器**（`base.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground`），普通 `.cm-selectionBackground` 覆盖会输掉（探针第一次实测读到的是默认 `rgb(215,212,240)` 而不是我们的变量色）。解法：在 **`EditorView.theme`**（注入顺序在 `baseTheme` 之后）中用**完全相同的路径结构**写 `'& > .cm-scroller > .cm-selectionLayer .cm-selectionBackground'` 与 `'&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground'` 引用 `--cm-sel-bg` / `--cm-sel-focus-bg`——探针复测选中区域背景精确变为 `rgba(217,119,87,0.26)` 暖陶土半透明色，**零 `!important`**。
3. **正文衬线与代码等宽分离可行**：
   - 原 `panelTheme` 把 `.cm-content, .cm-gutter` 一起设为 `Consolas` 等宽。改为 `.cm-content` 用 `var(--cm-body-font)`（值为 `'Noto Serif SC', Georgia, serif`）、`.cm-gutters, .cm-gutter` 单独保持 `var(--mono-font)`（`Consolas, ...`）后，探针实测：`.cm-content` 与 `.lp-h1` 标题计算字体均为 `"Noto Serif SC", Georgia, serif`；`.lp-codeblock-line` 代码行、`.lp-code` 行内代码、`.cm-gutter` 行号计算字体**全部仍是 `Consolas` 等宽**（`.lp-codeblock-line` 与 `.lp-code` 自带 fontFamily 规则天然隔开，标题无代码时不受影响）。行号外框 `.cm-gutters` 也要一并赋变量，否则外层容器会残留 CM6 默认 `monospace`。

### 预检 3：明暗开关的「占位架构」怎么做才能真正方便后续主题框架？切换时会不会重建编辑器、闪屏或丢状态？

**结论：高可行，而且切换可以做到「零 CM6 事务、零编辑器重建、零缓存错位」——这是本预检最推荐的架构路线。**

- **核心机制：CSS 变量集中放在一份 token 样式表，挂点放在 `<html>` 的 `data-theme` 属性上。**
  - 新增 `src/renderer/src/assets/themeTokens.css`（在 `assets/main.css` 顶部 `@import './themeTokens.css'` 引入），里面按角色语义集中声明两套变量：默认 `:root, :root[data-theme="claude-light"]`（约 80 个变量，覆盖外壳背景/侧栏/文字三档/边框/强调色/图标色，以及编辑器 `--cm-*`、Live Preview `--lp-*`、代码高亮 `--syn-*`、源码 Markdown 标记 `--md-*`、搜索面板 `--search-*`、复制按钮 `--copy-btn-*`、拖拽浮层与右键菜单等），以及 `:root[data-theme="claude-dark"]`（同套变量的暖墨深色值）。同时设置 `color-scheme: light / dark` 让原生下拉框、滚动条、输入框自动匹配明暗。
  - 切换函数只做一件事：`document.documentElement.dataset.theme = mode === 'dark' ? 'claude-dark' : 'claude-light'`。
  - **为什么挂 `<html>` 而不是 `.app-shell` 或 `.cm-editor`**：侦察发现 `Sidebar.vue` 的文件右键菜单用 `<Teleport to="body">` 挂到了 `body` 直下，若变量挂在 `.app-shell` 内，Teleport 出去的右键菜单就继承不到！挂在 `<html>`（`:root`）上，整棵 DOM 树（包括 Teleport 弹窗、右键菜单、编辑器内 widget）全部自动继承。探针实测 body 下的模拟 Teleport 元素在切属性后立刻从 `rgb(255,255,255)` 变为深色 `rgb(45,43,40)`。
  - **为什么不用 `Compartment.reconfigure` 切编辑器主题**：因为 CSS 变量是在浏览器渲染层动态求值的，切换 `data-theme` **不需要向 CodeMirror 派发任何 transaction**，因此：
    - 不会触发 `updateListener`（不误判用户敲字、不触发自动保存或脏标记）；
    - 不碰撤销栈、不碰光标与选区、不碰滚动位置；
    - **绕开了 `editorStateCache` 缓存的 `EditorState` 跨标签恢复旧主题的坑**（`EditorPane.vue` 每个标签缓存一份 `EditorState`，如果用 Compartment 存主题，缓存恢复的旧 state 还要额外同步主题 compartment，徒增复杂度）！
  - **探针实测铁证**：在选中一段文本（selection 非空）后执行 `document.documentElement.dataset.theme = 'claude-dark'`，立即读取：① `view.state === stateBefore`（**状态对象引用严格相等，零事务**）为 `true`；② 文档字符串与选区 `anchor/head` 完全不变；③ 编辑器背景从 `rgb(250,249,245)` 变为 `rgb(39,38,35)`、代码块背景从 `rgb(241,238,231)` 变为 `rgb(30,29,27)`、关键字色从 `rgb(168,67,40)` 变为 `rgb(236,140,108)`；④ 切回浅色并做「实时预览 → 源码 → 实时预览」来回切换后，一切样式与字体仍正确恢复。实拍浅色与暗色两张真实 CM6 渲染截图经人工查看，排版整齐、对比舒适。
- **防启动闪色（FOUC）**：`main.css` 中 `body` 的背景/文字色也改为 `var(--cm-bg, #faf9f5)` / `var(--cm-fg, #2b2926)`（默认回退即浅色），加上 `:root` 默认就是 `claude-light` token，软件启动第一帧就是暖纸浅色，不会先闪一下旧紫黑再变浅。
- **对后续 `F-60` 主题框架的铺垫价值**：后续主题框架根本不需要推翻这套结构——要加一套新主题，只是往 `themeTokens.css` 里再加一段 `:root[data-theme="新主题名"] { ...同一组变量名... }`，并把设置项类型从 `'light' | 'dark'` 扩成主题枚举、提供主题列表下拉即可。**这就是「先把前端定下来，框架只做变量注入器」的理想形状。**

### 预检 4：浅色可读性与对比度怎么保证？现有高亮、荧光笔、搜索、复制按钮在浅色下会不会看不清？

**结论：已按 WCAG 对比度实测调参，浅色 10 项文字对比度全部 ≥ 4.5，暗色占位也变体齐全。**

- 直接把 VS Code Dark 高亮色放到奶油浅底上必然看不清（例如浅豆绿数字、浅蓝关键字在米白底上对比度仅约 2:1）。本预检用**半透明 alpha 逐层合成到实际底色后**再算 WCAG 对比度（不是拿未合成的 rgba 直接算）的探针脚本逐色实测：
  - 第一次试色中关键字 `#b84d2e` 在代码块暖沙底 `#f1eee7` 上实测为 **4.38**（差一点点不达 4.5），已调深为 **`#a84328`**，复测达 **5.18**。
  - **浅色最终 10 项实测对比度（全部 ≥ 4.5，标准正文级 AA 合格）**：
    - 普通正文（墨色 `#2b2926` on `#faf9f5`）：**12.83**；一级标题（思源宋体）：**13.77**；引用文字：**12.86**；
    - 代码关键字 `#a84328`：**5.18**；代码字符串（橄榄绿 `#466b28`）：**5.34**；代码注释（暖石灰 `#6f685c`）：**4.76**；代码数字（梅子色 `#8b459e`）：**5.26**；代码特殊变量（青碧 `#1c7472`）：**4.78**；
    - 行内代码（陶土深字 on 淡陶土底）：**4.79**；`==高亮==` 荧光笔（深墨字 on 暖琥珀底 `rgba(244,198,108,0.5)`）：**10.77**（注意浅色下荧光笔文字色不能再沿用深色的 `#fde68a` 浅黄，改为深墨字才看得清，已按此入 token）。
  - **暖墨深色（暗色占位）抽查**：代码关键字对比度 **6.85**、字符串 **8.42**、注释 **4.79**，均 ≥ 4.5。
- **各周边组件浅色实测结果**：
  - **Live Preview 组件**：引用竖线边框色 `rgb(217,119,87)`（陶土）、浅暖背景 `rgba(217,119,87,0.07)`；列表圆点陶土色；未勾选复选框为**白底 `#ffffff` + 暖灰细边 `rgb(179,170,155)`**（在米白纸面上清晰可见，不再是深色底框），已勾选复选框为陶土底 `rgb(201,95,61)` + 白勾；分割线 `#d4cec2` 暖灰细线。
  - **`Ctrl+F` 搜索替换面板**（用官方 `openSearchPanel(view)` 真实打开 DOM 测量）：浅色下面板背景暖沙 `rgb(240,237,230)`、输入框纯白 `rgb(255,255,255)`、按钮白底深字、标签文字对比度 **6.71**；切暗色后背景变 `rgb(44,42,39)`、聚焦输入框变深色变量色；关闭后 DOM 干净移除。搜索匹配高亮 `.cm-searchMatch` 与选中匹配背景也已全部改为 token 变量（不再用深紫 `rgba(167,139,250,...)`）。
  - **`F-42` 代码块复制按钮**：原写死的「紫霄玻璃渐变 + 深绿底浅绿勾」改为 `var(--copy-btn-*)` 变量后，浅色下与 Claude 预览稿一致变为**暖纸陶土小按钮**（陶土字 `rgb(181,78,49)` + 暖橘浅底渐变 + 陶土细边），绿勾成功态变为**浅绿底 + 深绿字 `rgb(45,117,59)`**（浅色下不再用浅绿字导致看不清），暗色下自动切换暖墨陶土色。
  - **文件树彩色小图标与 SVG 属性色**：`Sidebar.vue` 等有 17 处 `stroke="#..."` / `fill="#..."` 直接写在 HTML SVG 属性上，CSS 类颜色盖不住它们，必须一并改为 `currentColor`（由 CSS 类控色）或 `var(--...)`（Chromium 支持 SVG presentation 属性写变量，改 `currentColor` 最稳）；彩色文件/文件夹小图标在浅色下可用 `--icon-folder` / `--icon-md` 等变量调成更温润协调的暖色/柔和蓝绿，避免在米白纸面上荧光色刺眼（品牌云图标也可随主题用 `--brand-icon` 变量：浅色陶土橘、深色暖陶土或保留品牌紫由用户在验收时看效果拍板——预览稿中浅色品牌云为陶土橘，按预览稿执行）。

### 预检 5：设置持久化、老配置兼容、改动文件范围与测试风险可控吗？

**结论：完全可控。设置扩展点已全部定位并跑通真实源码规则探针；预估改动 21 个代码文件（1 新增 + 20 修改），零新依赖、不动主流程逻辑。**

1. **设置扩展的「手工枚举陷阱」（只改类型定义必出 bug，探针已实证）**：
   - 实测当前未改动的 `settingsRules.ts`：直接传入 `{ colorMode: 'dark' }` 时，`sanitizeSettingsPatch` 返回 **`{}`（白名单直接丢弃）**，`normalizeSettings` 也返回 `undefined`。
   - 因此新增 `colorMode: 'light' | 'dark'` 必须同步改齐以下 **5 处接线**（缺一不可）：
     1. `src/shared/settings.ts`：`ColorMode` 类型、`AppSettings.colorMode` 字段、`DEFAULT_SETTINGS.colorMode: 'light'`、`COLOR_MODES` 常量、注释 11 → 12 项；
     2. `src/main/services/settingsRules.ts`：**两处**都要加——`isFieldValueValid`（供 `sanitizeSettingsPatch` 白名单校验）**和** `normalizeSettings`（它内部是逐字段 `if` 手工赋值，漏加则读盘恢复时不生效！）；
     3. `src/renderer/src/workspace.ts`：也是 **3 处手工枚举**都要加——响应式 `workspace` 初始属性（约 102~113 行）、`applySettingsToWorkspace`（在此同步设置 `document.documentElement.dataset.theme`）、`snapshotSettings`（乐观更新快照，漏加会导致并发回滚时覆盖掉别的键！）；并在 `resetSettingsAction` 注释把「11 项」改为「12 项」；
     4. `src/renderer/src/components/SettingsModal.vue`：`items` 数组加入第 12 项（`group: 'appear'`、`kind: 'select'`），且 **`onSelectChange` 分支链必须加 `item.key === 'colorMode'` 分支**（现有 `else` 兜底会强转成 `defaultExpandMode` 类型，漏加会把明暗值传给默认展开层数导致校验报错！）；样式改 token。
     - （若选推荐方案加副栏太阳/月亮快捷图标：在 `EditorPane.vue` 副栏模式按钮旁加一个按钮，点击调 `updateSettingAction({ colorMode: workspace.colorMode === 'light' ? 'dark' : 'light' })`，随 `workspace.colorMode` 响应式自动同步图标与提示，无需改 `EditorPane` 的 Compartment 逻辑。）
   - **老配置兼容**：已在内存中用真实 `settingsRules.ts` + `settings.ts` 源码打原型补丁跑了 **7 项断言全绿**：① 键数 12；② 默认 `light`；③ 只有旧 11 键的老 `vault-state.json` 配置规范化后自动补 `colorMode: 'light'` 且其它自定义项（如 `livePreviewEnabled:false`、`autosaveDelayMs:2000`、`quoteRevealMode:'block'` 等）**一个都不丢**；④ `sanitizeSettingsPatch({colorMode:'dark'})` 正常通过；⑤ 5 种非法值（`'blue'`、`''`、`true`、`0`、`null`）全部被拒绝抛错；⑥ 持久化字段损坏时仅 `colorMode` 单独回退 `'light'` 不影响其它键；⑦ `mergeSettingsPatch` 合并明暗补丁不会覆盖并发修改的其它设置。主进程 IPC `saveSettings` 与 `getCurrentVault` 无需改签名（沿用现有 settings 对象透传）。

2. **精确代码文件改动清单（预计共 22 个代码文件：1 个新增 + 21 个修改；主进程业务只动 `settingsRules.ts` 这一个纯规则文件，preload 与 IPC 常量零改动）**：
   - **新增 1 个**：`src/renderer/src/assets/themeTokens.css`（集中声明 `claude-light` 默认浅色与 `claude-dark` 暖墨暗色两套完整 CSS 变量 token 表，供 `main.css` 通过 `@import` 引入）。
   - **修改 · 设置契约/规则/控制与全局样式（5 个）**：
     1. `src/shared/settings.ts`（新增 `colorMode` 字段、`ColorMode` 类型、`COLOR_MODES`、默认 `'light'`、注释 11→12 项）；
     2. `src/main/services/settingsRules.ts`（同步补 `isFieldValueValid` 与 `normalizeSettings` 两处 `colorMode` 分支）；
     3. `src/renderer/src/workspace.ts`（补初始属性、`applySettingsToWorkspace`（同时设 `<html data-theme>`）、`snapshotSettings` 三处与 12 项注释）；
     4. `src/renderer/src/assets/main.css`（`@import './themeTokens.css'`，`body` 背景/文字改 token 变量并带浅色默认回退、UI 字体栈加 `'Noto Sans SC'`）；
     5. `src/renderer/src/assets/base.css`（基础滚动条等深色字面量改 token 变量）。
   - **修改 · 编辑器与拖拽样式 token 化（8 个）**：
     6. `src/renderer/src/editor/baseExtensions.ts`（退役 `oneDark` 换本文件内变量式 `HighlightStyle` + `syntaxHighlighting`、`dark:false`、正文衬线/代码等宽分流、`.cm-cursor` 光标线与 `EditorView.theme` 同结构路径选区变量规则）；
     7. `src/renderer/src/editor/inlineLivePreview.ts`（行内代码、删除线、`==高亮==` 颜色换变量）；
     8. `src/renderer/src/editor/blockLivePreview.ts`（标题、引用、圆点颜色换变量）；
     9. `src/renderer/src/editor/extraLivePreview.ts`（复选框、分割线、代码块底色换变量，`DEFAULT_SYNTAX_TOKEN_COLORS` 引用不动）；
     10. `src/renderer/src/editor/searchSetup.ts`（搜索面板全部颜色换变量、`dark: true` 改 `false`）；
     11. `src/renderer/src/editor/codeCopyButton.ts`（`baseTheme` 紫霄玻璃改 `--copy-btn-*` 变量）；
     12. `src/renderer/src/tabDragEngine.ts`（拖拽浮层 3 处 JS 内联颜色改 `var(--...)`，其余逻辑零改动）；
     13. `src/renderer/src/editor/syntaxTheme.ts`（`SyntaxTokenColors` 接口不变，`DEFAULT_SYNTAX_TOKEN_COLORS` 的 7 个 hex 值改为 `'var(--syn-code-kw)'` 等变量字符串）。
   - **修改 · Vue 组件外观与 token 化（8 个）**：
     14. `src/renderer/src/App.vue`（根壳背景、底部状态栏、SVG `stroke`/`fill` 属性色变量化）；
     15. `src/renderer/src/components/WindowTitleBar.vue`（**静态标签样式改为悬浮圆点胶囊 `pill`**、`.drag-placeholder` 圆角与色适配胶囊、顶栏/品牌/窗口按钮/模式胶囊兜底样式变量化、SVG 属性色变量化；**`F-73`/`F-74` 的拖拽引擎挂载、事件与类绑定逻辑一律不动**）；
     16. `src/renderer/src/components/Sidebar.vue`（保留经典三段结构改暖纸材质、文件树选中态与工具行/分段按钮变量化、10 处 SVG `stroke` 属性色改 `currentColor`、彩色小图标协调、Teleport 右键菜单变量色）；
     17. `src/renderer/src/components/EditorPane.vue`（面包屑副栏、模式胶囊与编辑区背景变量化；**若用户拍板方案 A，副栏模式胶囊旁的小太阳/月亮快捷明暗按钮也加在本文件内，不额外增加文件数**）；
     18. `src/renderer/src/components/SidebarSearchPanel.vue`（全局正文搜索面板全部颜色与 SVG 属性色变量化）；
     19. `src/renderer/src/components/SettingsModal.vue`（声明第 12 项下拉、`onSelectChange` 补 `colorMode` 分支 + 全弹窗样式变量化）；
     20. `src/renderer/src/components/QuickOpen.vue`（`Ctrl+P` 快速找文件浮层变量化）；
     21. `src/renderer/src/components/PromptDialog.vue`（重命名/新建输入弹窗变量化）。
   - **零改动的部分（明确承诺守住）**：14 个 `*HighlightRules.ts` 语言扫描器、`pythonHighlightRules.ts`、`extraRules.ts`、`inlineRules.ts`、`blockRules.ts`、`codeCopyRules.ts`、所有 Markdown 显隐与语法树逻辑、自动保存/撤销/多标签状态逻辑、IPC 接口签名与 preload（`src/preload/` 零改动）、`electron-builder.yml`、`package*.json`（本次未拍板升版本、不加任何 npm 依赖）。

3. **测试与验收方案（正式开发阶段执行）**：
   - **纯函数单测**：`settingsRules`（含旧 11 键迁移、非法值拒绝、并发合并、恢复默认回浅色）、现有 `tabRules`/`codeCopyRules`/43 语言高亮纯规则全量回归零改动验证（`syntaxTheme.ts` 导出值改为 `var(...)` 字符串后若有测试直接断言色值 hex 需同步改为断言变量字符串或检查 token 表，开发时全仓搜测试引用并如实记录）。
   - **构建与静态检查**：`npm run build`（双端 typecheck）、改动代码 ESLint 与 Prettier check、IDE `ReadLints`。
   - **隔离真实软件 E2E（遵守交互测试三铁律，正常可见窗口、提前请用户留空档；独立 `--user-data-dir` 与临时仓库副本）**：
     - 默认浅色下检查外壳背景、侧栏材质、悬浮圆点胶囊标签激活态、思源宋体正文/标题与代码等宽分离、Python/JS/Vue/SCSS 代码高亮颜色变量命中、荧光笔/引用/复选框可读；
     - 通过设置面板下拉切换 `dark` 再切回 `light`，验证 `vault-state.json` 的 `settings.colorMode` 落盘值、重启软件后仍保持所选明暗、「恢复默认」后回到浅色且其它设置恢复默认；若有副栏快捷按钮，验证按钮与设置面板双向同步；
     - 切换明暗前后光标位置/选区/文档内容/撤销栈/标签顺序完全不变（零 CM 事务验证）；
     - `Ctrl+F` 搜索面板、`Ctrl+P` 快速找文件、设置弹窗、文件右键菜单（Teleport 到 body）、重命名弹窗在明/暗下均无残留深色块、文字对比度达标；
     - `F-42` 复制按钮悬停、点击复制（剪贴板备份与非破坏还原）正常，顶栏标签拖拽排序（`F-73`/`F-74`）在胶囊外观下依然丝滑、无空气墙；
     - 磁盘测试文件哈希不变、用户真实实例与安装版零触碰。

4. **风险与边界声明（先讲清楚免得后面误会）**：
   - **这是外观改版，不是主题商店**：本次只落地 Claude 这一套视觉（浅/暗两态是同一套 Claude 风格的明/暗 token 变体），不做在线主题市场、不做自定义 CSS 文件导入、不改磁盘 Markdown 文件内容；思源宋体依赖用户系统已安装该字体（已确认本机 `NotoSerifSC-VF.ttf` 存在；万一在别的没装思源宋体的电脑上运行，会自动回退 Georgia 衬线 + 系统默认中文字体，不会乱码或白屏，打包安装包也不额外捆绑几十 MB 字体文件）。
   - **行高与圆角微调防抖动**：思源宋体字面与 `Consolas` 不同，落到产品后要检查代码块首行行高（F-42 复制按钮高 19px 嵌在代码行内）、列表圆点与复选框垂直对齐，保证 `F-73` 拖拽与 `F-42` 按钮定位不回退。
   - **配色值微调空间**：以预览稿与本次实测对比度达标的色表为准（代码高亮 6 角色在浅色下换成暖色协调色，用户定稿预览时已见过类似暖色效果）；开发完成后请用户在真实软件里验收，若有某一处颜色看着不习惯可在色表 `themeTokens.css` 一行变量集中微调，这正是变量化的好处。

---

## 三、预检最终结论

- **能不能做**：**能做**。
- **可行性高不高**：**高**。核心机制（CSS 变量 token 集中表 + `<html data-theme>` 单点切换 + 不派发 CM6 事务）已经在真实产品扩展模块上打包实测通过，词法扫描器零改动，设置持久化链路规则探针全过，坑（`oneDark` 残留、`darkTheme` 或运算、自绘光标/选区优先级、设置手工枚举漏项）均已提前识别并验证了干净解法。

## 四、请用户拍板确认的 2 个点

1. **总体方案与明暗占位实现路线**：按本档案「只落 Claude 一版（浅 `claude-light` + 暖墨暗 `claude-dark` 两个变量态）、`<html data-theme>` + CSS 变量切换、设置扩为 12 项并持久化」执行。
2. **明暗开关的入口位置**（二选一，推荐 A）：
   - **A（推荐）**：设置面板「外观与侧栏」加第 12 项下拉 + 副栏「实时预览」胶囊旁加一枚小太阳/月亮快捷切换按钮（共用同一份状态）。
   - **B（更极简）**：只在设置面板加第 12 项下拉，副栏不加额外图标。
---

## 五、实现结果与测试复盘（2026-12-27）

### 5.1 落地内容摘要
- **集中色票表**：新增 `src/renderer/src/assets/themeTokens.css`，定义 `:root, :root[data-theme="claude-light"]`（默认 Claude 暖纸浅色）与 `:root[data-theme="claude-dark"]`（暖墨深色占位）两套 **150+ 个同名 CSS 变量**（外壳、顶栏、侧栏、弹窗、输入框、图标与品牌渐变、树引导线、胶囊标签、拖拽浮层、设置开关、搜索面板、编辑器 `--cm-*`、Live Preview `--lp-*`、代码高亮 `--syn-code-*`、源码标记 `--md-*`、CM 搜索面板 `--search-*`、F-42 按钮 `--copy-btn-*` 等），并设 `color-scheme` 使原生滚动条/下拉框同步明暗。`main.css` 首行引入，`:root` 默认即浅色防止启动闪色。
- **零 CM 事务换肤与第 12 项设置**：`workspace.ts` 的 `applySettingsToWorkspace` 写入 `workspace.colorMode` 并同步 `document.documentElement.dataset.theme`（`claude-light` / `claude-dark`）。切换只走浏览器 CSS 变量级联，**不派发任何 CodeMirror 事务**，不动光标/选区/撤销/草稿/缓存 `EditorState`。设置项 `colorMode`（`light` 默认 / `dark`）持久化进 `vault-state.json` 的 `settings`，「恢复默认设置」回浅色，旧 11 键配置自动迁移补默认浅色不丢其它键。
- **明暗开关三处入口（方案 A 完整落地并加顶栏兜底）**：① 设置面板「外观与侧栏」第 12 项下拉「界面明暗外观（主题框架占位）」（外观分类现 4 项，三类 5 + 4 + 3 = **12 项**）；② 副栏「实时预览 / 源码模式」胶囊右侧小太阳/月亮圆钮；③ 当 `showBreadcrumb=false` 副栏隐藏、模式胶囊挪到顶栏兜底时，顶栏模式胶囊旁也同步有小太阳/月亮圆钮。三处都调用同一个 `updateSettingAction({ colorMode })`，双向实时同步。
- **严格按用户视觉定稿落地**：默认 Claude 暖纸浅色（主画布 `#faf9f5`、侧栏 `#f0ede6`、陶土橘 `#d97757`）；**标签为悬浮圆点胶囊**（26px 高、999px 圆角、左侧常驻 5px 圆点槽位激活点亮带柔光晕，去掉标签内文档图标，激活切换文字零横向位移；`F-73`/`F-74` 拖拽引擎与浮层保留且拖拽浮层也是同风格圆角胶囊 + 圆点）；**侧栏保留经典三段结构**只换暖纸材质；**正文与标题思源宋体（`Noto Serif SC`）且铺满全宽**，代码块/行内代码/行号保持 Consolas 等宽；侧栏默认/回退参考宽度对齐 **248px**（已有持久化宽度的用户不覆盖）；`==高亮==` 浅色用深墨字暖琥珀底、代码关键字暖锈红 `#a84328`、复制按钮浅色暖纸陶土色/绿勾浅绿底深绿字、自绘光标与选区均为陶土色（`EditorView.theme` 同结构深路径胜出，零 `!important`）、`oneDark` 退役换 `var(--md-*)` 变量式 `HighlightStyle` 且所有 theme `dark: false`。
- **全部界面弹窗与右键菜单跟随变量**：`Sidebar.vue` 的 Teleport 右键菜单、`Ctrl+P` QuickOpen、设置面板、重命名/冲突输入弹窗、全局正文搜索、`Ctrl+F` CM 搜索替换面板全部改用 `var(--*)`；实现**色票表之外全部 Vue/CSS 零裸 hex 色值**。

### 5.2 测试与验证结果（全部通过）
- **纯函数单测**：`colorMode` 与侧栏宽度 14 项断言全过（默认 12 键、旧 11 键无损迁移、非法值拒绝、损坏字段独立回退、并发合并隔离、`{...DEFAULT_SETTINGS}` 12 键全过 `sanitizeSettingsPatch` 即「恢复默认」可用、`normalizeSidebarWidth` 默认 248 与夹紧 160~600）。
- **零改动与回归审计**：`git diff` 核对确认 **14 个 `*HighlightRules.ts` 语言扫描器、`pythonHighlightRules.ts`、所有装饰/复制纯规则与 `src/preload/` 零改动**；43 个语言别名可达 + `S4.md` 多光标/多视口 1007 组 CM6 混合 `Decoration.set`/`RangeSetBuilder` 压测全过；**CSS 变量引用闭环审计**确认 51 个渲染端文件中每一个 `var(--xxx)` 都有定义。
- **构建与静态检查**：`npm run build`（双端 typecheck + electron-vite）、全部改动文件 ESLint 与 Prettier、IDE `ReadLints` 全部通过。
- **隔离真实软件可见非最小化窗口 E2E（两轮进程 + 专项拖拽轮，独立 `--user-data-dir` 与临时仓库，测试前后核验磁盘文件 SHA256 不变、进程 exit 0、0 未捕获异常）**：
  - 老配置迁移为浅色默认、侧栏实测 248px、12 项设置、圆点胶囊标签样式与圆点颜色、品牌渐变 `<stop>` 变量解析正确、自绘光标与选区颜色精确命中；
  - 副栏小太阳按钮切暗 → 设置面板第 12 项下拉值同步为 `'dark'` → 下拉改回 `'light'` 页面立即变浅（双向同步实测通过）；
  - Teleport 右键菜单浅色白底、暗色深暖底正确；`Ctrl+P`、全局正文搜索命中高亮、`Ctrl+F` 搜索面板浅色配色全部正确；
  - 切到暗色后关闭软件核验 `vault-state.json` 落盘 `settings.colorMode === 'dark'`；重启后自动恢复暗色；点「恢复默认设置」回到浅色且 12 项全部恢复默认；
  - 隐藏面包屑后顶栏兜底的明暗快捷按钮可双向切换，恢复面包屑后副栏按钮回来；
  - `F-42` 浅色复制按钮悬停出现、陶土字色命中、点击复制纯 Python 代码入剪贴板且变深绿字绿勾；`F-73`/`F-74` 在胶囊外观下拖拽非激活标签（规则 A 当前阅读不变）、浮层为 999px 圆角暖纸胶囊、二次快速拖入右侧空白排最末、零残留浮层与占位；
  - 已截取真实软件浅色与暗色全界面截图人工复核，视觉干净协调。收尾 `--win-close-hover-bg` 收进 token 表后已重跑 `npm run build` 与 ESLint 通过。

---

## 六、实际结果与预检偏差（如实记录）

1. **代码文件数偏差（22 → 24 个产品代码文件）**：预检预估 `1 新增 + 21 修改 = 22`；实际为 **`1 新增 + 23 修改 = 24` 个产品代码文件**。多出的 2 个文件是：
   - `src/shared/vault.ts`：把契约注释「当前共 11 项」同步改为「12 项」（纯注释同步，零逻辑变化）；
   - `src/main/services/vaultService.ts`：将 `normalizeSidebarWidth` 的默认回退参数从 `256` 改为用户定稿参考宽度 `248`（与前端 `App.vue` 双击复位宽度、`workspace.ts` 初始宽度同步；用户已持久化保存的宽度仍优先读取不受影响），并已补纯函数单测。
   - 其余 `HighlightStyle` 直接放在 `baseExtensions.ts` 内（未额外新增文件），明暗按钮放在已列出的 `EditorPane.vue` 与 `WindowTitleBar.vue` 内（未额外新增 Vue 文件）。14 个语言扫描器与 preload 零改动的承诺完全兑现。
2. **明暗快捷按钮比预检多覆盖了一处顶栏兜底位置**：预检只写了副栏模式胶囊旁按钮；开发时发现 `showBreadcrumb=false` 时模式胶囊按既有铁律挪到 `WindowTitleBar.vue` 顶栏右侧兜底显示。为保证「隐藏副栏也能一键切明暗」，在顶栏兜底区同步加了同一个明暗按钮（三处入口共用同一状态），E2E 已验证隐藏/恢复副栏来回切换正常。
3. **胶囊标签结构精简带动拖拽浮层微调**：为贴合预览稿 `pill` 形态，静态标签去掉了小文档图标（改为 CSS `::before` 常驻圆点槽位），`tabDragEngine.ts` 的 `createFloatCard` 也同步改为插入圆点指示、去掉文档图标克隆，圆角/底色/阴影/边色全部改用 `--drag-float-*` 变量；拖拽算法与事件监听零改动。
4. **品牌图标与少量细节色微调**：品牌「紫霄星环」SVG 的 5 个渐变 `<stop>` 原来写死蓝/黄/粉霓虹环与纯白云朵，在浅色奶油纸底上发白看不清，改为 `style="stop-color: var(--brand-...)"` 变量驱动（浅色为柔和暖陶土金环 + 陶土云朵，暗色为暖金环 + 暖白云朵）；工具栏多色小图标与文件/文件夹图标色改成语义 token；代码块圆角 token 浅色设为 `9px`（原 `6px`）更贴 Claude 卡片语言。
5. **测试过程中的脚本与剪贴板插曲（与产品逻辑无关，如实披露）**：
   - E2E 首轮挂在 PowerShell `Get-Clipboard` 无重试机制（撞上系统剪贴板占用/用户电脑息屏时段）与窗口枚举 PowerShell 闭包变量作用域写法，产品进程本身均正常启动并 exit 0；随后改用独立 Electron 剪贴板小助手（隐藏窗口 + Chromium 自带重试）继续测试。
   - **剪贴板测试对用户数据的影响（已向用户如实说明并致歉）**：调试剪贴板助手期间，调试脚本曾往系统剪贴板写入测试串 `"hello-clip-test-123"`（19 字符），覆盖了用户测试前复制的内容；更早一次读到的约 170 字符用户原文快照在其临时备份文件中被后续测试 `finally` 清理脚本误删，因此**用户测试前的原剪贴板文本最终未能恢复**。后续持久备份文件里保存的 19 字符经核对字符编码实为该测试串而非用户原文。产品代码本身未加入任何测试后门，`F-42` 复制纯代码功能已实测准确；此教训已沉淀进长期记忆（以后剪贴板写测试必须先做成功的多重持久化原文快照，成功还原并逐字节核验前绝不删备份文件）。
   - 第二轮重启后测试拖拽最初未通过，原因是测试脚本忽略了「重启默认只恢复最后激活 1 个标签」的产品设定、未补开标签就取 `tabs[2]`（`undefined`）；单独补写开了 3 个标签的专项拖拽脚本后，拖拽排序、规则 A、胶囊浮层与二次连拖全部通过。
6. **版本与 Git 状态**：开发刚完成时按攒批规则版本号暂保持 `3.1.0` 留本地；同日（2026-12-27）用户拍板「这是一次比较大的更新，先提交一次 git，升级第二位版本号，就用 3.2.0 吧，不用 Release」，已升版本号至 `3.2.0` 并以**纯版本控制**形式提交推送 `main` 与附注 tag `v3.2.0`（未建 GitHub Release、未传安装包，线上最新安装包 Release 仍为 `v3.0.0`；提交哈希以 `git log -1` 与远端 tag 指向为准，不在本文自引用）。
