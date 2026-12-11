use crate::auth;
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use reqwest::{redirect, Client};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    net::{Ipv4Addr, Ipv6Addr},
    path::{Path as FilePath, PathBuf},
    sync::Arc,
    time::Duration,
};
use tokio::{fs, sync::Semaphore, task::JoinSet};
use url::Url;

const MAX_BATCH_ITEMS: usize = 2_000;
const MAX_HTML_BYTES: usize = 1_024 * 1_024;
const MAX_ICON_BYTES: usize = 512 * 1_024;
const INLINE_ICON_BYTES: usize = 16 * 1_024;
const MAX_REDIRECTS: usize = 4;
const MISSING_ICON_TTL: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const MISSING_ICON_VERSION: &str = "hosted-fallback-v1:";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveBatchPayload {
    pub urls: Vec<String>,
    #[serde(default)]
    pub force_refresh: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalIconPayload {
    pub origin: String,
    pub data_url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedFavicon {
    pub origin: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
}

#[derive(Serialize)]
pub struct ResolveBatchResponse {
    pub items: Vec<ResolvedFavicon>,
}

#[derive(Clone)]
struct CachedIcon {
    bytes: Vec<u8>,
    content_type: String,
}

pub async fn resolve_batch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<ResolveBatchPayload>,
) -> Response {
    let Some(user) = auth::authenticate_session(&state, &headers).await else {
        return auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    if payload.urls.len() > MAX_BATCH_ITEMS {
        return auth::error(
            StatusCode::BAD_REQUEST,
            "favicon_batch_too_large",
            "一次最多解析 2000 个网站图标",
        );
    }

    let mut origins = payload
        .urls
        .iter()
        .filter_map(|value| normalize_http_origin(value))
        .collect::<Vec<_>>();
    origins.sort();
    origins.dedup();

    let client = match build_client(payload.force_refresh) {
        Ok(client) => client,
        Err(error) => {
            tracing::error!(?error, "favicon HTTP client creation failed");
            return auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "favicon_client_failed",
                "网站图标服务初始化失败",
            );
        }
    };
    let semaphore = Arc::new(Semaphore::new(32));
    let mut tasks = JoinSet::new();
    let force_refresh = payload.force_refresh;
    for origin in origins {
        let client = client.clone();
        let semaphore = semaphore.clone();
        let data_dir = state.data_dir.clone();
        let private_data_dir = private_icon_data_dir(&data_dir, user.id);
        tasks.spawn(async move {
            let _permit = semaphore.acquire_owned().await.ok()?;
            // A local origin can only be read from this account's client-supplied
            // cache. It must never reach the server's network discovery code.
            if normalize_origin(&origin).is_none() {
                let key = cache_key(&origin);
                let icon = read_cached_icon(&cache_path(&private_data_dir, &key)).await?;
                return Some(resolved_favicon(origin, &key, &icon));
            }
            resolve_origin(&client, &data_dir, origin, force_refresh).await
        });
    }

    let mut items = Vec::new();
    while let Some(result) = tasks.join_next().await {
        if let Ok(Some(item)) = result {
            items.push(item);
        }
    }
    items.sort_by(|left, right| left.origin.cmp(&right.origin));
    Json(ResolveBatchResponse { items }).into_response()
}

pub async fn serve_cached(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(key): Path<String>,
) -> Response {
    let Some(user) = auth::authenticate_session(&state, &headers).await else {
        return auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    if !is_valid_key(&key) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let private_dir = private_icon_data_dir(&state.data_dir, user.id);
    let icon = match read_cached_icon(&cache_path(&private_dir, &key)).await {
        Some(icon) => Some(icon),
        None => read_cached_icon(&cache_path(&state.data_dir, &key)).await,
    };
    let Some(icon) = icon else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mut response = icon.bytes.into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(&icon.content_type)
            .unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream")),
    );
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, max-age=0, must-revalidate"),
    );
    response
}

