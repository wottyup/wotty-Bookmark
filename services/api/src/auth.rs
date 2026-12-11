use crate::state::AppState;
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::time::Duration;
use uuid::Uuid;

const LOGIN_RATE_LIMIT: u32 = 5;
const LOGIN_RATE_WINDOW: Duration = Duration::from_secs(15 * 60);
const WEBDAV_RATE_LIMIT: u32 = 20;
const WEBDAV_RATE_WINDOW: Duration = Duration::from_secs(15 * 60);
const SIDEBAR_PAIRING_TTL: Duration = Duration::from_secs(10 * 60);
const SIDEBAR_PAIRING_PREFIX: &str = "bvpair.v1.";

#[derive(Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub service: &'static str,
    pub version: String,
}

pub async fn health_live(State(state): State<AppState>) -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(HealthResponse {
            status: "ok",
            service: "bookmark-vault-api",
            version: state.version.to_string(),
        }),
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialsPayload {
    pub login_identifier: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct LoginPayload {
    pub login_identifier: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct CreateAppPasswordPayload {
    pub name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserResponse {
    pub id: Uuid,
    pub login_identifier: String,
}

#[derive(Serialize)]
pub struct TokenResponse {
    pub token: String,
    pub user: UserResponse,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountPreferencesResponse {
    pub language: String,
    pub source_mode: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAccountPreferencesPayload {
    pub language: Option<String>,
    pub source_mode: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppPasswordResponse {
    pub id: Uuid,
    pub name: String,
    pub secret: Option<String>,
    pub last_used_at: Option<String>,
    pub expires_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug)]
enum CreateFloccusCredentialError {
    Crypto(crate::floccus_crypto::CryptoError),
    Database(sqlx::Error),
}

impl From<crate::floccus_crypto::CryptoError> for CreateFloccusCredentialError {
    fn from(error: crate::floccus_crypto::CryptoError) -> Self {
        Self::Crypto(error)
    }
}

impl From<sqlx::Error> for CreateFloccusCredentialError {
    fn from(error: sqlx::Error) -> Self {
        Self::Database(error)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidebarPairingResponse {
    pub id: Uuid,
    pub code: String,
    pub server_url: String,
    pub device_code: String,
    pub expires_at: String,
    pub browser_name: String,
    pub created_at: String,
    pub used_at: Option<String>,
    pub revoked_at: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SidebarPairingRecordResponse {
    pub id: Uuid,
    pub browser_name: String,
    pub expires_at: String,
    pub created_at: String,
    pub used_at: Option<String>,
    pub revoked_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSidebarPairingPayload {
    pub browser_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SidebarPairingExchangePayload {
    pub code: String,
}

pub async fn register(
    State(state): State<AppState>,
    Json(payload): Json<CredentialsPayload>,
) -> Response {
    if payload.login_identifier.trim().is_empty() || payload.password.len() < 12 {
        return error(
            StatusCode::BAD_REQUEST,
            "invalid_credentials",
            "用户名不能为空，密码至少需要 12 个字符",
        );
    }

    let password_hash = match hash_password(&payload.password) {
        Ok(value) => value,
        Err(_) => {
            return error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "password_hash_failed",
                "密码处理失败",
            )
        }
    };
    let user_id = Uuid::new_v4();
    let login_identifier = payload.login_identifier.trim().to_string();
    let result =
        sqlx::query("INSERT INTO users (id, login_identifier, password_hash) VALUES ($1, $2, $3)")
            .bind(user_id)
            .bind(&login_identifier)
            .bind(password_hash)
            .execute(&state.db)
            .await;

    if let Err(db_error) = result {
        if let sqlx::Error::Database(database_error) = &db_error {
            // SQLite does not populate constraint(); 2067 is UNIQUE, while a
            // primary-key collision uses 1555. The only UNIQUE column here is
            // login_identifier.
            if database_error.is_unique_violation()
                && database_error.code().as_deref() == Some("2067")
            {
                return error(StatusCode::CONFLICT, "identifier_exists", "用户名已存在");
            }
        }
        tracing::error!(?db_error, "register user failed");
        return error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "register_failed",
            "注册失败",
        );
    }

    match create_session(&state, user_id).await {
        Ok(token) => (
            StatusCode::CREATED,
            Json(TokenResponse {
                token,
                user: UserResponse {
                    id: user_id,
                    login_identifier,
                },
            }),
        )
            .into_response(),
        Err(_) => error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "session_failed",
            "会话创建失败",
        ),
    }
}

pub async fn login(State(state): State<AppState>, Json(payload): Json<LoginPayload>) -> Response {
    let login_identifier = payload.login_identifier.trim().to_owned();
    let rate_limit_key = format!("login:{login_identifier}");
    if let Err(retry_after) =
        state
            .auth_rate_limiter
            .try_acquire(&rate_limit_key, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW)
    {
        return rate_limited(retry_after);
    }

    let row = sqlx::query(
        "SELECT id, login_identifier, password_hash, status FROM users WHERE login_identifier = $1",
    )
    .bind(&login_identifier)
    .fetch_optional(&state.db)
    .await;
    let Some(row) = (match row {
        Ok(value) => value,
        Err(db_error) => {
            tracing::error!(?db_error, "login lookup failed");
            return error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "login_failed",
                "登录失败",
            );
        }
    }) else {
        return error(
            StatusCode::UNAUTHORIZED,
            "invalid_credentials",
            "用户名或密码错误",
        );
    };

    let user_id: Uuid = row.get("id");
    let login_identifier: String = row.get("login_identifier");
    let password_hash: String = row.get("password_hash");
    let status: String = row.get("status");
    let verified = PasswordHash::new(&password_hash)
        .ok()
        .map(|parsed| {
            Argon2::default()
                .verify_password(payload.password.as_bytes(), &parsed)
                .is_ok()
        })
        .unwrap_or(false);
    if !verified || status != "active" {
        return error(
            StatusCode::UNAUTHORIZED,
            "invalid_credentials",
            "用户名或密码错误",
        );
    }

    state.auth_rate_limiter.reset(&rate_limit_key);

    match create_session(&state, user_id).await {
        Ok(token) => Json(TokenResponse {
            token,
            user: UserResponse {
                id: user_id,
                login_identifier,
            },
        })
        .into_response(),
        Err(_) => error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "session_failed",
            "会话创建失败",
        ),
    }
}

pub async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(token) = bearer_token(&headers) else {
        return StatusCode::NO_CONTENT.into_response();
    };
    let _ = sqlx::query("UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE token_hash = $1")
        .bind(hash_token(&token))
        .execute(&state.db)
        .await;
    StatusCode::NO_CONTENT.into_response()
}

pub async fn me(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    Json(UserResponse {
        id: user.id,
        login_identifier: user.login_identifier,
    })
    .into_response()
}

/// Return the small set of preferences shared by every authenticated client
/// belonging to this account. Existing accounts get Chinese until they choose
/// another language, so the migration remains backward compatible.
pub async fn get_account_preferences(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    match sqlx::query_as::<_, (String, String)>(
        "SELECT language, source_mode FROM account_preferences WHERE user_id = $1",
    )
    .bind(user.id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some((language, source_mode))) => Json(AccountPreferencesResponse { language, source_mode }).into_response(),
        Ok(None) => Json(AccountPreferencesResponse { language: "zh-CN".to_owned(), source_mode: "server".to_owned() }).into_response(),
        Err(db_error) => {
            tracing::error!(?db_error, user_id = %user.id, "read account preferences failed");
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "preferences_read_failed",
                "偏好设置读取失败",
            )
        }
    }
}

/// The admin console is the sole writer of account preferences. Sidebar
/// sessions use the same authenticated read endpoint to follow the choice.
pub async fn update_account_preferences(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<UpdateAccountPreferencesPayload>,
) -> Response {
    // A sidebar session has a device_id. It may read this shared preference,
    // but only the regular admin sign-in session can change it.
    let Some(user) = authenticate_admin_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    if payload.language.is_none() && payload.source_mode.is_none() {
        return error(StatusCode::BAD_REQUEST, "invalid_preferences", "至少需要更新一项偏好");
    }
    if let Some(language) = &payload.language {
        if !matches!(language.as_str(), "zh-CN" | "en") {
            return error(StatusCode::BAD_REQUEST, "invalid_language", "仅支持 zh-CN 或 en 界面语言");
        }
    }
    if let Some(source_mode) = &payload.source_mode {
        if !matches!(source_mode.as_str(), "browser" | "server") {
            return error(StatusCode::BAD_REQUEST, "invalid_source_mode", "仅支持 browser 或 server 书签来源");
        }
    }
    let (current_language, current_source_mode) = match sqlx::query_as::<_, (String, String)>(
        "SELECT language, source_mode FROM account_preferences WHERE user_id = $1",
    )
    .bind(user.id)
    .fetch_optional(&state.db)
    .await {
        Ok(Some(values)) => values,
        Ok(None) => ("zh-CN".to_owned(), "server".to_owned()),
        Err(db_error) => {
            tracing::error!(?db_error, user_id = %user.id, "read account preferences before update failed");
            return error(StatusCode::INTERNAL_SERVER_ERROR, "preferences_read_failed", "偏好设置读取失败");
        }
    };
    let language = payload.language.unwrap_or(current_language);
    let source_mode = payload.source_mode.unwrap_or(current_source_mode);
    let result = sqlx::query(
        "INSERT INTO account_preferences (user_id, language, source_mode) VALUES ($1, $2, $3)
         ON CONFLICT(user_id) DO UPDATE SET language = excluded.language, source_mode = excluded.source_mode, updated_at = CURRENT_TIMESTAMP",
    )
    .bind(user.id)
    .bind(&language)
    .bind(&source_mode)
    .execute(&state.db)
    .await;
    match result {
        Ok(_) => Json(AccountPreferencesResponse { language, source_mode }).into_response(),
        Err(db_error) => {
            tracing::error!(?db_error, user_id = %user.id, "update account preferences failed");
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "preferences_update_failed",
                "偏好设置保存失败",
            )
        }
    }
}

pub async fn create_sidebar_pairing(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateSidebarPairingPayload>,
) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let browser_name = payload.browser_name.trim();
    if browser_name.is_empty() || browser_name.chars().count() > 80 {
        return error(
            StatusCode::BAD_REQUEST,
            "invalid_browser_name",
            "浏览器名称不能为空且不能超过 80 个字符",
        );
    }
    let raw_code = generate_secret();
    let pairing_id = Uuid::new_v4();
    let expires_at = chrono::Utc::now() + chrono::Duration::from_std(SIDEBAR_PAIRING_TTL).unwrap();
    let created_at = chrono::Utc::now().to_rfc3339();
    let result = sqlx::query(
        "INSERT INTO sidebar_pairings (id, user_id, code_hash, expires_at, browser_name, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(pairing_id)
    .bind(user.id)
    .bind(hash_token(&raw_code))
    .bind(expires_at)
    .bind(browser_name)
    .bind(&created_at)
    .execute(&state.db)
    .await;
    if result.is_err() {
        return error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "pairing_create_failed",
            "侧边栏设备码创建失败",
        );
    }

    let server_url = headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .trim_end_matches('/');
    let payload = json!({ "serverUrl": server_url, "secret": raw_code });
    let encoded = URL_SAFE_NO_PAD.encode(payload.to_string());
    Json(SidebarPairingResponse {
        id: pairing_id,
        code: format!("{SIDEBAR_PAIRING_PREFIX}{encoded}"),
        server_url: server_url.to_string(),
        device_code: raw_code,
        expires_at: expires_at.to_rfc3339(),
        browser_name: browser_name.to_string(),
        created_at,
        used_at: None,
        revoked_at: None,
    })
    .into_response()
}

