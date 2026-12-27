// 界面层 · 行内 Live Preview 的 CodeMirror 6 扩展封装（薄接线层）
// 核心显隐规则在纯函数模块 ./inlineRules.ts；本文件只负责把规则转成 CM6 装饰与原子区间
import type { Extension } from '@codemirror/state'
import { Prec, RangeSetBuilder } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view'
import type { DecorationSet, ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { computeInlineDecorations } from './inlineRules'

const lpStyles = EditorView.baseTheme({
  '& .lp-strong': {
    fontWeight: '700'
  },
  '& .lp-em': {
    fontStyle: 'italic'
  },
  '& .lp-code': {
    fontFamily: 'var(--mono-font)',
    fontSize: '0.92em',
    backgroundColor: 'var(--lp-inline-code-bg)',
    color: 'var(--lp-inline-code-color)',
    borderRadius: '4px',
    padding: '1px 4px'
  },
  '& .lp-strike': {
    textDecoration: 'line-through',
    color: 'var(--lp-strike-color)'
  },
  // F-43 高亮荧光笔（用户定稿方案 A 柔雾琥珀黄）：不设 padding 使光标显隐 == 时文字间距零跳动
  '& .lp-highlight': {
    backgroundColor: 'var(--lp-hl-bg)',
    color: 'var(--lp-hl-color)',
    borderRadius: '3px'
  }
})

function buildPlanSets(view: EditorView): {
  decorations: DecorationSet
  hiddenOnly: DecorationSet
} {
  const docLength = view.state.doc.length
  const selections = view.state.selection.ranges.map((r) => ({ from: r.from, to: r.to }))
  const plan = computeInlineDecorations({
    tree: syntaxTree(view.state),
    docText: view.state.doc.toString(),
    selections,
    from: Math.max(0, view.viewport.from - 200),
    to: Math.min(docLength, view.viewport.to + 200)
  })

  // 1. 画面装饰集合（隐藏 replace + 样式 mark）
  // rank 对应 CM6 startSide 顺序：replace(0, startSide 499999999) 必须排在同 from 的 mark(1, startSide 500000000) 之前
  // 否则嵌套如 **==高亮==** 中 mark[2,10] 与 replace[2,4] 同起点时会抛 Ranges must be added sorted by from and startSide
  type DecoItem = {
    from: number
    to: number
    rank: number
    deco: Parameters<RangeSetBuilder<Decoration>['add']>[2]
  }
  const allItems: DecoItem[] = []
  for (const h of plan.hidden) {
    allItems.push({ from: h.from, to: h.to, rank: 0, deco: Decoration.replace({}) })
  }
  for (const m of plan.marks) {
    allItems.push({
      from: m.from,
      to: m.to,
      rank: 1,
      deco: Decoration.mark({ class: m.className })
    })
  }
  allItems.sort((a, b) => a.from - b.from || a.rank - b.rank || b.to - a.to)

  const builder = new RangeSetBuilder<Decoration>()
  for (const item of allItems) {
    builder.add(item.from, item.to, item.deco)
  }

  // 2. 仅供 atomicRanges 使用的「纯隐藏区间」集合（避免可见样式 mark 被误当原子跳过）
  const hiddenBuilder = new RangeSetBuilder<Decoration>()
  for (const h of plan.hidden) {
    hiddenBuilder.add(h.from, h.to, Decoration.replace({}))
  }

  return { decorations: builder.finish(), hiddenOnly: hiddenBuilder.finish() }
}

class InlineLivePreviewPlugin {
  decorations: DecorationSet
  hiddenOnly: DecorationSet

  constructor(view: EditorView) {
    const built = buildPlanSets(view)
    this.decorations = built.decorations
    this.hiddenOnly = built.hiddenOnly
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.selectionSet || update.viewportChanged) {
      const built = buildPlanSets(update.view)
      this.decorations = built.decorations
      this.hiddenOnly = built.hiddenOnly
    }
  }
}

const inlineLivePreviewPlugin = ViewPlugin.fromClass(InlineLivePreviewPlugin, {
  decorations: (plugin) => plugin.decorations
})

/**
 * 行内 Live Preview 完整扩展（装饰 ViewPlugin + atomicRanges + 基础样式打包在一起）。
 * 放进 Compartment 后，切到源码模式（传 []）时三者会一起移除，不残留原子跳过行为。
 */
export function inlineLivePreview(): Extension {
  return Prec.high([
    inlineLivePreviewPlugin,
    EditorView.atomicRanges.of(
      (view) => view.plugin(inlineLivePreviewPlugin)?.hiddenOnly ?? Decoration.none
    ),
    lpStyles
  ])
}
