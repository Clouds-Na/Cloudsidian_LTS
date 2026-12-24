# F-19：S3 块级格式 Live Preview

> **对应需求**：`F-19`（V2.0.0 核心目标收官阶段；版本号保持 `1.0.0` 不变）
> **状态**：已完成（自动化测试全过，待用户体验确认）
> **可行性结论**：能做，**可行性高**（块级语法树边界、遍历结构陷阱、line 装饰排序规则均经真实 Lezer 解析与 CM6 源码实测确认，零新增依赖）。

## 一、做什么与不做什么

- **做**（作用于唯一编辑框，与 S2 行内 Live Preview 共用同一个「实时预览 / 源码模式」切换按钮统一开关）：
  - **标题 ATXHeading1~6**：非激活隐藏 `#` 及其后紧跟空格/制表符，整行加 `lp-heading lp-hN` 大字加粗样式（1~6 级递减）；激活（光标/选区与标题节点闭区间相交含贴边）时不隐藏 `#`，但保留大字样式。
  - **引用 Blockquote**：无论激活与否，引用范围内每一行（含无 `>` 的懒续行）都加 `lp-quote-line`（左侧竖线 + 背景 + 左内边距）；非激活时隐藏整块内所有 `QuoteMark` 及其后空格，激活时（光标/选区与整个 Blockquote 闭区间相交）整块露出 `>`。
  - **无序列表**：直接子 `ListMark` 文本为 `-`、`*`、`+` 的列表项，按该列表标记所在行 `[lineFrom, lineTo]` 闭区间判断是否激活；非激活时用圆点 `WidgetType`（`•`）替换显示 `ListMark` 区间（保留前导缩进空格），激活时原样显示 `-`/`*`。
  - **有序列表**：不隐藏数字、不重排连续序号，保持源码显示。
- **不做**：代码块围栏隐藏、表格格子渲染、图片显示、列表 Tab 智能缩进/自动补列表、双链（V3.0）、版本号变更、主进程/IPC/`workspace.ts` 改动。

## 二、涉及文件与分层落点

- **新建 `src/renderer/src/editor/blockRules.ts`**（纯 TS 纯函数，零运行时依赖）：
  - 导出 `computeBlockDecorations(input): BlockDecorationPlan`，返回：
    - `replaces: { from, to, kind: 'hide' | 'bullet' }[]`（所有非空 replace 区间，已按 from 升序排序且互不重叠）；
    - `lines: { lineFrom, className }[]`（每个 `lineFrom` 最多一项，多个行样式类合并为一个空格分隔字符串，按 `lineFrom` 升序）。
  - 遍历铁律（由实测结构决定）：
    - 标题：`ATXHeading1~6` 取直接子 `HeaderMark`；隐藏区间 `hm.from` 至向后跳过空格/tab 的位置（只跳过空格/tab，不跨 `\n`，空标题不越界）；行样式取该行行首位置（`lastIndexOf('\n')` 推算 `lineFrom`）。
    - 引用：遍历 `Blockquote` **整个子树**收集所有 `QuoteMark`（因多行引用第二行的 `>` 嵌在内部 Paragraph 下）；行样式覆盖 `bq.from` 到 `bq.to` 范围内**所有行**（含懒续行），按 `\n` 切分得出各行 `lineFrom`。
    - 列表：`ListItem` 只取**直接子节点 `ListMark`**（避免嵌套子列表的标记被父项误处理），并检查文本是否为 `-`、`*`、`+`。
- **新建 `src/renderer/src/editor/blockLivePreview.ts`**（CM6 薄封装）：
  - `BulletWidget extends WidgetType`：`toDOM` 返回 `<span class="lp-bullet">•</span>`，`eq` 同类型即 `true`（防闪烁），`ignoreEvent` 返回 `true`（点击圆点正常定位光标）。
  - 装饰构建统一用官方 **`Decoration.set(ranges, true)`**（传 `sort=true` 由 CM6 按 `from` 和 `startSide` 官方规则自动排序，兼容零长 `Decoration.line` 与非零 `replace` 同行首共存）；`atomicRanges` 使用仅含当前隐藏/替换区间的 `atomicSet`。
  - `EditorView.baseTheme` 样式类：`lp-heading` / `lp-h1~lp-h6`（1.85em~1em）、`lp-quote-line`（3px 紫灰竖线 + `#26242f` 背景）、`lp-bullet`（inline-block 固定 1.2em 宽居中紫色圆点）。扩展用 `Prec.high` 包装。
