<div align="center">
  <img src="resources/icon.png" width="128" height="128" alt="Cloudsidian Logo" />
  <h1>Cloudsidian</h1>
  <p><strong>像云霄一样轻盈、把数据留给自己的本地 Markdown 笔记软件</strong></p>
  <p>
    <img src="https://img.shields.io/badge/版本-v2.1.0-7C3AED" alt="Version" />
    <img src="https://img.shields.io/badge/Electron-44-47848F?logo=electron&logoColor=white" alt="Electron" />
    <img src="https://img.shields.io/badge/Vue-3-4FC08D?logo=vuedotjs&logoColor=white" alt="Vue 3" />
    <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/编辑器-CodeMirror%206-blueviolet" alt="CodeMirror 6" />
  </p>
</div>

## 关于 Cloudsidian

**Cloudsidian** 是一款模仿 Obsidian 核心体验、基于 **Electron + Vue 3 + TypeScript + CodeMirror 6** 打造的桌面笔记软件，名字取自「Cloud（云霄）」。

- **本地优先（Local-first）**：笔记就是普通文件夹里的纯文本 `.md` 文件，一个文件夹就是一个仓库（Vault）。没有任何私有格式，卸载软件也不会丢一个字符。
- **Live Preview 实时预览**：编辑框里直接看到排版效果——光标离开时隐藏 Markdown 标记符号，光标进入或贴边时符号立刻显形方便修改；磁盘上保存的始终是完整原始 Markdown。
- **可靠不丢稿**：原子写入、防误删复活、Windows 系统回收站可还原、切换前自动保存未保存草稿、外部修改冲突明确询问。

## 下载与安装（Windows）

前往右侧 **Releases** 页面下载最新版本（如 `v2.0.0`）：

1. 下载附件 **`Cloudsidian-Setup-2.0.0.exe`**（NSIS 引导式安装包，非一键静默安装）。
2. 双击运行安装向导，可以：
   - 选择「仅当前用户」或「所有用户」安装；
   - **自定义安装目录**；
   - 自动创建桌面与开始菜单快捷方式。
3. **关于蓝色 SmartScreen 提示**：因为项目未购买商业代码签名证书，Windows 首次运行可能弹出「Windows 已保护你的电脑」。点击 **「更多信息」 → 「仍要运行」** 即可正常安装与运行。
4. 安装完成后打开软件，点击左上角 **「切换仓库」** 选择一个本地文件夹即可开始记笔记。

## 核心功能一览（v2.0.0）

### 编辑器与实时预览（Live Preview）

- **CodeMirror 6 底座**：行号、当前行高亮、GFM 语法高亮、独立撤销栈（切换不同笔记按 `Ctrl+Z` 不会串内容）。
- **11 项常用格式实时美化**：
  - 行内：`**粗体**`、`*斜体*`、`***粗斜体***`、`` `行内代码` ``、`~~删除线~~`；
  - 块级：`#`~`######` 六级标题（隐藏 `#` 大字显示）、`>` 引用竖线块、`-` 无序列表圆点；
  - 高效组件：**可鼠标直接点击打勾的任务复选框 `- [ ]` / `- [x]`**（改写原文、自动保存、`Ctrl+Z` 可撤销）、`---` 细横线分割线、灰底圆角代码块 + 语言角标。
- **一键切换模式**：编辑区右上角「实时预览 / 源码模式」胶囊按钮热切换，随时核对纯文本原文，切换本身不弄脏文件。
- **日常编辑手感（v2.1.0 新增）**：`Ctrl+F` 全中文深色查找替换面板（支持正则/大小写/全词，只搜索不弄脏文件）；长段落自动软换行与深色细滚动条；列表/任务/引用回车智能续行（任务新行自动未勾、编号自增，空标记行回车保留原符号并下移新增普通空行）。

### 文件与仓库管理

- **文件树浏览与保护**：只展示目录和 `.md` 文件（自动跳过 `.git` 等隐藏目录与符号链接，防死循环）；新建、重命名、删除全部带重名与非法字符校验。
- **删除进系统回收站**：使用 Windows 原生回收站（`shell.trashItem`），删错随时去桌面「回收站」还原；删除当前打开的笔记会自动停止自动保存，杜绝文件被"写回复活"。
- **原子写入防坏文件**：先写唯一临时文件再替换目标，遇 Windows 杀毒/索引短暂锁文件自动退避重试。
- **右键菜单效率工具**：
  - 新建笔记 / 新建文件夹、重命名、移入回收站；
  - **复制**：将文件本体放进 Windows 原生文件剪贴板，与资源管理器 `Ctrl+V` 直接互通；
  - **粘贴**：从剪贴板把文件复制粘贴进指定目录（源文件不动，同名自动生成 `- 副本` 绝不覆盖；剪贴板无文件时置灰）；
  - **在文件资源管理器中显示**：自动打开文件夹并定位高亮目标文件。
- **彩色图标工具栏**：四个常用操作采用语义色图标按钮（紫加号=笔记、蓝加号=文件夹、黄铅笔=重命名、红芯垃圾桶=删除），配悬停文字提示。
- **一键今日日记**：点工具栏「今日」按钮，自动打开或新建当天的 `YYYY-MM-DD.md`（本地时区日期，已有内容绝不覆盖）。

### 智能状态与外部协同

