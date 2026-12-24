<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { dialogState, resolveDialog } from '../workspace'

const inputRef = ref<HTMLInputElement | null>(null)
const inputValue = ref('')

watch(
  () => dialogState.visible,
  async (visible) => {
    if (visible) {
      inputValue.value = dialogState.defaultValue
      await nextTick()
      inputRef.value?.focus()
      inputRef.value?.select()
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
  resolveDialog(null)
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    onConfirm()
  } else if (e.key === 'Escape') {
    e.preventDefault()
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
        <button class="btn cancel" type="button" @click="onCancel">取消</button>
        <button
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
