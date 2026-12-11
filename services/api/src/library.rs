use crate::{auth, bookmarks, state::AppState};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::{Row, SqliteConnection, SqlitePool};
use std::collections::{HashMap, HashSet};
use url::Url;
use uuid::Uuid;

const MAX_TITLE_LENGTH: usize = 512;
const MAX_URL_LENGTH: usize = 4_096;
const MAX_IMPORT_BYTES: usize = 5 * 1024 * 1024;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFolder {
    pub id: Uuid,
    pub title: String,
    pub position: i32,
    pub bookmark_count: i64,
    pub system_root: Option<String>,
    pub children: Vec<LibraryFolder>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryBookmark {
    pub id: Uuid,
    pub title: String,
    pub url: String,
    pub position: i32,
    pub parent_id: Option<Uuid>,
    pub folder_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryTree {
    pub folders: Vec<LibraryFolder>,
    pub bookmarks: Vec<LibraryBookmark>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateBookmarkPayload {
    pub title: String,
    pub url: String,
    pub parent_id: Option<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateFolderPayload {
    pub title: String,
    pub parent_id: Option<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNodePayload {
    pub title: String,
    pub url: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveNodePayload {
    pub parent_id: Option<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderBookmarkPayload {
    pub id: Uuid,
    pub target_id: Uuid,
    pub placement: BookmarkPlacement,
    pub original_sibling_ids: Option<Vec<Uuid>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderNodePayload {
    pub id: Uuid,
    pub target_id: Uuid,
    pub placement: BookmarkPlacement,
    pub original_sibling_ids: Vec<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetNodeOrderPayload {
    pub groups: Vec<NodeOrderGroup>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeOrderGroup {
    pub parent_id: Option<Uuid>,
    pub node_ids: Vec<Uuid>,
    pub original_node_ids: Vec<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetBookmarkOrderPayload {
    pub groups: Vec<BookmarkOrderGroup>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkOrderGroup {
    pub parent_id: Option<Uuid>,
    pub bookmark_ids: Vec<Uuid>,
    pub original_bookmark_ids: Vec<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetFolderOrderPayload {
    pub parent_id: Option<Uuid>,
    pub folder_ids: Vec<Uuid>,
    pub original_folder_ids: Vec<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BookmarkPlacement {
    Before,
    After,
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub q: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportXbelPayload {
    pub xbel: String,
    #[serde(default)]
    pub replace: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredNode {
    id: Uuid,
    parent_id: Option<Uuid>,
    node_type: String,
    title: String,
    url: Option<String>,
    position: i32,
    system_root: Option<String>,
}

async fn require_user(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<auth::AuthenticatedUser, Response> {
    auth::authenticate_session(state, headers)
        .await
        .ok_or_else(|| auth::error(StatusCode::UNAUTHORIZED, "unauthorized", "请先登录"))
}

pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ListQuery>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    match load_tree(&state.db, user.id, query.q.as_deref()).await {
        Ok(tree) => Json(tree).into_response(),
        Err(error) => {
            tracing::error!(?error, "self-hosted library lookup failed");
            auth::error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "library_read_failed",
                "书签库读取失败",
            )
        }
    }
}

pub async fn create_bookmark(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateBookmarkPayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    let title = match validate_title(&payload.title) {
        Ok(value) => value,
        Err(message) => return bad_request("invalid_title", message),
    };
    let url = match validate_url(&payload.url) {
        Ok(value) => value,
        Err(message) => return bad_request("invalid_url", message),
    };
    match create_node(
        &state.db,
        user.id,
        "bookmark",
        title,
        Some(url),
        payload.parent_id,
    )
    .await
    {
        Ok(node) => Json(json!({ "node": node })).into_response(),
        Err(response) => response,
    }
}

pub async fn create_folder(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateFolderPayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    let title = match validate_title(&payload.title) {
        Ok(value) => value,
        Err(message) => return bad_request("invalid_title", message),
    };
    match create_node(&state.db, user.id, "folder", title, None, payload.parent_id).await {
        Ok(node) => Json(json!({ "node": node })).into_response(),
        Err(response) => response,
    }
}

pub async fn update_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateNodePayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    let title = match validate_title(&payload.title) {
        Ok(value) => value,
        Err(message) => return bad_request("invalid_title", message),
    };
    let row = match active_node(&state.db, user.id, id).await {
        Ok(Some(row)) => row,
        Ok(None) => return not_found(),
        Err(error) => return database_error(error),
    };
    if row.system_root.is_some() { return protected_root(); }
    let url = if row.node_type == "bookmark" {
        match payload.url.as_deref().map(validate_url) {
            Some(Ok(value)) => value,
            Some(Err(message)) => return bad_request("invalid_url", message),
            None => return bad_request("invalid_url", "书签网址不能为空"),
        }
    } else {
        String::new()
    };
    let result = if row.node_type == "bookmark" {
        sqlx::query("UPDATE library_nodes SET title = $1, url = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3 AND user_id = $4 AND deleted_at IS NULL")
            .bind(&title).bind(&url).bind(id).bind(user.id).execute(&state.db).await
    } else {
        sqlx::query("UPDATE library_nodes SET title = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND user_id = $3 AND deleted_at IS NULL")
            .bind(&title).bind(id).bind(user.id).execute(&state.db).await
    };
    match result {
        Ok(_) => Json(json!({ "updated": true })).into_response(),
        Err(error) => database_error(error),
    }
}

pub async fn move_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(payload): Json<MoveNodePayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    let node = match active_node(&state.db, user.id, id).await {
        Ok(Some(node)) => node,
        Ok(None) => return not_found(),
        Err(error) => return database_error(error),
    };
    if node.system_root.is_some() { return protected_root(); }
    let parent_id = match resolve_library_parent(&state.db, user.id, payload.parent_id).await {
        Ok(id) => Some(id),
        Err(error) => return database_error(error),
    };
    if node.parent_id == parent_id {
        return Json(json!({ "moved": true, "unchanged": true })).into_response();
    }
    if let Some(parent_id) = parent_id {
        let parent = match active_node(&state.db, user.id, parent_id).await {
            Ok(Some(node)) => node,
            Ok(None) => return bad_request("folder_not_found", "目标文件夹不存在"),
            Err(error) => return database_error(error),
        };
        if parent.node_type != "folder" {
            return bad_request("invalid_parent", "目标必须是文件夹");
        }
        if node.node_type == "folder" {
            match folder_move_creates_cycle_db(&state.db, user.id, id, parent_id).await {
                Ok(true) => return bad_request("folder_cycle", "不能移动到自身或子文件夹"),
                Ok(false) => {}
                Err(error) => return database_error(error),
            }
        }
    }
    let position = match next_position(&state.db, user.id, parent_id).await {
        Ok(position) => position,
        Err(error) => return database_error(error),
    };
    match sqlx::query("UPDATE library_nodes SET parent_id = $1, position = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3 AND user_id = $4 AND deleted_at IS NULL")
        .bind(parent_id).bind(position).bind(id).bind(user.id).execute(&state.db).await {
        Ok(_) => Json(json!({ "moved": true })).into_response(),
        Err(error) => database_error(error),
    }
}

pub async fn reorder_bookmark(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<ReorderBookmarkPayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    if payload.id == payload.target_id {
        return bad_request("invalid_reorder", "不能将书签拖到自身");
    }
    match reorder_bookmark_in_db(&state.db, user.id, &payload).await {
        Ok(true) => Json(json!({ "reordered": true })).into_response(),
        Ok(false) => bad_request("invalid_reorder", "书签或目标位置已变化，请刷新后重试"),
        Err(error) => database_error(error),
    }
}

pub async fn reorder_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<ReorderNodePayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    match reorder_node_in_db(&state.db, user.id, &payload).await {
        Ok(true) => Json(json!({ "reordered": true })).into_response(),
        Ok(false) => bad_request("invalid_reorder", "书签或文件夹顺序已变化，请刷新后重试"),
        Err(error) => database_error(error),
    }
}

async fn reorder_node_in_db(
    db: &SqlitePool,
    user_id: Uuid,
    payload: &ReorderNodePayload,
) -> Result<bool, sqlx::Error> {
    if payload.id == payload.target_id { return Ok(false) };
    let mut transaction = db.begin().await?;
    let source = sqlx::query("SELECT parent_id, system_root FROM library_nodes WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL")
        .bind(user_id).bind(payload.id).fetch_optional(&mut *transaction).await?;
    let Some(source) = source else { return Ok(false) };
    if source.get::<Option<String>, _>("system_root").is_some() { return Ok(false) };
    let parent_id: Option<Uuid> = source.get("parent_id");
    let rows = sqlx::query("SELECT id, position, system_root FROM library_nodes WHERE user_id = $1 AND parent_id IS $2 AND deleted_at IS NULL ORDER BY position, id")
        .bind(user_id).bind(parent_id).fetch_all(&mut *transaction).await?;
    let current_ids = rows.iter().map(|row| row.get::<Uuid, _>("id")).collect::<Vec<_>>();
    if payload.original_sibling_ids != current_ids { return Ok(false) };
    let Some(target) = rows.iter().find(|row| row.get::<Uuid, _>("id") == payload.target_id) else { return Ok(false) };
    if target.get::<Option<String>, _>("system_root").is_some() { return Ok(false) };
    let mut ids = current_ids.iter().copied().filter(|id| *id != payload.id).collect::<Vec<_>>();
    let target_index = ids.iter().position(|id| *id == payload.target_id).expect("validated sibling target");
    ids.insert(target_index + usize::from(matches!(payload.placement, BookmarkPlacement::After)), payload.id);
    if ids == current_ids { return Ok(true) };
    let positions = rows.iter().map(|row| (row.get::<Uuid, _>("id"), row.get::<i32, _>("position"))).collect::<HashMap<_, _>>();
    for (index, id) in ids.iter().enumerate() {
        let position = index as i32;
        if positions.get(id) == Some(&position) { continue };
        sqlx::query("UPDATE library_nodes SET position = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND user_id = $3")
            .bind(position).bind(id).bind(user_id).execute(&mut *transaction).await?;
    }
    transaction.commit().await?;
    Ok(true)
}

pub async fn set_node_order(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<SetNodeOrderPayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    match set_node_order_in_db(&state.db, user.id, &payload).await {
        Ok(true) => Json(json!({ "reordered": true })).into_response(),
        Ok(false) => bad_request("invalid_order", "书签或文件夹顺序已变化，请刷新后重试"),
        Err(error) => database_error(error),
    }
}

async fn set_node_order_in_db(
    db: &SqlitePool,
    user_id: Uuid,
    payload: &SetNodeOrderPayload,
) -> Result<bool, sqlx::Error> {
    if payload.groups.is_empty() { return Ok(false) };
    let mut transaction = db.begin().await?;
    let mut seen_parents = HashSet::new();
    for group in &payload.groups {
        if !seen_parents.insert(group.parent_id) || group.node_ids.is_empty() {
            return Ok(false);
        }
        let rows = sqlx::query("SELECT id, position, system_root FROM library_nodes WHERE user_id = $1 AND parent_id IS $2 AND deleted_at IS NULL ORDER BY position, id")
            .bind(user_id).bind(group.parent_id).fetch_all(&mut *transaction).await?;
        let current_ids = rows.iter().map(|row| row.get::<Uuid, _>("id")).collect::<Vec<_>>();
        let requested = group.node_ids.iter().copied().collect::<HashSet<_>>();
        if group.original_node_ids != current_ids ||
            requested.len() != group.node_ids.len() ||
            requested != current_ids.iter().copied().collect::<HashSet<_>>() {
            return Ok(false);
        }
        if rows.iter().enumerate().any(|(index, row)|
            row.get::<Option<String>, _>("system_root").is_some() && group.node_ids[index] != current_ids[index]) {
            return Ok(false);
        }
        let positions = rows.iter().map(|row| (row.get::<Uuid, _>("id"), row.get::<i32, _>("position"))).collect::<HashMap<_, _>>();
        for (index, id) in group.node_ids.iter().enumerate() {
            let position = index as i32;
            if positions.get(id) == Some(&position) { continue };
            sqlx::query("UPDATE library_nodes SET position = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND user_id = $3")
                .bind(position).bind(id).bind(user_id).execute(&mut *transaction).await?;
        }
    }
    transaction.commit().await?;
    Ok(true)
}

pub async fn set_bookmark_order(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<SetBookmarkOrderPayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    if payload.groups.is_empty() {
        return bad_request("invalid_order", "请选择要排序的书签");
    }
    match set_bookmark_order_in_db(&state.db, user.id, &payload).await {
        Ok(true) => Json(json!({ "reordered": true })).into_response(),
        Ok(false) => bad_request("invalid_order", "书签顺序已变化，请刷新后重试"),
        Err(error) => database_error(error),
    }
}

pub async fn set_folder_order(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<SetFolderOrderPayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    if payload.folder_ids.is_empty() {
        return bad_request("invalid_order", "请选择要排序的文件夹");
    }
    match set_folder_order_in_db(&state.db, user.id, &payload).await {
        Ok(true) => Json(json!({ "reordered": true })).into_response(),
        Ok(false) => bad_request("invalid_order", "文件夹顺序已变化，请刷新后重试"),
        Err(error) => database_error(error),
    }
}

async fn set_folder_order_in_db(
    db: &SqlitePool,
    user_id: Uuid,
    payload: &SetFolderOrderPayload,
) -> Result<bool, sqlx::Error> {
    let mut transaction = db.begin().await?;
    let rows = sqlx::query("SELECT id, node_type, position FROM library_nodes WHERE user_id = $1 AND parent_id IS $2 AND deleted_at IS NULL ORDER BY position, id")
        .bind(user_id)
        .bind(payload.parent_id)
        .fetch_all(&mut *transaction)
        .await?;
    let siblings = rows.iter()
        .map(|row| (row.get::<Uuid, _>("id"), row.get::<String, _>("node_type"), row.get::<i32, _>("position")))
        .collect::<Vec<_>>();
    let current_ids = siblings.iter()
        .filter(|(_, kind, _)| kind == "folder")
        .map(|(id, _, _)| *id)
        .collect::<Vec<_>>();
    let requested_ids = payload.folder_ids.iter().copied().collect::<HashSet<_>>();
    if payload.original_folder_ids != current_ids ||
        requested_ids.len() != payload.folder_ids.len() ||
        requested_ids != current_ids.iter().copied().collect::<HashSet<_>>() {
        return Ok(false);
    }
    let mut folders = payload.folder_ids.iter();
    for (index, (old_id, kind, old_position)) in siblings.iter().enumerate() {
        let id = if kind == "folder" { *folders.next().expect("validated folder count") } else { *old_id };
        let position = index as i32;
        if id == *old_id && *old_position == position { continue; }
        sqlx::query("UPDATE library_nodes SET position = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND user_id = $3")
            .bind(position)
            .bind(id)
            .bind(user_id)
            .execute(&mut *transaction)
            .await?;
    }
    transaction.commit().await?;
    Ok(true)
}

async fn set_bookmark_order_in_db(
    db: &SqlitePool,
    user_id: Uuid,
    payload: &SetBookmarkOrderPayload,
) -> Result<bool, sqlx::Error> {
    let mut transaction = db.begin().await?;
    let mut seen_parents = HashSet::new();
    for group in &payload.groups {
        if !seen_parents.insert(group.parent_id) || group.bookmark_ids.is_empty() {
            return Ok(false);
        }
        let rows = sqlx::query("SELECT id, node_type, position FROM library_nodes WHERE user_id = $1 AND parent_id IS $2 AND deleted_at IS NULL ORDER BY position, id")
            .bind(user_id)
            .bind(group.parent_id)
            .fetch_all(&mut *transaction)
            .await?;
        let siblings = rows.iter()
            .map(|row| (row.get::<Uuid, _>("id"), row.get::<String, _>("node_type"), row.get::<i32, _>("position")))
            .collect::<Vec<_>>();
        let current_ids = siblings.iter()
            .filter(|(_, kind, _)| kind == "bookmark")
            .map(|(id, _, _)| *id)
            .collect::<Vec<_>>();
        let requested_ids = group.bookmark_ids.iter().copied().collect::<HashSet<_>>();
        if requested_ids.len() != group.bookmark_ids.len() ||
            group.original_bookmark_ids != current_ids ||
            requested_ids != current_ids.iter().copied().collect::<HashSet<_>>() {
            return Ok(false);
        }
        let mut bookmarks = group.bookmark_ids.iter();
        for (index, (old_id, kind, old_position)) in siblings.iter().enumerate() {
            let id = if kind == "bookmark" { *bookmarks.next().expect("validated bookmark count") } else { *old_id };
            let position = index as i32;
            if id == *old_id && *old_position == position { continue; }
            sqlx::query("UPDATE library_nodes SET position = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND user_id = $3")
                .bind(position)
                .bind(id)
                .bind(user_id)
                .execute(&mut *transaction)
                .await?;
        }
    }
    transaction.commit().await?;
    Ok(true)
}

async fn reorder_bookmark_in_db(
    db: &SqlitePool,
    user_id: Uuid,
    payload: &ReorderBookmarkPayload,
) -> Result<bool, sqlx::Error> {
    let mut transaction = db.begin().await?;
    let nodes = sqlx::query("SELECT id, parent_id, node_type FROM library_nodes WHERE user_id = $1 AND id IN ($2, $3) AND deleted_at IS NULL")
        .bind(user_id)
        .bind(payload.id)
        .bind(payload.target_id)
        .fetch_all(&mut *transaction)
        .await?;
    let source = nodes.iter().find(|row| row.get::<Uuid, _>("id") == payload.id && row.get::<String, _>("node_type") == "bookmark");
    let target = nodes.iter().find(|row| row.get::<Uuid, _>("id") == payload.target_id && row.get::<String, _>("node_type") == "bookmark");
    let (Some(source), Some(target)) = (source, target) else { return Ok(false) };
    let source_parent: Option<Uuid> = source.get("parent_id");
    let parent_id: Option<Uuid> = target.get("parent_id");
    if source_parent != parent_id {
        if payload.original_sibling_ids.is_some() { return Ok(false) };
        let Some(parent_id) = parent_id else { return Ok(false) };
        let mut ids = sqlx::query_scalar::<_, Uuid>("SELECT id FROM library_nodes WHERE user_id = $1 AND parent_id = $2 AND deleted_at IS NULL ORDER BY position, id")
            .bind(user_id).bind(parent_id).fetch_all(&mut *transaction).await?;
        let Some(index) = ids.iter().position(|id| *id == payload.target_id) else { return Ok(false) };
        ids.insert(index + usize::from(matches!(payload.placement, BookmarkPlacement::After)), payload.id);
        for (position, id) in ids.iter().enumerate() {
            sqlx::query("UPDATE library_nodes SET parent_id = $1, position = $2, updated_at = CURRENT_TIMESTAMP WHERE user_id = $3 AND id = $4")
                .bind(parent_id).bind(position as i32).bind(user_id).bind(id).execute(&mut *transaction).await?;
        }
        transaction.commit().await?;
        return Ok(true);
    }

    let rows = sqlx::query("SELECT id, node_type, position FROM library_nodes WHERE user_id = $1 AND parent_id IS $2 AND deleted_at IS NULL ORDER BY position, id")
        .bind(user_id)
        .bind(parent_id)
        .fetch_all(&mut *transaction)
        .await?;
    let siblings = rows.iter()
        .map(|row| (row.get::<Uuid, _>("id"), row.get::<String, _>("node_type"), row.get::<i32, _>("position")))
        .collect::<Vec<_>>();
    let current_sibling_ids = siblings.iter().map(|(id, _, _)| *id).collect::<Vec<_>>();
    if payload.original_sibling_ids.as_ref().is_some_and(|original| original != &current_sibling_ids) {
        return Ok(false);
    }
    // A complete sibling snapshot requests insertion in that entire list.
    // Keep the existing slot-based contract for older, unguarded clients.
    let full_sibling_order = payload.original_sibling_ids.is_some();
    let mut ids = siblings.iter().filter(|(_, kind, _)| full_sibling_order || kind == "bookmark").map(|(id, _, _)| *id).collect::<Vec<_>>();
    ids.retain(|id| *id != payload.id);
    let Some(target_index) = ids.iter().position(|id| *id == payload.target_id) else { return Ok(false) };
    let insert_at = target_index + usize::from(matches!(payload.placement, BookmarkPlacement::After));
    ids.insert(insert_at, payload.id);
    if siblings.iter().filter(|(_, kind, _)| full_sibling_order || kind == "bookmark").map(|(id, _, _)| *id).eq(ids.iter().copied()) {
        return Ok(true);
    }
    let mut ordered = ids.into_iter();
    for (index, (original_id, kind, old_position)) in siblings.iter().enumerate() {
        let id = if full_sibling_order || kind == "bookmark" { ordered.next().expect("validated sibling count") } else { *original_id };
        let next_position = index as i32;
        if id == *original_id && *old_position == next_position { continue };
        sqlx::query("UPDATE library_nodes SET position = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND user_id = $3")
            .bind(next_position)
            .bind(id)
            .bind(user_id)
            .execute(&mut *transaction)
            .await?;
    }
    transaction.commit().await?;
    Ok(true)
}

pub async fn dissolve_folder(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    let bar_id = match resolve_library_parent(&state.db, user.id, None).await {
        Ok(id) => id,
        Err(error) => return database_error(error),
    };
    match active_node(&state.db, user.id, id).await {
        Ok(Some(node)) if node.system_root.is_some() => return protected_root(),
        Ok(_) => {},
        Err(error) => return database_error(error),
    }
    let mut transaction = match state.db.begin().await {
        Ok(transaction) => transaction,
        Err(error) => return database_error(error),
    };
    let node_type = sqlx::query_scalar::<_, String>(
        "SELECT node_type FROM library_nodes WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(&mut *transaction)
    .await;
    match node_type {
        Ok(Some(node_type)) if node_type == "folder" => {}
        Ok(Some(_)) => return bad_request("invalid_folder", "只能解散文件夹"),
        Ok(None) => return not_found(),
        Err(error) => return database_error(error),
    }

    let children = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM library_nodes WHERE user_id = $1 AND parent_id = $2 AND deleted_at IS NULL ORDER BY position, id",
    )
    .bind(user.id)
    .bind(id)
    .fetch_all(&mut *transaction)
    .await;
    let children = match children {
        Ok(children) => children,
        Err(error) => return database_error(error),
    };
    let root_last_position = sqlx::query_scalar::<_, i64>(
        "SELECT COALESCE(MAX(position), -1) FROM library_nodes WHERE user_id = $1 AND parent_id = $2 AND deleted_at IS NULL",
    )
    .bind(user.id)
    .bind(bar_id)
    .fetch_one(&mut *transaction)
    .await;
    let root_last_position = match root_last_position {
        Ok(position) => position,
        Err(error) => return database_error(error),
    };
    if children.len() as i64 > i64::from(i32::MAX) - root_last_position {
        return bad_request("root_order_full", "收藏夹栏顺序已满，无法解散文件夹");
    }
    for (index, child_id) in children.iter().enumerate() {
        let result = sqlx::query(
            "UPDATE library_nodes SET parent_id = $5, position = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND user_id = $3 AND parent_id = $4 AND deleted_at IS NULL",
        )
        .bind(root_last_position + index as i64 + 1)
        .bind(child_id)
        .bind(user.id)
        .bind(id)
        .bind(bar_id)
        .execute(&mut *transaction)
        .await;
        if let Err(error) = result {
            return database_error(error);
        }
    }
    // Keep previously trashed children independent from this folder's eventual purge.
    if let Err(error) = sqlx::query(
        "UPDATE library_nodes SET parent_id = NULL, original_parent_id = CASE WHEN original_parent_id = $1 THEN NULL ELSE original_parent_id END, updated_at = CURRENT_TIMESTAMP WHERE user_id = $2 AND parent_id = $1 AND deleted_at IS NOT NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *transaction)
    .await
    {
        return database_error(error);
    }
    let result = sqlx::query(
        "UPDATE library_nodes SET parent_id = NULL, deleted_at = CURRENT_TIMESTAMP, deleted_root_id = id, original_parent_id = parent_id, original_position = position, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND user_id = $2 AND node_type = 'folder' AND deleted_at IS NULL",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *transaction)
    .await;
    match result {
        Ok(result) if result.rows_affected() == 1 => {}
        Ok(_) => return not_found(),
        Err(error) => return database_error(error),
    }
    match transaction.commit().await {
        Ok(_) => Json(json!({ "dissolved": true, "moved": children.len() })).into_response(),
        Err(error) => database_error(error),
    }
}

pub async fn delete_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    let node = match active_node(&state.db, user.id, id).await {
        Ok(Some(node)) => node,
        Ok(None) => return not_found(),
        Err(error) => return database_error(error),
    };
    if node.system_root.is_some() { return protected_root(); }
    let mut transaction = match state.db.begin().await {
        Ok(transaction) => transaction,
        Err(error) => return database_error(error),
    };
    let result = sqlx::query(
        "WITH RECURSIVE descendants(id) AS (
             SELECT id FROM library_nodes WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
             UNION ALL
             SELECT n.id FROM library_nodes n JOIN descendants d ON n.parent_id = d.id
             WHERE n.user_id = $2 AND n.deleted_at IS NULL
         )
         UPDATE library_nodes SET
           deleted_at = CURRENT_TIMESTAMP,
           deleted_root_id = $1,
           original_parent_id = CASE WHEN id = $1 THEN parent_id ELSE original_parent_id END,
           original_position = CASE WHEN id = $1 THEN position ELSE original_position END,
           updated_at = CURRENT_TIMESTAMP
         WHERE id IN (SELECT id FROM descendants)",
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *transaction)
    .await;
    if let Err(error) = result {
        return database_error(error);
    }
    match transaction.commit().await {
        Ok(_) => Json(json!({ "deleted": true, "title": node.title })).into_response(),
        Err(error) => database_error(error),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    pub id: Uuid,
    pub title: String,
    pub node_type: String,
    pub deleted_at: String,
}

pub async fn list_trash(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    let rows = sqlx::query("SELECT id, title, node_type, deleted_at FROM library_nodes WHERE user_id = $1 AND deleted_root_id = id AND deleted_at IS NOT NULL ORDER BY deleted_at DESC")
        .bind(user.id).fetch_all(&state.db).await;
    match rows {
        Ok(rows) => Json(
            rows.into_iter()
                .map(|row| TrashItem {
                    id: row.get("id"),
                    title: row.get("title"),
                    node_type: row.get("node_type"),
                    deleted_at: row.get("deleted_at"),
                })
                .collect::<Vec<_>>(),
        )
        .into_response(),
        Err(error) => database_error(error),
    }
}

pub async fn restore_node(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    let root = sqlx::query("SELECT original_parent_id FROM library_nodes WHERE id = $1 AND user_id = $2 AND deleted_root_id = id AND deleted_at IS NOT NULL")
        .bind(id).bind(user.id).fetch_optional(&state.db).await;
    let Some(root) = (match root {
        Ok(root) => root,
        Err(error) => return database_error(error),
    }) else {
        return not_found();
    };
    let original_parent_id: Option<Uuid> = root.get("original_parent_id");
    let parent_is_available = match original_parent_id {
        Some(parent_id) => {
            matches!(active_node(&state.db, user.id, parent_id).await, Ok(Some(parent)) if parent.node_type == "folder")
        }
        None => true,
    };
    let parent_id = match resolve_library_parent(&state.db, user.id, parent_is_available.then_some(original_parent_id).flatten()).await {
        Ok(id) => Some(id),
        Err(error) => return database_error(error),
    };
    let position = match next_position(&state.db, user.id, parent_id).await {
        Ok(position) => position,
        Err(error) => return database_error(error),
    };
    match sqlx::query("UPDATE library_nodes SET deleted_at = NULL, deleted_root_id = NULL, original_parent_id = NULL, original_position = NULL, parent_id = CASE WHEN id = $1 THEN $2 ELSE parent_id END, position = CASE WHEN id = $1 THEN $3 ELSE position END, updated_at = CURRENT_TIMESTAMP WHERE user_id = $4 AND deleted_root_id = $1")
        .bind(id).bind(parent_id).bind(position).bind(user.id).execute(&state.db).await {
        Ok(_) => Json(json!({ "restored": true })).into_response(),
        Err(error) => database_error(error),
    }
}

pub async fn permanently_delete_trash(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    match permanently_delete_trash_root(&state.db, user.id, id).await {
        Ok(removed) if removed > 0 => {
            Json(json!({ "deleted": true, "removed": removed })).into_response()
        }
        Ok(_) => not_found(),
        Err(error) => database_error(error),
    }
}

pub async fn empty_trash(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    match empty_trash_for_user(&state.db, user.id).await {
        Ok(removed) => Json(json!({ "removed": removed })).into_response(),
        Err(error) => database_error(error),
    }
}

async fn permanently_delete_trash_root(
    db: &SqlitePool,
    user_id: Uuid,
    id: Uuid,
) -> Result<u64, sqlx::Error> {
    // Only a deleted root may be addressed directly. Deleting a root removes
    // its complete soft-deleted subtree, including nested folders/bookmarks.
    let mut transaction = db.begin().await?;
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM library_nodes
         WHERE user_id = $1
           AND deleted_root_id = $2
           AND deleted_at IS NOT NULL
           AND EXISTS (
             SELECT 1 FROM library_nodes root
             WHERE root.id = $2
               AND root.user_id = $1
               AND root.deleted_root_id = root.id
               AND root.deleted_at IS NOT NULL
           )",
    )
    .bind(user_id)
    .bind(id)
    .fetch_one(&mut *transaction)
    .await?;
    if count == 0 {
        transaction.rollback().await?;
        return Ok(0);
    }
    sqlx::query(
        "DELETE FROM library_nodes
         WHERE user_id = $1
           AND deleted_root_id = $2
           AND deleted_at IS NOT NULL",
    )
    .bind(user_id)
    .bind(id)
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(count as u64)
}

async fn empty_trash_for_user(db: &SqlitePool, user_id: Uuid) -> Result<u64, sqlx::Error> {
    let result = sqlx::query(
        "DELETE FROM library_nodes
         WHERE user_id = $1 AND deleted_at IS NOT NULL",
    )
    .bind(user_id)
    .execute(db)
    .await?;
    Ok(result.rows_affected())
}

pub async fn import_xbel(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<ImportXbelPayload>,
) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    if payload.xbel.len() > MAX_IMPORT_BYTES {
        return bad_request("import_too_large", "导入文件不能超过 5 MB");
    }
    let parsed = match bookmarks::parse_xbel(payload.xbel.as_bytes()) {
        Ok(parsed) => parsed,
        Err(error) => return bad_request("invalid_xbel", &format!("XBEL 文件无效：{error}")),
    };
    match import_document(&state.db, user.id, &parsed.nodes, payload.replace).await {
        Ok(count) => Json(json!({ "imported": true, "count": count })).into_response(),
        Err(error) => database_error(error),
    }
}

pub async fn import_from_sync(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let user = match require_user(&state, &headers).await {
        Ok(user) => user,
        Err(response) => return response,
    };
    let source = match bookmarks::load_index(&state.db, user.id).await {
        Ok(source) => source,
        Err(error) => return database_error(error),
    };
    if source.nodes.is_empty() {
        return bad_request(
            "sync_library_empty",
            "当前 Floccus 同步索引没有可迁移的书签",
        );
    }
    match merge_imported_document(&state.db, user.id, &source.nodes).await {
        Ok(count) => Json(json!({ "imported": true, "count": count })).into_response(),
        Err(error) => database_error(error),
    }
}

async fn create_node(
    db: &SqlitePool,
    user_id: Uuid,
    node_type: &str,
    title: String,
    url: Option<String>,
    parent_id: Option<Uuid>,
) -> Result<StoredNode, Response> {
    let parent_id = Some(resolve_library_parent(db, user_id, parent_id).await.map_err(database_error)?);
    if let Some(parent_id) = parent_id {
        match active_node(db, user_id, parent_id).await {
            Ok(Some(parent)) if parent.node_type == "folder" => {}
            Ok(_) => return Err(bad_request("folder_not_found", "目标文件夹不存在")),
            Err(error) => return Err(database_error(error)),
        }
    }
    let position = next_position(db, user_id, parent_id)
        .await
        .map_err(database_error)?;
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO library_nodes (id, user_id, parent_id, node_type, title, url, position) VALUES ($1, $2, $3, $4, $5, $6, $7)")
        .bind(id).bind(user_id).bind(parent_id).bind(node_type).bind(&title).bind(&url).bind(position).execute(db).await.map_err(database_error)?;
    Ok(StoredNode {
        id,
        parent_id,
        node_type: node_type.to_owned(),
        title,
        url,
        position,
        system_root: None,
    })
}

async fn load_tree(
    db: &SqlitePool,
    user_id: Uuid,
    query: Option<&str>,
) -> Result<LibraryTree, sqlx::Error> {
    resolve_library_parent(db, user_id, None).await?;
    let mut rows = sqlx::query("SELECT id, parent_id, node_type, title, url, position, system_root FROM library_nodes WHERE user_id = $1 AND deleted_at IS NULL ORDER BY parent_id NULLS FIRST, position, id")
        .bind(user_id).fetch_all(db).await?
        .into_iter().map(stored_node).collect::<Vec<_>>();
    if let Some(query) = query.map(str::trim).filter(|value| !value.is_empty()) {
        let query = query.to_lowercase();
        let matches = rows
            .iter()
            .filter(|node| {
                format!("{} {}", node.title, node.url.as_deref().unwrap_or_default())
                    .to_lowercase()
                    .contains(&query)
            })
            .map(|node| node.id)
            .collect::<HashSet<_>>();
        let parents = rows
            .iter()
            .map(|node| (node.id, node.parent_id))
            .collect::<HashMap<_, _>>();
        let mut keep = matches;
        let mut pending = keep.iter().copied().collect::<Vec<_>>();
        while let Some(id) = pending.pop() {
            if let Some(Some(parent)) = parents.get(&id) {
                if keep.insert(*parent) {
                    pending.push(*parent);
                }
            }
        }
        rows.retain(|node| keep.contains(&node.id));
    }
    Ok(tree_from_nodes(rows))
}

fn stored_node(row: sqlx::sqlite::SqliteRow) -> StoredNode {
    StoredNode {
        id: row.get("id"),
        parent_id: row.get("parent_id"),
        node_type: row.get("node_type"),
        title: row.get("title"),
        url: row.get("url"),
        position: row.get("position"),
        system_root: row.get("system_root"),
    }
}

fn tree_from_nodes(nodes: Vec<StoredNode>) -> LibraryTree {
    let by_id = nodes
        .iter()
        .map(|node| (node.id, node))
        .collect::<HashMap<_, _>>();
    let mut children = HashMap::<Option<Uuid>, Vec<&StoredNode>>::new();
    for node in &nodes {
        children
            .entry(node.parent_id.filter(|parent| by_id.contains_key(parent)))
            .or_default()
            .push(node);
    }
    let mut path_by_id = HashMap::new();
    build_paths(None, "", &children, &mut path_by_id);
    let bookmarks = nodes
        .iter()
        .filter(|node| node.node_type == "bookmark")
        .filter_map(|node| {
            Some(LibraryBookmark {
                id: node.id,
                title: node.title.clone(),
                url: node.url.clone()?,
                position: node.position,
                parent_id: node.parent_id,
                folder_path: node
                    .parent_id
                    .and_then(|parent| path_by_id.get(&parent).cloned())
                    .unwrap_or_default(),
            })
        })
        .collect::<Vec<_>>();
    let folders = build_folders(None, &children);
    LibraryTree { folders, bookmarks }
}

fn build_paths(
    parent: Option<Uuid>,
    prefix: &str,
    children: &HashMap<Option<Uuid>, Vec<&StoredNode>>,
    output: &mut HashMap<Uuid, String>,
) {
    if let Some(nodes) = children.get(&parent) {
        for node in nodes {
            if node.node_type == "folder" {
                let path = if prefix.is_empty() {
                    node.title.clone()
                } else {
                    format!("{prefix} / {}", node.title)
                };
                output.insert(node.id, path.clone());
                build_paths(Some(node.id), &path, children, output);
            }
        }
    }
}

fn build_folders(
    parent: Option<Uuid>,
    children: &HashMap<Option<Uuid>, Vec<&StoredNode>>,
) -> Vec<LibraryFolder> {
    children
        .get(&parent)
        .into_iter()
        .flatten()
        .filter(|node| node.node_type == "folder")
        .map(|node| {
            let nested = build_folders(Some(node.id), children);
            let bookmark_count = count_bookmarks(Some(node.id), children);
            LibraryFolder {
                id: node.id,
                title: node.title.clone(),
                position: node.position,
                bookmark_count,
                system_root: node.system_root.clone(),
                children: nested,
            }
        })
        .collect()
}

fn count_bookmarks(
    parent: Option<Uuid>,
    children: &HashMap<Option<Uuid>, Vec<&StoredNode>>,
) -> i64 {
    children
        .get(&parent)
        .into_iter()
        .flatten()
        .map(|node| {
            if node.node_type == "bookmark" {
                1
            } else {
                count_bookmarks(Some(node.id), children)
            }
        })
        .sum()
}

async fn active_node(
    db: &SqlitePool,
    user_id: Uuid,
    id: Uuid,
) -> Result<Option<StoredNode>, sqlx::Error> {
    sqlx::query("SELECT id, parent_id, node_type, title, url, position, system_root FROM library_nodes WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL").bind(id).bind(user_id).fetch_optional(db).await.map(|row| row.map(stored_node))
}
async fn next_position(
    db: &SqlitePool,
    user_id: Uuid,
    parent_id: Option<Uuid>,
) -> Result<i32, sqlx::Error> {
    sqlx::query_scalar("SELECT COALESCE(MAX(position), -1) + 1 FROM library_nodes WHERE user_id = $1 AND parent_id IS $2 AND deleted_at IS NULL").bind(user_id).bind(parent_id).fetch_one(db).await
}
async fn folder_move_creates_cycle_db(
    db: &SqlitePool,
    user_id: Uuid,
    id: Uuid,
    candidate_parent: Uuid,
) -> Result<bool, sqlx::Error> {
    let found = sqlx::query_scalar::<_, i64>("WITH RECURSIVE descendants(id) AS (SELECT id FROM library_nodes WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL UNION ALL SELECT node.id FROM library_nodes node JOIN descendants parent ON node.parent_id = parent.id WHERE node.user_id = $2 AND node.deleted_at IS NULL) SELECT COUNT(*) FROM descendants WHERE id = $3").bind(id).bind(user_id).bind(candidate_parent).fetch_one(db).await?;
    Ok(found > 0)
}

fn system_root_kind(title: &str) -> Option<&'static str> {
    match title.trim().to_lowercase().as_str() {
        "收藏夹栏" | "书签栏" | "書籤列" | "bookmarks bar" | "favorites bar" | "favourites bar" => Some("bookmark_bar"),
        "其他收藏夹" | "其他书签" | "其它书签" | "other bookmarks" | "other favorites" | "other favourites" => Some("other"),
        "移动设备收藏夹" | "移动设备书签" | "移动书签" | "mobile bookmarks" | "mobile favorites" | "mobile favourites" => Some("mobile"),
        _ => None,
    }
}

async fn ensure_system_root(db: &mut SqliteConnection, user_id: Uuid, kind: &str) -> Result<Uuid, sqlx::Error> {
    if let Some(id) = sqlx::query_scalar("SELECT id FROM library_nodes WHERE user_id = $1 AND system_root = $2")
        .bind(user_id).bind(kind).fetch_optional(&mut *db).await? { return Ok(id); }
    let (title, position) = match kind {
        "other" => ("其他收藏夹", 1),
        "mobile" => ("移动设备收藏夹", 2),
        _ => ("收藏夹栏", 0),
    };
    sqlx::query("INSERT OR IGNORE INTO library_nodes (id, user_id, node_type, title, position, system_root) VALUES ($1, $2, 'folder', $3, $4, $5)")
        .bind(Uuid::new_v4()).bind(user_id).bind(title).bind(position).bind(kind).execute(&mut *db).await?;
    sqlx::query_scalar("SELECT id FROM library_nodes WHERE user_id = $1 AND system_root = $2")
        .bind(user_id).bind(kind).fetch_one(&mut *db).await
}

async fn resolve_library_parent(db: &SqlitePool, user_id: Uuid, parent_id: Option<Uuid>) -> Result<Uuid, sqlx::Error> {
    if let Some(id) = parent_id { return Ok(id); }
    ensure_system_root(&mut *db.acquire().await?, user_id, "bookmark_bar").await
}

fn protected_root() -> Response {
    bad_request("system_folder", "收藏夹栏等系统目录不能重命名、移动、删除或解散")
}

async fn import_document(
    db: &SqlitePool,
    user_id: Uuid,
    nodes: &[bookmarks::XbelNode],
    replace: bool,
) -> Result<usize, sqlx::Error> {
    let mut transaction = db.begin().await?;
    if replace {
        sqlx::query("DELETE FROM library_nodes WHERE user_id = $1").bind(user_id).execute(&mut *transaction).await?;
    }
    let bar_id = ensure_system_root(&mut transaction, user_id, "bookmark_bar").await?;
    let existing = sqlx::query(
        "SELECT id, parent_id, node_type, title, url, position
         FROM library_nodes WHERE user_id = $1 AND deleted_at IS NULL ORDER BY id",
    )
    .bind(user_id)
    .fetch_all(&mut *transaction)
    .await?;
    let mut folders = HashMap::<(Option<Uuid>, String), Uuid>::new();
    let mut bookmarks = HashSet::<(Option<Uuid>, String, String)>::new();
    let mut next_positions = HashMap::<Option<Uuid>, i32>::new();
    for row in existing {
        let id: Uuid = row.get("id");
        let parent_id: Option<Uuid> = row.get("parent_id");
        let title: String = row.get("title");
        let position: i32 = row.get("position");
        next_positions
            .entry(parent_id)
            .and_modify(|next| *next = (*next).max(position.saturating_add(1)))
            .or_insert(position.saturating_add(1));
        if row.get::<String, _>("node_type") == "folder" {
            folders.entry((parent_id, title)).or_insert(id);
        } else if let Some(url) = row.get::<Option<String>, _>("url") {
            let canonical_url = validate_url(&url).unwrap_or(url);
            bookmarks.insert((parent_id, title, canonical_url));
        }
    }

    let mut ids = vec![None; nodes.len()];
    let mut added = 0;
    for (index, node) in nodes.iter().enumerate() {
        if node.parent.is_none() && matches!(node.kind, bookmarks::NodeKind::Folder) {
            if let Some(kind) = system_root_kind(&node.title) {
                ids[index] = Some(ensure_system_root(&mut transaction, user_id, kind).await?);
                continue;
            }
        }
        let parent_id = Some(node.parent.and_then(|parent| ids.get(parent).copied().flatten()).unwrap_or(bar_id));
        let title = normalized_import_title(&node.title);
        let (node_type, url) = match node.kind {
            bookmarks::NodeKind::Folder => {
                let key = (parent_id, title.clone());
                if let Some(existing_id) = folders.get(&key) {
                    ids[index] = Some(*existing_id);
                    continue;
                }
                ("folder", None)
            }
            bookmarks::NodeKind::Bookmark => {
                let Some(url) = node.url.as_deref().and_then(|url| validate_url(url).ok()) else {
                    continue;
                };
                if !bookmarks.insert((parent_id, title.clone(), url.clone())) {
                    continue;
                }
                ("bookmark", Some(url))
            }
        };
        let id = Uuid::new_v4();
        let position = next_positions.entry(parent_id).or_insert(0);
        sqlx::query(
            "INSERT INTO library_nodes (id, user_id, parent_id, node_type, title, url, position)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(id)
        .bind(user_id)
        .bind(parent_id)
        .bind(node_type)
        .bind(&title)
        .bind(url)
        .bind(*position)
        .execute(&mut *transaction)
        .await?;
        *position = position.saturating_add(1);
        if node_type == "folder" {
            folders.insert((parent_id, title), id);
            ids[index] = Some(id);
        }
        added += 1;
    }
    transaction.commit().await?;
    Ok(added)
}

/// Admin imports reuse actual system folders and merge exact bookmarks atomically.
pub(crate) async fn merge_imported_document(db: &SqlitePool, user_id: Uuid, nodes: &[bookmarks::XbelNode]) -> Result<usize, sqlx::Error> {
    import_document(db, user_id, nodes, false).await
}

fn normalized_import_title(value: &str) -> String {
    let value = value.trim();
    if value.is_empty() {
        "未命名".into()
    } else {
        value.chars().take(MAX_TITLE_LENGTH).collect()
    }
}
fn validate_title(value: &str) -> Result<String, &'static str> {
    let value = value.trim();
    if value.is_empty() {
        return Err("标题不能为空");
    }
    if value.chars().count() > MAX_TITLE_LENGTH {
        return Err("标题不能超过 512 个字符");
    }
    Ok(value.to_owned())
}
fn validate_url(value: &str) -> Result<String, &'static str> {
    let value = value.trim();
    if value.len() > MAX_URL_LENGTH {
        return Err("网址不能超过 4096 个字符");
    }
    let url = Url::parse(value).map_err(|_| "请输入有效的网址")?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("只支持 http 或 https 网址");
    }
    Ok(url.to_string())
}
fn bad_request(code: &str, message: &str) -> Response {
    auth::error(StatusCode::BAD_REQUEST, code, message)
}
fn not_found() -> Response {
    auth::error(
        StatusCode::NOT_FOUND,
        "library_node_not_found",
        "书签或文件夹不存在",
    )
}
fn database_error(error: sqlx::Error) -> Response {
    tracing::error!(?error, "self-hosted library database error");
    auth::error(
        StatusCode::INTERNAL_SERVER_ERROR,
        "library_operation_failed",
        "书签库操作失败",
    )
}

#[cfg(test)]
mod tests {
    use super::{
        empty_trash_for_user, folder_move_creates_cycle_db, import_document, load_tree,
        merge_imported_document,
        permanently_delete_trash_root, validate_url,
    };
    use crate::bookmarks::parse_xbel;
    use sqlx::sqlite::SqlitePoolOptions;
    use uuid::Uuid;

    async fn test_db() -> sqlx::SqlitePool {
        let db = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("../../migrations").run(&db).await.unwrap();
        db
    }
    async fn legacy_db() -> sqlx::SqlitePool {
        let db = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for migration in sqlx::migrate!("../../migrations").iter().filter(|migration| migration.version < 15) {
            sqlx::raw_sql(&migration.sql).execute(&db).await.unwrap();
        }
        db
    }
    async fn migrate_roots(db: &sqlx::SqlitePool) {
        sqlx::raw_sql(include_str!("../../../migrations/0015_browser_library_roots.sql")).execute(db).await.unwrap();
    }
    async fn user(db: &sqlx::SqlitePool) -> Uuid {
        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO users (id, login_identifier, password_hash) VALUES ($1, $2, 'hash')",
        )
        .bind(id)
        .bind(format!("{id}@example.test"))
        .execute(db)
        .await
        .unwrap();
        id
    }
    #[test]
    fn only_http_urls_are_allowed() {
        assert!(validate_url("https://example.com/path").is_ok());
        assert!(validate_url("javascript:alert(1)").is_err());
        assert!(validate_url("file:///secret").is_err());
    }
    #[tokio::test]
    async fn imported_library_is_isolated_and_preserves_tree() {
        let db = test_db().await;
        let first = user(&db).await;
        let second = user(&db).await;
        let xbel = parse_xbel(br#"<xbel><folder><title>Work</title><bookmark href="https://example.com"><title>Example</title></bookmark></folder></xbel>"#).unwrap();
        import_document(&db, first, &xbel.nodes, false)
            .await
            .unwrap();
        let tree = load_tree(&db, first, None).await.unwrap();
        assert_eq!(tree.folders[0].title, "收藏夹栏");
        assert_eq!(tree.folders[0].children[0].title, "Work");
        assert_eq!(tree.bookmarks[0].folder_path, "收藏夹栏 / Work");
        assert!(load_tree(&db, second, None)
            .await
            .unwrap()
            .bookmarks
            .is_empty());
    }

    #[tokio::test]
    async fn admin_import_merges_without_duplicates_or_overwriting_saved_bookmarks() {
        let db = test_db().await;
        let first = user(&db).await;
        let second = user(&db).await;
        super::create_node(&db, first, "bookmark", "Saved".into(), Some("https://saved.test/".into()), None).await.unwrap();
        let first_document = parse_xbel(br#"<xbel><folder><title>Work</title><bookmark href="https://example.com"><title>Example</title></bookmark><folder><title>Reading</title><bookmark href="https://reading.test"><title>Article</title></bookmark><bookmark href="javascript:alert(1)"><title>Unsafe</title></bookmark></folder></folder></xbel>"#).unwrap();

        assert_eq!(merge_imported_document(&db, first, &first_document.nodes).await.unwrap(), 4);
        assert_eq!(merge_imported_document(&db, first, &first_document.nodes).await.unwrap(), 0);
        let second_document = parse_xbel(br#"<xbel><folder><title>Work</title><bookmark href="https://example.com"><title>Example</title></bookmark><bookmark href="https://new.test"><title>New</title></bookmark></folder></xbel>"#).unwrap();
        assert_eq!(merge_imported_document(&db, first, &second_document.nodes).await.unwrap(), 1);

        let tree = load_tree(&db, first, None).await.unwrap();
        assert_eq!(tree.bookmarks.len(), 4);
        assert_eq!(tree.folders.len(), 1);
        assert!(tree.bookmarks.iter().any(|bookmark| bookmark.title == "Saved"));
        assert!(tree.bookmarks.iter().any(|bookmark| bookmark.title == "Article" && bookmark.folder_path == "收藏夹栏 / Work / Reading"));
        assert!(tree.bookmarks.iter().all(|bookmark| bookmark.title != "Unsafe"));
        assert!(load_tree(&db, second, None).await.unwrap().bookmarks.is_empty());
    }

    #[tokio::test]
    async fn legacy_import_backfill_copies_only_users_with_empty_libraries() {
        let db = legacy_db().await;
        let first = user(&db).await;
        let second = user(&db).await;
        let folder = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO bookmark_nodes (id, user_id, node_type, title, position)
             VALUES ($1, $2, 'folder', 'Work', 0)",
        )
        .bind(folder)
        .bind(first)
        .execute(&db)
        .await
        .unwrap();
        for (user_id, parent_id, title, url) in [
            (first, Some(folder), "Example", "https://example.com"),
            (first, Some(folder), "Unsafe", "javascript:alert(1)"),
            (second, None, "Other", "https://other.test"),
        ] {
            sqlx::query(
                "INSERT INTO bookmark_nodes (id, user_id, parent_id, node_type, title, url, position)
                 VALUES ($1, $2, $3, 'bookmark', $4, $5, 0)",
            )
            .bind(Uuid::new_v4())
            .bind(user_id)
            .bind(parent_id)
            .bind(title)
            .bind(url)
            .execute(&db)
            .await
            .unwrap();
        }
        sqlx::query(
            "INSERT INTO library_nodes (id, user_id, node_type, title, url, position)
             VALUES ($1, $2, 'bookmark', 'Saved', 'https://saved.test/', 0)",
        )
        .bind(Uuid::new_v4())
        .bind(second)
        .execute(&db)
        .await
        .unwrap();

        sqlx::raw_sql(include_str!("../../../migrations/0014_show_existing_imports_in_library.sql"))
            .execute(&db)
            .await
            .unwrap();
        migrate_roots(&db).await;
        let imported = load_tree(&db, first, None).await.unwrap();
        assert_eq!(imported.folders.len(), 1);
        assert_eq!(imported.bookmarks.len(), 1);
        assert_eq!(imported.bookmarks[0].folder_path, "收藏夹栏 / Work");
        let preserved = load_tree(&db, second, None).await.unwrap();
        assert_eq!(preserved.bookmarks.len(), 1);
        assert_eq!(preserved.bookmarks[0].title, "Saved");
        assert_eq!(merge_imported_document(&db, first, &parse_xbel(br#"<xbel><folder><title>Work</title><bookmark href="https://example.com"><title>Example</title></bookmark></folder></xbel>"#).unwrap().nodes).await.unwrap(), 0);
    }
    #[tokio::test]
    async fn rejects_moving_a_folder_into_its_descendant() {
        let db = test_db().await;
        let id = user(&db).await;
        let root = Uuid::new_v4();
        let child = Uuid::new_v4();
        for (node, parent) in [(root, None), (child, Some(root))] {
            sqlx::query("INSERT INTO library_nodes (id, user_id, parent_id, node_type, title, position) VALUES ($1, $2, $3, 'folder', 'F', 0)").bind(node).bind(id).bind(parent).execute(&db).await.unwrap();
        }
        assert!(folder_move_creates_cycle_db(&db, id, root, child)
            .await
            .unwrap());
    }

    #[tokio::test]
    async fn permanently_deletes_only_a_trash_root_and_its_subtree() {
        let db = test_db().await;
        let first = user(&db).await;
        let second = user(&db).await;
        let root = Uuid::new_v4();
        let child_folder = Uuid::new_v4();
        let child_bookmark = Uuid::new_v4();
        let other_root = Uuid::new_v4();
        for (id, owner, parent, node_type, title, root_id) in [
            (root, first, None, "folder", "Deleted root", Some(root)),
            (
                child_folder,
                first,
                Some(root),
                "folder",
                "Nested folder",
                Some(root),
            ),
            (
                child_bookmark,
                first,
                Some(child_folder),
                "bookmark",
                "Nested bookmark",
                Some(root),
            ),
            (
                other_root,
                second,
                None,
                "folder",
                "Other user",
                Some(other_root),
            ),
        ] {
            sqlx::query(
                "INSERT INTO library_nodes
                 (id, user_id, parent_id, node_type, title, url, position, deleted_at, deleted_root_id)
                 VALUES ($1, $2, $3, $4, $5, $6, 0, CURRENT_TIMESTAMP, $7)",
            )
            .bind(id)
            .bind(owner)
            .bind(parent)
            .bind(node_type)
            .bind(title)
            .bind(if node_type == "bookmark" { Some("https://example.com") } else { None })
            .bind(root_id)
            .execute(&db)
            .await
            .unwrap();
        }

        assert_eq!(
            permanently_delete_trash_root(&db, first, child_folder)
                .await
                .unwrap(),
            0
        );
        assert_eq!(
            permanently_delete_trash_root(&db, first, root)
                .await
                .unwrap(),
            3
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM library_nodes WHERE user_id = $1",)
                .bind(first)
                .fetch_one(&db)
                .await
                .unwrap(),
            0
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM library_nodes WHERE user_id = $1",)
                .bind(second)
                .fetch_one(&db)
                .await
                .unwrap(),
            1
        );
    }

    #[tokio::test]
    async fn empty_trash_is_isolated_per_user() {
        let db = test_db().await;
        let first = user(&db).await;
        let second = user(&db).await;
        for owner in [first, second, first] {
            sqlx::query(
                "INSERT INTO library_nodes
                 (id, user_id, node_type, title, url, position, deleted_at, deleted_root_id)
                 VALUES ($1, $2, 'bookmark', 'Deleted', 'https://example.com', 0, CURRENT_TIMESTAMP, $1)",
            )
            .bind(Uuid::new_v4())
            .bind(owner)
            .execute(&db)
            .await
            .unwrap();
        }
        assert_eq!(empty_trash_for_user(&db, first).await.unwrap(), 2);
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM library_nodes WHERE user_id = $1",)
                .bind(second)
                .fetch_one(&db)
                .await
                .unwrap(),
            1
        );
    }
    #[tokio::test]
    async fn root_migration_reuses_bar_and_preserves_ids_subtrees_order_and_users() {
        let db = legacy_db().await;
        let first = user(&db).await;
        let second = user(&db).await;
        let ids: Vec<Uuid> = (0..8).map(|_| Uuid::new_v4()).collect();
        for (id, owner, parent, kind, title, position) in [
            (ids[0], first, None, "folder", "收藏夹栏", 5),
            (ids[1], first, Some(ids[0]), "bookmark", "Existing", 2),
            (ids[2], first, None, "bookmark", "Loose", 0),
            (ids[3], first, None, "folder", "Work", 1),
            (ids[4], first, Some(ids[3]), "bookmark", "Nested", 0),
            (ids[5], first, None, "folder", "其他收藏夹", 3),
            (ids[6], first, Some(ids[5]), "bookmark", "Other", 0),
            (ids[7], second, None, "bookmark", "Second", 0),
        ] {
            sqlx::query("INSERT INTO library_nodes (id, user_id, parent_id, node_type, title, url, position) VALUES ($1,$2,$3,$4,$5,$6,$7)")
                .bind(id).bind(owner).bind(parent).bind(kind).bind(title).bind((kind == "bookmark").then_some("https://example.test/"))
                .bind(position).execute(&db).await.unwrap();
        }
        migrate_roots(&db).await;
        let tree = load_tree(&db, first, None).await.unwrap();
        assert_eq!(tree.folders.len(), 2);
        assert_eq!(tree.folders[0].id, ids[0]);
        assert_eq!(tree.folders[0].system_root.as_deref(), Some("bookmark_bar"));
        assert_eq!(tree.folders[0].children[0].id, ids[3]);
        assert_eq!(tree.folders[1].id, ids[5]);
        assert_eq!(tree.bookmarks.len(), 4);
        assert_eq!(tree.bookmarks.iter().find(|node| node.id == ids[2]).unwrap().parent_id, Some(ids[0]));
        assert_eq!(tree.bookmarks.iter().find(|node| node.id == ids[4]).unwrap().parent_id, Some(ids[3]));
        let children: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(ids[0]).fetch_all(&db).await.unwrap();
        assert_eq!(children, vec![ids[1], ids[2], ids[3]]);
        let second_tree = load_tree(&db, second, None).await.unwrap();
        assert_eq!(second_tree.bookmarks.len(), 1);
        assert_eq!(second_tree.bookmarks[0].id, ids[7]);
        assert_ne!(second_tree.folders[0].id, ids[0]);
        assert!(second_tree.bookmarks.iter().all(|node| node.parent_id.is_some()));
    }

    #[tokio::test]
    async fn importing_browser_roots_twice_reuses_bar_and_keeps_every_bookmark_inside_a_folder() {
        let db = test_db().await;
        let owner = user(&db).await;
        let document = parse_xbel(r#"<xbel><bookmark href="https://loose.test"><title>Loose</title></bookmark><folder><title>Favorites bar</title><bookmark href="https://bar.test"><title>Bar</title></bookmark><folder><title>Work</title><bookmark href="https://nested.test"><title>Nested</title></bookmark></folder></folder><folder><title>Other bookmarks</title><bookmark href="https://other.test"><title>Other</title></bookmark></folder></xbel>"#.as_bytes()).unwrap();
        import_document(&db, owner, &document.nodes, false).await.unwrap();
        let before = load_tree(&db, owner, None).await.unwrap();
        assert_eq!(merge_imported_document(&db, owner, &document.nodes).await.unwrap(), 0);
        let after = load_tree(&db, owner, None).await.unwrap();
        assert_eq!(after.folders.len(), 2);
        assert_eq!(after.folders[0].id, before.folders[0].id);
        assert_eq!(after.folders[0].children.len(), 1);
        assert_eq!(after.bookmarks.len(), 4);
        assert!(after.bookmarks.iter().all(|node| node.parent_id.is_some()));
        assert!(after.bookmarks.iter().any(|node| node.folder_path == "其他收藏夹"));
    }

    #[tokio::test]
    async fn cross_folder_drop_inserts_before_or_after_target_atomically_and_isolates_users() {
        let db = test_db().await;
        let owner = user(&db).await;
        let other = user(&db).await;
        let folder = super::create_node(&db, owner, "folder", "Work".into(), None, None).await.unwrap();
        let a = super::create_node(&db, owner, "bookmark", "A".into(), Some("https://a.test/".into()), None).await.unwrap();
        let b = super::create_node(&db, owner, "bookmark", "B".into(), Some("https://b.test/".into()), None).await.unwrap();
        let moving = super::create_node(&db, owner, "bookmark", "Moving".into(), Some("https://moving.test/".into()), Some(folder.id)).await.unwrap();
        let payload = super::ReorderBookmarkPayload { id: moving.id, target_id: b.id, placement: super::BookmarkPlacement::After, original_sibling_ids: None };
        assert!(!super::reorder_bookmark_in_db(&db, other, &payload).await.unwrap());
        assert!(super::reorder_bookmark_in_db(&db, owner, &payload).await.unwrap());
        let tree = load_tree(&db, owner, None).await.unwrap();
        assert_eq!(tree.bookmarks.iter().find(|node| node.id == moving.id).unwrap().parent_id, a.parent_id);
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 AND node_type = 'bookmark' ORDER BY position, id").bind(a.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(ids, vec![a.id, b.id, moving.id]);
        let payload = super::ReorderBookmarkPayload { id: b.id, target_id: moving.id, placement: super::BookmarkPlacement::After, original_sibling_ids: None };
        assert!(super::reorder_bookmark_in_db(&db, owner, &payload).await.unwrap());
        let payload = super::ReorderBookmarkPayload { id: a.id, target_id: b.id, placement: super::BookmarkPlacement::Before, original_sibling_ids: None };
        assert!(super::reorder_bookmark_in_db(&db, owner, &payload).await.unwrap());
        // Moving back relative to a bookmark in another folder preserves that folder too.
        let nested = super::create_node(&db, owner, "bookmark", "Nested".into(), Some("https://nested.test/".into()), Some(folder.id)).await.unwrap();
        let payload = super::ReorderBookmarkPayload { id: moving.id, target_id: nested.id, placement: super::BookmarkPlacement::Before, original_sibling_ids: None };
        assert!(super::reorder_bookmark_in_db(&db, owner, &payload).await.unwrap());
        let nested_ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(folder.id).fetch_all(&db).await.unwrap();
        assert_eq!(nested_ids, vec![moving.id, nested.id]);
        assert_eq!(load_tree(&db, owner, None).await.unwrap().bookmarks.len(), 4);
    }

    async fn sibling_ids(db: &sqlx::SqlitePool, owner: Uuid, parent: Option<Uuid>) -> Vec<Uuid> {
        sqlx::query_scalar("SELECT id FROM library_nodes WHERE user_id = $1 AND parent_id IS $2 AND deleted_at IS NULL ORDER BY position, id")
            .bind(owner).bind(parent).fetch_all(db).await.unwrap()
    }

    #[tokio::test]
    async fn complete_node_order_saves_and_undoes_mixed_siblings_without_changing_subtrees() {
        let db = test_db().await;
        let owner = user(&db).await;
        let a = super::create_node(&db, owner, "bookmark", "A".into(), Some("https://a.test".into()), None).await.unwrap();
        let folder = super::create_node(&db, owner, "folder", "Folder".into(), None, None).await.unwrap();
        let b = super::create_node(&db, owner, "bookmark", "B".into(), Some("https://b.test".into()), None).await.unwrap();
        let c = super::create_node(&db, owner, "bookmark", "C".into(), Some("https://c.test".into()), None).await.unwrap();
        let nested = super::create_node(&db, owner, "folder", "Nested".into(), None, Some(folder.id)).await.unwrap();
        let leaf = super::create_node(&db, owner, "bookmark", "Leaf".into(), Some("https://leaf.test".into()), Some(folder.id)).await.unwrap();
        let before: Vec<(Uuid, Option<Uuid>, i32)> = sqlx::query_as("SELECT id, parent_id, position FROM library_nodes WHERE id IN ($1, $2) ORDER BY id")
            .bind(nested.id).bind(leaf.id).fetch_all(&db).await.unwrap();
        let original = vec![a.id, folder.id, b.id, c.id];
        let ordered = vec![folder.id, b.id, c.id, a.id];
        let payload = super::SetNodeOrderPayload { groups: vec![super::NodeOrderGroup {
            parent_id: a.parent_id, node_ids: ordered.clone(), original_node_ids: original.clone(),
        }] };
        assert!(super::set_node_order_in_db(&db, owner, &payload).await.unwrap());
        assert_eq!(sibling_ids(&db, owner, a.parent_id).await, ordered);
        let positions: Vec<i32> = sqlx::query_scalar("SELECT position FROM library_nodes WHERE parent_id IS $1 ORDER BY position")
            .bind(a.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(positions, vec![0, 1, 2, 3]);
        let after: Vec<(Uuid, Option<Uuid>, i32)> = sqlx::query_as("SELECT id, parent_id, position FROM library_nodes WHERE id IN ($1, $2) ORDER BY id")
            .bind(nested.id).bind(leaf.id).fetch_all(&db).await.unwrap();
        assert_eq!(before, after);
        let undo = super::SetNodeOrderPayload { groups: vec![super::NodeOrderGroup {
            parent_id: a.parent_id, node_ids: original.clone(), original_node_ids: ordered,
        }] };
        assert!(super::set_node_order_in_db(&db, owner, &undo).await.unwrap());
        assert_eq!(sibling_ids(&db, owner, a.parent_id).await, original);
    }

    #[tokio::test]
    async fn complete_node_order_rejects_incomplete_stale_duplicate_foreign_and_protected_nodes() {
        let db = test_db().await;
        let owner = user(&db).await;
        let other = user(&db).await;
        let a = super::create_node(&db, owner, "bookmark", "A".into(), Some("https://a.test".into()), None).await.unwrap();
        let folder = super::create_node(&db, owner, "folder", "Folder".into(), None, None).await.unwrap();
        let b = super::create_node(&db, owner, "bookmark", "B".into(), Some("https://b.test".into()), None).await.unwrap();
        let leaf = super::create_node(&db, owner, "bookmark", "Leaf".into(), Some("https://leaf.test".into()), Some(folder.id)).await.unwrap();
        let foreign = super::create_node(&db, other, "bookmark", "Other".into(), Some("https://other.test".into()), None).await.unwrap();
        let original = vec![a.id, folder.id, b.id];
        for (node_ids, original_node_ids) in [
            (vec![b.id, a.id], vec![a.id, b.id]),
            (vec![b.id, folder.id, a.id], vec![folder.id, a.id, b.id]),
            (vec![b.id, b.id, a.id], original.clone()),
            (vec![b.id, foreign.id, a.id], original.clone()),
            (vec![b.id, leaf.id, a.id], original.clone()),
            (vec![b.id, Uuid::new_v4(), a.id], original.clone()),
        ] {
            let payload = super::SetNodeOrderPayload { groups: vec![super::NodeOrderGroup { parent_id: a.parent_id, node_ids, original_node_ids }] };
            assert!(!super::set_node_order_in_db(&db, owner, &payload).await.unwrap());
            assert_eq!(sibling_ids(&db, owner, a.parent_id).await, original);
        }
        let payload = super::SetNodeOrderPayload { groups: vec![super::NodeOrderGroup {
            parent_id: a.parent_id, node_ids: vec![b.id, folder.id, a.id], original_node_ids: original,
        }] };
        assert!(!super::set_node_order_in_db(&db, other, &payload).await.unwrap());
        let mut connection = db.acquire().await.unwrap();
        super::ensure_system_root(&mut connection, owner, "other").await.unwrap();
        drop(connection);
        let roots = sibling_ids(&db, owner, None).await;
        let payload = super::SetNodeOrderPayload { groups: vec![super::NodeOrderGroup {
            parent_id: None, node_ids: roots.iter().rev().copied().collect(), original_node_ids: roots.clone(),
        }] };
        assert!(!super::set_node_order_in_db(&db, owner, &payload).await.unwrap());
        assert_eq!(sibling_ids(&db, owner, None).await, roots);
        assert!(!super::set_node_order_in_db(&db, owner, &super::SetNodeOrderPayload { groups: vec![] }).await.unwrap());
    }

    #[tokio::test]
    async fn complete_node_order_is_atomic_across_directories_and_rejects_duplicate_groups() {
        let db = test_db().await;
        let owner = user(&db).await;
        let a = super::create_node(&db, owner, "bookmark", "A".into(), Some("https://a.test".into()), None).await.unwrap();
        let folder = super::create_node(&db, owner, "folder", "Folder".into(), None, None).await.unwrap();
        let b = super::create_node(&db, owner, "bookmark", "B".into(), Some("https://b.test".into()), None).await.unwrap();
        let nested = super::create_node(&db, owner, "folder", "Nested".into(), None, Some(folder.id)).await.unwrap();
        let leaf = super::create_node(&db, owner, "bookmark", "Leaf".into(), Some("https://leaf.test".into()), Some(folder.id)).await.unwrap();
        let make_payload = || super::SetNodeOrderPayload { groups: vec![
            super::NodeOrderGroup { parent_id: a.parent_id, node_ids: vec![folder.id, b.id, a.id], original_node_ids: vec![a.id, folder.id, b.id] },
            super::NodeOrderGroup { parent_id: Some(folder.id), node_ids: vec![leaf.id, nested.id], original_node_ids: vec![nested.id, leaf.id] },
        ] };
        let mut stale = make_payload();
        stale.groups[1].original_node_ids.reverse();
        assert!(!super::set_node_order_in_db(&db, owner, &stale).await.unwrap());
        assert_eq!(sibling_ids(&db, owner, a.parent_id).await, vec![a.id, folder.id, b.id]);
        let mut duplicate = make_payload();
        duplicate.groups[1] = super::NodeOrderGroup { parent_id: a.parent_id, node_ids: vec![a.id, b.id, folder.id], original_node_ids: vec![folder.id, b.id, a.id] };
        assert!(!super::set_node_order_in_db(&db, owner, &duplicate).await.unwrap());
        assert_eq!(sibling_ids(&db, owner, a.parent_id).await, vec![a.id, folder.id, b.id]);
        assert!(super::set_node_order_in_db(&db, owner, &make_payload()).await.unwrap());
        assert_eq!(sibling_ids(&db, owner, a.parent_id).await, vec![folder.id, b.id, a.id]);
        assert_eq!(sibling_ids(&db, owner, Some(folder.id)).await, vec![leaf.id, nested.id]);
    }

    #[tokio::test]
    async fn node_reorder_inserts_folders_and_keeps_their_entire_subtree() {
        let db = test_db().await;
        let owner = user(&db).await;
        let first = super::create_node(&db, owner, "folder", "First".into(), None, None).await.unwrap();
        let middle = super::create_node(&db, owner, "bookmark", "Middle".into(), Some("https://middle.test/".into()), None).await.unwrap();
        let second = super::create_node(&db, owner, "folder", "Second".into(), None, None).await.unwrap();
        let tail = super::create_node(&db, owner, "bookmark", "Tail".into(), Some("https://tail.test/".into()), None).await.unwrap();
        let child = super::create_node(&db, owner, "folder", "Child".into(), None, Some(first.id)).await.unwrap();
        let leaf = super::create_node(&db, owner, "bookmark", "Leaf".into(), Some("https://leaf.test/".into()), Some(child.id)).await.unwrap();
        let before: Vec<(Uuid, Option<Uuid>, i32)> = sqlx::query_as("SELECT id, parent_id, position FROM library_nodes WHERE id IN ($1, $2) ORDER BY id")
            .bind(child.id).bind(leaf.id).fetch_all(&db).await.unwrap();
        let payload = super::ReorderNodePayload { id: first.id, target_id: tail.id, placement: super::BookmarkPlacement::After, original_sibling_ids: vec![first.id, middle.id, second.id, tail.id] };
        assert!(super::reorder_node_in_db(&db, owner, &payload).await.unwrap());
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(first.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(ids, vec![middle.id, second.id, tail.id, first.id]);
        let payload = super::ReorderNodePayload { id: first.id, target_id: second.id, placement: super::BookmarkPlacement::Before, original_sibling_ids: ids };
        assert!(super::reorder_node_in_db(&db, owner, &payload).await.unwrap());
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(first.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(ids, vec![middle.id, first.id, second.id, tail.id]);
        let payload = super::ReorderNodePayload { id: tail.id, target_id: first.id, placement: super::BookmarkPlacement::Before, original_sibling_ids: ids };
        assert!(super::reorder_node_in_db(&db, owner, &payload).await.unwrap());
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(first.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(ids, vec![middle.id, tail.id, first.id, second.id]);
        let after: Vec<(Uuid, Option<Uuid>, i32)> = sqlx::query_as("SELECT id, parent_id, position FROM library_nodes WHERE id IN ($1, $2) ORDER BY id")
            .bind(child.id).bind(leaf.id).fetch_all(&db).await.unwrap();
        assert_eq!(after, before);
    }

    #[tokio::test]
    async fn node_reorder_rejects_stale_foreign_cross_parent_and_system_root_drops() {
        let db = test_db().await;
        let owner = user(&db).await;
        let other = user(&db).await;
        let folder = super::create_node(&db, owner, "folder", "Folder".into(), None, None).await.unwrap();
        let bookmark = super::create_node(&db, owner, "bookmark", "Bookmark".into(), Some("https://bookmark.test/".into()), None).await.unwrap();
        let child = super::create_node(&db, owner, "folder", "Child".into(), None, Some(folder.id)).await.unwrap();
        let original = vec![folder.id, bookmark.id];
        let mut payload = super::ReorderNodePayload { id: folder.id, target_id: bookmark.id, placement: super::BookmarkPlacement::After, original_sibling_ids: original.clone() };
        assert!(!super::reorder_node_in_db(&db, other, &payload).await.unwrap());
        payload.original_sibling_ids.reverse();
        assert!(!super::reorder_node_in_db(&db, owner, &payload).await.unwrap());
        payload.original_sibling_ids = original.clone();
        payload.target_id = child.id;
        assert!(!super::reorder_node_in_db(&db, owner, &payload).await.unwrap());
        payload.target_id = folder.id;
        assert!(!super::reorder_node_in_db(&db, owner, &payload).await.unwrap());
        payload.target_id = Uuid::new_v4();
        assert!(!super::reorder_node_in_db(&db, owner, &payload).await.unwrap());
        payload.id = folder.parent_id.unwrap();
        payload.target_id = bookmark.id;
        assert!(!super::reorder_node_in_db(&db, owner, &payload).await.unwrap());
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(folder.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(ids, original);
        assert!(serde_json::from_value::<super::ReorderNodePayload>(serde_json::json!({ "id": folder.id, "targetId": bookmark.id, "placement": "after" })).is_err());
    }

    #[tokio::test]
    async fn unguarded_reorder_retains_the_existing_client_contract() {
        let db = test_db().await;
        let owner = user(&db).await;
        let a = super::create_node(&db, owner, "bookmark", "A".into(), Some("https://a.test/".into()), None).await.unwrap();
        let folder = super::create_node(&db, owner, "folder", "Folder".into(), None, None).await.unwrap();
        let b = super::create_node(&db, owner, "bookmark", "B".into(), Some("https://b.test/".into()), None).await.unwrap();
        let payload: super::ReorderBookmarkPayload = serde_json::from_value(serde_json::json!({ "id": a.id, "targetId": b.id, "placement": "after" })).unwrap();
        assert!(super::reorder_bookmark_in_db(&db, owner, &payload).await.unwrap());
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(a.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(ids, vec![b.id, folder.id, a.id]);
    }

    #[tokio::test]
    async fn same_folder_drop_inserts_across_folders_and_rejects_stale_orders() {
        let db = test_db().await;
        let owner = user(&db).await;
        let a = super::create_node(&db, owner, "bookmark", "A".into(), Some("https://a.test/".into()), None).await.unwrap();
        let folder = super::create_node(&db, owner, "folder", "Folder".into(), None, None).await.unwrap();
        let b = super::create_node(&db, owner, "bookmark", "B".into(), Some("https://b.test/".into()), None).await.unwrap();
        let c = super::create_node(&db, owner, "bookmark", "C".into(), Some("https://c.test/".into()), None).await.unwrap();
        let original = vec![a.id, folder.id, b.id, c.id];
        let payload = super::ReorderBookmarkPayload { id: a.id, target_id: c.id, placement: super::BookmarkPlacement::After, original_sibling_ids: Some(original.clone()) };
        assert!(super::reorder_bookmark_in_db(&db, owner, &payload).await.unwrap());
        let current: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(a.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(current, vec![folder.id, b.id, c.id, a.id]);

        let mut payload = super::ReorderBookmarkPayload { id: a.id, target_id: b.id, placement: super::BookmarkPlacement::Before, original_sibling_ids: Some(original) };
        assert!(!super::reorder_bookmark_in_db(&db, owner, &payload).await.unwrap());
        let unchanged: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(a.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(unchanged, current);

        payload.original_sibling_ids = Some(current);
        assert!(super::reorder_bookmark_in_db(&db, owner, &payload).await.unwrap());
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM library_nodes WHERE parent_id = $1 ORDER BY position, id").bind(a.parent_id).fetch_all(&db).await.unwrap();
        assert_eq!(ids, vec![folder.id, a.id, b.id, c.id]);

        let nested = super::create_node(&db, owner, "bookmark", "Nested".into(), Some("https://nested.test/".into()), Some(folder.id)).await.unwrap();
        let payload = super::ReorderBookmarkPayload { id: nested.id, target_id: b.id, placement: super::BookmarkPlacement::After, original_sibling_ids: Some(ids.clone()) };
        assert!(!super::reorder_bookmark_in_db(&db, owner, &payload).await.unwrap());
        assert_eq!(load_tree(&db, owner, None).await.unwrap().bookmarks.iter().find(|node| node.id == nested.id).unwrap().parent_id, Some(folder.id));
    }

}