pub async fn list_sidebar_pairings(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let rows = sqlx::query(
        "SELECT id, browser_name, expires_at, created_at, used_at, revoked_at
         FROM sidebar_pairings WHERE user_id = $1 ORDER BY created_at DESC, id DESC",
    )
    .bind(user.id)
    .fetch_all(&state.db)
    .await;
    match rows {
        Ok(rows) => Json(rows.into_iter().map(sidebar_pairing_from_row).collect::<Vec<_>>()).into_response(),
        Err(error_value) => {
            tracing::error!(?error_value, "list sidebar pairings failed");
            error(StatusCode::INTERNAL_SERVER_ERROR, "pairing_list_failed", "连接码列表读取失败")
        }
    }
}

pub async fn revoke_sidebar_pairing(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let result = sqlx::query(
        "UPDATE sidebar_pairings SET revoked_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&state.db)
    .await;
    match result {
        Ok(result) if result.rows_affected() == 1 => {
            if let Some(device_id) = sqlx::query_scalar::<_, Uuid>(
                "SELECT device_id FROM sidebar_pairings WHERE id = $1 AND user_id = $2",
            )
            .bind(id)
            .bind(user.id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten()
            {
                let _ = sqlx::query("UPDATE devices SET revoked_at = CURRENT_TIMESTAMP WHERE id = $1 AND user_id = $2")
                    .bind(device_id)
                    .bind(user.id)
                    .execute(&state.db)
                    .await;
                let _ = sqlx::query("UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE device_id = $1")
                    .bind(device_id)
                    .execute(&state.db)
                    .await;
            }
            StatusCode::NO_CONTENT.into_response()
        }
        Ok(_) => error(StatusCode::NOT_FOUND, "pairing_not_found", "连接码不存在或已经撤销"),
        Err(error_value) => {
            tracing::error!(?error_value, "revoke sidebar pairing failed");
            error(StatusCode::INTERNAL_SERVER_ERROR, "pairing_revoke_failed", "连接码撤销失败")
        }
    }
}

pub async fn exchange_sidebar_pairing(
    State(state): State<AppState>,
    Json(payload): Json<SidebarPairingExchangePayload>,
) -> Response {
    let Some(secret) = sidebar_pairing_secret(&payload.code) else {
        return error(
            StatusCode::BAD_REQUEST,
            "invalid_pairing_code",
            "设备码无效",
        );
    };
    let row = sqlx::query(
        "SELECT id, user_id, browser_name FROM sidebar_pairings WHERE code_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP",
    )
    .bind(hash_token(&secret))
    .fetch_optional(&state.db)
    .await;
    let Some(row) = (match row {
        Ok(value) => value,
        Err(error_value) => {
            tracing::error!(?error_value, "sidebar pairing lookup failed");
            return error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "pairing_exchange_failed",
                "侧边栏连接失败",
            );
        }
    }) else {
        return error(
            StatusCode::UNAUTHORIZED,
            "pairing_expired",
            "设备码已失效，请重新生成",
        );
    };
    let pairing_id: Uuid = row.get("id");
    let user_id: Uuid = row.get("user_id");
    let browser_name: String = row.get("browser_name");
    let mut transaction = match state.db.begin().await {
        Ok(value) => value,
        Err(error_value) => {
            tracing::error!(?error_value, "sidebar pairing transaction failed");
            return error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "pairing_exchange_failed",
                "侧边栏连接失败",
            );
        }
    };
    let updated = sqlx::query(
        "UPDATE sidebar_pairings SET used_at = CURRENT_TIMESTAMP WHERE id = $1 AND used_at IS NULL",
    )
    .bind(pairing_id)
    .execute(&mut *transaction)
    .await;
    if updated.map(|value| value.rows_affected()).unwrap_or(0) != 1 {
        return error(
            StatusCode::UNAUTHORIZED,
            "pairing_expired",
            "设备码已失效，请重新生成",
        );
    }
    if transaction.commit().await.is_err() {
        return error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "pairing_exchange_failed",
            "侧边栏连接失败",
        );
    }
    match create_sidebar_session(&state, user_id, &browser_name).await {
        Ok((token, device_id)) => {
            if sqlx::query("UPDATE sidebar_pairings SET device_id = $1 WHERE id = $2")
                .bind(device_id)
                .bind(pairing_id)
                .execute(&state.db)
                .await
                .is_err()
            {
                tracing::warn!(%pairing_id, %device_id, "bind sidebar pairing device failed");
            }
            let login_identifier: String =
                match sqlx::query_scalar("SELECT login_identifier FROM users WHERE id = $1")
                    .bind(user_id)
                    .fetch_one(&state.db)
                    .await
                {
                    Ok(value) => value,
                    Err(_) => {
                        return error(
                            StatusCode::INTERNAL_SERVER_ERROR,
                            "pairing_exchange_failed",
                            "侧边栏连接失败",
                        )
                    }
                };
            Json(TokenResponse {
                token,
                user: UserResponse {
                    id: user_id,
                    login_identifier,
                },
            })
            .into_response()
        }
        Err(_) => error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "pairing_exchange_failed",
            "侧边栏连接失败",
        ),
    }
}

