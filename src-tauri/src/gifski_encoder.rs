use gifski::{collector::{ImgVec, RGBA8}, Collector, Settings};
use std::{sync::{atomic::{AtomicU64, AtomicBool, Ordering}, Arc, Mutex}, thread::JoinHandle};
use tauri::ipc::{InvokeBody, Request, Response};

#[derive(Default)]
pub struct EncoderState(Mutex<Option<Session>>, Mutex<std::collections::HashMap<String, Arc<AtomicBool>>>);
struct CancelProgress(Arc<AtomicBool>);
impl gifski::progress::ProgressReporter for CancelProgress {
    fn increase(&mut self) -> bool { !self.0.load(Ordering::Relaxed) }
}

struct Session {
    id: String,
    width: usize,
    height: usize,
    count: usize,
    duration_cs: u32,
    ticks: Option<Vec<u32>>,
    next: usize,
    pending: Vec<u8>,
    collector: Collector,
    canceled: Arc<AtomicBool>,
    writer: JoinHandle<Result<tempfile::NamedTempFile, String>>,
}

impl EncoderState {
    #[cfg(test)]
    fn begin(&self, width: usize, height: usize, count: usize, duration_cs: u32) -> Result<String, String> {
        self.begin_timed(width, height, count, duration_cs, None, None, None)
    }

    fn begin_timed(&self, width: usize, height: usize, count: usize, duration_cs: u32,
        delays: Option<Vec<u32>>, repeat: Option<i32>, quality: Option<u8>) -> Result<String, String> {
        if !(1..=4096).contains(&width) || !(1..=2000).contains(&height) || count == 0
            || duration_cs < 2 || width * height > 8_000_000 || count > duration_cs as usize / 2 {
            return Err("gifski 的尺寸、帧数或时长无效。".into());
        }
        let ticks = if let Some(delays) = delays {
            if delays.len() != count || delays.iter().any(|delay| *delay < 2 || *delay > 65535)
                || delays.iter().map(|v| u64::from(*v)).sum::<u64>() != u64::from(duration_cs) {
                return Err("gifski 帧时间表无效。".into());
            }
            let mut ticks = vec![0];
            for delay in delays { ticks.push(ticks.last().unwrap() + delay); }
            Some(ticks)
        } else { None };
        let quality = quality.unwrap_or(100);
        if !(90..=100).contains(&quality) { return Err("gifski 质量仅支持 90–100。".into()); }
        let repeat = match repeat.unwrap_or(0) {
            0 => gifski::Repeat::Infinite,
            -1 => gifski::Repeat::Finite(0),
            value if (1..=65535).contains(&value) => gifski::Repeat::Finite(value as u16),
            _ => return Err("GIF 循环次数无效。".into()),
        };
        let mut active = self.0.lock().map_err(|_| "无法访问 gifski 编码任务")?;
        if active.is_some() { return Err("已有 gifski 编码任务，请等待完成。".into()); }
        let (collector, writer) = gifski::new(Settings {
            width: None, height: None, quality, fast: false, repeat,
        }).map_err(|e| format!("无法启动 gifski：{e}"))?;
        // In gifski 1.34, quality initializes both motion and lossy quality.
        // Default features (including gifsicle lossy optimization) are disabled.
        // Writer must run concurrently: Collector's bounded queue applies backpressure.
        let canceled = Arc::new(AtomicBool::new(false));
        let writer_cancel = canceled.clone();
        let worker = std::thread::Builder::new().name("gifski-writer".into()).spawn(move || {
            let mut file = tempfile::NamedTempFile::new().map_err(|e| format!("无法创建 GIF 临时文件：{e}"))?;
            writer.write(file.as_file_mut(), &mut CancelProgress(writer_cancel))
                .map_err(|e| format!("gifski 编码失败：{e}"))?;
            Ok(file)
        }).map_err(|e| format!("无法启动 gifski 工作线程：{e}"))?;
        static SEQUENCE: AtomicU64 = AtomicU64::new(1);
        let id = SEQUENCE.fetch_add(1, Ordering::Relaxed).to_string();
        self.1.lock().map_err(|_| "无法访问取消标记")?.insert(id.clone(), canceled.clone());
        *active = Some(Session { id: id.clone(), width, height, count, duration_cs, ticks, next: 0, pending: Vec::new(), collector, canceled, writer: worker });
        Ok(id)
    }

