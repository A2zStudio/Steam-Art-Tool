use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::BTreeMap, io::Write, time::Duration};

const STORE: &str = "store.steampowered.com";
const STYLE_API: &str = "api.steam.style";
const CDNS: [&str; 9] = [
    "shared.akamai.steamstatic.com", "shared.fastly.steamstatic.com",
    "cdn.cloudflare.steamstatic.com", "community.akamai.steamstatic.com",
    "shared.steamstatic.com", "shared.cloudflare.steamstatic.com",
    "community.fastly.steamstatic.com", "community.cloudflare.steamstatic.com",
    "community.steamstatic.com",
];
const ASSET_ROOT: &str = "/community_assets/images/items/";

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MaterialType { Static, Animated }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Import {
    name: String,
    reward_id: u64,
    tiled: bool,
    files: Vec<Source>,
    notes: Vec<String>,
}

#[derive(Serialize)]
pub struct Source { pub handle: String, pub kind: String, pub url: String }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub name: String,
    pub appid: u64,
    pub reward_id: u64,
    pub tiled: bool,
    pub assets: Vec<AssetLink>,
}
#[derive(Serialize)]
pub struct AssetLink { pub kind: String, pub url: String }

enum Input { Reward(u64), Image { appid: u64, hash: String }, Market { appid: u64, name: String } }

fn https(url: &Url) -> bool {
    url.scheme() == "https" && url.port().is_none() && url.username().is_empty() && url.password().is_none()
}

// Only Steam.Style and trusted Steam media hosts may receive network requests.
// Store links are parsed locally and are never requested.
fn steam_url(url: &Url) -> bool {
    https(url) && url.host_str().is_some_and(|host| host == STYLE_API || CDNS.contains(&host))
}

fn asset_identity(url: &Url) -> Option<(u64, String)> {
    if !https(url) || !CDNS.contains(&url.host_str()?) { return None; }
    let parts: Vec<_> = url.path().strip_prefix(ASSET_ROOT)?.split('/').collect();
    if parts.len() != 2 { return None; }
    let appid = parts[0].parse::<u64>().ok().filter(|id| *id > 0)?;
    let (hash, _) = parts[1].rsplit_once('.')?;
    if hash.len() != 40 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) { return None; }
    Some((appid, hash.to_ascii_lowercase()))
}

fn market_identity(url: &Url) -> Option<(u64, String)> {
    if !https(url) || url.host_str() != Some("steamcommunity.com") { return None; }
    let parts: Vec<_> = url.path().trim_end_matches('/').split('/').skip(1).collect();
    if parts.len() != 4 || parts[..3] != ["market", "listings", "753"] { return None; }
    let decoded = percent_encoding::percent_decode_str(parts[3]).decode_utf8().ok()?;
    let (appid, name) = decoded.split_once('-')?;
    let appid = appid.parse::<u64>().ok().filter(|id| *id > 0)?;
    if name.trim().is_empty() || name.len() > 512 { return None; }
    Some((appid, name.to_owned()))
}

fn background_name(name: &str) -> &str {
    const SUFFIX: &str = " (Profile Background)";
    if name.to_ascii_lowercase().ends_with(&SUFFIX.to_ascii_lowercase()) {
        name[..name.len() - SUFFIX.len()].trim_end()
    } else { name }
}

fn parse_input(link: &str) -> Result<Input, String> {
    let invalid = "请输入 Steam 点数商店背景链接、Steam 市场背景链接或 Steam CDN 静态图片链接。";
    let url = Url::parse(link.trim()).map_err(|_| invalid)?;
    if !https(&url) { return Err(invalid.into()); }
    if url.host_str() == Some(STORE) {
        let parts: Vec<_> = url.path().trim_end_matches('/').split('/').skip(1).collect();
        if !parts.starts_with(&["points", "shop"]) || parts.len() < 4 || parts[parts.len() - 2] != "reward" {
            return Err(invalid.into());
        }
        if parts.get(2) == Some(&"c") && parts.get(3) != Some(&"backgrounds") {
            return Err("此链接不是个人资料背景分类。".into());
        }
        return parts.last().and_then(|id| id.parse::<u64>().ok()).filter(|id| *id > 0)
            .map(Input::Reward).ok_or_else(|| invalid.into());
    }
    if url.host_str() == Some("steamcommunity.com") {
        let (appid, name) = market_identity(&url).ok_or("请输入 Steam 市场中有效的个人资料背景链接（/market/listings/753/…）。")?;
        return Ok(Input::Market { appid, name });
    }
    let extension = url.path().rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
    if !matches!(extension.as_str(), "jpg" | "jpeg" | "png" | "webp") { return Err(invalid.into()); }
    let (appid, hash) = asset_identity(&url).ok_or(invalid)?;
    Ok(Input::Image { appid, hash })
}

