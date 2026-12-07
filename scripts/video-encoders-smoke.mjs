import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { parseGIF } from 'gifuct-js'
import { unzipSync } from 'fflate'
import gifenc from 'gifenc'
if (!process.env.ARTWORK_EXE) throw new Error('Set ARTWORK_EXE to the Windows build.')
const scratch = await mkdtemp(resolve('.toolchain/video-encoders-test-'))
const artifacts = resolve('.toolchain/video-encoder-results')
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
    if (process.env.ARTWORK_TRACE_IPC && result.method === 'Runtime.consoleAPICalled') console.log('WebView:', result.params.args.map(a => a.value ?? a.description).join(' '))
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
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).catch(error => { throw new Error(error.message + ': ' + expression.slice(0, 160)) })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  await command('Runtime.enable')
  await command('Page.enable')
  await command('Emulation.setDeviceMetricsOverride', { width: 1180, height: 800, deviceScaleFactor: 1, mobile: false })
  if (!executable) await command('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` })
  await until(() => js('!!document.querySelector("main")'), 'main entry')
  await command('Network.enable')
  // Keep local ipc.localhost transport available for binary RGBA submissions.
  // No network video URLs are used; inputs are local Blob URLs.


  await js(`(() => {
    const nativeFetch = window.fetch
    window.fetch = async (...args) => {
      const trace = !String(args[0]).endsWith('/gifski_frame') || args[1]?.headers?.get('x-gifski-offset') === '0'
      if (trace) console.debug('IPC request', String(args[0]), args[1]?.headers?.get('x-gifski-index'))
      const result = await nativeFetch(...args)
      if (trace) console.debug('IPC response', String(args[0]), result.status)
      return result
    }
    window.Blob = new Proxy(window.Blob, { construct(target, args) {
      const blob = Reflect.construct(target, args)
      if (args[1]?.type === 'image/gif') window.encodedGIF = blob
      if (args[1]?.type === 'application/zip') window.encodedZIP = blob
      return blob
    } })
  })()`)
  async function encodedBytes() {
    return js(`new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.onerror = reject
      reader.readAsDataURL(window.encodedGIF)
    })`)
  }
  const results = []
  for (const extension of ['mp4', 'webm']) {
    console.log('Importing', extension)
    const { root } = await command('DOM.getDocument')
    const { nodeId } = await command('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' })
    await command('DOM.setFileInputFiles', { nodeId, files: [resolve(`.toolchain/sample.${extension}`)] })
    await until(() => js(`document.querySelector('.meta b')?.textContent === 'sample.${extension}' && !!document.querySelector('[aria-label="视频 GIF 编码方式"]')`), 'video import')
    assert.equal(await js(`document.querySelector('[aria-label="视频 GIF 编码方式"]').value`), 'gifski')
    await js(`(() => {
      const input = document.querySelector('[aria-label="视频 GIF 帧率"]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'10')
      input.dispatchEvent(new Event('input',{bubbles:true}))
    })()`)
    const expectedHeight = await js('document.querySelector(".result-stage canvas").height')
    for (const encoder of ['original','gifski']) {
      console.log('Encoding', extension, encoder)
      await js(`(() => {
        const select = document.querySelector('[aria-label="视频 GIF 编码方式"]')
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,${JSON.stringify(encoder)})
        select.dispatchEvent(new Event('change',{bubbles:true}))
      })()`)
      await until(() => js(`document.querySelector('[aria-label="视频 GIF 编码方式"]').value === '${encoder}'`), 'encoder choice')
      await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='生成精选动图').click()`)
      await until(() => js('!!document.querySelector(".file-result button:not(:disabled)")'), 'video encode')
      console.log('Encoded', extension, encoder)
      const notice = await js('document.querySelector(".file-result").innerText')
      if (encoder === 'gifski') assert.match(notice, /未限制至 5 MB/)
      console.log('Reading GIF', extension, encoder)
      const encoded = await encodedBytes()
      const buffer = Buffer.from(encoded, 'base64')
      const gif = parseGIF(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength))
      const frames = gif.frames.filter(frame => 'image' in frame)
      assert.equal(gif.lsd.width, 630)
      assert.equal(gif.lsd.height, expectedHeight)
      assert.ok(frames.length > 1)
      const durationCs = frames.reduce((sum, frame) => sum + (frame.gce?.delay ?? 0), 0)
      await writeFile(resolve(artifacts, `${extension}-${encoder}.gif`), buffer)
      results.push({ input: extension, encoder, width: gif.lsd.width, height: gif.lsd.height, frames: frames.length, durationCs, bytes: buffer.length })
      await until(() => js(`!document.querySelector('[aria-label="视频 GIF 编码方式"]').matches(':disabled')`), 'save completed')
    }
  }
  for (const extension of ['mp4','webm']) {
    const pair = results.filter(result => result.input === extension)
    assert.equal(pair[0].durationCs, pair[1].durationCs)
  }
  // Feed a generated GIF through the existing native crop exporter.
  const file = resolve(artifacts, 'mp4-gifski.gif')
  const { root } = await command('DOM.getDocument')
  const { nodeId } = await command('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' })
  await command('DOM.setFileInputFiles', { nodeId, files: [file] })
  await until(() => js('document.querySelector(".meta b")?.textContent === "mp4-gifski.gif"'), 'GIF import')
  assert.equal(await js(`document.querySelector('[aria-label="视频 GIF 编码方式"]') === null`), true)
  await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='生成原生画质 GIF').click()`)
  await until(() => js('!!document.querySelector(".file-result button:not(:disabled)")'), 'native GIF crop')
  assert.match(await js('document.querySelector(".file-result").innerText'), /不限制文件大小/)
  const cropped = await encodedBytes()
  const bytes = Buffer.from(cropped, 'base64')
  const parsed = parseGIF(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  const originalGif = await readFile(file)
  const originalParsed = parseGIF(originalGif.buffer.slice(originalGif.byteOffset, originalGif.byteOffset + originalGif.byteLength))
  const timeline = gif => gif.frames.filter(f => 'image' in f).map(f => f.gce?.delay ?? 0)
  assert.deepEqual(timeline(parsed), timeline(originalParsed))
  // The same real Tauri IPC path now handles five Workshop files.
  await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='创意工坊展柜').click()`)
  await until(()=>js('!!document.querySelector(".workshop-editor")'),'Workshop entry')
  await js(`(()=>{const original=window.fetch;window.fetch=async(url,options)=>{
    if(String(url).endsWith('/save_output'))return new Response('true',{status:200,headers:{'Tauri-Response':'ok','content-type':'application/json'}});
    return original(url,options);
  }})()`)
  async function selectWorkshop(selector,value) {
    await js(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('change',{bubbles:true}));})()`)
  }
  async function numberWorkshop(selector,value) {
    await js(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(String(value))});input.dispatchEvent(new Event('input',{bubbles:true}));})()`)
  }
  async function workshopZip() {
    await js('window.workshopZipBytes=undefined;window.encodedZIP=undefined')
    await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='ZIP 打包五张图片').click()`)
    const encoded=await until(()=>js(`window.encodedZIP ? new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(window.encodedZIP);}) : null`),'Workshop ZIP')
    return Object.entries(unzipSync(Buffer.from(encoded,'base64'))).map(([name,bytes])=>({name,bytes,gif:parseGIF(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))}))
  }
  async function importWorkshop(file,name) {
    const {root}=await command('DOM.getDocument');const {nodeId}=await command('DOM.querySelector',{nodeId:root.nodeId,selector:'input[type=file]'})
    await command('DOM.setFileInputFiles',{nodeId,files:[file]})
    await until(()=>js(`document.querySelector('.workshop-editor .meta b')?.textContent===${JSON.stringify(name)}`),'Workshop '+name)
  }
  const workshopResults=[]
  for(const extension of ['mp4','webm']) {
    await importWorkshop(resolve(`.toolchain/sample.${extension}`),`sample.${extension}`)
    await numberWorkshop('[aria-label="Workshop 视频起点"]',.2)
    await numberWorkshop('[aria-label="Workshop 视频终点"]',.8)
    await numberWorkshop('[aria-label="Workshop 视频帧率"]',10)
    for(const encoder of ['original','gifski']) {
      await selectWorkshop('[aria-label="Workshop GIF 编码器"]',encoder)
      await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='生成五张 GIF').click()`)
      await until(()=>js('document.querySelectorAll(".workshop-editor .file-result").length===5 && !document.querySelector(".workshop-editor select").disabled'),'five Workshop '+extension+' '+encoder)
      const output=await workshopZip()
      assert.equal(output.length,5)
      for(const [i,file] of output.entries()) {
        assert.equal(file.name,`Workshop_0${i+1}.gif`);assert.equal(file.bytes.at(-1),0x21)
        assert.deepEqual([file.gif.lsd.width,file.gif.lsd.height],[158,450])
        assert.deepEqual(timeline(file.gif),timeline(output[0].gif))
        assert.equal(timeline(file.gif).reduce((a,b)=>a+b,0),60)
      }
      workshopResults.push({input:extension,encoder,files:5,timeline:timeline(output[0].gif),bytes:output.map(file=>file.bytes.length)})
    }
  }
  const encoder=gifenc.GIFEncoder()
  for(const [i,delay] of [70,130,40].entries()) encoder.writeFrame(new Uint8Array(800*450).fill(i+1),800,450,{palette:[[0,0,0],[255,0,0],[0,255,0],[0,0,255]],delay,repeat:3})
  encoder.finish();const variableGif=resolve(scratch,'variable.gif');await writeFile(variableGif,encoder.bytes())
  await importWorkshop(variableGif,'variable.gif')
  await selectWorkshop('[aria-label="Workshop 导出方式"]','quality')
  await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='生成五张 GIF').click()`)
  await until(()=>js('document.querySelectorAll(".workshop-editor .file-result").length===5 && !document.querySelector(".workshop-editor select").disabled'),'Workshop gifski GIF')
  for(const file of await workshopZip()) {
    assert.equal(file.bytes.at(-1),0x21)
    assert.deepEqual(timeline(file.gif),[7,13,4])
    const loop=file.gif.frames.find(f=>'application' in f);assert.equal(loop.application.blocks[1],3)
  }
  const workshopScreenshot=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
  await writeFile(resolve(artifacts,'workshop-editor.png'),Buffer.from(workshopScreenshot.data,'base64'))
  console.log(JSON.stringify({ results, nativeGifTimelinePreserved: true, workshopResults, workshopVariableGif: true }, null, 2))
} finally {
  socket?.close()
  target.kill()
  server.close()
}
