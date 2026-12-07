import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import gifenc from 'gifenc'
import { unzipSync } from 'fflate'
import { patchGifTrailer, hexOutputName } from '../src/gif-hex.ts'
import { displaySteamLinks, downloadError } from '../src/steam-links.ts'
const encoder=gifenc.GIFEncoder()
for(const delay of [70,130])encoder.writeFrame(new Uint8Array(8*8).fill(1),8,8,{palette:[[0,0,0],[20,100,200]],repeat:3,delay})
encoder.finish()
const original=new Uint8Array(encoder.bytes()), snapshot=original.slice(), patched=patchGifTrailer(original)
assert.deepEqual(original,snapshot)
assert.equal(patched.length,original.length)
assert.equal(patched.at(-1),0x21)
assert.deepEqual(patched.subarray(0,-1),original.subarray(0,-1))
assert.equal(patchGifTrailer(patched),undefined)
assert.throws(()=>patchGifTrailer(new Uint8Array([0x3b])))
const used=new Set();assert.equal(hexOutputName('same.gif',used),'same_steam.gif');assert.equal(hexOutputName('SAME.GIF',used),'SAME_steam_2.gif')
const root='/community_assets/images/items/1/'+ 'a'.repeat(40)
const assets=['image','mp4','webm'].flatMap(kind=>['shared.akamai.steamstatic.com','shared.fastly.steamstatic.com','shared.steamstatic.com'].map(host=>({kind,url:'https://'+host+root+'.'+(kind==='image'?'jpg':kind)})))
assert.equal(displaySteamLinks(assets).length,3)
assert.ok(displaySteamLinks(assets).every(link=>link.url.startsWith('https://shared.steamstatic.com/')))
assert.equal(downloadError('连接超时\n目标链接：https://shared.steamstatic.com/a.mp4\n尝试详情：\nhttps://shared.akamai.steamstatic.com/a.mp4\n连接超时'),'连接超时')
const scratch = await mkdtemp(resolve('.toolchain/hex-links-test-'))
const artifacts = resolve('.toolchain/hex-links-results')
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


  // Capture the shared save boundary without touching the user's files.
  await js(`(()=>{
    window.savedHexBlob=undefined;const Original=window.Blob;
    window.Blob=new Proxy(Original,{construct(target,args){const blob=Reflect.construct(target,args);if(args[1]?.type==='application/zip'||args[1]?.type==='image/gif')window.savedHexBlob=blob;return blob}});
    const nativeURL=URL.createObjectURL;URL.createObjectURL=blob=>{window.savedHexBlob=blob;return nativeURL(blob)};
  })()`)
  if(executable)await js(`(()=>{const original=window.fetch;window.fetch=async(url,options)=>{
    if(String(url).endsWith('/save_output')){window.savedHexBlob=new Blob([options.body]);return new Response('true',{headers:{'Tauri-Response':'ok','content-type':'application/json'}})}return original(url,options)
  }})()`)
  await click('GIF HEX 修复')
  assert.equal(await js(`document.querySelector('.hex-page').getBoundingClientRect().height>0`),true)
  assert.equal(await js(`document.querySelector('[aria-label="Steam 背景链接"]').getClientRects().length`),0)
  await mkdir(resolve(scratch,'a'));await mkdir(resolve(scratch,'b'))
  const first=resolve(scratch,'a/same.gif'), second=resolve(scratch,'b/SAME.GIF'), skipped=resolve(scratch,'already-steam.gif'), bad=resolve(scratch,'bad.gif')
  await writeFile(first,original);await writeFile(second,original);await writeFile(skipped,patched);await writeFile(bad,Buffer.from('not a GIF'))
  const {root:doc}=await command('DOM.getDocument');const {nodeId}=await command('DOM.querySelector',{nodeId:doc.nodeId,selector:'[aria-label="GIF HEX 文件选择"]'})
  await command('DOM.setFileInputFiles',{nodeId,files:[first,second,skipped,bad]})
  await until(()=>js(`document.querySelectorAll('.hex-row').length===4 && !document.querySelector('.hex-page button').disabled`),'batch HEX processing')
  assert.deepEqual(await js(`Array.from(document.querySelectorAll('.hex-row > span')).map(span=>span.textContent)`),['成功','成功','跳过','失败'])
  // Drop another same-name GIF, retaining all earlier results.
  await js(`(()=>{const transfer=new DataTransfer();transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(Buffer.from(original).toString('base64'))}),c=>c.charCodeAt(0))],'same.gif',{type:'image/gif'}));document.querySelector('.hex-page').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:transfer}));})()`)
  await until(()=>js(`document.querySelectorAll('.hex-row').length===5 && !document.querySelector('.hex-page button').disabled`),'drag and drop HEX')
  await click('ZIP 导出成功文件（3）')
  const zipBase64=await until(()=>js(`window.savedHexBlob ? new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(window.savedHexBlob)}) : null`),'HEX ZIP')
  const entries=unzipSync(Buffer.from(zipBase64,'base64'))
  assert.deepEqual(Object.keys(entries),['same_steam.gif','SAME_steam_2.gif','same_steam_3.gif'])
  for(const bytes of Object.values(entries))assert.deepEqual(bytes,patched)
  assert.deepEqual(new Uint8Array(await readFile(first)),snapshot)
  await writeFile(resolve(artifacts,'hex-page.png'),Buffer.from((await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'))
  console.log('HEX file selection/drop, success/skip/failure, unique ZIP names and single-byte-only outputs passed.')
  await click('创意工坊展柜')
  if (!executable) {
    const downloadErrorText='原始素材 mp4 下载失败。\n目标链接：'+assets[3].url+'\n尝试详情：\n'+assets[4].url+'\n连接超时'
    await js(`window.isTauri=true;window.__TAURI_INTERNALS__={invoke:async(command)=>{if(command==='resolve_steam')return {name:'Mirrored resources',appid:1,rewardId:2,tiled:false,assets:${JSON.stringify(assets)}};throw ${JSON.stringify(downloadErrorText)}}}`)
    await inputValue('[aria-label="Steam 背景链接"]','https://store.steampowered.com/points/shop/c/backgrounds/reward/2')
    await click('动态背景');await click('导入背景')
    await until(()=>js(`document.querySelectorAll('.source-link input').length===3 && !document.querySelector('.source-link button:last-child').disabled`),'failed mirror downloads')
    assert.deepEqual(await js(`Array.from(document.querySelectorAll('.source-link input')).map(input=>input.value)`),displaySteamLinks(assets).map(link=>link.url))
    assert.equal(await js(`document.querySelectorAll('.download-links').length`),0)
    assert.equal(await js(`document.querySelector('.feedback').innerText.includes('https://') || document.querySelector('.search-result').innerText.includes('https://')`),false,'no URLs repeated in error details')
    // The downloader succeeds via a different CDN; only that final working URL is shown.
    const imageBase64=await js(`(()=>{const c=document.createElement('canvas');c.width=800;c.height=450;return c.toDataURL().split(',')[1]})()`)
    const finalURL='https://shared.akamai.steamstatic.com'+root+'.jpg'
    await js(`window.__TAURI_INTERNALS__.invoke=async(command)=>{
      if(command==='download_steam')return {handle:'image',kind:'png',url:${JSON.stringify(finalURL)}};
      if(command==='take_steam_file')return Uint8Array.from(atob(${JSON.stringify(imageBase64)}),c=>c.charCodeAt(0)).buffer;
    }`)
    await click('静态背景');await click('下载所选静态素材（无需重新查询）')
    await until(()=>js(`document.querySelector('.search-result').innerText.includes('下载成功，已导入')`),'successful alternate CDN')
    assert.equal(await js(`document.querySelectorAll('.source-link input').length`),3)
    assert.equal(await js(`document.querySelector('.source-link input').value`),finalURL)
    console.log('Search shows one URL per type, suppresses mirror URLs in failures and shows the successful download URL.')
  }
} finally {
  socket?.close()
  target.kill()
  server.close()
}
