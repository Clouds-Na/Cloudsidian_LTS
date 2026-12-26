# F-65 HTML 与 Vue 代码块内嵌 `<style>` CSS 高亮联动

> **状态**：已完成
> **日期**：2026-12-25
> **关联需求池**：`F-65`（承接已发布于 `v2.8.1` 的 `F-63` HTML/Vue 与 `F-64` CSS 两套内文高亮能力，将预留的内嵌位置接通）

## 一、精简可行性预检摘要（已实测基线探针）

- **背景与范围（用户 2026-12-25 拍板）**：用户提出把 `<template>`/HTML 代码块里的 `<style>` 内部也亮出 CSS 颜色（`<template>` 本身含于 Vue 代码块内；HTML 块与 Vue 块都接通）。本轮用户已明确「我们把这个给做了吧」授权直接实施。
- **做什么 / 不做什么**：
  - **做**：在 HTML（`html`）和 Vue（`vue`）代码块中，遇到非自闭合、已闭合开标签的 `<style ...>`（如 `<style>`、`<style scoped>`、`<style lang="css">` 等）时，把开标签 `>` 到匹配 `</style` 之间的内嵌正文切片交给**已上线验证的 `computeCssTokens`**（`styleDataHighlightRules.ts`）扫描，加上偏移生成颜色 `mark` 区间。原有 `<style>` 标签名蓝与属性名亮青规则不变；闭合 `</style>` 后紧跟的 HTML/模板标签恢复 HTML 配色；未闭合 `<style>`（打字中未写 `</style>`）安全上色到当前代码块末尾（绝不越出 `CodeText`）。
  - **不做**：XML 代码块（`xml`）中的 `<style>` 仍按普通 XML 标签处理（`hasEmbeddedScriptStyle` 对 XML 为 `false`，行为零变化）；`<script>` 现有内嵌规则不变；不新增设置开关，跟随 Live Preview 总开关；不加新颜色（继续复用 `syntaxTheme.ts` 六色表）。若 `<style lang="scss">` / `lang="less"` 出现，第一版统一按基础 CSS 规则上色（其中 `$变量`、行首 `//` 注释等 SCSS/Less 专属语法不作专门识别，写进手册已知边界）。
- **落点（全部在界面层）**：
  - 只改 `src/renderer/src/editor/markupHighlightRules.ts` 一个产品代码文件：import `computeCssTokens`（底层纯模块，仅 `import type` 引用 `clikeHighlightRules.ts`，依赖方向 `styleDataHighlightRules` ← `markupHighlightRules` ← `pythonHighlightRules` **单向无循环依赖**），在第 6 步已有的 `<style>` 内嵌区间 `[j, innerEnd)` 计算处补上 CSS token 偏移合入分支。
  - `pythonHighlightRules.ts`、`extraRules.ts`、`extraLivePreview.ts`、`syntaxTheme.ts` 均**零改动**；零新增 npm 依赖；不碰主进程与配置。
- **关键难点与防线（探针与单测覆盖）**：
  1. **闭标签 `</style>` 与区间不重叠**：严格沿用现有 `!isClose && tagClosed && !selfClosed` 判断（防闭合 `</style>` 被当开标签吞后文）；外层 `i` 直接跳到闭合标签起点 `match.index`，内嵌 CSS token 只产生于 `[j, innerEnd)`，与外层标签名/属性区间在物理位置上不相交，末尾再经统一排序去重防线。
  2. **`<script>` 字符串里的 `<style>` 字样不误触**：扫描器是单向从左到右的，遇到 `<script>` 开标签时已整体跳过到 `</script>`，所以 JS 代码或字符串里写的 `"<style>"` 不会被外层 HTML 循环看见。
  3. **`<style>` 内 CSS 注释里写 `<div>` 不误染 HTML**：内嵌正文完全交给 `computeCssTokens`，其内部只认 CSS 词法（`/* */`、`url()`、属性冒号判据），不跑 HTML 标签扫描。
  4. **已知极罕见边界（与 `<script>` 一致）**：CSS 注释或字符串字面量里若手写含 `</style>` 原文的文本会按闭合标签提前结束内嵌，如实写入手册边界。
