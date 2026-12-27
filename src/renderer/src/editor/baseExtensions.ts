// 界面层 · CodeMirror 6 扩展组合工厂（纯 TS，不 import Vue、不碰 window.api）
// S1 阶段：只做源码模式（行号、语法高亮、撤销历史、快捷键），不做任何符号隐藏装饰。
import type { Extension } from '@codemirror/state'
import { Compartment, Prec } from '@codemirror/state'
import {
  EditorView,
  ViewPlugin,
  keymap,
  lineNumbers,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  highlightActiveLine
} from '@codemirror/view'
import { history, defaultKeymap, historyKeymap } from '@codemirror/commands'
import { bracketMatching, HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdown, markdownKeymap } from '@codemirror/lang-markdown'
import { GFM } from '@lezer/markdown'
import { tags } from '@lezer/highlight'
import { searchSetup } from './searchSetup'
import { smartEnterContinue } from './enterContinue'

/** 软换行动态开关 Compartment（F-40）：EditorPane 在设置变化或切标签恢复缓存后统一 reconfigure 对齐 */
export const lineWrapCompartment = new Compartment()

export interface EditorExtensionHandlers {
  /** 用户在编辑器内产生真实文档变更时回调（切换文件 setState 不触发 updateListener 的 docChanged） */
  onUserChange: (docText: string) => void
  /** 按下 Ctrl+S / Cmd+S 时触发保存 */
  onSave: () => void
}

// F-75：源码模式 Markdown 语法树标记高亮全部使用 CSS 变量（替代原 oneDark 深底色表），切换 <html data-theme> 时自动更新
const markdownTokenHighlightStyle = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--md-heading)', fontWeight: '700' },
  { tag: tags.strong, color: 'var(--md-strong)', fontWeight: '700' },
  { tag: tags.emphasis, color: 'var(--md-em)', fontStyle: 'italic' },
  { tag: tags.strikethrough, color: 'var(--md-strike)', textDecoration: 'line-through' },
  { tag: tags.monospace, color: 'var(--md-code)' },
  { tag: [tags.link, tags.url], color: 'var(--md-link)' },
  { tag: tags.quote, color: 'var(--md-quote)' },
  { tag: [tags.processingInstruction, tags.meta], color: 'var(--md-mark)' },
  { tag: tags.punctuation, color: 'var(--md-punc)' }
])
const markdownTokenHighlight = syntaxHighlighting(markdownTokenHighlightStyle, { fallback: true })

// 编辑器外观基座：颜色统一读 themeTokens.css 的 --cm-* 变量；dark:false 防止触发 CM6 darkTheme 或运算基座
const panelTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: 'var(--cm-bg)',
      color: 'var(--cm-fg)',
      fontSize: '14px'
    },
    '.cm-gutters, .cm-gutter': {
      fontFamily: 'var(--mono-font)'
    },
    '.cm-content': {
      fontFamily: 'var(--cm-body-font)',
      color: 'var(--cm-fg)',
      padding: '16px 0',
      caretColor: 'var(--cm-caret)'
    },
    '.cm-cursor': {
      borderLeft: '2px solid var(--cm-caret)'
    },
    '.cm-gutters': {
      backgroundColor: 'var(--cm-gutter-bg)',
      color: 'var(--cm-gutter-fg)',
      border: 'none',
      paddingLeft: '4px'
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'var(--cm-active-gutter-bg)',
      color: 'var(--cm-active-gutter-fg)'
    },
    '.cm-activeLine': {
      backgroundColor: 'var(--cm-active-line-bg)'
    },
    // drawSelection 聚焦选区默认是 5 类深路径规则，这里用 EditorView.theme 同结构路径胜出（零 !important）
    '& > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
      backgroundColor: 'var(--cm-sel-bg)'
    },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
      backgroundColor: 'var(--cm-sel-focus-bg)'
    },
    '.cm-matchingBracket': {
      backgroundColor: 'var(--cm-match-bracket-bg)',
      outline: '1px solid var(--cm-match-bracket-outline)',
      borderRadius: '2px'
    },
    '.cm-scroller': {
      overflow: 'auto',
      lineHeight: '1.75',
      scrollbarWidth: 'thin',
      scrollbarColor: 'var(--cm-scroll) transparent'
    },
    '& .cm-scroller::-webkit-scrollbar': {
      width: '8px',
      height: '8px'
    },
    '& .cm-scroller::-webkit-scrollbar-track': {
      backgroundColor: 'transparent'
    },
    '& .cm-scroller::-webkit-scrollbar-thumb': {
      backgroundColor: 'var(--cm-scroll)',
      borderRadius: '999px',
      border: '2px solid transparent',
      backgroundClip: 'padding-box'
    },
    '& .cm-scroller::-webkit-scrollbar-thumb:hover': {
      backgroundColor: 'var(--cm-scroll-hover)',
      backgroundClip: 'padding-box'
    },
    '& .cm-scroller::-webkit-scrollbar-corner': {
      backgroundColor: 'transparent'
    },
    '&.cm-focused': {
      outline: 'none'
    }
  },
  { dark: false }
)

