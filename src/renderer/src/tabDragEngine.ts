import { nextTick } from 'vue'
import {
  shouldStartTabDrag,
  isPointerInTabDropBand,
  computeTabEdgeScrollDelta,
  moveItemToIndex
} from './tabRules'

export interface TabDragEngineHooks {
  getListEl: () => HTMLElement | null
  getTabIds: () => number[]
  /** 提交新顺序到控制层；若标签集合已被外部变更导致提交失败，返回 false */
  applyOrder: (orderedIds: number[]) => boolean
  /** 同步流内「占位标签」id（给流内原标签加占位样式类），null 表示当前无拖拽占位 */
  onPlaceholderChange: (placeholderTabId: number | null) => void
}

const MOVE_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const DRAG_ANIM_MS = 180

/**
 * 界面层 · 标签丝滑拖拽引擎（F-73 + F-74 空气墙修复版）
 * 流内原标签作半透明占位并参与 FLIP 平滑让位；真正跟手的是挂在 document.body 下的
 * position: fixed 顶层浮层卡片，脱离 .tabs-list 的 overflow 裁剪盒，往两侧拖出标签栏也不消失。
 * 普通单击不拦截，完全交由模板原有 @click 处理。
 */
export class TabDragEngine {
  private hooks: TabDragEngineHooks
  private drag: {
    tabId: number
    pointerId: number
    startX: number
    startY: number
    grabOffsetX: number
    grabOffsetY: number
    tabWidth: number
    tabHeight: number
    dragging: boolean
    captureEl: HTMLElement
    initialIds: number[]
  } | null = null

  private floatEl: HTMLDivElement | null = null
  private floatX = 0
  private floatY = 0

  private latestX = 0
  private latestY = 0
  private rafId: number | null = null
  private scrollTimer: ReturnType<typeof setInterval> | null = null
  private settleTimer: ReturnType<typeof setTimeout> | null = null
  private animSeq = 0

  constructor(hooks: TabDragEngineHooks) {
    this.hooks = hooks
  }

  private findTabEl(id: number): HTMLElement | null {
    const list = this.hooks.getListEl()
    if (!list) return null
    return list.querySelector(`.tab[data-tab-id="${id}"]`) as HTMLElement | null
  }

  /** 在 document.body 下创建不受标签栏 overflow 裁剪的顶层浮层卡片（完整内联样式，不依赖 scoped CSS） */
  private createFloatCard(
    sourceEl: HTMLElement,
    tabId: number,
    width: number,
    height: number
  ): HTMLDivElement {
    this.removeFloatEl()
    const card = document.createElement('div')
    card.className = 'tab-drag-float-layer'
    card.setAttribute('data-float-tab-id', String(tabId))
    const st = card.style
    st.position = 'fixed'
    st.left = '0px'
    st.top = '0px'
    st.margin = '0'
    st.width = `${width}px`
    st.height = `${height}px`
    st.padding = '0 10px 0 12px'
    st.boxSizing = 'border-box'
    st.display = 'flex'
    st.alignItems = 'center'
    st.gap = '7px'
    st.backgroundColor = 'var(--drag-float-bg)'
    st.color = 'var(--drag-float-fg)'
    st.border = '1px solid var(--drag-float-border)'
    st.borderRadius = 'var(--drag-float-radius)'
    st.boxShadow = 'var(--drag-float-shadow)'
    st.fontSize = '12px'
    st.fontWeight = '600'
    st.fontFamily = getComputedStyle(sourceEl).fontFamily
    st.zIndex = '9999'
    st.pointerEvents = 'none'
    st.userSelect = 'none'
    st.overflow = 'hidden'
    st.whiteSpace = 'nowrap'
    st.transition = 'none'
    st.willChange = 'transform'

    // 悬浮圆点胶囊同款左圆点指示（替代原标签内文档图标）
    const dot = document.createElement('span')
    dot.style.width = '5px'
    dot.style.height = '5px'
    dot.style.borderRadius = '50%'
    dot.style.flexShrink = '0'
    dot.style.backgroundColor = 'var(--tab-dot)'
    dot.style.boxShadow = '0 0 0 3px var(--tab-dot-halo)'
    card.appendChild(dot)

    const nameSpan = document.createElement('span')
    nameSpan.textContent = sourceEl.querySelector('.tab-name')?.textContent ?? ''
    nameSpan.style.flex = '1'
    nameSpan.style.minWidth = '0'
    nameSpan.style.overflow = 'hidden'
    nameSpan.style.whiteSpace = 'nowrap'
    nameSpan.style.textOverflow = 'ellipsis'
    card.appendChild(nameSpan)

    const closeHint = document.createElement('span')
    closeHint.textContent = '×'
    closeHint.style.flexShrink = '0'
    closeHint.style.width = '18px'
    closeHint.style.textAlign = 'center'
    closeHint.style.fontSize = '14px'
    closeHint.style.color = 'var(--drag-float-close)'
    card.appendChild(closeHint)

    document.body.appendChild(card)
    this.floatEl = card
    return card
  }

