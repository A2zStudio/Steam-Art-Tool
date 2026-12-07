import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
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

const scratch = await mkdtemp(resolve('.toolchain/featured-test-'))
const artifacts = resolve('docs/featured-comparison')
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

  const fixture = await js(`(() => {
    const source = document.createElement("canvas")
    source.width = 1920
    source.height = 1080
    const context = source.getContext("2d")
    const pixels = context.createImageData(1920, 1080)
    for (let y = 0; y < 1080; y++) {
      for (let x = 0; x < 1920; x++) {
        const offset = (y * 1920 + x) * 4
        pixels.data.set([x % 256, y % 256, Math.floor(x / 256) * 32, 255], offset)
      }
    }
    context.putImageData(pixels, 0, 0)
    context.fillStyle = "#00ff00"
    context.fillRect(560, 340, 100, 100)
    window.fixture = source
    return source.toDataURL().split(",")[1]
  })()`)
  const fixturePath = resolve(scratch, 'coordinates.png')
  await writeFile(fixturePath, Buffer.from(fixture, 'base64'))
  await importFile(fixturePath, 'coordinates.png')
  const pixelComparison = await js(`(() => {
    const result = document.querySelector(".result-stage canvas")
    const actual = result.getContext("2d").getImageData(0, 0, 630, 824).data
    const source = window.fixture.getContext("2d").getImageData(495, 256, 630, 824).data
    let different = 0
    for (let i = 0; i < source.length; i++) if (source[i] !== actual[i]) different++
    return { width: result.width, height: result.height, different }
  })()`)
  assert.deepEqual(pixelComparison, { width: 630, height: 824, different: 0 })
  console.log('1920 × 1080 source → 630 × 824 crop, all RGBA bytes equal to source rectangle (495,256).')
  const automatic = await canvasData()
  assert.equal(await js('Array.from(document.querySelectorAll("select")).every(input=>!input.getClientRects().length)'), true)
  assert.equal(await js('document.querySelectorAll(".file-result").length'), 1)

  await js('document.querySelector(".editor input[type=checkbox]").click()')
  await until(() => js('!!document.querySelector("[aria-label=裁切缩放]")'), 'unlock')
  await click('向左')
  await until(async () => (await canvasData()) !== automatic, 'translated preview')
  const translated = await canvasData()
  await inputValue('[aria-label="裁切缩放"]', 2)
  await until(() => js('document.querySelector(".controls").innerText.includes("200%")'), 'zoom')
  await until(async () => (await canvasData()) !== translated, 'zoomed preview')
  const beforeDrag = await canvasData()
  const rect = await js(`(() => {
    const r = document.querySelector(".background-stage canvas").getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })()`)
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...rect, button: 'left', clickCount: 1 })
  await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x + 20, y: rect.y - 10, button: 'left', buttons: 1 })
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + 20, y: rect.y - 10, button: 'left', clickCount: 1 })
  await until(async () => (await canvasData()) !== beforeDrag, 'dragging')
  assert.deepEqual(await js('(() => { const c=document.querySelector(".result-stage canvas"); return [c.width,c.height] })()'), [630, 824])
  await click('恢复自动裁切')
  await until(async () => (await canvasData()) === automatic, 'reset')
  console.log('Manual translation, 2× zoom, pointer drag and exact reset passed. Output stays 630 × 824.')

  const largePng = await js(`(() => {
    const image = document.createElement("canvas")
    image.width=3840; image.height=2160
    const ctx=image.getContext("2d")
    ctx.imageSmoothingEnabled=false
    ctx.drawImage(window.fixture,0,0,3840,2160)
    return image.toDataURL().split(",")[1]
  })()`)
  await writeFile(resolve(scratch, '4k.png'), Buffer.from(largePng, 'base64'))
  await importFile(resolve(scratch, '4k.png'), '4k.png')
  assert.equal(await canvasData(), automatic)
  console.log('4K full-screen adaptation matches the same visible 1920px page crop.')
  await importFile(fixturePath, 'coordinates.png')
  await js('document.querySelector("details").open=true')
  await inputValue('[aria-label="Steam 页面内容宽度"]', 1440)
  await click('应用页面宽度')
  await until(() => js('document.querySelector(".result-stage canvas").height === 554'), '1440px page geometry')
  await inputValue('[aria-label="Steam 页面内容宽度"]', 1920)
  await click('应用页面宽度')
  await until(async () => (await canvasData()) === automatic, 'page geometry reset')
  await js('document.querySelector("details").open=false')

  if (!executable) {
    const downloads = resolve(scratch, 'downloads')
    await mkdir(downloads)
    await command('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })
    await until(() => js('!!document.querySelector(".file-result button:not(:disabled)")'), 'final PNG')
    await click('保存精选图片')
    const file = await until(async () => {
      try { return await readFile(resolve(downloads, 'coordinates_featured_artwork.png')) } catch { return null }
    }, 'downloaded PNG')
    const saved = await js(`(async () => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob("${file.toString('base64')}"), character => character.charCodeAt(0))], { type:"image/png" }))
      const canvas=document.createElement("canvas"); canvas.width=image.width; canvas.height=image.height
      canvas.getContext("2d").drawImage(image,0,0)
      return canvas.toDataURL().split(",")[1]
    })()`)
    assert.equal(saved, automatic)
    console.log('Saved PNG reread and pixel comparison passed.', file.length, 'bytes.')
  }

  const realFile = '.toolchain/featured-research/real-background.jpg'
  await importFile(realFile, 'real-background.jpg')
  const realPng = await canvasData()
  await writeFile(resolve(artifacts, 'after-featured.png'), Buffer.from(realPng, 'base64'))
  const realOriginal = (await readFile(realFile)).toString('base64')
  const comparison = await js(`(async () => {
    const image=await createImageBitmap(new Blob([Uint8Array.from(atob("${realOriginal}"), character => character.charCodeAt(0))], { type:"image/jpeg" }))
    const before=document.createElement("canvas"); before.width=630; before.height=354
    const oldScale=Math.max(630/image.width,354/image.height)
    before.getContext("2d").drawImage(image,(630-image.width*oldScale)/2,(354-image.height*oldScale)/2,image.width*oldScale,image.height*oldScale)
    const after=document.querySelector(".result-stage canvas")
    const reference=document.createElement("canvas"); reference.width=1920; reference.height=1080
    reference.getContext("2d").drawImage(image,0,0)
    const expected=reference.getContext("2d").getImageData(495,256,630,824).data
    const actual=after.getContext("2d").getImageData(0,0,630,824).data
    let different=0
    for(let i=0;i<expected.length;i++) if(expected[i]!==actual[i]) different++
    const comparison=document.createElement("canvas"); comparison.width=1320; comparison.height=1494
    const ctx=comparison.getContext("2d")
    ctx.fillStyle="#111821"; ctx.fillRect(0,0,1320,1494)
    ctx.font="22px Segoe UI"; ctx.fillStyle="#e8edf4"
    ctx.fillText("Full-screen background — selection at (495, 256)",20,32)
    ctx.drawImage(image,20,50,960,540)
    ctx.strokeStyle="#8ad1ff";ctx.lineWidth=3;ctx.strokeRect(20+495/2,50+256/2,630/2,824/2)
    ctx.fillStyle="#e8edf4"
    ctx.fillText("Before: whole background, 630 × 354",20,630)
    ctx.fillText("After: local crop, 630 × 824",680,630)
    ctx.drawImage(before,20,650)
    ctx.drawImage(after,680,650,630,824)
    return { different, before:before.toDataURL().split(",")[1],comparison:comparison.toDataURL().split(",")[1] }
  })()`)
  assert.equal(comparison.different, 0, 'real Steam background crop must preserve every source pixel')
  await writeFile(resolve(artifacts, 'before-whole-background.png'), Buffer.from(comparison.before, 'base64'))
  await writeFile(resolve(artifacts, 'comparison.png'), Buffer.from(comparison.comparison, 'base64'))
  const screenshot = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
  await writeFile(resolve(artifacts, executable ? 'desktop-editor.png' : 'editor.png'), Buffer.from(screenshot.data, 'base64'))
  console.log('Real Steam JPEG imported and cropped with zero differing RGBA bytes. Comparison artifacts:', artifacts)

  await click('艺术作品展柜')
  await importFile(fixturePath, 'coordinates.png')
  const ordinary = await js(`(() => {
    const source = window.fixture.getContext('2d')
    const compare = (label, x, width) => {
      const target = document.querySelector('[aria-label="'+label+'"]')
      const actual = target.getContext('2d').getImageData(0,0,width,824).data
      const expected = source.getImageData(x,256,width,824).data
      return { width:target.width,height:target.height,equal:actual.every((value,index)=>value===expected[index]) }
    }
    return [compare('艺术展柜大图预览',495,506),compare('艺术展柜小图预览',1010,100)]
  })()`)
  assert.deepEqual(ordinary,[{width:506,height:824,equal:true},{width:100,height:824,equal:true}])
  await js(`document.querySelectorAll('.artwork-editor input[type=radio]')[1].click()`)
  await until(() => js(`document.querySelector('[aria-label="艺术展柜大图预览"]').getContext('2d').getImageData(100,0,1,1).data[0]===0`), 'black preview')
  assert.equal(await js(`(() => {
    const ctx=document.querySelector('[aria-label="艺术展柜大图预览"]').getContext('2d')
    const black=ctx.getImageData(100,0,9,824).data
    const expected=window.fixture.getContext('2d').getImageData(604,256,397,824).data
    const actual=ctx.getImageData(109,0,397,824).data
    const left=ctx.getImageData(0,0,100,824).data
    const leftExpected=window.fixture.getContext('2d').getImageData(495,256,100,824).data
    return black.every((v,i)=>v===(i%4===3?255:0)) && actual.every((v,i)=>v===expected[i]) && left.every((v,i)=>v===leftExpected[i])
  })()`),true)
  // Build a variable-delay source GIF and exercise the original-frame export.
  const encoder=GIFEncoder()
  for(const [index,delay] of [70,130,40].entries()) encoder.writeFrame(new Uint8Array(1920*1080).fill(index+1),1920,1080,{palette:[[0,0,0],[255,0,0],[0,255,0],[0,0,255]],delay,repeat:0})
  encoder.finish()
  const gifPath=resolve(scratch,'ordinary.gif');await writeFile(gifPath,encoder.bytes())
  const {root:doc}=await command('DOM.getDocument')
  const {nodeId:inputNode}=await command('DOM.querySelector',{nodeId:doc.nodeId,selector:'input[type=file]'})
  await command('DOM.setFileInputFiles',{nodeId:inputNode,files:[gifPath]})
  await until(()=>js('document.querySelector(".artwork-editor .meta b")?.textContent==="ordinary.gif"'),'ordinary GIF')
  await js(`document.querySelectorAll('.artwork-editor input[type=radio]')[1].click()`)
  await click('生成双图')
  await until(()=>js('document.querySelectorAll(".artwork-editor .file-result").length===2'),'native GIF pair')
  // Capture the normal browser save boundary without a native file dialog.
  await js(`(() => {const original=URL.createObjectURL;URL.createObjectURL=(blob)=>{window.savedArtworkBlob=blob;return original(blob)}})()`)
  await click('ZIP 打包两张图片')
  const zipped=await until(()=>js(`window.savedArtworkBlob ? new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(window.savedArtworkBlob)}) : null`),'ordinary ZIP')
  const entries=unzipSync(Buffer.from(zipped,'base64'));assert.equal(Object.keys(entries).length,2)
  for(const [name,data] of Object.entries(entries)) {
    const parsed=parseGIF(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
    assert.equal(parsed.lsd.width,name.includes('main')?506:100);assert.equal(parsed.lsd.height,824)
    assert.deepEqual(parsed.frames.filter(f=>'image' in f).map(f=>f.gce.delay),[7,13,4])
    if(name.includes('main')) for(const frame of decompressFrames(parsed,true)) {
      for(let row=0;row<824;row++)for(let col=100;col<109;col++)assert.deepEqual(Array.from(frame.patch.slice((row*506+col)*4,(row*506+col)*4+4)),[0,0,0,255])
    }
  }

  await js(`document.querySelectorAll('.artwork-editor input[type=radio]')[3].click()`)
  await click('生成双图')
  await until(()=>js('document.querySelectorAll(".artwork-editor .file-result").length===2'),'compressed pair')
  await js('window.savedArtworkBlob=undefined')
  await click('ZIP 打包两张图片')
  const compressedZip=await until(()=>js(`window.savedArtworkBlob ? new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(window.savedArtworkBlob)}) : null`),'compressed ZIP')
  const compressed=Object.entries(unzipSync(Buffer.from(compressedZip,'base64'))).map(([name,data])=>({name,gif:parseGIF(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))}))
  const delays=gif=>gif.frames.filter(f=>'image' in f).map(f=>f.gce.delay)
  assert.deepEqual(delays(compressed[0].gif),delays(compressed[1].gif))
  const mainGif=compressed.find(file=>file.name.includes('main')).gif
  for(const frame of decompressFrames(mainGif,true)) for(let row=0;row<824;row++)for(let col=100;col<109;col++)assert.deepEqual(Array.from(frame.patch.slice((row*506+col)*4,(row*506+col)*4+4)),[0,0,0,255])
  await js(`document.querySelectorAll('.artwork-editor input[type=checkbox]')[0].click()`)
  await until(()=>js(`document.querySelector('[aria-label="艺术展柜大图预览"]').height===950 && document.querySelector('[aria-label="艺术展柜小图预览"]').height===950`),'tiled height')
  console.log('Compressed GIF black pixels and paired timing, tiled preview height passed.')
  console.log('Ordinary exact pixel crops, black strip, native GIF timing and ZIP passed.')

  if (!executable) {
    await click('创意工坊展柜')
    const workshopFixture = await js(`(() => {
      const source=document.createElement('canvas');source.width=800;source.height=450;
      const ctx=source.getContext('2d'), image=ctx.createImageData(800,450);
      for(let y=0;y<450;y++)for(let x=0;x<800;x++)image.data.set([x%256,y%256,Math.floor(x/256)*64,255],(y*800+x)*4);
      ctx.putImageData(image,0,0);window.workshopFixture=source;return source.toDataURL().split(',')[1];
    })()`)
    const workshopPath=resolve(scratch,'workshop.png');await writeFile(workshopPath,Buffer.from(workshopFixture,'base64'))
    await importFile(workshopPath,'workshop.png')
    await until(()=>js('document.querySelectorAll(".workshop-editor .file-result").length===5'),'five PNGs')
    assert.equal(await js(`(() => {
      const source=window.workshopFixture.getContext('2d');
      return Array.from(document.querySelectorAll('.workshop-pieces canvas')).every((part,i)=>{
        const expected=source.getImageData(2+i*160,0,158,450).data,actual=part.getContext('2d').getImageData(0,0,158,450).data;
        return part.width===158&&part.height===450&&actual.every((v,j)=>v===expected[j]);
      });
    })()`),true,'DYP exact source coordinates and slice pixels')
    async function selectValue(selector,value) {
      await js(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('change',{bubbles:true}));})()`)
    }
    async function workshopZip() {
      await js('window.savedArtworkBlob=undefined')
      await click('ZIP 打包五张图片')
      return unzipSync(Buffer.from(await until(()=>js(`window.savedArtworkBlob ? new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(window.savedArtworkBlob)}) : null`),'workshop ZIP'),'base64'))
    }
    const pngZip=await workshopZip()
    assert.deepEqual(Object.keys(pngZip),Array.from({length:5},(_,i)=>'Workshop_0'+(i+1)+'.png'))
    for(const bytes of Object.values(pngZip)) { assert.equal(Buffer.from(bytes).readUInt32BE(16),158);assert.equal(Buffer.from(bytes).readUInt32BE(20),450) }
    await selectValue('[aria-label="Workshop 画布模板"]','steamzone')
    await until(()=>js('document.querySelectorAll(".workshop-pieces canvas")[0].width===126'),'SteamZone template')
    assert.equal(await js(`Array.from(document.querySelectorAll('.workshop-pieces canvas')).every(c=>c.width===126&&c.height===354&&c.getContext('2d').getImageData(122,0,4,354).data.every((v,i)=>v===(i%4===3?255:0)))`),true)
    await selectValue('[aria-label="Workshop 画布模板"]','traditional')
    await until(()=>js('document.querySelectorAll(".workshop-pieces canvas")[0].width===150'),'traditional width')
    await inputValue('[aria-label="Workshop 画布高度"]',300)
    await until(()=>js('document.querySelectorAll(".workshop-pieces canvas")[0].height===300'),'traditional height')
    await selectValue('[aria-label="Workshop 画布模板"]','custom')
    await inputValue('[aria-label="Workshop 画布宽度"]',803)
    await inputValue('[aria-label="Workshop 切片间距"]',3)
    assert.deepEqual(await js('Array.from(document.querySelectorAll(".workshop-pieces canvas")).map(c=>c.width)'),[158,158,158,158,159])
    await selectValue('[aria-label="Workshop 画布模板"]','traditional')
    assert.equal(await js(`document.querySelector('[aria-label="Workshop 画布高度"]').value`),'300','preset-specific settings persist')
    await selectValue('[aria-label="Workshop 画布模板"]','dyp')
    // Native GIF: nonuniform timing, a finite loop, and exact colors in every piece.
    const gifEncoder=GIFEncoder()
    for(const [i,delay] of [70,130,40].entries())gifEncoder.writeFrame(new Uint8Array(800*450).fill(i+1),800,450,{palette:[[0,0,0],[255,0,0],[0,255,0],[0,0,255]],delay,repeat:3})
    gifEncoder.finish();const workshopGif=resolve(scratch,'workshop.gif');await writeFile(workshopGif,gifEncoder.bytes())
    const {root:workshopDoc}=await command('DOM.getDocument');const {nodeId:workshopInput}=await command('DOM.querySelector',{nodeId:workshopDoc.nodeId,selector:'input[type=file]'})
    await command('DOM.setFileInputFiles',{nodeId:workshopInput,files:[workshopGif]})
    await until(()=>js('document.querySelector(".workshop-editor .meta b")?.textContent==="workshop.gif"'),'Workshop GIF')
    await click('生成五张原生 GIF')
    await until(()=>js('document.querySelectorAll(".workshop-editor .file-result").length===5'),'five native GIFs')
    const nativeZip=await workshopZip()
    for(const [name,bytes] of Object.entries(nativeZip)) {
      assert.equal(bytes.at(-1),0x21,'Workshop native GIF must be HEX patched')
      assert.match(name,/^Workshop_0[1-5]\.gif$/)
      const parsed=parseGIF(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
      assert.deepEqual([parsed.lsd.width,parsed.lsd.height],[158,450])
      assert.deepEqual(delays(parsed),[7,13,4]);const loop=parsed.frames.find(f=>'application' in f);assert.equal(loop.application.blocks[1],3)
      for(const [i,frame] of decompressFrames(parsed,true).entries()) assert.deepEqual(Array.from(frame.patch.slice(0,4)),[[255,0,0,255],[0,255,0,255],[0,0,255,255]][i])
    }
    await selectValue('[aria-label="Workshop 画布模板"]','steamzone')
    await click('使用原生尺寸画布')
    assert.equal(await js(`document.querySelector('[aria-label="Workshop 画布宽度"]').value`),'800')
    await selectValue('[aria-label="Workshop 导出方式"]','compress')
    await selectValue('[aria-label="Workshop GIF 编码器"]','original')
    await click('生成五张 GIF')
    await until(()=>js('document.querySelectorAll(".workshop-editor .file-result").length===5'),'compressed five GIFs')
    const compressedWorkshop=await workshopZip()
    for(const bytes of Object.values(compressedWorkshop)) { assert.equal(bytes.at(-1),0x21); assert.deepEqual(delays(parseGIF(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))),[7,13,4]) }
    const blackEncoder=GIFEncoder()
    for(const [i,delay] of [70,130,40].entries())blackEncoder.writeFrame(new Uint8Array(630*354).fill(i+1),630,354,{palette:[[0,0,0],[255,0,0],[0,255,0],[0,0,255]],delay,repeat:0})
    blackEncoder.finish();const blackGif=resolve(scratch,'workshop-black.gif');await writeFile(blackGif,blackEncoder.bytes())
    await command('DOM.setFileInputFiles',{nodeId:workshopInput,files:[blackGif]})
    await until(()=>js('document.querySelector(".workshop-editor .meta b")?.textContent==="workshop-black.gif"'),'Workshop native black fixture')
    await selectValue('[aria-label="Workshop 画布模板"]','steamzone')
    for(const mode of ['native','compress']) {
      await selectValue('[aria-label="Workshop 导出方式"]',mode)
      if(mode==='compress') await selectValue('[aria-label="Workshop GIF 编码器"]','original')
      await click(mode==='native'?'生成五张原生 GIF':'生成五张 GIF')
      await until(()=>js('document.querySelectorAll(".workshop-editor .file-result").length===5'),'five black GIFs')
      for(const bytes of Object.values(await workshopZip())) {
        assert.equal(bytes.at(-1),0x21)
        const parsed=parseGIF(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
        assert.deepEqual(delays(parsed),[7,13,4])
        for(const frame of decompressFrames(parsed,true))for(let row=0;row<354;row++)for(let x=122;x<126;x++)assert.deepEqual(Array.from(frame.patch.slice((row*126+x)*4,(row*126+x)*4+4)),[0,0,0,255])
      }
    }
    console.log('Workshop: exact DYP crops, SteamZone black pixels, traditional/custom settings, five native/compressed GIF timelines and ZIP passed.')
    // Query succeeds; both video downloads fail; links survive and retry does not query again.
    const targets=['https://shared.steamstatic.com/community_assets/images/items/1/source.jpg','https://shared.steamstatic.com/community_assets/images/items/1/source.mp4','https://shared.akamai.steamstatic.com/community_assets/images/items/1/source.webm']
    await js(`window.isTauri=true;window.queryCount=0;window.__TAURI_INTERNALS__={invoke:async(command)=>{if(command==='resolve_steam'){window.queryCount++;return {name:'Matched background',appid:1,rewardId:2,tiled:false,assets:${JSON.stringify(targets.map((url,i)=>({url,kind:['image','mp4','webm'][i]})))}}}throw '连接超时'}}`)
    await inputValue('[aria-label="Steam 背景链接"]','https://store.steampowered.com/points/shop/c/backgrounds/reward/2')
    await click('动态背景');await click('导入背景')
    await until(()=>js('document.querySelectorAll(".source-link input").length===3 && document.querySelector(".feedback").innerText.includes("自动下载或导入失败")'),'persistent links after video failures')
    assert.deepEqual(await js('Array.from(document.querySelectorAll(".source-link input")).map(input=>input.value)'),targets)
    await click('下载所选动态素材（无需重新查询）')
    await until(()=>js('!document.querySelector(".source-link button:last-child").disabled'),'download retry')
    assert.equal(await js('window.queryCount'),1)
    await click('静态背景');await click('下载所选静态素材（无需重新查询）')
    await until(()=>js('!document.querySelector(".source-link button:last-child").disabled'),'static download failure')
    assert.deepEqual(await js('Array.from(document.querySelectorAll(".source-link input")).map(input=>input.value)'),targets)
    await js(`window.__TAURI_INTERNALS__.invoke=async(command)=>{
      if(command==='resolve_steam'){return {name:'Pending background',appid:1,rewardId:2,tiled:false,assets:${JSON.stringify(targets.map((url,i)=>({url,kind:['image','mp4','webm'][i]})))}}}
      return new Promise((resolve,reject)=>{window.failPendingDownload=()=>reject('下载超时')});
    }`)
    await click('导入背景')
    await until(()=>js('document.querySelector(".search-result h2").textContent==="Pending background" && !!window.failPendingDownload'),'links shown before download finishes')
    assert.equal(await js('document.querySelectorAll(".source-link input").length'),3)
    await js('window.failPendingDownload()')
    await until(()=>js('!document.querySelector(".source-link button:last-child").disabled'),'pending download resolved')
    await js(`window.__TAURI_INTERNALS__.invoke=async(command)=>{
      if(command==='resolve_steam')return {name:'Static only',appid:1,rewardId:2,tiled:false,assets:[{kind:'image',url:${JSON.stringify(targets[0])}}]};
      if(command==='download_steam')return {handle:'ok',kind:'png',url:${JSON.stringify(targets[0])}};
      if(command==='take_steam_file')return Uint8Array.from(atob(${JSON.stringify(workshopFixture)}),c=>c.charCodeAt(0)).buffer;
    }`)
    await click('动态背景');await click('导入背景')
    await until(()=>js('document.querySelector(".feedback").innerText.includes("不包含动态素材")'),'type mismatch')
    assert.equal(await js('document.querySelectorAll(".source-link input").length'),1)
    await click('静态背景');await click('下载所选静态素材（无需重新查询）')
    await until(()=>js('document.querySelector(".search-result").innerText.includes("下载成功，已导入")'),'successful image download retains result')
    assert.equal(await js('document.querySelectorAll(".source-link input").length'),1)
    await js(`window.__TAURI_INTERNALS__.invoke=async()=>{throw 'API 网络错误'}`)
    await click('导入背景')
    await until(()=>js('document.querySelector(".feedback").innerText.includes("API 查询失败")'),'API failure separate')
    assert.equal(await js('document.querySelector(".search-result h2").textContent'),'Static only')
    console.log('Search query/download separation, all JPG/MP4/WebM links retained after failures, cached retry passed.')
  }
  console.log(executable ? 'WebView2 desktop checks passed.' : 'Offline browser checks passed.')
} finally {
  socket?.close()
  target.kill()
  server.close()
}