fn number(value: &Value) -> Option<u64> {
    value.as_u64().or_else(|| value.as_str()?.parse().ok())
}

fn asset_url(value: &str, appid: u64, extensions: &[&str]) -> Option<Url> {
    let url = Url::parse(value).ok()?;
    let (actual_appid, _) = asset_identity(&url)?;
    let extension = url.path().rsplit('.').next()?.to_ascii_lowercase();
    (actual_appid == appid && extensions.contains(&extension.as_str())).then_some(url)
}

async fn api_json(client: &Client, url: Url) -> Result<Value, String> {
    let bytes = read(client, url, 8_000_000).await.map_err(|error| match error.as_str() {
        "HTTP 404" => "Steam.Style API 未找到对应物品。".to_owned(),
        "HTTP 429" => "Steam.Style API 请求过于频繁，请稍后重试。".to_owned(),
        _ => format!("Steam.Style API 请求失败：{error}。"),
    })?;
    serde_json::from_slice(&bytes).map_err(|_| "Steam.Style API 返回了无法读取的商品数据。".into())
}

async fn find_item(client: &Client, input: Input) -> Result<Value, String> {
    if let Input::Reward(id) = input {
        let url = Url::parse(&format!("https://{STYLE_API}/item/{id}")).unwrap();
        let entry = api_json(client, url).await?;
        if number(&entry["item"]["id"]) != Some(id) {
            return Err("Steam.Style API 返回的物品与 Reward ID 不匹配。".into());
        }
        return Ok(entry);
    }
    let appid = match &input { Input::Image { appid, .. } | Input::Market { appid, .. } => *appid, _ => unreachable!() };
    let mut exact = BTreeMap::new();
    let mut normalized = BTreeMap::new();
    let mut seen = 0;
    // Both image and market inputs scan the exact app's profile backgrounds.
    // Do not filter by animated: the same item can provide an image and video.
    for offset in (0..=10_000).step_by(100) {
        let url = Url::parse_with_params(&format!("https://{STYLE_API}/search"), &[
            ("app_id", appid.to_string()), ("category", "profile backgrounds".into()),
            ("include_unavailable", "true".into()), ("limit", "100".into()),
            ("offset", offset.to_string()), ("sort", "oldest".into()),
        ]).unwrap();
        let page = api_json(client, url).await?;
        let results = page["results"].as_array().ok_or("Steam.Style API 的搜索结果格式不正确。")?;
        seen += results.len();
        for entry in results {
            if number(&entry["app"]["id"]) != Some(appid)
                || entry["item"]["category"].as_str() != Some("profile backgrounds") { continue; }
            let (is_exact, is_normalized) = match &input {
                Input::Image { hash, .. } => {
                    let images = &entry["item"]["assets"]["images"];
                    (["large", "small"].iter().any(|size| {
                        images[*size].as_str().and_then(|s| Url::parse(s).ok()).and_then(|url| asset_identity(&url))
                            .is_some_and(|(actual_appid, actual_hash)| actual_appid == appid && actual_hash == *hash)
                    }), false)
                }
                Input::Market { name, .. } => {
                    let market_name = entry["urls"]["market"]["item"].as_str().and_then(|value| Url::parse(value).ok())
                        .and_then(|url| market_identity(&url)).filter(|(id, _)| *id == appid).map(|(_, name)| name);
                    let names = [entry["item"]["name"].as_str(), entry["item"]["title"].as_str(), market_name.as_deref()];
                    let full = names.iter().flatten().any(|candidate| *candidate == name);
                    let clean = background_name(name);
                    let simplified = !clean.is_empty() && names.iter().flatten().any(|candidate| background_name(candidate) == clean);
                    (full, simplified)
                }
                _ => unreachable!(),
            };
            if is_exact || is_normalized {
                let id = number(&entry["item"]["id"]).ok_or("Steam.Style API 物品缺少有效 ID。")?;
                if is_exact { exact.insert(id, entry.clone()); }
                if is_normalized { normalized.insert(id, entry.clone()); }
            }
        }
        if results.len() < 100 {
            // Prefer the original full name. Only normalize the known background
            // type suffix when no full-name match exists; never use fuzzy search.
            let matches = if !exact.is_empty() { exact } else { normalized };
            if matches.len() > 1 {
                return Err("该链接匹配到多个背景物品，无法唯一确定，请改用点数商店链接或原图链接。".into());
            }
            return matches.into_values().next().ok_or_else(|| if seen == 0 {
                "Steam.Style API 未找到该 AppID 的背景物品。".into()
            } else if matches!(input, Input::Market { .. }) {
                "未找到与市场链接 AppID 和物品名称精确匹配的背景，未选择其他同游戏背景。".into()
            } else { "未找到与该图片 Hash 精确匹配的背景，未选择其他同游戏背景。".into() });
        }
    }
    Err("该应用背景过多，无法完成全部精确匹配，请使用点数商店商品链接。".into())
}

