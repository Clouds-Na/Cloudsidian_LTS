# F-80-1 设置 Schema 与 ThemeEngine 自举可行性预检

> **状态**：已完成（预检与正式实现、测试、复盘均已闭环；已随 v4.0.0 纯版本控制发版入库）
> **所属主需求**：`F-80`（V4.0.0 框架：渲染层领域模块化与主题/设置引擎框架升级）第 1 阶段从需求
> **预检日期**：2026-12-27
> **预检纪律**：全程在仓库外暂存目录构建 12 个蓝本文件副本 + 真实临时镜像 `src/` 副本打包，**磁盘 `src/` 产品代码零改动、版本号未升（仍 `3.3.0`）、未 git**。测试用系统临时目录、独立 `userData` 与临时测试仓库，未碰剪贴板与真实库 `D:\笔记`。

## 一、目标与范围（用户拍板方案 B 的第 1 阶段）

「内部换发动机，外观照原样」：引入声明式 `SettingsSchema` 收编设置默认值/校验/UI/类型转换，同时建立 `ThemeEngine` 与三维解耦参数（`baseMode` / `themeId` / `accentColor`），让内置 Claude 浅/深色主题作为 Token 包走新引擎自举。第 1 阶段**不新增外观切换新 UI**（主题下拉、色盘 UI、`system` 跟随系统留待第 4 阶段解冻 `F-60`），用户可见的界面外观与 12 项设置行为保持零变化。

## 二、5 项精简预检

### 1. 设置 Schema 能否安全收编现有 12 项而不破坏 31 处组件读取？
- **真实引用基线**：`workspace.<设置字段>` 在 `workspace.ts` 之外被组件读取 **31 处**（`EditorPane.vue` 15、`WindowTitleBar.vue` 9、`SidebarSearchPanel.vue` 3、`Sidebar.vue` 2、`App.vue` 1、`QuickOpen.vue` 1），`SettingsModal.vue` 另有动态 `workspace[item.key]`。
- **稳妥方案**：`workspace` 初始字段用 `...DEFAULT_SETTINGS` 从 Schema 展开，保留 `workspace.livePreviewEnabled` 等 12 个可见字段属性（外部 31 处读取零改动、热切换响应保持正常）；新增隐藏字段 `themeId`、`accentColor` 也在 `workspace` 上但不在面板渲染。
- **消除手抄**：`snapshotSettings()` 与 `applySettingsToWorkspace()` 改为按 `SETTINGS_SCHEMA` 循环读写（`Record<keyof AppSettings, unknown>` 类型视图赋值），不再逐字段手写；`themeEngine.apply` 自带参数签名缓存，设置未变时不重复改 DOM。
- **面板口径**：可见设置项从 Schema 的 `visibleInPanel: true` 过滤，仍为 **12 项（editor 5 / appear 4 / vault 3）**；持久化存储字段为 **14 个**（`colorMode` 替换为 `baseMode`，另增隐藏 `themeId` 与 `accentColor`）。手册届时同步写明「可见 12 项 / 存储 14 字段」两层口径。

### 2. `colorMode → baseMode` 迁移与 `updateAppState` 浅合并是否无损？
- `updateAppState` 实测对 `settings` 子对象做浅合并（`{ ...current.settings, ...patch.settings }`），局部补丁不丢兄弟字段；但磁盘上旧的 `colorMode` 键不会被自动擦除。
- 蓝本规则：`baseMode` 的 `fromRaw` 优先级为「`raw.baseMode` 存在则用 `baseMode`，否则读旧 `raw.colorMode`，都没有回默认 `'light'`」；`normalizeSettings` 只输出 Schema 声明的 14 个键（不输出 `colorMode`）；`sanitizeSettingsPatch` 忽略写入补丁中的旧 `colorMode`。
- **实测验证（真实临时 JSON 与重载）**：旧配置 `colorMode: 'dark'` 启动正确显示暗色；切浅色写入 `baseMode: 'light'` 后，即使磁盘仍残留 `colorMode: 'dark'`，重启/页面重载也正确显示浅色；`lineWrapEnabled: false`、`quoteRevealMode: 'block'` 等非默认兄弟设置完整保留；5 路并发 `saveSettingsInState` 不同字段合并不丢项；非法 `accentColor` 被 `sanitizeSettingsPatch` 抛错拒绝。

