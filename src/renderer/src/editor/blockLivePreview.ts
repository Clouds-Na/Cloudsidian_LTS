// 界面层 · 块级 Live Preview 的 CodeMirror 6 薄封装（标题 / 引用 / 圆点列表）
import type { Extension, Range } from '@codemirror/state'
import { Prec } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view'
import type { DecorationSet, ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { computeBlockDecorations } from './blockRules'
import type { QuoteRevealMode } from '../../../shared/settings'

const blockStyles = EditorView.baseTheme({
  '& .lp-heading': {
    fontWeight: '700',
    color: 'var(--lp-heading-color)'
  },
  '& .lp-h1': {
    fontSize: '1.85em'
  },
  '& .lp-h2': {
    fontSize: '1.5em'
  },
  '& .lp-h3': {
    fontSize: '1.28em'
  },
  '& .lp-h4': {
    fontSize: '1.14em'
  },
  '& .lp-h5': {
    fontSize: '1.05em'
  },
  '& .lp-h6': {
    fontSize: '1em',
    color: 'var(--lp-h6-color)'
  },
  '& .lp-quote-line': {
    borderLeft: '3px solid var(--lp-quote-border)',
    backgroundColor: 'var(--lp-quote-bg)',
    color: 'var(--lp-quote-color)',
    paddingLeft: '10px'
  },
  '& .lp-bullet': {
    display: 'inline-block',
    width: '1.2em',
    textAlign: 'center',
    color: 'var(--lp-bullet-color)',
    fontWeight: '700'
  }
})

class BulletWidget extends WidgetType {
  override eq(other: WidgetType): boolean {
    return other instanceof BulletWidget
  }

  override toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'lp-bullet'
    span.textContent = '•'
    return span
  }

  override ignoreEvent(): boolean {
    return true
  }
}

const sharedBullet = new BulletWidget()

function buildPlanSets(
  view: EditorView,
  quoteRevealMode: QuoteRevealMode
): {
  decorations: DecorationSet
  hiddenOnly: DecorationSet
} {
  const docLength = view.state.doc.length
  const selections = view.state.selection.ranges.map((r) => ({ from: r.from, to: r.to }))
  const plan = computeBlockDecorations({
    tree: syntaxTree(view.state),
    docText: view.state.doc.toString(),
    selections,
    quoteRevealMode,
    from: Math.max(0, view.viewport.from - 600),
    to: Math.min(docLength, view.viewport.to + 600)
  })

  // 使用官方 Decoration.set(ranges, true) 自动按 from + startSide 正确排序，兼容行首零长 line 与非零 replace 共存
  const ranges: Range<Decoration>[] = []
  const atomicRangesList: Range<Decoration>[] = []

  for (const r of plan.replaces) {
    const deco =
      r.kind === 'bullet' ? Decoration.replace({ widget: sharedBullet }) : Decoration.replace({})
    ranges.push(deco.range(r.from, r.to))
    // 原子区间只含非空替换区间（圆点本身也是 widget 原子；不含零长 line 装饰）
    atomicRangesList.push(Decoration.replace({}).range(r.from, r.to))
  }

  for (const line of plan.lines) {
    ranges.push(Decoration.line({ class: line.className }).range(line.lineFrom))
  }

  return {
    decorations: Decoration.set(ranges, true),
    hiddenOnly: Decoration.set(atomicRangesList, true)
  }
}

/**
 * 每次调用都新建独立 ViewPlugin 实例（闭包捕获 quoteRevealMode）：
 * 避免模块级单例在 livePreviewCompartment.reconfigure 时因扩展引用相等被 CM 复用，导致改设置后装饰不刷新。
 */
export function blockLivePreview(quoteRevealMode: QuoteRevealMode = 'block'): Extension {
  class BlockLivePreviewPlugin {
    decorations: DecorationSet
    hiddenOnly: DecorationSet

    constructor(view: EditorView) {
      const built = buildPlanSets(view, quoteRevealMode)
      this.decorations = built.decorations
      this.hiddenOnly = built.hiddenOnly
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.selectionSet || update.viewportChanged) {
        const built = buildPlanSets(update.view, quoteRevealMode)
        this.decorations = built.decorations
        this.hiddenOnly = built.hiddenOnly
      }
    }
  }

  const pluginSpec = ViewPlugin.fromClass(BlockLivePreviewPlugin, {
    decorations: (plugin) => plugin.decorations
  })

  return Prec.high([
    pluginSpec,
    EditorView.atomicRanges.of((view) => view.plugin(pluginSpec)?.hiddenOnly ?? Decoration.none),
    blockStyles
  ])
}
