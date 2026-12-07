# Steam Workshop Showcase 上传方式专项调查

阶段说明：第 1–8 节为初版公开资料调查；用户后来授权的 Edge 实查及一次私密诊断上传见第 9 节。最新结论与实际执行记录以第 9 节为准。

调查日期：2026-12-02（Asia/Shanghai）。项目背景：E:\steamart。范围：公开资料、匿名入口、公开源码及扩展包静态检查；不登录 Steam、不执行上传、不修改现有项目功能。

## 1. 结论与确认程度

**暂未找到可验证的解决方式。**

- 用户于 2026-12-02 报告：旧入口 /sharedfiles/edititem/767/3/，consumer_app_id=480、file_type=0、visibility=0，FormData 正确但结果进入 Artwork；GIF 小于 5 MiB、尾字节 0x21，协议已接受。这是本次事件的一手用户报告，本调查没有独立复现，也没有用户请求包、响应或新旧物品 ID 可核对。
- 未找到能够同时证明“2026-12-02 更新以后发生、不同用户独立复现、由 Workshop 被归为 Artwork”的公开证据链。**普遍性未确认；与当日更新的因果关系未确认。** 搜索未命中不能证明没有其他人遇到问题。
- 可检查到的最新工具仍主要使用同一组 480/0 参数。扩展有重建表单的实现差异，但没有找到本次更新后的成功记录。
- 官方 Workshop 创建流程存在；其可用性不等于“任意账户都能把五张装饰 GIF 变成旧式长图 Workshop Showcase”。应用发布权限、内容要求、预览图和资料展柜展示还需分别验证。
- 不提供臆测修复代码。无需因此改动制作、切片、压缩、HEX21 或现有上传引导。

证据等级：A＝官方文档/直接静态源码；B＝有明确日期的社区自述；C＝无日期工具说明/历史教程；D＝待实测假设。本次没有“更新后上传并进入目标展柜成功”的证据。

## 2. 近期报告检索与日期核查

检索范围包括 Steam Community 指南与评论、r/SteamArtworkProfiles、GitHub 仓库与 issue、工具网站。重点窗口为 2026-11-25 至调查当日，另回溯旧方法来源。未把未来日期页面当作已发生证据。检索词包括：

- Steam workshop artwork upload broken December 2026
- site:reddit.com/r/SteamArtworkProfiles workshop upload after:2026-11-25 before:2026-12-04
- site:steamcommunity.com workshop artwork Dec 2 2026
- consumer_app_id 480 broken；workshop uploads as artwork
- workshop showcase not working 2026；SteamArtworkHubEssentials；Showcase Maker；Steam Profile Tools

搜索结果存在旧文近日抓取、相对日期与绝对日期不一致的情况。以下优先保留正文绝对日期；“抓取于今天”不是发帖或成功日期。

