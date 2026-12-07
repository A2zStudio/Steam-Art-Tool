import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import gifenc from 'gifenc'
import { parseGIF } from 'gifuct-js'
import { unzipSync } from 'fflate'
if(!process.env.ARTWORK_EXE)throw new Error('Set ARTWORK_EXE to the desktop executable')
const scratch = await mkdtemp(resolve('.toolchain/assessment-test-'))
const artifacts = resolve('.toolchain/assessment-results')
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
  for (let i = 0; i < 900; i++) {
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



  await command('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:0,uploadThroughput:0})
  await js(`(()=>{const nativeFetch=window.fetch;window.fetch=async(url,options)=>{
    if(String(url).endsWith('/save_output')){window.compressionZIP=new Blob([options.body]);return new Response('true',{headers:{'Tauri-Response':'ok','content-type':'application/json'}})}
    const response=await nativeFetch(url,options);if(String(url).endsWith('/gifsicle_run')&&response.headers.get('Tauri-Response')==='ok')window.compressionReport=await response.clone().json();return response;
  }})()`)
  const files=[]
  for(let i=0;i<5;i++){
    const palette=Array.from({length:256},(_,n)=>[(n+i)%256,(n*3+i)%256,(n*7+i)%256]);const encoder=gifenc.GIFEncoder();let random=i+1
    for(const delay of [70,0,130,40]){
      const pixels=Uint8Array.from({length:32*32},()=>{random=(Math.imul(random,1664525)+1013904223)>>>0;return random>>>24});encoder.writeFrame(pixels,32,32,{palette,delay,repeat:3});
    }
    encoder.finish();const bytes=new Uint8Array(encoder.bytes());if(i===0)bytes[bytes.length-1]=0x21;
    const path=resolve(scratch,`Workshop_0${i+1}.gif`);await writeFile(path,bytes);files.push(path)
  }
  await click('GIF 压缩')
  async function importGIFs(paths){const {root}=await command('DOM.getDocument');const {nodeId}=await command('DOM.querySelector',{nodeId:root.nodeId,selector:'[aria-label="压缩 GIF 文件选择"]'});await command('DOM.setFileInputFiles',{nodeId,files:paths});await until(()=>js(`document.querySelector('.assessment-panel')?.innerText.includes('推荐：')&&!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='开始压缩').disabled`),'automatic assessment')}
  async function select(selector,value){await js(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('change',{bubbles:true}));})()`)}
  async function compress(count){await js('window.compressionReport=undefined');await click('开始压缩');await until(()=>js(`!!window.compressionReport&&document.querySelectorAll('.compression-files .file-result').length===${count}&&!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='开始压缩').disabled`),'compression finished');return js('window.compressionReport')}
  async function zip(){await js('window.compressionZIP=undefined');await click('ZIP 导出全部');const value=await until(()=>js(`window.compressionZIP?new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(window.compressionZIP)}):null`),'compressed ZIP');return Object.entries(unzipSync(Buffer.from(value,'base64'))).map(([name,bytes])=>({name,bytes,gif:parseGIF(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))}))}
  const timeline=gif=>gif.frames.filter(f=>'image' in f).map(f=>f.gce?.delay??0)
  function inspect(output,count){assert.equal(output.length,count);for(const file of output){assert.deepEqual(timeline(file.gif),[7,0,13,4]);assert.deepEqual([file.gif.lsd.width,file.gif.lsd.height],[32,32]);const loop=file.gif.frames.find(f=>'application' in f);assert.equal(loop.application.blocks[1],3)}}
  await importGIFs(files)
  assert.equal(await js(`document.querySelectorAll('.assessment-trial').length`),1)
  assert.match(await js(`document.querySelector('.assessment-panel').innerText`),/较高压缩潜力/)
  assert.match(await js(`document.querySelector('.assessment-panel').innerText`),/全部为实际测试/)
  await inputValue('[aria-label="GIF 压缩目标"]',.001);await click('重新分析')
  await until(()=>js(`document.querySelectorAll('.assessment-trial').length===6&&!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='开始压缩').disabled`),'six representative tests')
  assert.match(await js(`document.querySelector('.assessment-panel').innerText`),/较低压缩潜力/)
  await js(`document.querySelectorAll('.assessment-trial button')[0].click()`)
  await until(()=>js(`!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='开始压缩').disabled`),'cached preview')
  assert.equal(await js(`Array.from(document.querySelectorAll('[aria-label^="压缩前预览"]')).every((c,i)=>c.toDataURL()===document.querySelectorAll('[aria-label^="压缩后预览"]')[i].toDataURL())`),true)
  inspect(await zip(),5)
  await js(`document.querySelectorAll('.assessment-trial button')[3].click()`)
  await until(()=>js(`!!document.querySelector('[aria-label="Gifsicle Lossy"]')`),'parameters transferred')
  assert.equal(await js(`document.querySelector('[aria-label="Gifsicle Lossy"]').value`),'5')
  await inputValue('[aria-label="GIF 压缩目标"]',4.8);const formal=await compress(5);assert.ok(formal.files.every(file=>file.params.lossy===5));inspect(await zip(),5)
  await writeFile(resolve(artifacts,'assessment.png'),Buffer.from((await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'))
  console.log('Automatic lossless assessment, six-test bound, low/high grades, cached preview, parameter handoff, five GIF timelines/loops and ZIP passed.')
} finally {socket?.close();target.kill();server.close()}
