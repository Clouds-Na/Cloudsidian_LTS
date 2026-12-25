# F-43 `==高亮==` 荧光笔（Live Preview）

> **状态**：已完成
> **日期**：2026-12-25
> **关联需求池**：`F-43`（定稿配色：方案 A 柔雾琥珀黄）

## 一、定稿与范围
- **配色定稿（用户从预览稿挑选）**：方案 A「柔雾琥珀黄」——底色 `rgba(250, 204, 21, 0.22)`、文字色 `#fde68a`、圆角 `3px`（`.lp-highlight` CSS 类）。
- **通用规则**：
  - 跟随 Live Preview 总开关（`livePreviewCompartment`），源码模式下显示纯源码 `==` 与文字，不新增单独设置开关；
  - 光标进入或贴边（与 `inlineRules` 粗体完全一致的闭区间 `sel.from <= outerTo && sel.to >= outerFrom`）时显示 `==`，底色保留；离开光标隐藏首尾 `==`，保留底色；磁盘 `.md` 原文永不改动。
  - 仅在**同一行内**配对，跨行不配对；配对规则采用带「合法开标记重置」的从左到右贪心状态机：
    - 开标记 `canOpen`：后续字符存在且非空白、非 `=`；前一个字符非 `\`（简单防转义）；该 2 字符 `==` 不与语法树禁区节点相交；
    - 闭标记 `canClose`：与开标记之间内容非空（`closePos - openPos > 2`）且左邻字符非空白、非 `=`；
    - 已有开标记未等到合法闭标记时，若遇到新的合法开标记位置，则把开标记移到更近的新位置（旧的未闭合开标记留作源码原样）。
  - **语法树禁区排除（已探针实测节点名）**：`InlineCode`（行内代码）、`FencedCode`（围栏代码块）、`CodeBlock`（缩进代码块）、`URL`（链接/图片地址）、`LinkTitle`（链接标题）、`Autolink`（尖括号自动链接）——落在这些节点区间内的 `==` 一律不参与配对。链接文字 `[==文字==](url)` 的文本部分不在禁区内可正常高亮。
  - **排除掉的边界**：`====`、`== ==`、`== 两边空格 ==`、`x == y == z`（数学比较）、未闭合 `==`、跨行孤立 `==` 均保持原样。
- **不做**：不跨行高亮、不支持 `==` 套娃嵌套自身、不装新依赖、不改主进程/契约/桥、不加设置项；默认不升版本号、不提交 Git。

## 二、预检深化探针发现（防线上线前提前排雷）
1. **`==` 在 Lezer GFM 树里不是独立命名节点**（混在普通文本中），所以用「按行扫描 + 全树禁区节点区间排除」而不是找语法树节点。
2. **【重要排雷】CM6 `RangeSetBuilder` 对 `from` 相同的 `replace` 与 `mark` 有严格 `startSide` 顺序要求**：
   - 实测 `Decoration.replace.startSide = 499999999`，`Decoration.mark.startSide = 500000000`（`replace` 数值更小须先插入）。
   - 旧 `inlineLivePreview.ts` 排序 `a.from - b.from || b.to - a.to` 在 `from` 相同且外层 `mark` 跨度更大时会先把 `mark` 插入、后插 `replace`，**实测直接抛 `Ranges must be added sorted by 'from' position and 'startSide'`**！例如 `**==高亮==**`（外层粗体 `mark` 起点与内层高亮首 `==` 的 `replace` 起点都是 2）就会触发。
   - **防法（探针已验证 100% 通过）**：`inlineLivePreview.ts` 排序比较器升级为 **`a.from - b.from || a.deco.startSide - b.deco.startSide || b.to - a.to`**（`from` → `startSide` → `to` 降序），并让高亮合流遵守「整对接受或整对放弃 + 隐藏区间两两不重叠 + 样式边界点不落隐藏区间内部」三道防线。
3. 高亮结果直接并入现有 `inlineRules.computeInlineDecorations` 返回结构，复用 `inlineLivePreview` 现成的装饰构建与 `atomicRanges`——**自动跟随 `livePreviewCompartment` 总开关与切标签缓存对齐，无需新增 ViewPlugin**。

## 三、落点文件
- 新建 `src/renderer/src/editor/highlightRules.ts`：禁区收集 + 行内扫描配对状态机 + 贴边激活判断（纯函数，Node 单测）。
- 修改 `src/renderer/src/editor/inlineRules.ts`：`ComputeInlineInput` 增加 `docText: string`；合流高亮候选与 Lezer 原有隐藏区间，执行整对冲突过滤与区间排序。
- 修改 `src/renderer/src/editor/inlineLivePreview.ts`：传入 `docText`；`allItems` 排序改为三键比较器（`from` / `startSide` / `to` 降序）；新增 `.lp-highlight` 样式（方案 A 配色）。

## 四、验收标准
1. 普通 `==高亮==` 离开光标隐藏 `==` 显示方案 A 底色与文字色；光标进入或贴边露出 `==` 且底色保留；磁盘原文字节不变。
2. `==粗体 ==加粗高亮==**` / `**==紧贴粗体==**` / `==外层 **内层粗体** 外层==` 等嵌套场景运行时不抛 `RangeError`，两种样式与显隐均正常。
3. 行内代码、围栏代码块（含未闭合代码块）、缩进代码块、URL/链接标题/自动链接内不误高亮；链接文字内允许高亮；未闭合/跨行/`====`/`== ==`/`x == y == z` 保持原样。
4. 切「源码模式」全部还原纯文本 `==` 与正常文字，切回实时预览恢复；切标签再切回不丢失；实时敲入/删坏 `==` 立即响应；方向键穿过隐藏 `==` 不卡光标。
5. Node 边界单测、build/ESLint/IDE 检查全过；真实软件 E2E 连续 2 遍全过并截图目检与配色稿一致。

## 五、实际结果与预检偏差

### 结果（全部达成）
- **代码改动全部在编辑器前端 3 个文件（后端/契约/桥零改动，零新依赖）**：
  1. 新建纯规则 `src/renderer/src/editor/highlightRules.ts`：全树收集 6 类禁区节点区间，逐行（对齐行首行尾，绝不跨行）用非重叠步进（`idx + 2`）收集未转义且不在禁区内的 `==` token，运行带「更近合法开标记重置」的贪心状态机（`canOpen`/`canClose` 均要求内侧紧邻非空白且非 `=`），计算与选择区的闭区间贴边激活标记 `active`。
  2. 修改 `src/renderer/src/editor/inlineRules.ts`：`ComputeInlineInput` 增加 `docText: string`；将高亮候选与原有 Lezer 格式结果合流——严格执行「整对接受或整对放弃」，三重防线（新增 hidden 互不重叠且不与已有重叠；高亮 mark 起止边界点不落在任何隐藏区间开区间内部；新增 hidden 不吞没已有样式 mark 边界点）全部通过才接收。
  3. 修改 `src/renderer/src/editor/inlineLivePreview.ts`：传 `docText`；`allItems` 排序升级为三键（`from` 升序 → `rank`（replace=0, mark=1）升序 → `to` 降序）；`baseTheme` 增加 `.lp-highlight`（`rgba(250, 204, 21, 0.22)` 底色 + `#fde68a` 文字色 + `border-radius: 3px`，**不设 padding** 确保显隐 `==` 时文字间距零跳动）。
