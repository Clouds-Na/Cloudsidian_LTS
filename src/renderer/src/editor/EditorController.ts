// 界面层 · CodeMirror 6 编辑器生命周期与状态编排控制器（F-80-3）
// 只接管 EditorView 创建/销毁、Compartment 热切、EditorState 缓存恢复、外部草稿同步与搜索跳转。
// 通过构造参数 deps 注入函数实时读取响应式状态；不碰 window.api；严禁把 EditorState 放进 Vue reactive。
import { Compartment, EditorState, Transaction } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { effectScope, watch } from 'vue'
import type { EffectScope } from 'vue'
import { createEditorExtensions, lineWrapCompartment } from './baseExtensions'
import { inlineLivePreview } from './inlineLivePreview'
import { blockLivePreview } from './blockLivePreview'
import { extraLivePreview } from './extraLivePreview'
import { codeCopyButton } from './codeCopyButton'
import type { NoteTab, PendingEditorJump } from '../core/stores/tabsStore'
import type { AppSettings } from '../../../shared/settings'

export interface EditorControllerDeps {
  getActiveTab: () => NoteTab | null
  getActiveTabId: () => number | null
  hasTab: (tab: NoteTab) => boolean
  getCachedEditorState: (tabId: number) => EditorState | undefined
  setCachedEditorState: (tabId: number, state: EditorState | null) => void
  notifyTabEdited: (tab: NoteTab) => void
  saveActiveNote: () => void
  getLivePreviewEnabled: () => boolean
  getLineWrapEnabled: () => boolean
  getQuoteRevealMode: () => AppSettings['quoteRevealMode']
  getPendingEditorJump: () => PendingEditorJump | null
  registerFocusHandler: (fn: (() => void) | null) => void
  onCopyCode: (codeText: string) => Promise<boolean>
  onCopyEmptyCode: () => void
}

export class EditorController {
  private view: EditorView | null = null
  private readonly editableCompartment = new Compartment()
  private readonly livePreviewCompartment = new Compartment()
  /** 程序性切换/外部同步写入编辑器时置 true，防止被当成用户敲字触发自动保存（withProgrammatic 支持嵌套恢复旧值） */
  private isProgrammatic = false
  private lastAppliedJumpSeq = 0
  private scope: EffectScope | null = null

  constructor(private readonly deps: EditorControllerDeps) {}

  mount(host: HTMLElement): void {
    if (this.view || this.scope) {
      throw new Error('EditorController 已挂载，不能重复 mount')
    }
    const initialTab = this.deps.getActiveTab() ?? null
    this.view = new EditorView({
      state: this.createState(initialTab),
      parent: host
    })
    if (initialTab) this.deps.setCachedEditorState(initialTab.id, this.view.state)
    this.deps.registerFocusHandler(() => {
      this.view?.focus()
    })

    // 显式 effectScope 收集全部 watch：不依赖 onMounted 的隐式组件上下文，destroy() 可 100% 统一停止
    this.scope = effectScope()
    this.scope.run(() => {
      this.registerWatches()
    })
  }

  destroy(): void {
    if (!this.view && !this.scope) return
    const active = this.deps.getActiveTab()
    if (this.view && active) this.deps.setCachedEditorState(active.id, this.view.state)
    this.scope?.stop()
    this.scope = null
    this.deps.registerFocusHandler(null)
    this.view?.destroy()
    this.view = null
  }

  focus(): void {
    this.view?.focus()
  }

  /** 嵌套安全地执行程序性写入：退出时恢复进入前的 isProgrammatic，避免内层 finally 提前清零外层标志 */
  private withProgrammatic(fn: () => void): void {
    const prev = this.isProgrammatic
    this.isProgrammatic = true
    try {
      fn()
    } finally {
      this.isProgrammatic = prev
    }
  }

  private buildLivePreviewExtensions(): Extension {
    return [
      inlineLivePreview(),
      blockLivePreview(this.deps.getQuoteRevealMode()),
      extraLivePreview(),
      codeCopyButton({
        onCopyCode: this.deps.onCopyCode,
        onCopyEmpty: this.deps.onCopyEmptyCode
      })
    ]
  }

  /** 一次性对齐实时预览与软换行两个 Compartment（切标签恢复缓存与设置热切换共用，不污染脏标记与撤销栈） */
  private reconfigureModeAndWrap(): void {
    const view = this.view
    if (!view) return
    this.withProgrammatic(() => {
      view.dispatch({
        effects: [
          this.livePreviewCompartment.reconfigure(
            this.deps.getLivePreviewEnabled() ? this.buildLivePreviewExtensions() : []
          ),
          lineWrapCompartment.reconfigure(
            this.deps.getLineWrapEnabled() ? EditorView.lineWrapping : []
          )
        ]
      })
    })
    const active = this.deps.getActiveTab()
    if (active) this.deps.setCachedEditorState(active.id, view.state)
  }

  /** 缓存的 EditorState 必须属于当前 Controller 实例的 Compartment，避免跨实例重建后 reconfigure 失效 */
  private isCacheCompatible(st: EditorState): boolean {
    return (
      this.editableCompartment.get(st) !== undefined &&
      this.livePreviewCompartment.get(st) !== undefined &&
      lineWrapCompartment.get(st) !== undefined
    )
  }

