# F-80-2 领域 Store 拆分与 AppEvents 门面迁移可行性预检

> **状态**：已完成（预检与正式拆分、全部测试、复盘均已闭环；与 F-80-1 一起已随 v4.0.0 纯版本控制发版入库）
> **所属主需求**：`F-80`（V4.0.0 框架底座）第 2 阶段从需求；前置 `F-80-1` 已 `已解决`
> **预检日期**：2026-12-27
> **现场保护纪律**：预检开始前对仓库 `src/` 全部 **80 个文件**（含尚未提交但已完成测试的 `F-80-1` 12 个代码成果）记录 SHA-256 哈希快照；预检结束时再次扫描比对，**80/80 哈希完全一致、0 修改、0 新增、0 删除**。版本号仍 `3.3.0`、未 commit、未 push。测试全程不碰剪贴板、不点删除进回收站、不碰真实库 `D:\笔记`。

## 一、目标与用户拍板方向

将 1,356 行的 `src/renderer/src/workspace.ts` 按五个业务领域拆分为独立的 Store 模块（继续用 Vue 自带 `reactive`，不装 Pinia），用类型安全 `AppEvents` 与 `appPorts` 解开跨域双向耦合，通过 **`workspace.ts` 门面（Facade）+ 绞杀者渐进迁移（Strangler）** 让组件分批切换 import，全程软件可用、每一步可单独测试与回退。阶段目标行为与用户可见界面 **零变化**。

## 二、真实代码审计基线（AST 精确解析当前 workspace.ts）

- 当前 `workspace.ts`：**1,356 行**、**100 个顶层声明名**（98 个变量/函数 + 2 个类型 `NoteTab`、`PendingEditorJump`）；`export` 符号约 53 个。
- **组件 import 耦合面**：8 个业务组件全部从 `workspace.ts` 具名 import，合计 65 个 import 绑定、**50 个互不相同的导出符号**（含 `NoteTab` 类型）以及聚合对象 `workspace`。
- **组件外部读取 `workspace.<字段>`**：实测 **28 个不同字段名**（不含字符串误匹配 `workspace.ts`）——14 个设置字段 + 14 个业务字段（`rootPath`、`activeFilePath`、`tabs`、`activeTabId`、`selectedItemPath`、`nodes`、`expandedPaths`、`recentPaths`、`sidebarWidth`、`sidebarCollapsed`、`switchingVault`、`errorText`、`settingsOpen`、`draft`/`savedContent`/`saving`/`loadingNote`/`pendingEditorJump`）。
- **外部直接写共享状态（精确全文正则扫描 `=` / 复合赋值 / `push`/`splice`/`unshift`）**：
  - **修正预检前估算**：先前口头粗估「20 处直接改字段」（含早期内联脚本转义误差）偏高；本次精确扫描实测为 **8 处直接赋值、0 处数组方法直改**（`PromptDialog.vue` 只读 `dialogState` 并调 `resolveDialog`，**0 处直接写 `dialogState`**）：
    - `App.vue` 2 处：`workspace.sidebarWidth = ...`（拖拽实时调宽 L139、双击复位 L152）
    - `Sidebar.vue` 3 处：`workspace.selectedItemPath = ...`（L91、L118、L154）
    - `Sidebar.vue` 1 处：`globalSearchState.view = 'files'`（L188）
    - `SidebarSearchPanel.vue` 2 处：`globalSearchState.query = ...`（L57 输入框、L68 清空按钮）

### 跨域双向调用真相（为什么不能把 5 个 Store 简单互相 import）

