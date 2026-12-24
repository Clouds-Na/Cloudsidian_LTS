// 界面层 · CodeMirror 6 编辑器内搜索/替换配置（纯 TS，不 import Vue、不碰 window.api）
// 接入官方 @codemirror/search：Ctrl+F 顶部中文查找替换面板 + 快捷键 + 选中词高亮 + 深色面板样式。
import { EditorState, Prec } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search'

// 官方 SearchPanel 内部用 phrase(view, "<英文 key>") 查询文案，按精确 key 映射成中文（无需安装语言包）
export const SEARCH_ZH_PHRASES: Record<string, string> = {
  Find: '查找',
  Replace: '替换为',
  next: '下一个',
  previous: '上一个',
  all: '全选匹配',
  'match case': '区分大小写',
  regexp: '正则表达式',
  'by word': '全词匹配',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭'
}

// 覆盖 @codemirror/search 默认浅色按钮与荧光青(#00ffff8a)/品红(#ff00ff8a)高亮色，融入 Cloudsidian 深色紫调主题
const searchDarkTheme = Prec.high(
  EditorView.theme(
    {
      '.cm-panels': {
        backgroundColor: '#232329',
        color: '#d4d4d8'
      },
      '.cm-panels.cm-panels-top': {
        borderBottom: '1px solid #3a3848'
      },
      '.cm-panel.cm-search': {
        backgroundColor: '#232329',
        color: '#d4d4d8',
        padding: '6px 10px',
        fontSize: '12px'
      },
      '& .cm-panel.cm-search input.cm-textfield': {
        backgroundColor: '#19191e',
        color: '#f4f4f8',
        border: '1px solid #3f3d52',
        borderRadius: '4px',
        padding: '3px 7px',
        outline: 'none'
      },
      '& .cm-panel.cm-search input.cm-textfield:focus': {
        borderColor: '#8b7cf6',
        backgroundColor: '#16161b'
      },
      '& .cm-panel.cm-search button.cm-button': {
        backgroundImage: 'none',
        backgroundColor: '#2e2d39',
        color: '#e4e4ec',
        border: '1px solid #3f3d52',
        borderRadius: '4px',
        padding: '2px 8px',
        font: 'inherit',
        cursor: 'pointer'
      },
      '& .cm-panel.cm-search button.cm-button:hover': {
        backgroundColor: '#3a3652',
        borderColor: '#8b7cf6'
      },
      '& .cm-panel.cm-search label': {
        color: '#c8c6d4',
        cursor: 'pointer'
      },
      '& .cm-panel.cm-search input[type=checkbox]': {
        accentColor: '#8b7cf6'
      },
      '& .cm-panel.cm-search button[name=close]': {
        color: '#b8b6c8',
        backgroundColor: 'transparent',
        cursor: 'pointer',
        fontSize: '16px'
      },
      '& .cm-panel.cm-search button[name=close]:hover': {
        color: '#ffffff',
        backgroundColor: 'transparent'
      },
      // 注意：EditorView.theme 不支持 &dark 选择器（只有 baseTheme 支持），写普通类名即可自动作用于本编辑器
      '.cm-searchMatch': {
        backgroundColor: 'rgba(250, 204, 21, 0.24)',
        borderRadius: '2px'
      },
      '.cm-searchMatch-selected': {
        backgroundColor: 'rgba(167, 139, 250, 0.52)',
        borderRadius: '2px'
      },
      '.cm-selectionMatch': {
        backgroundColor: 'rgba(167, 139, 250, 0.2)'
      }
    },
    { dark: true }
  )
)

export function searchSetup(): Extension {
  return [
    // top: true 让查找替换面板出现在编辑区顶部，不遮挡底部正文
    search({ top: true }),
    highlightSelectionMatches(),
    EditorState.phrases.of(SEARCH_ZH_PHRASES),
    keymap.of(searchKeymap),
    searchDarkTheme
  ]
}
