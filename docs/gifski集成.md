# gifski 集成（0.3.0）

本次只增加视频 GIF 编码选择，保留 gifenc 旧编码、GIF 原生索引裁切及后续压缩入口。默认仍为原有编码器。MP4 和 WebM 使用相同的 WebView2 解码、drawCrop 和抽帧时间表；gifski 不负责视频解码，也没有引入 FFmpeg。

## 实现

gifski 1.34.0 以 Rust 库直接链接，关闭默认特性：不包含 CLI、PNG 解码、gifsicle 有损优化或 FFmpeg。Settings 使用 quality=100、fast=false、width/height=None，避免编码阶段再次缩放。quality=100 同时初始化该版本的 motion_quality 和 giflossy_quality 为 100。

前端通过二进制 IPC 顺序提交裁切后的 RGBA 帧，每块最多 64 KiB，并校验帧序号和块偏移，避免本机 WebView2 处理整帧大请求体时出现等待。初始化、帧处理和结束操作均在后台执行。Rust Collector 与 Writer 在不同线程运行，有界队列对抽帧施加背压，避免前端累计保存所有帧；Writer 写入临时文件，结束后读取成品并清理。失败时关闭输入并回收线程与临时文件。GIF 原生导出完全不经过此接口。

gifski 采用单次高质量编码，不根据文件大小自动重试、降低帧率或降低质量。GIF 格式的调色板和透明度限制仍存在。用户选择的采样帧率适用于两种视频编码器；旧编码器仍保留既有的超限降色/降帧重试。默认 15 fps，可选 1–50 fps、最长 20 秒；以 GIF 百分之一秒时间单位排帧，每帧至少 0.02 秒，以匹配 gifski 的最小延时。最后一帧延时通过 gifski 的首 PTS 偏移约定明确指定。

## 许可

项目此前没有顶层 LICENSE。项目所有者已明确选择按 AGPL 兼容方式分发并提供完整对应源码。本版为自有代码声明 AGPL-3.0-or-later；第三方原有 MIT、Apache 等署名和许可保留。

- [gifski 1.34.0 上游对应提交](https://github.com/ImageOptim/gifski/tree/1060eab4500a20f27e2fa3ab7e85473d0e921cbd)：AGPL-3.0-or-later，许可证保存在 licenses/gifski-LICENSE.txt。
- imagequant 4.4.1：GPL-3.0-or-later 及原 pngquant 许可，完整声明保存在 licenses/imagequant-COPYRIGHT.txt。
- 组合分发遵守 [GNU AGPL 第 13 节的 GPLv3 组合条款](https://www.gnu.org/licenses/agpl-3.0.html#section13)。源码包与安装包/便携包同时交付，包含自有源码、锁定的依赖源码、构建配置和说明。下游再次分发时也应一并提供对应源码和许可。
- 其他新增依赖的原始声明已追加到 THIRD-PARTY-NOTICES.txt。gif-dispose 5.0.1 上游包未包含独立 LICENSE 文件，其 Cargo.toml 声明 MIT OR Apache-2.0；保留原始作者、仓库地址及源码包内的原始元数据。

## 针对性验证

Rust 流式编码检查覆盖分块输入、输出 630 px 宽度、颜色、正常及最小帧延时、总时长，以及错误帧与中止任务的清理。

实际 Windows/WebView2 导入本地 Black Hole MP4 和 WebM，正常切换两种编码器并读取生成的 GIF。MP4 两者均为 630×944、16 帧、1.63 秒，旧编码器 929,912 字节，gifski 2,561,370 字节；WebM 两者均为 630×944、17 帧、1.67 秒，分别为 967,249 和 2,733,523 字节。gifski 没有为了匹配旧文件大小而降质。将生成的 GIF 再导入原生裁切入口，逐帧延时数组保持一致。
