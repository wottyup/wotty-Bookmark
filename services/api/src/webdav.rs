use crate::{auth, state::AppState};
use axum::{
    body::{to_bytes, Body},
    extract::{Path, Request, State},
    http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use httpdate::fmt_http_date;
use percent_encoding::percent_decode_str;
use serde::Serialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::{Row, SqlitePool};
use std::{
    path::{Path as FsPath, PathBuf},
    time::Duration,
};
use tokio::{fs, io::AsyncWriteExt};
use url::Url;

const MAX_FILE_BYTES: usize = 10 * 1024 * 1024;
const LOCK_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const MAX_HISTORY_VERSIONS: i64 = 30;

pub async fn handle(
    State(state): State<AppState>,
    Path(path): Path<String>,
    request: Request,
) -> Response {
    let method = request.method().clone();
    if method == Method::OPTIONS {
        return options_response();
    }

    let user = match auth::authenticate_webdav(&state, request.headers()).await {
        Ok(Some(user)) => user,
        Ok(None) => return auth::unauthorized_basic(),
        Err(retry_after) => return auth::rate_limited(retry_after),
    };
    let Some(resource) =
        DavResource::parse(&path, &user.login_identifier, &state.data_dir, user.id)
    else {
        return auth::error(
            StatusCode::NOT_FOUND,
            "dav_path_not_found",
            "WebDAV 路径不存在",
        );
    };
    let depth = request
        .headers()
        .get("depth")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("0");

    match resource {
        DavResource::Collection(collection) => match method.as_str() {
            "PROPFIND" => propfind_collection(&collection, depth).await,
            _ => method_not_allowed(),
        },
        DavResource::File(target) => match method {
            Method::GET => read_file(&target, false).await,
            Method::HEAD => read_file(&target, true).await,
            Method::PUT => write_file(&target, request, &state, user.app_password_id).await,
            Method::DELETE => delete_file(&target, &state, user.app_password_id).await,
            method if method.as_str() == "PROPFIND" => propfind_file(&target).await,
            method if method.as_str() == "MOVE" => {
                move_file(&target, request, &state, user.app_password_id).await
            }
            _ => method_not_allowed(),
        },
    }
}

pub async fn export_file(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(user) = auth::authenticate_session(&state, &headers).await else {
        return auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let path = state
        .data_dir
        .join(user.id.to_string())
        .join("bookmarks.xbel");
    let body = match fs::read(path).await {
        Ok(body) => body,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return auth::error(
                StatusCode::NOT_FOUND,
                "file_not_found",
                "还没有可导出的同步文件",
            )
        }
        Err(error) => {
            tracing::error!(?error, "export WebDAV file failed");
            return auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "export_failed",
                "导出同步文件失败",
            );
        }
    };
    let mut response = (StatusCode::OK, Body::from(body)).into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    response.headers_mut().insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_static("attachment; filename=bookmarks.xbel"),
    );
    response
}

pub async fn import_file(
    State(state): State<AppState>,
    headers: HeaderMap,
    request: Request,
) -> Response {
    let Some(user) = auth::authenticate_session(&state, &headers).await else {
        return auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let target = DavTarget {
        user_id: user.id,
        relative_path: format!("{}/bookmarks.xbel", user.login_identifier),
        file_path: state
            .data_dir
            .join(user.id.to_string())
            .join("bookmarks.xbel"),
        data_root: state.data_dir.clone(),
    };
    if let Err(response) = ensure_unlocked(&target).await {
        return response;
    }
    let body = match to_bytes(request.into_body(), MAX_FILE_BYTES + 1).await {
        Ok(body) if body.len() <= MAX_FILE_BYTES => body,
        Ok(_) => {
            return auth::error(
                StatusCode::PAYLOAD_TOO_LARGE,
                "file_too_large",
                "书签文件不能超过 10 MB",
            )
        }
        Err(_) => return auth::error(StatusCode::BAD_REQUEST, "invalid_body", "无法读取导入文件"),
    };
    let parsed = match validate_import_body(&state, user.id, &body).await {
        Ok(parsed) => parsed,
        Err(response) => return response,
    };
    if fs::try_exists(&target.file_path).await.unwrap_or(false) {
        if let Err(error) = snapshot_existing_file(&state.db, &target).await {
            tracing::error!(?error, "snapshot before import failed");
            return auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "import_failed",
                "导入前备份失败",
            );
        }
    }
    if let Err(error) = replace_file(&target.file_path, &body).await {
        tracing::error!(?error, "replace imported file failed");
        return auth::error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "import_failed",
            "导入同步文件失败",
        );
    }
    if let Err(error) = record_file(&state.db, &target, &body).await {
        tracing::error!(?error, "record imported file failed");
        return auth::error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "import_failed",
            "导入文件元数据更新失败",
        );
    }
    let encrypted = is_encrypted_sync_file(&body);
    let mut library_added = None;
    match parsed {
        Some(parsed) => {
            if let Err(error) = crate::bookmarks::replace_index(&state.db, user.id, &parsed).await {
                tracing::error!(?error, "index imported bookmarks failed");
                return auth::error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "import_failed",
                    "导入书签索引失败",
                );
            }
            match crate::library::merge_imported_document(&state.db, user.id, &parsed.nodes).await {
                Ok(count) => library_added = Some(count),
                Err(error) => {
                    tracing::error!(?error, "show imported bookmarks in library failed");
                    return auth::error(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "import_failed",
                        "导入书签库失败，请重试导入",
                    );
                }
            }
        }
        None => {
            if let Err(error) = crate::floccus_secrets::clear_index(&state.db, user.id).await {
                tracing::error!(?error, "clear encrypted bookmark index after import failed");
                return auth::error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "import_failed",
                    "导入文件索引清理失败",
                );
            }
        }
    }
    Json(json!({ "imported": true, "encrypted": encrypted, "byteSize": body.len(), "libraryAdded": library_added }))
        .into_response()
}

async fn validate_import_body(
    state: &AppState,
    user_id: uuid::Uuid,
    body: &[u8],
) -> Result<Option<crate::bookmarks::XbelDocument>, Response> {
    parse_sync_file_for_index(state, user_id, body).await
}

