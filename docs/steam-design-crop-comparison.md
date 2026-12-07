# Steam.Design 裁切流程对照与窗口行为更新

核对日期：2026-12-07。目标项目：`E:\steamart`。研究对象为 Steam.Design 公开源码；未将线上实际转换结果冒充为已经验证的结果。

## 结论

指定的 1920×1080 WebM 在默认 1920 页面、100% 缩放下，本项目的精选、普通双图裁切几何与 Steam.Design 一致。没有找到“本项目多向下偏移了一段”的证据，也没有在对方公开转换代码中找到自动去除黑边的逻辑，因此本次不盲目移动顶部或统一裁掉 24 px。

先前检测到的是浏览器解码画面的底部黑行，不能单凭这个结果确认编码源自身损坏，也不能确认 Steam 近期更新引起异常。独立解码器对照仍待完成。

## 来源与范围

- [裁切请求与锚点](https://github.com/sapic/sapic/blob/master/src/stores/index.ts)
- [静态图片裁切实现](https://github.com/sapic/sapic/blob/master/src/utils/cropImage.ts)
- [视频转换与裁切滤镜](https://github.com/sapic/sapic/blob/master/src/components/pages/converter/convert.ts)
- [视频转换行](https://github.com/sapic/sapic/blob/master/src/components/pages/converter/ConvertRow.tsx)
- [背景预览](https://github.com/sapic/sapic/blob/master/src/components/pages/index/ImagePreview.tsx)

本次通过公开 raw 文件下载核对，上述 master 链接可继续变化。对照文件的 SHA256 另见本报告末尾。源码不等于线上部署版本；本轮没有向 Steam.Design 发送用户本地素材或执行 Steam 上传。

## 逐项比较

| 环节 | Steam.Design 公开实现 | 本项目 | 判断 |
| --- | --- | --- | --- |
| 精选定位 | 中线左移465，顶部256，宽630 | 默认1920页面、100%时相同 | 指定素材一致 |
| 普通双图 | 主图506、侧图100，两者横坐标相差515 | 506 + 9间隔 + 100 | 指定素材一致 |
| 高度 | 请求最多2000，实际截到素材底部 | 可用显示高度减256，上限2000 | 指定素材同为824 |
| 视频空间 | 先把大于1920宽的视频缩至1920，再裁切 | 页面默认1920，换算回源矩形并缩放输出 | 1920素材一致；常见4K视频默认几何等价 |
| 非默认尺寸 | 视频不放大到超过原宽；静态图片按原像素裁切 | 提供页面宽度换算，小视频可能放大，静态高分辨率可能缩小 | 有明确策略差异，不应宣称所有素材完全一致 |
| 解码与编码 | FFmpeg WASM；转换行默认输出MP4 | WebView2视频解码、Canvas取帧，再编码GIF | 有实质差异，需独立解码排查黑行 |
| 去黑边 | 已检查的转换滤镜仅缩放、按矩形裁切，未见cropdetect或自动删除底部黑行 | 未自动识别有效内容底部 | 不能认为对方已有去黑边修复 |
| 平铺 | 512×512图有专门平铺裁切路径 | 普通双图支持平铺；精选仍使用非平铺裁切 | 精选平铺不是完整兼容实现，与当前WebM无关 |
| 五图 | 上述标准下载请求不包含本项目的五图模板 | 独立画布、居中适配、横向五切片 | 不能套用单/双图256px锚点 |

## 指定素材的数值复核

素材：`124bf94415accfef96f86cbbe566e42374d53b76.webm`，1920×1080，4.417秒。

- 精选源矩形：`(495,256,630,824)`。
- 普通主图：`(495,256,506,824)`；侧图：`(1010,256,100,824)`。
- 上一轮本机浏览器测试中，精选和普通主图预览分别与直接裁切上述源区域的像素完全一致。
- 抽查0.5、1.5、2.5、3.5秒，源画面Y=1060–1079的RGB均为0。默认裁切包含这20行；Y≈1056附近还有过渡行。
- Steam.Design的高度裁切规则也会把这段区域包含进来；这是源码推导，尚未实际运行它的独立FFmpeg转换以确认输出像素。

下一次最有价值的测试：在独立FFmpeg解码器中读取同一文件的同一时间点，与WebView2对照最后32行。若两者相同，可排除WebView2特有的解码偏差；若不同，则应优先定位解码环境，而不是改变裁切锚点。再将同一背景的MP4与WebM对照，可区分格式版本差异。

## 窗口行为

本次新增默认“点击×最小化到任务栏”；设置页可改成“退出软件”，选择沿用现有本地设置存储，在启动时同步到原生窗口处理。最小化保留进程和任务，并可从任务栏恢复；另提供独立的“退出软件”按钮。

原生窗口默认拦截关闭请求，前端尚未加载时也采用最小化；保存失败会显示错误。没有加入托盘隐藏行为。

## 验证与交付

已通过：TypeScript/Vite生产构建、Tauri release构建；1920与4K视频默认裁切数值对照；桌面设置回归（主题、下载位置、ZIP/GIF保存、重名编号、关闭方式切换及页面重载持久化）。

独立桌面实例实测：默认点击标题栏×，窗口最小化且进程保持；从任务栏对应窗口恢复后，在设置界面选择退出软件，再点×，进程以0正常退出；使用相同测试配置重启，保存的退出选项仍然有效，原生关闭快捷键使进程以0退出。

最终运行入口：`E:\steamart\build\SteamArtworkTool.exe`，11,864,064字节。交付时仅删除同目录已被新版替代的`SteamArtworkTool-Assessment.exe`、`SteamArtworkTool-Compression.exe`。源码、用户素材、许可与Gifsicle配套目录保留。release目录没有独立历史发布文件。

裁切计算文件未修改。关闭行为相关代码：src/settings.ts、src/settings-page.tsx、src/main.tsx、src-tauri/src/main.rs；回归脚本：scripts/settings-smoke.mjs。

## 公开源码文件校验

- `convert.ts` SHA256：`a28f78332166a44ee1ffc3f12f89c79d90abee189f31a041f64a128c7d25048d`
- `ConvertRow.tsx` SHA256：`43b867efd111a16463eb55a1b4d7e528b704cb49ae1e50935efe3ff93d668d0e`
- `cropImage.ts` SHA256：`7d08e1288e8164c94037305af0683ecf76f755a92c62d9738f7979e7d8cbe254`
- `ImagePreview.tsx` SHA256：`a3f600cf1acb76a5043f2234c633c5ade52dac08727273d0a0112a87ed1ab7b2`
- `index.ts` SHA256：`814012742975bbe3c79c6efa09f2e49bd33147ebfadba3e5357d72ad62eb294f`
