# Steam 验证记录

此文件为历史记录。2026-11-30 起的链接导入已改为 Steam.Style API，不再使用本文旧版的 Steam 页面解析或商品接口获取方案。当前使用方法见 README。本次更换按用户要求未额外执行测试或验收。

2026-11-18 的开发验收补充见文末。以下保留初次调研时的观察记录。

调研与验证日期：2026-11-17 至 2026-11-18（北京时间）。证据分为直接观察、参考资料和待验证结论。

## 展柜与上传

在[公开 Steam 资料页](https://steamcommunity.com/id/SteamDesigns)观察到两种展柜；从 [Steam 资料页 CSS](https://community.fastly.steamstatic.com/public/css/skin_1/profilev2.css)读取到以下规则：

- 主图外层 `.screenshot_showcase_primary` 为 `width:508px`、`max-width:calc(83% - 7px)`、尾侧外边距 7 px；侧栏外层 `.screenshot_showcase_rightcol` 为 `width:102px`、`max-width:17%`。
- 单图变体 `.screenshot_showcase_primary.single` 为宽 100%、最小高度 100 px、尾侧外边距 0；不等于成品固定高度或 630 px 的直接证明。样式还包含空槽高度，因此不能从空槽反推已上传图像的高度。
- 宽屏动态背景存在随容器宽度和 1920 px 的两条规则；静态背景有居中及顶部偏移规则。背景原点、展柜顺序、主题、宽窄布局和素材展示模式都会影响对齐，不能把样式中的某一个偏移当成通用源图裁切坐标。

[社区上传实测](https://steamcommunity.com/sharedfiles/filedetails/?id=748624905)支持 506/100（同高）及 630 的成品宽度；[DryreL](https://dryrel.com/steam/background-cropper/)使用 9 px，[ArtworkLoop](https://artworkloop.com/guide)描述为 8 px。官方样式中的 7 px 是**外层**间距。同一份 CSS 的 .screenshot_showcase_screenshot 声明了 1 px 边框；在主侧图均使用该边框、容器宽度未被响应式限制时，内宽推算为 506/100 px，内边到内边间距为 7+1+1=9 px。尚未测量实际图片矩形。暂用产品基准 9 px。高度档位、背景锚点、窄窗/主题及各版式下的成品实际可见区域均需实测后定稿。

[Steam 官方 Artwork FAQ](https://help.steampowered.com/en/faqs/view/53FC-FF49-3C78-D019)说明了游戏社区中心入口以及作品要求；该页面没有公布资料展柜尺寸或数字上传限制。匿名打开[个人资料 Artwork 上传表单](https://steamcommunity.com/sharedfiles/edititem/767/3/)会跳转到登录。5 MB 目前只有[社区报告](https://steamcommunity.com/sharedfiles/filedetails?id=3331215953)，不能视为 Valve 验证成功。上线前记录登录后表单显示的文件类型和上限，用自制素材实测实际字节边界、长图裁切及 GIF 展示。应用的检查值用十进制字节，建议 4,800,000 字节以下。

上传指导的草稿流程：用户在浏览器登录 Steam、选择合乎官方要求的素材，依文件名顺序分别上传。普通展柜先主图后侧图；到「编辑个人资料 → 展柜」选择 Artwork Showcase，将主图放在大槽、侧图放在右侧，再保存。精选展柜选择 Featured Artwork Showcase 并放入单张。显示错误时先检查展柜类型、槽位、两图同高和体积；条目不可选时检查审核、可见性与展柜资格。长图控制台做法只列为未验证的社区参考，不能承诺有效；不在软件内执行。

## 固定样例与原始文件

两个指定链接均用匿名 GET 实际取得 HTML（2,294,988 / 2,295,145 字节）；Reward ID 可直接从路径最后一段得到。检查收到的 HTML，未发现 `community_item_data`、`item_image_large` 或 `item_movie_mp4`。这说明不能依赖初始 HTML 直接提取这两个样例的原始地址。

本轮用 [Steam Style 的 459033 目录条目](https://api.steam.style/item/459033)与 [78810 目录条目](https://api.steam.style/item/78810)交叉定位资源；它标记了完整/缩略版本。随后从 Steam 自己的 Akamai CDN **下载完整文件，三个均 HTTP 200**。验证使用文件头、尺寸字段及实际字节；目录仅用于这次核对，产品不调用它。验证时 Fastly 同路径超时，因此不能把某个 CDN 主机不可达误判成商品不存在。

| Reward / App ID | 商品与原始文件 | 实际结果 |
|---|---|---|
| [459033](https://store.steampowered.com/points/shop/c/backgrounds/reward/459033) / 4374420 | Pitaya Pink，[静态原始 JPG](https://shared.akamai.steamstatic.com/community_assets/images/items/4374420/11902ae675f639bbe73d8cc12caca9691d4d477e.jpg)。目录标注平铺。 | 512×512，60,178 字节；Windows 图像库打开成功。平铺图就是该条目的大图素材，不能仅因分辨率小判定为缩略图。 |
| [78810](https://store.steampowered.com/points/shop/c/backgrounds/reward/78810) / 1263950 | Black Hole，[完整 MP4](https://shared.akamai.steamstatic.com/community_assets/images/items/1263950/248954cba9bc08b6e16c676f5c1814ff823af907.mp4) | 1920×1200，2,651,040 字节，H.264（avc1），容器时长约 1.685 s。 |
| 同上 | Black Hole，[完整 WebM](https://shared.akamai.steamstatic.com/community_assets/images/items/1263950/4d466f77edf3265a253fba79d47bc91a37e34920.webm) | 1920×1200，2,155,887 字节，VP9（V_VP9）。 |

SHA-256（上表顺序）：

```text
d918861799ac42107b46bfb9c3583853c57dbdea882d2156e2a320d2ca6c3dd3
cc98e13a7c1cf02189e9a64c960ea0e89b7e0b43342ccd97611e6a144568fe5f
1464583e930c346a1db34a46d94fdc76d56d24a4845848973dddbe4368832b5b
```

哈希用于追踪本轮样本；如果未来 Steam 换源，需重新取证。视频只核验了容器中的流信息和文件头，未用目标应用解码、预览或转 GIF。

## 解析路线与未通过条件

1. 解析 URL 而非全文搜索数字。要求 HTTPS、主机精确匹配 `store.steampowered.com`、路径在 `/points/shop/` 下且以 `/reward/<十进制 uint32>` 结束（可容纳 `/c/backgrounds`、`/app/<appid>` 与 `/cluster/...`）。验证定义里的 ID 及背景类别，不用路径或扩展名猜类型。
2. 在可直连的 Windows 浏览器无痕窗口打开两条指定链接，观察公开页面实际发出的只读请求。按 [SteamTracking 的 Steam 协议快照](https://github.com/SteamTracking/Protobufs/blob/master/webui/service_loyaltyrewards.proto)核对候选 `ILoyaltyRewardsService/QueryRewardItems/v1/` 或 `BatchedQueryRewardItems/v1/`，请求字段 `definitionids`（Protobuf 字段 11）。本轮试了常规查询参数、`input_protobuf_encoded` 和批量 `input_json`；本机请求遇到连接重置或超时，没有收到完整 Steam API 响应。因此是**候选接口**；没有证据证明其在目标环境允许免 Key/免登录，也不能把连不上判定成接口拒绝。复测记录请求方法、URL、必要公开参数、HTTP/Steam 结果与响应结构，不保存登录态。
3. 预期在相同 Reward ID 的定义中读取 App ID、类别及原始字段。静态从 `community_item_data.item_image_large` 取，动态从 `item_movie_mp4` / `item_movie_webm` 取；忽略 `*_small`、动图封面及页面缩略图。若字段是相对文件名，按照实测的 Steam CDN 规则拼接 `community_assets/images/items/<appid>/<filename>`。名称及标记仍要用实际 Steam 响应核实。
4. 满足条件是：在全新匿名会话中仅访问 Steam/其 CDN，分别得到对应商品的完整原文件，并能在本机打开。保存脱敏的最小结构作为回归夹具；不在应用里硬编码两条样例的文件地址或要求用户提供密钥。若只读接口不可用，另验证页面实际请求或嵌入的数据；仍无匿名路径则明确记录阻塞，不能用第三方目录遮盖结果。

## 2026-11-18 桌面版本实际回归

使用 Tauri 桌面程序首页，按顺序粘贴两条原始商品链接并点击导入。实际 Rust 实现读取 Steam 页面和匿名商品定义接口，以定义中的 Reward ID、类别和素材字段确定地址。本轮无需登录、Key 或第三方目录。

| 链接 | 实际导入结果 |
|---|---|
| 459033 | Pitaya Pink JPG，512×512，58.8 KiB，Steam 返回平铺标记。 |
| 78810 | Black Hole，同时获取 MP4 和 WebM，选用 MP4，1920×1200，2.53 MiB，WebView2 读取的视频时长约 1.63 秒。 |

从第二个商品导入的视频生成并通过原生另存为保存 GIF ZIP，再解包读取。主图 506×384，630,229 字节，侧图 100×384，156,347 字节。均为 24 帧，两份帧延时数组相同，总时长 1630 ms，ZIP CRC 检查通过。

同一轮独立 Rust 命令行探针重试仍遇到连接超时，其中动态商品页面能返回 HTML，但没有对应素材字段。因此当前确认的是上述桌面实际运行结果，网络可用性仍会影响导入。命令行回归示例已随源码提供，可在后续环境复测。
