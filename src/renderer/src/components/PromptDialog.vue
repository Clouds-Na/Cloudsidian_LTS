<script setup lang="ts">
import { dialogState, resolveDialog } from '../core/stores/uiStore'
import { nextTick, ref, watch } from 'vue'
const inputRef = ref<HTMLInputElement | null>(null)
const confirmBtnRef = ref<HTMLButtonElement | null>(null)
const inputValue = ref('')

watch(
  () => dialogState.visible,
  async (visible) => {
    if (visible) {
      inputValue.value = dialogState.defaultValue
      await nextTick()
      if (dialogState.mode === 'input') {
        inputRef.value?.focus()
        inputRef.value?.select()
      } else {
        // 确认模式无输入框：聚焦确认按钮，使 Enter / Esc 键盘操作能正常冒泡到弹窗容器
        confirmBtnRef.value?.focus()
      }
    }
  }
)

function onConfirm(): void {
  if (dialogState.mode === 'input') {
    if (!inputValue.value.trim()) return
    resolveDialog(inputValue.value)
  } else {
    resolveDialog('ok')
  }
}

function onCancel(): void {
  // Esc 或点击遮罩：传 dismissValue（普通弹窗默认为 null，冲突弹窗为 dismiss）
  resolveDialog(dialogState.dismissValue)
}

function onCancelButtonClick(): void {
  // 取消按钮：传 cancelButtonValue（普通弹窗默认为 null，冲突弹窗为 keep-mine）
  resolveDialog(dialogState.cancelButtonValue)
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    // 焦点在按钮上时让按钮原生 click 处理 Enter，避免重复触发 onConfirm
    if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return
    e.preventDefault()
    onConfirm()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    onCancel()
  }
}
</script>

<template>
  <div
    v-if="dialogState.visible"
    class="modal-mask"
    @mousedown.self="onCancel"
    @keydown="onKeydown"
  >
    <div class="modal-card" role="dialog" aria-modal="true">
      <h3 class="modal-title">{{ dialogState.title }}</h3>
      <p v-if="dialogState.message" class="modal-message">{{ dialogState.message }}</p>

      <input
        v-if="dialogState.mode === 'input'"
        ref="inputRef"
        v-model="inputValue"
        class="modal-input"
        type="text"
      />

      <div class="modal-actions">
        <button class="btn cancel" type="button" @click="onCancelButtonClick">
          {{ dialogState.cancelText }}
        </button>
        <button
          ref="confirmBtnRef"
          class="btn primary"
          type="button"
          :disabled="dialogState.mode === 'input' && !inputValue.trim()"
          @click="onConfirm"
        >
          {{ dialogState.confirmText }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-mask {
  position: fixed;
  inset: 0;
  background: var(--overlay-bg);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}

.modal-card {
  width: 380px;
  padding: 20px 22px;
  font-family: var(--ui-font);
  background: var(--bg-modal);
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  box-shadow: var(--shadow-modal);
}

.modal-title {
  margin: 0 0 10px;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1);
}

.modal-message {
  margin: 0 0 14px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-2);
  white-space: pre-wrap;
}

.modal-input {
  width: 100%;
  padding: 8px 10px;
  margin-bottom: 16px;
  box-sizing: border-box;
  font-family: var(--ui-font);
  font-size: 13px;
  color: var(--text-1);
  background: var(--bg-input);
  border: 1px solid var(--border-input);
  border-radius: 7px;
  outline: none;
}

.modal-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.btn {
  font-family: var(--ui-font);
  padding: 6px 14px;
  font-size: 12px;
  border-radius: 7px;
  border: 1px solid var(--border-strong);
  background: var(--bg-btn);
  color: var(--text-1);
  cursor: pointer;
}

.btn:hover:not(:disabled) {
  background: var(--bg-btn-hover);
}

.btn.primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--text-on-accent);
}

.btn.primary:hover:not(:disabled) {
  background: var(--accent-hover);
}

.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
