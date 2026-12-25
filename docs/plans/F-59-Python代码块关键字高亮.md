# F-59 Python 代码块关键字高亮（单语言试点）

> **状态**：已完成
> **日期**：2026-12-25
> **关联需求池**：`F-59`（总盘子 `F-58` 下的首个单语言实验试点）

## 一、做什么与不做什么（方案定稿 + 配色定稿）

- **方案定稿（用户 2026-12-25 拍板「按你推荐的来，js 本轮不做，统一显示 Python，其余你决定」）**：
  - **只做 Python 颜色**：外壳识别表写成通用映射结构便于未来扩展，但本轮仅 Python 挂正文高亮；`js` 等其它语言代码块本轮正文保持现状不着色（用户说 js 只是提醒以后再做）。
  - **标签识别（忽略大小写 + 别名）**：取围栏 `CodeInfo` 文本 trim 后第一个空白分隔词，转小写查 Python 别名表（`python`、`py`、`python3`、`py3`）。命中时：① 左上角角标统一显示规范名 **`Python`**；② 正文上 Python 语法颜色。
  - **非 Python 标签与无标签的角标**：非空非 Python 标签（如 `js`、`text`，或 `js {1,3}`）角标只显示**第一个词原文**（不带 `{1,3}` 附加参数尾巴）；完全不写标签（或首词为 `{...}` 纯参数）仍显示默认 `code` 角标（保持现状）。正文均不染。
  - **只上色、不藏字**：Python 代码正文只做文字颜色标记，不隐藏任何代码字符。光标在代码块内编辑时关键字颜色照常亮；首尾 ```` ``` ```` 围栏仍按 `F-23` 规则（光标离开隐藏露角标，光标进入或贴边露出）。
  - **未闭合代码块也上色**：只要首行标签识别为 Python，即使尚未写闭合 ```` ``` ````，代码正文照常上色（行底色与上色不受 `codeMarks.length` / `active` 限制）。
  - **覆盖的着色角色（6 类）**：
    - `keyword`：Python 3.12 全部 35 个硬关键字中的 32 个语句关键字（`and`~`yield`）+ 软关键字 **`match`/`case`（仅行首去空白后第一个词位置染色）**；
    - `constant`：`True` / `False` / `None`（35 个硬关键字的另外 3 个字面量常量）；
    - `string`：单/双引号字符串、三引号跨行字符串 `'''`/`"""`（含 `r`/`b`/`u`/`f` 及组合前缀），`f"..."` 第一版整段同色不拆 `{变量}` 插值；
    - `comment`：`#` 到行尾的单行注释；
    - `number`：整数、浮点、科学计数与 `0x`/`0o`/`0b` 进制字面量（含 `_` 分隔符）；
    - `special`：`self` 特殊变量与行首装饰器 `@xxx`（含点分路径）。
    - 普通变量名与普通标点保持默认浅色（`#abb2bf` 系），不搞彩虹屏；软关键字 `_` 与 `type` **不当关键字染**（防 `for _ in ...`、`type(x)` 误染）。
  - **优先级与边界**：字符串与注释优先级高于关键字（注释里的 `def`、字符串里的 `return` 绝不染成关键字）；单行字符串未闭合遇换行停止（防漏引号污染后续行），三引号未闭合到块尾；代码块内 `==` 不触发 `==高亮==` 荧光笔（既有 `FencedCode` 禁区保护）、`**` 不触发粗体（代码正文在 Markdown 语法树为 `CodeText`）。
  - **开关规则**：跟随 Live Preview 总开关（实时预览开启时上色，切「源码模式」恢复纯源码显示），不加独立设置开关，不做持久化新增字段。
- **配色定稿（用户选方案 C = VS Code Dark+ 经典风；并拍板以后配色问题默认用 VSCode Dark 风格由 AI 直接定不再过问）**：
  - 关键字 `keyword` = `#569cd6`；字符串 `string` = `#ce9178`；注释 `comment` = `#6a9955`（直立不斜体）；数字 `number` = `#b5cea8`；常量 `True/False/None` = `#569cd6`；`self` 与装饰器 `special` = `#4fc1ff`；普通变量与标点保持默认浅色；语言角标保持 `#9b98b5`。
  - 颜色集中写入新建占位语义色表 `src/renderer/src/editor/syntaxTheme.ts`（供后续 V4 主题系统替换使用），不散落在词法扫描逻辑里。存量旧样式本轮不做主题重构或 `var()` 埋管（用户明确「大不了 V4 到时候进行一场大重构」）。