AST 函数调用图显示，tabs / vault / search 三域之间**存在双向调用**：
- **tabs → vault**：`setActiveTabInternal` 切标签时调用 `expandParentsOf`（展开父目录）、`recordRecentPath`（记最近打开）并写 `selectedItemPath`。
- **vault / 流程 → tabs**：`chooseVaultAction` 调 `saveTab`/`clearAllTabAutosaves`/`setActiveTabInternal` 清标签；外部文件事件（`handleExternalVaultEvent` / `deleteSelectedAction` / `renameSelectedAction`）调标签关闭/重载/保存函数。
- **tabs → search**：`notifyTabEdited` 调 `notifyGlobalSearchDraftEdited` 触发搜索草稿防抖合并；外部变动调 `notifyExternalChangeForGlobalSearch`。
- **search → tabs / vault**：`collectOpenTabOverrides` 直接读 `workspace.tabs` 的草稿合并进结果；搜索实测还读 `workspace.rootPath` 防切仓库后慢搜索串台、写 `workspace.errorText` 报错；`openSearchMatchAction` 调 `openNoteAction` 并写 `workspace.pendingEditorJump`。

若直接把 5 个文件做成 `tabsStore ↔ vaultStore ↔ searchStore` 互相 `import`，**必然制造多个循环依赖环**（第 1 阶段 `settings.ts ↔ settingsSchema` 循环依赖的放大版）。

## 三、5 项精简预检

### 1. 目标领域划分与跨域依赖怎么解才能做到「有向图无环」？

**分层规则（一句话记法）**：底层事件/端口/工具/纯 UI → 四个业务 Store（互不 import）→ 跨域流程编排（flows，可 import Store）→ 门面兼容壳（只转发/委托，不被 `core/` import）。

目录与依赖方向：
```text
src/renderer/src/core/
  errors.ts               # 纯函数 errMsg（原 15 处共用的私有函数），零内部依赖
  ports.ts                # appPorts 类型化查询/服务端口（getRootPath / getOpenTabDraftOverrides / clearPendingEditorJump 等），零内部依赖
  events/appEvents.ts     # createEventBus 与类型安全单例 appEvents，零 Store 依赖
  stores/
    uiStore.ts            # 最底层 Store：toastState、dialogState、quickOpenState、settingsPanelState(open)、appErrorState(errorText)、
                          # showToast、focusEditor/registerEditorFocusHandler、askInput/askConfirm/resolveDialog、
                          # openSettings/closeSettings/toggleSettings（与 quickOpen 互斥逻辑同处一文件自然消解）、toggle/closeQuickOpen
    tabsStore.ts          # 标签数组/activeTabId/activeFilePath/草稿保存/自动保存定时器/inflightSaves/editorStateCache/激活/关闭/重排/重载。
                          # 允许 import 底层 uiStore/errors/appEvents；切标签后广播 tab:activated，打字后广播 tab:draft-edited（不 import vault/search）
    vaultStore.ts         # rootPath/nodes/expandedPaths/selectedItemPath/recentPaths/sidebarWidth/sidebarCollapsed/switchingVault/树展开/宽度动作。
                          # 允许 import 底层 uiStore/errors/appEvents；订阅 tab:activated 自动 expandParentsOf + recordRecentPath（替代 tabs 反向调用）
    settingsStore.ts      # settingsState(AppSettings) 唯一设置源 + snapshot/apply/update/reset。已原型验证：不 import tabs，改完设置广播 settings:applied
    searchStore.ts        # globalSearchState 与全部搜索防抖/折叠/合并动作。已原型验证：0 引用 workspace、0 import tabs/vault；
                          # 读 rootPath 走 appPorts.getRootPath()、读标签草稿走 appPorts.getOpenTabDraftOverrides()、清跳转标记走 appPorts.clearPendingEditorJump()
  flows/                  # 跨域事务编排层（可 import 多个 Store；Store 绝不反向 import flows）
    openNoteFlow.ts       # openNoteAction、loadWorkspace、openFromQuickOpen（含读盘前保存脏草稿、防连点 openRequestSeq）
    tabFlow.ts            # setActiveTabInternal（激活后设 tabs 状态并广播 tab:activated，或同步更新选中与最近记录）、pendingEditorJump/openSearchMatchAction
    vaultFlow.ts          # chooseVaultAction（两段式切仓库完整 F-48 保护）、新建/重命名/删除/粘贴/复制路径/打开日记等文件流程（调 uiStore.askInput/showToast + tabs 保存/关闭 + vault 树刷新）
    externalSyncFlow.ts   # init/disposeExternalFileSync、handleExternalVaultEvent、外部冲突三态队列与弹窗（跨 tabs/vault/uiStore，改后通知 searchStore 重搜）
```

