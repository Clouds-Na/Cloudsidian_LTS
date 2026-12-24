# F-18：S2 行内格式 Live Preview

> **对应需求**：`F-18`（V2.0.0 主线 S2 阶段；版本号保持 `1.0.0` 不变）
> **状态**：已完成（自动化测试全过，待用户体验确认）
> **可行性结论**：能做，**可行性高**（核心节点名、GFM 默认行为、原子区间机制均经本地源码与真实 Lezer 解析器实测确认）。

## 一、做什么与不做什么

- **做**：在编辑器内支持 4 种行内格式 Live Preview——粗体、斜体、行内代码、删除线。光标不在该格式节点范围内时，隐藏两端标记符号并给内容应用对应样式；光标进入或贴边时显示标记符号（内容样式保持）。提供编辑器标题栏右侧的「实时预览 / 源码」热切换按钮（默认开启实时预览），切换不重建文档、不清撤销栈、不弄脏状态。
- **不做**：标题 `#` 隐藏放大、引用、列表美化（归 S3）；链接、图片、代码块围栏隐藏；双链（V3.0）；右侧常驻预览栏（已删除）；自定义方向键/Backspace 键盘重写命令（除非实测默认行为有问题）。主进程、IPC、`workspace.ts`、版本号均不改。

## 二、涉及文件与分层落点

- **新建 `src/renderer/src/editor/inlineRules.ts`**（纯 TS，零 DOM / 零 CM6 运行时 import）：
  - 导出纯函数 `computeInlineDecorations(input)`，输入文档长度无关的语法树节点遍历结果或树对象、选区列表与视口范围，输出 `{ hidden: {from,to}[], marks: {from,to,className}[] }`。
  - 标记区间一律取真实 `child.from / child.to`（不写死长度，兼容 `__`、双反引号等）；只处理有首尾两个直接标记子节点的节点；未闭合节点不存在标记对，自然不隐藏。
  - 内置防御性去重叠：hidden 列表排序后过滤重叠项，确保任何输入下都不会触发 CM6 `RangeSetBuilder` 的区间重叠报错。
- **新建 `src/renderer/src/editor/inlineLivePreview.ts`**（薄 CM6 封装）：
  - 导出 `inlineLivePreview(): Extension`：内部含一个 `ViewPlugin`，实例上同时维护 `decorations`（画面装饰）与 `hiddenOnlySet`（仅隐藏区间的集合，专门供 `atomicRanges` 使用，防止可见 `mark` 区间被错误当成原子跳过）；打包 `EditorView.atomicRanges.of(view => ...)` 与 `EditorView.baseTheme` 样式（`lp-strong` / `lp-em` / `lp-code` / `lp-strike`）。
  - 用 `Prec.high` 提升扩展优先级，保证样式生效。
- **修改 `src/renderer/src/editor/baseExtensions.ts`**：`markdown()` → `markdown({ extensions: [GFM] })`（开启删除线 GFM 解析；`@lezer/markdown` 已显式加入 dependencies）。
- **修改 `src/renderer/src/components/EditorPane.vue`**：新增 `livePreviewEnabled`（默认 `true`）、`lpCompartment = new Compartment()`，`createState` 挂载 `lpCompartment.of(livePreviewEnabled.value ? inlineLivePreview() : [])`；标题栏右侧改放模式切换按钮，点击执行 `view.dispatch({ effects: lpCompartment.reconfigure(...) })`。**ViewPlugin 与 atomicRanges 在同一个 compartment 内同进同出，切回源码时不会残留原子跳过行为。**

## 三、关键难点与应对（含源码侦察结论）

1. **GFM 默认不开**：实测 `lang-markdown` 源码为 `config.extensions ? [config.extensions] : []`，必须显式传 `[GFM]`，否则删除线节点 `Strikethrough` 不存在。
2. **精确节点名（Lezer 实测）**：
   - `StrongEmphasis` → 直接子标记 `EmphasisMark`
   - `Emphasis` → 直接子标记 `EmphasisMark`
   - `InlineCode` → 直接子标记 `CodeMark`
   - `Strikethrough` → 直接子标记 `StrikethroughMark`
   - 只遍历**直接子节点**（用 `child.firstChild / nextSibling`），避免把外层 `EmphasisMark` 与内层 `Emphasis` 的标记混收。