### 3. ThemeEngine 三层 `<style>` 注入能否压过静态 CSS 并支持外部主题缺变量兜底？
- **CSS 特异性排雷（预检抓出的关键细节）**：现有 `themeTokens.css` 选择器 `:root[data-theme='claude-light']` 特异性为 `(0,2,0)`。若注入层用普通 `:root`（特异性 `(0,1,0)`），即使 `<style>` 排在后面也会**输给**静态 CSS！
  - **定型解法**：保留 `themeTokens.css` 不动（作启动首帧静态底色防闪屏与最终兜底），`ThemeEngine` 注入的三层样式统一使用 `:root[data-theme]`（特异性同为 `(0,2,0)`，且 `<style>` 节点固定按顺序 `appendChild` 在 `<head>` 末尾，后写覆盖先写）。
- **三层固定顺序与内容**：
  1. `<style id="cs-theme-base">`：基础明暗完整兜底 Token 包（浅色 249 / 深色 249 变量）。
  2. `<style id="cs-theme-tokens">`：当前 `themeId` 主题包的对应明暗 Token + 可选 `cssText`（外部主题 CSS 文本）。
  3. `<style id="cs-theme-overrides">`：`accentColor` 非空时由纯函数 `deriveAccentTokens` 推导的 8 个 `--accent` 族变量（为 `null` 时注入空内容，不碰默认配色）。
- **249 / 246 变量差真相**：暗色块原本少的 3 个变量只是 `--ui-font`、`--serif-font`、`--mono-font`（写在浅色块 `:root` 共用段中）。生成 `builtinClaude.ts` 时把暗色定义为 `{ ...light, ...darkOverride }`，浅/深两套均为 **249 个变量对称**，并有单测逐一比对 `themeTokens.css` 防漂移。
- **CSP 验证**：`index.html` 的 CSP `style-src 'self' 'unsafe-inline'` 允许内联 `<style>`；实测主题包携带的 `cssText`（如 `.cm-content { letter-spacing: 0.5px }`）正常生效并在切回内置主题后消失。未来 `F-60` 外部主题 `.css` 文件应由主进程读成文本交引擎内联注入，不用 `<link href="file://...">`（CSP `'self'` 会限制非应用目录路径）。
- **同步保留 `<html data-theme="claude-light|claude-dark">` 属性**：沿用现有外部检查习惯（全仓实测除 `themeTokens.css` 外无组件依赖 `[data-theme]` 选择器）。

### 4. 类型安全、接口契约与回滚是否受控？
- **循环依赖排雷（真实运行时抓出的真 Bug）**：初版蓝本在 `settings.ts` 末尾写了 `export { DEFAULT_SETTINGS } from './settingsSchema'`，而 `settingsSchema.ts` 又从 `settings.ts` 导入 `BASE_MODES` 等运行时常量，构成**循环依赖**。Node 单测因 CommonJS 加载顺序碰巧没炸，真实 Vite/Rolldown 打包运行时报 `Cannot read properties of undefined (reading 'includes')`。
  - **修复定型**：`settings.ts` 改为纯叶子模块（只导出类型与常量，**不 import/re-export `settingsSchema`**）；`settingsSchema.ts` 单向依赖 `settings.ts`（DAG 无环）；`workspace.ts` 从 `settingsSchema` 导入 `DEFAULT_SETTINGS`。修复后真实打包运行 13/13 全过。
- **类型检查实测**：12 个蓝本文件在内存通过真实 `tsc`（`tsconfig.node.json`，精确读入 3 个主/共享暂存文件）与 `vue-tsc`（`tsconfig.web.json`，精确读入 11 个渲染/共享暂存文件），**均 0 错误**；注入类型错误与删除 `baseMode` 字段的两个反例均被编译器准确报错拦截（校验了补丁文件确实被读入，未测空气）。
- **回滚实测**：`updateSettingAction` 原有的乐观更新 + 失败按键回滚逻辑在新 `snapshotSettings` 循环下完好工作——模拟主进程写盘失败时切换 `baseMode`，内存 `baseMode` 与界面画布颜色一并回滚原样，并显示「设置保存失败」提示。