- **弹窗互斥耦合在 uiStore 内部自然消解**：原 `openSettings` 会把 `quickOpenState.visible = false` 防叠窗——两者同归 `uiStore` 后不再跨域；`toggleSettings`/`closeSettings` 调 `focusEditor` 也在同文件内。
- **同步 EventBus 语义与现状等价**：原代码都是同步函数直调，`appEvents` 默认**同步立即执行**回调（订阅者修改的状态在 `emit` 返回前就生效），不会因为改成微任务异步导致「下一行读到旧值」。订阅中途退订按快照遍历不误伤后续监听器；单个监听器抛错被隔离记 `console.error` 不影响其它监听器；内置 **64 层重入深度熔断**（深度错误带 `isEventBusDepthError` 标记向上抛，不被监听器异常隔离吞掉）。
- **`appPorts` 查询端口补位**：凡底层 Store 必须**当场拿到同步返回值**的查询（搜索要当前标签草稿数组、要当前 `rootPath`、要清理编辑器待跳转标记），通过底层 `ports.ts` 声明函数签名、由启动装配时注册实现，避免反向 `import`。

### 2. 不改老组件也能先拆底层——`workspace` 兼容门面壳是否真能响应式共享？

- 已验证 `workspace.ts` 原有 `draft`/`loadingNote` 等属性就是用 `get/set` 委托实现的；原型把这套机制推广到全部 **14 个设置字段 + `settingsOpen` + `errorText`**：
  - 真实状态只存在 `settingsStore.settingsState`、`uiStore.settingsPanelState` / `uiStore.appErrorState` 里（单一事实源 SSOT，无双份副本）；
  - 过渡期门面 `workspace` 对象上的同名 `get/set` 属性直接读写这些 Store 的 reactive 属性，Vue 3 `reactive` 完整追踪其依赖；
  - 门面同时用 `export { ... } from './core/...'` 原样转发全部被组件引用的导出符号。
- **实测验证**：在镜像中让 `SettingsModal.vue` 读门面 `workspace[item.key]`、其它 5 个未迁移组件照常 import 门面，而 `SettingsModal` 的 action、`PromptDialog`、`SidebarSearchPanel` 改为直接 import 新 Store——跨模块读写完全同步、热切换与 toast 正常（详见第四节 E2E 数据）。

### 3. 全部 100 个顶层声明的完整去向与绞杀者分批迁移路线

脚本已对 `workspace.ts` 的 AST **100 个顶层声明名**逐一指定去向并验证 **100/100 覆盖、0 遗漏、0 重复、0 假名**（其中 `workspace` 对象字段拆入各 Store 的 state、门面壳在全部组件迁完后删除）：

