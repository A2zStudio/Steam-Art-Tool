import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import gifenc from 'gifenc'
import { unzipSync } from 'fflate'
import { parseGIF, decompressFrames } from 'gifuct-js'
const scratch = await mkdtemp(resolve('.toolchain/text-panel-test-'))
const artifacts = resolve('.toolchain/music-text-results')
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
  for (let i = 0; i < 100; i++) {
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


  async function setValue(label,value,textarea=false){await js(`(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(${textarea?'HTMLTextAreaElement':'HTMLInputElement'}.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`)}
  async function toggle(field){await js(`document.querySelector('[data-decoration-field="${field}"] .decoration-toggle').click()`)}
  async function choose(field,style){await js(`document.querySelector('[data-decoration-field="${field}"] [data-letter-style="${style}"]').click()`)}
  async function caret(start,end){await js(`(()=>{const e=document.querySelector('[aria-label="音乐作品名"]');e.focus();e.setSelectionRange(${start},${end});document.dispatchEvent(new Event('selectionchange'));e.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowRight',bubbles:true}))})()`)}
  await js(`[...document.querySelectorAll('.showcase-tabs button')].find(b=>b.textContent==='音乐展柜').click()`)
  await setValue('音乐作品名','Music中文');await setValue('音乐创作者','Artist')
  console.log('Opening title panel');await toggle('title')
  assert.equal(await js(`document.querySelectorAll('[data-decoration-field="title"] [data-letter-style]').length`),30)
  await choose('title','bold')
  assert.equal(await js(`document.querySelector('[aria-label="生成的指南标题"]').value`),'𝐌𝐮𝐬𝐢𝐜中文')
  console.log('Opening creator panel');await toggle('creator');await choose('creator','mono')
  assert.ok(await js(`document.querySelector('[aria-label="生成的指南描述"]').value.includes('𝙰𝚛𝚝𝚒𝚜𝚝')`))
  assert.equal(await js(`document.querySelector('[aria-label="生成的指南标题"]').value`),'𝐌𝐮𝐬𝐢𝐜中文')
  await js(`document.querySelector('[data-decoration-field="title"] .decoration-tabs button:nth-child(2)').click()`)
  assert.equal(await js(`document.querySelectorAll('[data-decoration-field="title"] [data-symbol]').length`),50)
  await js(`[...document.querySelectorAll('[data-decoration-field="title"] .decoration-categories button')].find(b=>b.textContent==='爱心').click()`)
  assert.equal(await js(`document.querySelectorAll('[data-decoration-field="title"] [data-symbol]').length`),10)
  console.log('Testing caret insertion');await caret(2,2)
  await js(`document.querySelector('[data-decoration-field="title"] [data-symbol="♡"]').click()`)
  console.log('Inserted value:',await js(`document.querySelector('[aria-label="音乐作品名"]').value`));await until(()=>js(`document.querySelector('[aria-label="音乐作品名"]').value==='Mu♡sic中文'`),'insert heart at caret')
  assert.equal(await js(`document.querySelector('.music-player strong').textContent`),'𝐌𝐮♡𝐬𝐢𝐜中文')
  await setValue('音乐作品名','Music');await caret(1,4)
  await js(`[...document.querySelectorAll('[data-decoration-field="title"] .decoration-categories button')].find(b=>b.textContent==='装饰').click()`)
  await js(`document.querySelector('[data-decoration-field="title"] [data-symbol="「」"]').click()`)
  await until(()=>js(`document.querySelector('[aria-label="音乐作品名"]').value==='M「usi」c'`),'wrap selected text')
  const custom='手动描述\n请保持原样'
  await setValue('生成的指南描述',custom,true)
  await choose('creator','heart')
  assert.equal(await js(`document.querySelector('[aria-label="生成的指南描述"]').value`),custom)
  assert.equal(await js(`document.querySelector('[data-decoration-field="creator"] .decoration-live').textContent`),'♡ Artist ♡')
  await js(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedText=text}}})`)
  await js(`[...document.querySelectorAll('.music-page button')].find(b=>b.textContent==='复制描述').click()`)
  await until(()=>js('window.copiedText!==undefined'),'copy custom description')
  assert.equal(await js('window.copiedText'),custom)
  await js(`[...document.querySelectorAll('.music-page button')].find(b=>b.textContent==='复制标题').click()`)
  await until(()=>js(`window.copiedText===document.querySelector('[aria-label="生成的指南标题"]').value`),'copy styled title')
  await js(`document.querySelector('[data-decoration-field="title"] .decoration-tabs button:first-child').click()`)
  await toggle('creator')
  const shot=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(resolve(artifacts,'text-panel.png'),Buffer.from(shot.data,'base64'))
  console.log('30 style choices, 50 categorized symbols, independent field styling, caret insertion, selection wrapping, live preview and copied text verified.')
} finally { socket?.close();target.kill();server.close() }