  private removeFloatEl(): void {
    if (this.floatEl) {
      this.floatEl.remove()
      this.floatEl = null
    }
    // 双保险：清掉游离同名节点，绝不留卡住的幽灵浮层
    document.querySelectorAll('.tab-drag-float-layer').forEach((n) => n.remove())
  }

  private setFloatPos(x: number, y: number): void {
    this.floatX = x
    this.floatY = y
    if (this.floatEl) {
      this.floatEl.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`
    }
  }

  private clearInlineMotion(el: HTMLElement | null): void {
    if (!el) return
    el.style.transition = ''
    el.style.transform = ''
    el.style.willChange = ''
  }

  private clearAllInlineMotion(): void {
    const list = this.hooks.getListEl()
    if (!list) return
    for (const el of Array.from(list.querySelectorAll('.tab')) as HTMLElement[]) {
      this.clearInlineMotion(el)
    }
  }

  private flushPendingSettle(): void {
    if (this.settleTimer !== null) {
      clearTimeout(this.settleTimer)
      this.settleTimer = null
    }
    this.animSeq++
    this.removeFloatEl()
    this.clearAllInlineMotion()
    this.hooks.onPlaceholderChange(this.drag?.dragging ? this.drag.tabId : null)
  }

  private stopRafAndScroll(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    if (this.scrollTimer !== null) {
      clearInterval(this.scrollTimer)
      this.scrollTimer = null
    }
  }

  private addListeners(): void {
    window.addEventListener('pointermove', this.onPointerMove, true)
    window.addEventListener('pointerup', this.onPointerUp, true)
    window.addEventListener('pointercancel', this.onPointerCancel, true)
    window.addEventListener('lostpointercapture', this.onLostCapture, true)
    window.addEventListener('keydown', this.onKeyDown, true)
    window.addEventListener('blur', this.onWindowBlur)
    document.addEventListener('dragstart', this.onNativeDragStart, true)
  }

  private removeListeners(): void {
    window.removeEventListener('pointermove', this.onPointerMove, true)
    window.removeEventListener('pointerup', this.onPointerUp, true)
    window.removeEventListener('pointercancel', this.onPointerCancel, true)
    window.removeEventListener('lostpointercapture', this.onLostCapture, true)
    window.removeEventListener('keydown', this.onKeyDown, true)
    window.removeEventListener('blur', this.onWindowBlur)
    document.removeEventListener('dragstart', this.onNativeDragStart, true)
  }

  /** 吞掉拖拽结束后紧随的那一次 click，防误激活落点标签；setTimeout(0) 兜底不误吞下一次真实点击 */
  private swallowNextClick(): void {
    let done = false
    const handler = (ev: MouseEvent): void => {
      if (done) return
      done = true
      ev.stopPropagation()
      ev.preventDefault()
      document.removeEventListener('click', handler, true)
    }
    document.addEventListener('click', handler, true)
    setTimeout((): void => document.removeEventListener('click', handler, true), 0)
  }

  /** 布局槽位的屏幕 left（offsetLeft 不含 transform，不受让位动画中间态影响） */
  private layoutScreenLeft(el: HTMLElement, listEl: HTMLElement, listRectLeft: number): number {
    return listRectLeft - listEl.scrollLeft + el.offsetLeft
  }

  /** 布局槽位的屏幕 top（offsetTop 相对 .tabs-list 顶部，不含 transform 偏移） */
  private layoutScreenTop(el: HTMLElement, listEl: HTMLElement, listRectTop: number): number {
    return listRectTop + el.offsetTop - listEl.scrollTop
  }

  private computeOthersInsertIdx(clientX: number, clientY: number): number | null {
    const st = this.drag
    const listEl = this.hooks.getListEl()
    if (!st || !listEl) return null
    const barRect = listEl.getBoundingClientRect()
    if (!isPointerInTabDropBand(clientY, barRect.top, barRect.bottom)) return null

    // 以顶层跟手浮层的视觉中心与流内其它标签槽位中线比较
    const floatCenterX = clientX - st.grabOffsetX + st.tabWidth / 2
    const otherMids: number[] = []
    for (const id of this.hooks.getTabIds()) {
      if (id === st.tabId) continue
      const el = this.findTabEl(id)
      if (!el) continue
      const left = this.layoutScreenLeft(el, listEl, barRect.left)
      otherMids.push(left + el.offsetWidth / 2)
    }
    for (let i = 0; i < otherMids.length; i++) {
      if (floatCenterX < otherMids[i]) return i
    }
    return otherMids.length
  }

  private scheduleFrame(): void {
    if (this.rafId === null && this.drag?.dragging) {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null
        this.runDragFrame()
      })
    }
  }

  private runDragFrame(): void {
    const st = this.drag
    const listEl = this.hooks.getListEl()
    if (!st || !st.dragging || !listEl) return

    const currentIds = this.hooks.getTabIds()
    const fromIdx = currentIds.indexOf(st.tabId)
    if (fromIdx < 0) {
      this.abortVisualOnly()
      return
    }

    const clientX = this.latestX
    const clientY = this.latestY
    const barRect = listEl.getBoundingClientRect()
    const outsideBand = !isPointerInTabDropBand(clientY, barRect.top, barRect.bottom)
    const toIdx = this.computeOthersInsertIdx(clientX, clientY)

    // 收集所有流内标签（含占位槽）当前视觉位置，供 FLIP 平滑滑向新槽位
    const firstVisualLeft = new Map<number, number>()
    for (const id of currentIds) {
      const el = this.findTabEl(id)
      if (el) firstVisualLeft.set(id, el.getBoundingClientRect().left)
    }

    if (!outsideBand && toIdx !== null && fromIdx !== toIdx) {
      const nextIds = moveItemToIndex(currentIds, fromIdx, toIdx)
      if (!this.hooks.applyOrder(nextIds)) {
        this.abortVisualOnly()
        return
      }
    }

    void nextTick(() => {
      if (this.drag !== st || !st.dragging) return
      this.applyFollowAndFlip(firstVisualLeft, clientX, clientY)
    })

    const delta = computeTabEdgeScrollDelta(clientX, barRect.left, barRect.right)
    if (delta !== 0 && !outsideBand) {
      if (this.scrollTimer === null) {
        this.scrollTimer = setInterval(() => {
          if (!this.drag?.dragging) {
            this.stopRafAndScroll()
            return
          }
          const el = this.hooks.getListEl()
          if (!el) return
          el.scrollLeft += delta
          this.scheduleFrame()
        }, 16)
      }
    } else if (this.scrollTimer !== null) {
      clearInterval(this.scrollTimer)
      this.scrollTimer = null
    }
  }

  /** 浮层卡片贴手跟移 + 流内占位槽与其它标签 FLIP 平滑让位 */
  private applyFollowAndFlip(
    firstVisualLeft: Map<number, number>,
    clientX: number,
    clientY: number
  ): void {
    const st = this.drag
    const listEl = this.hooks.getListEl()
    if (!st || !listEl || !this.floatEl) return

    this.floatEl.style.transition = 'none'
    this.setFloatPos(clientX - st.grabOffsetX, clientY - st.grabOffsetY)

    const barRect = listEl.getBoundingClientRect()
    const seq = ++this.animSeq
    const movingEls: HTMLElement[] = []
    for (const [id, oldLeft] of firstVisualLeft.entries()) {
      const el = this.findTabEl(id)
      if (!el) continue
      const newLayoutLeft = this.layoutScreenLeft(el, listEl, barRect.left)
      const invertDx = oldLeft - newLayoutLeft
      el.style.transition = 'none'
      el.style.transform =
        Math.abs(invertDx) > 0.2 ? `translate3d(${invertDx.toFixed(2)}px, 0, 0)` : 'none'
      if (Math.abs(invertDx) > 0.2) movingEls.push(el)
      else this.clearInlineMotion(el)
    }
    if (movingEls.length > 0) {
      void listEl.offsetWidth
      for (const el of movingEls) {
        el.style.transition = `transform ${DRAG_ANIM_MS}ms ${MOVE_EASE}`
        el.style.transform = 'translate3d(0px, 0px, 0px)'
      }
      setTimeout((): void => {
        if (seq !== this.animSeq) return
        for (const el of movingEls) this.clearInlineMotion(el)
      }, DRAG_ANIM_MS + 30)
    }
  }

  /** 松手/取消后的浮层交接动画：浮层平滑滑到目标槽位屏幕位置，落稳后同帧恢复流内真实标签并移除浮层 */
  private animateFloatToSlot(targetLeft: number, targetTop: number, seq: number): void {
    const card = this.floatEl
    if (!card) {
      this.hooks.onPlaceholderChange(null)
      this.clearAllInlineMotion()
      return
    }
    this.setFloatPos(this.floatX, this.floatY)
    card.style.transition = `transform ${DRAG_ANIM_MS}ms ${MOVE_EASE}`
    void card.offsetWidth
    card.style.transform = `translate3d(${targetLeft.toFixed(2)}px, ${targetTop.toFixed(2)}px, 0)`

    this.settleTimer = setTimeout((): void => {
      if (seq !== this.animSeq) return
      this.settleTimer = null
      this.hooks.onPlaceholderChange(null)
      void nextTick(() => {
        if (seq !== this.animSeq) return
        this.removeFloatEl()
        this.clearAllInlineMotion()
      })
    }, DRAG_ANIM_MS + 20)
  }

  /** 外部标签集合已变更或紧急中止时的安全清理：不改数组顺序，清掉浮层与所有占位/动画状态 */
  private abortVisualOnly(): void {
    const st = this.drag
    this.stopRafAndScroll()
    this.removeListeners()
    if (this.settleTimer !== null) {
      clearTimeout(this.settleTimer)
      this.settleTimer = null
    }
    this.animSeq++
    this.drag = null
    if (st) {
      try {
        if (st.captureEl.hasPointerCapture(st.pointerId))
          st.captureEl.releasePointerCapture(st.pointerId)
      } catch {
        // 指针已失效时忽略释放异常
      }
    }
    document.body.style.cursor = ''
    this.clearAllInlineMotion()
    this.hooks.onPlaceholderChange(null)
    void nextTick(() => {
      this.removeFloatEl()
    })
    if (st?.dragging) this.swallowNextClick()
  }

  private endDrag(commit: boolean): void {
    const st = this.drag
    if (!st) return
    this.stopRafAndScroll()
    this.removeListeners()

    const listEl = this.hooks.getListEl()
    try {
      if (st.captureEl.hasPointerCapture(st.pointerId))
        st.captureEl.releasePointerCapture(st.pointerId)
    } catch {
      // 指针已失效时忽略释放异常
    }
    document.body.style.cursor = ''

    if (!commit) {
      const otherFirst = new Map<number, number>()
      for (const id of this.hooks.getTabIds()) {
        if (id === st.tabId) continue
        const el = this.findTabEl(id)
        if (el) otherFirst.set(id, el.getBoundingClientRect().left)
      }
      this.drag = null
      if (!this.hooks.applyOrder(st.initialIds.slice())) {
        this.clearAllInlineMotion()
        this.hooks.onPlaceholderChange(null)
        this.removeFloatEl()
        this.swallowNextClick()
        return
      }
      const seq = ++this.animSeq
      void nextTick(() => {
        if (seq !== this.animSeq) return
        if (listEl) {
          const barRect = listEl.getBoundingClientRect()
          const toMove: HTMLElement[] = []
          for (const [id, oldLeft] of otherFirst.entries()) {
            const el = this.findTabEl(id)
            if (!el) continue
            const dx = oldLeft - this.layoutScreenLeft(el, listEl, barRect.left)
            if (Math.abs(dx) > 0.2) {
              el.style.transition = 'none'
              el.style.transform = `translate3d(${dx.toFixed(2)}px, 0, 0)`
              toMove.push(el)
            }
          }
          if (toMove.length > 0) {
            void listEl.offsetWidth
            for (const el of toMove) {
              el.style.transition = `transform ${DRAG_ANIM_MS}ms ${MOVE_EASE}`
              el.style.transform = 'translate3d(0px, 0px, 0px)'
            }
          }
          const placeholderEl = this.findTabEl(st.tabId)
          if (placeholderEl) {
            const targetLeft = this.layoutScreenLeft(placeholderEl, listEl, barRect.left)
            const targetTop = this.layoutScreenTop(placeholderEl, listEl, barRect.top)
            this.animateFloatToSlot(targetLeft, targetTop, seq)
          } else {
            this.removeFloatEl()
            this.hooks.onPlaceholderChange(null)
            this.clearAllInlineMotion()
          }
        }
      })
      this.swallowNextClick()
      return
    }

    this.drag = null
    const seq = ++this.animSeq
    void nextTick(() => {
      if (seq !== this.animSeq) return
      const placeholderEl = this.findTabEl(st.tabId)
      if (listEl && placeholderEl) {
        const barRect = listEl.getBoundingClientRect()
        const targetLeft = this.layoutScreenLeft(placeholderEl, listEl, barRect.left)
        const targetTop = this.layoutScreenTop(placeholderEl, listEl, barRect.top)
        this.animateFloatToSlot(targetLeft, targetTop, seq)
      } else {
        this.removeFloatEl()
        this.hooks.onPlaceholderChange(null)
        this.clearAllInlineMotion()
      }
    })
    this.swallowNextClick()
  }

  /** 未进入拖拽的静默收尾（普通单击由 Vue @click 自然处理） */
  private endPlainGesture(): void {
    const st = this.drag
    if (!st) return
    this.stopRafAndScroll()
    this.removeListeners()
    this.drag = null
    try {
      if (st.captureEl.hasPointerCapture(st.pointerId))
        st.captureEl.releasePointerCapture(st.pointerId)
    } catch {
      // 指针已失效时忽略释放异常
    }
    this.hooks.onPlaceholderChange(null)
  }

  onPointerDown = (tabId: number, e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const target = e.target as HTMLElement | null
    if (target && target.closest('.tab-close')) return

    this.flushPendingSettle()
    if (this.drag) this.abortVisualOnly()

    const el = (target?.closest('.tab') as HTMLElement | null) || this.findTabEl(tabId)
    if (!el) return
    const rect = el.getBoundingClientRect()
    this.drag = {
      tabId,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      grabOffsetX: e.clientX - rect.left,
      grabOffsetY: e.clientY - rect.top,
      tabWidth: rect.width,
      tabHeight: rect.height,
      dragging: false,
      captureEl: el,
      initialIds: this.hooks.getTabIds()
    }
    this.addListeners()
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      // 捕获失败不阻断（仍有 window 监听）
    }
  }

  cancelActiveDrag(): void {
    if (!this.drag) {
      this.removeFloatEl()
      return
    }
    if (this.drag.dragging) this.endDrag(false)
    else this.endPlainGesture()
  }

  private onPointerMove = (e: PointerEvent): void => {
    const st = this.drag
    if (!st || e.pointerId !== st.pointerId) return
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      if (st.dragging) this.endDrag(false)
      else this.endPlainGesture()
      return
    }
    this.latestX = e.clientX
    this.latestY = e.clientY
    if (!st.dragging) {
      if (shouldStartTabDrag(e.clientX - st.startX, e.clientY - st.startY)) {
        st.dragging = true
        document.body.style.cursor = 'grabbing'
        this.hooks.onPlaceholderChange(st.tabId)
        const el = this.findTabEl(st.tabId) || st.captureEl
        this.createFloatCard(el, st.tabId, st.tabWidth, st.tabHeight)
        this.setFloatPos(e.clientX - st.grabOffsetX, e.clientY - st.grabOffsetY)
        this.scheduleFrame()
      }
      return
    }
    this.scheduleFrame()
  }

  private onPointerUp = (e: PointerEvent): void => {
    const st = this.drag
    if (!st || e.pointerId !== st.pointerId) return
    if (st.dragging) {
      const listEl = this.hooks.getListEl()
      const barRect = listEl?.getBoundingClientRect()
      const inBand = barRect
        ? isPointerInTabDropBand(e.clientY, barRect.top, barRect.bottom)
        : false
      if (inBand) this.endDrag(true)
      else this.endDrag(false)
    } else {
      this.endPlainGesture()
    }
  }

  private onPointerCancel = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return
    this.endDrag(false)
  }

  private onLostCapture = (e: PointerEvent): void => {
    const st = this.drag
    if (!st || e.pointerId !== st.pointerId) return
    try {
      st.captureEl.setPointerCapture(e.pointerId)
    } catch {
      if (st.dragging) this.endDrag(true)
      else this.endPlainGesture()
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.drag) {
      e.preventDefault()
      e.stopPropagation()
      if (this.drag.dragging) this.endDrag(false)
      else {
        this.endPlainGesture()
        this.swallowNextClick()
      }
    }
  }

  private onWindowBlur = (): void => {
    if (this.drag) {
      if (this.drag.dragging) this.endDrag(false)
      else this.endPlainGesture()
    }
  }

  private onNativeDragStart = (e: DragEvent): void => {
    e.preventDefault()
  }

  destroy(): void {
    this.stopRafAndScroll()
    this.removeListeners()
    if (this.settleTimer !== null) {
      clearTimeout(this.settleTimer)
      this.settleTimer = null
    }
    this.animSeq++
    const st = this.drag
    this.drag = null
    if (st) {
      try {
        if (st.captureEl.hasPointerCapture(st.pointerId))
          st.captureEl.releasePointerCapture(st.pointerId)
      } catch {
        // 忽略释放异常
      }
    }
    document.body.style.cursor = ''
    this.removeFloatEl()
    this.clearAllInlineMotion()
    this.hooks.onPlaceholderChange(null)
  }
}
