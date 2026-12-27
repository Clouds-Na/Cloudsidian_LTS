// 界面层 · 格式防漏补充包 CodeMirror 6 薄封装（任务复选框 / 分割线 / 代码块外观）
import type { Extension, Range } from '@codemirror/state'
import { Prec } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view'
import type { DecorationSet, ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { computeExtraDecorations } from './extraRules'
import { DEFAULT_SYNTAX_TOKEN_COLORS } from './syntaxTheme'

/**
 * 点击复选框切换任务状态：只改写当前行方括号 3 个字符（[ ] ↔ [x]），走标准事务进撤销栈与自动保存
 */
function toggleTaskCheckbox(view: EditorView, checkboxDom: HTMLElement): void {
  const pos = view.posAtDOM(checkboxDom)
  const line = view.state.doc.lineAt(pos)
  // 只匹配行首缩进 + 列表符号 + 方括号，取匹配串末尾 3 个字符作为精确替换区间
  const match = line.text.match(/^\s*[-*+]\s+\[[ xX]\]/)
  if (!match) return

  const matchedText = match[0]
  const bracketFrom = line.from + matchedText.length - 3
  const bracketTo = line.from + matchedText.length
  const checkedChar = matchedText[matchedText.length - 2]
  const nextInsert = checkedChar.toLowerCase() === 'x' ? '[ ]' : '[x]'

  view.dispatch({
    changes: { from: bracketFrom, to: bracketTo, insert: nextInsert },
    userEvent: 'input'
  })
  view.focus()
}

class CheckboxWidget extends WidgetType {
  constructor(private readonly checked: boolean) {
    super()
  }

  override eq(other: WidgetType): boolean {
    return other instanceof CheckboxWidget && other.checked === this.checked
  }

  override toDOM(view: EditorView): HTMLElement {
    const span = document.createElement('span')
    span.className = this.checked ? 'lp-checkbox lp-checkbox-checked' : 'lp-checkbox'
    span.setAttribute('role', 'checkbox')
    span.setAttribute('aria-checked', String(this.checked))
    span.contentEditable = 'false'
    span.textContent = this.checked ? '✓' : ''

    // 关键：拦截 mousedown 阻止默认行为，防止光标跳入任务行导致该行立刻激活露源码、复选框被销毁
    span.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      toggleTaskCheckbox(view, span)
    })
    return span
  }

  override ignoreEvent(): boolean {
    return true
  }
}

class HrWidget extends WidgetType {
  override eq(other: WidgetType): boolean {
    return other instanceof HrWidget
  }

  override toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'lp-hr-widget'
    return span
  }

  override ignoreEvent(): boolean {
    return true
  }
}

class LangBadgeWidget extends WidgetType {
  constructor(private readonly lang: string) {
    super()
  }

  override eq(other: WidgetType): boolean {
    return other instanceof LangBadgeWidget && other.lang === this.lang
  }

  override toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'lp-code-lang'
    span.textContent = this.lang
    return span
  }

  override ignoreEvent(): boolean {
    return true
  }
}

const sharedHr = new HrWidget()