- **配色与依赖**：复用现有方案 C 六色表（配色免问规则），**零新增 npm 依赖**。
- **验收计划**：在 `D:\Thrid_D\dev-test-vault\S4.md` 第 7 节 `### 8.` 前新增 HTML 内嵌 `<style>` 综合演示块（原有 Vue 块的 `<style scoped>` 内 CSS 也会自动点亮可直接对比）；跑 Node 纯函数单测（含原 15 种语言回归与 Decoration 压测）、`npm run build` + ESLint、隔离环境真实软件 E2E（验证 HTML 与 Vue 的 `<style>` 内 CSS 真实计算颜色、`url()`/伪类/注释表现、闭合后恢复 HTML、未闭合 `<style>` 上色、XML `<style>` 不染内部、源码模式开关与磁盘纯净），最后同步全部持久化文档。
- **结论**：能做，**可行性高**。只是把预留跳过位置换成调用已验证上线的纯函数扫描器并加上偏移（约 8 行代码改动），依赖单向无环，无未知技术盲区。

## 二、关键实现与验收边界

- 变更文件：`src/renderer/src/editor/markupHighlightRules.ts`（唯一产品代码变更文件）。
- 样本文件：`D:\Thrid_D\dev-test-vault\S4.md`（外部测试库，不入 git）。
- 持久化文档：《备忘录.md》（新增 `F-65` 标 `已解决`、Git 未提交状态行更新、`markupHighlightRules.ts` 职责描述补内嵌 CSS）、《使用手册.md》（第四章 HTML/Vue 与 CSS 内嵌说明更新 + **第八章第 8 条把「`<style>` 内部 CSS 暂不着色」旧边界改准**）、《README.md》（若提及内嵌范围顺手补准）、本档案复盘与长期记忆。**本轮不升版本号（保持 `2.8.1`）、未经用户发话不 git commit/push。**

## 三、实际结果与预检偏差

### 结果（全部达成）

- **代码改动（严格只改了 `markupHighlightRules.ts` 一个产品文件，预检承诺完全兑现）**：
  - import 底层纯模块 `computeCssTokens`（来自 `styleDataHighlightRules.ts`，无循环依赖）；
  - 第 6 步已有的 `<style>` 内嵌区间 `[j, innerEnd)` 处新增 `else if (tagName === 'style' && innerEnd > j)` 分支，切片交给 `computeCssTokens` 并把偏移 `j` 加回各 token 区间；外层 `i = match ? match.index : n` 跳到闭合标签起点继续 HTML 扫描，保证闭合 `</style>` 只染标签名、后续 HTML 恢复染色、未闭合 `<style>` 安全染到 `CodeText` 末尾；
  - 顺带更新了文件顶部与 `hasEmbeddedScriptStyle` 字段注释以匹配新行为。`pythonHighlightRules.ts`、`extraRules.ts`、`extraLivePreview.ts`、`syntaxTheme.ts` **零改动**。
- **测试样本 `D:\Thrid_D\dev-test-vault\S4.md`**：在第 7 节 `### 8.` 之前新增「F-65 HTML 内嵌 `<style>` 样式高亮测试」块（含 CSS 注释藏 `color: blue`、`@media` 与 `.hero:hover` 伪类、`#fff` 颜色、`url(https://...)`、闭合 `</style>` 后紧跟 `<p class="after-style">` 验证恢复 HTML）；原有 Vue 演示块内的 `<style scoped>` `.card { color: red; ... }` 未改一字，作为「以前不染现在自动点亮」的天然对照。
- **测试全部通过**：
  - 纯函数单测 6 组一次全过（产品代码零修改）：HTML `<style>` 内嵌属性/颜色/url/注释与标签本身 `scoped` 属性并存、闭合后 `<p>` 恢复 HTML；Vue `<style lang="scss">` 按基础 CSS 上色、`<script>` 字符串里写 `"<style>"`/`"</style>"` 不干扰后续 `<style>` 边界；`<style>` 内 CSS 注释里的 `<div>` 不被当 HTML 标签染、未闭合 `<style>` 正常上色到块尾；XML `<style>` 内 `color` 保持不染（XML 行为零变化）；直接抽取 `S4.md` 新 HTML `<style>` 块与原 Vue 块断言内嵌 CSS 已上色；原 CSS/JSON/Python 回归与 Lezer 集成 `marks`/`replaces` 零交集及 `Decoration.set`/`RangeSetBuilder` 压测通过。
  - `npm run build`、Prettier 后 ESLint（0 error 0 warning）、ReadLints 全过。
  - 隔离真实软件 E2E 4 场景全过：① HTML `<style>` 内 CSS 颜色精确匹配方案 C RGB（`color`/`font-size` 亮青、`#fff` 浅豆绿、URL 整段暖橘无注释绿、注释内 `color` 不亮青），闭合后 `<p>` 恢复 HTML 标签蓝与属性亮青；② S4 原 Vue 块 `<style scoped>` 内 `.card` 行的 `color`/`font-size` 成功变为亮青、`14` 变数字色且单位 `px` 保持浅色（直观证明新增联动生效）；③ 光标点击进 `<style>` 内部时首行 `html` 语言围栏露出且 CSS 属性色保持亮、未闭合 `<style>` 测试文件内 `padding` 正常上色；④ XML `<style>` 内 `color` 不染 special 而 `style` 标签名仍染蓝、源码模式切换关键字色清零与恢复、磁盘 `S4.md` 字节零改动。用户原运行实例进程全部存活，临时目录已清理。