pub async fn list_app_passwords(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let rows = sqlx::query(
        "SELECT id, name, last_used_at, expires_at, created_at FROM app_passwords WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC",
    )
    .bind(user.id)
    .fetch_all(&state.db)
    .await;
    match rows {
        Ok(rows) => {
            let items = rows
                .into_iter()
                .map(|row| AppPasswordResponse {
                    id: row.get("id"),
                    name: row.get("name"),
                    secret: None,
                    last_used_at: row
                        .try_get::<chrono::DateTime<chrono::Utc>, _>("last_used_at")
                        .ok()
                        .map(|value| value.to_rfc3339()),
                    expires_at: row
                        .try_get::<chrono::DateTime<chrono::Utc>, _>("expires_at")
                        .ok()
                        .map(|value| value.to_rfc3339()),
                    created_at: row
                        .get::<chrono::DateTime<chrono::Utc>, _>("created_at")
                        .to_rfc3339(),
                })
                .collect::<Vec<_>>();
            Json(items).into_response()
        }
        Err(db_error) => {
            tracing::error!(?db_error, "list app passwords failed");
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "list_failed",
                "应用密码读取失败",
            )
        }
    }
}

pub async fn create_app_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateAppPasswordPayload>,
) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    if payload.name.trim().is_empty() || payload.name.len() > 80 {
        return error(
            StatusCode::BAD_REQUEST,
            "invalid_name",
            "应用密码名称不能为空且不能超过 80 个字符",
        );
    }
    let secret = generate_secret();
    let id = Uuid::new_v4();
    let name = payload.name.trim().to_string();
    let result = sqlx::query(
        "INSERT INTO app_passwords (id, user_id, name, secret_hash) VALUES ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(user.id)
    .bind(&name)
    .bind(hash_token(&secret))
    .execute(&state.db)
    .await;
    if let Err(db_error) = result {
        tracing::error!(?db_error, "create app password failed");
        return error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "create_failed",
            "应用密码创建失败",
        );
    }
    Json(AppPasswordResponse {
        id,
        name,
        secret: Some(secret),
        last_used_at: None,
        expires_at: None,
        created_at: chrono::Utc::now().to_rfc3339(),
    })
    .into_response()
}

