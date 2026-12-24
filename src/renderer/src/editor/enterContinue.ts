// 界面层 · Markdown 智能回车续行（纯规则 + 官方命令委托，不 import Vue/Electron，可在 Node 直接测试）
//
// 方案 A（用户 F-45 拍板，取代 F-35 原「空项清前缀退出」规则）：
// 1. 「有正文内容」的列表 / 任务 / 引用行：委托官方 insertNewlineContinueMarkup 自动续行
//    （如 "- 苹果" -> 下一行 "- "；已勾任务 "- [x]" -> 下一行未勾 "- [ ]"；有序数字自动 +1）。
// 2. 「空的标记行」（只有 - 、1. 、- [ ] 、> 等标记和空白、没有任何正文文字）：
//    绝不删除或修改用户已敲出的符号！保留当前行原样不动，在行尾插入一个换行，把光标放到下一行普通空行开头。
//    代码块 / 行内代码内的标记行不走此规则，交给默认行为。
// 3. 本文件只处理 Enter；Backspace 由外部 baseExtensions.ts 原样保留官方绑定。

import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'

/**
 * 判断一行文本是否是「空的列表 / 任务 / 引用标记行」（只有标记符号和空白，无正文文字）。
 * 覆盖：`- `、`1. `、`1) `、`- [ ] `、`- [x] `、`>` 及无尾空格写法如 `-`、`1.`。
 * 排除 `-苹果`（紧贴正文）、`---` 分割线、`->` 箭头等情况。
 */
export function isBareListOrQuoteMarkerLine(lineText: string): boolean {
  return /^\s*(?:[-*+]|\d+[.)])\s*(?:\[[ xX]\]\s*)?$/.test(lineText) || /^\s*>\s*$/.test(lineText)
}

/**
 * 判断给定位置在语法树中是否属于指定容器（ListItem 或 Blockquote），且不在代码块/行内代码内部。
 * side = 1：优先进入从 pos 位置开始的内部子节点，避免在节点左边界用 -1 落回外层 Document。
 */
export function isPositionInContainer(
  tree: ReturnType<typeof syntaxTree>,
  pos: number,
  containerNames: string[]
): boolean {
  let cur: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = tree.resolveInner(
    pos,
    1
  )
  while (cur) {
    if (
      cur.type.name === 'FencedCode' ||
      cur.type.name === 'CodeBlock' ||
      cur.type.name === 'InlineCode'
    ) {
      return false
    }
    if (containerNames.includes(cur.type.name)) return true
    cur = cur.parent
  }
  return false
}

/**
 * Enter 智能续行命令：命中时返回 true 拦截默认换行；未命中返回 false 交给后续 defaultKeymap 普通换行。
 */
export function smartEnterContinue(view: EditorView): boolean {
  const state = view.state
  const main = state.selection.main

  // 单光标下检查「空标记行保留符号、下移新增普通空行」规则（方案 A）
  if (state.selection.ranges.length === 1 && main.empty) {
    const line = state.doc.lineAt(main.head)
    if (isBareListOrQuoteMarkerLine(line.text)) {
      const isQuote = line.text.trimStart().startsWith('>')
      const firstNonSpaceOffset = line.text.search(/\S/)
      const tree = syntaxTree(state)
      const belongs = isPositionInContainer(
        tree,
        line.from + firstNonSpaceOffset,
        isQuote ? ['Blockquote'] : ['ListItem']
      )
      if (belongs) {
        // 只在当前行末尾纯插入一个换行：当前行字符一个不动，光标稳稳落到下一行空行开头
        const insertPos = line.to
        view.dispatch({
          changes: { from: insertPos, to: insertPos, insert: '\n' },
          selection: { anchor: insertPos + 1 }
        })
        return true
      }
    }
  }

  // 其余场景（含非空列表/任务/引用续行）委托官方 insertNewlineContinueMarkup；
  // 其返回 false 时本函数也返回 false，自动回退给后续 defaultKeymap 普通换行。
  return insertNewlineContinueMarkup(view)
}