3. **激活规则（闭区间含贴边）**：任一选区 `[s.from, s.to]` 与节点 `[from, to]` 满足 `s.from <= to && s.to >= from` 即视为激活。贴边显形保证刚敲完闭合 `**` 或光标贴边时符号可见，杜绝"看不见的星号被误删/光标进隐形区"。未激活时 `mark` 样式贴 `[firstMark.to, lastMark.from]`（纯内容区间），激活时同样贴该内容区间（视觉不跳动，仅不隐藏标记符号）。
4. **原子区间原生行为（源码已核实，无需自定义按键命令）**：
   - `@codemirror/view` 的 `moveByChar` 内部调用 `skipAtoms` 跳过 `atomicRanges`；
   - `@codemirror/commands` 的 `deleteBy` 内部调用 `skipAtomic` 吸附删除目标边界。
   - 因此只给**当前真正被隐藏的标记区间**提供 `atomicRanges`，方向键与 Backspace 即由原生机制正确处理；若 E2E 实测发现边界特例，再单独窄补命令并记录。
5. **样式覆盖**：用 `EditorView.baseTheme` 配置 `lp-*` 类（如粗体加 `fontWeight: 700`），扩展包 `Prec.high` 防止被默认高亮规则覆盖导致样式不显。

## 四、验收标准与测试边界

- 测试只在独立临时测试库 + 独立 `--user-data-dir` 下进行，绝不触碰 `D:\笔记`；版本号保持 `1.0.0`。
- **纯函数 Node 单测（≥25 组断言）**：4 种格式非激活隐藏+样式、激活显形无 replace、左右贴边显形、4 种混排、嵌套粗体含斜体/代码区间不重叠、未闭合标记不隐藏、`__粗体__` 与双反引号自适应长度、选区跨多段激活。
- **真实 Electron E2E（连续 2 遍全过）**：
  1. 打开含 4 种格式的笔记，非光标处 DOM 可见文本不含 `**`、`*`、`~~` 对应标记，但元素带 `lp-strong`/`lp-em`/`lp-code`/`lp-strike` class；光标移入粗体后可见文本出现 `**`。
  2. 输入新闭合粗体后贴边显形，光标移走后隐藏；输入未闭合 `**未闭合` 原样可见。
  3. 方向键跨越隐藏粗体不卡进隐形星号；Backspace/Delete 行为符合预期且未破坏文本完整性。
  4. **切到「源码」按钮**：全部 `**` 符号立即可见、方向键逐字符移动（不残留 atomic 跳过）、切回「实时预览」符号重新隐藏；切换本身不改变 `workspace.draft`、不产生脏标记 `●`。
  5. **底层与磁盘原文铁律**：所有 Live Preview 显示状态下，编辑器实际文本与磁盘 `.md` 文件均完整保留所有 `**` / `*` / `` ` `` / `~~` 字符；编辑修改并保存后磁盘格式标记依然完整。
- 工程检查：`npm run build`（含 typecheck）、ESLint、IDE 诊断通过；截图目检深色样式效果。

## 五、实际结果与预检偏差

### 1. 达成结果与测试证据

- **工程检查**：`npm run build`（含 typecheck）、ESLint、IDE 诊断全部通过；`@lezer/markdown@1.8.3` 单实例 dedupe；版本号保持 `1.0.0`。
- **纯函数 Node 断言（33 条全过）**：覆盖 4 种格式非激活隐藏、光标内部/左右贴边激活、离边 1 字符非激活、`_` 粗体与双反引号自适应标记长度、4 格式混排、三层嵌套区间不重叠、未闭合不隐藏、多光标/部分选区相交激活、空文档/纯文本等。
- **真实 Electron CDP E2E（连续 2 遍 × 6 组全部通过）**，全部在独立临时测试库 + 独立 `--user-data-dir` 中执行：
  1. 默认开启实时预览，非激活行可见文本精确为 `'这是 粗体词 和 斜体词 以及 code1 与 删掉 结尾'`（无任何 `*`、`~`、`` ` ``），`.lp-strong`/`.lp-em`/`.lp-code`/`.lp-strike` 四类元素齐全，磁盘原文与初始字符串逐字节相等。
  2. 部分激活：光标进入粗体后该行仅出现 `**粗体词**`，同行 `~~删掉~~` 与 `` `code1` `` 仍保持隐藏；光标移回普通段落后全部重新隐藏。
  3. 输入闭环：刚敲完闭合 `**` 贴边显形 → 续写字符自动隐藏；未闭合 `**未闭合尾巴` 光标移走后仍原样可见；自动保存落盘后磁盘完整保留所有 Markdown 标记。
  4. 键盘边界实测：光标从非激活处按方向键靠近隐藏格式时，贴边瞬间触发显形；在显形处输入/Backspace 均作用于可见字符。
  5. 模式热切换：切到「源码模式」后 `.lp-strong` 数量为 0、全部符号可见、方向键逐字符走（在两个 `*` 中间插入 `Z` 形成 `*Z*` 证明无残留原子区间）、纯切换不新增脏标记 `●`；切回「实时预览」恢复隐藏；渲染进程零未捕获异常。