pub async fn share_local(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<LocalIconPayload>,
) -> Response {
    let Some(user) = auth::authenticate_session(&state, &headers).await else {
        return auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let Some(origin) = normalize_http_origin(&payload.origin).filter(|origin| normalize_origin(origin).is_none()) else {
        return auth::error(StatusCode::BAD_REQUEST, "invalid_local_origin", "仅接收局域网站点图标");
    };
    let Some(icon) = decode_local_icon(&payload.data_url) else {
        return auth::error(StatusCode::BAD_REQUEST, "invalid_local_icon", "网站图标格式无效或文件过大");
    };
    let urls = sqlx::query_scalar::<_, String>(
        "SELECT url FROM library_nodes WHERE user_id = $1 AND node_type = 'bookmark' AND deleted_at IS NULL",
    ).bind(user.id).fetch_all(&state.db).await;
    let Ok(urls) = urls else {
        return auth::error(StatusCode::INTERNAL_SERVER_ERROR, "favicon_library_failed", "无法核对书签");
    };
    if !urls.iter().any(|url| normalize_http_origin(url).as_deref() == Some(&origin)) {
        return auth::error(StatusCode::FORBIDDEN, "favicon_bookmark_required", "请先收藏此网站");
    }
    let key = cache_key(&origin);
    let path = cache_path(&private_icon_data_dir(&state.data_dir, user.id), &key);
    if write_cached_icon(&path, &icon).await.is_err() {
        return auth::error(StatusCode::INTERNAL_SERVER_ERROR, "favicon_write_failed", "网站图标保存失败");
    }
    Json(resolved_favicon(origin, &key, &icon)).into_response()
}

fn private_icon_data_dir(data_dir: &FilePath, user_id: uuid::Uuid) -> PathBuf {
    data_dir.join("accounts").join(user_id.to_string())
}

fn decode_local_icon(data_url: &str) -> Option<CachedIcon> {
    if data_url.len() > MAX_ICON_BYTES * 4 / 3 + 128 { return None; }
    let (metadata, encoded) = data_url.split_once(",")?;
    if !metadata.starts_with("data:image/") || !metadata.ends_with(";base64") { return None; }
    let bytes = base64::engine::general_purpose::STANDARD.decode(encoded).ok()?;
    if bytes.is_empty() || bytes.len() > MAX_ICON_BYTES { return None; }
    let content_type = infer_image_content_type_from_bytes(&bytes)?;
    // SVG is rasterized by the client before sharing; never serve uploaded markup.
    if content_type == "image/svg+xml" { return None; }
    Some(CachedIcon { bytes, content_type })
}

async fn resolve_origin(
    client: &Client,
    data_dir: &FilePath,
    origin: String,
    force_refresh: bool,
) -> Option<ResolvedFavicon> {
    let key = cache_key(&origin);
    let path = cache_path(data_dir, &key);
    if !force_refresh {
        if let Some(icon) = read_cached_icon(&path).await {
            return Some(resolved_favicon(origin, &key, &icon));
        }
        if missing_icon_is_fresh(&path).await {
            return None;
        }
    }
    let discovery = tokio::time::timeout(Duration::from_secs(10), discover_favicon(client, &origin)).await;
    let Some(icon) = discovery.ok().and_then(Result::ok).flatten() else {
        // A failed refresh must never remove a previously working icon.
        let _ = write_missing_marker(&path).await;
        return None;
    };
    write_cached_icon(&path, &icon).await.ok()?;
    Some(resolved_favicon(origin, &key, &icon))
}

fn build_client(force_refresh: bool) -> Result<Client, reqwest::Error> {
    let mut headers = reqwest::header::HeaderMap::new();
    if force_refresh {
        headers.insert(reqwest::header::CACHE_CONTROL, reqwest::header::HeaderValue::from_static("no-cache"));
    }
    Client::builder()
        .default_headers(headers)
        .connect_timeout(Duration::from_secs(1))
        .timeout(Duration::from_secs(3))
        .redirect(redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= MAX_REDIRECTS {
                attempt.stop()
            } else if is_safe_remote_url(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .user_agent("WOTTY-Bookmark-Favicon/1.0")
        .build()
}

async fn discover_favicon(
    client: &Client,
    origin: &str,
) -> Result<Option<CachedIcon>, reqwest::Error> {
    discover_favicon_with_fallbacks(client, origin, hosted_icon_candidates(origin)).await
}

fn hosted_icon_candidates(origin: &str) -> Vec<Url> {
    let Ok(parsed) = Url::parse(origin) else { return Vec::new(); };
    if !is_safe_remote_url(&parsed) { return Vec::new(); }
    let Some(url::Host::Domain(host)) = parsed.host() else { return Vec::new(); };
    let host = host.strip_prefix("www.").unwrap_or(host);
    if !host.contains('.') || host.ends_with(".test") || host.ends_with(".invalid") {
        return Vec::new();
    }
    [
        format!("https://icons.duckduckgo.com/ip3/{host}.ico"),
        format!("https://www.google.com/s2/favicons?domain={host}&sz=64"),
        format!("https://favicon.im/{host}"),
        format!("https://icon.horse/icon/{host}"),
    ].into_iter().filter_map(|value| Url::parse(&value).ok()).collect()
}

async fn discover_favicon_with_fallbacks(
    client: &Client,
    origin: &str,
    fallbacks: Vec<Url>,
) -> Result<Option<CachedIcon>, reqwest::Error> {
    let (page_url, mut candidates) = match client.get(origin).send().await {
        Ok(homepage) => {
            let page_url = homepage.url().clone();
            let html = read_limited(homepage, MAX_HTML_BYTES).await.unwrap_or_default();
            (page_url.clone(), parse_icon_links(&html, &page_url))
        }
        Err(_) => (Url::parse(origin).expect("origin was normalized before discovery"), Vec::new()),
    };
    for path in [
        "/favicon.ico",
        "/favicon.svg",
        "/favicon.png",
        "/favicon-32x32.png",
        "/favicon-16x16.png",
        "/apple-touch-icon.png",
        "/apple-touch-icon-precomposed.png",
    ] {
        if let Ok(url) = page_url.join(path) {
            candidates.push(url);
        }
    }
    let candidates = candidates
        .into_iter()
        .filter(|candidate| is_safe_remote_url(candidate))
        .map(|candidate| candidate.to_string())
        .collect::<std::collections::HashSet<_>>()
        .into_iter()
        .take(20)
        .filter_map(|value| Url::parse(&value).ok())
        .collect::<Vec<_>>();
    if let Some(icon) = fetch_first_icon(client, candidates).await {
        return Ok(Some(icon));
    }
    Ok(fetch_prioritized_icon(client, fallbacks).await)
}

async fn fetch_prioritized_icon(client: &Client, candidates: Vec<Url>) -> Option<CachedIcon> {
    let mut tasks = JoinSet::new();
    for (priority, candidate) in candidates.into_iter().enumerate() {
        let client = client.clone();
        tasks.spawn(async move { (priority, fetch_icon_candidate(&client, candidate).await) });
    }
    let mut completed = std::collections::BTreeMap::new();
    let mut next_priority = 0;
    while let Some(result) = tasks.join_next().await {
        if let Ok((priority, icon)) = result {
            completed.insert(priority, icon);
        }
        while let Some(icon) = completed.remove(&next_priority) {
            next_priority += 1;
            if let Some(icon) = icon {
                tasks.abort_all();
                return Some(icon);
            }
        }
    }
    // A panicked task must not hide a usable lower-priority result.
    completed.into_values().flatten().next()
}

async fn fetch_first_icon(client: &Client, candidates: Vec<Url>) -> Option<CachedIcon> {
    let mut tasks = JoinSet::new();
    for candidate in candidates {
        let client = client.clone();
        tasks.spawn(async move { fetch_icon_candidate(&client, candidate).await });
    }
    while let Some(result) = tasks.join_next().await {
        if let Ok(Some(icon)) = result {
            tasks.abort_all();
            return Some(icon);
        }
    }
    None
}

async fn fetch_icon_candidate(client: &Client, candidate: Url) -> Option<CachedIcon> {
    let response = client.get(candidate.clone()).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let declared_content_type = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned);
    let bytes = read_limited(response, MAX_ICON_BYTES).await.ok()?;
    if bytes.is_empty() {
        return None;
    }
    let content_type = declared_content_type
        .as_deref()
        .and_then(normalize_image_content_type)
        .or_else(|| infer_image_content_type_from_bytes(&bytes))
        .or_else(|| {
            let declared_is_missing = declared_content_type.is_none();
            let declared_is_generic = declared_content_type
                .as_deref()
                .map(|value| value.split(';').next().unwrap_or(value).trim().eq_ignore_ascii_case("application/octet-stream"))
                .unwrap_or(false);
            (declared_is_missing || declared_is_generic).then(|| infer_image_content_type(&candidate)).flatten()
        })?;
    Some(CachedIcon { bytes, content_type })
}

async fn read_limited(
    mut response: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, reqwest::Error> {
    if response
        .content_length()
        .is_some_and(|length| length > max_bytes as u64)
    {
        return Ok(Vec::new());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        if bytes.len().saturating_add(chunk.len()) > max_bytes {
            return Ok(Vec::new());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn parse_icon_links(html: &[u8], base: &Url) -> Vec<Url> {
    let text = String::from_utf8_lossy(html);
    let mut output = Vec::new();
    for tag in text
        .split('<')
        .filter_map(|part| part.split_once('>'))
        .map(|(tag, _)| tag)
    {
        let lower = tag.to_ascii_lowercase();
        if !lower.starts_with("link") && !lower.contains(" link") {
            continue;
        }
        let rel = attribute_value(tag, "rel")
            .unwrap_or_default()
            .to_ascii_lowercase();
        if !rel.split_whitespace().any(|value| {
            value == "icon"
                || value == "shortcut"
                || value.starts_with("apple-touch-icon")
                || value == "mask-icon"
        }) {
            continue;
        }
        let Some(href) = attribute_value(tag, "href") else {
            continue;
        };
        if let Ok(url) = base.join(&href) {
            output.push(url);
        }
    }
    output
}

fn attribute_value(tag: &str, name: &str) -> Option<String> {
    let bytes = tag.as_bytes();
    let name_bytes = name.as_bytes();
    let mut index = 0;
    while index + name_bytes.len() < bytes.len() {
        if !bytes[index..].starts_with(name_bytes)
            || index > 0 && bytes[index - 1].is_ascii_alphanumeric()
        {
            index += 1;
            continue;
        }
        let mut cursor = index + name_bytes.len();
        while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        if cursor >= bytes.len() || bytes[cursor] != b'=' {
            index += 1;
            continue;
        }
        cursor += 1;
        while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        if cursor >= bytes.len() {
            return None;
        }
        let quote = bytes[cursor];
        if quote == b'\'' || quote == b'"' {
            let start = cursor + 1;
            let end = bytes[start..].iter().position(|byte| *byte == quote)? + start;
            return Some(tag[start..end].to_string());
        }
        let start = cursor;
        let end = bytes[start..]
            .iter()
            .position(|byte| byte.is_ascii_whitespace())
            .map(|value| value + start)
            .unwrap_or(bytes.len());
        return Some(tag[start..end].trim_end_matches('/').to_string());
    }
    None
}

fn normalize_image_content_type(value: &str) -> Option<String> {
    let value = value.split(';').next()?.trim().to_ascii_lowercase();
    matches!(
        value.as_str(),
        "image/x-icon"
            | "image/vnd.microsoft.icon"
            | "image/png"
            | "image/jpeg"
            | "image/gif"
            | "image/webp"
            | "image/svg+xml"
    )
    .then_some(value)
}

fn infer_image_content_type(url: &Url) -> Option<String> {
    let path = url.path().to_ascii_lowercase();
    if path.ends_with(".ico") {
        Some("image/x-icon".to_owned())
    } else if path.ends_with(".svg") {
        Some("image/svg+xml".to_owned())
    } else if path.ends_with(".png") {
        Some("image/png".to_owned())
    } else if path.ends_with(".jpg") || path.ends_with(".jpeg") {
        Some("image/jpeg".to_owned())
    } else if path.ends_with(".gif") {
        Some("image/gif".to_owned())
    } else if path.ends_with(".webp") {
        Some("image/webp".to_owned())
    } else {
        None
    }
}

fn infer_image_content_type_from_bytes(bytes: &[u8]) -> Option<String> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png".to_owned())
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif".to_owned())
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg".to_owned())
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp".to_owned())
    } else if bytes.starts_with(&[0x00, 0x00, 0x01, 0x00]) {
        Some("image/x-icon".to_owned())
    } else {
        let text = String::from_utf8_lossy(bytes);
        let trimmed = text.trim_start_matches(['\u{feff}', ' ', '\t', '\r', '\n']);
        trimmed.contains("<svg").then_some("image/svg+xml".to_owned())
    }
}

fn normalize_origin(value: &str) -> Option<String> {
    let parsed = Url::parse(value).ok()?;
    if !is_safe_remote_url(&parsed) {
        return None;
    }
    Some(parsed.origin().ascii_serialization())
}

fn normalize_http_origin(value: &str) -> Option<String> {
    let parsed = Url::parse(value).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host().is_none()
        || !parsed.username().is_empty() || parsed.password().is_some() { return None; }
    Some(parsed.origin().ascii_serialization())
}

fn is_safe_remote_url(url: &Url) -> bool {
    if url.scheme() != "http" && url.scheme() != "https" {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    if !host.contains('.') && !host.contains(':')
        || [".localhost", ".local", ".lan", ".internal", ".home", ".home.arpa"].iter().any(|suffix| host.ends_with(suffix))
        || host == "home.arpa"
    {
        return false;
    }
    match url.host() {
        Some(url::Host::Ipv4(address)) => !is_private_ipv4(address),
        Some(url::Host::Ipv6(address)) => !is_private_ipv6(address),
        _ => true,
    }
}

fn is_private_ipv4(address: Ipv4Addr) -> bool {
    address.is_private()
        || address.is_loopback()
        || address.is_link_local()
        || address.is_broadcast()
        || address.is_unspecified()
        || address.octets()[0] == 100 && (64..=127).contains(&address.octets()[1])
        || address.octets()[0] == 169 && address.octets()[1] == 254
}

fn is_private_ipv6(address: Ipv6Addr) -> bool {
    address.to_ipv4().is_some_and(is_private_ipv4)
        || address.is_loopback()
        || address.is_unspecified()
        || address.segments()[0] & 0xfe00 == 0xfc00
        || address.segments()[0] & 0xffc0 == 0xfe80
}

fn resolved_favicon(origin: String, key: &str, icon: &CachedIcon) -> ResolvedFavicon {
    let data_url = (icon.bytes.len() <= INLINE_ICON_BYTES).then(|| {
        format!(
            "data:{};base64,{}",
            icon.content_type,
            base64::engine::general_purpose::STANDARD.encode(&icon.bytes)
        )
    });
    ResolvedFavicon {
        origin,
        url: format!("/api/v1/library/favicons/{key}"),
        data_url,
    }
}

fn cache_key(origin: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(origin.as_bytes()))
}

fn cache_path(data_dir: &FilePath, key: &str) -> PathBuf {
    data_dir.join("favicon-cache").join(format!("{key}.bin"))
}

fn metadata_path(path: &FilePath) -> PathBuf {
    path.with_extension("meta")
}

fn is_valid_key(key: &str) -> bool {
    key.len() == 43
        && key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

async fn write_cached_icon(path: &FilePath, icon: &CachedIcon) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).await?;
    }
    let temp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    fs::write(&temp, &icon.bytes).await?;
    fs::rename(&temp, path).await?;
    let _ = fs::remove_file(missing_marker_path(path)).await;
    fs::write(metadata_path(path), &icon.content_type).await
}

fn missing_marker_path(path: &FilePath) -> PathBuf {
    path.with_extension("missing")
}

async fn write_missing_marker(path: &FilePath) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).await?;
    }
    fs::write(missing_marker_path(path), format!("{MISSING_ICON_VERSION}{}", chrono::Utc::now().to_rfc3339())).await
}