const extraStyles = EditorView.baseTheme({
  '& .lp-checkbox': {
    display: 'inline-block',
    width: '13px',
    height: '13px',
    boxSizing: 'border-box',
    border: '1.5px solid var(--lp-cb-border)',
    borderRadius: '3px',
    marginRight: '6px',
    verticalAlign: 'middle',
    textAlign: 'center',
    lineHeight: '11px',
    fontSize: '11px',
    fontWeight: '700',
    cursor: 'pointer',
    backgroundColor: 'var(--lp-cb-bg)'
  },
  '& .lp-checkbox-checked': {
    backgroundColor: 'var(--lp-cb-checked-bg)',
    borderColor: 'var(--lp-cb-checked-border)',
    color: 'var(--lp-cb-checked-fg)'
  },
  '& .lp-hr-widget': {
    display: 'inline-block',
    width: '100%',
    height: '1px',
    backgroundColor: 'var(--lp-hr-color)',
    verticalAlign: 'middle'
  },
  '& .lp-codeblock-line': {
    backgroundColor: 'var(--lp-code-bg)',
    fontFamily: 'var(--mono-font)',
    fontSize: '13px',
    paddingLeft: '12px'
  },
  '& .lp-codeblock-first': {
    borderTopLeftRadius: 'var(--lp-code-radius)',
    borderTopRightRadius: 'var(--lp-code-radius)'
  },
  '& .lp-codeblock-last': {
    borderBottomLeftRadius: 'var(--lp-code-radius)',
    borderBottomRightRadius: 'var(--lp-code-radius)'
  },
  '& .lp-code-lang': {
    display: 'inline-block',
    fontFamily: 'var(--mono-font)',
    fontSize: '11px',
    color: DEFAULT_SYNTAX_TOKEN_COLORS.codeBlockLangBadge,
    lineHeight: '1.4'
  },
  // 代码语法高亮占位配色（全部 43 个语言标签共用 .lp-code-* 类；集中定义在 syntaxTheme.ts，主题由 themeTokens.css 变量统一驱动）
  '& .lp-code-kw': {
    color: DEFAULT_SYNTAX_TOKEN_COLORS.keyword
  },
  '& .lp-code-str': {
    color: DEFAULT_SYNTAX_TOKEN_COLORS.string
  },
  '& .lp-code-cmt': {
    color: DEFAULT_SYNTAX_TOKEN_COLORS.comment
  },
  '& .lp-code-num': {
    color: DEFAULT_SYNTAX_TOKEN_COLORS.number
  },
  '& .lp-code-const': {
    color: DEFAULT_SYNTAX_TOKEN_COLORS.constant
  },
  '& .lp-code-special': {
    color: DEFAULT_SYNTAX_TOKEN_COLORS.special
  }
})

function buildPlanSets(view: EditorView): {
  decorations: DecorationSet
  hiddenOnly: DecorationSet
} {
  const docLength = view.state.doc.length
  const selections = view.state.selection.ranges.map((r) => ({ from: r.from, to: r.to }))
  const plan = computeExtraDecorations({
    tree: syntaxTree(view.state),
    docText: view.state.doc.toString(),
    selections,
    from: Math.max(0, view.viewport.from - 800),
    to: Math.min(docLength, view.viewport.to + 800)
  })

  const ranges: Range<Decoration>[] = []
  const atomicRangesList: Range<Decoration>[] = []

  for (const r of plan.replaces) {
    let deco: Decoration
    if (r.kind === 'checkbox') {
      deco = Decoration.replace({ widget: new CheckboxWidget(Boolean(r.checked)) })
    } else if (r.kind === 'hr') {
      deco = Decoration.replace({ widget: sharedHr })
    } else if (r.kind === 'lang') {
      deco = Decoration.replace({ widget: new LangBadgeWidget(r.lang || 'code') })
    } else {
      deco = Decoration.replace({})
    }
    ranges.push(deco.range(r.from, r.to))
    atomicRangesList.push(Decoration.replace({}).range(r.from, r.to))
  }

  // F-59：正文语法颜色只用 Decoration.mark，绝不放入 atomicRangesList（防止光标被颜色区间弹开）
  for (const m of plan.marks) {
    ranges.push(Decoration.mark({ class: m.className }).range(m.from, m.to))
  }

  for (const line of plan.lines) {
    ranges.push(Decoration.line({ class: line.className }).range(line.lineFrom))
  }

  return {
    decorations: Decoration.set(ranges, true),
    hiddenOnly: Decoration.set(atomicRangesList, true)
  }
}

class ExtraLivePreviewPlugin {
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

const extraLivePreviewPlugin = ViewPlugin.fromClass(ExtraLivePreviewPlugin, {
  decorations: (plugin) => plugin.decorations
})

export function extraLivePreview(): Extension {
  return Prec.high([
    extraLivePreviewPlugin,
    EditorView.atomicRanges.of(
      (view) => view.plugin(extraLivePreviewPlugin)?.hiddenOnly ?? Decoration.none
    ),
    extraStyles
  ])
}