| 来源 | 发布/更新日期与事件日期 | 实际证据及限制 |
|---|---|---|
| 用户本次报告 | 事件自述为 2026-12-02；无公开链接 | 与目标症状直接一致，但仅一个环境，未独立复现 |
| [Upload Animated Workshops](https://steamcommunity.com/sharedfiles/filedetails/?id=1717371438) | 正文显示发布 2019-04-19，更新 2022-08-03 | 使用 /workshop/edititem/767/3 和 480/0；标题 WORKING 不能证明今天成功 |
| [Upload Workshops Larger Than 2 MB](https://steamcommunity.com/sharedfiles/filedetails/?id=1863565334) | 评论明确有 2021-08-18、2024-04-06；另有 Jan 20 无年份，不强行定年 | 讨论的是旧 file_type=11/241100 等变体，不能作本次 file_type=0 故障旁证 |
| [Upload UNOPENABLE Workshops](https://steamcommunity.com/sharedfiles/filedetails/?id=2270392437) | 入口去 Artwork 的评论是 2021-09-16；另有 2024-10-19、2025-06-18 失败和 2025-08-18 成功评论 | “跳去 Artwork”早已出现，且属于 dummy/collection 历史教程；成功与失败语境不一致 |
| [Reddit：某个 GIF 在 Workshop 不正常](https://www.reddit.com/r/SteamArtworkProfiles/comments/1v9vi6r/why_does_a_particular_gif_for_a_workshop_wont_work/) | 搜索正文给出 2026-07-29；原页仅显示约四个月前 | 使用同一 480/0；描述展示效果差异，不能判为本次服务端分类问题 |
| [Reddit：新手询问 Artwork](https://www.reddit.com/r/SteamArtworkProfiles/comments/1xd8gs3/am_new_to_steam_artworks_and_i_have_a_question/) | 页面索引为上月，无核实到的绝对日 | 推荐扩展并自述有效，但未证明本次更新后的 Workshop 上传 |
| [Essentials 官方版本元数据](https://addons.mozilla.org/api/v5/addons/addon/steamartworkhubessentials/) | 当前包 1.0.7，文件创建 2026-11-14T13:33:38Z | 早于事件；版本更新不等于分类修复。版本历史搜索缓存还曾给出 1.0.6，采用直接 API/包结果 |
| [Toolkit 提交](https://github.com/lannahirave/steam-artwork-simplifier/commit/3f81044490a22b423582c3917eb9fa898028531a) | 2026-10-31T19:05:59Z | 增加批量表单上传；不是 12 月 2 日后的修复。检查该仓库 all-state issue 列表，仅见旧 UI PR，未见本次故障记录 |
| [Showcase Maker](https://showcasemaker.com/en/app)、[DYP](https://designyourprofile.com/guides/workshop-showcase-without-owning-a-game)、[Steam Profile Tools 网页](https://s.uk.cd/connect.php) | 页面未给出可核实的修复发布日期；本次于 2026-12-02 读取 | 仍显示旧参数，不能以网站在线或控制台勾号证明服务器接受 |

未找到明确说明本次分类变化的 Valve 公告。泛指游戏更新、Workshop 浏览界面改版、GIF 缩放/不同步、上传频率限制的报告，均不算本次事件的直接证据。本次只访问可公开检索页面，没有检查私有 Discord、登录后评论或未收录内容。

## 3. 官方入口、类型与创建流程

### 3.1 网页入口

1. [现用 sharedfiles/edititem/767/3/](https://steamcommunity.com/sharedfiles/edititem/767/3/)：匿名访问返回 Steam 登录页，因此本次不能核实登录后的当前 DOM、表单 action 或执行脚本。不要把静态教程当作当前表单实测。
2. [历史 workshop/edititem/767/3](https://steamcommunity.com/workshop/edititem/767/3)：历史指南确实引用；匿名访问同样进入登录。**未证实是不同创建后端，也未证实可以修复分类。** 只值得在用户本人已登录浏览器中做不提交的重定向/action 对照。
3. 游戏自己的 Workshop 页面、游戏内编辑器/官方 SDK uploader：应从所拥有且有发布权限的游戏的“创建/发布”入口进入。各游戏流程不同；浏览 Workshop 或创建 collection 并不等于创建普通 Community 项目。没有发现通用的、官方承诺用于五张装饰 GIF 的网页版创建入口。
4. [Artwork 官方 FAQ](https://help.steampowered.com/en/faqs/view/53FC-FF49-3C78-D019)：该官方地址本次解析未返回正文，不依它推断最新字段、大小或分类规则。

### 3.2 服务端类型与可见性

[官方 EWorkshopFileType](https://partner.steamgames.com/doc/api/ISteamRemoteStorage#EWorkshopFileType) 明确区分：

| 数字 | 含义 | 对本案的意义 |
|---|---|---|
| 0 | Community，普通可订阅 Workshop item | 旧脚本试图指定的类型 |
| 3 | Art | Artwork 类型 |
| 5 | Screenshot | 截图，不是 Workshop 替代修复 |
| 9 | WebGuide | 指南，不是 Workshop 替代修复 |
| 11 | Merch | 历史商品投稿类型，不能当成“新 Workshop 类型” |

consumer_app_id 表示消费内容的应用；创建应用与消费应用可以不同。visibility 是可见性，不是类型转换开关；0 代表公开，测试前必须意识到旧脚本会公开发布。路径末尾的 /3 与文件类型 3 的对应关系不能单凭数字巧合认定为当前服务端强制规则。

### 3.3 Steamworks 的真正创建链路

[官方 ISteamUGC](https://partner.steamgames.com/doc/api/ISteamUGC#CreateItem) 使用 CreateItem(consumerAppId, fileType) 创建空项目，回调确认结果并得到 PublishedFileId。之后 StartItemUpdate、设置内容/预览、SubmitItemUpdate 完成上传。预览图与可下载内容分别设置；标题、标签或任意 metadata 更新不能据此推导为类型转换。

[SetItemPreview 文档](https://partner.steamgames.com/doc/api/ISteamUGC#SetItemPreview)建议支持 JPG/PNG/GIF，并要求应用配置 Cloud 配额；这不保证五图长 GIF 的比例、动画及 HEX21 非标准结束字节在展柜中保留。

[官方实现指南](https://partner.steamgames.com/doc/features/workshop/implementation)还列出 SteamCMD workshop_build_item 测试路径和独立发布工具的 App Publish Permissions。它是应用/开发测试流程，不是任意网页隐藏字段的等价替代。文档中的 appid=480 是示例，不证明任何账户都拥有跨应用发布权限。

## 4. 工具与开源实现检查

### 4.1 Steam Artwork Hub Essentials 1.0.7（静态检查 A，成功状态未知）

来源：[Mozilla 官方页面](https://addons.mozilla.org/en-US/firefox/addon/steamartworkhubessentials/)、[版本 API](https://addons.mozilla.org/api/v5/addons/addon/steamartworkhubessentials/)、[本次检查的官方 XPI](https://addons.mozilla.org/firefox/downloads/file/5252451/steamartworkhubessentials-1.0.7.xpi)。

文件日期 2026-11-14T13:33:38Z；官方元数据 SHA256：
1c8ac8b9e97f1909caa2f220c8a6c431bbd7cd47ed4cfacb253cbc5da91b1a85。
包仅在内存解压并阅读，未安装或执行。Mozilla 标示 All Rights Reserved；**公开可下载、可静态查看，不应直接称为开源授权项目。**

assets/js/upload.js 的实际实现：

- L53–72：为每个文件新建 multipart POST 表单，action 来自原 SubmitItemForm；保留 realm、wg、wg_hmac、token、sessionid 等页面字段，appid 固定为 766，publishedfileid/id 为 0。
- L111–114、L130–133：Workshop radio 值是 0，选择后将 consumer_app_id 设为 480；Artwork 值是 3。核心参数没有新方案。
- L23–24、L255–260：提交重建表单，并沿用当前页面提供的上传目标和字段。
- L241–250：成功判定依据错误文本及 iframe 中存在 publishedfileid，没有读取最终 file_type。因此绿色成功提示只说明它的有限检查通过，不证明生成 Workshop 项目。
- L275：删除原表单并建立新 UI，说明装有扩展时原来的 DOM/FormData 检查可能检查错表单。

与旧控制台法的差异是“独立构建实际提交的表单”，不是发现了新的类型参数。若故障来自前端序列化/状态重建，这条路线可能有区别；若服务端按上传上下文归一化为 Art，同参数仍可能失败。没有更新后的成功证据。

### 4.2 Showcase Maker 与 Steam Profile Tools 网页（C）

[Showcase Maker 实际页面](https://showcasemaker.com/en/app)的 Upload 面板仍给出 480/0/0，随后引导人工保存。未找到能证明与该网站对应的公开源码仓库；GitHub 同名搜索结果不能自动认定为作者仓库。

[Steam Profile Tools（s.uk.cd）](https://s.uk.cd/connect.php)也是同一参数；它的控制台 Done 仅比较 DOM 的 consumer_app_id 与 file_type，不验证网络、响应或服务端结果。

[steamprofiletools.com](https://steamprofiletools.com/)是另一个同名工具集合，其主页强调裁切/生成及 HEX21；未见公开的新分类创建方法。这几个站点和下面的 GitHub 项目不能按同名强行合并。

### 4.3 FuShengSense/SteamProfileTools（检查范围有限）

[仓库 README 固定版本](https://github.com/FuShengSense/SteamProfileTools/blob/a925d28c3376390338963e7c66f0420893370595/README.md)描述 Python/Tkinter 代码复制和网站快捷入口，上传链接仍是 /sharedfiles/edititem/767/3/。

本次 main 树只有 README 和 SteamProfileTools.zip；读取公开 ZIP 未发现 .py 源文件，未运行包内程序，也未反编译二进制。故不能声称已验证该工具内部提交机制或存在新算法，也不能仅凭 README 称其源码完整开源。证据日期为 2026-12-02 检查日，不冒充修复发布日期。

### 4.4 可直接核对的公开源码参照（A）

[Steam Artwork Toolkit 的 steamSnippets.ts](https://github.com/lannahirave/steam-artwork-simplifier/blob/18cdb6fa6b74f732c34bae4d6108673c57f4a487/web/src/lib/steamSnippets.ts)：

- 单文件 Workshop snippet 仍设置 480/0/0。无 jQuery 分支会发 input/change 事件；jQuery 分支仍只用 val，不能概括成所有路径都同步了应用状态。
- 2026-10-31 的批量实现复制原表单隐藏字段，再显式覆盖类型，创建 multipart 表单和 iframe。
- action 优先取原表单，但包含硬编码 depot-ingest /ugcupload/39 回退。该回退没有官方通用契约，**本调查不推荐照搬或直接调用**。
- 成功逻辑仅从落地 URL 取 id，没有查询实际 file_type；批量 OK 不是目标展柜验证。
- 即使仓库自测通过，也不能证明 Steam 在线服务分类正确。没有本次更新后的实测证明。

[另一个公开实现 SteamArtworkGHP](https://github.com/NicolasDGK/SteamArtworkGHP) README 也仍提供 480/0/0。切片或 HEX patch 有效不等于新上传分类有效。

## 5. 旧代码失效的候选机制与鉴别证据

下表都是待检验机制，不是对 Valve 内部实现的已证实描述。用户的 FormData 检查提高了“所检查表单字段正确”的可信度，但不能代替实际上传链路证据。

| 环节 | 可能机制 | 能区分的证据 |
|---|---|---|
| DOM/表单 | 多个同名控件、未选中的 radio、disabled、错误 form owner、扩展替换原表单 | 找到真正 submitter、其所属 form；检查 getAll 而不只 get；记录选中/禁用状态和表单 action |
| 前端提交 | 处理器先缓存字段；选择文件、切换类型后重新渲染；提交时重置；从 JS 状态另建 JSON/FormData | DevTools 断点及 Network Initiator；最终 Request Payload 是否仍为 480/0；是否出现重复 file_type=3 |
| 实际请求 | 上传二进制与创建项目分开；预签名/分配步骤使用了 Art 上下文；检查的表单不是所发请求 | 所有 fetch/XHR/document 请求的时间顺序、方法、目标、非敏感 payload；不要只看最后一次 POST |
| 上传响应 | HTTP 200 只是接收文件；响应业务错误；302 后另建记录 | 原始业务状态、重定向链、返回 ID；分清临时上传 ID 和 PublishedFileId |
| 后续保存 | 新流程在上传后另一次元数据保存中带回 type=3 或原 app 上下文 | Preserve log 留下后续保存请求；立即与稍后读回类型比较 |
| 服务端分类 | 不接受客户端覆盖；按路由/票据/创建上下文确定类型；应用权限策略改变 | 实际 payload 为 0，但新物品读回为 3；不同官方创建入口对照。wg_hmac/token 的存在不足以证明其绑定类型，需另有证据 |
| 类型与展柜分离 | 实际已是 type=0，但看错列表、选了非“自己的”工坊展柜、可见性/审核/索引延迟 | 权威类型、consumer/creator app、自己的内容页与正确展柜选择器交叉检查 |
| 图像处理 | 0x21 影响解码/尺寸识别，服务端可能重编码 | 对照规范小 PNG、标准 GIF 与已有 HEX21 GIF 的类型和预览；不因分类问题继续猜 HEX 字节 |

优先级：先确定“实际发送了什么、创建了哪个 ID、该 ID 的最终类型”，再讨论服务端策略。若实际 payload 没有 0，先查前端；若为 0 而存储为 3，才支持服务端覆盖或另一创建步骤的假设。即使如此，也还不能仅凭单次请求判定是全站策略变化。

## 6. 候选方案逐项评估

所有方案均**未由本调查真实上传验证成功**。下面的“步骤”是用户未来自行选择的验证路径，不是本次执行记录。

| 候选 | 原理、证据及日期 | 成功情况 | 风险 | 操作步骤 |
|---|---|---|---|---|
| **优先 1：Essentials 重建表单单文件对照** | 避免原前端重写/错误表单；[官方包](https://addons.mozilla.org/firefox/downloads/file/5252451/steamartworkhubessentials-1.0.7.xpi)，2026-11-14，12-02 静态检查 | 仅代码可确认；无更新后成功证明 | 核心参数相同，可能同样归 Art；第三方扩展可操作已登录页面；旧默认 0 会公开发布 | 先在独立浏览器配置审查来源和权限；只选一个自有文件，选 Workshop，停在提交前检查真正表单及 action；只有另行明确授权后才可提交并读回类型 |
| **优先 2：拥有权限的游戏官方 uploader** | 绕开 Artwork 创建上下文，走应用正常的 Workshop 发布入口；[官方创建文档](https://partner.steamgames.com/doc/api/ISteamUGC#CreateItem)，文档无明确更新日，12-02 读取 | 官方能力存在；本账号/五图效果未验证 | 游戏对内容/预览格式有限制；装饰文件可能不适合该游戏规则；不得假装拥有权限 | 选择本来就拥有且允许该类内容的游戏；只打开其官方编辑器/发布页查看条件，先不提交；获授权后用真实合规项目+一张标准预览验证类型及展柜可选性 |
| **优先 3：有开发权限时走 Steamworks SDK** | 明确 CreateItem(合法应用, Community) 后更新内容与 preview；[实现指南](https://partner.steamgames.com/doc/features/workshop/implementation#Creating_a_Workshop_Item)，12-02 读取 | 官方机制；未验证长图动画/HEX21、跨应用许可 | 需要合法应用上下文、Cloud/发布配置；普通用户不一定具备；创建和最终提交都会写服务端 | 开发者先核实应用/发布权限和配额；先验证标准图片和返回结果，再单独研究装饰预览；不改本项目，不伪造 app 权限 |
| 低优先：历史 /workshop/edititem 别名 | [2019/2022 指南](https://steamcommunity.com/sharedfiles/filedetails/?id=1717371438) | 仅确认匿名返回登录；未验证不同后端 | 可能只是同一入口别名 | 在本人浏览器仅记录跳转后 URL、action 与表单结构；相同则停止，不反复提交 |
| 仅开发测试备选：SteamCMD | 官方 workshop_build_item 与 VDF 创建/更新；[指南](https://partner.steamgames.com/doc/features/workshop/implementation#SteamCmd_Integration)，12-02 读取 | 官方有文档；本次未运行 | 官方定位为测试，涉及本机登录；应用权限、预览和展柜效果未证实 | 本次只记录能力；未来由有权限者在官方客户端工具自行验证，助手不索取密码/令牌，不提供含密码命令 |
| 暂不采纳：显式 multipart 批量脚本 | [Toolkit 源码](https://github.com/lannahirave/steam-artwork-simplifier/blob/18cdb6fa6b74f732c34bae4d6108673c57f4a487/web/src/lib/steamSnippets.ts)，2026-10-31 | 有实现，无新分类成功证明 | 相同参数；硬编码回退目标；多次上传；按 URL id 误判成功 | 只用作静态对比，不粘贴执行，不直接重放上传请求 |
| 不建议：11/241100、766 双 appid、dummy/collection | [旧 11 指南](https://steamcommunity.com/sharedfiles/filedetails/?id=1863565334)、[旧综合指南](https://steamcommunity.com/sharedfiles/filedetails/?id=2035019938) | 历史自述相互冲突，无新成功证据 | 已知过时、改变对象语义，可能不适合当前权限/规则 | 保留为历史资料，不将枚举轮试当作修复，不调用隐藏端点 |
| 非上传修复：Artwork 展柜继续显示 | 正常 Artwork 路径 | 不能满足五图 Workshop 目标 | 改变用户预期布局 | 本次不切换、不更改引导，仅说明其不解决目标分类 |

## 7. 下一步手动验证与成功标准

### 7.1 当前授权内：不发出上传请求

1. 用户本人在自己的浏览器登录 Steam；不向助手提供密码、Cookie、sessionid、wg/token 或其他凭据。
2. 关闭第三方上传扩展作原生基线；单独启用待比较扩展作第二环境，避免混在同一页面。
3. DevTools Network 开启 Preserve log，先记录进入页面和选文件后的已有请求；不要点击 Save/Upload。选文件本身也应观察是否触发自动上传，发现自动提交工具就停止。
4. 只记录去敏后的：最终页面 URL、form action/method/enctype、实际提交按钮所属 form、关键字段各自数量及选中状态、脚本文件地址。不要复制完整 hidden 字段或页面源代码。
5. 可在本地 DevTools 用 submit 断点检查前端准备的 payload，**停在网络发送前**。该步骤只能说明准备发送什么，仍不能验证服务器接受。
6. 若有此前成功与当前失败的公开物品 ID，可先只读比较，不需再次上传。不得为获取 ID 重新发布。

### 7.2 必须另行授权的最小上传实验

本次未执行。未来需明确允许单文件测试及可见性；旧脚本中的 visibility=0 是公开，不能默认沿用。私有测试可用于分类排查，但若展柜只列公开内容，私有不可选不能判为分类失败。任何公开测试另行确认。

用同一自有小文件比较原生旧流程与候选 1；先标准小 PNG 排除 GIF/HEX 干扰，必要时才用已有合规 GIF。每次只建一个物品；不要一开始上传五张，不自动重试。

记录完整链条：页面状态 → 实际上传/创建请求 → 业务响应 → 所有重定向 → PublishedFileId → 后续保存请求 → 最终读回。敏感数据仅留用户本机；分享时手动删去 Cookie、Authorization、sessionid、wg、wg_hmac、token、签名 URL，不能信赖 HAR 默认脱敏覆盖所有表单字段，也不要使用 Copy as cURL 重放上传。

### 7.3 用官方只读信息确认分类

[官方 GetPublishedFileDetails](https://partner.steamgames.com/doc/webapi/ISteamRemoteStorage#GetPublishedFileDetails)列出无 key 参数的公开详情查询：itemcount、publishedfileids[0]。它虽然用 POST，但用途是读取既有条目，不创建或上传文件。只查询本人已知的公开 ID；本次没有 ID，因此没有调用。若接口不返回所需类型字段，不自行假定值，可由有权限的 SDK 查询补足。

[SteamUGCDetails_t](https://partner.steamgames.com/doc/api/ISteamUGC#SteamUGCDetails_t)明确包含 m_eFileType、创建/消费应用 ID 及创建/更新时间。读回时保存这些非敏感分类证据。网页路径 sharedfiles/filedetails 本身为共享详情页，不能据此断言类型。

成功必须同时满足：

- 请求与返回 ID 可对应，业务结果成功；
- 新物品类型读回为 Community/0，消费应用与所用授权流程一致；
- 自己的 Workshop 内容页能找到；目标“自己的创意工坊展柜”可选；
- 展柜中动画、比例、透明与五图顺序符合预期。前三步只证明分类，最后一步才验证 Showcase 目标。

如果读回类型为 3，候选失败；只有 ID 或扩展绿色提示不算成功。如果类型为 0 但展柜不可选，应继续检查展柜种类、公开性、审核及索引，不应立刻继续修改 file_type。

## 8. 项目检查与交付边界

只读检查 E:\steamart\README.md、src/main.tsx、src/workshop-editor.tsx 与 docs/Steam验证记录.md 等相关内容：项目提供制作/导出和外链引导，未发现内置 Steam 登录或自动上传功能；Workshop 引导链接为 DYP 社区教程。本次未添加上传脚本，未修改上述功能或源文件，未构建/发布程序。

已生成本报告。尚缺：更新前后真实请求对照、失败物品详情、其他用户同日独立报告、候选方案更新后成功的完整链条。现阶段结论保持：**暂未找到可验证的解决方式。**


## 9. 后续 Edge 实查与获授权的单次私密诊断（2026-12-02）

本节补充初版报告之后的实际操作。用户先要求操作已登录的 Edge 并在重要操作前询问，随后明确允许“当前已选 Workshop_02_steam.gif，仅一次、私密、480/0 的诊断上传”。第 1–8 节中的“本次未上传/未独立复现”等表述描述的是初版公开资料调查阶段；当前执行范围及结论以本节为准。本次不是正式五图发布，也未扩大到第二次提交。

### 9.1 实际操作及授权边界

- 在既有 Edge 登录会话内操作；没有读取或导出 Cookie、密码、页面票据或会话令牌。
- 原先打开的 binv2 详情页为 [3849467989](https://steamcommunity.com/sharedfiles/filedetails/?id=3849467989)，明确显示在 Steam Artwork/艺术作品下，页面显示 12 月 2 日下午 2:08。这里只确认旧物品身份和网页分类，未把它当作新实验结果。
- 观察当前上传页及内联 SubmitItem 函数。保存按钮调用 SubmitItem(false)。所读函数在文件存在时设置当前上传 action，校验文件/标题/声明，最终调用表单 submit；仅在 bOverrideAppID 为 true 时将 ConsumerAppID 设为 767，未见显式重设 file_type。不能由这一段源码排除其他脚本或后端规则。
- DevTools Network 开启“保留日志”；原有记录中没有匹配 ugcupload 的请求。
- 提交前以白名单字段核验：文件 Workshop_02_steam.gif，4,718,843 字节，consumer_app_id=480，file_type=0，visibility=2；表单 action 为 https://depot-ingest.discovery.steamserver.net/ugcupload/36。
- 仅执行一次页面自身的 SubmitItem(false)。没有重试、安装扩展、修改/删除既有物品或改变网络/安全配置。

### 9.2 直接观察到的网络结果

| 证据 | 结果 |
|---|---|
| 实际请求目标/方法 | POST https://depot-ingest.discovery.steamserver.net/ugcupload/36 |
| 请求 Content-Type | multipart/form-data（边界值不记录） |
| 请求 Content-Length | 4,721,907 字节；包含文件及表单开销 |
| HTTP 结果 | 303 See Other |
| 响应 Date | Wed, 02 Dec 2026 07:21:42 GMT，即北京时间 2026-12-02 15:21:42 |
| 响应 Content-Type/Length | text/vdf; charset=UTF-8；77 字节 |
| Location | https://steamcommunity.com/sharedfiles/filedetails/?fileuploadsuccess=29 |
| 下一跳 | 上述无 id 的详情地址返回 302，浏览器最终到 /workshop |
| 耗时 | DevTools 总计约 3.9 分钟；请求发送阶段约 3.5 分钟，等待响应约 15.83 秒 |
| 响应正文 | DevTools 提示因重定向没有可用内容；未读取到业务正文 |
| 请求载荷 | 当前 DevTools 未提供可核实的 Payload 面板/完整表单体；未导出 HAR 或重放请求 |

最初请求挂起时曾显示临时标头；后续已等待到真实 303 响应。不能把最初的 0 B 统计误解为最终没有发送文件，也不能把 DevTools 的传输统计简单等同于上行文件大小。

**关键限制：480/0/2 是提交前真实表单检查结果；POST、长度及重定向是实际网络证据，但缺少请求体证据，故仍不能断言服务端收到或接受了这三个字段。**

### 9.3 最终物品核查

- 只读打开账号“自己的创意工坊文件”列表，显示未找到符合账号的文件。
- 随后打开 Artwork 列表（最新文件优先），最新 binv2 仍指向此前已存在的 3849467989；另有既有 binv1。没有观察到本次新增的 ID。
- 本次结果是“没有取得新 PublishedFileId，也未观察到新物品”，不是“新上传再次被分到 Artwork”，更不是“私密 Workshop 成功”。列表/缓存的观察不能替代数据库级不存在证明。

### 9.4 fileuploadsuccess=29 的谨慎解释

[Valve 官方 EResult 文档](https://partner.steamgames.com/doc/api/steam_api#EResult)将 29 定义为 k_EResultDuplicateRequest，表示重复请求。结合无新 ID 的重定向，本次**优先怀疑重复请求/上传上下文复用**。

但是，本次没有读取到该上传端点响应正文，也没有找到官方明确说明 fileuploadsuccess 查询参数与 EResult 一一对应的契约，所以“29 就是此端点确认的 DuplicateRequest”仍属于有依据的推断，不能写成已证实根因。

可能涉及复用当前页面生成的 cloudfilenameprefix、同一文件名/上传上下文或其他重复判定。所读 SubmitItem 源码会把 cloudfilenameprefix 设为页面生成的固定字符串，因此仅在表单中预先改值，还可能被函数覆盖。没有证据确定哪项触发重复，不能据此编造随机前缀修复或改动签名字段。

### 9.5 下一步与当前结论

下一轮应首先排除重复上下文：从正常入口重新加载全新上传页，使用页面自己生成的上传目标与授权字段；比较新页面的提交逻辑，保留实际请求证据。若再做上传，需要另行明确授权一次测试（文件、私密可见性、目标参数），不沿用本次授权追加上传，也不直接重放现有 POST。

只有取得新的物品 ID 后，才能进一步核对服务端类型与展柜可选性。私密不可出现在某些公开展柜选择器中，本身不能证明类型错误。

本次没有验证任何新方案成功；结论仍为：**暂未找到可验证的解决方式。** 新增的有效线索是“单次私密实验得到 303 + fileuploadsuccess=29 + 无新 ID”，下一次验证应先排除重复提交上下文，再研究分类。



## 10. 历史来源与协议静态分析增量（2026-12-02）

见 [Steam Workshop 上传协议与旧技巧来源：增量调查](steam-workshop-upload-protocol-addendum.md)。本轮仅做公开资料与静态源码研究，没有再次登录态抓包或上传。新增结果：引用链追到 2016 Juko 来源；11 与 0 是并行的不同对象类型路径；Essentials 1.0.7 于 2026-11-14 新转发 realm，其余票据字段在 2021 包已存在；Valve 公开发布工具代码明确先取得 PublishedFileId 再更新内容。下一次最有价值的人工实验是先取得新页面原生小 PNG 上传基线，再以三臂对照拆开消费应用和类型变量。当前仍无验证成功的新方法。

## 11. SteamCMD 官方上传学习（2026-12-05）

见 [SteamCMD 上传 Workshop 学习记录](steamcmd-workshop-upload-study.md)。核实了 workshop_build_item、VDF 新建/更新和 ID 回写流程；提供仅供未来人工操作的私密测试模板。用户指定 Wiki 本轮返回机器人验证页，上传说明以 Steamworks 官方文档为据。未下载、登录或上传，尚未验证五图修复。
