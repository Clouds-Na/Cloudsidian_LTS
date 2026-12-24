<script setup lang="ts">
import { ref, watch } from 'vue'
import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'
import { workspace } from '../workspace'

// html: false 让 Markdown 里的原生 HTML 按纯文本转义，双保险再叠一层 DOMPurify
const md = new MarkdownIt({ html: false, linkify: false, breaks: false })

function renderMarkdown(src: string): string {
  if (!src) return ''
  const rawHtml = md.render(src)
  return DOMPurify.sanitize(rawHtml)
}

const previewHtml = ref<string>('')
let debounceTimer: ReturnType<typeof setTimeout> | null = null

watch(
  [() => workspace.draft, () => workspace.activeFilePath],
  ([, filePath], [, oldPath]) => {
    if (debounceTimer) clearTimeout(debounceTimer)
    if (filePath !== oldPath) {
      // 切换笔记时立即渲染，不等防抖
      previewHtml.value = renderMarkdown(workspace.draft)
    } else {
      debounceTimer = setTimeout(() => {
        previewHtml.value = renderMarkdown(workspace.draft)
      }, 250)
    }
  },
  { immediate: true }
)

// 拦截预览中超链接点击：防止当前软件窗口被导航成外部网页
function onPreviewClick(e: MouseEvent): void {
  const target = e.target as HTMLElement | null
  const anchor = target?.closest('a')
  if (anchor) e.preventDefault()
}
</script>

<template>
  <section class="preview-pane">
    <div class="pane-header">
      <span>预览区</span>
      <span class="badge">markdown-it 实时渲染</span>
    </div>

    <div v-if="!workspace.activeFilePath" class="preview-empty">
      打开一篇笔记后，这里会实时显示排版效果
    </div>
    <!-- eslint-disable-next-line vue/no-v-html -- 渲染内容已由 DOMPurify 清洗 -->
    <div v-else class="preview-body" @click="onPreviewClick" v-html="previewHtml"></div>
  </section>
</template>

<style scoped>
.preview-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background-color: #202025;
  border-left: 1px solid #2c2c33;
}

.pane-header {
  height: 34px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  font-size: 12px;
  color: #a3a2ae;
  background-color: #212126;
  border-bottom: 1px solid #2a2a31;
}

.badge {
  font-size: 11px;
  color: #8d84c4;
}

.preview-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: #6f6e7b;
}

.preview-body {
  flex: 1;
  padding: 20px 28px;
  line-height: 1.8;
  font-size: 14px;
  color: #d8d8df;
  overflow-y: auto;
  word-wrap: break-word;
}

/* 注意：v-html 动态插入的标签需要 :deep() 才能穿透 scoped 样式 */
.preview-body :deep(h1),
.preview-body :deep(h2),
.preview-body :deep(h3) {
  color: #ffffff;
  margin: 0.8em 0 0.45em;
  line-height: 1.35;
}
.preview-body :deep(h1) {
  font-size: 26px;
  border-bottom: 1px solid #32323c;
  padding-bottom: 6px;
}
.preview-body :deep(h2) {
  font-size: 20px;
}
.preview-body :deep(h3) {
  font-size: 16px;
}
.preview-body :deep(p) {
  margin: 0.7em 0;
}
.preview-body :deep(ul),
.preview-body :deep(ol) {
  margin: 0.6em 0;
  padding-left: 24px;
}
.preview-body :deep(ul) {
  list-style: disc;
}
.preview-body :deep(ol) {
  list-style: decimal;
}
.preview-body :deep(li) {
  margin: 3px 0;
}
.preview-body :deep(blockquote) {
  margin: 12px 0;
  padding: 6px 14px;
  border-left: 3px solid #8b7cf6;
  background-color: rgba(139, 124, 246, 0.08);
  color: #c8c2e8;
}
.preview-body :deep(code) {
  font-family: Consolas, monospace;
  font-size: 12.5px;
  padding: 2px 5px;
  border-radius: 4px;
  background-color: #2b2b34;
  color: #d8b4fe;
}
.preview-body :deep(pre) {
  padding: 12px 14px;
  background-color: #17171b;
  border: 1px solid #2c2c35;
  border-radius: 8px;
  overflow-x: auto;
}
.preview-body :deep(pre code) {
  padding: 0;
  background: transparent;
  color: #e2e2ea;
}
.preview-body :deep(a) {
  color: #a88bfa;
  text-decoration: underline;
}
.preview-body :deep(table) {
  border-collapse: collapse;
  margin: 12px 0;
}
.preview-body :deep(th),
.preview-body :deep(td) {
  border: 1px solid #3a3a45;
  padding: 6px 10px;
}
.preview-body :deep(hr) {
  border: none;
  border-top: 1px solid #34343f;
  margin: 18px 0;
}
</style>
