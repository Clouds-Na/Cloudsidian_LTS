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
import {
  bracketMatching,
  syntaxHighlighting,
  defaultHighlightStyle,
  HighlightStyle
} from '@codemirror/language'
import { markdown, markdownKeymap } from '@codemirror/lang-markdown'
import { GFM } from '@lezer/markdown'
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

// 默认浅色高亮同时给标题和链接加下划线。标题沿用原有粗体层级。
const markdownStyle = HighlightStyle.define(
  defaultHighlightStyle.specs.map((rule) =>
    rule.fontWeight === 'bold' && rule.textDecoration === 'underline'
      ? { ...rule, textDecoration: 'none' }
      : rule
  )
)

// 保持编辑器全宽和原有滚动机制，使用浅色 Markdown 高亮。
const panelTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: '#40372f',
      backgroundColor: '#fffdf8',
      fontSize: '14px'
    },
    '.cm-content, .cm-gutter': {
      fontFamily: "Consolas, 'JetBrains Mono', 'Microsoft YaHei', monospace"
    },
    '.cm-content': {
      padding: '16px 0',
      caretColor: '#a74c24'
    },
    '.cm-gutters': {
      backgroundColor: '#f9f6ef',
      color: '#807366',
      border: 'none',
      paddingLeft: '4px'
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#e1dbd1',
      color: '#50473f'
    },
    '.cm-activeLine': {
      backgroundColor: '#f7f1e9'
    },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#a74c24' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'rgba(207, 129, 64, 0.34)'
    },
    '.cm-scroller': {
      overflow: 'auto',
      lineHeight: '1.75',
      scrollbarWidth: 'thin',
      scrollbarColor: '#d2c7b9 transparent'
    },
    '& .cm-scroller::-webkit-scrollbar': {
      width: '8px',
      height: '8px'
    },
    '& .cm-scroller::-webkit-scrollbar-track': {
      backgroundColor: 'transparent'
    },
    '& .cm-scroller::-webkit-scrollbar-thumb': {
      backgroundColor: '#d2c7b9',
      borderRadius: '999px',
      border: '2px solid transparent',
      backgroundClip: 'padding-box'
    },
    '& .cm-scroller::-webkit-scrollbar-thumb:hover': {
      backgroundColor: '#807366',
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
    // Ctrl+F 查找替换面板、中文短语与暖纸配色（自带 searchKeymap）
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
    syntaxHighlighting(markdownStyle),
    panelTheme,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        handlers.onUserChange(update.state.doc.toString())
      }
    })
  ]
}