fn select_assets(entry: &Value, material_type: MaterialType) -> Result<Vec<(String, Url)>, String> {
    let item = &entry["item"];
    if item["category"].as_str() != Some("profile backgrounds") {
        return Err("该物品不是个人资料背景。".into());
    }
    let appid = number(&entry["app"]["id"]).ok_or("Steam.Style API 物品缺少 AppID。")?;
    let assets = &item["assets"];
    match material_type {
        MaterialType::Static => {
            let image = assets["images"]["large"].as_str().filter(|s| !s.is_empty())
                .ok_or("该背景不包含静态素材")?;
            let url = asset_url(image, appid, &["jpg", "jpeg", "png", "webp"])
                .ok_or("Steam.Style API 返回的静态原始素材地址无效或与物品 AppID 不符。")?;
            Ok(vec![("image".into(), url)])
        }
        MaterialType::Animated => {
            let mut result = Vec::new();
            for kind in ["mp4", "webm"] {
                if let Some(value) = assets["videos"][kind]["large"].as_str().filter(|s| !s.is_empty()) {
                    let url = asset_url(value, appid, &[kind])
                        .ok_or("Steam.Style API 返回的动态原始素材地址无效或与物品 AppID 不符。")?;
                    result.push((kind.to_owned(), url));
                }
            }
            if result.is_empty() { return Err("该背景不包含动态素材".into()); }
            Ok(result)
        }
    }
}

async fn read(client: &Client, url: Url, max: usize) -> Result<Vec<u8>, String> {
    let mut response = client.get(url).send().await.map_err(|error| {
        if error.is_timeout() { "连接超时".to_owned() }
        else if error.is_connect() { "无法连接或连接被重置".to_owned() }
        else { format!("请求失败：{error}") }
    })?;
    if !response.status().is_success() { return Err(format!("HTTP {}", response.status().as_u16())); }
    if response.content_length().is_some_and(|size| size > max as u64) { return Err("文件超过大小上限".into()); }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "下载中断")? {
        if bytes.len() + chunk.len() > max { return Err("文件超过大小上限".into()); }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn format(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[255, 216, 255]) { Some("jpg") }
    else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") { Some("png") }
    else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") { Some("webp") }
    else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") { Some("gif") }
    else if bytes.get(4..8) == Some(b"ftyp") { Some("mp4") }
    else if bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) && bytes.iter().take(256).copied().collect::<Vec<_>>().windows(4).any(|part| part == b"webm") { Some("webm") }
    else { None }
}

async fn download(client: &Client, source: Url, kind: String, id: u64) -> Result<(Source, tempfile::NamedTempFile), String> {
    let original = source.to_string();
    let mut paths = vec![source.clone()];
    if source.host_str() != Some(CDNS[0]) {
        let mut alternate = source;
        if alternate.set_host(Some(CDNS[0])).is_ok() { paths.push(alternate); }
    }
    let mut failures = Vec::new();
    for url in paths {
        match read(client, url.clone(), 100 * 1024 * 1024).await {
            Ok(bytes) => {
                let actual = format(&bytes).filter(|actual| {
                    if kind == "image" { matches!(*actual, "jpg" | "png" | "webp") }
                    else { *actual == kind }
                }).ok_or_else(|| format!("Steam CDN 返回了不匹配的文件格式。\n目标链接：{url}"))?;
                let handle = format!("{id}-{actual}");
                let mut file = tempfile::NamedTempFile::new().map_err(|_| format!("无法创建临时下载文件。\n目标链接：{url}"))?;
                file.write_all(&bytes).map_err(|_| format!("无法写入临时下载文件。\n目标链接：{url}"))?;
                return Ok((Source { handle, kind: actual.into(), url: url.into() }, file));
            }
            Err(error) => failures.push(format!("{url}\n{error}")),
        }
    }
    Err(format!("原始素材 {kind} 下载失败。\n目标链接：{original}\n尝试详情：\n{}", failures.join("\n")))
}