- **截图目检**：非激活态与激活态两张截图效果干净漂亮，粗体/斜体/代码框/删除线样式协调，右上角紫色状态切换按钮清晰。已在专用测试库 `D:\Thrid_D\dev-test-vault\S2体验测试.md` 放入演示笔记供用户直接体验。

### 2. 预检偏差与经验沉淀（重要）

1. **比预检预期少写了代码（好偏差）——0 行自定义方向键/删除键命令**：
   - 预检时预留了"若默认行为不佳再写自定义 Backspace 命令"。实施前读 CM6 源码发现：`moveByChar` 已内置 `skipAtoms` 跳过原子区间，`deleteBy` 已内置 `skipAtomic` 吸附删除边界。
   - 配合我们「贴边即激活显形」规则后形成自洽闭环：**光标从任何方向靠近隐藏符号，刚贴到边界符号就会先显形，根本不存在"光标停在看不见的星号上按删除键"的场景**。因此无需写任何自定义键盘接管逻辑，撤销/重做和光标行为完全由 CM6 原生管理，稳定性更高。
2. **架构拆分收益：`inlineRules.ts`（纯规则）与 `inlineLivePreview.ts`（CM6 接线）分离**：
   - 原计划只建 1 个模块，实施时主动拆为两个文件：核心显隐规则做成完全不 import CM6 运行时/不碰 DOM 的纯函数 `computeInlineDecorations`，直接在 Node 里编译后跑了 33 组断言，秒级完成、零环境干扰。若以后 S3 要加标题/引用/列表，只需在 `inlineRules.ts` 里扩充规则并继续享受纯 Node 高速单测。
   - `atomicRanges` 严格使用单独的 `hiddenOnly` 集合（只含被隐藏区间），避免把可见样式 `mark` 区间误设为原子区间导致方向键跳过正文文字。
3. **机制层面的新认知（知道存在）**：CM6 的 `Decoration.replace({})` 隐藏文本时，DOM 中**不会保留被隐藏的文本节点**，而是插入 `<img class="cm-widgetBuffer" aria-hidden="true">` 等占位标签维持光标坐标映射。因此 E2E 测试判断"屏幕上还有没有星号"直接断言 `.cm-line` 的 `textContent` 即可，不需要对比 `innerText` 与 `textContent`（实测二者此时一致）。
4. **小失误与测试手误记录（避免重犯）**：
   - 给 `EditorPane.vue` 插入函数时误用了只匹配 `<template>` 的 `old_string` 并在替换文本里多带了一个 `</script>`，造成双闭合标签报错——已当场修正；以后往 `<script setup>` 末尾插代码应直接匹配原有的结尾片段（如最后的函数 + `</script>`）替换。
   - 纯函数测试初版几次失败均为测试脚本手数中文坐标漏了空格/多算了标记组数，或把测试光标放在 `pos=0` 导致正好贴在首个节点左边界被判定为激活——函数逻辑始终正确。教训再次验证：**坐标断言用相对规则/明确空格计数复核，设计测试光标位置时先检查是否意外触发贴边规则**。
5. **遗留未提交项**：本轮结束时本地有两笔用户已拍板、尚未提交 Git 的改动——① 删除右侧预览栏并卸载预览包；② S2 行内 Live Preview。均待用户确认后再提交本地/推送远端；版本号保持 `1.0.0` 不变。