/**
 * 非鼠标点击引起的编辑器重新聚焦（如关闭重命名弹窗、Alt+Tab 切回、程序恢复焦点）时，
 * 在 CM6 处理 focus 之前把 DOM 光标恢复为内部 selection，避免浏览器随机落点把光标带到别处。
 * 若刚发生鼠标点击（300ms 内），不干预，让光标跟随用户点击位置。
 */
function preserveSelectionOnExternalFocus(): Extension {
  return ViewPlugin.fromClass(
    class {
      private lastPointerDownAt = 0
      private readonly handlePointerDown = (): void => {
        this.lastPointerDownAt = Date.now()
      }
      private readonly handleFocusCapture = (): void => {
        if (Date.now() - this.lastPointerDownAt < 300) return
        const sel = window.getSelection()
        if (!sel) return
        const main = this.view.state.selection.main
        const anchor = this.view.domAtPos(main.anchor)
        const head = this.view.domAtPos(main.head)
        try {
          sel.setBaseAndExtent(anchor.node, anchor.offset, head.node, head.offset)
        } catch {
          // 节点在重排间隙被替换时忽略，CM6 下次测量会自行校正
        }
      }

      constructor(private readonly view: EditorView) {
        view.dom.addEventListener('pointerdown', this.handlePointerDown, true)
        view.dom.addEventListener('focus', this.handleFocusCapture, true)
      }

      destroy(): void {
        this.view.dom.removeEventListener('pointerdown', this.handlePointerDown, true)
        this.view.dom.removeEventListener('focus', this.handleFocusCapture, true)
      }
    }
  )
}

export function createEditorExtensions(
  handlers: EditorExtensionHandlers,
  lineWrapEnabled = true
): Extension[] {
  return [
    preserveSelectionOnExternalFocus(),
    // 最高优先级绑定保存：保证 100% 拦截，不触发浏览器/系统「另存为」
    Prec.highest(
      keymap.of([
        {
          key: 'Mod-s',
          preventDefault: true,
          run: () => {
            handlers.onSave()
            return true
          }
        }
      ])
    ),
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    dropCursor(),
    bracketMatching(),
    highlightActiveLine(),
    // 软换行（显示层折行，不在磁盘 Markdown 里插入换行符；用 Compartment 支持设置热切）
    lineWrapCompartment.of(lineWrapEnabled ? EditorView.lineWrapping : []),
    // Ctrl+F 查找替换面板、中文短语与深色主题（自带 searchKeymap）
    searchSetup(),
    // 智能回车：markdown() 默认会用 Prec.high 挂载官方 markdownKeymap（会盖过普通 keymap），
    // 因此在下方 markdown({ addKeymap: false }) 关闭自动挂载，改为在这里显式合并：
    // Enter 用我们的包装命令（含空引用退出补丁 + 委托官方续行），Backspace 原封不动沿用官方 deleteMarkupBackward。
    // 放在 defaultKeymap 之前保证普通优先级内先匹配先赢；未命中时返回 false 自动回退 defaultKeymap。
    keymap.of([
      { key: 'Enter', run: smartEnterContinue, preventDefault: true },
      ...markdownKeymap.filter((b) => b.key !== 'Enter')
    ]),
    keymap.of([...historyKeymap, ...defaultKeymap]),
    markdown({ extensions: [GFM], addKeymap: false }),
    markdownTokenHighlight,
    panelTheme,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        handlers.onUserChange(update.state.doc.toString())
      }
    })
  ]
}