- **`Ctrl+P` 快速找文件**：文件名/路径分词过滤与相关度排序、`↑↓`/`Enter`/`Esc` 全键盘操作；空输入时展示最近打开的 8 篇笔记；打开深层文件自动展开左侧父目录并滚到可见位置。
- **记忆上次工作现场**：重启软件自动恢复上次仓库，并自动打开你上次正在看的那篇笔记（文件已失效时安静回退不报错）。
- **外部文件修改自动刷新与防覆盖（F-11）**：与 VS Code 等外部编辑器同时打开同一仓库时——外部新增/删除自动刷新左侧文件树（保留折叠状态），外部保存自动同步当前笔记；若本地有未保存草稿而遇外部修改，弹出三态选择框（使用外部版本 / 保留我的草稿并保存 / Esc 暂缓并暂停自动保存），绝不静默覆盖任何一边的内容。

## 快捷键速查

| 快捷键 | 作用 | 说明 |
|---|---|---|
| `Ctrl + P` | 打开 / 关闭快速找文件 | 输入文件名关键词回车秒开，支持最近打开列表 |
| `Ctrl + S` | 立即保存当前笔记 | 平时打字停止 1 秒也会自动保存 |
| `Ctrl + F` | 当前笔记内查找 / 替换 | 中文面板；`F3` 下一处、`Shift+F3` 上一处、`Esc` 关闭 |
| `Ctrl + Z` / `Ctrl + Y` | 撤销 / 重做 | 含撤销任务列表勾选；不同笔记间互不污染 |
| `Enter` / `Esc` | 弹窗确认 / 取消或关闭 | 输入弹窗与快速找浮层通用 |

完整功能细节与隐藏用法请阅读项目根目录的 **[《使用手册.md》](使用手册.md)**。

## 技术栈与架构

- **桌面与构建**：Electron + electron-vite + TypeScript
- **界面**：Vue 3（Composition API + `reactive` 轻量共享状态模块，未引入 Pinia）
- **编辑器**：CodeMirror 6 + `@codemirror/lang-markdown`（开启 GFM）+ `@lezer/markdown`（Live Preview 装饰扩展完全自写）
- **文件监听**：`chokidar@4`（锁 4.x 兼容 CommonJS 主进程）
- **打包发布**：electron-builder（NSIS 引导式安装包）

项目遵循**单向分层架构**（低耦合、职责单一）：

```
界面层 src/renderer/（Vue 组件、workspace.ts 共享状态、editor/ Live Preview 纯规则与扩展）
   ↓ window.api.*（ipcRenderer.invoke）  /  ↑ 主进程事件推送（webContents.send）
桥层   src/preload/（contextBridge 暴露白名单方法，不暴露原始 fs / ipcRenderer）
   ↓
控制层 src/main/ipc/（ipcMain.handle 接请求、调业务层、调用 dialog/shell 系统能力、推送监听事件）
   ↓
业务层 src/main/services/（纯 TypeScript，不 import Electron：路径校验、保存保护、监听判定等）
   ↓
文件层 src/main/fs/（唯一碰磁盘的层：vaultFs.ts 原子写入与目录读写、watcherFs.ts 监听、clipboardFs.ts 系统剪贴板）
```

共享类型与 IPC 频道常量统一放在 `src/shared/`。更多架构说明见 `docs/architecture.html`（用浏览器打开），项目需求池、决策记录与执行规范见 **[《备忘录.md》](备忘录.md)**，各功能预检与复盘档案见 `docs/plans/`。

## 本地开发与打包

环境要求：Node.js 20+（开发使用 Node 24 验证通过）、npm。

```bash
# 1. 安装依赖（项目 .npmrc 已配置国内 Electron 镜像）
npm install

# 2. 启动开发环境（带界面热更新）
npm run dev

# 如需同时监听主进程 / preload 改动并自动重启 Electron：
npx electron-vite dev --watch

# 3. 类型检查与构建产物（输出到 out/ 目录）
npm run build

# 4. 打包 Windows NSIS 引导式安装包（输出到 dist/ 目录）
npm run build:win
```

## 版本路线与非目标

- **v1.0.0**：最小可用 MVP——打开本地仓库、文件增删改、纯文本编辑与原子保存、初版预览（含 NSIS 安装包）。
- **v1.1.0 ~ v1.3.0**（内部里程碑，仅打 tag 未发 Release）：转向单栏 CodeMirror 6 Live Preview，完成行内与块级装饰、任务复选框/分割线/代码块美化、格式全量盘点。
- **v2.0.0（正式发行版，含安装包 Release）**：Live Preview 成熟形态 + 自定义云霄图标与新图标工具栏 UI + `Ctrl+P` 快速找文件 + 外部文件自动刷新与冲突保护 + 重启恢复现场 + 右键系统剪贴板互操作与资源管理器定位 + 今日日记，并首次完整发布正式 README 与 Release Notes。
- **v2.1.0（当前版本，纯版本控制标签含更新说明附注）**：新增 `Ctrl+F` 中文深色查找替换面板、长段落自动软换行与暗色细滚动条、列表/任务/引用回车智能续行（含空标记行回车保留符号下移新增普通空行的方案 A 手感规则）。
- **规划至 v3.0.0**（暂未实现，当前显示源码文本属于预期）：双向链接 `[[ ]]` 跳转与反向链接面板、重命名自动更新双链、「在侧边打开」多编辑面板。
- **长期非目标**：不自建云同步服务器、不做多人实时协同与账号体系（笔记是纯 `.md` 文件，可自由配合网盘或 Git 自行管理）。