    fn frame(&self, id: &str, index: usize, offset: usize, bytes: &[u8]) -> Result<(), String> {
        let mut active = self.0.lock().map_err(|_| "无法访问 gifski 编码任务")?;
        let job = active.as_mut().filter(|job| job.id == id).ok_or("gifski 编码任务已过期")?;
        let length = job.width * job.height * 4;
        if index != job.next || index >= job.count || offset != job.pending.len() || bytes.is_empty()
            || offset + bytes.len() > length {
            return Err("gifski 帧顺序或 RGBA 数据长度无效。".into());
        }
        job.pending.extend_from_slice(bytes);
        if job.pending.len() < length { return Ok(()); }
        let bytes = std::mem::take(&mut job.pending);
        let pixels = bytes.chunks_exact(4).map(|p| RGBA8::new(p[0], p[1], p[2], p[3])).collect();
        let tick = |i: usize| job.ticks.as_ref().map(|ticks| f64::from(ticks[i]))
            .unwrap_or_else(|| (i as f64 * f64::from(job.duration_cs) / job.count as f64).round());
        let last_delay = f64::from(job.duration_cs) - tick(job.count - 1);
        // gifski uses a nonzero first PTS as the last frame's delay. Supply the
        // same centisecond schedule as the existing encoder, including the tail.
        // Use an explicit offset so the final delay is not inferred differently.
        let pts = tick(index) / 100. + last_delay / 100. + 1e-9;
        job.collector.add_frame_rgba(index, ImgVec::new(pixels, job.width, job.height), pts)
            .map_err(|e| format!("gifski 无法接收第 {} 帧：{e}", index + 1))?;
        job.next += 1;
        Ok(())
    }

    fn take(&self, id: &str) -> Result<Session, String> {
        let mut active = self.0.lock().map_err(|_| "无法访问 gifski 编码任务")?;
        if !active.as_ref().is_some_and(|job| job.id == id) { return Err("gifski 编码任务已过期".into()); }
        active.take().ok_or_else(|| "gifski 编码任务已过期".into())
    }

    fn finish(&self, id: &str, abort: bool) -> Result<Vec<u8>, String> {
        let job = self.take(id)?;
        let complete = job.next == job.count;
        if abort { job.canceled.store(true, Ordering::Relaxed); }
        drop(job.collector); // signals end of input and unblocks the writer
        let joined = job.writer.join();
        if let Ok(mut flags) = self.1.lock() { flags.remove(id); }
        let result = joined.map_err(|_| "gifski 工作线程意外结束")?;
        if abort { return Ok(Vec::new()); }
        if job.canceled.load(Ordering::Relaxed) { return Err("任务已取消。".into()); }
        if !complete { return Err("gifski 输入帧不完整。".into()); }
        let file = result?;
        std::fs::read(file.path()).map_err(|e| format!("无法读取 gifski 成品：{e}"))
    }
}

