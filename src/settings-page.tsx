import { useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { loadSettings, saveSettings, type AppSettings } from './settings'
export function SettingsPage({ busy, work }: { busy: boolean; work: (value: 'import' | undefined) => void }) {
  const [settings, setSettings] = useState(loadSettings)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const disabled = busy || saving
  async function update(value: AppSettings) {
    if (disabled) return
    setSaving(true)
    try { await saveSettings(value); setSettings(value); setError('') }
    catch { setError('设置保存失败，请重试。') }
    finally { setSaving(false) }
  }
  async function quit() {
    try { await invoke('exit_app') }
    catch { setError('退出失败，请重试。') }
  }
  async function chooseDirectory() {
    if (busy) return
    work('import'); setError('')
    try {
      const path = await invoke<string | null>('choose_download_directory', { current: settings.downloadDirectory || null })
      if (path) await update({ ...settings, downloadDirectory: path })
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { work(undefined) }
  }
  return <section className="settings-page" aria-label="软件设置"><h1>设置</h1>
    <div className="settings-card"><h2>外观</h2><div className="theme-options" role="group" aria-label="显示模式">
      <button disabled={disabled} className={settings.theme === 'dark' ? 'primary' : 'secondary'} aria-pressed={settings.theme === 'dark'} onClick={() => update({ ...settings, theme: 'dark' })}>夜间模式</button>
      <button disabled={disabled} className={settings.theme === 'light' ? 'primary' : 'secondary'} aria-pressed={settings.theme === 'light'} onClick={() => update({ ...settings, theme: 'light' })}>明亮模式</button>
    </div></div>
    <div className="settings-card"><h2>默认下载位置</h2><input aria-label="默认下载位置" readOnly value={settings.downloadDirectory} placeholder="每次询问保存位置" title={settings.downloadDirectory} />
      <div className="settings-actions"><button className="secondary" disabled={disabled || !isTauri()} onClick={() => void chooseDirectory()}>选择文件夹</button>
        <button className="secondary" disabled={disabled || !settings.downloadDirectory} onClick={() => update({ ...settings, downloadDirectory: '' })}>恢复每次询问</button></div>
      <small>图片、GIF 和 ZIP 自动保存到此处；重名文件自动编号。</small>
    </div>
    <div className="settings-card"><h2>关闭窗口</h2>
      <label>点击右上角 × 时<select aria-label="关闭窗口行为" disabled={disabled} value={settings.closeAction} onChange={event => void update({ ...settings, closeAction: event.target.value as AppSettings['closeAction'] })}>
        <option value="minimize">最小化到任务栏（默认）</option><option value="exit">退出软件</option>
      </select></label>
      <small>最小化后，正在进行的任务会继续；点击任务栏图标可恢复窗口。</small>
      <div className="settings-actions"><button className="secondary" disabled={disabled || !isTauri()} onClick={() => void quit()}>退出软件</button></div>
    </div>{error && <p className="warning" role="alert">{error}</p>}
  </section>
}
