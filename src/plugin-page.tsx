import { useEffect, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { saveFile } from './export'

export function PluginPage({ busy, work }: { busy: boolean; work: (value: 'save' | undefined) => void }) {
  const [notice, setNotice] = useState('')
  const [available, setAvailable] = useState(false)
  useEffect(() => { if (isTauri()) void invoke<boolean>('plugin_package_available').then(setAvailable).catch(() => setAvailable(false)) }, [])
  async function download() {
    if (busy) return
    work('save'); setNotice('')
    try {
      const bytes = await invoke<ArrayBuffer>('get_plugin_package')
      if (await saveFile(new Blob([bytes], { type: 'application/zip' }), 'SteamGIFUploader-CN-5.3.5.3.zip')) setNotice('插件包已保存。解压到固定目录后，按下方步骤安装。')
    } catch (error) { setNotice(String(error)) }
    finally { work(undefined) }
  }
  async function browser(name: string) {
    try { await invoke('open_plugin_browser', { browser: name }); setNotice('已打开扩展管理页，请按下方步骤加载中文版插件。') }
    catch (error) { setNotice(String(error)) }
  }
  function link(url: string, text: string) {
    return <a href={url} target="_blank" rel="noreferrer" onClick={event => {
      if (isTauri()) { event.preventDefault(); void openUrl(url).catch(error => setNotice(String(error))) }
    }}>{text} ↗</a>
  }
  return <section className="settings-page" aria-label="获取插件"><h1>获取插件</h1>
    <div className="settings-card"><h2>Steam GIF 上传助手 · 中文版</h2>
      <p>5.3.5.3 · 非官方汉化版 · {available ? '已随软件内置，无需联网下载。' : '此构建未包含中文插件包，可使用下方原版获取入口。'}</p>
      <button className="primary" disabled={busy || !available} onClick={() => void download()}>导出中文版插件包</button>
      <p>原作者：{link('https://github.com/AeroGX/steam-gif-uploader', 'AeroGX / 原始项目')}</p>
      <p>原网站：{link('https://steamprofile.io/', 'SteamProfile')}</p>
      <small>汉化包保留上游说明与署名，非原作者官方中文版；公开分发修改版前需确认作者授权。</small>
    </div>
    <div className="settings-card"><h2>安装到浏览器</h2>
      <p>浏览器需要你手动确认安装，软件无法一键静默安装本地扩展。</p>
      <div className="settings-actions">
        <button className="secondary" disabled={busy || !isTauri()} onClick={() => void browser('edge')}>打开 Edge 扩展管理页</button>
        <button className="secondary" disabled={busy || !isTauri()} onClick={() => void browser('chrome')}>打开 Chrome 扩展管理页</button>
      </div>
      <p>也可在浏览器地址栏输入：<code>edge://extensions/</code> 或 <code>chrome://extensions/</code></p>
      <ol><li>解压插件包到固定文件夹，安装后不要移动或删除。</li>
        <li>在扩展管理页开启“开发人员模式”，点击“加载解压缩的扩展程序”。</li>
        <li>选择解压包内包含 manifest.json 的 <strong>extension</strong> 文件夹。</li>
        <li>如已安装原版，请停用原版，避免同时运行。</li><li>最喜爱的指南仅填入封面，请自行填写标题和描述，再保存发布。</li></ol>
      <p>{link('https://chromewebstore.google.com/detail/jeoaabmjgoolmbhimhimihpkcmdhhlaj', '原版 Chrome 商店页面（非此中文版）')}</p>
    </div>
    {notice && <p role="status" className="warning">{notice}</p>}
  </section>
}
