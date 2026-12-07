# Steam Workshop 上传协议与旧技巧来源：增量调查

日期：2026-12-02（Asia/Shanghai）。背景：E:\steamart。承接 [原调查报告](steam-workshop-upload-investigation.md)，特别是第 9 节的单次私密测试。

**本轮只进行了匿名公开 GET、公开源码和官方扩展包的静态阅读；没有操作登录态 Edge、读取 Cookie/会话令牌、抓取登录态网络或执行上传。未修改项目源代码。** 前次获授权上传记录仅作为既有证据引用，不视为本轮授权。

## 1. 结论与证据等级

**暂未找到可验证的解决方式。** 本轮新增的是可检验的协议差异与历史链条，不是可直接执行的新上传代码。

- **已证实事实 F**：2017 年指南明确将 Workshop 技巧归于 Juko；来源链追到发布于 2016-07-17 的旧指南。该旧指南作者在 2019-04-19 的评论中导向新的 480/0 指南。当前可读网页不是当年的不可变快照，因此不能把现存所有代码都反推为首发日内容。
- **F**：11=Merch，0=Community，3=Art。这是对象语义不同的三种类型；11 到 0 不是数字重命名。2019 年之后仍有 11 分支的指南，二者曾并行流传。
- **F**：Essentials 的 wg/wg_hmac/token 等字段至少在其 2021 年公开包中已出现。1.0.7（2026-11-14）较 1.0.6 新增 realm 转发；**没有证据把它定年为 12 月 2 日新增字段**，也没有证据证明它是类型授权字段。
- **F**：Valve 公开发布工具源码确实先 CreateItem 得到 PublishedFileId，再设置内容/预览并提交。**技术推断 I**：如网页创建上下文现已收紧，正规创建会比复制 Artwork 表单更值得研究，但尚未验证这就是修复。
- **待验证 H**：当前网页后端是否仍接受 file_type=0；是否使用签名上下文约束类型；是否出现网页分阶段创建。静态客户端不足以回答这些服务端行为问题。

F 表示来源/源码或既有直接观察可确认；I 表示据此作出的技术推断；H 表示需要对照实验的假设。作者自述只能确认“作者作过此声明”，不能自动升级成独立成功实测。

## 2. 旧技巧的引用链、日期与代码变迁

所有网页及扩展包均于本轮调查日读取。Steam 指南日期按页面显示记录，不擅自转换为北京时间。发布时间、最后编辑时间和方法实际出现时间分别处理。

### 2.1 从两篇指定指南追溯

