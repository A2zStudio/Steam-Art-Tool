import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import gifenc from 'gifenc'
import { unzipSync } from 'fflate'
import { parseGIF, decompressFrames } from 'gifuct-js'
const scratch = await mkdtemp(resolve('.toolchain/music-test-'))
const artifacts = resolve('.toolchain/music-results')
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
  for (let i = 0; i < 1500; i++) {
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

  async function click(label) {
    assert.equal(await js(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(label)}&&!b.disabled);if(!b)return false;b.click();return true})()`),true,label)
  }
  async function inputValue(label,value,select=false) {
    if(label==='音乐艺术字'){
      await js(`(()=>{const field=document.querySelector('[data-decoration-field="title"]');if(!field.querySelector('.decoration-panel'))field.querySelector('.decoration-toggle').click()})()`)
      await until(()=>js(`!!document.querySelector('[data-decoration-field="title"] [data-letter-style="${value}"]')`),'font style panel')
      await js(`document.querySelector('[data-decoration-field="title"] [data-letter-style="${value}"]').click()`)
      await js(`document.querySelector('[data-decoration-field="title"] .decoration-toggle').click()`)
      return
    }

    await js(`(()=>{const e=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(${select?'HTMLSelectElement':'HTMLInputElement'}.prototype,'value').set.call(e,${JSON.stringify(String(value))});e.dispatchEvent(new Event('${select?'change':'input'}',{bubbles:true}))})()`)
  }
  await click('音乐展柜')
  assert.ok(await js(`document.querySelector('.music-page').getBoundingClientRect().height>100`))
  await inputValue('音乐作品名','Music 中文')
  await inputValue('音乐艺术字','bold',true)
  assert.equal(await js(`document.querySelector('[aria-label="生成的指南标题"]').value`),'𝐌𝐮𝐬𝐢𝐜 中文')
  await inputValue('音乐总时长','bad')
  assert.ok(await js(`document.querySelector('[aria-label="生成的指南描述"]').value.includes('时间请填写')`))
  await inputValue('音乐总时长','3:56')
  const fixture=await js(`(()=>{const c=document.createElement('canvas');c.width=420;c.height=320;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,420,320);g.addColorStop(0,'#ee9040');g.addColorStop(1,'#397aef');x.fillStyle=g;x.fillRect(0,0,420,320);x.fillStyle='#fff';x.fillRect(40,40,80,130);x.fillStyle='#222';x.fillRect(260,180,130,60);return c.toDataURL().split(',')[1]})()`)
  const cover=resolve(scratch,'synthetic-cover.png');await writeFile(cover,Buffer.from(fixture,'base64'))
  const {root}=await command('DOM.getDocument');const {nodeId}=await command('DOM.querySelector',{nodeId:root.nodeId,selector:'.music-page input[type=file]'})
  await command('DOM.setFileInputFiles',{nodeId,files:[cover]})
  await until(()=>js(`document.querySelector('.music-page .controls p')?.textContent.includes('synthetic-cover.png')`),'cover import')
  await inputValue('音乐封面尺寸',195,true);await inputValue('音乐旋转周期',2);await inputValue('音乐帧率',10)
  await js(`(()=>{for(const label of ['黑胶盘面','固定唱针']){const e=[...document.querySelectorAll('.music-page label.check')].find(e=>e.textContent===label);e.querySelector('input').click()}})()`)
  await js(`(()=>{window.musicBlobs=new Map();const create=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{const url=create(blob);window.musicBlobs.set(url,blob);return url}})()`)

  await inputValue('黑胶封面占比',.85)
  assert.equal(await js(`document.querySelector('[aria-label="黑胶封面占比"]').value`),'0.85')
  await inputValue('黑胶封面占比',.25)
  assert.equal(await js(`document.querySelector('[aria-label="黑胶封面占比"]').value`),'0.25')
  await inputValue('黑胶封面占比',.55)
  await js(`(()=>{const e=document.querySelector('[aria-label="生成的指南描述"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,${JSON.stringify('我的手动描述\n保留这一行')});e.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await inputValue('音乐创作者','changed artist');await inputValue('音乐艺术字','plain',true)
  assert.equal(await js(`document.querySelector('[aria-label="生成的指南描述"]').value`),'我的手动描述\n保留这一行')
  assert.equal(await js(`document.querySelector('.music-player pre').textContent`),'我的手动描述\n保留这一行')
  await click('恢复自动生成')
  assert.ok(await js(`document.querySelector('[aria-label="生成的指南描述"]').value.includes('changed artist')`))
  assert.equal(await js(`document.querySelector('[aria-label="音乐帧率"]').max`),'45')
  const results=[]
  await inputValue('音乐帧率',45)
  for(const encoder of (executable?['original','gifski']:['original'])){
    await inputValue('音乐GIF编码器',encoder,true)
    await click('生成旋转 GIF')
    await until(()=>js(`!!document.querySelector('.music-export-preview')&&!document.querySelector('.music-page progress')`),'render '+encoder)
    assert.ok(await js(`document.querySelector('.music-page .file-result small').textContent==='低于 2 MB'`))
    const data=await js(`new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(window.musicBlobs.get(document.querySelector('.music-export-preview').src))})`)
    const bytes=Buffer.from(data,'base64');const gif=parseGIF(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));const frames=decompressFrames(gif,true)
    assert.equal(gif.lsd.width,195);assert.equal(gif.lsd.height,195);assert.equal(bytes.at(-1),0x3b);assert.ok(bytes.length<2_000_000)
    assert.equal(frames.reduce((n,f)=>n+f.delay,0),2000);assert.equal(frames.length,90);assert.ok(frames.every(f=>f.delay>=20))
    assert.equal(gif.frames.find(f=>'application'in f)?.application.blocks[1],0)
    assert.notDeepEqual(frames[0].patch,frames[Math.floor(frames.length/2)].patch)
    await writeFile(resolve(artifacts,`music-${encoder}.gif`),bytes)
    results.push({encoder,bytes:bytes.length,frames:frames.length,durationMs:frames.reduce((n,f)=>n+f.delay,0)})
  }
  const armPreview=await js(`document.querySelector('.music-cover canvas').toDataURL().split(',')[1]`);await writeFile(resolve(artifacts,'music-tonearm.png'),Buffer.from(armPreview,'base64'))
  await inputValue('音乐旋转周期',8)
  await click('生成旋转 GIF')
  await until(()=>js(`!![...document.querySelectorAll('.music-page button')].find(b=>b.textContent==='取消任务')`),'cancel available')
  await click('取消任务')
  await until(()=>js(`document.querySelector('.music-page [role=status]')?.textContent==='任务已取消。'&&!document.querySelector('.music-page progress')`),'cancel cleaned up')
  await inputValue('音乐旋转周期',2)
  assert.ok(await js(`!!document.querySelector('.music-export-preview')`),'previous successful output preserved')
  await inputValue('音乐GIF编码器','original',true)
  await click('生成旋转 GIF')
  await until(()=>js(`!!document.querySelector('.music-export-preview')&&!document.querySelector('.music-page progress')`),'restart after cancellation')

  console.log('Small encoder cases passed:',JSON.stringify(results)); console.log('Generating default 320px/4s/12fps cover...');
  await click('恢复默认')
  assert.equal(await js(`document.querySelector('[aria-label="音乐旋转周期"]').value`),'4');assert.equal(await js(`document.querySelector('[aria-label="音乐帧率"]').value`),'12')
  await inputValue('音乐GIF编码器',executable?'gifski':'original',true)
  await click('生成旋转 GIF')
  await until(()=>js(`!!document.querySelector('.music-export-preview')&&!document.querySelector('.music-page progress')`),'default cover rendering').catch(async error=>{console.log(await js(`document.querySelector('.music-page').innerText`));throw error})
  assert.equal(await js(`document.querySelector('.music-page .file-result small').textContent`),'低于 2 MB')
  const defaultData=await js(`new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(window.musicBlobs.get(document.querySelector('.music-export-preview').src))})`)
  const defaultBytes=Buffer.from(defaultData,'base64'), defaultGif=parseGIF(defaultBytes.buffer.slice(defaultBytes.byteOffset,defaultBytes.byteOffset+defaultBytes.byteLength)), defaultFrames=decompressFrames(defaultGif,true)
  assert.equal(defaultGif.lsd.width,320);assert.equal(defaultFrames.reduce((n,f)=>n+f.delay,0),4000);assert.ok(defaultBytes.length<2_000_000)
  assert.ok(defaultFrames[0].patch.some((v,i)=>i%4===3&&v===0),'transparent pixels retained')
  await writeFile(resolve(artifacts,'music-default.gif'),defaultBytes)
  results.push({encoder:'default',bytes:defaultBytes.length,frames:defaultFrames.length,durationMs:4000})
  const shot=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(resolve(artifacts,'music-page.png'),Buffer.from(shot.data,'base64'))
  console.log(JSON.stringify({results,cancelAndRestart:true,unicode:true,invalidTime:true}))
} finally { socket?.close();target.kill();server.close() }