  private createState(tab: NoteTab | null): EditorState {
    return EditorState.create({
      doc: tab ? tab.draft : '',
      extensions: [
        this.editableCompartment.of(EditorView.editable.of(Boolean(tab))),
        this.livePreviewCompartment.of(
          this.deps.getLivePreviewEnabled() ? this.buildLivePreviewExtensions() : []
        ),
        ...createEditorExtensions(
          {
            onUserChange: (text) => {
              // 闭包直接绑定所属 NoteTab：无论从哪个标签状态写入，只会写它自己那份草稿，绝不串台
              if (this.isProgrammatic || !tab) return
              tab.draft = text
              this.deps.notifyTabEdited(tab)
            },
            onSave: () => {
              this.deps.saveActiveNote()
            }
          },
          this.deps.getLineWrapEnabled()
        )
      ]
    })
  }

  private registerWatches(): void {
    // 监听「当前激活的 NoteTab 对象引用」：重命名只改属性不改对象引用 → 完全不动编辑器；切标签/替换标签才切换
    watch(
      () => this.deps.getActiveTab() ?? null,
      (newTab, oldTab) => {
        const view = this.view
        if (!view) return
        // 只有旧标签仍在列表中（只是切走）才把最新编辑器状态存回它的快照缓存
        if (oldTab && oldTab !== newTab && this.deps.hasTab(oldTab)) {
          this.deps.setCachedEditorState(oldTab.id, view.state)
        }

        this.withProgrammatic(() => {
          if (!newTab) {
            if (view.state.doc.length > 0 || view.state.facet(EditorView.editable)) {
              view.setState(this.createState(null))
              this.reconfigureModeAndWrap()
            }
            return
          }
          if (oldTab && oldTab.id === newTab.id) {
            // 同一个标签（例如仅重命名改了路径），只刷新快照指针不动视图
            this.deps.setCachedEditorState(newTab.id, view.state)
            return
          }

          const cached = this.deps.getCachedEditorState(newTab.id)
          if (cached && this.isCacheCompatible(cached)) {
            view.setState(cached)
          } else {
            view.setState(this.createState(newTab))
          }
          // 无论缓存恢复还是新建状态，setState 后都统一对齐当前全局模式与软换行设置
          this.reconfigureModeAndWrap()
          this.deps.setCachedEditorState(newTab.id, view.state)
        })
      }
    )

    // 当前激活标签的正文被外部同步/冲突选择替换时，同步到视图（不进撤销历史、不触发自动保存）
    watch(
      () => this.deps.getActiveTab()?.draft,
      (newDraft) => {
        const view = this.view
        if (!view || this.isProgrammatic || typeof newDraft !== 'string') return
        const tab = this.deps.getActiveTab()
        if (!tab) return
        if (view.state.doc.toString() === newDraft) return
        this.withProgrammatic(() => {
          const sel = view.state.selection.main
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: newDraft },
            selection: {
              anchor: Math.min(sel.anchor, newDraft.length),
              head: Math.min(sel.head, newDraft.length)
            },
            annotations: Transaction.addToHistory.of(false)
          })
          this.deps.setCachedEditorState(tab.id, view.state)
        })
      }
    )

    // 设置面板或副栏按钮改动实时预览/软换行/引用块 > 显示范围时，统一热切对齐（不强抢设置弹窗焦点）
    watch(
      () => [
        this.deps.getLivePreviewEnabled(),
        this.deps.getLineWrapEnabled(),
        this.deps.getQuoteRevealMode()
      ],
      () => {
        this.reconfigureModeAndWrap()
      }
    )

    // 全局正文搜索跳转（F-09）：监听跳转序号与激活标签 id 变化，flush: 'post' 确保 getActiveTab watch 的 setState 已先完成
    watch(
      () => [this.deps.getPendingEditorJump()?.seq ?? 0, this.deps.getActiveTabId()],
      () => {
        this.applyPendingJump()
      },
      { flush: 'post' }
    )
  }

  private applyPendingJump(): void {
    const view = this.view
    const jump = this.deps.getPendingEditorJump()
    if (!view || !jump) return
    if (this.lastAppliedJumpSeq === jump.seq) return
    const active = this.deps.getActiveTab()
    if (!active || active.fullPath.toLowerCase() !== jump.fullPath.toLowerCase()) return
    this.lastAppliedJumpSeq = jump.seq

    const doc = view.state.doc
    const len = doc.length
    let from = Math.max(0, Math.min(len, jump.from))
    let to = Math.max(from, Math.min(len, jump.to))

    // 若文件在搜索后又发生了改动导致原偏移处不再是目标词，回退找全文首个匹配；仍找不到则只定位到该行行首
    const needle = jump.query.trim()
    const equalsQuery = (s: string): boolean =>
      jump.caseSensitive ? s === needle : s.toLowerCase() === needle.toLowerCase()
    if (needle && !equalsQuery(doc.sliceString(from, to))) {
      const full = doc.toString()
      const idx = jump.caseSensitive
        ? full.indexOf(needle)
        : full.toLowerCase().indexOf(needle.toLowerCase())
      if (idx >= 0) {
        from = idx
        to = idx + needle.length
      } else {
        const line = doc.lineAt(from)
        from = line.from
        to = line.from
      }
    }

    this.withProgrammatic(() => {
      view.dispatch({
        selection: { anchor: from, head: to },
        effects: EditorView.scrollIntoView(from, { y: 'center' }),
        annotations: Transaction.addToHistory.of(false)
      })
    })
    view.focus()
    this.deps.setCachedEditorState(active.id, view.state)
  }
}