| 目标模块 | 承接顶层声明数 | 主要职责 |
|---|---:|---|
| `core/stores/uiStore.ts` | 16（+ 新增 `settingsPanelState`/`appErrorState`） | toast、输入/确认弹窗、QuickOpen 与设置弹窗显隐互斥、编辑器焦点桥、全局错误条 |
| `core/stores/tabsStore.ts` | 24 | 标签数组与激活 id、草稿/保存基准、自动保存定时器与并发保存锁、EditorState 缓存、保存/关闭/切换/重排标签 |
| `core/stores/vaultStore.ts` | 7（+ `workspace` 中 vault 字段） | 文件树节点与展开路径、选中路径、最近记录、侧栏宽/收起、树状态应用 |
| `core/stores/settingsStore.ts` | 4（+ `settingsState`） | 14 字段设置单一状态源与读/写/重置（原型已抽出运行通过） |
| `core/stores/searchStore.ts` | 18 | 全局搜索状态、防抖搜索、草稿覆盖合并、折叠组管理（原型已抽出运行通过） |
| `core/flows/openNoteFlow.ts` | 4 | `openNoteAction` / `loadWorkspace` / `openFromQuickOpen` / `openRequestSeq` 防旧响应覆盖 |
| `core/flows/tabFlow.ts` | 4 | `setActiveTabInternal` / `PendingEditorJump` / `pendingJumpSeq` / `openSearchMatchAction` |
| `core/flows/vaultFlow.ts` | 11 | 两段式切仓库、新建/重命名/删除/粘贴/复制/日记流程、`removeTabsWithoutSaving` 跨域协调 |
| `core/flows/externalSyncFlow.ts` | 10 | 外部文件监听生命周期、外部事件分流、三态冲突队列与询问弹窗 |
| `core/errors.ts` | 1 | 共用 `errMsg` 纯函数 |
| `workspace.ts`（过渡期门面，最终删） | 1（`workspace` 聚合壳） | re-export + getter/setter 委托 + 启动端口/事件接线，全部迁完后删除 |

**正式开发的渐进实施批次（同一批次内也可分小步提交前验证）**：
1. **批次 A（地基 + 纯规则保护）**：新建 `appEvents.ts`、`ports.ts`、`errors.ts` 与 Store 依赖图无环检查脚本（写成可重复运行的检查，正式加进单测）；抽取 `uiStore` 与 `settingsStore`（原型代码已直接验证），门面 `workspace.ts` 改 re-export + getter/setter 委托。全组件暂不改 import 也应编译与运行通过（先过这一关再继续）。
2. **批次 B（抽取 `searchStore`）**：用 `appPorts` 解耦搜索对标签草稿与 `rootPath` 的读取，门面转发搜索导出。迁移 `SidebarSearchPanel.vue` 与 `Sidebar.vue` 中搜索相关 import 直连 `searchStore`。
3. **批次 C（抽取 `tabsStore` 与 `tabFlow`/`openNoteFlow`）**：标签、草稿、保存、缓存与打开流程迁入，`setActiveTabInternal` 的展开目录/记最近改走 `tab:activated` 事件（由 `vaultStore` 订阅），打字搜索刷新改走 `tab:draft-edited` 事件（由 `searchStore` 订阅）。迁移 `WindowTitleBar.vue` 与 `EditorPane.vue` 的对应 import。
4. **批次 D（抽取 `vaultStore` 与 `vaultFlow`/`externalSyncFlow`）**：树、侧栏、切仓库、文件管理与外部同步流程全部迁出；`App.vue`、`Sidebar.vue` 改直连对应模块；同步收编全部 **8 处外部直接赋值**为 Store action：
   - `setSidebarWidthPreviewAction(width)`（拖拽实时改内存）、`resetSidebarWidthAction()`（双击复位 232 并持久化，或保持原松手持久化语义：拖拽中调 `setSidebarWidthPreviewAction`、松手走原 `window.api.saveSidebarWidth`）
   - `selectItemAction(path | null)` 替代 `Sidebar.vue` 3 处 `selectedItemPath` 直写
   - 切回文件分段调用现成的 `closeGlobalSearchViewAction()`（或新增 `setSidebarViewAction('files')`，预检建议复用现有 `closeGlobalSearchViewAction` 前先确认其附带 `focusEditor` 与原行为一致——L188 原代码在切换分段处直接写 `view`，正式用纯 `setSidebarViewAction('files')` 不改变焦点行为最稳）
   - `setSearchQueryAction(query, { resetCollapse: true, immediate: false })` 收编搜索框输入与清空两处，保持原「重置折叠 + 调度搜索」顺序不变。