- **采用技术路线**：路线 B（零新增 npm 依赖，自写 Python 词法纯函数状态机 + `Decoration.mark` 独立类名走现有 `extraLivePreview` 管道上色），不用 `codeLanguages` 官方包路线（已在预检对比，见备忘录 `6.6`）。

## 二、涉及文件与分层落点

- 全部在界面层 `src/renderer/src/editor/`，不改主进程/IPC/业务层/配置：
  - 新建 `syntaxTheme.ts`：集中占位语法色表 `SyntaxTokenColors` 与 `DEFAULT_SYNTAX_TOKEN_COLORS`（VS Code Dark+ 值），注释标明 V4 `F-60` 主题替换位置。
  - 新建 `pythonHighlightRules.ts`：纯函数与常量（别名表、`resolveCodeBlockLanguage`、`computePythonTokens`、`PYTHON_ROLE_CLASS_NAMES`），零 DOM/Vue/Electron 依赖。
  - 修改 `extraRules.ts`：`ExtraDecorationPlan` 新增 `marks: Array<{ from: number; to: number; className: string }>`；`FencedCode` 分支中左上角 `lang` 改用 `resolveCodeBlockLanguage(infoText).badgeText`；Python 上色计算放在行底色处理之后、未闭合/激活提前 `return` 之前，扫描区间严格限定在该 `FencedCode` 的 `CodeText` 节点正文区间（无 `CodeText` 时用首行换行后到末行行首的安全区间兜底）。
  - 修改 `extraLivePreview.ts`：`extraStyles` 增加 6 个 Python 角色类（颜色取自 `DEFAULT_SYNTAX_TOKEN_COLORS`）与角标色引用色表；`buildPlanSets` 将 `plan.marks` 以 `Decoration.mark({ class: m.className })` push 进 `ranges` 走 `Decoration.set(ranges, true)` 排序，**绝不 push 进 `atomicRangesList`**。
- 测试素材：`D:\Thrid_D\dev-test-vault\S4.md` 已提前备好（含 35 硬关键字完整块、`py` 别名块、`pYThon` 块，保留原 `js` 块与无标签块作对照）。
- 文档：《备忘录.md》（F-59 状态、配色规则、第五章落点）、`docs/plans/F-59-Python代码块关键字高亮.md` 复盘、《使用手册.md》第四章代码块与第八章已知边界、《README.md》代码块特性描述。本轮不升版本号、不 git commit。

## 三、关键难点与应对

1. **跨行三引号在视口截断下状态丢失**：不按视口起止截断 Python 块扫描，而是对每个 `FencedCode` 块的 `CodeText` 正文区间**从头完整扫到尾**（预检实测 S4 主块 2044 字符仅 0.65ms）。
2. **颜色 mark 与首尾围栏 replace 重叠或原子跳过光标**：
   - `CodeText` 区间天然在首行围栏换行之后、末行换行之前（探针实测 `CodeMark[1292,1295], CodeInfo[1295,1301], CodeText[1302,3262], CodeMark[3263,3266]`），与 `lang` replace `[firstMark.from, firstLineEnd]` 及末行 `hide` replace 无交集；
   - 词法状态机单指针左到右单向消费，`marks` 自身两两不重叠、按 `from` 升序；
   - `marks` 只进 `ranges` 不进 `atomicRangesList`，并用真实 `RangeSetBuilder` / `Decoration.set` 在 Node 压测不抛错。
3. **误染陷阱**：注释里的英文关键字、字符串内 `#`、转义引号 `\"`、变量名子串（`define`/`iffy` 用单词整体扫描自然不误判）、软关键字在普通表达式中的误染（限定 `atLineStart`）均需专项单测断言覆盖。
4. **与智能回车 `enterContinue.ts` 兼容**：未改语法树（路线 B 不动 Lezer 解析），`FencedCode` 祖先排除逻辑零影响。

