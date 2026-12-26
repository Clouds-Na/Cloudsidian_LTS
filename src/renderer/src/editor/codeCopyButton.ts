// 界面层 · 代码块右上角悬停「一键复制」CM6 薄封装（F-42，定稿：样式 D 紫霄玻璃钮 + 时机 1 + 摆法 1 + 反馈 1）
// 只接收外部注入的剪贴板/提示回调，绝不 import Vue 或 workspace.ts；不改动文档、不进 atomicRanges
import type { Extension } from '@codemirror/state'
import { Prec } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import type { ViewUpdate } from '@codemirror/view'
import {
  collectCodeCopyBlockRanges,
  findCodeCopyBlockAt,
  extractCodeCopyText,
  computeCopyButtonAnchor
} from './codeCopyRules'
import type { CodeCopyBlockRange } from './codeCopyRules'

export interface CodeCopyButtonHandlers {
  /** 写入纯代码文本到剪贴板并弹提示；返回 true 表示成功（按钮亮绿勾），false 表示未成功（不亮绿勾） */
  onCopyCode: (codeText: string) => Promise<boolean>
  /** 空代码块点击提示（不写剪贴板、不亮绿勾） */
  onCopyEmpty: () => void | Promise<void>
}

const COPY_IDLE_SVG =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8.5" rx="1.5"></rect><path d="M10.5 5.5V3.5A1.5 1.5 0 0 0 9 2H3.5A1.5 1.5 0 0 0 2 3.5V9a1.5 1.5 0 0 0 1.5 1.5h2"></path></svg>'
const COPY_DONE_SVG =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8"></path></svg>'

const COPY_BUTTON_HEIGHT_PX = 19
const COPIED_RESET_MS = 1600

const codeCopyButtonStyles = EditorView.baseTheme({
  // 样式 D：紫霄玻璃钮（嵌在首行 20px 行高内，高 19px）
  '& .lp-code-copy-btn': {
    position: 'absolute',
    zIndex: '20',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px',
    fontFamily: "'Segoe UI', 'Microsoft YaHei', system-ui, sans-serif",
    fontSize: '11px',
    lineHeight: '17px',
    height: '19px',
    padding: '0 8px',
    borderRadius: '6px',
    boxSizing: 'border-box',
    cursor: 'pointer',
    userSelect: 'none',
    whiteSpace: 'nowrap',
    background: 'linear-gradient(135deg, rgba(88, 52, 160, 0.62), rgba(62, 38, 115, 0.72))',
    border: '1px solid rgba(167, 139, 250, 0.45)',
    color: '#e9ddff'
  },
  // 显隐使用 display 瞬时切换：零动画帧依赖，后台/节流窗口也稳定，隐藏时绝不被鼠标命中
  '& .lp-code-copy-btn.is-visible': {
    display: 'inline-flex'
  },
  '& .lp-code-copy-btn:hover': {
    background: 'linear-gradient(135deg, rgba(109, 68, 196, 0.85), rgba(82, 48, 150, 0.9))',
    borderColor: '#c4b5fd',
    color: '#ffffff'
  },
  '& .lp-code-copy-btn.copied, & .lp-code-copy-btn.copied:hover': {
    color: '#8be9a8',
    borderColor: 'rgba(110, 231, 149, 0.45)',
    background: 'rgba(35, 64, 47, 0.92)'
  },
  '& .lp-code-copy-btn svg': {
    width: '12px',
    height: '12px',
    flexShrink: '0',
    display: 'block'
  }
})

function buildButtonGroup(svgHtml: string, label: string): HTMLSpanElement {
  const span = document.createElement('span')
  span.style.display = 'inline-flex'
  span.style.alignItems = 'center'
  span.style.gap = '4px'
  span.innerHTML = `${svgHtml}<span>${label}</span>`
  return span
}

class CodeCopyButtonPlugin {
  private readonly btn: HTMLButtonElement
  private readonly idleGroup: HTMLSpanElement
  private readonly doneGroup: HTMLSpanElement
  private ranges: CodeCopyBlockRange[]
  private hoverBlock: CodeCopyBlockRange | null = null
  private lastMouse = { x: -1, y: -1 }
  private copiedBlockFrom: number | null = null
  private copiedTimer: ReturnType<typeof setTimeout> | null = null
  private copyInFlight = false
  private destroyed = false

  private readonly onDocMouseMoveBound: (e: MouseEvent) => void
  private readonly onDomMouseLeaveBound: (e: MouseEvent) => void
  private readonly onScrollBound: () => void