pub async fn create_floccus_credential(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateAppPasswordPayload>,
) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    if payload.name.trim().is_empty() || payload.name.len() > 80 {
        return error(
            StatusCode::BAD_REQUEST,
            "invalid_name",
            "Floccus 专用密码名称不能为空且不能超过 80 个字符",
        );
    }
    let sync_path = state
        .data_dir
        .join(user.id.to_string())
        .join("bookmarks.xbel");
    match tokio::fs::read(sync_path).await {
        Ok(bytes) if crate::floccus_crypto::is_floccus_encrypted(&bytes) => {
            return error(
                StatusCode::CONFLICT,
                "encrypted_baseline_exists",
                "服务器仍有旧加密文件。请先在分类管理使用“忘记旧口令，备份后重建”，再创建新的 Floccus 专用密码",
            )
        }
        Ok(_) => {}
        Err(file_error) if file_error.kind() == std::io::ErrorKind::NotFound => {}
        Err(file_error) => {
            tracing::error!(?file_error, "inspect existing Floccus sync file failed");
            return error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "floccus_credential_failed",
                "无法检查现有同步文件",
            );
        }
    }

    match create_floccus_credential_record(&state, user.id, payload.name.trim()).await {
        Ok(item) => Json(item).into_response(),
        Err(CreateFloccusCredentialError::Crypto(crypto_error)) => {
            tracing::error!(?crypto_error, "protect Floccus credential failed");
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "floccus_credential_failed",
                "Floccus 专用密码安全保存失败，请检查服务器主密钥",
            )
        }
        Err(CreateFloccusCredentialError::Database(db_error)) => {
            tracing::error!(?db_error, "create Floccus credential failed");
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "floccus_credential_failed",
                "Floccus 专用密码创建失败",
            )
        }
    }
}