### 5. 改动面、测试成本与对后续阶段的影响
- **改动文件精确 12 个代码文件（新增 6 + 修改 6）**；主进程 `ipc` / `preload` / `vaultFs.ts` / `vaultService.ts` / `main.ts` / `themeTokens.css` **全部零改动**，无新增 npm 依赖。
- **切主题零 CM 事务实测**：用探针记录编辑器真实输入未保存草稿后的 `view.state` 引用，明暗往返切换后 `view.state === beforeState` **严格相等**（不发任何 CM 事务）、光标 anchor 不动、未保存草稿与标签脏点原样保留；43 语言代码高亮颜色随变量正常显示。
- **风险可控、不阻塞第 2 阶段**：为第 2 阶段 `settingsStore` 预留单一设置源雏形（Schema 统一入口），但不提前改其它 5 个领域。

### 结论
**能不能做：能做。可行性高不高：可行性很高。** 12 个蓝本文件已在仓库外完整写出，并通过单测、真实持久化测试、`tsc`/`vue-tsc` 严格类型检查以及正常可见窗口真实 IPC/真实组件运行时 E2E（13/13 全过，进程 `exit 0`）。

## 三、正式开发计划改动的精确 12 个代码文件

### 新增 6 个
1. `src/shared/settingsSchema.ts`：`SETTINGS_SCHEMA`（14 项，含 `visibleInPanel`/`validate`/`fromRaw`/`parseSelect`）、`DEFAULT_SETTINGS` 生成、`getVisibleSettingsSchema`、`isSchemaFieldValueValid`、`normalizeSettingsBySchema`、`buildSelectPatch`（非法值抛错，彻底消灭 `else` 强转 `defaultExpandMode`）。
2. `src/renderer/src/core/theme/themeTypes.ts`：`ThemePack`、`ThemeApplyParams` 接口。
3. `src/renderer/src/core/theme/themes/builtinClaude.ts`：由 `themeTokens.css` 提取的浅/深各 249 个 Token 包（正式实现加防漂移单测）。
4. `src/renderer/src/core/theme/themeRegistry.ts`：`registerTheme` / `getTheme` / `listThemes` / `validateThemePack`，启动自举注册内置 Claude 包。
5. `src/renderer/src/core/theme/themeEngineRules.ts`：纯函数 `resolveEffectiveTheme`、`serializeTokensToCss`、`deriveAccentTokens`（含 WCAG 对比度 ≥4.5 自动混色）等。
6. `src/renderer/src/core/theme/themeEngine.ts`：`ThemeEngine` 类与单例 `themeEngine`（管理三层 `<style>` 节点与签名缓存）。

### 修改 6 个
7. `src/shared/settings.ts`：纯叶子类型与常量模块；`BaseMode`（替代 `ColorMode`）、`BASE_MODES`；`AppSettings` 含 `baseMode`/`themeId`/`accentColor` 共 14 键；**不 re-export Schema（防循环依赖）**。
8. `src/main/services/settingsRules.ts`：`normalizeSettings` / `sanitizeSettingsPatch` 委托 Schema 规则，导出签名不变。
9. `src/renderer/src/workspace.ts`：从 `settingsSchema` 导入 `DEFAULT_SETTINGS` 与 `SETTINGS_SCHEMA`；初始设置属性 `...DEFAULT_SETTINGS`；`snapshotSettings`/`applySettingsToWorkspace` 改 Schema 循环并调 `themeEngine.apply`。其余动作函数不动。
10. `src/renderer/src/components/SettingsModal.vue`：删除本地约 95 行手写 `items` 数组，改用 `getVisibleSettingsSchema()`；`onSelectChange` 改用 `buildSelectPatch`（消除 `else` 强转）。模板与样式无需改动。
11. `src/renderer/src/components/EditorPane.vue`：5 处 `colorMode` 标识替换为 `baseMode`（含 `toggleColorModeFromUi` 内 `updateSettingAction({ baseMode: ... })`）+ 注释同步。
12. `src/renderer/src/components/WindowTitleBar.vue`：同上替换 4 处 `workspace.colorMode` 与 1 处 `{ colorMode:` 为 `baseMode`。

### 明确不改的文件
`src/renderer/src/assets/themeTokens.css`（保留作静态首帧底色与兜底）、`src/renderer/src/main.ts`、`src/main/services/vaultService.ts`、`src/main/fs/vaultFs.ts`、所有 `main/ipc/*.ts`、`src/preload/*`、`src/shared/vault.ts`。

## 四、预检探针实测数据汇总