  constructor(
    private readonly view: EditorView,
    private readonly handlers: CodeCopyButtonHandlers
  ) {
    this.btn = document.createElement('button')
    this.btn.type = 'button'
    this.btn.className = 'lp-code-copy-btn'
    this.btn.title = '复制代码'
    this.btn.setAttribute('aria-label', '复制代码')
    this.btn.contentEditable = 'false'

    this.idleGroup = buildButtonGroup(COPY_IDLE_SVG, '复制')
    this.doneGroup = buildButtonGroup(COPY_DONE_SVG, '已复制')
    this.doneGroup.style.display = 'none'
    this.btn.appendChild(this.idleGroup)
    this.btn.appendChild(this.doneGroup)
    view.dom.appendChild(this.btn)

    this.ranges = collectCodeCopyBlockRanges(view.state)

    this.btn.addEventListener('mousedown', this.onBtnMouseDown)
    this.btn.addEventListener('click', this.onBtnClick)

    this.onDocMouseMoveBound = (e: MouseEvent) => this.handleDocMouseMove(e)
    this.onDomMouseLeaveBound = (e: MouseEvent) => this.handleDomMouseLeave(e)
    this.onScrollBound = () => this.handleScroll()

    document.addEventListener('mousemove', this.onDocMouseMoveBound)
    view.dom.addEventListener('mouseleave', this.onDomMouseLeaveBound)
    view.scrollDOM.addEventListener('scroll', this.onScrollBound, { passive: true })
  }

  private readonly onBtnMouseDown = (e: MouseEvent): void => {
    // 拦截 mousedown 默认行为与冒泡：点击按钮绝不移动光标、不抢编辑器焦点、不触发围栏开合
    e.preventDefault()
    e.stopPropagation()
  }

  private readonly onBtnClick = (e: MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    void this.doCopy()
  }

  /** 根据鼠标事件目标更新当前悬停的代码块；返回 true 表示鼠标在按钮自身上 */
  private syncHoverFromTarget(target: EventTarget | null): boolean {
    if (target instanceof Node && this.btn.contains(target)) {
      return true
    }
    if (target instanceof Element) {
      const lineDom = target.closest('.cm-line')
      if (lineDom && this.view.contentDOM.contains(lineDom)) {
        const pos = this.view.posAtDOM(lineDom)
        this.hoverBlock = findCodeCopyBlockAt(this.ranges, pos)
        return false
      }
    }
    this.hoverBlock = null
    return false
  }

  private handleDocMouseMove(e: MouseEvent): void {
    if (this.destroyed) return
    this.lastMouse = { x: e.clientX, y: e.clientY }
    this.syncHoverFromTarget(e.target)
    if (this.hoverBlock === null) {
      this.hide()
    } else {
      this.positionAndShow()
    }
  }

  private handleDomMouseLeave(e: MouseEvent): void {
    const related = e.relatedTarget
    if (related instanceof Node && this.view.dom.contains(related)) return
    this.hoverBlock = null
    this.hide()
  }

  private handleScroll(): void {
    if (this.destroyed) return
    if (this.lastMouse.x < 0 || this.lastMouse.y < 0) {
      this.hoverBlock = null
      this.hide()
      return
    }
    const el = document.elementFromPoint(Math.round(this.lastMouse.x), Math.round(this.lastMouse.y))
    if (!el || !this.view.dom.contains(el)) {
      this.hoverBlock = null
      this.hide()
      return
    }
    this.syncHoverFromTarget(el)
    if (this.hoverBlock === null) {
      this.hide()
    } else {
      this.positionAndShow()
    }
  }

  private findLineDom(firstLineFrom: number): HTMLElement | null {
    try {
      const info = this.view.domAtPos(firstLineFrom)
      let node: Node | null = info.node
      while (node && !(node instanceof HTMLElement && node.classList.contains('cm-line'))) {
        node = node.parentNode
      }
      return (node as HTMLElement) || null
    } catch {
      return null
    }
  }