pub async fn import(link: &str, material_type: MaterialType) -> Result<(Import, Vec<(String, tempfile::NamedTempFile)>), String> {
    let input = parse_input(link)?;
    let client = client()?;
    let entry = find_item(&client, input).await?;
    let item = &entry["item"];
    let id = number(&item["id"]).ok_or("Steam.Style API 物品缺少有效 ID。")?;
    let mut assets = select_assets(&entry, material_type)?.into_iter();
    let name = item["title"].as_str().filter(|s| !s.trim().is_empty())
        .or_else(|| item["name"].as_str()).map(str::to_owned).unwrap_or_else(|| format!("Steam {id}"));
    let first = assets.next().ok_or("该背景不包含所选类型的原始素材。")?;
    let (a, b) = tokio::join!(
        download(&client, first.1, first.0, id),
        async { if let Some((kind, url)) = assets.next() { Some(download(&client, url, kind, id).await) } else { None } }
    );
    let mut files = Vec::new();
    let mut downloads = Vec::new();
    let mut notes = Vec::new();
    for result in std::iter::once(a).chain(b) {
        match result {
            Ok((source, file)) => { downloads.push((source.handle.clone(), file)); files.push(source); }
            Err(error) => notes.push(error),
        }
    }
    if files.is_empty() { return Err(notes.join(" ")); }
    Ok((Import { name, reward_id: id, tiled: item["tiled"].as_bool().unwrap_or(false), files, notes }, downloads))
}

fn client() -> Result<Client, String> {
    Client::builder().user_agent("Mozilla/5.0 SteamArtworkTool/0.3")
        .timeout(Duration::from_secs(30)).connect_timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 4 || !steam_url(attempt.url()) {
                attempt.error("unexpected background service redirect")
            } else { attempt.follow() }
        })).build().map_err(|error| error.to_string())

}

pub async fn resolve(link: &str) -> Result<SearchResult, String> {
    let entry = find_item(&client()?, parse_input(link)?).await?;
    let item = &entry["item"];
    if item["category"].as_str() != Some("profile backgrounds") { return Err("该物品不是个人资料背景。".into()); }
    let appid = number(&entry["app"]["id"]).ok_or("Steam.Style API 缺少 AppID。")?;
    let reward_id = number(&item["id"]).ok_or("Steam.Style API 缺少物品 ID。")?;
    let name = item["title"].as_str().filter(|value| !value.is_empty()).or_else(|| item["name"].as_str())
        .map(str::to_owned).unwrap_or_else(|| format!("Steam {reward_id}"));
    let mut assets = Vec::new();
    if let Some(url) = item["assets"]["images"]["large"].as_str()
        .and_then(|value| asset_url(value, appid, &["jpg", "jpeg", "png", "webp"])) {
        assets.push(AssetLink { kind: "image".into(), url: url.into() });
    }
    for kind in ["mp4", "webm"] {
        if let Some(url) = item["assets"]["videos"][kind]["large"].as_str()
            .and_then(|value| asset_url(value, appid, &[kind])) {
            assets.push(AssetLink { kind: kind.into(), url: url.into() });
        }
    }
    Ok(SearchResult { name, appid, reward_id, tiled: item["tiled"].as_bool().unwrap_or(false), assets })
}

pub async fn download_source(url: &str, kind: &str, id: u64) -> Result<(Source, tempfile::NamedTempFile), String> {
    let url = Url::parse(url).map_err(|_| "素材 URL 无效。")?;
    let (appid, _) = asset_identity(&url).ok_or("素材地址不属于可信 Steam CDN。")?;
    let extensions: &[&str] = match kind { "image" => &["jpg", "jpeg", "png", "webp"], "mp4" => &["mp4"], "webm" => &["webm"], _ => return Err("素材类型无效。".into()) };
    let url = asset_url(url.as_str(), appid, extensions).ok_or("素材格式与地址不符。")?;
    download(&client()?, url, kind.into(), id).await
}
