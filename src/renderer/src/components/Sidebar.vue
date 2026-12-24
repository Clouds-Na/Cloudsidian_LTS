<script setup lang="ts">
import { computed } from 'vue'
import type { VaultNode } from '../../../shared/vault'
import {
  chooseVaultAction,
  createFolderAction,
  createNoteAction,
  deleteSelectedAction,
  openNoteAction,
  renameSelectedAction,
  toggleExpandAction,
  workspace
} from '../workspace'

interface FlatRow {
  node: VaultNode
  depth: number
}

// 树按展开状态压扁成带深度的列表，避免写递归组件
const visibleRows = computed<FlatRow[]>(() => {
  const result: FlatRow[] = []
  const expanded = new Set(workspace.expandedPaths)
  const walk = (list: VaultNode[], depth: number): void => {
    for (const node of list) {
      result.push({ node, depth })
      if (node.isDirectory && node.children && expanded.has(node.fullPath)) {
        walk(node.children, depth + 1)
      }
    }
  }
  walk(workspace.nodes, 0)
  return result
})

const vaultName = computed<string>(() => {
  if (!workspace.rootPath) return '未打开仓库'
  return workspace.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? workspace.rootPath
})

const canEditSelected = computed<boolean>(
  () => Boolean(workspace.selectedItemPath) && workspace.selectedItemPath !== workspace.rootPath
)

function handleRowClick(node: VaultNode): void {
  workspace.selectedItemPath = node.fullPath
  if (node.isDirectory) {
    toggleExpandAction(node.fullPath)
  } else {
    void openNoteAction(node.fullPath)
  }
}
</script>

<template>
  <aside class="sidebar">
    <div class="vault-bar">
      <span class="vault-name" :title="workspace.rootPath ?? ''">{{ vaultName }}</span>
      <button
        class="small-btn"
        type="button"
        :disabled="workspace.loadingNote"
        @click="chooseVaultAction"
      >
        切换仓库
      </button>
    </div>

    <div class="toolbar">
      <button
        class="tool-btn"
        type="button"
        :disabled="!workspace.rootPath"
        title="在选中文件夹（或根目录）下新建笔记"
        @click="createNoteAction"
      >
        ＋ 笔记
      </button>
      <button
        class="tool-btn"
        type="button"
        :disabled="!workspace.rootPath"
        title="在选中文件夹（或根目录）下新建文件夹"
        @click="createFolderAction"
      >
        ＋ 文件夹
      </button>
      <button
        class="tool-btn"
        type="button"
        :disabled="!canEditSelected"
        title="重命名当前选中的文件或文件夹"
        @click="renameSelectedAction"
      >
        重命名
      </button>
      <button
        class="tool-btn danger"
        type="button"
        :disabled="!canEditSelected"
        title="移入 Windows 系统回收站（可还原）"
        @click="deleteSelectedAction"
      >
        删除
      </button>
    </div>

    <ul class="file-list">
      <li v-if="!workspace.rootPath" class="empty-tip">
        尚未打开仓库。点击上方「切换仓库」选择一个本地文件夹。
      </li>
      <li v-else-if="visibleRows.length === 0" class="empty-tip">仓库内暂无笔记</li>

      <template v-else>
        <li
          v-for="row in visibleRows"
          :key="row.node.fullPath"
          class="file-item"
          :class="{
            folder: row.node.isDirectory,
            selected: row.node.fullPath === workspace.selectedItemPath,
            active: row.node.fullPath === workspace.activeFilePath
          }"
          :style="{ paddingLeft: 10 + row.depth * 16 + 'px' }"
          :title="row.node.fullPath"
          @click="handleRowClick(row.node)"
        >
          <span v-if="row.node.isDirectory" class="arrow-icon">
            {{ workspace.expandedPaths.includes(row.node.fullPath) ? '▾' : '▸' }}
          </span>
          <span v-else class="arrow-icon">{{
            row.node.fullPath === workspace.activeFilePath ? '●' : ''
          }}</span>
          {{ row.node.name }}
        </li>
      </template>
    </ul>

    <div v-if="workspace.errorText" class="error-bar" :title="workspace.errorText">
      {{ workspace.errorText }}
    </div>
    <div class="sidebar-footer" :title="workspace.rootPath ?? ''">
      {{ workspace.rootPath ? workspace.rootPath : '只读模式 · 已连接本地磁盘' }}
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  width: 256px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background-color: #19191d;
  border-right: 1px solid #2c2c33;
}

.vault-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px;
  border-bottom: 1px solid #28282e;
}

.vault-name {
  font-weight: 600;
  font-size: 14px;
  color: #e8e8ee;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.small-btn {
  flex-shrink: 0;
  font-size: 11px;
  padding: 3px 8px;
  color: #b9adff;
  background-color: #252332;
  border: 1px solid #3d3856;
  border-radius: 4px;
  cursor: pointer;
}

.small-btn:hover {
  border-color: #8b7cf6;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 12px 6px;
}

.tool-btn {
  font-size: 11px;
  padding: 4px 7px;
  color: #c2c1cc;
  background-color: #24242b;
  border: 1px solid #30303a;
  border-radius: 4px;
  cursor: pointer;
}

.tool-btn:hover:not(:disabled) {
  border-color: #8b7cf6;
}

.tool-btn.danger:hover:not(:disabled) {
  border-color: #ef6461;
  color: #ff9d9a;
}

.tool-btn:disabled {
  color: #666571;
  background-color: #1e1e24;
  cursor: not-allowed;
}

.file-list {
  flex: 1;
  margin: 0;
  padding: 6px 8px;
  list-style: none;
  overflow-y: auto;
}

.file-item {
  padding-top: 4px;
  padding-bottom: 4px;
  padding-right: 10px;
  border-radius: 5px;
  color: #c6c6ce;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  user-select: none;
}

.file-item:hover {
  background-color: rgba(255, 255, 255, 0.04);
}

.file-item.selected {
  background-color: rgba(139, 124, 246, 0.18);
}

.file-item.active {
  color: #ffffff;
  background-color: rgba(139, 124, 246, 0.28);
}

.arrow-icon {
  display: inline-block;
  width: 16px;
  font-size: 10px;
  color: #9d8ff0;
}

.empty-tip {
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.6;
  color: #777582;
}

.error-bar {
  padding: 6px 12px;
  font-size: 11px;
  line-height: 1.5;
  color: #ff8a8a;
  background-color: rgba(255, 80, 80, 0.08);
  border-top: 1px solid rgba(255, 80, 80, 0.2);
}

.sidebar-footer {
  padding: 8px 12px;
  font-size: 11px;
  color: #777582;
  border-top: 1px solid #25252c;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
