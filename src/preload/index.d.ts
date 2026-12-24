import type { ElectronAPI } from '@electron-toolkit/preload'
import type { VaultApi } from '../shared/vault'

declare global {
  interface Window {
    electron: ElectronAPI
    api: VaultApi
  }
}