- **纯规则与真实落盘单测**：**35/35 断言全过**（14 存储键 / 12 可见键 / 5-4-3 分组、旧 `colorMode` 迁移与 `baseMode` 优先级、坏字段独立回默认、补丁白名单、`buildSelectPatch` 五下拉类型正确且互不染、4 种代表色 × 浅/深色色盘派生对比度 ≥4.5、未知 themeId 回落、249/249 Token 与 CSS 文件一致、真实 JSON 写入与重载、5 路并发合并不丢字段）。
- **内存严格类型检查**：`tsc tsconfig.node.json` 0 错误（读入 3 个主/共享暂存文件）、`vue-tsc tsconfig.web.json` 0 错误（读入 11 个渲染/共享暂存文件）；2 个反例均准确拦截。
- **正常可见窗口真实软件运行时 E2E（13/13 全过，进程 exit 0，临时目录清零，0 页面异常）**：
  - R1 旧 `colorMode:dark` 启动迁移成暗色、3 层 `<style>` 顺序正确、249 变量全部就位、兄弟设置保留、编辑器 `dataset.theme` 一致；
  - R2 面板三分类 5/4/3 共 12 项、明暗下拉为 `baseMode`、旧 `colorMode` 与隐藏 `themeId` 不在 DOM；
  - R3 面板下拉切浅色立即生效并落盘真实 JSON、不串改 `defaultExpandMode`；
  - R4 副栏小太阳与隐藏面包屑时顶栏兜底按钮三处同步 `baseMode`；
  - R5 两次真实 `Page.reload` 重启记忆恢复暗/浅，旧 `colorMode:dark` 残留不干扰；
  - R6 只写 2 个暗色变数的稀疏外部主题下，其余变量自动露出基础包、内联 `cssText` 生效；
  - R7 `accentColor` 第③层覆盖优先级最高且不污染画布色；
  - R8 切回内置主题并置空 accent 后颜色与 `cssText` 完全还原；
  - R9 模拟写盘失败时 `baseMode` 与画面颜色自动回滚并报错；
  - R10 明暗往返 `view.state` 引用严格相等、光标与未保存草稿不动；
  - R11 `workspace.livePreviewEnabled` 响应式与热切换正常（31 处外部读取兼容验证通过）；
  - R12 全程 0 未捕获异常；R13 `Browser.close` 后进程 `exit 0`。
- 人工复核暗色与浅色两张全屏截图：外观与 `F-75` 定稿完全一致，无视觉回归。

## 五、已知边界与实施注意（给用户提前说明）

1. 配置目录的 `vault-state.json` 在升级后 `settings` 里可能仍留有旧键 `colorMode`（无害惰性残留，代码只读 `baseMode`；不影响任何行为）。存储字段 14 个、面板可见设置项仍为 12 个，写手册时两个口径分开写清楚。
2. `F-80-1` 阶段不显示主题下拉和色盘 UI（`themeId` 固定默认 `'builtin-claude'`，`accentColor` 默认 `null`），留给第 4 阶段 `F-60`。
3. 预检探针为观察 `EditorState` 引用在镜像 `EditorPane.vue` 临时注入了 `window.__probeCmView` 变量——**仅测试探针使用，正式实现绝不加任何测试专用全局变量**（正式实现验证零 CM 事务可改用外部可观测行为：未保存草稿、撤销栈内容、光标 DOM 位置或测试时内存补丁，不进产品源码）。
4. 若正式实现 `onSelectChange` 的 `try/catch` 需保留，建议至少 `console.warn` 记录非法值而不静默吞掉（蓝本预检中静默 catch 曾掩盖了循环依赖报错）。

## 六、正式实现后的验收清单（供开工阶段核对）

- [ ] 12 个代码文件按上述清单落地，无多余 `src/` 改动、无新增依赖；`themeTokens.css` 与 `settingsSchema.ts` 的 Token 一致性单测通过。
- [ ] `npm run typecheck`（node + web）、`npm run build`、改动文件 ESLint/Prettier/ReadLints 全过。
- [ ] `settings.ts` 不引用 `settingsSchema` 的无环静态检查进单测；新增 14/12 计数、迁移优先级、并发合并不丢字段单测全过。
- [ ] 正常可见窗口隔离真实软件（独立 `--user-data-dir` + 临时仓库）E2E：旧配置 `colorMode` 迁移、三入口明暗同步、重启持久化与恢复默认（回浅色且不动 `sidebarWidth`/`sidebarCollapsed`）、草稿光标与编辑器状态不被主题切换重建、进程 `exit 0`。
- [ ] 复盘填实际与预检偏差，同步《备忘录》（`F-80-1` 标 `已解决`，此时 `F-80-2`/`F-80-3` 仍排队未解，故 `F-80` 继续保持 `进行中`，严守主从完成铁律）、《使用手册》、《README.md》。


