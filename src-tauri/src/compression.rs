use serde::{Deserialize, Serialize};
use std::{collections::HashMap, fs::{self, File}, io::{Read, Write}, path::{Path, PathBuf}, process::{Command, Stdio}, sync::{Arc, Mutex, atomic::{AtomicBool, AtomicU64, Ordering}}, time::{Duration, Instant}};
use tauri::{ipc::{InvokeBody, Request, Response}, Manager};
const STEAM_LIMIT: usize = 5 * 1024 * 1024;
#[derive(Clone, Deserialize)]
pub struct Input { name: String, size: usize, frames: usize }
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all="camelCase")]
pub struct Params { optimization: u8, lossy: u32, colors: Option<u16>, dither: String, color_method: String, careful: bool }
impl Default for Params { fn default() -> Self { Self { optimization: 3, lossy: 0, colors: None, dither: "none".into(), color_method: "diversity".into(), careful: false } } }
#[derive(Clone, Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Options { mode: String, group: String, target_bytes: usize, params: Params, #[serde(default)] assessment_id: Option<String>, #[serde(default)] assessment_trial: usize }
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Meta { width: u16, height: u16, delays: Vec<u16>, repeat: i32 }
struct Analysis { meta: Meta, samples: Vec<Vec<[u8;4]>>, sample_frames: Vec<usize> }
#[derive(Clone, Default, Serialize)]
#[serde(rename_all="camelCase")]
pub struct Status { phase: String, round: usize, total: usize, file: usize, message: String }
#[derive(Clone, Serialize)]
#[serde(rename_all="camelCase")]
pub struct Candidate { indices: Vec<usize>, params: Params, max_bytes: usize, quality_error: f64, qualified: bool, sizes: Vec<usize> }
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct FileResult { index: usize, name: String, before: usize, after: usize, params: Option<Params>, qualified: bool, steam_ok: bool, meta: Meta, quality_error: f64 }
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub struct Report { files: Vec<FileResult>, rounds: usize, candidates: Vec<Candidate>, notice: String, target_bytes: usize, group: String }
pub struct Job { id: String, tool: PathBuf, dir: tempfile::TempDir, inputs: Vec<Input>, uploaded: Mutex<Vec<usize>>, status: Mutex<Status>, results: Mutex<Vec<PathBuf>>, cancel: AtomicBool, running: AtomicBool }
#[derive(Default)]
pub struct CompressionState(Mutex<Option<Arc<Job>>>);
impl CompressionState {
 fn job(&self, id: &str) -> Result<Arc<Job>, String> { self.0.lock().map_err(|_| "无法访问压缩任务")?.as_ref().filter(|job| job.id==id).cloned().ok_or("压缩任务已过期".into()) }
 fn begin(&self, inputs: Vec<Input>, tool: PathBuf) -> Result<String,String> {
  if inputs.is_empty() || inputs.len()>20 || inputs.iter().any(|i|i.size<14 || i.size>100*1024*1024 || i.frames==0 || i.frames>5000) || inputs.iter().map(|i|i.size as u64).sum::<u64>()>256*1024*1024 { return Err("每批 1–20 个 GIF，每个最多 100 MiB / 5000 帧，总计最多 256 MiB。".into()); }
  let mut active=self.0.lock().map_err(|_|"无法访问压缩任务")?;
  if active.as_ref().is_some_and(|job| job.running.load(Ordering::Relaxed)) { return Err("请等待当前压缩完成或取消。".into()); }
  static SEQ:AtomicU64=AtomicU64::new(1);let id=SEQ.fetch_add(1,Ordering::Relaxed).to_string();
  let dir=tempfile::tempdir().map_err(|e|e.to_string())?;
  if !tool.is_file(){return Err("缺少内置 Gifsicle，请保留程序旁的 gifsicle 文件夹。".into());}
  for index in 0..inputs.len(){File::create(dir.path().join(format!("input-{index}.gif"))).map_err(|e|e.to_string())?;}
  *active=Some(Arc::new(Job{id:id.clone(),tool,uploaded:Mutex::new(vec![0;inputs.len()]),inputs,dir,status:Mutex::new(Status::default()),results:Mutex::new(vec![]),cancel:AtomicBool::new(false),running:AtomicBool::new(false)}));Ok(id)
 }
}
fn validate(options:&Options)->Result<(),String>{
 let p=&options.params;
 if !["smart","advanced"].contains(&options.mode.as_str()) || !["independent","uniform","workshop"].contains(&options.group.as_str()) || options.target_bytes<1024 || options.target_bytes>STEAM_LIMIT || p.optimization>3 || p.lossy>200 || p.colors.is_some_and(|n|!(2..=256).contains(&n)) || !["none","floyd-steinberg","ordered","atkinson"].contains(&p.dither.as_str()) || !["diversity","blend-diversity","median-cut"].contains(&p.color_method.as_str()) {return Err("压缩参数无效：目标 1 KiB–5 MiB，优化 0–3，Lossy 0–200，颜色 2–256。".into());}Ok(())
}
fn sample_indices(count:usize)->Vec<usize>{let n=count.min(16);(0..n).map(|i|if n==1{0}else{i*(count-1)/(n-1)}).collect()}
fn analyze(path:&Path,frames:usize,cancel:&AtomicBool)->Result<Analysis,String>{
 let mut options=gif::DecodeOptions::new();options.check_frame_consistency(true);
 let mut decoder=options.read_info(File::open(path).map_err(|e|e.to_string())?).map_err(|e|format!("GIF 无法读取：{e}"))?;
 let (width,height)=(decoder.width(),decoder.height());
 if width==0 || height==0 || usize::from(width)*usize::from(height)>8_000_000 {return Err("GIF 画布必须在 800 万像素以内。".into());}
 let mut screen=gif_dispose::Screen::new_decoder(&decoder);let sample_frames=sample_indices(frames);let mut samples=vec![];let mut delays=vec![];
 while let Some(frame)=decoder.read_next_frame().map_err(|e|e.to_string())? {
  if cancel.load(Ordering::Relaxed){return Err("压缩已取消。".into());}
  if delays.len()>=5000{return Err("GIF 超过 5000 帧。".into());}
  screen.blit_frame(frame).map_err(|e|e.to_string())?;
  if sample_frames.binary_search(&delays.len()).is_ok(){
   let pixels=screen.pixels_rgba();let mut sample=Vec::with_capacity(256);
   for y in 0..16{for x in 0..16 {let px=pixels.buf()[(y*(usize::from(height)-1)/15)*pixels.stride()+x*(usize::from(width)-1)/15];sample.push([px.r,px.g,px.b,px.a]);}}
   samples.push(sample);
  }
  delays.push(frame.delay);
 }
 if delays.len()!=frames{return Err("GIF 帧数发生变化，候选已拒绝。".into());}
 let repeat=match decoder.repeat(){gif::Repeat::Infinite=>0,gif::Repeat::Finite(0)=>-1,gif::Repeat::Finite(n)=>i32::from(n)};
 Ok(Analysis{meta:Meta{width,height,delays,repeat},samples,sample_frames})
}
fn quality(source:&Analysis,output:&Analysis)->f64 {
 let mut error=0.;let mut weight=0.;
 for (i,(a,b)) in source.samples.iter().zip(&output.samples).enumerate(){let w=f64::from(source.meta.delays[source.sample_frames[i]].max(1));
  for (a,b) in a.iter().zip(b){for c in 0..3{let delta=f64::from(a[c])*f64::from(a[3])/255.-f64::from(b[c])*f64::from(b[3])/255.;error+=delta*delta*w;}let alpha=f64::from(a[3])-f64::from(b[3]);error+=alpha*alpha*4.*w;weight+=7.*w;}
 }error/weight.max(1.)
}
impl Job {
 fn check(&self)->Result<(),String>{if self.cancel.load(Ordering::Relaxed){Err("压缩已取消。".into())}else{Ok(())}}
 fn status(&self,message:String,file:usize){if let Ok(mut status)=self.status.lock(){status.message=message;status.file=file;}}
 fn command(&self,args:&[String],output:&Path)->Result<(),String>{
  self.check()?;let log=tempfile::NamedTempFile::new_in(self.dir.path()).map_err(|e|e.to_string())?;
  let mut command=Command::new(&self.tool);command.args(args).arg("--output").arg(output).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::from(log.reopen().map_err(|e|e.to_string())?));
  #[cfg(windows)] {use std::os::windows::process::CommandExt;command.creation_flags(0x08000000);}
  let mut child=command.spawn().map_err(|e|format!("无法启动内置 Gifsicle：{e}"))?;let started=Instant::now();
  loop {
   if self.cancel.load(Ordering::Relaxed)||started.elapsed()>Duration::from_secs(120){let _=child.kill();let _=child.wait();return Err(if self.cancel.load(Ordering::Relaxed){"压缩已取消。"}else{"单次 Gifsicle 处理超过 120 秒，已停止。"}.into());}
   match child.try_wait().map_err(|e|e.to_string())?{Some(status)=>{
    if !status.success(){let mut text=String::new();let _=File::open(log.path()).and_then(|f|f.take(8192).read_to_string(&mut text));return Err(format!("Gifsicle 处理失败：{}",text.trim()));}break;
   },None=>std::thread::sleep(Duration::from_millis(30))}
  }
  if !output.is_file(){return Err("Gifsicle 未产生输出。".into());}Ok(())
 }
}
fn arguments(params:&Params,palette:Option<&Path>)->Vec<String>{
 let mut args=vec![format!("-O{}",params.optimization),"-Okeep-empty".into(),format!("--lossy={}",params.lossy),"--no-ignore-errors".into(),"--max-screen=8192x8192".into(),"--conserve-memory".into(),format!("--color-method={}",params.color_method),if params.dither=="none"{"--no-dither".into()}else{format!("--dither={}",params.dither)}];
 if params.careful{args.push("--careful".into());}
 if let Some(palette)=palette{args.push(format!("--use-exact-colormap={}",palette.display()));}else if let Some(colors)=params.colors{args.push(format!("--colors={colors}"));}
 args
}
fn shared_palette(job:&Job,indices:&[usize],sources:&[Analysis],params:&Params,round:usize)->Result<Option<PathBuf>,String>{
 let Some(colors)=params.colors else{return Ok(None)};if indices.len()<2{return Ok(None)}
 let shared=job.dir.path().join(format!("shared-palette-{colors}-{}.txt",params.color_method));
 if shared.is_file(){return Ok(Some(shared));}
 let samples=job.dir.path().join(format!("palette-samples-{round}.gif"));
 {let mut file=File::create(&samples).map_err(|e|e.to_string())?;let mut encoder=gif::Encoder::new(&mut file,16,16,&[]).map_err(|e|e.to_string())?;
  for &index in indices{for sample in &sources[index].samples{
   let mut palette=vec![];let mut lookup=HashMap::new();let mut pixels=vec![];let mut transparent=None;
   for pixel in sample {let color=if pixel[3]==0{[0,0,0,0]}else{*pixel};let n=if let Some(n)=lookup.get(&color){*n}else{let n=lookup.len() as u8;lookup.insert(color,n);palette.extend_from_slice(&color[..3]);n};if color[3]==0{transparent=Some(n);}pixels.push(n);}
   let frame=gif::Frame{width:16,height:16,buffer:std::borrow::Cow::Owned(pixels),palette:Some(palette),transparent,delay:1,..Default::default()};encoder.write_frame(&frame).map_err(|e|e.to_string())?;
  }}
 }
 let reduced=job.dir.path().join(format!("palette-{round}.gif"));let mut args=arguments(&Params{optimization:0,lossy:0,..params.clone()},None);args.push(samples.to_string_lossy().into_owned());job.command(&args,&reduced)?;
 let decoder=gif::DecodeOptions::new().read_info(File::open(reduced).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
 let palette=decoder.global_palette().ok_or("无法生成统一调色板。")?;let path=shared;let mut text=String::new();
 for rgb in palette.chunks_exact(3).take(usize::from(colors)){text.push_str(&format!("{} {} {}\n",rgb[0],rgb[1],rgb[2]));}
 fs::write(&path,text).map_err(|e|e.to_string())?;Ok(Some(path))
}
struct GroupResult { paths:Vec<PathBuf>,params:Option<Params>,scores:Vec<f64>,sizes:Vec<usize>,candidates:Vec<Candidate> }
fn search(job:&Job,indices:&[usize],sources:&[Analysis],options:&Options,global_round:&mut usize)->Result<GroupResult,String>{
 let start=Instant::now();let mut candidates=vec![];let mut best:Option<GroupResult>=None;let mut fallback:Option<GroupResult>=None;
 let levels:Vec<Option<u16>>=if options.mode=="advanced"{vec![options.params.colors]}else{vec![None,Some(256),Some(224),Some(192),Some(160)]};
 for colors in levels {
  let losses=if options.mode=="advanced"{vec![options.params.lossy]}else{vec![0,5,10,20,30,40]};
  for lossy in losses {
   job.check()?;if start.elapsed()>Duration::from_secs(480){break;}
   *global_round+=1;let round=*global_round;
   if let Ok(mut status)=job.status.lock(){status.phase="compressing".into();status.round=round;}
   let params=if options.mode=="advanced"{options.params.clone()}else{Params{colors,lossy,..Default::default()}};
   let palette=shared_palette(job,indices,sources,&params,round)?;let mut paths=vec![];let mut sizes=vec![];let mut scores=vec![];
   for &index in indices {
    job.status(format!("第 {round} 轮 · {}",job.inputs[index].name),index+1);
    let path=job.dir.path().join(format!("candidate-{round}-{index}.gif"));let mut args=arguments(&params,palette.as_deref());args.push(job.dir.path().join(format!("input-{index}.gif")).to_string_lossy().into_owned());job.command(&args,&path)?;
    let output=analyze(&path,job.inputs[index].frames,&job.cancel)?;
    if output.meta!=sources[index].meta{return Err(format!("{} 的尺寸、逐帧时间或循环发生变化，已拒绝该输出。",job.inputs[index].name));}
    sizes.push(fs::metadata(&path).map_err(|e|e.to_string())?.len() as usize);scores.push(quality(&sources[index],&output));paths.push(path);
   }
   let max_bytes=*sizes.iter().max().unwrap();let qualified=max_bytes<options.target_bytes;let quality_error=scores.iter().copied().fold(0f64,f64::max);
   candidates.push(Candidate{indices:indices.to_vec(),params:params.clone(),max_bytes,quality_error,qualified,sizes:sizes.clone()});
   let candidate=GroupResult{paths:paths.clone(),params:Some(params.clone()),scores:scores.clone(),sizes:sizes.clone(),candidates:vec![]};
   if qualified {
    // Compare valid candidates by worst-file sampled visual error, then lossiness.
    let old=best.as_ref().map(|b|b.scores.iter().copied().fold(0f64,f64::max)).unwrap_or(f64::INFINITY);
    if quality_error<old-1e-9 || (quality_error-old).abs()<1e-9 && best.as_ref().is_none_or(|b|params.lossy<b.params.as_ref().unwrap().lossy) {best=Some(candidate);}
   }else if fallback.as_ref().is_none_or(|b|max_bytes<*b.sizes.iter().max().unwrap()){if let Some(previous)=fallback.take(){for path in previous.paths{let _=fs::remove_file(path);}}fallback=Some(candidate);}else{for path in paths{let _=fs::remove_file(path);}}
   if options.mode=="advanced" || qualified && lossy==0 && colors.is_none(){break;}
  }
  if best.is_some()||options.mode=="advanced"||start.elapsed()>Duration::from_secs(480){break;}
 }
 let mut result=best.or(fallback).ok_or("没有可用的压缩候选。")?;
 if options.mode=="smart" && result.sizes.iter().any(|size|*size>=options.target_bytes) && indices.iter().enumerate().all(|(n,index)|result.sizes[n]>=job.inputs[*index].size){
  result.paths=indices.iter().map(|i|job.dir.path().join(format!("input-{i}.gif"))).collect();result.params=None;result.sizes=indices.iter().map(|i|job.inputs[*i].size).collect();result.scores=vec![0.;indices.len()];
 }
 result.candidates=candidates;Ok(result)
}
fn run(job:&Job,options:Options)->Result<Report,String>{
 validate(&options)?;
 if options.group=="workshop" && job.inputs.len()!=5{return Err("创意工坊模式需要恰好五张 GIF。".into());}
 if job.uploaded.lock().map_err(|_|"无法读取导入状态")?.iter().zip(&job.inputs).any(|(size,input)|*size!=input.size){return Err("GIF 数据尚未传输完整。".into());}
 let mut sources=vec![];let mut hex=vec![];
 for (index,input) in job.inputs.iter().enumerate(){job.check()?;job.status(format!("读取 {}",input.name),index+1);let path=job.dir.path().join(format!("input-{index}.gif"));let mut bytes=fs::read(&path).map_err(|e|e.to_string())?;
  let fixed=bytes.last()==Some(&0x21);if fixed{*bytes.last_mut().unwrap()=0x3b;fs::write(&path,&bytes).map_err(|e|e.to_string())?;}else if bytes.last()!=Some(&0x3b){return Err(format!("{} 没有有效的 GIF 末尾字节。",input.name));}
  hex.push(fixed);sources.push(analyze(&path,input.frames,&job.cancel)?);
 }
 if options.group=="workshop" && sources.iter().any(|s|s.meta!=sources[0].meta){return Err("五张 GIF 的分辨率、帧数、逐帧时间和循环次数必须完全一致。".into());}
 let groups:Vec<Vec<usize>>=if options.group=="independent"{(0..sources.len()).map(|i|vec![i]).collect()}else{vec![(0..sources.len()).collect()]};
 if let Ok(mut status)=job.status.lock(){status.total=if options.mode=="advanced"{groups.len()}else{groups.len()*30};}
 let mut rounds=0;let mut results=vec![];let mut candidates=vec![];let mut paths=vec![PathBuf::new();sources.len()];
 for indices in groups {
  let group=search(job,&indices,&sources,&options,&mut rounds)?;candidates.extend(group.candidates);
  for (n,&index) in indices.iter().enumerate(){
   let path=job.dir.path().join(format!("result-{index}.gif"));let mut bytes=fs::read(&group.paths[n]).map_err(|e|e.to_string())?;if hex[index]{*bytes.last_mut().ok_or("GIF 输出为空")?=0x21;}fs::write(&path,&bytes).map_err(|e|e.to_string())?;paths[index]=path;
   results.push(FileResult{index,name:job.inputs[index].name.clone(),before:job.inputs[index].size,after:bytes.len(),params:group.params.clone(),qualified:bytes.len()<options.target_bytes,steam_ok:bytes.len()<STEAM_LIMIT,meta:sources[index].meta.clone(),quality_error:group.scores[n]});
  }
 }
 results.sort_by_key(|file|file.index);let failed=results.iter().any(|file|!file.qualified);
 *job.results.lock().map_err(|_|"无法保存压缩结果")?=paths;
 job.status(if failed{"未在合理画质范围内全部达标，已保留候选。".into()}else{"压缩完成。".into()},0);
 Ok(Report{files:results,rounds,candidates,notice:if failed{"未全部达到目标；未降低分辨率、降帧或对单张额外降质。".into()}else{String::new()},target_bytes:options.target_bytes,group:options.group})
}
#[tauri::command]
pub fn gifsicle_begin(app:tauri::AppHandle,inputs:Vec<Input>,state:tauri::State<'_,CompressionState>)->Result<String,String>{
 let tool=app.path().resource_dir().map_err(|e|e.to_string())?.join("gifsicle").join("gifsicle.exe");
 #[cfg(debug_assertions)] let tool=if tool.is_file(){tool}else{PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("vendor/gifsicle.exe")};
 state.begin(inputs,tool)
}
#[tauri::command]
pub fn gifsicle_upload(request:Request<'_>,state:tauri::State<'_,CompressionState>)->Result<(),String>{
 let header=|name|request.headers().get(name).and_then(|v|v.to_str().ok()).ok_or("缺少 GIF 传输参数");
 let job=state.job(header("x-compress-id")?)?;if job.running.load(Ordering::Relaxed){return Err("压缩进行中，不能更改输入。".into());}
 let index:usize=header("x-compress-index")?.parse().map_err(|_|"GIF 序号无效")?;let offset:usize=header("x-compress-offset")?.parse().map_err(|_|"GIF 偏移无效")?;
 let InvokeBody::Raw(bytes)=request.body()else{return Err("需要 GIF 二进制数据。".into())};let mut sizes=job.uploaded.lock().map_err(|_|"无法写入 GIF")?;
 if index>=job.inputs.len()||sizes[index]!=offset||bytes.is_empty()||bytes.len()>65536||offset+bytes.len()>job.inputs[index].size{return Err("GIF 数据顺序或长度无效。".into());}
 let mut file=fs::OpenOptions::new().append(true).open(job.dir.path().join(format!("input-{index}.gif"))).map_err(|e|e.to_string())?;file.write_all(bytes).map_err(|e|e.to_string())?;sizes[index]+=bytes.len();Ok(())
}
#[tauri::command]
pub async fn gifsicle_run(app:tauri::AppHandle,id:String,options:Options)->Result<Report,String>{
 let job=app.state::<CompressionState>().job(&id)?;
 if job.running.swap(true,Ordering::SeqCst){return Err("压缩任务正在运行。".into());}job.cancel.store(false,Ordering::Relaxed);
 let cache=if let Some(id)=options.assessment_id.as_ref(){Some(app.state::<AssessmentState>().get(id)?)}else{None};
 let trial=options.assessment_trial;
 tauri::async_runtime::spawn_blocking(move||{let result=run(&job,options).and_then(|report|{
  if let Some(cache)=cache {if trial>=6{return Err("评估测试编号无效".into());}for (index,path) in job.results.lock().map_err(|_|"无法缓存评估")?.iter().enumerate(){fs::copy(path,cache.dir.path().join(format!("{trial}-{index}.gif"))).map_err(|e|e.to_string())?;}}
  Ok(report)
 });job.running.store(false,Ordering::SeqCst);result}).await.map_err(|e|e.to_string())?
}
#[tauri::command]
pub fn gifsicle_status(id:String,state:tauri::State<'_,CompressionState>)->Result<Status,String>{let job=state.job(&id)?;let status=job.status.lock().map_err(|_|"无法读取进度")?.clone();Ok(status)}
#[tauri::command]
pub fn gifsicle_cancel(id:String,state:tauri::State<'_,CompressionState>)->Result<(),String>{state.job(&id)?.cancel.store(true,Ordering::Relaxed);Ok(())}
#[tauri::command]
pub fn gifsicle_result(id:String,index:usize,state:tauri::State<'_,CompressionState>)->Result<Response,String>{let job=state.job(&id)?;let paths=job.results.lock().map_err(|_|"无法读取结果")?;let path=paths.get(index).ok_or("压缩结果不存在")?;let bytes=fs::read(path).map_err(|e|e.to_string())?;Ok(Response::new(bytes))}
#[tauri::command]
pub fn gifsicle_close(id:String,state:tauri::State<'_,CompressionState>)->Result<(),String>{let mut active=state.0.lock().map_err(|_|"无法关闭压缩任务")?;if active.as_ref().is_some_and(|j|j.id==id&&!j.running.load(Ordering::Relaxed)){active.take();}Ok(())}

#[cfg(test)]
mod tests {
 use super::*;
 fn fixture(seed:u32,duplicate:bool)->Vec<u8>{
  let mut bytes=vec![];let palette:Vec<u8>=(0..256).flat_map(|n|[(n as u8).wrapping_add(seed as u8),((n*3) as u8).wrapping_add(seed as u8),((n*7) as u8).wrapping_add(seed as u8)]).collect();
  {let mut encoder=gif::Encoder::new(&mut bytes,32,32,&palette).unwrap();encoder.set_repeat(gif::Repeat::Finite(3)).unwrap();let mut random=seed+1;
   for (i,delay) in [7,0,13,4].iter().enumerate(){let pixels:Vec<u8>=(0..1024).map(|_|{random=random.wrapping_mul(1664525).wrapping_add(1013904223);if duplicate{1}else{(random>>24)as u8}}).collect();
    let frame=gif::Frame{width:32,height:32,delay:*delay,buffer:std::borrow::Cow::Owned(pixels),dispose:if i==2{gif::DisposalMethod::Background}else{gif::DisposalMethod::Keep},..Default::default()};encoder.write_frame(&frame).unwrap();
   }
  }bytes
 }
 fn job(bytes:&[Vec<u8>])->(CompressionState,Arc<Job>){
  let state=CompressionState::default();let inputs=bytes.iter().enumerate().map(|(i,b)|Input{name:format!("Workshop_0{}.gif",i+1),size:b.len(),frames:4}).collect();
  let id=state.begin(inputs,PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("vendor/gifsicle.exe")).unwrap();let job=state.job(&id).unwrap();
  for (i,b) in bytes.iter().enumerate(){fs::write(job.dir.path().join(format!("input-{i}.gif")),b).unwrap();job.uploaded.lock().unwrap()[i]=b.len();}
  (state,job)
 }
 fn options()->Options{Options{mode:"smart".into(),group:"workshop".into(),target_bytes:5033164,params:Params::default(),assessment_id:None,assessment_trial:0}}
 #[test]
 fn joint_lossless_preserves_empty_frames_zero_delays_and_repeat(){
  let inputs:Vec<_>=(0..5).map(|i|fixture(i,true)).collect();let(_state,job)=job(&inputs);let report=run(&job,options()).unwrap();
  assert_eq!(report.files.len(),5);assert!(report.files.iter().all(|f|f.qualified&&f.meta.delays==[7,0,13,4]&&f.meta.repeat==3));
  assert!(report.files.iter().all(|f|f.params==Some(Params::default())));assert_eq!(report.rounds,1);
 }
 #[test]
 fn advanced_uniform_reduction_uses_identical_palette(){
  let inputs:Vec<_>=(0..5).map(|i|fixture(i,false)).collect();let(_state,job)=job(&inputs);let mut opts=options();opts.mode="advanced".into();opts.params.colors=Some(32);opts.params.lossy=5;opts.params.dither="ordered".into();opts.params.careful=true;
  let report=run(&job,opts.clone()).unwrap();assert_eq!(report.rounds,1);let mut expected=None;
  for file in report.files {assert_eq!(file.params,Some(opts.params.clone()));assert_eq!(file.meta.delays,[7,0,13,4]);let decoder=gif::DecodeOptions::new().read_info(File::open(job.dir.path().join(format!("result-{}.gif",file.index))).unwrap()).unwrap();let palette=decoder.global_palette().unwrap().to_vec();if let Some(expected)=&expected{assert_eq!(&palette,expected);}else{expected=Some(palette);}}
 }
 #[test]
 fn joint_search_checks_all_actual_sizes_and_stops_without_separate_degradation(){
  let inputs:Vec<_>=(0..5).map(|i|fixture(i,false)).collect();let(_state,job)=job(&inputs);let mut opts=options();opts.target_bytes=1024;
  let report=run(&job,opts).unwrap();assert!(report.rounds>1&&report.rounds<=30);assert!(!report.notice.is_empty());
  assert!(report.files.iter().any(|f|!f.qualified));assert!(report.files.iter().all(|f|f.params==report.files[0].params));
  for candidate in report.candidates{assert_eq!(candidate.max_bytes,*candidate.sizes.iter().max().unwrap());assert_eq!(candidate.qualified,candidate.sizes.iter().all(|size|*size<1024));}
  for file in report.files{assert_eq!((file.meta.width,file.meta.height),(32,32));assert_eq!(file.meta.delays,[7,0,13,4]);}
 }
 #[test]
 fn rejects_invalid_joint_timeline_and_honors_cancel(){
  let mut inputs:Vec<_>=(0..5).map(|i|fixture(i,true)).collect();
  // Change one GCE delay without touching pixels or frame count.
  let position=inputs[1].windows(3).position(|w|w==[0x21,0xf9,4]).unwrap();inputs[1][position+4]=8;
  let(_state,job)=job(&inputs);assert!(run(&job,options()).err().unwrap().contains("完全一致"));
  job.cancel.store(true,Ordering::Relaxed);assert!(run(&job,options()).err().unwrap().contains("取消"));
 }
}


struct AssessmentCache { id:String, dir:tempfile::TempDir }
#[derive(Default)]
pub struct AssessmentState(Mutex<Option<Arc<AssessmentCache>>>);
impl AssessmentState { fn get(&self,id:&str)->Result<Arc<AssessmentCache>,String>{self.0.lock().map_err(|_|"评估缓存不可用")?.as_ref().filter(|cache|cache.id==id).cloned().ok_or("评估缓存已清理".into())} }
#[tauri::command]
pub fn assessment_begin(state:tauri::State<'_,AssessmentState>)->Result<String,String>{static SEQ:AtomicU64=AtomicU64::new(1);let id=SEQ.fetch_add(1,Ordering::Relaxed).to_string();let cache=Arc::new(AssessmentCache{id:id.clone(),dir:tempfile::tempdir().map_err(|e|e.to_string())?});*state.0.lock().map_err(|_|"评估缓存不可用")?=Some(cache);Ok(id)}
#[tauri::command]
pub fn assessment_get(id:String,trial:usize,index:usize,state:tauri::State<'_,AssessmentState>)->Result<Response,String>{if trial>=6||index>=20{return Err("评估文件编号无效".into());}let cache=state.get(&id)?;fs::read(cache.dir.path().join(format!("{trial}-{index}.gif"))).map(Response::new).map_err(|e|e.to_string())}
#[tauri::command]
pub fn assessment_close(id:String,state:tauri::State<'_,AssessmentState>)->Result<(),String>{let mut cache=state.0.lock().map_err(|_|"评估缓存不可用")?;if cache.as_ref().is_some_and(|cache|cache.id==id){cache.take();}Ok(())}