## 四、验收标准与测试边界

1. Node 纯函数单测：别名大小写与参数尾巴处理全过；35 个硬关键字全命中、软关键字规则精确；字符串/注释/转义/未闭合跨行边界全过；`computeExtraDecorations` 产出区间有序不重叠且 `marks` 均在 `FencedCode` 内部；真实 `Decoration.set` / `RangeSetBuilder` 构建成功。
2. `npm run build`（双端 typecheck + 构建）与 ESLint 全部通过。
3. 隔离真实软件 E2E（独立临时仓库副本 + 独立 `--user-data-dir`，绝不碰 `D:\笔记`、真实 `%APPDATA%` 与用户正在运行的 Cloudsidian 实例）：
   - `python` / `py` / `pYThon` / `Python` 块正文 `.lp-py-*` 角色 span 存在且 `getComputedStyle` 颜色精确等于方案 C 色值（`rgb(86, 156, 214)` 等），左上角 `.lp-code-lang` 文本均为 `Python`；
   - 光标点击进 Python 代码行内部：首尾 ```` ``` ```` 露出且 `.lp-py-kw` 颜色仍存在；移到块外围栏重新隐藏；
   - 未闭合 Python 块正文也有 `.lp-py-*` 颜色且首行围栏不隐藏；
   - `js` 对照块与无标签 `code` 块正文无任何 `.lp-py-*` 元素，`js` 块角标仍为 `js`；
   - 切「源码模式」后 Python 颜色类消失，切回实时预览恢复；
   - 在 Python 块内打字新增 `def` 立即上色、`Ctrl+Z` 撤销正常、自动保存落盘到临时仓库文件内容正确，保存的 `.md` 原文字符不含任何 HTML/颜色标签。
- 测试完成后清理临时目录与测试进程，不污染仓库、不动用户实例。

## 五、实际结果与预检偏差

### 结果（全部达成，已按用户定稿方案 C 与路线 B 落地）

- **代码改动（全部在界面层 `src/renderer/src/editor/`，零主进程/IPC/设置改动、零新增 npm 依赖）**：
  - 新建 `src/renderer/src/editor/syntaxTheme.ts`：集中占位语义色表 `DEFAULT_SYNTAX_TOKEN_COLORS`（方案 C VS Code Dark+ 值：keyword `#569cd6`、string `#ce9178`、comment `#6a9955`、number `#b5cea8`、constant `#569cd6`、special `#4fc1ff`、角标 `#9b98b5`），注释标明供 V4 `F-60` 主题系统替换。
  - 新建 `src/renderer/src/editor/pythonHighlightRules.ts`：`resolveCodeBlockLanguage`（取首词 trim，Python 别名忽略大小写统一角标 `Python`，非 Python 标签取原文首词不带参数尾巴，无标签/纯参数返回 `code`）与 `computePythonTokens`（单指针状态机扫描，输出 6 类角色区间）。
  - 修改 `extraRules.ts`：`ExtraDecorationPlan` 新增独立 `marks` 字段；`FencedCode` 分支用 `resolveCodeBlockLanguage` 规范化 `lang` 角标；Python 上色计算放在行底色循环之后、`active || codeMarks.length < 2` 提前 `return` **之前**，保证**未闭合块与光标在块内都上色**；扫描区间取 `CodeText` 节点完整正文区间，与首尾围栏 `replace` 区间零交集。
  - 修改 `extraLivePreview.ts`：`extraStyles` 增加 6 个角色类（颜色引用 `DEFAULT_SYNTAX_TOKEN_COLORS`）；`plan.marks` 以 `Decoration.mark` 合入 `ranges` 走官方 `Decoration.set(ranges, true)` 自动排序，**未加入 `atomicRangesList`**。