#[tauri::command]
pub fn gifski_cancel(state: tauri::State<'_, EncoderState>, id: String) -> Result<(), String> {
    if let Some(flag) = state.1.lock().map_err(|_| "无法访问取消标记")?.get(&id) {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub async fn gifski_begin(app: tauri::AppHandle, width: usize, height: usize, count: usize, duration_cs: u32, delays: Option<Vec<u32>>, repeat: Option<i32>, quality: Option<u8>) -> Result<String, String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || app.state::<EncoderState>().begin_timed(width, height, count, duration_cs, delays, repeat, quality))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn gifski_frame(app: tauri::AppHandle, request: Request<'_>) -> Result<(), String> {
    use tauri::Manager;
    let id = request.headers().get("x-gifski-session").and_then(|h| h.to_str().ok()).ok_or("缺少 gifski 任务 ID")?.to_owned();
    let index = request.headers().get("x-gifski-index").and_then(|h| h.to_str().ok()).and_then(|s| s.parse().ok()).ok_or("缺少 gifski 帧序号")?;
    let offset = request.headers().get("x-gifski-offset").and_then(|h| h.to_str().ok()).and_then(|s| s.parse().ok()).ok_or("缺少 gifski 数据偏移")?;
    let InvokeBody::Raw(bytes) = request.body() else { return Err("gifski 需要 RGBA 原始帧。".into()); };
    if bytes.len() > 64 * 1024 { return Err("gifski 数据块过大。".into()); }
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || app.state::<EncoderState>().frame(&id, index, offset, &bytes))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn gifski_finish(app: tauri::AppHandle, id: String, abort: bool) -> Result<Response, String> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || app.state::<EncoderState>().finish(&id, abort).map(Response::new))
        .await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rgba_stream_preserves_dimensions_colors_and_timeline() {
        for duration in [20, 6] {
            let encoder = EncoderState::default();
            let id = encoder.begin(630, 8, 3, duration).unwrap();
            let colors = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]];
            for (index, color) in colors.iter().enumerate() {
                let pixels = color.repeat(630 * 8);
                encoder.frame(&id, index, 0, &pixels[..123]).unwrap();
                encoder.frame(&id, index, 123, &pixels[123..]).unwrap();
            }
            let bytes = encoder.finish(&id, false).unwrap();
            let mut options = gif::DecodeOptions::new();
            options.set_color_output(gif::ColorOutput::RGBA);
            let mut decoder = options.read_info(bytes.as_slice()).unwrap();
            assert_eq!((decoder.width(), decoder.height()), (630, 8));
            let mut delay = 0;
            let mut frames = 0;
            while let Some(frame) = decoder.read_next_frame().unwrap() {
                delay += u32::from(frame.delay);
                assert_eq!(&frame.buffer[..4], &colors[frames]);
                frames += 1;
            }
            assert_eq!(frames, 3);
            assert_eq!(delay, duration);
        }
    }

    #[test]
    fn workshop_variable_timeline_and_finite_repeat() {
        let encoder = EncoderState::default();
        let id = encoder.begin_timed(800, 4, 3, 24, Some(vec![7, 13, 4]), Some(3), Some(100)).unwrap();
        for (i, rgba) in [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]].iter().enumerate() {
            encoder.frame(&id, i, 0, &rgba.repeat(800 * 4)).unwrap();
        }
        let bytes = encoder.finish(&id, false).unwrap();
        let mut decoder = gif::DecodeOptions::new().read_info(bytes.as_slice()).unwrap();
        assert_eq!((decoder.width(), decoder.height()), (800, 4));
        assert_eq!(decoder.repeat(), gif::Repeat::Finite(3));
        let mut delays = Vec::new();
        while let Some(frame) = decoder.read_next_frame().unwrap() { delays.push(frame.delay); }
        assert_eq!(delays, [7, 13, 4]);
    }

    #[test]
    fn cancellation_stops_progress_and_releases_session() {
        use gifski::progress::ProgressReporter;
        let encoder = EncoderState::default();
        let id = encoder.begin(8, 8, 3, 20).unwrap();
        let flag = encoder.1.lock().unwrap().get(&id).unwrap().clone();
        let mut reporter = CancelProgress(flag.clone());
        assert!(reporter.increase());
        flag.store(true, Ordering::Relaxed);
        assert!(!reporter.increase());
        encoder.finish(&id, true).unwrap();
        assert!(encoder.1.lock().unwrap().is_empty());
        let next = encoder.begin(8, 8, 3, 20).unwrap();
        encoder.finish(&next, true).unwrap();
    }

    #[test]
    fn rejects_invalid_frames_and_releases_aborted_session() {
        let encoder = EncoderState::default();
        assert!(encoder.begin(0, 8, 3, 20).is_err());
        assert!(encoder.begin(630, 8, 3, 3).is_err());
        let id = encoder.begin(630, 8, 3, 20).unwrap();
        assert!(encoder.frame(&id, 1, 0, &[0; 4]).is_err());
        encoder.finish(&id, true).unwrap();
        let id = encoder.begin(630, 8, 3, 20).unwrap();
        assert!(encoder.finish(&id, false).is_err());
    }
}