async fn missing_icon_is_fresh(path: &FilePath) -> bool {
    // Earlier versions never tried hosted icons. Retry their failures once so
    // an existing seven-day marker cannot hide a now-available fallback.
    let Ok(marker) = fs::read_to_string(missing_marker_path(path)).await else {
        return false;
    };
    if !marker.starts_with(MISSING_ICON_VERSION) {
        return false;
    }
    let Ok(metadata) = fs::metadata(missing_marker_path(path)).await else {
        return false;
    };
    metadata
        .modified()
        .ok()
        .and_then(|modified| modified.elapsed().ok())
        .is_some_and(|age| age < MISSING_ICON_TTL)
}

async fn read_cached_icon(path: &FilePath) -> Option<CachedIcon> {
    let bytes = fs::read(path).await.ok()?;
    if bytes.len() > MAX_ICON_BYTES {
        return None;
    }
    let content_type = fs::read_to_string(metadata_path(path)).await.ok()?;
    let content_type = normalize_image_content_type(&content_type)?;
    Some(CachedIcon {
        bytes,
        content_type,
    })
}

#[cfg(test)]
mod tests {
    use super::{
        attribute_value, is_private_ipv4, is_private_ipv6, is_safe_remote_url, normalize_origin,
        infer_image_content_type_from_bytes, parse_icon_links,
    };
    use std::net::{Ipv4Addr, Ipv6Addr};
    use url::Url;