5. **批次 E（拆除门面、静态无环与全量回归）**：确认全仓 `from '...workspace'` import 为 **0**（`Sidebar`/`EditorPane`/`App` 等 8 个组件全部直连 Store/flows）后，删除 `workspace.ts` 门面文件，将装配接线迁入 `core/bootstrapCore.ts`（或 `main.ts` 启动初始化一次），跑全量单测 + 可见窗多进程真实软件 E2E。

### 4. 类型安全、循环依赖防回归与 EventBus 语义验证

- **类型安全 EventBus**：`createEventBus<AppEventMap>()` 用 `keyof Events` 约束事件名、`Events[K]` 精确约束负载类型。真实 `vue-tsc` 实测：原型干净代码 **0 错误**；故意写 `appEvents.emit('tab:activated', { fullPath: 12345 })` 时编译器准确报 `TS2322 Type 'number' is not assignable to type 'string'`。
- **防循环依赖硬规则（纳入正式单测）**：
  1. `core/` 全部 `.ts` 模块构建 import 有向图，跑 Kahn 拓扑排序**必须 100% 排完（0 环节点）**；
  2. `core/` 下任何模块**禁止 import `workspace`**（0 反向依赖门面）；
  3. Store 之间只有一条豁免边：`tabsStore`/`vaultStore`/`settingsStore`/`searchStore` 允许单向 import 最底层 `uiStore`；**其余同级 Store 之间（tabs↔vault↔settings↔search）import 数必须为 0**（互引需求由 `appEvents`/`appPorts`/`flows` 承接）。
- **预检自测严格性反思（保证结论真实可信）**：预检过程中我们一度发现自身检查脚本 3 处假阳性（Kahn 入度初始化写反、正/反斜杠路径不一致导致漏捕 Store 边、正则未配 `m` 标志），当场全部修正，并为每条规则补上「故意注入违规必须报错」的**反例对照测试**，全部反例准确报警后才采信通过结果。深度熔断也曾被普通监听器隔离 catch 吞掉，已改为 `isEventBusDepthError` 标记向上抛并经测试验证。

### 5. 正式开发改动文件估算与风险边界

- **正式预计改动 `src/` 代码文件约 18~20 个**（预检未改动任何 `src/` 文件，以下为正式实现估算）：
  - **新增 8 个非 theme 核心模块**：`src/renderer/src/core/errors.ts`、`ports.ts`、`events/appEvents.ts`、`stores/uiStore.ts`、`stores/tabsStore.ts`、`stores/vaultStore.ts`、`stores/settingsStore.ts`、`stores/searchStore.ts`（8 个）+ `core/flows/` 下 4 个（`openNoteFlow.ts`、`tabFlow.ts`、`vaultFlow.ts`、`externalSyncFlow.ts`）+ `core/bootstrapCore.ts`（集中注册 `appPorts` 实现与 `appEvents` 跨域订阅，只做一次初始化）= **新增约 13 个**。
  - **修改/过渡期修改后最终删除**：`workspace.ts`（过渡门面 → 批次 E 删除）；8 个 Vue 组件（`App.vue`、`Sidebar.vue`、`SidebarSearchPanel.vue`、`EditorPane.vue`、`WindowTitleBar.vue`、`SettingsModal.vue`、`QuickOpen.vue`、`PromptDialog.vue`）按批次改 import 与收编 8 处直写 = **修改 8 个组件**。主进程、IPC、preload、`shared/vault.ts`、设置 14 字段 Schema 均无需新增接口改动（设置规则沿用 F-80-1 成果）。
- **与 `F-80-1` 本地攒批成果的关系**：本轮正式开发将直接在已含 `F-80-1` 的 `src/` 上继续改动（两个阶段的成果同属 `F-80` 框架底座本地攒批），提交 git 时按攒批规则显式路径纳入。

### 结论