- **修改 `src/renderer/src/components/EditorPane.vue`**：`livePreviewCompartment` 开启时挂载 `[inlineLivePreview(), blockLivePreview()]`，源码模式传 `[]`，两处（`createState` 与 `toggleLivePreview`）同步。

## 三、关键难点与应对（实测结论汇总）

1. **多行引用 `>` 嵌套位置不一**：第二行 `QuoteMark` 在内部 `Paragraph` 下 → 用子树递归收集全部 `QuoteMark` 并按位置去重。
2. **嵌套子列表误伤**：子 `BulletList` 嵌在父 `ListItem` 内 → 列表只取 `ListItem` 的直接子 `ListMark`。
3. **行首排序权重坑**：`LineDecoration` 是 `from === to` 的零长点、`startSide = -2e8`；手写 `from/to` 比较器忽略 `startSide` 会错序分层 → 统一改用 `Decoration.set(ranges, true)` 官方自动排序，且纯规则保证 replace 区间互不重叠。
4. **圆点 widget 与 replace 冲突**：同一区间不能既加空 `replace` 又加圆点 `replace` → 在 `blockRules` 中用统一 `replaces` 数组（`kind: 'hide' | 'bullet'`）合并去重，一次保证互不重叠。
5. **与 S2 共存**：`atomicRanges` facet 自动合并 S2 与 S3 各自提供的区间集合；行级 class 与行内 mark 通过官方排序共存； compartment 开关把两者一起装入/移除，切源码不留任何残留。

## 四、验收标准与测试边界

- 测试只在独立临时测试库 + 独立 `--user-data-dir` 中进行，不碰 `D:\笔记`；版本号保持 `1.0.0`。
- **纯函数 Node 单测（30+ 组断言）**：H1~H6 隐藏 `#`+空格区间、无空格 `#标题` 不处理、空标题不越界、标题行含前导空格时 `lineFrom` 正确、多行引用每行 `>` 均找出不遗漏、引用懒续行有行样式但不误加隐藏、嵌套引用与引用内粗体共存、无序列表直接子 `ListMark` 提取、嵌套子列表父项只替换自己的标记、列表行含子列表时不错误添加行样式、`replaces` 全数组无重叠且按序、`lines` 的 `lineFrom` 唯一且多类正确合并。
- **真实 Electron E2E（连续 2 遍全过）**：
  1. H1/H2/H3 非激活无 `#` 字符、DOM 含对应 `lp-h1/2/3` 类且字号大于正文；光标进入该行露出 `#` 且大字类保留；`#没空格` 不处理。
  2. 三行引用非激活所有 `>` 消失、三行均带 `lp-quote-line`、内部粗体 `lp-strong` 正常；光标进入其中一行后所有 `>` 显形。
  3. 无序列表非激活圆点元素 `•` 出现且该项行 DOM 无原始 `-`；光标进入该行露出 `-`；嵌套子列表圆点数量准确不错位。
  4. 混合行 `## 含 **粗体** 标题` 非激活同时无 `#` 和 `**`，带 `lp-h2` 与 `lp-strong`。
  5. 「实时预览 / 源码」统一开关：切源码后块级与行内装饰全清零、`#`/`>`/`-` 原样可见、方向键逐字符无原子残留、纯切换不产生脏标记；切回实时预览恢复。
  6. 编辑后自动保存到磁盘，原文中 `#`、`>`、`-`、`**` 完整保留。
- 工程检查：`npm run build`（含 typecheck）、ESLint、IDE 诊断通过；截图目检确认视觉接近 Obsidian。

## 五、实际结果与预检偏差

### 1. 达成结果与测试证据