| 证据 | 日期 | 引用关系/代码事实 | 能确认与不能确认的内容 |
|---|---|---|---|
| [How to Upload Animated Screenshots，693118839](https://steamcommunity.com/sharedfiles/filedetails/?id=693118839) | 发布 2016-05-30；更新 2018-07-10 | 当前正文从 Artwork 入口改 file_type=5；署名 Cy 编写代码 | 是跨类型表单技巧的更早邻近案例；没有记录 Juko 是否由此获得启发 |
| [Juko：How to Animate your Workshop Showcase，726324580](https://steamcommunity.com/sharedfiles/filedetails/?id=726324580) | 发布 2016-07-17；当前更新 2025-12-25 | 作者称其为 2016 年最早实现；链接归档 archive.is/p5JlK；当前正文已废弃并导向 2019 指南 | 最早可追溯的署名来源；归档本轮无法读取，未恢复其 2016 原版完整代码/抓包 |
| [Long Images，748624905](https://steamcommunity.com/sharedfiles/filedetails/?id=748624905) | 发布 2016-08-20；更新 2021-05-06 | 归功 MightyG3；宽高字段修改，后续版本移除控件 id 以避免覆盖；当前致谢提到 David 的防覆盖版本 | 展示了“修改值后仍可能被前端覆盖”的历史经验，不证明 Workshop 故障同源 |
| [Steam Upload Codes and Links，1236067087](https://steamcommunity.com/sharedfiles/filedetails/?id=1236067087) | 发布 2017-12-18；更新 2022-08-14 | Workshop 当前代码仅设置 file_type=11；Credits 将代码归于 Juko，Source 指向 726324580 | 是汇总及传播节点，非证明其作者发现参数的原始日志 |
| [Upload Animated Workshops，1717371438](https://steamcommunity.com/sharedfiles/filedetails/?id=1717371438) | 发布 2019-04-19；更新 2022-08-03 | /workshop/edititem/767/3；consumer_app_id=480、file_type=0、visibility=0；列出 Workshop 协议 | 新分支当前正文。旧 Juko 指南中 Aezillo 在 2019-04-19 14:50 的评论明确链接到它，构成同时期交接证据；未取得 2019 首发快照 |

可确认的引用路径：

```text
2016 Juko Workshop 指南 ← 2017 Upload Codes 的 Workshop Source
           │
           └─ 2019-04-19 作者评论导向 → 2019 Upload Animated Workshops
2016 Cy 截图、Mighty 长图指南 ← 2017 汇总另列的 Source（邻近技巧）
```

[原指南归档链接](https://archive.is/p5JlK)本轮通过普通公开读取未成功；没有绕过验证，也未把当前“DEPRECATED”正文伪装成 2016 存档。现有证据不能确认原发现者是否通过看源码、对照其他表单、官方枚举或逐项实验找到参数；没有找到可复原其原始操作顺序的笔记或抓包。

### 2.2 11 与 0 并行，而非一次切换

| 旁证 | 日期与当前正文 | 意义 |
|---|---|---|
| [How to Upload Long Workshop and Guide Images，1627692828](https://steamcommunity.com/sharedfiles/filedetails/?id=1627692828) | 发布 2019-01-18，更新 2020-07-23；当前代码设置 appid/consumer=480、file_type=11，并修改 GIF 尺寸 | 长图解码和作品分类同时被操作，不能把长图技巧等同于类型技巧 |
| [Upload Workshops Larger Than 2 MB，1863565334](https://steamcommunity.com/sharedfiles/filedetails/?id=1863565334) | 发布 2019-09-14，更新 2022-08-10；当前变体是 appid/consumer=241100、file_type=11，署名发现者 Mighty | 在 0 分支发布以后仍有 Merch 分支；代码版本与页面首发日期仍需分开 |
| [An Easier Way…，2174159512](https://steamcommunity.com/sharedfiles/filedetails/?id=2174159512) | 发布 2020-07-22，更新 2025-11-21；当前正文为尾字节 21 与 480/0，明确承接 1627692828 | 后续把图像处理简化，但分类参数仍是 Community |
| [Upload UNOPENABLE Workshops，2270392437](https://steamcommunity.com/sharedfiles/filedetails/?id=2270392437) | 发布 2021-01-12，更新 2022-11-06；作者回顾称 2020 年末移除 Merch 上传可能性 | 是社区对 Merch 路径关闭的回顾，不是 Valve 发布的服务端变更日志 |
| [Free Workshop Showcase Animations，880431273](https://steamcommunity.com/sharedfiles/filedetails/?id=880431273) | 当前旧正文仍为 11；2025-04-09 评论将其纠正为 480/0 | 证明旧文会长期保留失效代码；不能按抓取新鲜度推断方法最新 |

关键代码（仅历史引用，**不是本轮建议执行的修复**）：

```js
// 2017 汇总页当前 Workshop 代码
document.getElementsByName("file_type")[0].value = 11;

// 2019 指南当前代码
$J('#ConsumerAppID').val(480),
$J('[name=file_type]').val(0),
$J('[name=visibility]').val(0);
```

[Valve 公共头文件中的枚举](https://github.com/ValveSoftware/source-sdk-2013/blob/3e957b70b167929f120360115d359d1ecb4c1699/src/public/steam/isteamremotestorage.h#L85)确认 11 是商品投稿、0 是普通可订阅项目、3 是艺术作品。旧方法改变的是共享内容的对象语义，不是让 GIF 文件本身“变成 Workshop 格式”。

### 2.3 可复用的发现思路，及其证据边界

**I：**这些公开成果呈现的是相邻功能共用共享文件体系、客户端携带类型/应用字段、前端尺寸与解码行为可以分别影响显示。合理的研究方法是：

1. 观察真正被提交的表单及 JavaScript 控制流；
2. 对照已知正规创建功能的参数含义和返回对象；
3. 固定文件格式等无关变量，仅测试来源明确的类型差异；
4. 读回服务端类型，区分显示效果、创建成功和 Showcase 可选性；
5. 若存在权限/签名约束，使用正常官方流程，而不伪造或穷举参数。

这不是已恢复的作者发现日志，而是根据公开实现总结出的、可用于本次调查的分析方法。

## 3. 当前入口、表单和请求流程对照

### 3.1 可访问性与“正规页面”的定义

本轮匿名读取两个历史入口均进入登录页，未得到当前 SubmitItemForm。因此本轮**没有重新取得登录后当前页面完整 HTML**；下表中的 Artwork 页面细节来自前轮同日已记录的检查，不能说是本轮重新抓包所得。

- [Artwork 入口](https://steamcommunity.com/sharedfiles/edititem/767/3/)。
- [历史 Workshop 路径](https://steamcommunity.com/workshop/edititem/767/3)：前轮显示的标题也是“艺术作品”。路径含 workshop 不足以证明它进入正规 Workshop 创建后端。
- [Valve 的 Workshop 发布说明](https://steamcommunity.com/workshop/workshopsubmitinfo/)明确按游戏提供工具和投稿规则；未发现供任意装饰 GIF 使用的通用官方网页创建表单。
- 正规对照采用 **Valve 的公开发布工具 CFilePublishDialog 与 ISteamUGC**，不将同一个 Artwork 表单别名冒充正规流程，也不猜 /edititem/<appid>/<type> 变体。

### 3.2 结构与语义差异表

| 比较项 | 原生 Artwork 页（前轮记录） | 旧网页技巧 | Essentials 1.0.7 静态实现 | 正规 Workshop 发布（官方源码） |
|---|---|---|---|---|
| 入口 | /sharedfiles/edititem/767/3/ | 同页或 /workshop/edititem/767/3 | 匹配上述两类 767/3 路径 | 应用内/官方发布工具，无通用 HTML action |
| 表单 | SubmitItemForm、multipart POST、单文件 | 修改原表单若干字段 | 每文件独立新建 multipart 表单和 iframe | C++ SDK 调用及回调，不是 HTML 控件 |
| 创建应用 appid | 前轮工具输出曾被脱敏，未可靠记录其数值 | 480/0 主流代码不改 appid；其他历史分支改过 | 固定 appid=766 | 应用/工具身份由正常 Steam 上下文建立 |
| 消费应用 | 原页字段 consumer_app_id | 改为 480 | Workshop radio=0 时设置为 480 | CreateItem 的 nConsumerAppId；与创建工具应用可不同 |
| 类型来源 | 原生为 Artwork 上下文；有 file_type 控件 | 请求指定 0 或历史 11 | Artwork=3、Workshop=0 的选中 radio | CreateItem 的 EWorkshopFileType |
| 文件/预览 | 所选图片文件与尺寸字段 | 通常仍是同一图片文件 | file + 实际尺寸；长图选项可更换字段名 | SetItemContent 与 SetItemPreview 分别设置 |
| 初始 ID | 有 publishedfileid、id 字段；前轮未保存可靠值 | 期望新建，不能假定忽略已有 ID | 两者都明确设为 0 | CreateItem 回调先给新 ID，后续更新用该 ID |
| 凭据/上下文字段 | 有 realm、wg、wg_hmac、token、sessionid，前轮只记录字段名 | 沿用页上已有字段，未验证服务器如何使用 | 从原页转发同名字段 | SDK 正常登录/应用授权；无可照抄的网页登录票据 |
| 提交入口 | 保存调用 SubmitItem(false) | 修改后仍经原提交函数 | DFM_UPLOAD 直接提交新表单 | 发布按钮调用 CreateItem，后续 SubmitItemUpdate |
| 成功判定 | 必须结合响应/ID/类型读回 | 教程多止于保存完成 | 错误文本 + iframe 的 publishedfileid，未查类型 | 检查两个回调 m_eResult，再读取物品详情 |
| 本轮成功验证 | 未执行 | 未执行 | 未执行 | 静态核对官方实现；没有本账号的现场成功记录 |

### 3.3 前端控制流与协议阶段

**F（前轮已记录）：**原生 SubmitItem(false) 校验文件、大小、声明、标题、扩展名；有文件时设置上传 action 并提交，没有文件的分支使用 sharedfiles/saveitem。只有 bOverrideAppID 为 true 时才把 ConsumerAppID 改为 767。前轮观察的当前 action 为 /ugcupload/36；数字不可视为跨时间稳定的协议常量，也不可按 /39 等硬编码回退。

**F（本轮公开静态核对）：**[公共 sharedfiles_functions_logged_in.js](https://community.akamai.steamstatic.com/public/javascript/sharedfiles_functions_logged_in.js?v=RqpAdfKEoHfg&l=schinese&_cdn=akamai)可匿名读取，但未找到该页内联 SubmitItem 的定义；不能因此说页面没有提交逻辑。该文件还有 collection 等功能，不能把其中的项目 ID 返回逻辑当作图片上传阶段。读取字节数 35,713，SHA256 为 d3eec074ea0a4b396188bacf73e8af557dd54b3812475dd9fdd7315550b56c67。

```text
网页已知路径：
页面生成表单/上下文 → 选择文件/改字段 → SubmitItem(false)
 → multipart POST 到当前 action → 重定向/业务响应 → 取得 ID（如成功）
 → 详情/可能的后续编辑

正规 ISteamUGC 路径：
CreateItem(app, type) → 成功回调 + PublishedFileId
 → StartItemUpdate(app, id) → SetItemContent/Preview/其他属性
 → SubmitItemUpdate → 成功回调 → 读回类型与内容
```

两条链都可能涉及后台多步服务，但“服务器后台分阶段”“浏览器发两个创建/上传请求”“SDK 明确先创建再上传”是三种不同命题。只有最后一种在当前官方代码中被明确证实；现有网页证据未证明浏览器必须额外发送第二次创建请求。没有依据把 saveitem 分支解释成每次图片上传后必须手动再调的 finalize 接口。

## 4. Essentials 历史包：真正新增的字段是什么

来源为 [Mozilla 官方版本 API](https://addons.mozilla.org/api/v5/addons/addon/steamartworkhubessentials/versions/?page_size=25)。全部在内存解包静态读取，未安装执行。扩展许可证为 All Rights Reserved，公开可读包不等于开源授权。

| 版本与文件创建时间（UTC） | 包来源 | 上传代码比较 |
|---|---|---|
| 1.0.0，2021-08-17 01:02:43 | [官方包](https://addons.mozilla.org/firefox/downloads/file/3826078/steamartworkhubessentials-1.0.0.xpi) | 已有 wg/wg_hmac/token/sessionid、Date.now() 的 cloudfilenameprefix、appid=766、初始 id=0 |
| 1.0.5，2025-10-27 08:19:48 | [官方包](https://addons.mozilla.org/firefox/downloads/file/4606536/steamartworkhubessentials-1.0.5.xpi) | 已有上述上下文字段；没有 realm 转发 |
| 1.0.6，2026-09-15 13:42:41 | [官方包](https://addons.mozilla.org/firefox/downloads/file/5031807/steamartworkhubessentials-1.0.6.xpi) | upload.js 与 1.0.5 相同 |
| 1.0.7，2026-11-14 13:33:38 | [官方包](https://addons.mozilla.org/firefox/downloads/file/5252451/steamartworkhubessentials-1.0.7.xpi) | 加入 realm 的读取/转发；命名 DFM_* 控件；调整错误显示。Workshop 核心参数仍为 480/0 |

1.0.7 的关键位置（assets/js/upload.js）：

- L53–72：表单 POST，action 取原页；L57 是 realm；L62 用当前时间生成 cloudfilenameprefix；L63–65 是新建 ID 与 appid。
- L111–114、L129–133：类型 radio 与 Workshop 的消费应用联动。
- L23–24、L255–260：重建表单直接提交，借用原页既有上下文字段，不先调用 CreateItem。
- L241–250：从 iframe 取得 ID/错误，无最终类型核验；“成功”不证明 Workshop 分类。
- i-global.js L5–6 同时匹配 sharedfiles/workshop 两种旧路径，进一步说明扩展把它们当成同类上传页处理，不证明服务器端一定等价。

**F：**从 1.0.6 到 1.0.7 确有 realm 转发变更；wg_hmac 等已有多年。

**I：**新增 realm 是适配页面上下文变化的候选线索；旧的第三方重建表单若漏传，可能与原生表单不同。原生表单本来携带 realm，则此差异不能单独解释原生旧技巧失败。

**H：**realm 是否必需、如何影响分类、何时被服务器引入；wg_hmac/token 是否绑定消费应用、类型、文件等，全部未知。不能从字段名称推导签名覆盖范围，也不读取值或尝试更改/伪造。

DFM_FTYPE/DFM_W/DFM_H/DFM_LON/DFM_HE 是扩展自己命名的控件；其存在不等于 Valve 新增校验字段。

包与文件指纹用于复核版本身份：

```text
1.0.0 XPI SHA256 632d9928faece961dfa6ae47810dbb8037065a284d626bf7141cdeefa0590893
1.0.5 XPI SHA256 fdc10c1c7ff4fd3d710d3e9ec10baff000edabaaabf2204e006f978e0bb672c5
1.0.6 XPI SHA256 063f4c84c83842ee43183ca1d303c5a171ccb488443434611ac0e689e9e5b111
1.0.7 XPI SHA256 1c8ac8b9e97f1909caa2f220c8a6c431bbd7cd47ed4cfacb253cbc5da91b1a85
1.0.7 upload.js SHA256 73b4b1a1341032af6c70f8410a1985d7b4920527a17f0201566772a578204cf1
```

## 5. 正规 Workshop 创建的实际官方代码对照

选择 [ValveSoftware/source-sdk-2013 固定树 3e957b7](https://github.com/ValveSoftware/source-sdk-2013/tree/3e957b70b167929f120360115d359d1ecb4c1699)。相关发布实现最近一次文件提交为 [2025-02-18 Add Team Fortress 2 SDK](https://github.com/ValveSoftware/source-sdk-2013/commit/0759e2e8e179d5352d81d0d4aaded72c1704b7a9)。这是公开代码事实，不能冒充 2026 年 Steam 客户端/服务器内部源码。

[官方 publish_file_dialog.cpp](https://github.com/ValveSoftware/source-sdk-2013/blob/3e957b70b167929f120360115d359d1ecb4c1699/src/game/client/steampublishedfiles/publish_file_dialog.cpp)：

| 行号 | 调用/行为 | 与旧技巧的核心差异 |
|---|---|---|
| 609–615 | 根据合法内容决定类型，CreateItem(GetTargetAppID(), eFileType)，注册回调 | 先创建对象，类型作为创建 API 参数 |
| 470–489 | 检查 m_eResult，保存 m_nPublishedFileId，才准备内容 | 拿到真实 ID 是上传前置条件 |
| 697 | StartItemUpdate(targetApp, fileID) | 绑定已创建对象 |
| 711–713 | 此工具将预览编码成 JPG | 即使正规创建成功，该工具也不直接保留 GIF 动画，不能当五图修复 |
| 756、764、766 | 分别设置预览、内容、metadata | 预览与可订阅内容不是同一数据角色 |
| 790–791 | SubmitItemUpdate 并注册结果回调 | 上传完成不等于仅拿到重定向 |
| 547 及后续 | 发布回调检查错误 | 正式结果需要业务级成功 |

[官方 isteamugc.h](https://github.com/ValveSoftware/source-sdk-2013/blob/3e957b70b167929f120360115d359d1ecb4c1699/src/public/steam/isteamugc.h#L284)也声明创建时类型、更新内容和预览的独立接口，并在详情结构中提供 m_eFileType。此快照的预览注释有小于 1MB 限制，当前网页版显示 5MB；**不同路径/版本的限制不能直接互换**。不把旧头文件中的 SetAllowLegacyUpload 等接口当作当前新修复或调用目标。

[当前官方实现指南](https://partner.steamgames.com/doc/features/workshop/implementation)要求应用启用 UGC、配置预览 Cloud 配额，并说明独立发布工具需配置跨应用发布许可。因此普通账户网页的 consumer_app_id=480，与正规工具的应用授权并不等价。

补充边界：[已废弃 ISteamRemoteStorage::PublishWorkshopFile](https://partner.steamgames.com/doc/api/ISteamRemoteStorage#PublishWorkshopFile)历史上本身也接受类型与消费应用并发布项目，说明“所有 Steam 共享文件永远都必须由浏览器显式先调 CreateItem”不是可成立的普遍结论。不能把现在 SDK 文档的流程反推为旧网页技巧一直缺少某一步。

## 6. 四个重点问题的判定

| 问题 | 已证实事实 | 技术推断/仍待验证 | 最小鉴别证据 |
|---|---|---|---|
| Steam 是否仍按 file_type 决定类型？ | SDK 创建仍接受明确类型，详情返回 m_eFileType；历史教程依赖网页同名字段 | 网页字段是否仍被采纳未知；服务端可验证、忽略或归一化 | 实际最终请求体明确为 0，创建得到新 ID，立即读回实际类型；不能只读 DOM |
| 是否有新校验字段？ | 1.0.7 新转发 realm；其他票据字段已存在多年；前轮原生页存在 realm | 必填性、绑定范围、上线时间未知；没有 12-02 前后完整表单快照对 | 仅比较字段名/是否存在/是否有值，不记录值；取同一路径同环境版本差异 |
| 是否两阶段上传？ | 正规 UGC 明确先建 ID 再上传；扩展为原页上下文+一次表单 POST | 当前网页是否多了独立创建或后续覆盖请求未知 | 包含提交前准备、上传、后续保存的完整时序及非敏感 ID；不能只筛 ugcupload |
| 是否必须正规创建 PublishedFileId？ | 正规 SDK 对内容更新需要已有 ID；扩展传 id=0 期待网页隐式创建 | 是否当前网页禁止 Art→Community 覆盖未知；预创建 ID 不能随意填入 Artwork 表单 | 有权限的官方流程正对照；不把已有 Art 的 ID 改填为 Workshop、不调用未公开 finalize |

另一条 **H** 是服务端解析把数值 0 当作未提供并回退到 3，例如默认值处理错误；这是能解释症状的机制类别，不是已发现的 Valve 代码，也不支持把 0 改成字符串花样、空格或其他枚举值试探。仅有最终请求体为 0 与服务端存成 3，仍不能区分“有意限制”与“解析错误”。

## 7. 差异定位与前次 29 响应的重新权衡

前轮唯一测试记录：4,718,843 字节的已有 HEX21 GIF；页面检查为 480/0/私密；实际 POST /ugcupload/36 返回 303，Location 只有 fileuploadsuccess=29，没有 ID；下一跳 302 至 Workshop 首页。没有取得最终 multipart 字段值，不能由此判为类型覆盖失败。原 binv2 仍是旧物品。

当前优先级：

1. **先解决可观测性缺口。** 若取不到最终请求体或新 ID，讨论服务端类型规则缺乏鉴别力。
2. **再排除重复/上下文复用。** 29 与官方 EResult 的 DuplicateRequest 一致，但上传查询参数映射未证实；没有正文，不应仅据 29 锁定根因。正常新开页面、保持当前 action/上下文字段比随机改前缀更有解释力。
3. **按控制实验拆开应用与类型。** 480/0 一次改变两个维度；若失败，不能直接归因 file_type。
4. **最后定位创建后覆盖。** 只有初始新 ID 的类型为 0、后续请求后变为 3，才支持后续保存改类。
5. 若旧网页对照表明已发 0 却新建为 3，而官方工具能新建 Community，则创建上下文/权限差异比 GIF/HEX 更值得研究。

未取得 Steam 服务端代码、版本切换记录或同请求的前后响应，故不能确定 2026-12-02 发生了哪项协议变化。不是继续换 HEX 字节、枚举 AppID 或猜端点的依据。

## 8. 最有价值的下一次人工测试

### 8.1 先做零上传取证预检

由用户本人在正常登录浏览器操作；本轮没有执行：

1. 新建正常 Artwork 上传页；保持已有物品不变。DevTools 保留日志，录入前记录正常脚本 URL和表单 action。
2. 列出 form 的控件名、数量、类型、选中/disabled/form owner 状态；**只检查 realm 等敏感上下文字段的存在性，不读取或导出内容。**
3. 在正常保存按钮对应的事件/提交函数中设置断点，停在最终调用表单提交之前；确认实际提交的 form、file_type、consumer_app_id、visibility、id/publishedfileid，并检查是否有重复同名字段。不要在当前原生上传已开始时重试。
4. 如浏览器支持，在 DevTools 本机只读核对最终 FormData/Request Payload 的**白名单非敏感字段**；完整 HAR、Copy as cURL 和完整表单截图都不作为交付。
5. 浏览器若不提供可验证的请求体，先解决记录方法，停止在提交前；不要再消耗一次授权上传换一个无法解释的跳转。

零上传预检能排查错误表单、控件重复、disabled、前端重设、选文件后重建。它不能验证服务器接受类型。

### 8.2 首选实验：同环境的三臂单变量对照（需要未来另行授权）

**目的：区分原生上传失灵、跨应用限制、类型覆盖限制；每个实验格最多一次，按结果停止，不批量发五张。** 为避免把正式作品重复提交作为数据，使用用户自制、规范、很小的 PNG 测试素材，暂不带 HEX21，均设私密。每格重新正常打开页面，用页面自己的新上下文；用户预先明确授权三格测试文件与三次写入，否则只做预检。

| 格 | consumer_app_id / file_type | 预期 | 控制逻辑与停止条件 |
|---|---|---|---|
| A：原生基线 | 原页默认值 / 3（先确认当前默认） | 新 ID、Art | 若无 ID/非成功或仍 29，先调查上下文/通用发布；不能继续宣布 Workshop 分类变化 |
| B：仅跨应用 | 480 / 3 | 判断 Artwork 跨应用是否允许 | 与 A 相比只改消费应用；若 B 失败而 A 成功，优先查跨应用/上下文许可 |
| C：仅类型变化 | 480 / 0 | 新 ID、Community | 与 B 相比只改 file_type；C 返回 Art、业务拒绝或成功能分流后续调查 |

每格必须持有自己完整的“最终白名单请求字段 → 业务响应 → 新 ID → 服务端类型”记录。同一张 PNG 如可能触发内容去重，可采用预先列明的等尺寸、等格式小样本；**这会引入文件变量，不能假装完全单变量**。先记录文件名、哈希、字节数，若出现 29 立即停下排查，不通过改签名/前缀或反复重试消除错误。

读取类型优先使用 [官方已公开的 GetPublishedFileDetails](https://partner.steamgames.com/doc/webapi/ISteamRemoteStorage#GetPublishedFileDetails)查询新公开/可正常访问 ID，或有权限的 SDK 详情查询；私密详情若官方公开接口无法读取，不更改为公开、不绕过权限，用户本人只在正常界面/已有合法工具确认，无法读回则结论写“未知”。返回中无类型字段也不能填默认值。

这些分支能够排除/定位：

- A 成功：排除该时刻该环境普遍无法上传小 PNG；不能排除 GIF/去重问题。
- A 成功、B 失败：跨应用变化优先，不能只归因类型。
- A/B 成功，C 实际字段为 0 但新物品为 3：排除仅有 DOM 改值和原生通用上传故障，支持服务器/创建上下文未采纳类型；仍不能单凭它判断有意限制还是 bug。
- C 请求体实际回到 3：先修前端流程认知，不需猜服务端。
- C 新建 0、稍后变 3：检查实际后续保存步骤；若没有后续浏览器写入，仍可能有异步服务端处理。
- C 成功创建 0：再独立研究 GIF 预览、HEX21 和五图显示；私密项目在展柜不可选不等于分类失败。

**最先值得执行的是 A，而不是再次上传同一 HEX21 GIF。** 只有 A 成功，B/C 才能提供关于分类的解释力。本轮未执行任何一格。

### 8.3 条件式正规流程正对照

若 B/C 指向网页创建上下文限制，再由本来具有发布权限的开发者使用该应用的官方 uploader/SDK，为一个真实合规项目创建私密 Community 物品。记录 CreateItem/SubmitItemUpdate 的结果及同一 ID 的类型，不采集传输层认证数据。不需要读取 Steam 客户端内存、破解网络或抓取凭据。

若此对照成功而网页 C 失败，可定位到不同创建路径/权限上下文，不能推导所有应用都能用于装饰 GIF。已检查的 Valve 工具把预览编码为 JPG，因此不能作为动画 Showcase 直接修复；需要另外确认支持 GIF 的合法应用流程及其展示行为。

## 9. 交付与未完成证据

本轮产出该增量报告，并在原报告中加入索引。代码与现有制作、压缩、HEX21、上传引导均未改动；无构建、扩展安装或上传。

尚缺：2016 原版归档、2019 首发代码快照、更新前后的当前网页完整源码对照、最终上传请求体、成功官方流程的本账号现场记录。不能将“源码路径可用”写成“线上验证成功”，也不能把新字段或 SDK 的两阶段机制直接当成补丁。结论仍为：**暂未找到可验证的解决方式。**