async fn create_floccus_credential_record(
    state: &AppState,
    user_id: Uuid,
    requested_name: &str,
) -> Result<AppPasswordResponse, CreateFloccusCredentialError> {
    let secret = generate_secret();
    let sealed = state.master_key.seal_passphrase(user_id, &secret)?;
    let id = Uuid::new_v4();
    let name = requested_name.trim().to_string();
    let created_at = chrono::Utc::now().to_rfc3339();
    let mut transaction = state.db.begin().await?;

    sqlx::query(
        "INSERT INTO app_passwords (id, user_id, name, secret_hash) VALUES ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(user_id)
    .bind(&name)
    .bind(hash_token(&secret))
    .execute(&mut *transaction)
    .await?;

    sqlx::query(
        "INSERT INTO floccus_secrets (user_id, key_version, nonce, encrypted_passphrase, updated_at)
         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
         ON CONFLICT(user_id) DO UPDATE SET
           key_version = excluded.key_version,
           nonce = excluded.nonce,
           encrypted_passphrase = excluded.encrypted_passphrase,
           updated_at = CURRENT_TIMESTAMP",
    )
    .bind(user_id)
    .bind(sealed.key_version)
    .bind(sealed.nonce)
    .bind(sealed.ciphertext)
    .execute(&mut *transaction)
    .await?;

    transaction.commit().await?;
    Ok(AppPasswordResponse {
        id,
        name,
        secret: Some(secret),
        last_used_at: None,
        expires_at: None,
        created_at,
    })
}

pub async fn revoke_app_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let result = sqlx::query(
        "UPDATE app_passwords SET revoked_at = CURRENT_TIMESTAMP WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&state.db)
    .await;
    match result {
        Ok(result) if result.rows_affected() > 0 => StatusCode::NO_CONTENT.into_response(),
        Ok(_) => error(StatusCode::NOT_FOUND, "not_found", "应用密码不存在"),
        Err(db_error) => {
            tracing::error!(?db_error, "revoke app password failed");
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "revoke_failed",
                "应用密码撤销失败",
            )
        }
    }
}

pub async fn storage_status(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let Some(user) = authenticate_session(&state, &headers).await else {
        return error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录");
    };
    let file_exists = tokio::fs::try_exists(
        state
            .data_dir
            .join(user.id.to_string())
            .join("bookmarks.xbel"),
    )
    .await
    .unwrap_or(false);
    let row = sqlx::query(
        "SELECT byte_size, last_modified_at
         FROM dav_files
         WHERE user_id = $1 AND path = $2",
    )
    .bind(user.id)
    .bind(format!("{}/bookmarks.xbel", user.login_identifier))
    .fetch_optional(&state.db)
    .await;
    match row {
        Ok(row) => {
            let bytes = row
                .as_ref()
                .map(|row| row.get::<i64, _>("byte_size"))
                .unwrap_or(0);
            let last_modified_at = row.as_ref().and_then(|row| {
                row.try_get::<chrono::DateTime<chrono::Utc>, _>("last_modified_at")
                    .ok()
                    .map(|value| value.to_rfc3339())
            });
            Json(json!({
                "files": i64::from(file_exists),
                "bytes": if file_exists { bytes } else { 0 },
                "lastModifiedAt": if file_exists { last_modified_at } else { None },
                "maxFileBytes": 10 * 1024 * 1024,
            }))
            .into_response()
        }
        Err(db_error) => {
            tracing::error!(?db_error, "storage status lookup failed");
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "storage_status_failed",
                "存储状态读取失败",
            )
        }
    }
}

#[derive(Clone)]
pub struct AuthenticatedUser {
    pub id: Uuid,
    pub login_identifier: String,
    pub app_password_id: Option<Uuid>,
}

pub async fn authenticate_session(
    state: &AppState,
    headers: &HeaderMap,
) -> Option<AuthenticatedUser> {
    let token = bearer_token(headers)?;
    sqlx::query("SELECT u.id, u.login_identifier FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN devices d ON d.id = s.device_id WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP AND u.status = 'active' AND (s.device_id IS NULL OR d.revoked_at IS NULL)")
        .bind(hash_token(&token))
        .fetch_optional(&state.db)
        .await
        .ok()?
        .map(|row| AuthenticatedUser {
            id: row.get("id"),
            login_identifier: row.get("login_identifier"),
            app_password_id: None,
        })
}

async fn authenticate_admin_session(
    state: &AppState,
    headers: &HeaderMap,
) -> Option<AuthenticatedUser> {
    let token = bearer_token(headers)?;
    sqlx::query(
        "SELECT u.id, u.login_identifier FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.device_id IS NULL AND s.revoked_at IS NULL
           AND s.expires_at > CURRENT_TIMESTAMP AND u.status = 'active'",
    )
    .bind(hash_token(&token))
    .fetch_optional(&state.db)
    .await
    .ok()?
    .map(|row| AuthenticatedUser {
        id: row.get("id"),
        login_identifier: row.get("login_identifier"),
        app_password_id: None,
    })
}