## 七、正式实现结果与预检偏差复盘

- **正式开工拍板**：用户 2026-12-27 回复「OK,开始吧」。代码文件改动与预检清单**完全一致：12 个（新增 6 + 修改 6），文件数 0 偏差、0 增删文件**。主进程 IPC、preload、vaultService、themeTokens.css、main.ts 均保持未改，无新增 npm 依赖。
- **相对预检蓝本的细微优化（吸收预检复盘教训）**：
  1. `SettingsModal.vue` 的 `onSelectChange` 保留 `try/catch` 拒绝非法值，但在 catch 内补了 `console.warn('[Settings] 忽略非法下拉值:', item.key, raw, err)`，不再静默吞错（预检时静默 catch 曾把循环依赖错误藏起来）。
  2. `src/shared/settings.ts` 为纯叶子类型/常量模块，不含任何对 `settingsSchema` 的 import 或 re-export；`workspace.ts` 从 `settingsSchema` 导入 `DEFAULT_SETTINGS` 与 `SETTINGS_SCHEMA`，无环 DAG 彻底消除，并已加「settings.ts 的 import/export 行不含 settingsSchema」静态单测断言防回归。
  3. `builtinClaude.ts` 直接由 `themeTokens.css` 提取生成，并加单测逐键比对浅色/深色各 249 个变量值与 `themeTokens.css` 完全一致（防日后改 CSS 忘同步 Token 包）。
  4. **产品源码零测试专用后门**（单测扫描全 `src/` 确认无 `__probe` / `__probeCmView` / `__selErr` 等测试全局变量）。
- **验证记录（全部在真实磁盘代码与真实 `out/` 构建产物上完成）**：
  - 磁盘纯规则与持久化单测 **28 条断言全过**：无环 DAG、零测试后门、14 存储/12 可见与 5-4-3 分组、旧 `colorMode` 迁移与 `baseMode` 优先级、坏字段独立回默认、`buildSelectPatch` 类型转换与不串字段、249/249 Token 与 CSS 防漂移、色盘派生 WCAG 对比度 ≥4.5、未知 themeId 回落、假 DOM 下 ThemeEngine 三层节点顺序与选择器验证、真实 JSON 落盘与并发合并及顶层侧栏宽/收起字段隔离。
  - `npm run build`（`tsc` node + `vue-tsc` web 双端类型检查 + electron-vite 打包）、ESLint `--max-warnings=0`（12 文件）、Prettier `--check`、ReadLints（0 诊断）全过。
  - **真实构建产物（直接跑完整 `out/` 软件 `electron .`）正常可见（非最小化）窗口多进程隔离 E2E：12/12 全过**（独立临时 `--user-data-dir` 与临时自建仓库，预置旧版 F-75 配置 `colorMode:'dark'`）：
    - 进程 1：旧配置自动迁移为暗色启动、3 层 `<style>` 顺序正确、笔记按 `lastNotePath` 自动恢复、侧栏宽 248 保留；设置面板可见 5/4/3 共 12 项且隐藏字段不渲染、`quoteRevealMode:'block'` 保留；下拉切浅色立即生效并落盘且不写脏 `defaultExpandMode`；真实鼠标点副栏与顶栏兜底按钮三处同步；输入未保存文字后明暗往返，`.cm-editor` DOM 引用严格不变、文字保留，按真实 `Ctrl+Z` 一次精准撤销输入字（证明 EditorState 与撤销栈未被重建）；「恢复默认设置」回浅色但保留侧栏宽 248 与收起状态及顶层配置；`Ctrl+B` 侧栏收缩正常开合；进程 `exit 0`。
    - 进程 2：重启自动恢复暗色与 248 宽与笔记，切回浅色正常 `exit 0`。
    - 进程 3：重启自动恢复浅色，正常 `exit 0`。临时目录清零、全程 0 剪贴板调用、未点删除进回收站、未碰真实库与用户进程。两张真实截图人工复核外观与 F-75 一致。
- **对备忘录主从铁律与后续路线的影响**：`F-80-1` 已标 `已解决`；因 `F-80-2`、`F-80-3` 仍为 `已搁置`（排队未做），**主需求 `F-80` 严格保持 `进行中`**，绝不提前标完成。第 2 阶段可随时按流程预检与解冻。