    #[tokio::test]
    async fn client_icons_require_a_bookmark_and_stay_with_their_account_and_port() {
        use axum::{body::{Body, to_bytes}, http::Request};
        use base64::Engine;
        use sha2::{Digest, Sha256};
        use tower::ServiceExt;
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("../../migrations").run(&db).await.unwrap();
        let first = uuid::Uuid::new_v4();
        let second = uuid::Uuid::new_v4();
        for (id, token) in [(first, "bv_local-first"), (second, "bv_local-second")] {
            sqlx::query("INSERT INTO users (id, login_identifier, password_hash) VALUES ($1, $2, 'hash')")
                .bind(id).bind(id.to_string()).execute(&db).await.unwrap();
            sqlx::query("INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, '2099-01-01')")
                .bind(uuid::Uuid::new_v4()).bind(id).bind(format!("{:x}", Sha256::digest(token.as_bytes()))).execute(&db).await.unwrap();
        }
        // A listening origin detects accidental server-side LAN discovery.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        sqlx::query("INSERT INTO library_nodes (id, user_id, node_type, title, url) VALUES ($1, $2, 'bookmark', 'Local', $3)")
            .bind(uuid::Uuid::new_v4()).bind(first).bind(format!("{origin}/app/")).execute(&db).await.unwrap();
        let dir = std::env::temp_dir().join(format!("bookmark-local-icon-{}", uuid::Uuid::new_v4()));
        let app = crate::app_router(crate::state::AppState {
            db, data_dir: dir.clone(), version: "test".into(),
            auth_rate_limiter: std::sync::Arc::new(crate::state::AuthRateLimiter::default()),
            master_key: std::sync::Arc::new(crate::floccus_crypto::MasterKey::for_tests()),
        });
        let send = |token: &'static str, path: String, payload: Option<serde_json::Value>| {
            let app = app.clone();
            async move {
                let request = Request::builder().method(if payload.is_some() { "POST" } else { "GET" })
                    .uri(path).header("authorization", format!("Bearer {token}"))
                    .header("content-type", "application/json")
                    .body(payload.map_or_else(Body::empty, |value| Body::from(value.to_string()))).unwrap();
                let response = app.oneshot(request).await.unwrap();
                let status = response.status();
                let headers = response.headers().clone();
                (status, headers, to_bytes(response.into_body(), 1024 * 1024).await.unwrap())
            }
        };
        let resolve = "/api/v1/library/favicons".to_owned();
        let share = "/api/v1/library/favicons/local".to_owned();
        let png = base64::engine::general_purpose::STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==").unwrap();
        let data_url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png));
        let payload = serde_json::json!({"origin": origin, "dataUrl": data_url});
        let missing = send("bv_local-first", resolve.clone(), Some(serde_json::json!({"urls":[origin]}))).await;
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&missing.2).unwrap()["items"], serde_json::json!([]));
        assert_eq!(send("invalid", share.clone(), Some(payload.clone())).await.0, 401);
        assert_eq!(send("bv_local-second", share.clone(), Some(payload.clone())).await.0, 403);
        assert_eq!(send("bv_local-first", share.clone(), Some(serde_json::json!({"origin": "https://example.com", "dataUrl": data_url}))).await.0, 400);
        assert_eq!(send("bv_local-first", share.clone(), Some(serde_json::json!({"origin": origin, "dataUrl": "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="}))).await.0, 400);
        let saved = send("bv_local-first", share, Some(payload)).await;
        assert_eq!(saved.0, 200);
        let saved: serde_json::Value = serde_json::from_slice(&saved.2).unwrap();
        let path = saved["url"].as_str().unwrap().to_owned();
        let mine = send("bv_local-first", resolve.clone(), Some(serde_json::json!({"urls":[origin],"forceRefresh":true}))).await;
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&mine.2).unwrap()["items"][0]["dataUrl"], data_url);
        let other = send("bv_local-second", resolve, Some(serde_json::json!({"urls":[origin]}))).await;
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&other.2).unwrap()["items"], serde_json::json!([]));
        assert_eq!(send("bv_local-second", path.clone(), None).await.0, 404);
        let downloaded = send("bv_local-first", path, None).await;
        assert_eq!(downloaded.0, 200);
        assert_eq!(downloaded.1["cache-control"], "private, max-age=0, must-revalidate");
        assert_eq!(&downloaded.2[..], &png);
        let other_port = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port() + 1);
        assert!(super::read_cached_icon(&super::cache_path(&super::private_icon_data_dir(&dir, first), &super::cache_key(&other_port))).await.is_none());
        assert!(tokio::time::timeout(std::time::Duration::from_millis(20), listener.accept()).await.is_err());
        tokio::fs::remove_dir_all(dir).await.unwrap();
    }

    #[test]
    fn uploaded_images_are_bounded_and_local_names_never_reach_public_discovery() {
        assert!(super::decode_local_icon("data:image/png;base64,PGh0bWw+PC9odG1sPg==").is_none());
        assert!(super::decode_local_icon(&format!("data:image/png;base64,{}", "A".repeat(super::MAX_ICON_BYTES * 2))).is_none());
        for value in ["http://nas", "http://router.lan", "http://host.home.arpa", "http://host.local.", "http://[::ffff:10.0.0.1]:8080"] {
            assert!(super::normalize_http_origin(value).is_some());
            assert!(normalize_origin(value).is_none(), "{value}");
        }
    }

    #[test]
    fn force_refresh_is_optional_for_existing_clients() {
        let old: super::ResolveBatchPayload = serde_json::from_str(r#"{"urls":["https://example.com"]}"#).unwrap();
        assert!(!old.force_refresh);
        let refresh: super::ResolveBatchPayload = serde_json::from_str(r#"{"urls":["https://example.com"],"forceRefresh":true}"#).unwrap();
        assert!(refresh.force_refresh);
    }

    #[test]
    fn hosted_fallbacks_match_admin_sources_without_sending_private_hosts() {
        let candidates = super::hosted_icon_candidates("https://linux.do");
        assert_eq!(candidates.iter().map(Url::as_str).collect::<Vec<_>>(), vec![
            "https://icons.duckduckgo.com/ip3/linux.do.ico",
            "https://www.google.com/s2/favicons?domain=linux.do&sz=64",
            "https://favicon.im/linux.do",
            "https://icon.horse/icon/linux.do",
        ]);
        for origin in ["http://localhost", "http://192.168.1.1", "http://intranet.local", "http://intranet", "https://site.test", "https://site.invalid", "https://1.1.1.1"] {
            assert!(super::hosted_icon_candidates(origin).is_empty(), "{origin}");
        }
    }

    #[tokio::test]
    async fn hosted_icon_priority_beats_a_faster_generated_placeholder() {
        use axum::{routing::get, Router};
        use std::sync::{atomic::{AtomicBool, Ordering}, Arc};
        let placeholder_requested = Arc::new(AtomicBool::new(false));
        let requested = placeholder_requested.clone();
        let server = Router::new()
            .route("/real.svg", get(|| async {
                tokio::time::sleep(std::time::Duration::from_millis(80)).await;
                ([("content-type", "image/svg+xml")], "<svg>real-site-logo</svg>")
            }))
            .route("/placeholder.svg", get(move || {
                let requested = requested.clone();
                async move {
                    requested.store(true, Ordering::SeqCst);
                    ([("content-type", "image/svg+xml")], "<svg>generated-letter-L</svg>")
                }
            }))
            .fallback(get(|| async { axum::http::StatusCode::NOT_FOUND }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let task = tokio::spawn(async move { axum::serve(listener, server).await.unwrap() });
        let base = format!("http://source-priority.test:{}", address.port());
        let client = reqwest::Client::builder().no_proxy().resolve("source-priority.test", address)
            .timeout(std::time::Duration::from_secs(2)).build().unwrap();
        let candidates = |paths: &[&str]| paths.iter().map(|path| Url::parse(&format!("{base}{path}")).unwrap()).collect();
        let icon = super::fetch_prioritized_icon(&client, candidates(&["/real.svg", "/placeholder.svg"]))
            .await.expect("a slower real logo must beat a fast generated letter");
        assert_eq!(icon.bytes, b"<svg>real-site-logo</svg>");
        assert!(placeholder_requested.load(Ordering::SeqCst), "sources still download concurrently");
        let recovered = super::fetch_prioritized_icon(&client, candidates(&["/missing", "/real.svg", "/placeholder.svg"]))
            .await.expect("a failed first source must fall back in priority order");
        assert_eq!(recovered.bytes, b"<svg>real-site-logo</svg>");
        task.abort();
        let _ = task.await;
    }

    #[tokio::test]
    async fn timed_out_preferred_icon_does_not_hide_available_fallback() {
        use axum::{routing::get, Router};
        let server = Router::new()
            .route("/slow.svg", get(|| async {
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
                ([("content-type", "image/svg+xml")], "<svg>late</svg>")
            }))
            .route("/real.svg", get(|| async { ([("content-type", "image/svg+xml")], "<svg>real-site-logo</svg>") }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let task = tokio::spawn(async move { axum::serve(listener, server).await.unwrap() });
        let base = format!("http://source-timeout.test:{}", address.port());
        let client = reqwest::Client::builder().no_proxy().resolve("source-timeout.test", address)
            .timeout(std::time::Duration::from_millis(100)).build().unwrap();
        let urls = ["/slow.svg", "/real.svg"].into_iter().map(|path| Url::parse(&format!("{base}{path}")).unwrap()).collect();
        let icon = super::fetch_prioritized_icon(&client, urls).await.expect("use available fallback after preferred request times out");
        assert_eq!(icon.bytes, b"<svg>real-site-logo</svg>");
        task.abort();
        let _ = task.await;
    }

    #[tokio::test]
    async fn blocked_site_uses_hosted_icon_and_retries_legacy_failures() {
        use axum::{routing::get, Router};
        let server = Router::new()
            .route("/hosted/icon", get(|| async { ([("content-type", "image/svg+xml")], "<svg>fallback</svg>") }))
            .fallback(get(|| async { axum::http::StatusCode::FORBIDDEN }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let task = tokio::spawn(async move { axum::serve(listener, server).await.unwrap() });
        let origin = format!("http://blocked-site.test:{}", address.port());
        let client = reqwest::Client::builder().no_proxy().resolve("blocked-site.test", address)
            .timeout(std::time::Duration::from_secs(2)).build().unwrap();
        let data_dir = std::env::temp_dir().join(format!("bookmark-favicon-test-{}", uuid::Uuid::new_v4()));
        let path = super::cache_path(&data_dir, &super::cache_key(&origin));
        tokio::fs::create_dir_all(path.parent().unwrap()).await.unwrap();
        tokio::fs::write(super::missing_marker_path(&path), chrono::Utc::now().to_rfc3339()).await.unwrap();
        assert!(!super::missing_icon_is_fresh(&path).await);
        let icon = super::discover_favicon_with_fallbacks(&client, &origin, vec![Url::parse(&format!("{origin}/hosted/icon")).unwrap()])
            .await.unwrap().expect("hosted fallback remains available after the origin returns 403");
        assert_eq!(icon.bytes, b"<svg>fallback</svg>");
        super::write_cached_icon(&path, &icon).await.unwrap();
        let resolved = super::resolve_origin(&client, &data_dir, origin.clone(), false).await.unwrap();
        assert!(resolved.data_url.unwrap().starts_with("data:image/svg+xml;base64,"));
        assert!(!super::missing_marker_path(&path).exists());
        super::write_missing_marker(&path).await.unwrap();
        assert!(super::missing_icon_is_fresh(&path).await);
        task.abort();
        let _ = task.await;
        tokio::fs::remove_dir_all(data_dir).await.unwrap();
    }

    #[tokio::test]
    async fn refresh_bypasses_both_caches_and_keeps_old_icon_on_failure() {
        use axum::{routing::get, Router};
        use std::sync::{atomic::{AtomicBool, Ordering}, Arc};
        let failing = Arc::new(AtomicBool::new(false));
        let homepage_failing = failing.clone();
        let icon_failing = failing.clone();
        let server = Router::new()
            .route("/", get(move || async move {
                if homepage_failing.load(Ordering::SeqCst) { "" } else { "<link rel='icon' href='/favicon.svg'>" }
            }))
            .fallback(get(move || {
                let failing = icon_failing.clone();
                async move {
                    if failing.load(Ordering::SeqCst) {
                        (axum::http::StatusCode::NOT_FOUND, [("content-type", "text/plain")], "missing")
                    } else {
                        (axum::http::StatusCode::OK, [("content-type", "image/svg+xml")], "<svg>new</svg>")
                    }
                }
            }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let task = tokio::spawn(async move { axum::serve(listener, server).await.unwrap() });
        // A public hostname with test-only DNS keeps production URL validation intact.
        let origin = format!("http://favicon-refresh.test:{}", address.port());
        let client = reqwest::Client::builder().no_proxy()
            .resolve("favicon-refresh.test", address).timeout(std::time::Duration::from_secs(2)).build().unwrap();
        let data_dir = std::env::temp_dir().join(format!("bookmark-favicon-test-{}", uuid::Uuid::new_v4()));
        let path = super::cache_path(&data_dir, &super::cache_key(&origin));
        let old = super::CachedIcon { bytes: b"<svg>old</svg>".to_vec(), content_type: "image/svg+xml".into() };
        super::write_cached_icon(&path, &old).await.unwrap();
        let cached = super::resolve_origin(&client, &data_dir, origin.clone(), false).await.unwrap();
        assert_eq!(cached.data_url, super::resolved_favicon(origin.clone(), &super::cache_key(&origin), &old).data_url);
        let refreshed = super::resolve_origin(&client, &data_dir, origin.clone(), true).await.unwrap();
        assert_ne!(refreshed.data_url, cached.data_url);
        assert_eq!(super::read_cached_icon(&path).await.unwrap().bytes, b"<svg>new</svg>");
        failing.store(true, Ordering::SeqCst);
        assert!(super::resolve_origin(&client, &data_dir, origin.clone(), true).await.is_none());
        assert_eq!(super::read_cached_icon(&path).await.unwrap().bytes, b"<svg>new</svg>");
        tokio::fs::remove_file(&path).await.unwrap();
        assert!(super::resolve_origin(&client, &data_dir, origin.clone(), false).await.is_none());
        failing.store(false, Ordering::SeqCst);
        assert!(super::resolve_origin(&client, &data_dir, origin, true).await.is_some());
        assert!(!super::missing_icon_is_fresh(&path).await);
        task.abort();
        let _ = task.await;
        tokio::fs::remove_dir_all(data_dir).await.unwrap();
    }

    #[test]
    fn rejects_private_and_non_http_targets() {
        assert!(!is_safe_remote_url(
            &Url::parse("http://127.0.0.1").unwrap()
        ));
        assert!(!is_safe_remote_url(
            &Url::parse("http://localhost").unwrap()
        ));
        assert!(!is_safe_remote_url(
            &Url::parse("file:///tmp/icon").unwrap()
        ));
        assert!(is_private_ipv4(Ipv4Addr::new(10, 0, 0, 1)));
        assert!(is_private_ipv6(Ipv6Addr::LOCALHOST));
    }

    #[test]
    fn normalizes_bookmark_to_origin() {
        assert_eq!(
            normalize_origin("https://www.example.com/docs?q=1").as_deref(),
            Some("https://www.example.com")
        );
        assert_eq!(normalize_origin("chrome://settings"), None);
    }

    #[test]
    fn extracts_relative_and_absolute_icon_links() {
        let base = Url::parse("https://example.com/docs/page").unwrap();
        let html = br#"<html><link rel='shortcut icon' href='/assets/icon.png'><link rel="apple-touch-icon" href="https://cdn.example/icon.png"></html>"#;
        let links = parse_icon_links(html, &base);
        assert_eq!(links.len(), 2);
        assert_eq!(links[0].as_str(), "https://example.com/assets/icon.png");
        assert_eq!(
            attribute_value("link href=icon.png", "href").as_deref(),
            Some("icon.png")
        );
    }

    #[test]
    fn infers_image_type_when_servers_send_missing_or_wrong_mime() {
        assert_eq!(
            infer_image_content_type_from_bytes(b"\x89PNG\r\n\x1a\nrest"),
            Some("image/png".to_owned())
        );
        assert_eq!(
            infer_image_content_type_from_bytes(b"<?xml version=\"1.0\"?><svg></svg>"),
            Some("image/svg+xml".to_owned())
        );
        assert_eq!(infer_image_content_type_from_bytes(b"not an image"), None);
    }
}