fn is_encrypted_sync_file(bytes: &[u8]) -> bool {
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(bytes) else {
        return false;
    };
    let Some(object) = value.as_object() else {
        return false;
    };
    object
        .get("ciphertext")
        .and_then(serde_json::Value::as_str)
        .is_some()
        && object
            .get("salt")
            .and_then(serde_json::Value::as_str)
            .is_some()
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileVersionResponse {
    id: uuid::Uuid,
    file_path: String,
    etag: String,
    byte_size: i64,
    created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ResetSyncBaselineResponse {
    reset: bool,
    backup_created: bool,
}

#[derive(Debug)]
enum ResetSyncBaselineError {
    Locked,
    Failed(String),
}

pub async fn reset_sync_baseline(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(user) = auth::authenticate_session(&state, &headers).await else {
        return auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let target = DavTarget {
        user_id: user.id,
        relative_path: format!("{}/bookmarks.xbel", user.login_identifier),
        file_path: state
            .data_dir
            .join(user.id.to_string())
            .join("bookmarks.xbel"),
        data_root: state.data_dir.clone(),
    };
    match reset_sync_baseline_for_target(&state.db, &target).await {
        Ok(result) => Json(result).into_response(),
        Err(ResetSyncBaselineError::Locked) => auth::error(
            StatusCode::LOCKED,
            "sync_in_progress",
            "Floccus 仍在同步，请先取消并等待停止后再试",
        ),
        Err(ResetSyncBaselineError::Failed(error)) => {
            tracing::error!(?error, "reset Floccus sync baseline failed");
            auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "sync_baseline_reset_failed",
                "同步基线重建失败，旧文件未被静默丢弃",
            )
        }
    }
}

async fn reset_sync_baseline_for_target(
    db: &SqlitePool,
    target: &DavTarget,
) -> Result<ResetSyncBaselineResponse, ResetSyncBaselineError> {
    let owner_id = uuid::Uuid::new_v4();
    let lock_target = DavTarget {
        user_id: target.user_id,
        relative_path: target
            .relative_path
            .replace("bookmarks.xbel", "bookmarks.xbel.lock"),
        file_path: target.file_path.with_file_name("bookmarks.xbel.lock"),
        data_root: target.data_root.clone(),
    };
    let lock_response = acquire_lock(&lock_target, owner_id, Some(db)).await;
    if lock_response.status() == StatusCode::LOCKED {
        return Err(ResetSyncBaselineError::Locked);
    }
    if !matches!(
        lock_response.status(),
        StatusCode::CREATED | StatusCode::NO_CONTENT
    ) {
        return Err(ResetSyncBaselineError::Failed(format!(
            "acquire recovery lock: {}",
            lock_response.status()
        )));
    }

    let result = reset_sync_baseline_while_locked(db, target).await;
    release_lock_if_owner(&lock_target.file_path, owner_id).await;
    result
}

async fn reset_sync_baseline_while_locked(
    db: &SqlitePool,
    target: &DavTarget,
) -> Result<ResetSyncBaselineResponse, ResetSyncBaselineError> {
    let current_body = match fs::read(&target.file_path).await {
        Ok(body) => Some(body),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => {
            return Err(ResetSyncBaselineError::Failed(format!(
                "read current baseline: {error}"
            )))
        }
    };
    let backup_created = current_body.is_some();
    if backup_created {
        snapshot_existing_file(db, target)
            .await
            .map_err(ResetSyncBaselineError::Failed)?;
        fs::remove_file(&target.file_path)
            .await
            .map_err(|error| ResetSyncBaselineError::Failed(format!("remove baseline: {error}")))?;
    }

    let clear_result = async {
        let mut transaction = db.begin().await?;
        sqlx::query("DELETE FROM bookmark_nodes WHERE user_id = $1")
            .bind(target.user_id)
            .execute(&mut *transaction)
            .await?;
        sqlx::query("DELETE FROM bookmark_sync_state WHERE user_id = $1")
            .bind(target.user_id)
            .execute(&mut *transaction)
            .await?;
        sqlx::query("DELETE FROM floccus_secrets WHERE user_id = $1")
            .bind(target.user_id)
            .execute(&mut *transaction)
            .await?;
        transaction.commit().await
    }
    .await;

    if let Err(error) = clear_result {
        if let Some(body) = current_body {
            if let Err(restore_error) = replace_file(&target.file_path, &body).await {
                return Err(ResetSyncBaselineError::Failed(format!(
                    "clear index: {error}; restore baseline: {restore_error}"
                )));
            }
        }
        return Err(ResetSyncBaselineError::Failed(format!(
            "clear index: {error}"
        )));
    }

    Ok(ResetSyncBaselineResponse {
        reset: true,
        backup_created,
    })
}

async fn release_lock_if_owner(lock_path: &FsPath, owner_id: uuid::Uuid) {
    let marker = format!("bookmark-vault-lock:{owner_id}");
    if fs::read(lock_path)
        .await
        .is_ok_and(|contents| contents == marker.as_bytes())
    {
        let _ = fs::remove_file(lock_path).await;
    }
}

pub async fn list_versions(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(user) = auth::authenticate_session(&state, &headers).await else {
        return auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let rows = sqlx::query(
        "SELECT fv.id, df.path, fv.etag, fv.byte_size, fv.created_at
         FROM file_versions fv
         JOIN dav_files df ON df.id = fv.dav_file_id
         WHERE df.user_id = $1
         ORDER BY fv.created_at DESC, fv.id DESC",
    )
    .bind(user.id)
    .fetch_all(&state.db)
    .await;
    match rows {
        Ok(rows) => Json(
            rows.into_iter()
                .map(|row| FileVersionResponse {
                    id: row.get("id"),
                    file_path: row.get("path"),
                    etag: row.get("etag"),
                    byte_size: row.get("byte_size"),
                    created_at: row
                        .get::<chrono::DateTime<chrono::Utc>, _>("created_at")
                        .to_rfc3339(),
                })
                .collect::<Vec<_>>(),
        )
        .into_response(),
        Err(error) => {
            tracing::error!(?error, "list file versions failed");
            auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "versions_list_failed",
                "历史版本读取失败",
            )
        }
    }
}

pub async fn restore_version(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(version_id): Path<uuid::Uuid>,
) -> Response {
    let Some(user) = auth::authenticate_session(&state, &headers).await else {
        return auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let row = sqlx::query(
        "SELECT fv.storage_key, df.path
         FROM file_versions fv
         JOIN dav_files df ON df.id = fv.dav_file_id
         WHERE fv.id = $1 AND df.user_id = $2",
    )
    .bind(version_id)
    .bind(user.id)
    .fetch_optional(&state.db)
    .await;
    let Some(row) = (match row {
        Ok(row) => row,
        Err(error) => {
            tracing::error!(?error, "load file version failed");
            return auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "version_load_failed",
                "历史版本读取失败",
            );
        }
    }) else {
        return auth::error(StatusCode::NOT_FOUND, "version_not_found", "历史版本不存在");
    };
    let path: String = row.get("path");
    let Some(DavResource::File(target)) =
        DavResource::parse(&path, &user.login_identifier, &state.data_dir, user.id)
    else {
        return auth::error(StatusCode::NOT_FOUND, "version_not_found", "历史版本不存在");
    };
    if let Err(response) = ensure_unlocked(&target).await {
        return response;
    }
    let snapshot_path: String = row.get("storage_key");
    let body = match fs::read(&snapshot_path).await {
        Ok(body) => body,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return auth::error(
                StatusCode::GONE,
                "version_data_missing",
                "历史版本文件已不存在",
            )
        }
        Err(error) => {
            tracing::error!(?error, "read file version failed");
            return auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "version_read_failed",
                "历史版本读取失败",
            );
        }
    };
    if fs::try_exists(&target.file_path).await.unwrap_or(false) && is_versioned_file(&target) {
        if let Err(error) = snapshot_existing_file(&state.db, &target).await {
            tracing::error!(?error, path = %target.relative_path, "snapshot current file before restore failed");
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
    }
    if let Err(error) = replace_file(&target.file_path, &body).await {
        tracing::error!(?error, path = %target.relative_path, "restore file version failed");
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    if let Err(error) = record_file(&state.db, &target, &body).await {
        tracing::error!(?error, path = %target.relative_path, "record restored file metadata failed");
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    if is_versioned_file(&target) {
        match parse_sync_file_for_index(&state, user.id, &body).await {
            Ok(Some(parsed)) => {
                if let Err(error) =
                    crate::bookmarks::replace_index(&state.db, user.id, &parsed).await
                {
                    tracing::error!(?error, path = %target.relative_path, "restore bookmark index failed");
                    return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                }
            }
            Ok(None) => {
                if let Err(error) = crate::floccus_secrets::clear_index(&state.db, user.id).await {
                    tracing::error!(?error, path = %target.relative_path, "clear encrypted bookmark index failed");
                    return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                }
            }
            Err(response) => return response,
        }
    }
    Json(json!({
        "restored": true,
        "versionId": version_id,
        "filePath": target.relative_path,
    }))
    .into_response()
}

pub async fn cleanup_versions(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(user) = auth::authenticate_session(&state, &headers).await else {
        return auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    match cleanup_versions_for_user(&state.db, user.id).await {
        Ok(removed) => Json(json!({
            "removed": removed,
            "retainedPerFile": MAX_HISTORY_VERSIONS,
        }))
        .into_response(),
        Err(error) => {
            tracing::error!(?error, "cleanup file versions failed");
            auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "versions_cleanup_failed",
                "历史版本清理失败",
            )
        }
    }
}

async fn ensure_unlocked(target: &DavTarget) -> Result<(), Response> {
    let Some(parent) = target.file_path.parent() else {
        return Ok(());
    };
    let lock_path = parent.join("bookmarks.xbel.lock");
    let metadata = match fs::metadata(&lock_path).await {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => {
            tracing::error!(?error, "inspect restore lock failed");
            return Err(StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
    };
    if metadata
        .modified()
        .ok()
        .and_then(|modified| modified.elapsed().ok())
        .is_some_and(|elapsed| elapsed > LOCK_TIMEOUT)
    {
        let _ = fs::remove_file(&lock_path).await;
        return Ok(());
    }
    Err(StatusCode::LOCKED.into_response())
}

#[derive(Clone)]
struct DavTarget {
    user_id: uuid::Uuid,
    relative_path: String,
    file_path: PathBuf,
    data_root: PathBuf,
}

#[derive(Clone)]
struct DavCollection {
    relative_path: String,
    directory: PathBuf,
}

enum DavResource {
    Collection(DavCollection),
    File(DavTarget),
}

impl DavResource {
    fn parse(
        path: &str,
        login_identifier: &str,
        data_root: &FsPath,
        user_id: uuid::Uuid,
    ) -> Option<Self> {
        let mut segments = path.trim_matches('/').split('/');
        let account = segments.next()?;
        if account != login_identifier {
            return None;
        }
        let user_directory = data_root.join(user_id.to_string());
        let Some(file) = segments.next() else {
            return Some(Self::Collection(DavCollection {
                relative_path: account.to_owned(),
                directory: user_directory,
            }));
        };
        if segments.next().is_some() {
            return None;
        }
        if !matches!(
            file,
            "bookmarks.xbel" | "bookmarks.xbel.temp" | "bookmarks.xbel.lock"
        ) {
            return None;
        }
        Some(Self::File(DavTarget {
            user_id,
            relative_path: format!("{account}/{file}"),
            file_path: user_directory.join(file),
            data_root: data_root.to_path_buf(),
        }))
    }
}

pub async fn ensure_bookmark_editable(
    state: &AppState,
    user_id: uuid::Uuid,
    login_identifier: &str,
    expected_etag: Option<&str>,
) -> Result<(), Response> {
    let target = DavTarget {
        user_id,
        relative_path: format!("{login_identifier}/bookmarks.xbel"),
        file_path: state
            .data_dir
            .join(user_id.to_string())
            .join("bookmarks.xbel"),
        data_root: state.data_dir.clone(),
    };
    ensure_unlocked(&target).await?;
    let body = fs::read(&target.file_path).await.map_err(|error| {
        tracing::error!(?error, "read bookmark file before admin edit failed");
        auth::error(
            StatusCode::CONFLICT,
            "floccus_identity_required",
            "请先在 Floccus 中执行一次向上推送，重新建立同步身份",
        )
    })?;
    let identity_ready = if is_encrypted_sync_file(&body) {
        crate::floccus_secrets::has_passphrase(&state.db, user_id)
            .await
            .unwrap_or(false)
            && crate::floccus_secrets::has_verified_index(&state.db, user_id)
                .await
                .unwrap_or(false)
    } else {
        crate::bookmarks::parse_xbel(&body)
            .map(|document| document.has_complete_floccus_identity())
            .unwrap_or(false)
    };
    if !identity_ready {
        return Err(auth::error(
            StatusCode::CONFLICT,
            "floccus_identity_required",
            "请先在 Floccus 中执行一次向上推送，重新建立同步身份",
        ));
    }
    if let Some(expected_etag) = expected_etag {
        let current = sqlx::query("SELECT etag FROM dav_files WHERE user_id = $1 AND path LIKE $2")
            .bind(user_id)
            .bind("%/bookmarks.xbel")
            .fetch_optional(&state.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())?;
        let Some(current) = current else {
            return Err(auth::error(
                StatusCode::CONFLICT,
                "version_conflict",
                "同步文件已发生变化，请刷新后重试",
            ));
        };
        let current_etag: String = current.get("etag");
        if current_etag != expected_etag {
            return Err(auth::error(
                StatusCode::CONFLICT,
                "version_conflict",
                "同步文件已发生变化，请刷新后重试",
            ));
        }
    }
    Ok(())
}

pub async fn rewrite_bookmark_file(
    state: &AppState,
    user_id: uuid::Uuid,
    login_identifier: &str,
) -> Result<(String, i64), Response> {
    let target = DavTarget {
        user_id,
        relative_path: format!("{login_identifier}/bookmarks.xbel"),
        file_path: state
            .data_dir
            .join(user_id.to_string())
            .join("bookmarks.xbel"),
        data_root: state.data_dir.clone(),
    };
    let nodes = crate::bookmarks::load_index(&state.db, user_id)
        .await
        .map_err(|_| {
            auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "rewrite_failed",
                "同步文件生成失败",
            )
        })?;
    let plaintext = crate::bookmarks::render_xbel(&nodes).map_err(|_| {
        auth::error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "rewrite_failed",
            "同步文件生成失败",
        )
    })?;
    let encrypted = fs::read(&target.file_path)
        .await
        .ok()
        .as_deref()
        .is_some_and(is_encrypted_sync_file);
    let body = crate::floccus_secrets::encode_sync_file(state, user_id, &plaintext, encrypted)
        .await
        .map_err(|error| {
            tracing::error!(?error, "encrypt rewritten bookmark file failed");
            auth::error(
                StatusCode::CONFLICT,
                "floccus_passphrase_required",
                "请先使用正确的 Floccus passphrase 解锁同步文件",
            )
        })?;
    if let Err(error) = replace_file(&target.file_path, &body).await {
        tracing::error!(?error, "rewrite bookmark file failed");
        return Err(StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }
    record_file(&state.db, &target, &body).await.map_err(|_| {
        auth::error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "rewrite_failed",
            "同步文件元数据更新失败",
        )
    })?;
    let row = sqlx::query("SELECT etag, version FROM dav_files WHERE user_id = $1 AND path = $2")
        .bind(user_id)
        .bind(&target.relative_path)
        .fetch_one(&state.db)
        .await
        .map_err(|_| {
            auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "rewrite_failed",
                "同步文件元数据读取失败",
            )
        })?;
    Ok((row.get("etag"), row.get("version")))
}
async fn read_file(target: &DavTarget, head_only: bool) -> Response {
    let bytes = match fs::read(&target.file_path).await {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return StatusCode::NOT_FOUND.into_response()
        }
        Err(error) => {
            tracing::error!(?error, "read WebDAV file failed");
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
    };
    let modified = fs::metadata(&target.file_path)
        .await
        .ok()
        .and_then(|metadata| metadata.modified().ok());
    let mut response = if head_only {
        (StatusCode::OK, Body::empty()).into_response()
    } else {
        (StatusCode::OK, Body::from(bytes.clone())).into_response()
    };
    apply_file_headers(&mut response, &bytes, modified);
    response
}
async fn write_file(
    target: &DavTarget,
    request: Request,
    state: &AppState,
    owner_id: Option<uuid::Uuid>,
) -> Response {
    let db = &state.db;
    if target
        .file_path
        .file_name()
        .and_then(|value| value.to_str())
        == Some("bookmarks.xbel.lock")
    {
        let Some(owner_id) = owner_id else {
            return auth::unauthorized_basic();
        };
        return acquire_lock(target, owner_id, Some(db)).await;
    }
    if let Err(response) = check_lock_owner(target, owner_id).await {
        return response;
    }
    let body = match to_bytes(request.into_body(), MAX_FILE_BYTES + 1).await {
        Ok(body) if body.len() <= MAX_FILE_BYTES => body,
        Ok(_) => {
            return auth::error(
                StatusCode::PAYLOAD_TOO_LARGE,
                "file_too_large",
                "书签文件不能超过 10 MB",
            )
        }
        Err(_) => return auth::error(StatusCode::BAD_REQUEST, "invalid_body", "无法读取请求内容"),
    };
    let parsed = if is_versioned_file(target) {
        match parse_sync_file_for_index(state, target.user_id, &body).await {
            Ok(parsed) => parsed,
            Err(response) => return response,
        }
    } else {
        None
    };
    if let Some(parent) = target.file_path.parent() {
        if let Err(error) = fs::create_dir_all(parent).await {
            tracing::error!(?error, "create WebDAV storage directory failed");
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
    }
    let existed = fs::try_exists(&target.file_path).await.unwrap_or(false);
    if existed && is_versioned_file(target) {
        if let Err(error) = snapshot_existing_file(db, target).await {
            tracing::error!(?error, path = %target.relative_path, "snapshot WebDAV file failed");
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
    }
    if let Err(error) = replace_file(&target.file_path, &body).await {
        tracing::error!(?error, "replace WebDAV file failed");
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    if let Err(error) = record_file(db, target, &body).await {
        tracing::error!(?error, path = %target.relative_path, "record WebDAV file metadata failed");
    }
    if let Some(parsed) = parsed {
        if let Err(error) = crate::bookmarks::replace_index(db, target.user_id, &parsed).await {
            tracing::error!(?error, path = %target.relative_path, "index plaintext bookmarks failed");
            return auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "bookmark_index_failed",
                "书签索引更新失败",
            );
        }
    } else if is_versioned_file(target) {
        if let Err(error) = crate::floccus_secrets::clear_index(db, target.user_id).await {
            tracing::error!(?error, path = %target.relative_path, "clear encrypted bookmark index failed");
            return auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "bookmark_index_failed",
                "书签索引清理失败",
            );
        }
    }
    if existed {
        StatusCode::NO_CONTENT.into_response()
    } else {
        StatusCode::CREATED.into_response()
    }
}

async fn check_lock_owner(
    target: &DavTarget,
    owner_id: Option<uuid::Uuid>,
) -> Result<(), Response> {
    let Some(parent) = target.file_path.parent() else {
        return Ok(());
    };
    let lock_path = parent.join("bookmarks.xbel.lock");
    let metadata = match fs::metadata(&lock_path).await {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => {
            tracing::error!(?error, "inspect WebDAV lock failed");
            return Err(StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
    };
    if metadata
        .modified()
        .ok()
        .and_then(|modified| modified.elapsed().ok())
        .is_some_and(|elapsed| elapsed > LOCK_TIMEOUT)
    {
        let _ = fs::remove_file(&lock_path).await;
        return Ok(());
    }
    let Some(owner_id) = owner_id else {
        return Err(auth::unauthorized_basic());
    };
    let expected = format!("bookmark-vault-lock:{owner_id}");
    match fs::read(&lock_path).await {
        Ok(contents) if contents == expected.as_bytes() => Ok(()),
        Ok(_) => Err(StatusCode::LOCKED.into_response()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => {
            tracing::error!(?error, "read WebDAV lock failed");
            Err(StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
    }
}

async fn acquire_lock(
    target: &DavTarget,
    owner_id: uuid::Uuid,
    db: Option<&SqlitePool>,
) -> Response {
    let marker = format!("bookmark-vault-lock:{owner_id}");
    if let Ok(metadata) = fs::metadata(&target.file_path).await {
        if let Ok(modified) = metadata.modified() {
            if modified.elapsed().unwrap_or_default() > LOCK_TIMEOUT {
                let _ = fs::remove_file(&target.file_path).await;
            } else {
                match fs::read(&target.file_path).await {
                    Ok(contents) if contents == marker.as_bytes() => {
                        match fs::write(&target.file_path, marker.as_bytes()).await {
                            Ok(()) => return StatusCode::NO_CONTENT.into_response(),
                            Err(error) => {
                                tracing::error!(?error, "refresh WebDAV lock failed");
                                return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                            }
                        }
                    }
                    Ok(contents) => {
                        if lock_owner_is_inactive(db, target.user_id, &contents).await {
                            match fs::remove_file(&target.file_path).await {
                                Ok(()) => {}
                                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                                Err(error) => {
                                    tracing::error!(?error, "remove revoked WebDAV lock failed");
                                    return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                                }
                            }
                        } else {
                            return StatusCode::LOCKED.into_response();
                        }
                    }
                    Err(error) => {
                        tracing::error!(?error, "read existing WebDAV lock failed");
                        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                    }
                }
            }
        }
    }
    if let Some(parent) = target.file_path.parent() {
        if let Err(error) = fs::create_dir_all(parent).await {
            tracing::error!(?error, "create WebDAV lock directory failed");
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
    }
    let temp_path = target
        .file_path
        .with_file_name(format!(".bookmarks.xbel.lock-{}", uuid::Uuid::new_v4()));
    let mut temp_file = match fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp_path)
        .await
    {
        Ok(file) => file,
        Err(error) => {
            tracing::error!(?error, "create temporary WebDAV lock failed");
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
    };
    if temp_file.write_all(marker.as_bytes()).await.is_err() || temp_file.flush().await.is_err() {
        let _ = fs::remove_file(&temp_path).await;
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    drop(temp_file);

    let result = match fs::hard_link(&temp_path, &target.file_path).await {
        Ok(()) => StatusCode::CREATED.into_response(),
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
            match fs::read(&target.file_path).await {
                Ok(contents) if contents == marker.as_bytes() => {
                    match fs::write(&target.file_path, marker.as_bytes()).await {
                        Ok(()) => StatusCode::NO_CONTENT.into_response(),
                        Err(error) => {
                            tracing::error!(
                                ?error,
                                "refresh concurrently acquired WebDAV lock failed"
                            );
                            StatusCode::INTERNAL_SERVER_ERROR.into_response()
                        }
                    }
                }
                Ok(_) => StatusCode::LOCKED.into_response(),
                Err(error) => {
                    tracing::error!(?error, "read concurrently acquired WebDAV lock failed");
                    StatusCode::INTERNAL_SERVER_ERROR.into_response()
                }
            }
        }
        Err(error) => {
            tracing::error!(?error, "publish WebDAV lock failed");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
    };
    if let Err(error) = fs::remove_file(&temp_path).await {
        if error.kind() != std::io::ErrorKind::NotFound {
            tracing::warn!(?error, "remove temporary WebDAV lock failed");
        }
    }
    result
}

async fn lock_owner_is_inactive(
    db: Option<&SqlitePool>,
    user_id: uuid::Uuid,
    contents: &[u8],
) -> bool {
    let Some(db) = db else {
        return false;
    };
    let Ok(marker) = std::str::from_utf8(contents) else {
        return false;
    };
    let Some(owner_id) = marker.strip_prefix("bookmark-vault-lock:") else {
        return false;
    };
    let Ok(owner_id) = owner_id.parse::<uuid::Uuid>() else {
        return false;
    };
    match sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM app_passwords
         WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)",
    )
    .bind(owner_id)
    .bind(user_id)
    .fetch_one(db)
    .await
    {
        Ok(count) => count == 0,
        Err(error) => {
            tracing::error!(?error, "inspect WebDAV lock owner failed");
            false
        }
    }
}

async fn delete_file(
    target: &DavTarget,
    state: &AppState,
    owner_id: Option<uuid::Uuid>,
) -> Response {
    let db = &state.db;
    if let Err(response) = check_lock_owner(target, owner_id).await {
        return response;
    }
    match fs::remove_file(&target.file_path).await {
        Ok(()) => {
            remove_file_metadata(db, target).await;
            if is_versioned_file(target) {
                if let Err(error) = crate::floccus_secrets::clear_index(db, target.user_id).await {
                    tracing::error!(?error, "clear bookmark index after WebDAV delete failed");
                    return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                }
            }
            StatusCode::NO_CONTENT.into_response()
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            StatusCode::NOT_FOUND.into_response()
        }
        Err(error) => {
            tracing::error!(?error, "delete WebDAV file failed");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
    }
}

async fn move_file(
    source: &DavTarget,
    request: Request,
    state: &AppState,
    owner_id: Option<uuid::Uuid>,
) -> Response {
    let db = &state.db;
    if let Err(response) = check_lock_owner(source, owner_id).await {
        return response;
    }
    let Some(destination) = request
        .headers()
        .get("destination")
        .and_then(|value| value.to_str().ok())
    else {
        return auth::error(
            StatusCode::BAD_REQUEST,
            "destination_required",
            "MOVE 请求缺少 Destination",
        );
    };
    let Some(destination_path) = normalize_destination(destination) else {
        return auth::error(
            StatusCode::BAD_REQUEST,
            "invalid_destination",
            "MOVE 目标路径无效",
        );
    };
    let account = source.relative_path.split('/').next().unwrap_or_default();
    let Some(DavResource::File(target)) = DavResource::parse(
        &destination_path,
        account,
        &source.data_root,
        source.user_id,
    ) else {
        return auth::error(
            StatusCode::BAD_REQUEST,
            "invalid_destination",
            "MOVE 目标路径无效",
        );
    };
    let overwrite = request
        .headers()
        .get("overwrite")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("T");
    if !matches!(overwrite, "T" | "t" | "F" | "f") {
        return auth::error(
            StatusCode::BAD_REQUEST,
            "invalid_overwrite",
            "Overwrite 必须是 T 或 F",
        );
    }
    let destination_exists = fs::try_exists(&target.file_path).await.unwrap_or(false);
    if matches!(overwrite, "F" | "f") && destination_exists {
        return StatusCode::PRECONDITION_FAILED.into_response();
    }
    if let Some(parent) = target.file_path.parent() {
        if let Err(error) = fs::create_dir_all(parent).await {
            tracing::error!(?error, "create WebDAV MOVE destination directory failed");
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
    }
    if destination_exists && is_versioned_file(&target) {
        if let Err(error) = snapshot_existing_file(db, &target).await {
            tracing::error!(?error, path = %target.relative_path, "snapshot WebDAV MOVE destination failed");
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
    }
    match fs::rename(&source.file_path, &target.file_path).await {
        Ok(()) => {
            let body = fs::read(&target.file_path).await.ok();
            remove_file_metadata(db, source).await;
            if let Some(body) = body {
                if let Err(error) = record_file(db, &target, &body).await {
                    tracing::error!(?error, path = %target.relative_path, "record WebDAV MOVE metadata failed");
                }
                if is_versioned_file(&target) {
                    match parse_sync_file_for_index(state, target.user_id, &body).await {
                        Ok(Some(parsed)) => {
                            if let Err(error) =
                                crate::bookmarks::replace_index(db, target.user_id, &parsed).await
                            {
                                tracing::error!(?error, path = %target.relative_path, "index moved plaintext bookmarks failed");
                            }
                        }
                        Ok(None) => {
                            if let Err(error) =
                                crate::floccus_secrets::clear_index(db, target.user_id).await
                            {
                                tracing::error!(?error, path = %target.relative_path, "clear encrypted bookmark index failed");
                            }
                        }
                        Err(response) => return response,
                    }
                }
            }
            if destination_exists {
                StatusCode::NO_CONTENT.into_response()
            } else {
                StatusCode::CREATED.into_response()
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            StatusCode::NOT_FOUND.into_response()
        }
        Err(error) => {
            tracing::error!(?error, "move WebDAV file failed");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
    }
}

async fn parse_sync_file_for_index(
    state: &AppState,
    user_id: uuid::Uuid,
    body: &[u8],
) -> Result<Option<crate::bookmarks::XbelDocument>, Response> {
    match crate::floccus_secrets::parse_sync_file(state, user_id, body).await {
        Ok(parsed) => Ok(parsed),
        Err(crate::floccus_secrets::SyncFileError::Crypto(
            crate::floccus_crypto::CryptoError::AuthenticationFailed,
        )) if is_encrypted_sync_file(body) => Ok(None),
        Err(crate::floccus_secrets::SyncFileError::Crypto(
            crate::floccus_crypto::CryptoError::InvalidPayload,
        )) if is_encrypted_sync_file(body) => Ok(None),
        Err(crate::floccus_secrets::SyncFileError::Database(error)) => {
            tracing::error!(?error, "load protected Floccus passphrase failed");
            Err(auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "bookmark_index_failed",
                "书签加密状态读取失败",
            ))
        }
        Err(error) => {
            tracing::warn!(?error, "reject invalid XBEL or Floccus payload");
            Err(auth::error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_xbel",
                "书签文件不是有效的 XBEL 或 Floccus 加密文件",
            ))
        }
    }
}

async fn record_file(db: &SqlitePool, target: &DavTarget, body: &[u8]) -> Result<(), sqlx::Error> {
    let mut digest = Sha256::new();
    digest.update(body);
    let etag = format!("\"{:x}\"", digest.finalize());
    sqlx::query(
        "INSERT INTO dav_files (id, user_id, path, storage_key, etag, byte_size, version, last_modified_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id, path) DO UPDATE SET
           storage_key = EXCLUDED.storage_key,
           etag = EXCLUDED.etag,
           byte_size = EXCLUDED.byte_size,
           version = dav_files.version + 1,
           last_modified_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP",
    )
    .bind(uuid::Uuid::new_v4())
    .bind(target.user_id)
    .bind(&target.relative_path)
    .bind(target.file_path.to_string_lossy().as_ref())
    .bind(etag)
    .bind(body.len() as i64)
    .execute(db)
    .await
    .map(|_| ())
}

fn is_versioned_file(target: &DavTarget) -> bool {
    target
        .file_path
        .file_name()
        .and_then(|value| value.to_str())
        == Some("bookmarks.xbel")
}

async fn replace_file(path: &FsPath, body: &[u8]) -> Result<(), std::io::Error> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).await?;
    }
    let file_name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("webdav-file");
    let temp_path = path.with_file_name(format!(".{file_name}.uploading-{}", uuid::Uuid::new_v4()));
    let result = async {
        let mut file = fs::File::create(&temp_path).await?;
        file.write_all(body).await?;
        file.flush().await?;
        fs::rename(&temp_path, path).await
    }
    .await;
    if result.is_err() {
        let _ = fs::remove_file(&temp_path).await;
    }
    result
}

async fn snapshot_existing_file(db: &SqlitePool, target: &DavTarget) -> Result<(), String> {
    let body = fs::read(&target.file_path)
        .await
        .map_err(|error| format!("read current file: {error}"))?;
    let current = sqlx::query("SELECT id FROM dav_files WHERE user_id = $1 AND path = $2")
        .bind(target.user_id)
        .bind(&target.relative_path)
        .fetch_optional(db)
        .await
        .map_err(|error| format!("load current metadata: {error}"))?;
    let dav_file_id: uuid::Uuid = if let Some(row) = current {
        row.get("id")
    } else {
        record_file(db, target, &body)
            .await
            .map_err(|error| format!("create current metadata: {error}"))?;
        sqlx::query("SELECT id FROM dav_files WHERE user_id = $1 AND path = $2")
            .bind(target.user_id)
            .bind(&target.relative_path)
            .fetch_one(db)
            .await
            .map_err(|error| format!("reload current metadata: {error}"))?
            .get("id")
    };
    let version_id = uuid::Uuid::new_v4();
    let snapshot_path = target
        .data_root
        .join(".versions")
        .join(target.user_id.to_string())
        .join(dav_file_id.to_string())
        .join(format!("{version_id}.blob"));
    replace_file(&snapshot_path, &body)
        .await
        .map_err(|error| format!("write snapshot: {error}"))?;
    let mut digest = Sha256::new();
    digest.update(&body);
    let etag = format!("\"{:x}\"", digest.finalize());
    if let Err(error) = sqlx::query(
        "INSERT INTO file_versions (id, dav_file_id, storage_key, etag, byte_size)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(version_id)
    .bind(dav_file_id)
    .bind(snapshot_path.to_string_lossy().as_ref())
    .bind(etag)
    .bind(body.len() as i64)
    .execute(db)
    .await
    {
        let _ = fs::remove_file(&snapshot_path).await;
        return Err(format!("record snapshot: {error}"));
    }
    cleanup_versions_for_user(db, target.user_id)
        .await
        .map_err(|error| format!("clean old snapshots: {error}"))?;
    Ok(())
}

async fn cleanup_versions_for_user(
    db: &SqlitePool,
    user_id: uuid::Uuid,
) -> Result<usize, sqlx::Error> {
    let rows = sqlx::query(
        "SELECT id, storage_key
         FROM (
           SELECT fv.id, fv.storage_key,
                  ROW_NUMBER() OVER (
                    PARTITION BY fv.dav_file_id
                    ORDER BY fv.created_at DESC, fv.id DESC
                  ) AS version_number
           FROM file_versions fv
           JOIN dav_files df ON df.id = fv.dav_file_id
           WHERE df.user_id = $1
         ) versions
         WHERE version_number > $2",
    )
    .bind(user_id)
    .bind(MAX_HISTORY_VERSIONS)
    .fetch_all(db)
    .await?;
    let mut removed = 0;
    for row in rows {
        let id: uuid::Uuid = row.get("id");
        let storage_key: String = row.get("storage_key");
        let result = sqlx::query("DELETE FROM file_versions WHERE id = $1")
            .bind(id)
            .execute(db)
            .await?;
        if result.rows_affected() == 0 {
            continue;
        }
        removed += 1;
        let path = PathBuf::from(storage_key);
        if let Err(error) = fs::remove_file(&path).await {
            if error.kind() != std::io::ErrorKind::NotFound {
                tracing::warn!(?error, ?path, "remove old WebDAV snapshot failed");
            }
        }
    }
    Ok(removed)
}

async fn remove_file_metadata(db: &SqlitePool, target: &DavTarget) {
    if let Err(error) = sqlx::query("DELETE FROM dav_files WHERE user_id = $1 AND path = $2")
        .bind(target.user_id)
        .bind(&target.relative_path)
        .execute(db)
        .await
    {
        tracing::error!(?error, path = %target.relative_path, "remove WebDAV file metadata failed");
    }
}

async fn propfind_file(target: &DavTarget) -> Response {
    let bytes = match fs::read(&target.file_path).await {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return StatusCode::NOT_FOUND.into_response()
        }
        Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    };
    let href = xml_escape(&format!("/dav/{}", target.relative_path));
    let body = multistatus(vec![file_propfind_response(&href, &bytes)]);
    multistatus_response(body)
}

async fn propfind_collection(collection: &DavCollection, depth: &str) -> Response {
    let mut entries = vec![collection_propfind_response(&format!(
        "/dav/{}/",
        xml_escape(&collection.relative_path)
    ))];

    if depth != "0" {
        let mut directory = match fs::read_dir(&collection.directory).await {
            Ok(directory) => directory,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return multistatus_response(multistatus(entries));
            }
            Err(error) => {
                tracing::error!(?error, "read WebDAV collection failed");
                return StatusCode::INTERNAL_SERVER_ERROR.into_response();
            }
        };
        loop {
            let entry = match directory.next_entry().await {
                Ok(Some(entry)) => entry,
                Ok(None) => break,
                Err(error) => {
                    tracing::error!(?error, "iterate WebDAV collection failed");
                    return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                }
            };
            let Some(file_name) = entry.file_name().to_str().map(str::to_owned) else {
                continue;
            };
            if !matches!(
                file_name.as_str(),
                "bookmarks.xbel" | "bookmarks.xbel.temp" | "bookmarks.xbel.lock"
            ) {
                continue;
            }
            let bytes = match fs::read(entry.path()).await {
                Ok(bytes) => bytes,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(error) => {
                    tracing::error!(?error, file = %file_name, "read WebDAV collection entry failed");
                    return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                }
            };
            let href = xml_escape(&format!("/dav/{}/{}", collection.relative_path, file_name));
            entries.push(file_propfind_response(&href, &bytes));
        }
    }

    multistatus_response(multistatus(entries))
}

fn file_propfind_response(href: &str, bytes: &[u8]) -> String {
    let mut digest = Sha256::new();
    digest.update(bytes);
    let etag = xml_escape(&format!("\"{:x}\"", digest.finalize()));
    format!(
        "<d:response><d:href>{href}</d:href><d:propstat><d:prop><d:getcontentlength>{}</d:getcontentlength><d:getcontenttype>application/xml</d:getcontenttype><d:getetag>{etag}</d:getetag><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>",
        bytes.len()
    )
}

fn collection_propfind_response(href: &str) -> String {
    format!(
        "<d:response><d:href>{href}</d:href><d:propstat><d:prop><d:getcontentlength>0</d:getcontentlength><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>"
    )
}

fn multistatus(entries: Vec<String>) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?><d:multistatus xmlns:d=\"DAV:\">{}</d:multistatus>",
        entries.join("")
    )
}

fn multistatus_response(body: String) -> Response {
    let mut response = (StatusCode::MULTI_STATUS, body).into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/xml; charset=utf-8"),
    );
    response
}

fn normalize_destination(destination: &str) -> Option<String> {
    let path = match Url::parse(destination) {
        Ok(url) => url.path().to_owned(),
        Err(_) => destination.trim().to_owned(),
    };
    let path = path
        .strip_prefix("/dav/")
        .or_else(|| path.strip_prefix("dav/"))
        .or_else(|| path.strip_prefix('/'))?;
    let path = path.trim_matches('/');
    if path.is_empty() {
        return None;
    }
    let decoded = path
        .split('/')
        .map(|segment| percent_decode_str(segment).decode_utf8().ok())
        .collect::<Option<Vec<_>>>()?
        .join("/");
    (!decoded.is_empty()).then_some(decoded)
}

fn method_not_allowed() -> Response {
    let mut response = StatusCode::METHOD_NOT_ALLOWED.into_response();
    response.headers_mut().insert(
        header::ALLOW,
        HeaderValue::from_static("GET, HEAD, PUT, DELETE, PROPFIND, MOVE, OPTIONS"),
    );
    response
}

fn apply_file_headers(
    response: &mut Response,
    bytes: &[u8],
    modified: Option<std::time::SystemTime>,
) {
    let mut digest = Sha256::new();
    digest.update(bytes);
    let etag = format!("\"{:x}\"", digest.finalize());
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/xml"),
    );
    response.headers_mut().insert(
        header::CONTENT_LENGTH,
        HeaderValue::from_str(&bytes.len().to_string()).unwrap(),
    );
    response
        .headers_mut()
        .insert(header::ETAG, HeaderValue::from_str(&etag).unwrap());
    response.headers_mut().insert(
        header::LAST_MODIFIED,
        HeaderValue::from_str(&fmt_http_date(
            modified.unwrap_or_else(std::time::SystemTime::now),
        ))
        .unwrap(),
    );
}

fn options_response() -> Response {
    let mut response = StatusCode::NO_CONTENT.into_response();
    response.headers_mut().insert(
        header::ALLOW,
        HeaderValue::from_static("GET, HEAD, PUT, DELETE, PROPFIND, MOVE, OPTIONS"),
    );
    response.headers_mut().insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Authorization, Content-Type, Depth, Destination, Overwrite"),
    );
    response.headers_mut().insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, HEAD, PUT, DELETE, PROPFIND, MOVE, OPTIONS"),
    );
    response.headers_mut().insert(
        HeaderName::from_static("dav"),
        HeaderValue::from_static("1"),
    );
    response
}

fn xml_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[cfg(test)]
mod tests {
    use super::{
        acquire_lock, check_lock_owner, import_file, normalize_destination, read_file, record_file,
        reset_sync_baseline_for_target, rewrite_bookmark_file, write_file, xml_escape, DavResource,
        DavTarget, ResetSyncBaselineError,
    };
    use crate::state::{AppState, AuthRateLimiter};
    use crate::{auth, library};
    use axum::response::IntoResponse;
    use axum::{
        body::{to_bytes, Body},
        extract::{Query, State},
        http::{header, HeaderMap, HeaderValue, Request, StatusCode},
        Json,
    };
    use sqlx::{sqlite::SqlitePoolOptions, Row};
    use std::fs;
    use std::path::Path;
    use std::sync::Arc;
    use tower::ServiceExt;
    use uuid::Uuid;

    async fn test_db() -> sqlx::SqlitePool {
        let db = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("test database");
        sqlx::migrate!("../../migrations")
            .run(&db)
            .await
            .expect("test migrations");
        db
    }

    async fn create_test_user(db: &sqlx::SqlitePool, user_id: Uuid) {
        sqlx::query(
            "INSERT INTO users (id, login_identifier, password_hash) VALUES ($1, $2, 'hash')",
        )
        .bind(user_id)
        .bind("alice")
        .execute(db)
        .await
        .expect("test user");
    }

    fn test_state(db: sqlx::SqlitePool, data_root: std::path::PathBuf) -> AppState {
        AppState {
            db,
            data_dir: data_root,
            version: "test".into(),
            auth_rate_limiter: Arc::new(AuthRateLimiter::default()),
            master_key: Arc::new(crate::floccus_crypto::MasterKey::for_tests()),
        }
    }

    async fn admin_headers(state: &AppState) -> HeaderMap {
        let registration = auth::register(
            State(state.clone()),
            Json(auth::CredentialsPayload {
                login_identifier: "alice".to_owned(),
                password: "password-123456".to_owned(),
            }),
        )
        .await;
        assert_eq!(registration.status(), StatusCode::CREATED);
        let session = to_bytes(registration.into_body(), 1024).await.unwrap();
        let session: serde_json::Value = serde_json::from_slice(&session).unwrap();
        let token = session["token"].as_str().unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(header::AUTHORIZATION, HeaderValue::from_str(&format!("Bearer {token}")).unwrap());
        headers
    }

    #[tokio::test]
    async fn admin_import_immediately_appears_in_library_without_duplicate_rows() {
        let db = test_db().await;
        let data_root = std::env::temp_dir().join(format!("bookmark-vault-admin-import-{}", Uuid::new_v4()));
        let state = test_state(db.clone(), data_root.clone());
        let headers = admin_headers(&state).await;
        let xbel = br#"<xbel><folder><title>Work</title><bookmark href="https://example.com"><title>Example</title></bookmark></folder></xbel>"#;

        let first = import_file(
            State(state.clone()),
            headers.clone(),
            Request::builder().body(Body::from(xbel.to_vec())).unwrap(),
        )
        .await;
        assert_eq!(first.status(), StatusCode::OK);
        let first_body = to_bytes(first.into_body(), 1024).await.unwrap();
        let first_result: serde_json::Value = serde_json::from_slice(&first_body).unwrap();
        assert_eq!(first_result["libraryAdded"], 2);

        let library_response = library::list(State(state.clone()), headers.clone(), Query(library::ListQuery { q: None })).await;
        assert_eq!(library_response.status(), StatusCode::OK);
        let library_body = to_bytes(library_response.into_body(), 2048).await.unwrap();
        let library_tree: serde_json::Value = serde_json::from_slice(&library_body).unwrap();
        assert_eq!(library_tree["folders"].as_array().unwrap().len(), 1);
        assert_eq!(library_tree["bookmarks"].as_array().unwrap().len(), 1);

        let repeated = import_file(
            State(state),
            headers,
            Request::builder().body(Body::from(xbel.to_vec())).unwrap(),
        )
        .await;
        assert_eq!(repeated.status(), StatusCode::OK);
        let repeated_body = to_bytes(repeated.into_body(), 1024).await.unwrap();
        let repeated_result: serde_json::Value = serde_json::from_slice(&repeated_body).unwrap();
        assert_eq!(repeated_result["libraryAdded"], 0);
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM library_nodes").fetch_one(&db).await.unwrap(), 3);
        fs::remove_dir_all(data_root).expect("remove imported test files");
    }

    #[tokio::test]
    async fn encrypted_admin_import_appears_after_unlock() {
        let db = test_db().await;
        let data_root = std::env::temp_dir().join(format!("bookmark-vault-locked-import-{}", Uuid::new_v4()));
        let state = test_state(db.clone(), data_root.clone());
        let headers = admin_headers(&state).await;
        let plaintext = br#"<?xml version="1.0" encoding="UTF-8"?><xbel version="1.0"><!--- highestId :1: for Floccus bookmark sync browser extension --><bookmark href="https://example.com" id="1"><title>Example</title></bookmark></xbel>"#;
        let encrypted = crate::floccus_crypto::encrypt_floccus(plaintext, "test passphrase").unwrap();

        let imported = import_file(
            State(state.clone()),
            headers.clone(),
            Request::builder().body(Body::from(encrypted)).unwrap(),
        )
        .await;
        assert_eq!(imported.status(), StatusCode::OK);
        let imported_body = to_bytes(imported.into_body(), 1024).await.unwrap();
        let imported_result: serde_json::Value = serde_json::from_slice(&imported_body).unwrap();
        assert!(imported_result["libraryAdded"].is_null());
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM library_nodes").fetch_one(&db).await.unwrap(), 0);

        let mut unlock_request = Request::builder()
            .method("POST")
            .uri("/api/v1/storage/encryption/unlock")
            .header(header::CONTENT_TYPE, "application/json");
        unlock_request.headers_mut().unwrap().insert(header::AUTHORIZATION, headers[header::AUTHORIZATION].clone());
        let unlocked = crate::app_router(state)
            .oneshot(unlock_request.body(Body::from(r#"{"passphrase":"test passphrase"}"#)).unwrap())
            .await
            .unwrap();
        assert_eq!(unlocked.status(), StatusCode::OK);
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM library_nodes").fetch_one(&db).await.unwrap(), 2);
        fs::remove_dir_all(data_root).expect("remove encrypted import test files");
    }

    #[test]
    fn parses_collection_and_supported_file_paths() {
        let user_id = Uuid::nil();
        assert!(matches!(
            DavResource::parse("alice/", "alice", Path::new("/tmp/data"), user_id),
            Some(DavResource::Collection(_))
        ));
        assert!(matches!(
            DavResource::parse(
                "/alice/bookmarks.xbel",
                "alice",
                Path::new("/tmp/data"),
                user_id
            ),
            Some(DavResource::File(_))
        ));
        assert!(DavResource::parse(
            "alice/private.txt",
            "alice",
            Path::new("/tmp/data"),
            user_id
        )
        .is_none());
    }

    #[test]
    fn normalizes_absolute_and_relative_move_destinations() {
        assert_eq!(
            normalize_destination("https://vault.example/dav/alice/bookmarks.xbel"),
            Some("alice/bookmarks.xbel".to_owned())
        );
        assert_eq!(
            normalize_destination("/dav/alice/bookmarks.xbel"),
            Some("alice/bookmarks.xbel".to_owned())
        );
        assert_eq!(normalize_destination("/dav/"), None);
    }

    #[test]
    fn decodes_percent_encoded_account_in_move_destination() {
        assert_eq!(
            normalize_destination("http://localhost:4174/dav/05110%40163.com/bookmarks.xbel"),
            Some("05110@163.com/bookmarks.xbel".to_owned())
        );
    }

    #[test]
    fn xml_escapes_resource_names() {
        assert_eq!(xml_escape("a<&\"'>"), "a&lt;&amp;&quot;&apos;&gt;");
    }

    #[tokio::test]
    async fn only_the_lock_owner_can_modify_a_locked_resource() {
        let user_id = Uuid::new_v4();
        let data_root = std::env::temp_dir().join(format!("bookmark-vault-webdav-{user_id}"));
        let user_directory = data_root.join(user_id.to_string());
        fs::create_dir_all(&user_directory).expect("create test WebDAV directory");
        let target = DavTarget {
            user_id,
            relative_path: "alice/bookmarks.xbel.temp".to_owned(),
            file_path: user_directory.join("bookmarks.xbel.temp"),
            data_root: data_root.clone(),
        };
        let owner = Uuid::new_v4();
        fs::write(
            user_directory.join("bookmarks.xbel.lock"),
            format!("bookmark-vault-lock:{owner}"),
        )
        .expect("write test lock");

        assert!(check_lock_owner(&target, Some(owner)).await.is_ok());
        assert!(check_lock_owner(&target, Some(Uuid::new_v4()))
            .await
            .is_err());

        fs::remove_dir_all(data_root).expect("remove test WebDAV directory");
    }

    #[tokio::test]
    async fn same_owner_can_reacquire_floccus_lock() {
        let user_id = Uuid::new_v4();
        let data_root = std::env::temp_dir().join(format!("bookmark-vault-lock-reentry-{user_id}"));
        let user_directory = data_root.join(user_id.to_string());
        fs::create_dir_all(&user_directory).expect("create test WebDAV directory");
        let target = DavTarget {
            user_id,
            relative_path: "alice/bookmarks.xbel.lock".to_owned(),
            file_path: user_directory.join("bookmarks.xbel.lock"),
            data_root: data_root.clone(),
        };
        let owner = Uuid::new_v4();

        assert_eq!(
            acquire_lock(&target, owner, None)
                .await
                .into_response()
                .status(),
            StatusCode::CREATED
        );
        assert_eq!(
            acquire_lock(&target, owner, None)
                .await
                .into_response()
                .status(),
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            acquire_lock(&target, Uuid::new_v4(), None)
                .await
                .into_response()
                .status(),
            StatusCode::LOCKED
        );

        fs::remove_dir_all(data_root).expect("remove test WebDAV directory");
    }

    #[tokio::test]
    async fn same_owner_can_concurrently_acquire_floccus_lock() {
        let user_id = Uuid::new_v4();
        let data_root = std::env::temp_dir().join(format!("bookmark-vault-lock-race-{user_id}"));
        let user_directory = data_root.join(user_id.to_string());
        fs::create_dir_all(&user_directory).expect("create test WebDAV directory");
        let target = DavTarget {
            user_id,
            relative_path: "alice/bookmarks.xbel.lock".to_owned(),
            file_path: user_directory.join("bookmarks.xbel.lock"),
            data_root: data_root.clone(),
        };
        let owner = Uuid::new_v4();

        let first_target = target.clone();
        let second_target = target.clone();
        let (first, second) = tokio::join!(
            acquire_lock(&first_target, owner, None),
            acquire_lock(&second_target, owner, None),
        );
        let mut statuses = [first.status(), second.status()];
        statuses.sort_by_key(|status| status.as_u16());
        assert_eq!(statuses, [StatusCode::CREATED, StatusCode::NO_CONTENT]);
        assert_eq!(
            fs::read(&target.file_path).expect("read final lock marker"),
            format!("bookmark-vault-lock:{owner}").as_bytes()
        );
        assert_eq!(
            fs::read_dir(&user_directory)
                .expect("read lock directory")
                .filter_map(Result::ok)
                .filter(|entry| entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".bookmarks.xbel.lock-"))
                .count(),
            0
        );

        fs::remove_dir_all(data_root).expect("remove test WebDAV directory");
    }

    #[tokio::test]
    async fn revoked_app_password_lock_is_replaced_immediately() {
        let db = test_db().await;
        let user_id = Uuid::new_v4();
        create_test_user(&db, user_id).await;
        let revoked_owner = Uuid::new_v4();
        let active_owner = Uuid::new_v4();
        for (id, revoked) in [(revoked_owner, true), (active_owner, false)] {
            sqlx::query(
                "INSERT INTO app_passwords (id, user_id, name, secret_hash, revoked_at)
                 VALUES ($1, $2, 'Floccus', 'hash', CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE NULL END)",
            )
            .bind(id)
            .bind(user_id)
            .bind(revoked)
            .execute(&db)
            .await
            .expect("test app password");
        }
        let data_root = std::env::temp_dir().join(format!("bookmark-vault-revoked-lock-{user_id}"));
        let user_directory = data_root.join(user_id.to_string());
        fs::create_dir_all(&user_directory).expect("create test WebDAV directory");
        let target = DavTarget {
            user_id,
            relative_path: "alice/bookmarks.xbel.lock".to_owned(),
            file_path: user_directory.join("bookmarks.xbel.lock"),
            data_root: data_root.clone(),
        };
        fs::write(
            &target.file_path,
            format!("bookmark-vault-lock:{revoked_owner}"),
        )
        .expect("write revoked lock");

        assert_eq!(
            acquire_lock(&target, active_owner, Some(&db))
                .await
                .status(),
            StatusCode::CREATED
        );
        assert_eq!(
            fs::read(&target.file_path).expect("read replacement lock"),
            format!("bookmark-vault-lock:{active_owner}").as_bytes()
        );

        fs::remove_dir_all(data_root).expect("remove test WebDAV directory");
    }

    #[tokio::test]
    async fn active_floccus_lock_blocks_fast_baseline_reset() {
        let db = test_db().await;
        let user_id = Uuid::new_v4();
        create_test_user(&db, user_id).await;
        let data_root = std::env::temp_dir().join(format!("bookmark-vault-reset-locked-{user_id}"));
        let user_directory = data_root.join(user_id.to_string());
        fs::create_dir_all(&user_directory).expect("create reset directory");
        let target = DavTarget {
            user_id,
            relative_path: "alice/bookmarks.xbel".to_owned(),
            file_path: user_directory.join("bookmarks.xbel"),
            data_root: data_root.clone(),
        };
        let original = b"<xbel></xbel>";
        fs::write(&target.file_path, original).expect("write baseline");
        let active_owner = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO app_passwords (id, user_id, name, secret_hash)
             VALUES ($1, $2, 'Active Floccus', 'hash')",
        )
        .bind(active_owner)
        .bind(user_id)
        .execute(&db)
        .await
        .expect("active test app password");
        fs::write(
            user_directory.join("bookmarks.xbel.lock"),
            format!("bookmark-vault-lock:{active_owner}"),
        )
        .expect("write active lock");

        assert!(matches!(
            reset_sync_baseline_for_target(&db, &target).await,
            Err(ResetSyncBaselineError::Locked)
        ));
        assert_eq!(
            fs::read(&target.file_path).expect("baseline remains"),
            original
        );
        assert!(user_directory.join("bookmarks.xbel.lock").exists());

        fs::remove_dir_all(data_root).expect("remove reset directory");
    }

    #[tokio::test]
    async fn fast_baseline_reset_preserves_history_and_accepts_fresh_upload() {
        let db = test_db().await;
        let user_id = Uuid::new_v4();
        create_test_user(&db, user_id).await;
        let data_root = std::env::temp_dir().join(format!("bookmark-vault-reset-{user_id}"));
        let user_directory = data_root.join(user_id.to_string());
        fs::create_dir_all(&user_directory).expect("create reset directory");
        let target = DavTarget {
            user_id,
            relative_path: "alice/bookmarks.xbel".to_owned(),
            file_path: user_directory.join("bookmarks.xbel"),
            data_root: data_root.clone(),
        };
        let old_body =
            br#"<xbel><bookmark href="https://old.example"><title>Old</title></bookmark></xbel>"#;
        fs::write(&target.file_path, old_body).expect("write old baseline");
        let state = test_state(db.clone(), data_root.clone());
        crate::floccus_secrets::save_passphrase(&state, user_id, "obsolete passphrase")
            .await
            .expect("save obsolete passphrase");
        record_file(&db, &target, old_body)
            .await
            .expect("record old baseline");
        sqlx::query("INSERT INTO bookmark_nodes (id, user_id, node_type, title, url, position, floccus_id) VALUES ($1, $2, 'bookmark', 'Old', 'https://old.example', 0, 1)")
            .bind(Uuid::new_v4())
            .bind(user_id)
            .execute(&db)
            .await
            .expect("old bookmark index");
        sqlx::query("INSERT INTO bookmark_sync_state (user_id, highest_id) VALUES ($1, 1)")
            .bind(user_id)
            .execute(&db)
            .await
            .expect("old sync state");

        let reset = reset_sync_baseline_for_target(&db, &target)
            .await
            .expect("fast reset succeeds");
        assert!(reset.reset);
        assert!(reset.backup_created);
        assert!(!target.file_path.exists());
        assert_eq!(
            read_file(&target, false).await.status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM bookmark_nodes WHERE user_id = $1")
                .bind(user_id)
                .fetch_one(&db)
                .await
                .expect("bookmark count"),
            0
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>(
                "SELECT COUNT(*) FROM bookmark_sync_state WHERE user_id = $1"
            )
            .bind(user_id)
            .fetch_one(&db)
            .await
            .expect("sync state count"),
            0
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM floccus_secrets WHERE user_id = $1")
                .bind(user_id)
                .fetch_one(&db)
                .await
                .expect("passphrase count"),
            0
        );
        let version = sqlx::query(
            "SELECT fv.storage_key FROM file_versions fv JOIN dav_files df ON df.id = fv.dav_file_id WHERE df.user_id = $1",
        )
        .bind(user_id)
        .fetch_one(&db)
        .await
        .expect("history row");
        let snapshot_path: String = version.get("storage_key");
        assert_eq!(fs::read(snapshot_path).expect("history bytes"), old_body);
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM dav_files WHERE user_id = $1")
                .bind(user_id)
                .fetch_one(&db)
                .await
                .expect("metadata count"),
            1
        );
        assert!(!user_directory.join("bookmarks.xbel.lock").exists());

        let new_body = br#"<xbel><!--- highestId :1: for Floccus bookmark sync browser extension --><bookmark href="https://new.example" id="1"><title>New</title></bookmark></xbel>"#;
        let response = write_file(
            &target,
            Request::builder()
                .method("PUT")
                .body(Body::from(new_body.as_slice()))
                .expect("upload request"),
            &state,
            None,
        )
        .await;
        assert_eq!(response.status(), StatusCode::CREATED);
        assert_eq!(fs::read(&target.file_path).expect("new baseline"), new_body);
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM bookmark_nodes WHERE user_id = $1")
                .bind(user_id)
                .fetch_one(&db)
                .await
                .expect("new bookmark count"),
            1
        );

        fs::remove_dir_all(data_root).expect("remove reset directory");
    }

    #[tokio::test]
    async fn encrypted_upload_is_indexed_and_admin_rewrite_stays_encrypted() {
        let db = test_db().await;
        let user_id = Uuid::new_v4();
        create_test_user(&db, user_id).await;
        let data_root = std::env::temp_dir().join(format!("bookmark-vault-encrypted-{user_id}"));
        let user_directory = data_root.join(user_id.to_string());
        fs::create_dir_all(&user_directory).expect("create encrypted test directory");
        let state = test_state(db.clone(), data_root.clone());
        crate::floccus_secrets::save_passphrase(&state, user_id, "floccus passphrase")
            .await
            .expect("save protected passphrase");
        let plaintext = br#"<?xml version="1.0" encoding="UTF-8"?><xbel version="1.0"><!--- highestId :1: for Floccus bookmark sync browser extension --><bookmark href="https://example.com" id="1"><title>Encrypted bookmark</title></bookmark></xbel>"#;
        let encrypted = crate::floccus_crypto::encrypt_floccus(plaintext, "floccus passphrase")
            .expect("encrypt test XBEL");
        let target = DavTarget {
            user_id,
            relative_path: "alice/bookmarks.xbel".to_owned(),
            file_path: user_directory.join("bookmarks.xbel"),
            data_root: data_root.clone(),
        };

        let response = write_file(
            &target,
            Request::builder()
                .method("PUT")
                .body(Body::from(encrypted))
                .expect("encrypted upload request"),
            &state,
            None,
        )
        .await;
        assert_eq!(response.status(), StatusCode::CREATED);
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM bookmark_nodes WHERE user_id = $1")
                .bind(user_id)
                .fetch_one(&db)
                .await
                .expect("encrypted index count"),
            1
        );

        rewrite_bookmark_file(&state, user_id, "alice")
            .await
            .expect("encrypted admin rewrite");
        let rewritten = fs::read(&target.file_path).expect("read rewritten encrypted file");
        assert!(crate::floccus_crypto::is_floccus_encrypted(&rewritten));
        let decrypted = crate::floccus_crypto::decrypt_floccus(&rewritten, "floccus passphrase")
            .expect("decrypt rewritten file");
        let parsed = crate::bookmarks::parse_xbel(&decrypted).expect("rewritten XBEL parses");
        assert_eq!(parsed.nodes.len(), 1);
        assert_eq!(parsed.nodes[0].floccus_id, Some(1));

        fs::remove_dir_all(data_root).expect("remove encrypted test directory");
    }
}
