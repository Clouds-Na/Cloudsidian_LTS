<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { dialogState, resolveDialog } from '../workspace'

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
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}

.modal-card {
  width: 380px;
  padding: 20px 22px;
  background: #27272e;
  border: 1px solid #3c3b48;
  border-radius: 10px;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.4);
}

.modal-title {
  margin: 0 0 10px;
  font-size: 15px;
  font-weight: 600;
  color: #f4f4f6;
}

.modal-message {
  margin: 0 0 14px;
  font-size: 12px;
  line-height: 1.7;
  color: #b5b4c0;
  white-space: pre-wrap;
}

.modal-input {
  width: 100%;
  padding: 8px 10px;
  margin-bottom: 16px;
  box-sizing: border-box;
  font-size: 13px;
  color: #f0f0f5;
  background: #1c1c21;
  border: 1px solid #45435a;
  border-radius: 6px;
  outline: none;
}

.modal-input:focus {
  border-color: #8b7cf6;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.btn {
  padding: 6px 14px;
  font-size: 12px;
  border-radius: 6px;
  border: 1px solid #45434f;
  background: #33313c;
  color: #dcddde;
  cursor: pointer;
}

.btn.primary {
  background: #7c6cf0;
  border-color: #7c6cf0;
  color: #fff;
}

.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
