import { useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { loadAsset, type Asset } from './media'
import { CompressionTask, compressionDefaults, compressionParamsText, gifTimingKey, releaseCompressionAsset, type Compressed, type CompressionOptions, type CompressionParams } from './compression'
import { compareGif, type QualityMetrics } from './assessment-quality'
type Trial={label:string;params:CompressionParams;sizes:number[];metrics:QualityMetrics[];qualified:boolean;error?:string;index:number}
const mb=(bytes:number)=>`${(bytes/1_000_000).toFixed(2)} MB`
const plans=[{label:'无损优化',lossy:0,colors:null},{label:'轻度有损',lossy:5,colors:null},{label:'中度有损',lossy:20,colors:null},{label:'较强有损',lossy:40,colors:null},{label:'调色板优化',lossy:5,colors:224},{label:'进一步降色',lossy:20,colors:192}]
export function useAssessment(assets:Asset[],group:CompressionOptions['group'],target:string,busy:boolean,work:(value:'export'|undefined)=>void,setPreview:(value:Compressed|undefined)=>void,useParams:(value:CompressionParams)=>void){
 const [trials,setTrials]=useState<Trial[]>([]),[progress,setProgress]=useState(''),[error,setError]=useState(''),[usedTarget,setUsedTarget]=useState(4.8*1024*1024),[selected,setSelected]=useState<number>()
 const cache=useRef<string|undefined>(undefined),job=useRef<CompressionTask|undefined>(undefined),stop=useRef(false),seen=useRef(''),loading=useRef(false)
 const clear=async()=>{if(cache.current){const id=cache.current;cache.current=undefined;await invoke('assessment_close',{id}).catch(()=>{})}}
 useEffect(()=>()=>{stop.current=true;void job.current?.cancel();void clear()},[])
 const key=assets.map(asset=>asset.id).join(',')
 useEffect(()=>{if(seen.current!==key){seen.current='';setTrials([]);setSelected(undefined);void clear()}},[key])
 useEffect(()=>{if(key&&!busy&&!seen.current&&isTauri()){seen.current=key;void analyze()}},[key,busy])
 async function analyze(){
  if(busy||loading.current||!assets.length)return
  loading.current=true;stop.current=false;work('export');setTrials([]);setError('');setSelected(undefined)
  const bytes=Math.floor(Number(target)*1024*1024)
  try{
   if(!Number.isFinite(bytes)||bytes<1024||bytes>5*1024*1024)throw new Error('请输入有效的目标大小。')
   if(group==='workshop'&&(assets.length!==5||assets.some(asset=>gifTimingKey(asset)!==gifTimingKey(assets[0]))))throw new Error('五图的尺寸或时间轴不一致，请切换普通批量后重新分析。')
   await clear();cache.current=await invoke<string>('assessment_begin');setUsedTarget(bytes)
   const tested:Trial[]=[]
   for(const [index,plan]of plans.entries()){
    if(stop.current)throw new Error('评估已取消。')
    setProgress(`评估 ${index+1}/6 · ${plan.label}`)
    const task=new CompressionTask();job.current=task
    const params={...compressionDefaults(),lossy:plan.lossy,colors:plan.colors}
    let result:Compressed|undefined
    try{
     result=await task.run(assets,{mode:'advanced',group,params,targetBytes:bytes,assessmentId:cache.current,assessmentTrial:index},()=>{})
     const metrics:QualityMetrics[]=[]
     for(let i=0;i<assets.length;i++)metrics.push(await compareGif(assets[i],result.assets[i],()=>stop.current))
     const trial={label:plan.label,params,sizes:result.report.files.map(file=>file.after),metrics,qualified:result.report.files.every(file=>file.qualified),index};tested.push(trial);setTrials([...tested])
     // No need for stronger tests after an actually verified low-loss target hit.
     if(trial.qualified&&metrics.every(metric=>metric.loss==='较小'))break
    }catch(failure){if(stop.current)throw failure;tested.push({label:plan.label,params,sizes:[],metrics:[],qualified:false,index,error:failure instanceof Error?failure.message:String(failure)});setTrials([...tested])}
    finally{result?.assets.forEach(releaseCompressionAsset)}
   }
   const choice=recommend(tested,bytes);if(choice)await preview(choice,false,bytes)
  }catch(failure){setError(failure instanceof Error?failure.message:String(failure));await clear()}
  finally{loading.current=false;job.current=undefined;setProgress('');work(undefined)}
 }
 async function preview(trial:Trial,formal=true,actualTarget=usedTarget){
  if(!cache.current||trial.error||formal&&busy)return
  if(formal)work('export')
  const decoded:Asset[]=[]
  try{
   const outputs=[]
   for(let i=0;i<assets.length;i++){
    const bytes=await invoke<ArrayBuffer>('assessment_get',{id:cache.current,trial:trial.index,index:i}),blob=new Blob([bytes],{type:'image/gif'}),name=`${assets[i].name.replace(/\.gif$/i,'')}_assessment.gif`
    const asset=await loadAsset(blob,name);decoded.push(asset);outputs.push({name,blob,width:asset.width,height:asset.height,format:'GIF',original:assets[i].bytes})
   }
   setPreview({assets:decoded,outputs,report:{files:decoded.map((asset,index)=>({index,name:assets[index].name,before:assets[index].bytes,after:asset.bytes,params:trial.params,qualified:asset.bytes<actualTarget,steamOk:asset.bytes<5*1024*1024,meta:{width:asset.width,height:asset.height,delays:asset.gif!.frames.filter(f=>'image'in f).map(f=>f.gce?.delay??0),repeat:(()=>{const loop=asset.gif!.frames.find(f=>'application'in f&&f.application.id==='NETSCAPE2.0');const bytes=loop&&'application'in loop?loop.application.blocks:undefined;return bytes&&bytes.length>=3?bytes[1]|bytes[2]<<8:-1})()},qualityError:0})),rounds:1,candidates:[],notice:'评估测试成品（实测）',targetBytes:actualTarget,group}});setSelected(trial.index)
  }catch(failure){decoded.forEach(releaseCompressionAsset);setError(String(failure))}finally{if(formal)work(undefined)}
 }
 function recommend(list:Trial[],targetBytes=usedTarget){const valid=list.filter(trial=>!trial.error);return [...valid].sort((a,b)=>{const ma=Math.max(...a.sizes),mb=Math.max(...b.sizes);return Number(b.qualified)-Number(a.qualified)||(a.qualified?rank(a)-rank(b):Number(mb<=targetBytes*1.1)-Number(ma<=targetBytes*1.1)||(ma<=targetBytes*1.1&&mb<=targetBytes*1.1?rank(a)-rank(b):0))||ma-mb})[0]}
 const rank=(trial:Trial)=>Math.max(...trial.metrics.map(metric=>metric.loss==='较小'?0:metric.loss==='一定'?1:2))
 const recommendation=recommend(trials),rating=!recommendation?'':recommendation.qualified&&rank(recommendation)===0?'较高压缩潜力':rank(recommendation)<=1&&Math.max(...recommendation.sizes)<=usedTarget*1.1?'中等压缩潜力':'较低压缩潜力'
 const panel=<section className="assessment-panel" aria-label="压缩潜力评估"><div className="compression-summary"><b>{progress||rating||'压缩潜力评估'}</b><button className="secondary" disabled={busy||!assets.length} onClick={()=>void analyze()}>重新分析</button>{progress&&<button className="secondary" onClick={()=>{stop.current=true;void job.current?.cancel()}}>取消评估</button>}</div>
  <small>本次评估目标 {(usedTarget/1024/1024).toFixed(2)} MiB · 采样指标仅作辅助，请结合实际预览</small>{assets.length>0&&<details><summary>素材信息 · {assets.length} 个 GIF</summary>{assets.map(asset=><small key={asset.id} style={{display:'block'}}>{asset.name} · {asset.width} × {asset.height} · {asset.frames} 帧 · {asset.duration.toFixed(2)} 秒 · {asset.duration>0?(asset.frames/asset.duration).toFixed(2):'—'} 平均 FPS · {mb(asset.bytes)}</small>)}</details>}
  {error&&<p className="warning">{error}</p>}
  {recommendation&&!progress&&<p>推荐：{recommendation.label} · 实测最大 {mb(Math.max(...recommendation.sizes))} · 画质损失{recommendation.metrics.some(metric=>metric.loss==='明显')?'明显':recommendation.metrics.some(metric=>metric.loss==='一定')?'一定':'较小'}。{recommendation.qualified?'已达到本次目标。':'尚未全部达到目标，继续压缩可能需要更多画质牺牲。'}预计大小参考上述实测；未测试参数的最终体积未知，不保证达标。</p>}
  {trials.length>0&&<details open={trials.length<3}><summary>查看 {trials.length} 个测试方案（全部为实际测试）</summary>{trials.map(trial=><div className="assessment-trial" key={trial.index}><b>{trial.label}{selected===trial.index?' · 当前预览':''}</b><small>{trial.error||trial.sizes.map((bytes,index)=>`图${index+1} ${mb(bytes)} · 损失${trial.metrics[index].loss}`).join('；')}</small>{!trial.error&&<><details><summary>画质比较</summary>{trial.metrics.map((metric,index)=><small key={index}>图{index+1}：PSNR {metric.psnr>=99?'∞':metric.psnr.toFixed(1)} dB · 采样结构相似度 {metric.ssim.toFixed(3)} · 色差 {metric.color.toFixed(1)} · 细节差 {metric.detail.toFixed(1)} · 时域差 {metric.flicker.toFixed(1)}</small>)}<small>颜色、结构、边缘及时域指标联合判读；渐变色带与闪烁仍请结合预览确认。</small></details><button disabled={busy} onClick={()=>void preview(trial)}>预览测试版本</button><button disabled={busy} onClick={()=>useParams(trial.params)}>采用参数进入高级压缩</button></>}</div>)}</details>}
 </section>
 return panel
}