**能不能做：能做。可行性高不高：可行性很高。**
核心依据：三个代表性 Store（ui / settings / search）已经用真实代码从 `workspace.ts` 切出在镜像里跑通，**Store 内对 `workspace` 标识符引用为 0**、`core/` 模块拓扑排序无环、`vue-tsc` 严格 0 错误，并在真实主进程 + 真实 preload + 正常可见窗口下跑通 **12/12** 端到端场景（其中 3 个组件已迁移直连 Store、5 个组件仍走门面，共享同一状态源），仓库 `src/` 80 个文件 SHA-256 与预检前 100% 一致。跨域双向耦合拆解（事件 + 端口 + flows 编排）的规则清晰、已有自动化拓扑与边界检查防回归。

## 四、预检探针实测数据汇总

- **EventBus 纯规则单测**：同步按注册顺序执行、退订幂等、回调中途退订快照安全、单监听器异常隔离（`console.error` 记录且后续监听器照跑）、64 层无限自触发熔断且向上抛出（不吞）、`listenerCount`/`clearAll` 正常——全部通过。
- **架构静态检查与反例对照（共 16 项断言全过）**：
  - 干净 `core/` 11 个 TS 模块拓扑排序全通过（0 环）；`core/` 对 `workspace` import 为 0；Store 互引只有 `searchstore.ts -> uistore.ts` 与 `settingsstore.ts -> uistore.ts` 两条合法底层豁免边。
  - 反例 1：注入双向 import 的 `__negCycleA ↔ __negCycleB`，拓扑排序准确判出 2 个环节点不通过。
  - 反例 2：注入非 `uiStore` 同级 Store 互引文件，边界检查准确报警。
  - 反例 3：注入错误事件负载类型，`vue-tsc` 报 TS2322 准确拦截；移除反例后 `vue-tsc` 回到 0 错误。
  - Store 源码 AST 扫描：`uiStore` / `settingsStore` / `searchStore` 中 `workspace` 标识符出现次数均为 **0**。
- **100/100 声明去向映射**：AST 顶层声明全量覆盖校验通过（Uncovered=0、Duplicates=0、Non-existent=0）。
- **真实运行 E2E（真实 `out/main` + 真实 `out/preload` + 镜像拆分渲染层，正常可见非最小化窗口，12/12 全过，`exit 0`）**：
  - E1 真实启动恢复笔记与主题三层 `<style>`（F-80-1 ThemeEngine 与 F-80-2 Store 拆分共存正常）；
  - E2 未迁移 `createFolderAction` 与已迁移 `PromptDialog` 跨模块共享 `uiStore.dialogState`，真实弹窗输入「新目录A」确认后在磁盘与文件树真实创建文件夹；
  - E3 `SettingsModal` 混合直连/门面读取 `lineWrapEnabled` 开关切换正常，`resetSettingsAction`（settingsStore）调 `uiStore.showToast` 后未迁移 `App.vue` 正常弹出「已恢复默认设置」toast；
  - E4 改 `autosaveDelayMs` 为 0.5 秒后，`settings:applied` 事件触发重排自动保存定时器，输入草稿在 2.2 秒内真实自动写入磁盘 `.md` 文件；
  - E5 主题小太阳切换 `baseMode` 正常驱动 ThemeEngine 深浅色（`#272623` ↔ `#faf9f5`）；
  - E6 已迁移搜索面板与未迁移 `Sidebar` 分段切换共享 `searchStore`，真实后端全局搜索命中并渲染 `.sp-match`；
  - E7 点击搜索结果经门面 `openSearchMatchAction` 正常打开 `第二篇.md` 并高亮定位关键词（截图人工复核确认美观无误）；
  - E8 新输入未落盘草稿里的独有词通过 `appPorts.getOpenTabDraftOverrides` 合并进搜索结果即时命中（`searchStore` 0 import tabs 下成立）；
  - E9 未迁移 `App.vue`/`QuickOpen` 通过门面 re-export 使用 `quickOpenState` 正常 `Ctrl+P` 打开；
  - E10 `Ctrl+B` 侧栏收缩无回归；E11 全程 0 未捕获运行时异常；E12 正常 `Browser.close` 退出 `exit 0`；
  - 测试结束再次核对仓库 `src/` 80 个文件 SHA-256 快照：**全部一致，0 改动**。