- **工程检查**：`npm run build`（含 typecheck）、ESLint（补上显式返回类型 `: Extension`）、IDE 诊断全部通过；零新增依赖（`WidgetType` 等全部来自已装核心包）；版本号保持 `1.0.0`。
- **纯函数 Node 断言（34 组全部一次通过）**：覆盖 H1~H6 隐藏 `#`+空格与字号类、激活保留大字、无空格 `#标题` 不处理、空标题不跨行越界、前导缩进标题 `lineFrom` 与隐藏起点分离、多行引用 3 个 `>` 全找出、懒续行有竖线不误加隐藏、引用+S2 行内隐藏区间合并不重叠、无序列表逐行激活、有序列表不动、嵌套列表无父项重复抢子项、`*`/`+` 支持、混合文档排序去重叠、以及 `> # 引用里的标题`（引用行样式与标题行样式合并进同一个 `lineFrom` 单条 `Decoration.line`）。
- **真实 Electron CDP E2E（连续 2 遍 × 6 组全部通过，零返工一次跑通）**：全程在独立临时测试库与独立 `--user-data-dir` 执行：
  1. 非激活全景：H1 `textContent` 精确为 `'一级大标题'` 且字号大于正文；`## 二级标题含 **粗体**` 非激活显示为 `'二级标题含 粗体'`（同时无 `#` 无 `**` 且含 `lp-strong`）；两行引用均无 `>` 且带 `lp-quote-line`；苹果/香蕉/子项各 1 个圆点；有序列表与 `#没空格` 原样；磁盘原文与初始内容逐字节相等。
  2. 标题激活露出 `#` 且保留大字类，其他标题行不受影响。
  3. 光标进引用第 2 行，整块 2 行 `>` 同时显形且竖线保留。
  4. 光标在「香蕉」行时该项露出 `-`，苹果与子项仍为圆点（逐行独立激活）。
  5. 实时预览中插入中文句并自动保存后，磁盘文件完整保留 `#`、`**`、`>`、`-` 及新增内容。
  6. 切换按钮一键同时移除/恢复行内+块级装饰（源码模式下所有装饰类为 0、方向键逐字符无残留、不产生脏标记），切回预览恢复；渲染进程 0 未捕获异常。
- **视觉目检**：截图显示标题分级大字（oneDark 珊瑚红色）、紫色竖线引用块、紫色圆点列表对齐效果干净协调，界面接近 Obsidian 观感。已在专用测试库 `D:\Thrid_D\dev-test-vault\S3体验测试.md` 放入演示笔记供用户验收。

### 2. 预检偏差与经验沉淀

1. **零重大偏差、一次跑通（里程碑级验证）**：这是项目首次一个较大的编辑器阶段实现后在 E2E 首轮就 0 返工通过。根本原因是前两轮积累的三件事在 S3 同时发挥了作用：① 写代码前用真实 Lezer 解析器打印树结构探明了「引用 `QuoteMark` 分散在子树 vs 列表 `ListMark` 仅在直接子节点」的不对称结构；② 坚持规则与接线分离（`blockRules.ts` 纯函数独立单测），把合并 `lineClass` 等易错逻辑在不开软件时全部测透；③ 用官方 `Decoration.set(ranges, true)` 自动排序替代手写 `RangeSetBuilder` 比较器，从机制上消除了行首零长 `line` 与非零 `replace` 的排序风险。
2. **小实现细节优化**：初版漏写 `buildLivePreviewExtensions` 返回类型触发 `@typescript-eslint/explicit-function-return-type` 规则，按规范补 `: Extension`（本项目 lint 强制函数显式返回类型，已记下）。
3. **首次实践 `WidgetType`（可迁移概念落地）**：圆点 `BulletWidget` 通过 `eq()` 同类型返回 `true` + 模块级单实例 `sharedBullet` 复用避免 DOM 闪烁，`ignoreEvent() => true` 让点击圆点直接正常定位光标。验证了以后图片/表格等块级替换也可以用同一套路。
4. **已知小视觉项（非缺陷，后续可选微调，本次不返工）**：标题颜色目前沿用 oneDark 主题的珊瑚红色（Obsidian 默认主题是浅白色标题，如果用户喜欢白标题可在 `blockLivePreview.ts` 的 `lp-heading` 里把 `color` 覆盖为 `#f4f4fa` 一行即可）；无序圆点 `width: 1.2em` 加上原空格让圆点与文字间距略宽于普通字符，视觉清晰可接受。
5. **设置项候选补充（已同步登记备忘录第三章第 4 节）**：
   - 引用块符号显形粒度（当前固定「整块激活」，未来可开放「整块 / 仅当前行」选项）；
   - 有序列表序号显示策略（当前固定「保持源码数字」，未来可开放「自动连续重排显示」选项）。
6. **未提交 Git 状态说明**：本地现累积三笔用户已拍板但未提交的改动：删除右栏、S2 行内 Live Preview、S3 块级 Live Preview；远端最新提交仍为 S1 的 `2b28f01`。版本号仍 `1.0.0`，是否升级版本号、打 tag、提交/推送 Git 待用户明确拍板。
