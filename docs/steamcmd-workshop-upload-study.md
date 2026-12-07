# SteamCMD 上传 Workshop 学习记录

日期：2026-12-05（Asia/Shanghai）。承接现有 Workshop 上传调查。本轮只研究文档，未下载或启动 SteamCMD、未登录或上传，未修改 Steam Artwork Tool 源码。

## 1. 来源及已确认能力

用户指定的 [SteamCMD 下载说明](https://developer.valvesoftware.com/wiki/SteamCMD#Downloading_SteamCMD)本轮直接读取进入“Making sure you're not a bot!”验证页，没有取得正文，也没有绕过验证。不能声称已阅读全文。

关键上传依据采用 [Valve 官方 Workshop 实现指南的 SteamCMD 章节](https://partner.steamgames.com/doc/features/workshop/implementation#SteamCmd_Integration)。它明确提供 workshop_build_item 与 VDF 创建/更新方式，并将 SteamCMD 定位为测试用途。下载或启动工具本身不会自动赋予某个应用的发布权限。

这条路径可作为正规创建流程对照，**尚未验证能恢复五图 Workshop Showcase**。

## 2. 与旧网页技巧的区别

| 项目 | 旧网页控制台方法 | SteamCMD 官方文档流程 |
|---|---|---|
| 入口 | Artwork 网页及其 multipart 表单 | SteamCMD 的 workshop_build_item |
| 类型参数 | 修改 consumer_app_id、file_type | 文档 VDF 不列这两个网页字段，不应照搬 |
| 上传对象 | 通过图片上传页尝试创建 Workshop 项目 | 目标应用的内容目录及独立预览 |
| 新建/更新 | 依赖网页上下文及 ID | publishedfileid=0/省略为新建；已有 ID 为更新 |
| 成功证据 | 需区分 HTTP 跳转、业务状态和作品分类 | 成功后 VDF 写回 PublishedFileId；仍需检查作品详情与展示 |
| 权限 | 网页允许的创建上下文 | 目标应用配置及账户的正常发布权限 |

官方示例中的 appid=480 是示例值，不能证明任何账号都可借其发布装饰文件。拥有游戏也不自动证明该应用允许使用通用上传器投稿。应先按目标游戏的官方内容规范确认适用性。

## 3. 手动上传的准备与步骤

以下是未来人工操作说明，**不是本轮执行记录**。

1. 用户在自己浏览器阅读指定 Wiki，通过其 Windows 官方下载入口取得 SteamCMD，并放入独立目录，例如 E:\SteamCMD；不要覆盖 Steam 安装目录或项目目录。本轮未核实下载链接正文，因此不补写未经核实的下载直链。
2. 选择确实允许本人投稿的应用，并准备一个合规的小型测试项目。先用标准小 PNG 作预览，验证普通创建；暂不引入 HEX21、长 GIF 或五图批量变量。
3. 内容与预览分开准备，例如 E:\WorkshopTest\content 为实际可订阅内容，E:\WorkshopTest\preview.png 为预览。contentfolder 是目录，不是 GIF 文件路径。
4. 将下面的 VDF 模板存为 E:\WorkshopTest\item.vdf，替换 TARGET_APP_ID；此处只在 Markdown 内给出模板，未创建可执行测试配置。
5. 由用户本人在本机启动 SteamCMD 并完成登录。可按 [Steamworks 登录说明](https://partner.steamgames.com/doc/sdk/uploading)使用下列无密码命令，再在程序提示时自行输入密码/Steam Guard；不要向助手提供密码、验证码或配置中的登录令牌。

```text
steamcmd.exe +login YOUR_LOGIN_NAME
```

6. 确认文件、目标应用、私密状态和一次测试写入范围后，才在 SteamCMD 提示符执行：

```text
workshop_build_item "E:\WorkshopTest\item.vdf"
```

7. 保存业务结果与生成 ID，核对作品页面；没有明确结果时先查日志，不自动重试。完成后 quit。首次启动/登录和真正上传是不同操作，当前研究指令不授权它们。

VDF 模板：

```text
"workshopitem"
{
    "appid"          "TARGET_APP_ID"
    "publishedfileid" "0"
    "contentfolder"  "E:\WorkshopTest\content"
    "previewfile"    "E:\WorkshopTest\preview.png"
    "visibility"    "2"
    "title"         "Private Workshop protocol test"
    "description"   "Private diagnostic item."
    "changenote"    "Initial diagnostic upload"
}
```

其中 visibility=2 是私密，可见性枚举见 [官方 ISteamRemoteStorage 文档](https://partner.steamgames.com/doc/api/ISteamRemoteStorage#ERemoteStoragePublishedFileVisibility)。

创建成功后不要把 VDF 中的新 ID 再改回 0 来“重试”，否则可能创建另一个物品。后续使用同一应用和该 ID 是更新操作；不要填入此前 Artwork 的 ID 来尝试转类，也不要误填现有正式项目的 ID。

## 4. 为什么需要内容目录与预览文件

[ISteamUGC](https://partner.steamgames.com/doc/api/ISteamUGC)将项目内容与主要预览分别设置。把五张 GIF 都放进 contentfolder 只代表一个物品的内容，不能据此得到五个 Showcase 格子；五个格子需要各自可选的物品。

展示与否还取决于预览处理、项目类型、审核和展柜选择器。把 GIF 作为下载内容不意味着工坊展柜会拿它当动态封面。文档列出 GIF 预览支持也不能保证 HEX21 文件、任意长图、透明度与原动画被保留。私密项目不能在某些公开展柜中选取，也不能直接解释为分类失败。

因此先验证“一个普通项目能创建并取得 ID”，再研究动画预览；最后才考虑五个独立项目。未成功前不要批量发布。

## 5. 结果与错误的判读

官方指南列出 Workshop_log.txt 和 workshopbuilds/depot_build_<appid>.log 等记录位置；实际位置以运行环境与工具输出为准。只摘取非敏感错误码、阶段、ID，不传完整配置/日志或登录资料。

| 结果 | 能说明什么 | 不能说明什么 |
|---|---|---|
| VDF 回写新 ID且业务成功 | 创建/上传流程取得项目标识 | 动画、长图及展柜已成功 |
| 新 ID 详情为 Community | 分类目标达成 | 展柜能显示原样 GIF |
| 权限/应用配置失败 | 当前账户或应用流程不适用/未满足条件，需按具体错误核对 | SteamCMD 上传普遍失效 |
| 预览失败 | 需检查该流程的格式、大小、配额等 | 必须换 HEX 字节或猜隐藏参数 |
| 超时/无明确结果 | 需要核对日志及是否已有 ID | 可直接再次新建 |

对本项目最有价值的测试是：在具有发布权限、内容合规的应用下，用户本人完成一次私密标准项目上传；若成功得到 Community ID，而网页方法失败，才能进一步支持“创建路径/上下文差异”的判断。若选错应用或权限不足，失败没有这样的鉴别力。

## 6. 当前判断

SteamCMD 是 Valve 有文档支持的 Workshop 创建/更新测试路径，值得研究。**它还不是已经验证可用的五图修复。** 下一步缺少的关键信息是目标应用及其投稿权限、合法测试内容、单物品预览是否保留动画。不能仅把旧 consumer_app_id=480 复制到 VDF 就宣布解决。

本轮没有实际上传；关于五图 Showcase，结论仍为：**暂未找到可验证的解决方式。**