- **测试全过**：
  - **Node 单测 13 组全过**：不仅测纯规则坐标/配对/激活/禁区（含未闭合代码块、缩进代码块 `CodeBlock`、`LinkTitle`、`Autolink`、URL 与链接文字区分、`\==` 转义、数学式 `x == y == z`），还把合流结果用**与产品完全相同的三键排序塞进真实 `@codemirror/state` 的 `RangeSetBuilder` 构建装饰集**——`**粗体 ==高亮==**`、`**==紧贴粗体==**`（同起点雷区）、`==外层 **内层粗体** 与 \`代码\` 混排==`、交叉畸形 `**粗体 ==一半** 另一半==`、多选区混合嵌套全部实测零 `RangeError`、隐藏区间两两零重叠。
  - **工程检查**：`npm run build`（双端 typecheck + 构建）、全量 ESLint、IDE 诊断全 0 报错。
  - **真实软件隔离环境 E2E 连续 2 遍一次全过**：普通高亮 `.lp-highlight` 底色计算样式含 `250, 204, 21`、文字色精确等于 `rgb(253, 230, 138)`；离开时 DOM 文本不含 `==`；真实鼠标点击高亮中心进入光标后该行文本露出 `==普通高亮词==` 且底色元素仍在；`Ctrl+End` 移开后重新隐藏；紧贴粗体/外层套粗体/未闭合/数学式/代码块边界全部符合预期；磁盘文件读回字节与原文 100% 相等（原文符号零丢失）；`Ctrl+左键` 新标签与切回缓存恢复正常；源码模式 `.lp-highlight` 归零且 `==` 全露出、切回实时预览恢复；实时用 `Input.insertText` 敲入新高亮立即生效、Backspace 删坏闭合后底色立即消失；全程无 `RangeError`/`Uncaught`。
  - **真实窗口截图目检**：柔雾琥珀黄底色柔和清晰、嵌粗体层次分明、代码与未闭合处干净原样，与预览稿方案 A 一致。

### 预检偏差（重大正向深化，提前排掉了一个上线必崩雷）
- **预检原排序方案不够（差点漏掉 `startSide` 雷）**：预检阶段只想到沿用 `inlineLivePreview` 的 `a.from - b.from || b.to - a.to` 排序，而**开工前 CM6 探针实测**发现：当外层 `mark` 与内层 `replace` 的 `from` 相同时（典型如 `**==紧贴粗体==**`，外层粗体 `mark` 起点 = 内层 `==` 起点 = 2），CM6 `RangeSetBuilder` 强制要求按 `startSide` 排序（实测 `replace.startSide = 499999999` < `mark.startSide = 500000000`），旧排序会直接抛 `Ranges must be added sorted by 'from' position and 'startSide'`！
  - **修正方案**：在 `DecoItem` 显式记录 `rank`（replace=0、mark=1，避免访问 TS 未公开声明的 `@internal` 字段 `startSide`），排序改为 `from` → `rank` → `to` 降序。探针与 13 组单测双重验证全部嵌套组合通过。
- **禁区节点范围比预检多补了 3 个**：预检只列了 `InlineCode`/`FencedCode`/`URL`，探针补充实测后加入了缩进代码块 `CodeBlock`、链接标题 `LinkTitle`、自动链接 `Autolink` 一并列入禁区，防误伤覆盖更完整。
- **底色 padding 细节调整**：预览稿卡片 CSS 里写了 `padding: 1px 2px`，考虑 `Decoration.mark` 的 `padding` 会在光标进出显示 `==` 时引起 inline 盒子微小位移，最终实现改为不加 `padding` 只用 `backgroundColor + border-radius`——切换时字符位置完全不动，视觉依然干净漂亮。
