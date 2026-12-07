import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import gifenc from 'gifenc'
import { unzipSync } from 'fflate'
const scratch = await mkdtemp(resolve('.toolchain/settings-test-'))
const artifacts = resolve('.toolchain/settings-results')
await mkdir(artifacts, { recursive: true })
const executable = process.env.ARTWORK_EXE
const routes = new Map([['/', 'index.html']])
const html = await readFile('dist/index.html', 'utf8')
for (const item of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) routes.set(item[1], item[1].slice(1))
const server = createServer(async (request, response) => {
  const file = routes.get(request.url)
  if (!file) { response.writeHead(404).end(); return }
  const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'
  response.writeHead(200, { 'content-type': type }).end(await readFile(resolve('dist', file)))
})
await new Promise(done => server.listen(0, '127.0.0.1', done))
const finder = createServer()
await new Promise(done => finder.listen(0, '127.0.0.1', done))
const port = finder.address().port
await new Promise(done => finder.close(done))
const target = executable
  ? spawn(executable, [], { windowsHide: true, stdio: 'ignore', env: {
    ...process.env,
    WEBVIEW2_USER_DATA_FOLDER: resolve(scratch, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --disable-background-networking`,
  } })
  : spawn(process.env.ARTWORK_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ['--headless=new', `--remote-debugging-port=${port}`, '--no-first-run', '--disable-background-networking',
      `--user-data-dir=${resolve(scratch, 'edge')}`, 'about:blank'],
    { windowsHide: true, stdio: 'ignore' })
const sleep = ms => new Promise(done => setTimeout(done, ms))
async function until(check, label) {
  for (let i = 0; i < 250; i++) {
    const value = await check()
    if (value) return value
    await sleep(100)
  }
  throw new Error('Timed out waiting for ' + label)
}
let socket
try {
  const page = await until(async () => {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      return pages.find(page => page.type === 'page')
    } catch { return null }
  }, 'application')
  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
  let sequence = 0
  const waiting = new Map()
  socket.onmessage = event => {
    const result = JSON.parse(event.data)
    waiting.get(result.id)?.(result)
  }
  function command(method, params = {}) {
    const id = ++sequence
    return new Promise((done, fail) => {
      const timer = setTimeout(() => { waiting.delete(id); fail(new Error('Timed out in ' + method)) }, 30000)
      waiting.set(id, result => {
        waiting.delete(id)
        clearTimeout(timer)
        if (result.error) fail(new Error(JSON.stringify(result.error)))
        else done(result.result)
      })
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async function js(expression) {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  await command('Page.enable')
  await command('Emulation.setDeviceMetricsOverride', { width: 1180, height: 800, deviceScaleFactor: 1, mobile: false })
  if (!executable) await command('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` })
  await until(() => js('!!document.querySelector("main")'), 'main entry')
  await command('Network.enable')
  await command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })

  async function click(label) {
    const clicked = await js(`(() => {
      const button = [...document.querySelectorAll("button")].find(item => item.textContent === ${JSON.stringify(label)} && !item.disabled)
      if (!button) return false
      button.click()
      return true
    })()`)
    assert.equal(clicked, true, label)
    await until(()=>js(`!document.querySelector('[aria-label="关闭窗口行为"]')?.disabled`),'settings settled')
  }
  async function importFile(file, name) {
    const { root } = await command('DOM.getDocument')
    const { nodeId } = await command('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' })
    await command('DOM.setFileInputFiles', { nodeId, files: [resolve(file)] })
    await until(() => js(`document.querySelector(".meta b")?.textContent === ${JSON.stringify(name)}`), name)
    await until(() => js('!!document.querySelector(".file-result button:not(:disabled)")'), 'encoded image')
  }
  async function canvasData() {
    return js('document.querySelector(".result-stage canvas").toDataURL().split(",")[1]')
  }
  async function inputValue(selector, value) {
    await js(`(() => {
      const input = document.querySelector(${JSON.stringify(selector)})
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(String(value))})
      input.dispatchEvent(new Event("input", { bubbles: true }))
      input.dispatchEvent(new Event("change", { bubbles: true }))
    })()`)
  }



  await command('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:0,uploadThroughput:0})
  assert.ok(await js(`Array.from(document.querySelectorAll('.showcase-tabs button')).some(b=>b.textContent==='创意工坊展柜')`))
  assert.equal(await js(`document.body.innerText.includes('Workshop Showcase')`),false)
  await click('设置')
  assert.equal(await js(`document.querySelector('[aria-label="关闭窗口行为"]').value`), 'minimize')
  await js(`(()=>{const select=document.querySelector('[aria-label="关闭窗口行为"]');select.value='exit';select.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await until(()=>js(`JSON.parse(localStorage.getItem('steam-artwork-settings')).closeAction==='exit' && !document.querySelector('[aria-label="关闭窗口行为"]').disabled`),'close action saved')
  await command('Page.reload');await until(()=>js('!!document.querySelector("main")'),'close action reload')
  await click('设置')
  assert.equal(await js(`document.querySelector('[aria-label="关闭窗口行为"]').value`),'exit')
  await js(`(()=>{const select=document.querySelector('[aria-label="关闭窗口行为"]');select.value='minimize';select.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await until(()=>js(`JSON.parse(localStorage.getItem('steam-artwork-settings')).closeAction==='minimize' && !document.querySelector('[aria-label="关闭窗口行为"]').disabled`),'close action reset')
  await click('明亮模式')
  await until(()=>js('document.documentElement.dataset.theme==="light"'),'light theme applied')
  assert.equal(await js('document.documentElement.dataset.theme'),'light')
  assert.equal(await js('getComputedStyle(document.documentElement).backgroundColor'),'rgb(243, 246, 250)')
  const downloads=resolve(scratch,'默认下载');await mkdir(downloads)
  if(executable) {
    await js(`(()=>{const nativeFetch=window.fetch;window.fetch=(url,options)=>String(url).endsWith('/choose_download_directory') ? Promise.resolve(new Response(${JSON.stringify(JSON.stringify(downloads))},{headers:{'Tauri-Response':'ok','content-type':'application/json'}})) : nativeFetch(url,options)})()`)
  } else {
    await js(`window.isTauri=true;window.__TAURI_INTERNALS__={invoke:async command=>command==='choose_download_directory'?${JSON.stringify(downloads)}:true}`)
  }
  if(!executable){await click('夜间模式');await click('明亮模式')}
  await click('选择文件夹')
  await until(()=>js(`document.querySelector('[aria-label="默认下载位置"]').value===${JSON.stringify(downloads)}`),'folder selection persisted')
  await command('Page.reload')
  await until(()=>js('!!document.querySelector("main")'),'reload')
  assert.equal(await js('document.documentElement.dataset.theme'),'light')
  await click('设置')
  assert.equal(await js(`document.querySelector('[aria-label="默认下载位置"]').value`),downloads)
  await writeFile(resolve(artifacts,'settings-light.png'),Buffer.from((await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'))
  await click('夜间模式')
  await until(()=>js('document.documentElement.dataset.theme==="dark"'),'dark theme applied')
  assert.equal(await js('getComputedStyle(document.documentElement).backgroundColor'),'rgb(17, 24, 33)')
  await writeFile(resolve(artifacts,'settings-dark.png'),Buffer.from((await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'))
  if(executable) {
    const encoder=gifenc.GIFEncoder();encoder.writeFrame(new Uint8Array(8*8),8,8,{palette:[[0,0,0],[255,255,255]],delay:100});encoder.finish()
    const gif=resolve(scratch,'sample.gif');await writeFile(gif,encoder.bytes())
    await click('GIF HEX 修复')
    const {root}=await command('DOM.getDocument');const {nodeId}=await command('DOM.querySelector',{nodeId:root.nodeId,selector:'[aria-label="GIF HEX 文件选择"]'})
    await command('DOM.setFileInputFiles',{nodeId,files:[gif]})
    await until(()=>js(`document.querySelector('.hex-row > span')?.textContent==='成功' && !document.querySelector('.hex-page button').disabled`),'HEX ready')
    await click('ZIP 导出成功文件（1）')
    await until(async()=> (await readdir(downloads)).includes('Steam_GIF_Compatibility.zip'),'ZIP saved to chosen folder')
    await until(()=>js(`!document.querySelector('.hex-actions button').disabled`),'save completed')
    await click('ZIP 导出成功文件（1）')
    await until(async()=> (await readdir(downloads)).includes('Steam_GIF_Compatibility (1).zip'),'duplicate filename numbered')
    const one=await readFile(resolve(downloads,'Steam_GIF_Compatibility.zip')),two=await readFile(resolve(downloads,'Steam_GIF_Compatibility (1).zip'))
    assert.deepEqual(unzipSync(one),unzipSync(two))
    await until(()=>js(`!document.querySelector('.hex-actions button').disabled`),'second save completed')
    await click('保存单个 GIF')
    await until(async()=> (await readdir(downloads)).includes('sample_steam.gif'),'single GIF saved to chosen folder')
    const saved=await readFile(resolve(downloads,'sample_steam.gif'));assert.equal(saved.at(-1),0x21)
    assert.deepEqual(saved.subarray(0,-1),Buffer.from(encoder.bytes()).subarray(0,-1))
  }
  await click('设置');await click('恢复每次询问')
  assert.equal(await js(`document.querySelector('[aria-label="默认下载位置"]').value`),'')
  await command('Page.reload');await until(()=>js('!!document.querySelector("main")'),'reload after reset')
  await click('设置');assert.equal(await js(`document.querySelector('[aria-label="默认下载位置"]').value`),'')
  console.log(executable?'Desktop settings persist; ZIP/GIF saved to selected Unicode folder, duplicate files numbered and reset passed.':'Theme colors, saved settings across reload, folder selection/reset and Chinese showcase label passed.')
} finally {
  socket?.close();target.kill();server.close()
}