## 五、已知边界与拍板后注意事项（提前告诉用户）

1. **`F-80-2` 是纯内部重构，外观与快捷键不变**：完成后用户肉眼不应感觉功能变化；改变的是代码归属和依赖方向。
2. **迁移期 `workspace.ts` 会比现在先变大一点再变小**：批次 A~C 期间门面里既有未迁出的 tabs/vault 代码，又有转发语句；只有批次 E 全部迁完并删掉 `workspace.ts` 后，`1,356 行大总管`才彻底消失。因此正式开发建议**按批次 A→E 连续做完**（不要中途停在「拆一半且没测试」的状态），但每一批次内部都跑测试保证安全。
3. **事件命名与同步语义纪律**：新增事件一律用「已发生事实」过去式（如 `tab:activated`、`vault:changed`），避免两个模块互相监听对方动作事件造成循环触发（虽然有 64 层熔断兜底，业务上也不写相互触发的事件链）。
4. **设置项数量口径不变**：延续 `F-80-1` 的「面板可见 12 项 / `settings` 存储 14 字段」，`settingsOpen` 移到 `uiStore` 只是界面弹窗状态，不进持久化配置。


## 六、正式实现结果与预检偏差复盘

- **正式开工与终态**：用户 2026-12-27 拍板「OK, 开始吧 , 加油」。按批次 A→E 连续推进并**完成批次 E 终态**：**已彻底删除 `src/renderer/src/workspace.ts`**（不再是过渡期保留门面），全仓 0 处 `from '...workspace'` import；8 个 Vue 组件全部直接 import 所属领域的 Store / flows 模块。
- **文件变更清单（与预检估算的差异已如实说明）**：
  - 代码文件合计变更 **21 个** = **新增 12 个核心模块 + 修改 9 个代码文件（8 个 Vue 组件 + `src/renderer/src/main.ts`）+ 删除 1 个 `src/renderer/src/workspace.ts`**（21 = 12 新增 + 9 修改，删除的 workspace.ts 单独计，避免与「修改」混算；从 git 文件条目看为 12 个新增未跟踪 + 10 个已跟踪变更其中 1 个删除 9 个修改）。
  - 新增 12 个核心模块精确清单：
    1. `src/renderer/src/core/errors.ts`（纯函数 `errMsg`）
    2. `src/renderer/src/core/ports.ts`（`appPorts` 5 个查询端口：`getRootPath`/`getAutosaveDelayMs`/`getDefaultExpandMode`/`getOpenTabDraftOverrides`/`clearPendingEditorJump`）
    3. `src/renderer/src/core/events/appEvents.ts`（类型安全同步总线 `createEventBus`/`appEvents`，带异常隔离与 64 层熔断向上抛）
    4. `src/renderer/src/core/bootstrapCore.ts`（挂载前调用一次的装配入口：注册端口实现与 `tab:activated`/`tab:draft-edited`/`settings:applied` 三组事件订阅）
    5. `src/renderer/src/core/stores/uiStore.ts`（导出 `uiState`（settingsOpen/errorText）及原有 `quickOpenState`/`toastState`/`dialogState` 与 UI 弹窗动作）
    6. `src/renderer/src/core/stores/tabsStore.ts`（导出 `tabsState`（含 draft/savedContent/loadingNote/saving 便捷 getter/setter）、`NoteTab`/`PendingEditorJump` 类型、保存/定时器/缓存/重排/内部激活函数）
    7. `src/renderer/src/core/stores/settingsStore.ts`（导出 `settingsState` 与 snapshot/apply/update/reset）
    8. `src/renderer/src/core/stores/vaultStore.ts`（导出 `vaultState`、`treePullGuard`、树/展开/侧栏动作与收编 action）
    9. `src/renderer/src/core/stores/searchStore.ts`（导出 `globalSearchState` 与全部搜索动作及收编 setter）
    10. `src/renderer/src/core/flows/tabFlow.ts`（打开/激活/循环/关闭/无保存移除标签、QuickOpen 打开、启动加载、搜索结果跳转）
    11. `src/renderer/src/core/flows/vaultFlow.ts`（两段式切仓库与新建/重命名/删除/粘贴/复制/定位/日记流程；`openTodayNoteAction` 完整保留并 `export`）
    12. `src/renderer/src/core/flows/externalSyncFlow.ts`（外部文件监听生命周期、外部变更分流与三态冲突队列弹窗）
  - **与预检估算的偏差（如实记录）**：
    - 预检估算「新增约 13 个非 theme 核心模块 + 修改 8 组件 + 最终删 workspace.ts」，实际 **新增 12 个（少 1 个）**：将原草拟分开的 `openNoteFlow.ts` 与 `tabFlow.ts` **合并为一个 `flows/tabFlow.ts`**——因为 `openNoteAction` 与 `activateTabAction` 相互调用，合并进同一模块后流程依赖形成纯星型单向：`tabFlow` 只 import Store/底层，`vaultFlow` 与 `externalSyncFlow` 单向 import `tabFlow`，从结构上杜绝流程互引成环。
    - `main.ts` 新增 1 处修改（挂载前调用 `bootstrapCore()`），预检只提了「8 个组件修改」，漏把 `main.ts` 计入修改数（已在此说明）。无其它功能偏差，用户可见行为与快捷键零变化。