  private positionAndShow(): void {
    const block = this.hoverBlock
    if (this.destroyed || !block) {
      this.hide()
      return
    }
    // 鼠标换到另一个代码块时，不保留上一个代码块的绿勾状态
    if (this.copiedBlockFrom !== null && this.copiedBlockFrom !== block.from) {
      this.clearCopiedVisual()
    }
    const editorRect = this.view.dom.getBoundingClientRect()
    const scrollerRect = this.view.scrollDOM.getBoundingClientRect()
    const lineDom = this.findLineDom(block.firstLineFrom)
    let lineTop: number
    let lineRight: number
    if (lineDom) {
      const lineRect = lineDom.getBoundingClientRect()
      lineTop = lineRect.top
      lineRight = lineRect.right
    } else {
      // 长块首行滚出视口上方被 CM6 虚拟化卸载出 DOM 时：用 coordsAtPos 测顶边（测不到用大负值触发吸顶夹紧），右缘取正文容器右缘
      const coordsTop: number | null = (() => {
        try {
          const c = this.view.coordsAtPos(block.firstLineFrom)
          return c ? c.top : null
        } catch {
          return null
        }
      })()
      lineTop = coordsTop !== null ? coordsTop : scrollerRect.top - 1000
      lineRight = this.view.contentDOM.getBoundingClientRect().right
    }
    const pos = computeCopyButtonAnchor({
      lineTop,
      lineRight,
      editorTop: editorRect.top,
      editorRight: editorRect.right,
      scrollerTop: scrollerRect.top,
      scrollerBottom: scrollerRect.bottom,
      buttonHeight: COPY_BUTTON_HEIGHT_PX
    })
    if (!pos) {
      this.hide()
      return
    }
    this.btn.style.right = `${pos.right}px`
    this.btn.style.top = `${pos.top}px`
    this.btn.classList.add('is-visible')
  }

  private hide(): void {
    this.btn.classList.remove('is-visible')
  }

  private updateButtonVisual(): void {
    const isCopied = this.copiedBlockFrom !== null
    this.btn.classList.toggle('copied', isCopied)
    this.idleGroup.style.display = isCopied ? 'none' : 'inline-flex'
    this.doneGroup.style.display = isCopied ? 'inline-flex' : 'none'
  }

  private clearCopiedVisual(): void {
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer)
      this.copiedTimer = null
    }
    if (this.copiedBlockFrom !== null) {
      this.copiedBlockFrom = null
      this.updateButtonVisual()
    }
  }

  private async doCopy(): Promise<void> {
    if (this.copyInFlight || this.destroyed || this.hoverBlock === null) return
    const blockFrom = this.hoverBlock.from
    this.copyInFlight = true
    try {
      // 点击瞬间现取当前编辑器里的最新纯代码文本（防过期缓存）
      const current = extractCodeCopyText(this.view.state, blockFrom)
      if (current.isEmpty) {
        this.clearCopiedVisual()
        await this.handlers.onCopyEmpty()
        return
      }
      const ok = await this.handlers.onCopyCode(current.text)
      if (this.destroyed || !ok) return
      // 只有剪贴板确实写入成功才亮绿勾（回调已 await 成功）
      this.copiedBlockFrom = blockFrom
      this.updateButtonVisual()
      if (this.copiedTimer) clearTimeout(this.copiedTimer)
      this.copiedTimer = setTimeout(() => {
        this.clearCopiedVisual()
      }, COPIED_RESET_MS)
    } catch {
      // 失败提示由注入的回调负责；本层只确保假异常不外冒、绝不误亮成功绿勾
      this.clearCopiedVisual()
    } finally {
      this.copyInFlight = false
    }
  }

  update(update: ViewUpdate): void {
    if (this.destroyed) return
    if (update.docChanged || update.selectionSet || update.viewportChanged) {
      this.ranges = collectCodeCopyBlockRanges(update.state)
      if (this.hoverBlock) {
        const stillThere = findCodeCopyBlockAt(this.ranges, this.hoverBlock.from)
        this.hoverBlock = stillThere
        if (!stillThere) {
          this.clearCopiedVisual()
          this.hide()
          return
        }
      }
      // 代码内容被修改后，旧「已复制」绿勾失效
      if (update.docChanged) this.clearCopiedVisual()
      if (this.hoverBlock) this.positionAndShow()
    }
  }

  destroy(): void {
    this.destroyed = true
    document.removeEventListener('mousemove', this.onDocMouseMoveBound)
    this.view.dom.removeEventListener('mouseleave', this.onDomMouseLeaveBound)
    this.view.scrollDOM.removeEventListener('scroll', this.onScrollBound)
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer)
      this.copiedTimer = null
    }
    this.btn.remove()
  }
}

/** 代码块悬停复制按钮扩展：只放进 buildLivePreviewExtensions() 以自动跟随实时预览总开关 */
export function codeCopyButton(handlers: CodeCopyButtonHandlers): Extension {
  return Prec.high([
    ViewPlugin.fromClass(
      class extends CodeCopyButtonPlugin {
        constructor(view: EditorView) {
          super(view, handlers)
        }
      }
    ),
    codeCopyButtonStyles
  ])
}
