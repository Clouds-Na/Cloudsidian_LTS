# F-14：S1 接入 CodeMirror 6 源码模式与读写闭环

> **对应需求**：`F-14`（V2.0.0 主线 S1 阶段；整体版本号仍为 `1.0.0` 不变）
> **状态**：已完成（自动化验证全部通过，等待用户最终体验确认）
> **前置结论**：用户已拍板 V2.0.0 主方向为 CodeMirror 6 + Live Preview，拆为 S1（F-14）→ S2（F-18）→ S3（F-19）+ 可选 S4（F-20）。S1 只换编辑器底座跑通源码读写，不做符号隐藏。

## 一、做什么与不做什么

- **做**：中间编辑框由原生 `<textarea>` 换成 CodeMirror 6；行号、当前行高亮、括号匹配、Markdown 语法高亮（所有 `#`、`**` 符号原样可见，不隐藏）、撤销/重做；接回打开正文、`Ctrl+S`、1 秒自动保存、脏标记 `●`、底部状态与字数统计；深色主题与应用 `#1e1e22` 背景融合。
- **不做**：
  - 不做任何符号隐藏或 Live Preview 装饰（归 S2）。
  - 不改右侧预览（继续随 `workspace.draft` 联动，形成源码 / 渲染对照）。
  - 不做跨文件撤销缓存、不做内嵌代码块语言高亮、不开自动闭合括号与自动补全弹窗。
  - **不修改 `package.json` 的 `version`（保持 `1.0.0`）**，不打 Git tag、不发 Release。

## 二、涉及文件与分层落点

- **界面层（主进程 / preload / IPC / `workspace.ts` 接口零改动）**：
  - 新建 `src/renderer/src/editor/baseExtensions.ts`：`createEditorExtensions(handlers)` 纯 TS 扩展组合（`Prec.highest` 的 `Mod-s`、`lineNumbers`、`history`、`drawSelection`、`markdown()`、`oneDark` 底色适配、`updateListener` 单向回调等），外加光标保护扩展 `preserveSelectionOnExternalFocus`。
  - 重写 `src/renderer/src/components/EditorPane.vue`：`<div ref="hostRef">` 挂载 `EditorView`；`Compartment` 动态切换 `editable`；`onBeforeUnmount` `destroy()`；watch 同步外部切换/重命名；保留顶部标签栏与底部状态栏 UI；组件内 `:deep` 统一定制编辑区与 gutter 背景色。
- **文件层附带可靠性修复（`src/main/fs/vaultFs.ts`，函数签名不变）**：原子写入临时文件唯一命名 + `rename` 短退避重试（详情见第五节）。
- **依赖显式声明**：除 3 个主包（`codemirror`、`@codemirror/lang-markdown`、`@codemirror/theme-one-dark`）外，把代码直接 import 的 4 个核心子包 `@codemirror/state`、`@codemirror/view`、`@codemirror/language`、`@codemirror/commands` 也显式列入 `dependencies`，避免幽灵依赖；`npm ls` 验证全部 dedupe 到单实例。

## 三、关键难点与应对

1. **跨文件撤销栈污染**：监听 `[activeFilePath, draft]`，先比较编辑器当前文本与 `workspace.draft`：相同则不动（保住重命名后的光标与撤销栈）；不同且路径变了 → `view.setState(EditorState.create(...))` 重建状态隔离撤销栈；路径未变 → 普通 `dispatch` 替换并夹紧光标。输入侧只走 CM6 `updateListener` → `workspace.draft` 单向写入，杜绝循环。
2. **不照搬 `basicSetup`**：手动精选扩展列表，避开自动补全弹窗抢回车与自动闭合括号干扰中文写作。
3. **`Ctrl+S` 拦截**：`Prec.highest(keymap.of([{ key: 'Mod-s', preventDefault: true, run: ... return true }]))` 保证优先拦截。
4. **flex 高度撑破外层**：宿主容器 `flex: 1; min-height: 0; overflow: hidden` + `.cm-editor { height: 100% }` + `.cm-scroller { overflow: auto }`。

## 四、验收标准与测试边界