- **8 处外部直接改字段已全部收编为 Store action**：新增 `setSidebarWidthPreview`、`selectItemAction`（vaultStore）与 `setSidebarView`、`setSearchQueryValue`（searchStore）；自动单测扫描全部 `.vue` 确认对 8 个状态对象的直接字段赋值 **0 处**。注意 ESM 规则下原模块级 `let` 计数器改为对象包装（`openRequestGuard.seq`、`treePullGuard.seq`）以便跨模块合法自增。
- **验证记录（全部真实通过）**：
  - 磁盘纯规则与架构边界单测 **12 条断言全过**：`workspace.ts` 已不存在、`src/core` 17 个 TS 模块 import 有向图拓扑排序 100% 无环、Store 同级互引只有 3 条合法底层 `uiStore` 边（`tabsStore→uiStore`、`settingsStore→uiStore`、`searchStore→uiStore`）、`main.ts` 挂载前调 bootstrap、EventBus 同步/退订/异常隔离/64 层熔断向上抛、设置 12/14 口径与旧迁移、`openTodayNoteAction` 与 `openNoteAction` 正确导出、`settingsStore` 零 import 同级业务 Store。
  - `npm run build`（`tsc` node + `vue-tsc` web + electron-vite 打包）、ESLint `--max-warnings=0`（21 个变更代码文件）、Prettier、ReadLints 全过；产品代码零测试后门变量。
  - **正常可见非最小化真实窗口下直接跑完整 `out/` 构建产物（`electron .`），跨 3 个独立真实进程隔离 E2E：18/18 全过、0 未捕获异常、三进程均 `exit 0`**：
    - 覆盖启动恢复、弹窗新建笔记落盘、多标签多开与激活、自动保存定时器写盘、Ctrl+S 立即保存、Ctrl+Tab 与标签缓存切换、**F-73 标签拖拽换位实测 DOM 顺序改变**、新建文件夹落盘、删除确认弹窗取消不进回收站、外部修改当前笔记实时刷新与外部新建文件同步文件树、全局搜索命中与组头折叠/展开及点击结果跳转、搜索清空按钮、Ctrl+P 过滤回车打开、设置隐藏面包屑后顶栏明暗兜底切深色、**侧栏拖拽调宽与双击复位 232**、恢复默认回浅色保留侧栏状态、进程 2/3 重启恢复暗/浅色持久化。
  - 三张截图人工复核视觉与交互状态正常；临时目录与测试进程清零；未碰剪贴板、回收站、真实库或用户自身实例。
