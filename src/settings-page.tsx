import { useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { loadSettings, saveSettings, type AppSettings } from './settings'
type UpdateInfo = { currentVersion: string; latestVersion: string | null; releaseUrl: string; updateAvailable: boolean }
export function SettingsPage({ busy, work }: { busy: boolean; work: (value: 'import' | undefined) => void }) {
  const [settings, setSettings] = useState(loadSettings)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [updateMessage, setUpdateMessage] = useState('')
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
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
  async function checkForUpdates() {
    if (checkingUpdate) return
    setCheckingUpdate(true); setUpdateMessage('正在检查 GitHub Releases…'); setUpdateInfo(null)
    try {
      const info = await invoke<UpdateInfo>('check_for_updates')
      setUpdateInfo(info)
      setUpdateMessage(info.latestVersion
        ? info.updateAvailable ? `发现新版本 ${info.latestVersion}（当前 ${info.currentVersion}）。` : `当前已是最新正式版 ${info.currentVersion}。`
        : `当前版本 ${info.currentVersion}。GitHub 尚未发布正式版本。`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setUpdateMessage(`检查失败：${message}`)
    } finally { setCheckingUpdate(false) }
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
    </div>
    <div className="settings-card update-card"><h2>软件更新</h2>
      <div className="settings-actions"><button className="primary" disabled={checkingUpdate || !isTauri()} onClick={() => void checkForUpdates()}>{checkingUpdate ? '正在检查…' : '检查更新'}</button>
        <button className="secondary" onClick={() => void openUrl('https://github.com/A2zStudio/steam-artwork-tool/releases')}>打开发布页</button>
        {updateInfo?.updateAvailable && <button className="secondary" onClick={() => void openUrl(updateInfo.releaseUrl)}>查看新版</button>}</div>
      {updateMessage && <small role="status">{updateMessage}</small>}
      <small>通过 GitHub 公开 Releases 检查版本；下载和安装由你确认。</small>
    </div>
    {error && <p className="warning" role="alert">{error}</p>}
    <footer className="settings-credits">
      <h2>关于与使用声明</h2>
      <p><b>Steam Art Tool</b> 由 <b>A2Z Studio</b> 制作。项目仓库：<a href="https://github.com/A2zStudio/steam-artwork-tool" onClick={event => { event.preventDefault(); void openUrl('https://github.com/A2zStudio/steam-artwork-tool') }}>github.com/A2zStudio/steam-artwork-tool</a></p>
      <p>作者声明：不允许将本项目用于获利，也不允许通过收费、会员、捐赠门槛或其他条件限制他人获取本项目。</p>
      <p className="license-note">许可说明：当前项目代码采用 AGPL-3.0-or-later，该许可证允许其授权范围内的商业使用，并禁止附加与许可证冲突的限制。因此，上述非商业声明表达作者意愿，不能取代或修改 AGPL 对代码授予的权利；第三方组件仍适用各自许可证。</p>
      <p>本软件为独立第三方工具，与 Valve 或 Steam 官方无隶属、认可或担保关系。用户须确保导入、生成和上传的素材拥有相应使用权。软件按现状提供，不对 Steam 页面、接口或平台规则变化造成的结果作保证。</p>
    </footer>
  </section>
}
