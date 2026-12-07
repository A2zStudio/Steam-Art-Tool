import { invoke, isTauri } from '@tauri-apps/api/core'
export type AppSettings = { theme: 'dark' | 'light'; downloadDirectory: string; closeAction: 'minimize' | 'exit' }
const key = 'steam-artwork-settings'
export function loadSettings(): AppSettings {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    return { theme: value?.theme === 'light' ? 'light' : 'dark', downloadDirectory: typeof value?.downloadDirectory === 'string' ? value.downloadDirectory : '', closeAction: value?.closeAction === 'exit' ? 'exit' : 'minimize' }
  } catch { return { theme: 'dark', downloadDirectory: '', closeAction: 'minimize' } }
}
export function applyTheme(theme: AppSettings['theme']) { document.documentElement.dataset.theme = theme }
export async function syncWindowCloseAction(action = loadSettings().closeAction) {
  if (isTauri()) await invoke('set_close_action', { action })
}
export async function saveSettings(value: AppSettings) {
  const previous = loadSettings()
  localStorage.setItem(key, JSON.stringify(value))
  try { await syncWindowCloseAction(value.closeAction) }
  catch (error) { localStorage.setItem(key, JSON.stringify(previous)); throw error }
  applyTheme(value.theme)
}