pub async fn authenticate_webdav(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<Option<AuthenticatedUser>, Duration> {
    let Some((login_identifier, secret)) = basic_credentials(headers) else {
        return Ok(None);
    };
    let rate_limit_key = format!("webdav:{login_identifier}");
    state
        .auth_rate_limiter
        .try_acquire(&rate_limit_key, WEBDAV_RATE_LIMIT, WEBDAV_RATE_WINDOW)?;

    let row = sqlx::query("SELECT u.id, u.login_identifier, ap.id AS app_password_id FROM app_passwords ap JOIN users u ON u.id = ap.user_id WHERE u.login_identifier = $1 AND ap.secret_hash = $2 AND ap.revoked_at IS NULL AND (ap.expires_at IS NULL OR ap.expires_at > CURRENT_TIMESTAMP) AND u.status = 'active'")
        .bind(login_identifier)
        .bind(hash_token(&secret))
        .fetch_optional(&state.db)
        .await
        .map_err(|error| {
            tracing::error!(?error, "WebDAV authentication lookup failed");
            error
        });
    let row = match row {
        Ok(row) => row,
        Err(_) => return Ok(None),
    };
    Ok(row.map(|row| {
        state.auth_rate_limiter.reset(&rate_limit_key);
        let app_password_id: Uuid = row.get("app_password_id");
        let db = state.db.clone();
        tokio::spawn(async move {
            let _ = sqlx::query(
                "UPDATE app_passwords SET last_used_at = CURRENT_TIMESTAMP WHERE id = $1",
            )
            .bind(app_password_id)
            .execute(&db)
            .await;
        });
        AuthenticatedUser {
            id: row.get("id"),
            login_identifier: row.get("login_identifier"),
            app_password_id: Some(app_password_id),
        }
    }))
}

fn hash_password(password: &str) -> Result<String, argon2::password_hash::Error> {
    let salt = SaltString::generate(&mut OsRng);
    Ok(Argon2::default()
        .hash_password(password.as_bytes(), &salt)?
        .to_string())
}

async fn create_session(state: &AppState, user_id: Uuid) -> Result<String, sqlx::Error> {
    let token = generate_secret();
    sqlx::query("INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, datetime(CURRENT_TIMESTAMP, '+30 days'))")
        .bind(Uuid::new_v4())
        .bind(user_id)
        .bind(hash_token(&token))
        .execute(&state.db)
        .await?;
    Ok(token)
}

async fn create_sidebar_session(
    state: &AppState,
    user_id: Uuid,
    browser_name: &str,
) -> Result<(String, Uuid), sqlx::Error> {
    let token = generate_secret();
    let client_id = format!("sidebar-{}", Uuid::new_v4());
    let device_id = Uuid::new_v4();
    let mut transaction = state.db.begin().await?;
    sqlx::query(
        "INSERT INTO devices (id, user_id, client_id, name, device_type, user_agent_summary)
         VALUES ($1, $2, $3, $4, 'sidebar', 'WOTTY BOOKMARK 浏览器侧边栏')",
    )
    .bind(device_id)
    .bind(user_id)
    .bind(client_id)
    .bind(browser_name)
    .execute(&mut *transaction)
    .await?;
    sqlx::query(
        "INSERT INTO sessions (id, user_id, token_hash, expires_at, device_id)
         VALUES ($1, $2, $3, datetime(CURRENT_TIMESTAMP, '+30 days'), $4)",
    )
    .bind(Uuid::new_v4())
    .bind(user_id)
    .bind(hash_token(&token))
    .bind(device_id)
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok((token, device_id))
}

fn sidebar_pairing_from_row(row: sqlx::sqlite::SqliteRow) -> SidebarPairingRecordResponse {
    SidebarPairingRecordResponse {
        id: row.get("id"),
        browser_name: row.get("browser_name"),
        expires_at: row.get("expires_at"),
        created_at: row.get("created_at"),
        used_at: row.try_get("used_at").ok(),
        revoked_at: row.try_get("revoked_at").ok(),
    }
}

fn generate_secret() -> String {
    let mut bytes = [0_u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    format!("bv_{}", URL_SAFE_NO_PAD.encode(bytes))
}

fn sidebar_pairing_secret(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if let Some(encoded) = trimmed.strip_prefix(SIDEBAR_PAIRING_PREFIX) {
        let decoded = URL_SAFE_NO_PAD.decode(encoded).ok()?;
        let envelope: serde_json::Value = serde_json::from_slice(&decoded).ok()?;
        return envelope
            .get("secret")
            .and_then(|secret| secret.as_str())
            .filter(|secret| secret.starts_with("bv_"))
            .map(str::to_owned);
    }
    (trimmed.starts_with("bv_") && trimmed.len() <= 128).then(|| trimmed.to_owned())
}

fn hash_token(value: &str) -> String {
    let mut digest = Sha256::new();
    digest.update(value.as_bytes());
    format!("{:x}", digest.finalize())
}

pub fn token_hash_from_headers(headers: &HeaderMap) -> String {
    bearer_token(headers)
        .map(|token| hash_token(&token))
        .unwrap_or_default()
}

fn bearer_token(headers: &HeaderMap) -> Option<String> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let (scheme, token) = value.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("Bearer") || token.trim().is_empty() {
        return None;
    }
    Some(token.trim().to_string())
}

fn basic_credentials(headers: &HeaderMap) -> Option<(String, String)> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let (scheme, encoded) = value.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("Basic") || encoded.trim().is_empty() {
        return None;
    }
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(encoded.trim())
        .ok()?;
    let credentials = String::from_utf8(decoded).ok()?;
    let (login_identifier, secret) = credentials.split_once(':')?;
    if login_identifier.is_empty() || secret.is_empty() {
        return None;
    }
    Some((login_identifier.to_owned(), secret.to_owned()))
}