- **文档同步**：《备忘录.md》新增 `F-65` 并标 `已解决`、Git 状态行更新、6.9 旧预检摘要 `<style>` 处补注已由 F-65 接通；《使用手册.md》第四章与第八章 `<style>` 旧边界全部改准；《README.md》内嵌说明补准。

### 与预检方案的偏差（产品实现零偏差，测试脚本修正 2 处自身断言笔误）

- **产品实现与预检方案完全一致**（只改 `markupHighlightRules.ts` 一处核心扫描逻辑、零新增依赖、XML 不变）。文档中提到的 `lang="scss"` 按基础 CSS 规则上色也在单测中覆盖验证。
- **测试脚本自身修正（非产品缺陷）**：E2E 第 3 场景曾把 HTML 代码块激活时露出的首行围栏误写成 ```` ```style ````（实际代码块围栏语言是 `html`，`style` 只是块内标签名）；第 4 场景在只含 XML `<style>`（内部无 special 属性色）的测试文件里断言切回实时预览后 `special > 0`（改为断言标签名 `keyword` 在源码模式归 0、实时预览恢复 >0）。修正后 4 场景全过。

### 发布记录（2026-12-26）

- 用户发话将本功能作为 **`v2.8.2`** 小版本按**纯版本控制**发布（版本号升至 `2.8.2`、详细中文说明 commit + 中文附注 tag `v2.8.2` 推送远端 `main` 与 tag，**不建 GitHub Release、不传安装包**）。
- 同批按用户 2026-12-26 新拍板执行两项仓库纪律：① **多攒几个新功能再一起 Git**，每次准备 commit/push 前先向用户简要汇报本地已攒了多少个新功能；② 用户手写的 `经验.md` 与本地记忆导出目录 `项目记忆/` 写入 `.gitignore` **永不提交**（`经验.md` 已用 `git rm --cached` 移出 Git 索引，本地磁盘原文件 SHA256 校验不变）。
- **v2.8.2 发版前复验（全部通过）**：纯函数单测 133 条断言全过（15 语言别名与规范角标、防重叠、F-65 HTML/Vue `<style>` 与 XML 隔离与 `S4.md` 真实样本、CM6 `Decoration.set`/`RangeSetBuilder` 合法性）；`npm run build`（双端 typecheck + 三端构建）退出码 0；ESLint 退出码 0，改动代码 Prettier 检查通过（`README.md`/`使用手册.md`/`备忘录.md`/`docs/architecture.html` 在 HEAD 原版即未通过 Prettier 表格宽度格式化，沿用项目惯例不强刷以免污染 diff）；隔离环境真实软件 E2E 全过（临时库 + 独立 `--user-data-dir`：状态栏 `Cloudsidian v2.8.2`、HTML `<style>` 内 `color` 亮青 `rgb(79, 193, 255)`、`#fff` 数字色 `rgb(181, 206, 168)`、`url()` 暖橘 `rgb(206, 145, 120)`、注释内 `color` 不漏染、闭合 `</style>` 后 HTML 恢复、未闭合 `<style>` 上色、源码模式切换与恢复、磁盘笔记字节不变、测试子进程退出码 `0`，用户已打开的软件实例全程未触碰）。
