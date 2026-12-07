import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import gifenc from 'gifenc'
const { GIFEncoder } = gifenc
import { parseGIF, decompressFrames } from 'gifuct-js'
import { unzipSync } from 'fflate'
import { automaticCrop, backgroundLayout, constrainCrop, cropRectangle } from '../src/templates.ts'

// Independent, fixed coordinates taken from the pinned Steam.Design reference.
const landscape = { width: 1920, height: 1080, format: 'PNG' }
assert.deepEqual(cropRectangle(landscape, automaticCrop(landscape)), { x: 495, y: 256, width: 630, height: 824 })
const large = { width: 3840, height: 2160, format: 'PNG' }
assert.deepEqual(cropRectangle(large, automaticCrop(large)), { x: 990, y: 512, width: 1260, height: 1648 })
assert.equal(backgroundLayout(landscape, 1280).scale, 2 / 3)
assert.equal(backgroundLayout({ ...landscape, format: 'MP4' }, 1280).scale, 1)
assert.equal(automaticCrop({ ...landscape, height: 4000 }).height, 2000)
const zoomed = constrainCrop(landscape, { ...automaticCrop(landscape), zoom: 2, x: -5000, y: 5000 })
const bounded = cropRectangle(landscape, zoomed)
assert.equal(bounded.x, 0)
assert.equal(bounded.y + bounded.height, 1080)
assert.throws(() => automaticCrop({ ...landscape, height: 100 }))

const scratch = await mkdtemp(resolve('.toolchain/fit-test-'))
const artifacts = resolve('.toolchain/fit-results')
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

  const portraitFixture = process.env.ARTWORK_FIT_INPUT
  assert.ok(portraitFixture, 'Set ARTWORK_FIT_INPUT to a 1810 x 2560 portrait fixture')
  await importFile(portraitFixture, basename(portraitFixture))
  await click('艺术作品展柜');await click('一键适配整图')
  await until(()=>js(`document.querySelector('[aria-label="艺术展柜大图预览"]').height===870&&document.querySelectorAll('.artwork-editor .file-result').length===2`),'fit portrait')
  assert.deepEqual(await js(`Array.from(document.querySelectorAll('.artwork-pair canvas')).map(c=>[c.width,c.height])`),[[506,870],[100,870]])
  assert.ok(await js(`Number(document.querySelector('[aria-label="艺术展柜缩放"]').value)<1`))
  await inputValue('[aria-label="艺术展柜缩放"]',.1)
  assert.equal(await js(`document.querySelector('[aria-label="艺术展柜缩放"]').value`),'0.1')
  await click('一键适配整图');await until(()=>js(`!!document.querySelector('.artwork-editor .file-result button:not(:disabled)')`),'PNG pair ready')
  await js(`(()=>{const original=URL.createObjectURL;URL.createObjectURL=blob=>{window.savedFit=blob;return original(blob)}})()`)
  await click('ZIP 打包两张图片')
  const encoded=await until(()=>js(`window.savedFit?new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(window.savedFit)}):null`),'fit ZIP')
  const entries=unzipSync(Buffer.from(encoded,'base64'));assert.equal(Object.keys(entries).length,2)
  for(const [name,bytes]of Object.entries(entries)){const b=Buffer.from(bytes);assert.equal(b.readUInt32BE(16),name.includes('main')?506:100);assert.equal(b.readUInt32BE(20),870)}
  await writeFile(resolve(artifacts,'portrait-fit.png'),Buffer.from((await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'))
  console.log('Real portrait fits 506/100 x 870; zoom below 100%, shared height and PNG ZIP verified.')
}finally{socket?.close();target.kill();server.close()}