pub fn error(status: StatusCode, code: &str, message: &str) -> Response {
    (status, Json(json!({ "code": code, "message": message }))).into_response()
}

pub fn unauthorized_basic() -> Response {
    let mut response = error(
        StatusCode::UNAUTHORIZED,
        "unauthorized",
        "需要 WebDAV 应用密码",
    );
    response.headers_mut().insert(
        header::WWW_AUTHENTICATE,
        HeaderValue::from_static("Basic realm=\"WOTTY BOOKMARK WebDAV\""),
    );
    response
}

pub fn rate_limited(retry_after: Duration) -> Response {
    let retry_after = retry_after.as_secs().max(1).to_string();
    let mut response = error(
        StatusCode::TOO_MANY_REQUESTS,
        "rate_limited",
        "请求过于频繁，请稍后再试",
    );
    response.headers_mut().insert(
        header::RETRY_AFTER,
        HeaderValue::from_str(&retry_after).expect("retry-after is numeric"),
    );
    response
}

#[cfg(test)]
mod tests {
    use super::{
        basic_credentials, bearer_token, create_floccus_credential_record, get_account_preferences,
        hash_token, register, sidebar_pairing_secret, update_account_preferences,
        CredentialsPayload, UpdateAccountPreferencesPayload, SIDEBAR_PAIRING_PREFIX,
    };
    use crate::state::{AppState, AuthRateLimiter};
    use axum::{
        body::to_bytes,
        extract::State,
        http::{header, HeaderMap, HeaderValue, StatusCode},
        Json,
    };
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
    use sqlx::{sqlite::SqlitePoolOptions, Row};
    use std::{path::PathBuf, sync::Arc};
    use uuid::Uuid;

    async fn test_state() -> AppState {
        let db = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("test database");
        sqlx::migrate!("../../migrations")
            .run(&db)
            .await
            .expect("test migrations");
        AppState {
            db,
            data_dir: PathBuf::from("/tmp/bookmark-vault-auth-test"),
            version: "test".into(),
            auth_rate_limiter: Arc::new(AuthRateLimiter::default()),
            master_key: Arc::new(crate::floccus_crypto::MasterKey::for_tests()),
        }
    }

    async fn response_json(response: axum::response::Response) -> serde_json::Value {
        let bytes = to_bytes(response.into_body(), 1024)
            .await
            .expect("response body");
        serde_json::from_slice(&bytes).expect("JSON response")
    }

    async fn insert_session(
        state: &AppState,
        user_id: Uuid,
        token: &str,
        device_id: Option<Uuid>,
    ) {
        sqlx::query(
            "INSERT INTO sessions (id, user_id, token_hash, expires_at, device_id)
             VALUES ($1, $2, $3, datetime(CURRENT_TIMESTAMP, '+1 day'), $4)",
        )
        .bind(Uuid::new_v4())
        .bind(user_id)
        .bind(hash_token(token))
        .bind(device_id)
        .execute(&state.db)
        .await
        .expect("test session");
    }

