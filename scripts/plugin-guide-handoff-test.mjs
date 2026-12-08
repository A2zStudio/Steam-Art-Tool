import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

const root = resolve('output/SteamGIFUploader-CN/extension')
const source = name => fs.readFileSync(resolve(root, name), 'utf8')
const fields = { '#file_1': { dispatchEvent() {} }, '#title': { value: 'my title' }, '#agree_terms': { checked: false } }
const stored = new Map([['guideUploadInProgress', 'true'], ['guideAutoUploadEnabled', 'true']])
let listener, submitted = 0
const stages = []
const context = vm.createContext({
  console, navigator: { language: 'zh' }, location: { href: 'https://steamcommunity.com/sharedfiles/editguide/?appid=760' },
  window: { location: { href: 'https://steamcommunity.com/sharedfiles/editguide/?appid=760' }, addEventListener() {}, localStorage: {
    getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key),
  } },
  document: { querySelector: selector => fields[selector] || null },
  chrome: { i18n: { getUILanguage: () => 'zh' }, runtime: { onMessage: { addListener: fn => { listener = fn } } } },
  setTimeout: () => 1, setInterval: () => 2, clearInterval() {},
  Event: class {}, DataTransfer: class { files = []; items = { add: file => this.files.push(file) } },
})
vm.runInContext(source('content.js'), context)
assert.equal(stored.size, 0, 'stale guide auto-publish flags cleared on load')
Object.assign(context, { stages, submitted: () => { submitted++ } })
vm.runInContext(`startSteamCloudQuotaMonitor=()=>{}; stopSteamCloudQuotaMonitor=()=>{};
  base64ToFile=()=>({name:'cover.gif'}); sendUploadStage=(type,stage)=>stages.push(stage);
  handleGuideShowcase=()=>{throw Error('Guide post-file automation must not run')};
  startGuideFlowMonitoring=()=>{throw Error('Guide monitor must not start')};
  waitForElement=()=>Promise.resolve(); disableSaveButton=()=>{}; enableSaveButton=()=>{};
  handleFeaturedArtworkShowcase=()=>{}; autoSave=()=>{submitted();return true};`, context)
for (const autoUploadEnabled of [true, false]) {
  const response = await new Promise(resolve => listener({ type: 'uploadGif', fileBase64: 'AA', selectedType: 'guide', autoUploadEnabled }, {}, resolve))
  assert.equal(response.ok, true)
  assert.equal(stages.at(-1), 'manual_ready')
  assert.equal(fields['#title'].value, 'my title')
  assert.equal(fields['#agree_terms'].checked, false)
  assert.equal(stored.size, 0)
}
assert.equal(submitted, 0)
vm.runInContext(`applySizeRepeatedly=async()=>{}; applyWorkshopFieldsStrict=async()=>{};`, context)
for (const type of ['one', 'two', 'workshop', 'screenshots']) {
  await vm.runInContext(`main(0,'AA',${JSON.stringify(type)},true,'gif',true,{})`, context)
  assert.equal(stages.at(-1), 'submitting')
}
assert.equal(submitted, 4, 'other showcase page auto-save still runs')

// Queue handoff must detach the editing tab instead of waiting for publication.
const updates = [], removed = [], scheduled = []
const event = { addListener() {}, removeListener() {} }
const worker = vm.createContext({ console, importScripts() {}, setTimeout: (fn, delay) => scheduled.push(delay), clearTimeout() {},
  chrome: { runtime: { onConnect: event, onMessage: event }, tabs: { onRemoved: event,
    update: (id, options, done) => { updates.push({id, options}); done?.() }, remove: id => removed.push(id),
  }, storage: { local: { set() {} } } },
})
vm.runInContext(source('background.js'), worker)
vm.runInContext(`openOrReuseUploadTab=async()=>77;sendUploadToTab=async()=>{};
waitForResultUrl=async()=>{if(activeQueue.selectedType==='guide')throw Error('Guide must not wait for publication');return 'https://steamcommunity.com/sharedfiles/filedetails/?id=123'};
function prepare(type){activeQueue={id:'test',selectedType:type,items:[{status:'pending',fileBase64:'data',index:0}],completed:0,failed:0,currentIndex:-1}}`, worker)
vm.runInContext(`prepare('guide')`, worker)
await vm.runInContext('processNextQueueItem()', worker)
assert.equal(vm.runInContext('activeQueue.status', worker), 'manual_ready')
assert.equal(vm.runInContext('activeQueue.completed', worker), 0)
assert.equal(vm.runInContext('activeQueue.uploadTabId', worker), null)
assert.equal(vm.runInContext('activeQueue.items[0].manualTabId', worker), 77)
assert.equal(vm.runInContext('uploadAbortWaiters.size', worker), 0)
assert.equal(removed.length, 0); assert.equal(scheduled.length, 0); assert.equal(updates.length, 1)
for (const type of ['one', 'two', 'workshop', 'screenshots']) {
  vm.runInContext(`prepare(${JSON.stringify(type)})`, worker)
  await vm.runInContext('processNextQueueItem()', worker)
  assert.equal(vm.runInContext('activeQueue.items[0].status', worker), 'done')
  assert.equal(vm.runInContext('activeQueue.completed', worker), 1)
}
assert.equal(scheduled.length, 4)
console.log('Guide stops after attaching cover, preserves editor and user fields; four other showcase queues unchanged.')
