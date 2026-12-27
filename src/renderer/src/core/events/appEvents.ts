// 领域事件总线（F-80-2）：类型安全、同步派发、单监听器异常隔离、防无限自触发深度熔断
import type { AppSettings } from '../../../../shared/settings'

/** 跨领域「已发生事实」事件表（过去式命名，避免反过来再次触发自身） */
export type AppEventMap = {
  'settings:applied': { patch: Partial<AppSettings>; all: AppSettings }
  'tab:activated': { fullPath: string | null }
  'tab:draft-edited': { fullPath: string }
  'vault:changed': { rootPath: string | null }
  'ui:toast': { text: string }
}

export type EventHandler<T> = (payload: T) => void

export interface TypedEventBus<Events extends Record<string, unknown>> {
  on<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): () => void
  emit<K extends keyof Events>(event: K, payload: Events[K]): void
  listenerCount(event: keyof Events): number
  clearAll(): void
}

export function createEventBus<Events extends Record<string, unknown>>(): TypedEventBus<Events> {
  const table = new Map<keyof Events, Set<EventHandler<never>>>()
  let emitDepth = 0

  return {
    on(event, handler) {
      let set = table.get(event)
      if (!set) {
        set = new Set()
        table.set(event, set)
      }
      const entry = handler as EventHandler<never>
      set.add(entry)
      let disposed = false
      return () => {
        if (disposed) return
        disposed = true
        set.delete(entry)
      }
    },
    emit(event, payload) {
      const set = table.get(event)
      if (!set || set.size === 0) return
      if (emitDepth >= 64) {
        const depthErr = new Error(
          `[AppEvents] 事件重入深度超限（疑似事件循环）：${String(event)}`
        ) as Error & { isEventBusDepthError?: boolean }
        depthErr.isEventBusDepthError = true
        throw depthErr
      }
      emitDepth++
      try {
        // 快照遍历：回调中途退订不会跳过后续监听器
        for (const fn of Array.from(set)) {
          try {
            ;(fn as EventHandler<Events[typeof event]>)(payload)
          } catch (err) {
            // 总线自身的深度熔断错误向上抛给调用方，不当作普通监听器异常吞掉
            if (
              err &&
              typeof err === 'object' &&
              (err as { isEventBusDepthError?: boolean }).isEventBusDepthError
            ) {
              throw err
            }
            console.error(
              `[AppEvents] 监听器执行异常（已隔离不影响其它监听）: ${String(event)}`,
              err
            )
          }
        }
      } finally {
        emitDepth--
      }
    },
    listenerCount(event) {
      return table.get(event)?.size ?? 0
    },
    clearAll() {
      table.clear()
    }
  }
}

export const appEvents = createEventBus<AppEventMap>()