    fn bearer_headers(token: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {token}")).expect("authorization header"),
        );
        headers
    }

    #[test]
    fn basic_credentials_accepts_case_insensitive_scheme_and_password_colons() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("bAsIc dXNlcjpzZWNyZXQ6cGFydA=="),
        );
        assert_eq!(
            basic_credentials(&headers),
            Some(("user".to_owned(), "secret:part".to_owned()))
        );
    }

    #[test]
    fn malformed_basic_credentials_are_rejected() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Basic bm9jbG9u"),
        );
        assert!(basic_credentials(&headers).is_none());
    }

    #[test]
    fn bearer_scheme_is_case_insensitive_and_trims_token() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("bEaReR token"),
        );
        assert_eq!(bearer_token(&headers), Some("token".to_owned()));
    }

    #[tokio::test]
    async fn register_reports_duplicate_identifier_as_conflict() {
        let state = test_state().await;
        let first = register(
            State(state.clone()),
            Json(CredentialsPayload {
                login_identifier: "alice".to_owned(),
                password: "password-123456".to_owned(),
            }),
        )
        .await;
        assert_eq!(first.status(), StatusCode::CREATED);
        let first_json = response_json(first).await;
        assert_eq!(first_json["user"]["loginIdentifier"], "alice");
        assert!(first_json["token"]
            .as_str()
            .is_some_and(|token| !token.is_empty()));

        let duplicate = register(
            State(state),
            Json(CredentialsPayload {
                login_identifier: " alice ".to_owned(),
                password: "password-123456".to_owned(),
            }),
        )
        .await;
        assert_eq!(duplicate.status(), StatusCode::CONFLICT);
        let duplicate_json = response_json(duplicate).await;
        assert_eq!(duplicate_json["code"], "identifier_exists");
        assert_eq!(duplicate_json["message"], "用户名已存在");
    }

    #[tokio::test]
    async fn register_keeps_database_faults_as_server_errors() {
        let state = test_state().await;
        sqlx::query("DROP TABLE users")
            .execute(&state.db)
            .await
            .expect("remove test users table");

        let response = register(
            State(state),
            Json(CredentialsPayload {
                login_identifier: "alice".to_owned(),
                password: "password-123456".to_owned(),
            }),
        )
        .await;
        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(response_json(response).await["code"], "register_failed");
    }

    #[test]
    fn sidebar_pairing_accepts_device_codes_and_legacy_envelopes() {
        assert_eq!(
            sidebar_pairing_secret("  bv_device-secret  "),
            Some("bv_device-secret".to_owned())
        );

        let encoded = URL_SAFE_NO_PAD
            .encode(r#"{"serverUrl":"https://example.com","secret":"bv_legacy-secret"}"#);
        assert_eq!(
            sidebar_pairing_secret(&format!("{SIDEBAR_PAIRING_PREFIX}{encoded}")),
            Some("bv_legacy-secret".to_owned())
        );
        assert_eq!(sidebar_pairing_secret("invalid"), None);
    }

    #[tokio::test]
    async fn account_preferences_are_isolated_and_sidebar_sessions_are_read_only() {
        let state = test_state().await;
        let admin_user_id = Uuid::new_v4();
        let other_user_id = Uuid::new_v4();
        for (id, identifier) in [(admin_user_id, "alice"), (other_user_id, "bob")] {
            sqlx::query(
                "INSERT INTO users (id, login_identifier, password_hash) VALUES ($1, $2, 'hash')",
            )
            .bind(id)
            .bind(identifier)
            .execute(&state.db)
            .await
            .expect("test user");
        }
        insert_session(&state, admin_user_id, "admin-token", None).await;
        insert_session(&state, other_user_id, "other-token", None).await;

        let admin_headers = bearer_headers("admin-token");
        let default_response = get_account_preferences(State(state.clone()), admin_headers.clone()).await;
        assert_eq!(default_response.status(), StatusCode::OK);
        let default_json = response_json(default_response).await;
        assert_eq!(default_json["language"], "zh-CN");
        assert_eq!(default_json["sourceMode"], "server");

        let invalid_response = update_account_preferences(
            State(state.clone()),
            admin_headers.clone(),
            Json(UpdateAccountPreferencesPayload { language: Some("fr".to_owned()), source_mode: None }),
        )
        .await;
        assert_eq!(invalid_response.status(), StatusCode::BAD_REQUEST);

        let update_response = update_account_preferences(
            State(state.clone()),
            admin_headers.clone(),
            Json(UpdateAccountPreferencesPayload { language: Some("en".to_owned()), source_mode: None }),
        )
        .await;
        assert_eq!(update_response.status(), StatusCode::OK);
        let update_json = response_json(update_response).await;
        assert_eq!(update_json["language"], "en");
        assert_eq!(update_json["sourceMode"], "server");

        let other_response = get_account_preferences(State(state.clone()), bearer_headers("other-token")).await;
        assert_eq!(response_json(other_response).await["language"], "zh-CN");

        let device_id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO devices (id, user_id, client_id, name) VALUES ($1, $2, 'sidebar-test', 'Sidebar')",
        )
        .bind(device_id)
        .bind(admin_user_id)
        .execute(&state.db)
        .await
        .expect("sidebar device");
        insert_session(&state, admin_user_id, "sidebar-token", Some(device_id)).await;
        let sidebar_headers = bearer_headers("sidebar-token");
        let sidebar_read = get_account_preferences(State(state.clone()), sidebar_headers.clone()).await;
        assert_eq!(response_json(sidebar_read).await["language"], "en");
        let sidebar_write = update_account_preferences(
            State(state),
            sidebar_headers,
            Json(UpdateAccountPreferencesPayload { language: Some("zh-CN".to_owned()), source_mode: None }),
        )
        .await;
        assert_eq!(sidebar_write.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn floccus_credential_uses_one_secret_for_webdav_and_encryption() {
        let state = test_state().await;
        let user_id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO users (id, login_identifier, password_hash) VALUES ($1, 'alice', 'hash')",
        )
        .bind(user_id)
        .execute(&state.db)
        .await
        .expect("test user");

        let credential = create_floccus_credential_record(&state, user_id, " Floccus 同步 ")
            .await
            .expect("credential");
        let secret = credential.secret.expect("one-time secret");
        let row =
            sqlx::query("SELECT secret_hash FROM app_passwords WHERE id = $1 AND user_id = $2")
                .bind(credential.id)
                .bind(user_id)
                .fetch_one(&state.db)
                .await
                .expect("application password");

        assert_eq!(credential.name, "Floccus 同步");
        assert_eq!(row.get::<String, _>("secret_hash"), hash_token(&secret));
        assert_eq!(
            crate::floccus_secrets::load_passphrase(&state, user_id)
                .await
                .expect("load protected passphrase")
                .as_deref(),
            Some(secret.as_str())
        );
    }

    #[tokio::test]
    async fn floccus_credential_rolls_back_application_password_when_secret_storage_fails() {
        let state = test_state().await;
        let user_id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO users (id, login_identifier, password_hash) VALUES ($1, 'bob', 'hash')",
        )
        .bind(user_id)
        .execute(&state.db)
        .await
        .expect("test user");
        sqlx::query("DROP TABLE floccus_secrets")
            .execute(&state.db)
            .await
            .expect("remove secret table");

        assert!(create_floccus_credential_record(&state, user_id, "Floccus")
            .await
            .is_err());
        let count =
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM app_passwords WHERE user_id = $1")
                .bind(user_id)
                .fetch_one(&state.db)
                .await
                .expect("application password count");
        assert_eq!(count, 0);
    }
}
