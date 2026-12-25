// 界面层 · 搜索分组标题点击行为纯规则（F-56）：零 Vue / DOM / Electron 依赖，可在 Node 直接单测
// 统一收口「点组头整行时做什么」，避免模板里散落条件导致小箭头与文件名行为分裂

import type { SearchGroupClickBehavior } from '../../shared/settings'
import type { ContentMatchItem } from '../../shared/search'

export interface SearchGroupClickDecision {
  /** 是否切换该分组的折叠状态 */
  toggleCollapse: boolean
  /** 是否需要打开该笔记（true 时界面调用 openSearchMatchAction(fullPath, match, { newTab })） */
  shouldOpenNote: boolean
  /** 要定位的匹配项（纯文件名组或无匹配项时为 null） */
  match: ContentMatchItem | null
  /** 是否在新标签页打开 */
  newTab: boolean
}

/**
 * 决定点击搜索分组标题后的动作指令：
 * - Ctrl/Cmd+点击（任意模式通用）：新标签打开并跳第一处匹配，不改变折叠状态
 * - collapse：只展开/收起，不打开不跳转
 * - expandAndJump：当前收起 -> 展开并跳第一处；当前展开 -> 只收起不跳
 * - openOnly：不改变折叠，打开并跳第一处（纯文件名组 firstMatch 为 null，打开文件本身）
 */
export function decideSearchGroupClick(input: {
  behavior: SearchGroupClickBehavior
  currentlyCollapsed: boolean
  firstMatch: ContentMatchItem | null
  ctrlOrMetaKey: boolean
}): SearchGroupClickDecision {
  const { behavior, currentlyCollapsed, firstMatch, ctrlOrMetaKey } = input

  if (ctrlOrMetaKey) {
    return { toggleCollapse: false, shouldOpenNote: true, match: firstMatch, newTab: true }
  }

  if (behavior === 'openOnly') {
    return { toggleCollapse: false, shouldOpenNote: true, match: firstMatch, newTab: false }
  }

  if (behavior === 'expandAndJump') {
    if (currentlyCollapsed) {
      return { toggleCollapse: true, shouldOpenNote: true, match: firstMatch, newTab: false }
    }
    return { toggleCollapse: true, shouldOpenNote: false, match: null, newTab: false }
  }

  // 默认 collapse
  return { toggleCollapse: true, shouldOpenNote: false, match: null, newTab: false }
}