- 全程只在系统临时目录独立测试库 + 独立 `--user-data-dir` 中运行写盘测试，未触碰 `D:\笔记`。
- 实际执行结果：`typecheck`（node + web）、`npm run build`、ESLint、IDE 诊断全部通过；原子写入独立并发压力测试通过（同一文件 30 次并发写 + 54 次并发读，0 报错、0 撕裂内容、0 残留 `.tmp`）；真实 Electron CDP 端到端测试**连续 3 遍 × 8 组断言全部通过**：
  1. 启动恢复测试仓库与文件列表；
  2. `.cm-editor`、行号、语法高亮生效（10 个着色 span），`**` 原样可见，右侧预览正常渲染 `<strong>`；
  3. 输入后脏标记出现、1 秒自动保存落盘、脏标记消除；
  4. `Ctrl+S` 在 0.7s 内立即落盘、0 次下载/另存为事件；
  5. A 输入标记后切到 B，在 B 连续 `Ctrl+Z` 8 次，B 编辑器与磁盘均无 A 内容；
  6. 键盘定位光标至索引 2 行偏移 3 后重命名当前笔记，插入 `@` 精确落在原位置（证明光标未重置），磁盘新路径文件随后正常保存；
  7. 300 行长文档（27791 字）完整加载，`.cm-scroller` 内部滚动（scrollHeight 7382 > clientHeight 680），底部状态栏 bottom=797 < innerHeight=823 未溢出；
  8. 删除当前正在编辑且有草稿的笔记后编辑器清空，等待 2.2s 文件未复活。

## 五、实际结果与预检偏差

### 1. 预检提前命中的坑（验证有效）
- **跨文件撤销串味与重命名光标保护**：按预检方案实现后，跨文件 `Ctrl+Z` 8 次测试与重命名光标保持测试均一次通过，证明方向正确。
- **CSS 高度坑**：300 行长文档实测在内部滚动、状态栏未溢出；但首次截图发现 `oneDark` 默认背景 `#282c34` 与面板 `#1e1e22` 有明显色差，改用组件 scoped `:deep` 提升选择器优先级后统一底色。

### 2. 预检没料到的真实偏差（新增认知与修复）
1. **暴露并修复了 V1.0 潜藏的原子写入 Windows 缺陷**：
   - 测试中偶发 `EPERM: operation not permitted, rename 'xxx.tmp' -> 'xxx.md'`（Windows 杀毒/索引短暂锁文件所致，非 CodeMirror 引起）。
   - 同时发现原 `vaultFs.ts` 临时文件名只用 `process.pid`，同一进程并发两次保存同一文件会共用同一个 `.tmp` 互相覆盖。
   - 修复（仅动 `src/main/fs/vaultFs.ts`）：临时文件名改为 `pid + Date.now() + 自增序号` 保证唯一；抽出 `renameWithRetry` 对 `EPERM/EBUSY/EACCES` 做 10/20/40/80/160ms 指数退避重试（总上限约 310ms），重试前复查目标仍存在以防"已删笔记复活"。这是本次超出 S1 范围但保护数据安全的必要加固，已同步记入备忘录决策记录。
2. **新发现并修复「外部恢复焦点时光标跳变」的真实交互 bug**：
   - 现象：重命名弹窗抢焦点后，重新 `.focus()` 编辑器时，光标有时留在原处、有时被浏览器随机放到标题行末尾（CM6 把浏览器随机 DOM selection 同步回了内部 state）。
   - 修复：新增 `preserveSelectionOnExternalFocus` 扩展，在非鼠标点击（300ms 内无 `pointerdown`）引起的 `focus` 捕获阶段，用 `view.domAtPos` 把 DOM selection 强制恢复为 `view.state.selection`，光标不再乱跳。
3. **包体积变化**：接入 CM6 + `@codemirror/lang-markdown` 后渲染端打包 JS 约 1.49 MB（含 Lezer 解析器与依赖）。桌面软件本地加载无网络开销，当前不影响体验；将来如需优化首屏可考虑分包或精简语言扩展（挂号，不现在做）。
4. **测试方法论的 3 次误报（重要教训）**：本次调试中有 3 次超时/断言失败**全是测试脚本自身写法不准，而非产品 bug**，浪费了数轮排查：
   - 用 DOM `innerText` 读 CM6 文本，块级 `<div class="cm-line">` 被浏览器额外插入换行 → 改用 `.cm-line` 的 `textContent` 按 `\n` 拼接才忠实于源码。
   - 断言手写期望子串 `'@乙的正文'`，而光标实际在 `乙` 后插入 `@`（应为 `'这是乙@的正文'`），文件其实 1 秒内就已正确保存。
   - 去 DOM 里查找「第 300 行」，忽略了 CM6 的**视口虚拟化**（只渲染可见的前 36 行），全文 27791 字实际已完整在文档中（应以总字数统计断言）。
   - **沉淀原则（给以后 S2~S4 测试）**：对 CM6 测全文用行拼接或状态导出、测超长行滚动到特定位置而非直接查 DOM；写期望字符串时直接引用上下文或分步打印核对，不凭肉眼手拼相邻汉字顺序。
5. **遗留小观察项（不阻塞 S1）**：长行不换行触发横向滚动时，底部原生横向滚动条显示为亮白色（与深色主题略突兀）。记入后续 S2/S3 视觉统一顺带处理，S1 不为它单独返工。