- **规则与偏好同步**：用户本轮拍板「配色问题以后默认用 VSCode Dark 风格由 AI 定不再询问、现在颜色只是占位符、V4 `F-60` 再做主题系统（届时可大重构），现在不做提前 `var()` 埋管或主题大重构」——已同步《备忘录.md》第六章规则、决策记录与长期记忆。
- **测试全部通过**：
  - 纯函数单测（tsc 编译至临时目录 + Node `assert`）：16 组标签解析用例（含 `pYThon`、`py {1,3}`、`{1,3}`、空标签）；软关键字句首 `match`/`case` 精确而 `for _`/`type` 不误染；注释/转义/前缀/未闭合单行串与未闭合三引号边界全过；35 硬关键字全覆盖；与真实 `@lezer/markdown` 语法树集成后 `replaces` 与 `marks` 无任何交集；官方 `Decoration.set(ranges, true)` 与按 `startSide` 排序的 `RangeSetBuilder` 双重压测通过。
  - `npm run build`（双端 typecheck + 构建）通过；Prettier 格式化后 4 个改动文件 ESLint **0 error 0 warning**；ReadLints IDE 诊断 0 问题。
  - 隔离真实软件 E2E（独立临时 vault 与 `--user-data-dir`，只加载刚构建的 `out/` 产物，未碰用户真实笔记库与用户开着的 Cloudsidian 实例 PID 8020）**6 大场景全过**：
    1. 6 类角色 span 的 `getComputedStyle().color` 精确等于 `rgb(86,156,214)`、`rgb(206,145,120)`、`rgb(106,153,85)`、`rgb(181,206,168)`、`rgb(86,156,214)`、`rgb(79,193,255)`；注释 `def return` 在单个绿 span 内、字符串 `"字符串 def"` 在单个字符串色 span 内未被拆染；4 个 Python 别名块角标均为 `Python` 且有 `js` 与 `code` 角标；`js` 块与无标签块 `.lp-py-*` 数量为 0；
    2. 点击光标进入 Python 代码行内部：首尾围栏露出，`.lp-py-kw` 颜色仍为 `rgb(86,156,214)`；
    3. 未闭合 `py` 块首行围栏显示、正文 `def` 照常上色；
    4. 副栏模式按钮切「源码模式」`.lp-py-kw` 归零，切回实时预览恢复；
    5. 编辑器内输入注释立即变绿、`Ctrl+Z` 正常撤销、自动保存落盘到临时 `.md` 的原文不含任何 `<span`/`lp-py-` 标签；
    6. 真实 `S4.md` 大样本打开滚动抽查正常渲染 Python 高亮。
  - E2E 结束后仅清理本次测试 spawn 的进程树与临时目录，核验用户原有 Cloudsidian 4 个进程全部完好存活，无测试残留。

### 与预检方案的偏差（产品实现零偏差，测试脚本踩了 3 个自身小坑）

- **产品实现与预检完全一致**，零功能偏差、未新增依赖；仅预检提到「可用真实 RangeSetBuilder 压测」在测试中验证出：产品用 `Decoration.set(ranges, true)` 最稳（内部自动按 `from` + `startSide` 排序，兼容 `line` 零长、`replace`、`mark` 共存）；若测试脚本自己用裸 `RangeSetBuilder` 手动 `add` 同起点区间，必须额外按 `startSide` 排序，只按 `from` 排会抛 `Ranges must be added sorted...`（再次印证 F-43 铁律）。
- **测试脚本自身排雷记录（非产品 bug）**：
  1. 单测第一次把光标停在文档位置 `0` 触发首代码块「贴边即激活」导致首块不显示角标——改为把测试光标停放在普通正文段落中间（避开代码块边界）即过。
  2. 裸 `RangeSetBuilder` 测试未排 `startSide`（同上，改为按 `startSide` 排序压测后双过）。
  3. E2E 断言第一次漏写了字符串两端的英文双引号（token 区间含引号为 `"字符串 def"`），后又在 PowerShell 内嵌命令替换测试脚本时把括号改坏——教训重申：**改 `.mjs` 测试脚本直接用 Edit 工具或临时 `.py` 脚本文件，绝不用 PowerShell 内嵌字符串替换 JS 引号括号**；修正后 E2E 一次性 6 场景全过。
