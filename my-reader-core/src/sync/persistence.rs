use std::{
    collections::{BTreeMap, BTreeSet},
    time::Duration,
};

pub(crate) mod async_io;
mod identity;
mod remote;

pub use identity::{LibraryUuid, ReplicaId};

use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use super::{
    document::{library_sidecar_snapshot_heads, CatalogBookValue, LIBRARY_SIDECAR_SCHEMA_VERSION},
    document_engine::{
        execute_document_command, execute_document_command_projected,
        execute_loaded_document_command, execute_loaded_document_mutation, DocumentCommand,
        DocumentCommandRequest, DocumentCommandResult, ProjectionDomain, ProjectionMode,
    },
    storage::{incremental_key, StorageKey},
    SyncError,
};

const PROJECTION_VERSION: i64 = 5;
const SIDECAR_PROTOCOL: &str = "library-sidecar-automerge-repo";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseIdentity {
    pub library_uuid: LibraryUuid,
    pub replica_id: ReplicaId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncScheduleState {
    pub last_successful_pull_at: Option<i64>,
    pub next_retry_at: Option<i64>,
    pub transient_failure_count: u32,
    pub suspended_reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncDatabaseCommand {
    pub command: DocumentCommand,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncOutboxEntry {
    pub storage_key: StorageKey,
    pub bytes: Vec<u8>,
    pub sha256: String,
    pub change_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublishableDatabaseSnapshot {
    pub snapshot_bytes: Vec<u8>,
    pub heads: Vec<String>,
    pub pending: Vec<SyncOutboxEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncRemoteObject {
    pub storage_key: StorageKey,
    pub bytes: Vec<u8>,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteStorageRepair {
    pub change_hashes: String,
    pub object_paths: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApplyRemoteDatabaseResult {
    pub reading_positions: Vec<crate::models::SyncedReadingPosition>,
    pub document: DocumentCommandResult,
    pub applied_objects: usize,
    pub remote_storage_repair: Option<RemoteStorageRepair>,
}

#[derive(Debug)]
struct PersistedState {
    snapshot_bytes: Vec<u8>,
    heads: Vec<String>,
    migration: Option<DocumentCommandResult>,
    loaded: Option<automerge::AutoCommit>,
}

fn sync_error(message: impl Into<String>) -> SyncError {
    SyncError::Sync(message.into())
}

fn database_error(error: rusqlite::Error) -> SyncError {
    sync_error(format!("SQLite sync store failed: {error}"))
}

struct LeasedConnection {
    connection: Connection,
    _lease: tokio::sync::OwnedRwLockReadGuard<bool>,
}

impl std::ops::Deref for LeasedConnection {
    type Target = Connection;

    fn deref(&self) -> &Connection {
        &self.connection
    }
}

impl std::ops::DerefMut for LeasedConnection {
    fn deref_mut(&mut self) -> &mut Connection {
        &mut self.connection
    }
}

fn open_connection(database_path: &str) -> Result<LeasedConnection, SyncError> {
    let lease = crate::database::database_lease(std::path::Path::new(database_path))
        .map_err(|error| sync_error(error.to_string()))?;
    let connection = Connection::open(database_path).map_err(database_error)?;
    connection
        .busy_timeout(Duration::from_secs(5))
        .map_err(database_error)?;
    Ok(LeasedConnection {
        connection,
        _lease: lease,
    })
}

fn new_id() -> String {
    Uuid::new_v4().as_simple().to_string()
}

fn validated_database_identity(
    protocol: String,
    library_uuid: String,
    replica_id: String,
) -> Result<DatabaseIdentity, SyncError> {
    if protocol != SIDECAR_PROTOCOL {
        return Err(sync_error("Local sidecar protocol is unsupported"));
    }
    Ok(DatabaseIdentity {
        library_uuid: library_uuid.parse()?,
        replica_id: replica_id.parse()?,
    })
}

pub fn ensure_database_identity(
    database_path: &str,
    library_uuid: &str,
) -> Result<DatabaseIdentity, SyncError> {
    let library_uuid: LibraryUuid = library_uuid.parse()?;
    let mut connection = open_connection(database_path)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(database_error)?;
    let existing = transaction
        .query_row(
            "SELECT protocol, library_uuid, replica_id
             FROM sync_local_meta
             LIMIT 1",
            [],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )
        .optional()
        .map_err(database_error)?;
    let identity = if let Some((protocol, existing_library_uuid, replica_id)) = existing {
        let existing = validated_database_identity(protocol, existing_library_uuid, replica_id)?;
        if existing.library_uuid != library_uuid {
            return Err(sync_error(
                "Local sidecar identity does not match this library",
            ));
        }
        existing
    } else {
        let replica_id = ReplicaId::generate();
        transaction
            .execute(
                "INSERT INTO sync_local_meta
                 (id, protocol, library_uuid, replica_id)
                 VALUES (?1, ?2, ?3, ?4)",
                params![
                    new_id(),
                    SIDECAR_PROTOCOL,
                    library_uuid.as_str(),
                    replica_id.as_str()
                ],
            )
            .map_err(database_error)?;
        DatabaseIdentity {
            library_uuid,
            replica_id,
        }
    };
    transaction.commit().map_err(database_error)?;
    Ok(identity)
}

pub fn read_schedule_state(database_path: &str) -> Result<Option<SyncScheduleState>, SyncError> {
    let connection = open_connection(database_path)?;
    connection
        .query_row(
            "SELECT last_successful_pull_at, next_retry_at,
                    transient_failure_count, suspended_reason
             FROM sync_schedule_state
             WHERE id = 'local'",
            [],
            |row| {
                let transient_failure_count = row.get::<_, i64>(2)?;
                Ok(SyncScheduleState {
                    last_successful_pull_at: row.get(0)?,
                    next_retry_at: row.get(1)?,
                    transient_failure_count: u32::try_from(transient_failure_count).map_err(
                        |error| {
                            rusqlite::Error::FromSqlConversionFailure(
                                2,
                                rusqlite::types::Type::Integer,
                                Box::new(error),
                            )
                        },
                    )?,
                    suspended_reason: row.get(3)?,
                })
            },
        )
        .optional()
        .map_err(database_error)
}

fn write_schedule_state_in_transaction(
    transaction: &Transaction<'_>,
    state: &SyncScheduleState,
) -> Result<(), SyncError> {
    transaction
        .execute(
            "INSERT INTO sync_schedule_state
             (id, last_successful_pull_at, next_retry_at,
              transient_failure_count, suspended_reason)
             VALUES ('local', ?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET
               last_successful_pull_at = excluded.last_successful_pull_at,
               next_retry_at = excluded.next_retry_at,
               transient_failure_count = excluded.transient_failure_count,
               suspended_reason = excluded.suspended_reason",
            params![
                state.last_successful_pull_at,
                state.next_retry_at,
                i64::from(state.transient_failure_count),
                state.suspended_reason,
            ],
        )
        .map(|_| ())
        .map_err(database_error)
}

pub fn write_schedule_state(
    database_path: &str,
    state: &SyncScheduleState,
) -> Result<(), SyncError> {
    let mut connection = open_connection(database_path)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(database_error)?;
    write_schedule_state_in_transaction(&transaction, state)?;
    transaction.commit().map_err(database_error)
}

pub fn mark_schedule_succeeded(
    database_path: &str,
    completed_pull_at: Option<i64>,
) -> Result<(), SyncError> {
    let mut connection = open_connection(database_path)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(database_error)?;
    let previous_pull_at = transaction
        .query_row(
            "SELECT last_successful_pull_at
             FROM sync_schedule_state
             WHERE id = 'local'",
            [],
            |row| row.get::<_, Option<i64>>(0),
        )
        .optional()
        .map_err(database_error)?
        .flatten();
    let last_successful_pull_at = completed_pull_at.or(previous_pull_at);
    write_schedule_state_in_transaction(
        &transaction,
        &SyncScheduleState {
            last_successful_pull_at,
            next_retry_at: None,
            transient_failure_count: 0,
            suspended_reason: None,
        },
    )?;
    transaction.commit().map_err(database_error)
}

fn sha256_hex(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn encode_storage_key(key: &[String]) -> Result<String, SyncError> {
    serde_json::to_string(key)
        .map_err(|error| sync_error(format!("Failed to encode Automerge storage key: {error}")))
}

fn decode_storage_key(value: &str) -> Result<StorageKey, SyncError> {
    serde_json::from_str(value)
        .map_err(|error| sync_error(format!("Stored Automerge storage key is invalid: {error}")))
}

fn request(
    identity: &DatabaseIdentity,
    base_heads: Vec<String>,
    command: DocumentCommand,
) -> DocumentCommandRequest {
    DocumentCommandRequest {
        replica_id: identity.replica_id.to_string(),
        expected_library_uuid: Some(identity.library_uuid.to_string()),
        base_heads,
        command,
    }
}

fn read_state(
    transaction: &Transaction<'_>,
    identity: &DatabaseIdentity,
) -> Result<Option<PersistedState>, SyncError> {
    let row = transaction
        .query_row(
            "SELECT schema_version, snapshot_bytes, heads_json
             FROM sync_automerge_state
             WHERE id = 'local'",
            [],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, Vec<u8>>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )
        .optional()
        .map_err(database_error)?;
    decode_state(row, identity)
}

fn decode_state(
    row: Option<(i64, Vec<u8>, String)>,
    identity: &DatabaseIdentity,
) -> Result<Option<PersistedState>, SyncError> {
    let Some((schema_version, snapshot_bytes, heads_json)) = row else {
        return Ok(None);
    };
    if !(1..=LIBRARY_SIDECAR_SCHEMA_VERSION as i64).contains(&schema_version) {
        return Err(sync_error(format!(
            "Unsupported persisted Automerge schema {schema_version}"
        )));
    }
    let heads = serde_json::from_str::<Vec<String>>(&heads_json)
        .map_err(|error| sync_error(format!("Persisted Automerge heads are invalid: {error}")))?;
    if schema_version == LIBRARY_SIDECAR_SCHEMA_VERSION as i64 {
        use super::document::{
            library_sidecar_heads, load_library_sidecar_document_bytes, validate_library_identity,
        };
        let mut document =
            load_library_sidecar_document_bytes(&snapshot_bytes, identity.replica_id.as_str())?;
        validate_library_identity(&document, identity.library_uuid.as_str())?;
        if library_sidecar_heads(&mut document) != heads {
            return Err(sync_error(
                "Persisted Automerge heads do not match its snapshot",
            ));
        }
        return Ok(Some(PersistedState {
            snapshot_bytes,
            heads,
            migration: None,
            loaded: Some(document),
        }));
    }
    if library_sidecar_snapshot_heads(&snapshot_bytes)? != heads {
        return Err(sync_error(
            "Persisted Automerge heads do not match its snapshot",
        ));
    }
    let inspected = execute_document_command_projected(
        Some(&snapshot_bytes),
        request(identity, heads.clone(), DocumentCommand::Inspect),
        None,
        ProjectionMode::Full,
    )?;
    let migration = Some(inspected.clone());
    Ok(Some(PersistedState {
        snapshot_bytes: inspected.snapshot_bytes,
        heads: inspected.heads,
        migration,
        loaded: None,
    }))
}

fn take_document(
    state: &mut PersistedState,
    identity: &DatabaseIdentity,
) -> Result<automerge::AutoCommit, SyncError> {
    match state.loaded.take() {
        Some(document) => Ok(document),
        None => super::document::load_library_sidecar_document_bytes(
            &state.snapshot_bytes,
            identity.replica_id.as_str(),
        ),
    }
}

fn write_state(
    transaction: &Transaction<'_>,
    result: &DocumentCommandResult,
    now_ms: i64,
) -> Result<String, SyncError> {
    let heads_json = serde_json::to_string(&result.heads)
        .map_err(|error| sync_error(format!("Failed to encode Automerge heads: {error}")))?;
    transaction
        .execute(
            "INSERT INTO sync_automerge_state
             (id, schema_version, snapshot_bytes, heads_json, updated_at)
             VALUES ('local', ?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET
               schema_version = excluded.schema_version,
               snapshot_bytes = excluded.snapshot_bytes,
               heads_json = excluded.heads_json,
               updated_at = excluded.updated_at",
            params![
                result.schema_version as i64,
                result.snapshot_bytes,
                heads_json,
                now_ms
            ],
        )
        .map_err(database_error)?;
    Ok(heads_json)
}

fn insert_outbox(
    transaction: &Transaction<'_>,
    document_id: &LibraryUuid,
    result: &DocumentCommandResult,
) -> Result<(), SyncError> {
    if result.changes.is_empty() || result.incremental_bytes.is_empty() {
        return Ok(());
    }
    let sha256 = sha256_hex(&result.incremental_bytes);
    let storage_key = incremental_key(document_id.as_str(), &sha256);
    let storage_key_json = encode_storage_key(&storage_key)?;
    let existing = transaction
        .query_row(
            "SELECT sha256 FROM sync_automerge_outbox WHERE storage_key_json = ?1",
            [&storage_key_json],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(database_error)?;
    if let Some(existing_sha256) = existing {
        if existing_sha256 != sha256 {
            return Err(sync_error("Automerge outbox storage key collision"));
        }
        return Ok(());
    }
    let change_count = i64::try_from(result.changes.len())
        .map_err(|_| sync_error("Automerge outbox change count exceeds SQLite INTEGER range"))?;
    transaction
        .execute(
            "INSERT INTO sync_automerge_outbox
             (id, storage_key_json, bytes, sha256, change_count)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                new_id(),
                storage_key_json,
                result.incremental_bytes,
                sha256,
                change_count
            ],
        )
        .map_err(database_error)?;
    Ok(())
}

fn project_document(
    transaction: &Transaction<'_>,
    result: &DocumentCommandResult,
) -> Result<(), SyncError> {
    let projection = &result.projection;
    let library_uuid = result
        .library_uuid
        .as_deref()
        .ok_or_else(|| sync_error("Cannot project a document without a library identity"))?;
    if result.projection_scope.includes(ProjectionDomain::Catalog) {
        project_catalog(transaction, library_uuid, &projection.catalog_books)?;
    }
    for position in &projection.reading_positions {
        transaction
            .execute(
                "DELETE FROM reading_position_candidates WHERE book_id = ?1 AND format = ?2",
                params![position.book_id, position.value.format],
            )
            .map_err(database_error)?;
        let conflict_count = i64::try_from(position.conflict_count)
            .map_err(|_| sync_error("Too many reading position conflicts"))?;
        transaction
            .execute(
                "INSERT INTO reading_progress
                 (id, book_id, format, locator_json, display_progression, updated_at,
                  sync_conflict_count)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(book_id, format) DO UPDATE SET
                   locator_json = excluded.locator_json,
                   display_progression = excluded.display_progression,
                   updated_at = excluded.updated_at,
                   sync_conflict_count = excluded.sync_conflict_count",
                params![
                    new_id(),
                    position.book_id,
                    position.value.format,
                    position.value.locator_json,
                    position
                        .value
                        .display_progression_ppm
                        .map(|value| f64::from(value) / 1_000_000.0),
                    position.value.recorded_at,
                    conflict_count
                ],
            )
            .map_err(database_error)?;
    }
    for candidate in &projection.reading_position_candidates {
        transaction.execute(
            "INSERT INTO reading_position_candidates (book_id, format, operation_id, locator_json, display_progression, recorded_at, replica_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![candidate.book_id, candidate.format, candidate.operation_id, candidate.value.locator_json,
                candidate.value.display_progression_ppm.map(|v| f64::from(v) / 1_000_000.0), candidate.value.recorded_at, candidate.value.replica_id],
        ).map_err(database_error)?;
    }
    for favorite in &projection.favorites {
        transaction
            .execute(
                "INSERT INTO favorite_books
                 (id, book_id, added_at, is_favorite)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(book_id) DO UPDATE SET
                   added_at = excluded.added_at,
                   is_favorite = excluded.is_favorite",
                params![
                    new_id(),
                    favorite.book_id,
                    favorite
                        .value
                        .added_at
                        .unwrap_or(favorite.value.recorded_at),
                    favorite.value.is_favorite
                ],
            )
            .map_err(database_error)?;
    }
    for bookmark in &projection.bookmarks {
        transaction
            .execute(
                "INSERT INTO bookmarks
                 (id, book_id, format, locator_key, locator_json,
                  created_at, updated_at, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(book_id, format, locator_key) DO UPDATE SET
                   id = excluded.id,
                   locator_json = excluded.locator_json,
                   created_at = excluded.created_at,
                   updated_at = excluded.updated_at,
                   deleted_at = excluded.deleted_at",
                params![
                    bookmark.id,
                    bookmark.book_id,
                    bookmark.format,
                    bookmark.locator_key,
                    bookmark.locator_json,
                    bookmark.created_at,
                    bookmark.recorded_at,
                    bookmark.deleted_at
                ],
            )
            .map_err(database_error)?;
    }
    for annotation in &projection.annotations {
        transaction
            .execute(
                "INSERT INTO annotations
                 (id, book_id, format, kind, locator_json, color, note,
                  created_at, updated_at, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT(id) DO UPDATE SET
                   book_id = excluded.book_id,
                   format = excluded.format,
                   kind = excluded.kind,
                   locator_json = excluded.locator_json,
                   color = excluded.color,
                   note = excluded.note,
                   created_at = excluded.created_at,
                   updated_at = excluded.updated_at,
                   deleted_at = excluded.deleted_at",
                params![
                    annotation.id,
                    annotation.book_id,
                    annotation.format,
                    annotation.kind,
                    annotation.locator_json,
                    annotation.color,
                    annotation.note,
                    annotation.created_at,
                    annotation.updated_at,
                    annotation.deleted_at
                ],
            )
            .map_err(database_error)?;
    }
    for session in &projection.reading_sessions {
        transaction
            .execute(
                "INSERT INTO reading_sessions
                 (id, book_id, format, local_day, started_at, duration_seconds, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(id) DO UPDATE SET
                   book_id = excluded.book_id,
                   format = excluded.format,
                   local_day = excluded.local_day,
                   started_at = excluded.started_at,
                   duration_seconds = excluded.duration_seconds,
                   updated_at = excluded.updated_at",
                params![
                    session.id,
                    session.book_id,
                    session.format,
                    session.local_day,
                    session.started_at,
                    session.duration_seconds,
                    session.updated_at
                ],
            )
            .map_err(database_error)?;
    }
    for completion in &projection.reading_completions {
        transaction
            .execute(
                "INSERT INTO reading_completions
                 (id, book_id, format, local_day, completed_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(book_id) DO UPDATE SET
                   id = excluded.id,
                   format = excluded.format,
                   local_day = excluded.local_day,
                   completed_at = excluded.completed_at,
                   updated_at = excluded.updated_at",
                params![
                    completion.id,
                    completion.book_id,
                    completion.format,
                    completion.local_day,
                    completion.completed_at,
                    completion.updated_at
                ],
            )
            .map_err(database_error)?;
    }
    Ok(())
}

fn project_catalog(
    transaction: &Transaction<'_>,
    library_uuid: &str,
    books: &[CatalogBookValue],
) -> Result<(), SyncError> {
    transaction
        .execute_batch(
            "DELETE FROM books_authors_link;
             DELETE FROM books_tags_link;
             DELETE FROM books_series_link;
             DELETE FROM books_publishers_link;
             DELETE FROM books_languages_link;
             DELETE FROM books_ratings_link;
             DELETE FROM comments;
             DELETE FROM identifiers;
             DELETE FROM data;
             DELETE FROM authors;
             DELETE FROM tags;
             DELETE FROM series;
             DELETE FROM publishers;
             DELETE FROM languages;
             DELETE FROM ratings;
             DELETE FROM books;
             DELETE FROM library_id;",
        )
        .map_err(database_error)?;
    transaction
        .execute(
            "INSERT INTO library_id (id, uuid) VALUES (1, ?1)",
            [library_uuid],
        )
        .map_err(database_error)?;

    let mut author_ids = BTreeMap::<String, i64>::new();
    let mut next_author_id = 1_i64;
    let mut next_author_link_id = 1_i64;
    let mut tag_ids = BTreeMap::<String, i64>::new();
    let mut next_tag_id = 1_i64;
    let mut next_tag_link_id = 1_i64;
    let mut series_ids = BTreeMap::<String, i64>::new();
    let mut next_series_id = 1_i64;
    let mut next_series_link_id = 1_i64;
    let mut publisher_ids = BTreeMap::<String, i64>::new();
    let mut next_publisher_id = 1_i64;
    let mut next_publisher_link_id = 1_i64;
    let mut language_ids = BTreeMap::<String, i64>::new();
    let mut next_language_id = 1_i64;
    let mut next_language_link_id = 1_i64;
    let mut next_comment_id = 1_i64;
    let mut next_data_id = 1_i64;
    for book in books.iter().filter(|book| !book.deleted) {
        let author_sort = book.authors.join(" & ");
        let parsed_series_index = book
            .series_index
            .as_deref()
            .and_then(|raw| raw.parse::<f64>().ok())
            .filter(|v| v.is_finite())
            .or_else(|| book.series.as_ref().map(|_| 1.0));
        transaction
            .execute(
                "INSERT INTO books
                 (id, title, sort, timestamp, pubdate, series_index, author_sort,
                  isbn, lccn, path, flags, uuid, has_cover, last_modified)
                 VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6,
                         NULL, NULL, ?7, 1, ?8, ?9, ?10)",
                params![
                    book.book_id,
                    book.title,
                    book.title,
                    book.timestamp,
                    parsed_series_index,
                    author_sort,
                    book.path,
                    book.uuid,
                    book.has_cover,
                    book.last_modified
                ],
            )
            .map_err(database_error)?;

        let mut linked_author_ids = BTreeSet::new();
        for author in &book.authors {
            let author_id = match author_ids.get(author) {
                Some(id) => *id,
                None => {
                    let id = next_author_id;
                    next_author_id += 1;
                    transaction
                        .execute(
                            "INSERT INTO authors (id, name, sort, link)
                             VALUES (?1, ?2, ?2, NULL)",
                            params![id, author],
                        )
                        .map_err(database_error)?;
                    author_ids.insert(author.clone(), id);
                    id
                }
            };
            if !linked_author_ids.insert(author_id) {
                continue;
            }
            transaction
                .execute(
                    "INSERT INTO books_authors_link (id, book, author)
                     VALUES (?1, ?2, ?3)",
                    params![next_author_link_id, book.book_id, author_id],
                )
                .map_err(database_error)?;
            next_author_link_id += 1;
        }

        if let Some(comment) = book
            .comment
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            transaction
                .execute(
                    "INSERT INTO comments (id, book, text) VALUES (?1, ?2, ?3)",
                    params![next_comment_id, book.book_id, comment],
                )
                .map_err(database_error)?;
            next_comment_id += 1;
        }

        let mut linked_tag_ids = BTreeSet::new();
        for tag in book.tags.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
            let tag_id = match tag_ids.get(tag) {
                Some(id) => *id,
                None => {
                    let id = next_tag_id;
                    next_tag_id += 1;
                    transaction
                        .execute(
                            "INSERT INTO tags (id, name, link) VALUES (?1, ?2, NULL)",
                            params![id, tag],
                        )
                        .map_err(database_error)?;
                    tag_ids.insert(tag.to_owned(), id);
                    id
                }
            };
            if !linked_tag_ids.insert(tag_id) {
                continue;
            }
            transaction
                .execute(
                    "INSERT INTO books_tags_link (id, book, tag) VALUES (?1, ?2, ?3)",
                    params![next_tag_link_id, book.book_id, tag_id],
                )
                .map_err(database_error)?;
            next_tag_link_id += 1;
        }

        if let Some(series) = book
            .series
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let series_id = match series_ids.get(series) {
                Some(id) => *id,
                None => {
                    let id = next_series_id;
                    next_series_id += 1;
                    transaction
                        .execute(
                            "INSERT INTO series (id, name, sort, link) VALUES (?1, ?2, ?2, NULL)",
                            params![id, series],
                        )
                        .map_err(database_error)?;
                    series_ids.insert(series.to_owned(), id);
                    id
                }
            };
            transaction
                .execute(
                    "INSERT INTO books_series_link (id, book, series) VALUES (?1, ?2, ?3)",
                    params![next_series_link_id, book.book_id, series_id],
                )
                .map_err(database_error)?;
            next_series_link_id += 1;
        }

        if let Some(publisher) = book
            .publisher
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let publisher_id = match publisher_ids.get(publisher) {
                Some(id) => *id,
                None => {
                    let id = next_publisher_id;
                    next_publisher_id += 1;
                    transaction
                        .execute(
                            "INSERT INTO publishers (id, name, sort, link) VALUES (?1, ?2, ?2, NULL)",
                            params![id, publisher],
                        )
                        .map_err(database_error)?;
                    publisher_ids.insert(publisher.to_owned(), id);
                    id
                }
            };
            transaction
                .execute(
                    "INSERT INTO books_publishers_link (id, book, publisher) VALUES (?1, ?2, ?3)",
                    params![next_publisher_link_id, book.book_id, publisher_id],
                )
                .map_err(database_error)?;
            next_publisher_link_id += 1;
        }

        let mut linked_language_ids = BTreeSet::new();
        for (order, lang) in book
            .languages
            .iter()
            .map(|l| l.trim())
            .filter(|l| !l.is_empty())
            .enumerate()
        {
            let lang_id = match language_ids.get(lang) {
                Some(id) => *id,
                None => {
                    let id = next_language_id;
                    next_language_id += 1;
                    transaction
                        .execute(
                            "INSERT INTO languages (id, lang_code, link) VALUES (?1, ?2, NULL)",
                            params![id, lang],
                        )
                        .map_err(database_error)?;
                    language_ids.insert(lang.to_owned(), id);
                    id
                }
            };
            if !linked_language_ids.insert(lang_id) {
                continue;
            }
            transaction
                .execute(
                    "INSERT INTO books_languages_link (id, book, lang_code, item_order)
                     VALUES (?1, ?2, ?3, ?4)",
                    params![next_language_link_id, book.book_id, lang_id, order as i64],
                )
                .map_err(database_error)?;
            next_language_link_id += 1;
        }

        transaction
            .execute(
                "INSERT INTO data (id, book, format, uncompressed_size, name)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    next_data_id,
                    book.book_id,
                    book.format,
                    book.size,
                    book.name
                ],
            )
            .map_err(database_error)?;
        next_data_id += 1;
    }
    Ok(())
}

fn write_projection_meta(
    transaction: &Transaction<'_>,
    heads_json: &str,
    rebuilt_at: Option<i64>,
) -> Result<(), SyncError> {
    transaction
        .execute(
            "INSERT INTO sync_automerge_projection_meta
             (id, projection_version, heads_json, rebuilt_at)
             VALUES ('local', ?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET
               projection_version = excluded.projection_version,
               heads_json = excluded.heads_json,
               rebuilt_at = excluded.rebuilt_at",
            params![PROJECTION_VERSION, heads_json, rebuilt_at],
        )
        .map_err(database_error)?;
    Ok(())
}

fn projection_is_current(
    transaction: &Transaction<'_>,
    heads: &[String],
) -> Result<bool, SyncError> {
    let current = transaction
        .query_row(
            "SELECT projection_version, heads_json
             FROM sync_automerge_projection_meta
             WHERE id = 'local'",
            [],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(database_error)?;
    let Some((version, heads_json)) = current else {
        return Ok(false);
    };
    let expected_heads = serde_json::to_string(heads)
        .map_err(|error| sync_error(format!("Failed to encode Automerge heads: {error}")))?;
    Ok(version == PROJECTION_VERSION && heads_json == expected_heads)
}

fn rebuild_projection(
    transaction: &Transaction<'_>,
    result: &DocumentCommandResult,
    now_ms: i64,
) -> Result<(), SyncError> {
    if projection_is_current(transaction, &result.heads)? {
        return Ok(());
    }
    let heads_json = serde_json::to_string(&result.heads)
        .map_err(|error| sync_error(format!("Failed to encode Automerge heads: {error}")))?;
    project_document(transaction, result)?;
    write_projection_meta(transaction, &heads_json, Some(now_ms))
}

fn update_projection_mode(
    transaction: &Transaction<'_>,
    heads: &[String],
) -> Result<ProjectionMode, SyncError> {
    if projection_is_current(transaction, heads)? {
        Ok(ProjectionMode::Changed)
    } else {
        Ok(ProjectionMode::Full)
    }
}

fn persist_local_result(
    transaction: &Transaction<'_>,
    identity: &DatabaseIdentity,
    result: &DocumentCommandResult,
    now_ms: i64,
    rebuilt_at: Option<i64>,
) -> Result<(), SyncError> {
    let heads_json = write_state(transaction, result, now_ms)?;
    insert_outbox(transaction, &identity.library_uuid, result)?;
    project_document(transaction, result)?;
    write_projection_meta(transaction, &heads_json, rebuilt_at)
}

fn persist_remote_result(
    transaction: &Transaction<'_>,
    identity: &DatabaseIdentity,
    result: &DocumentCommandResult,
    local_delta: &DocumentCommandResult,
    now_ms: i64,
) -> Result<(), SyncError> {
    let heads_json = write_state(transaction, result, now_ms)?;
    transaction
        .execute("DELETE FROM sync_automerge_outbox", [])
        .map_err(database_error)?;
    insert_outbox(transaction, &identity.library_uuid, local_delta)?;
    project_document(transaction, result)?;
    write_projection_meta(transaction, &heads_json, None)
}

fn initialize(
    transaction: &Transaction<'_>,
    identity: &DatabaseIdentity,
    now_ms: i64,
) -> Result<DocumentCommandResult, SyncError> {
    let genesis = execute_document_command(
        None,
        DocumentCommandRequest {
            replica_id: identity.replica_id.to_string(),
            expected_library_uuid: None,
            base_heads: Vec::new(),
            command: DocumentCommand::Inspect,
        },
        None,
    )?;
    let initialized = execute_document_command(
        Some(&genesis.snapshot_bytes),
        DocumentCommandRequest {
            replica_id: identity.replica_id.to_string(),
            expected_library_uuid: None,
            base_heads: genesis.heads,
            command: DocumentCommand::SetLibraryIdentity {
                library_uuid: identity.library_uuid.to_string(),
                recorded_at: now_ms,
            },
        },
        None,
    )?;
    persist_local_result(transaction, identity, &initialized, now_ms, Some(now_ms))?;
    Ok(initialized)
}

/// Inspect returns the complete projection; write commands return only the
/// domains materialized by this transaction. Use ensure_database_document to
/// query the complete document after a write.
pub fn execute_local_database_command(
    database_path: &str,
    identity: &DatabaseIdentity,
    now_ms: i64,
    command: SyncDatabaseCommand,
) -> Result<DocumentCommandResult, SyncError> {
    let mut connection = open_connection(database_path)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(database_error)?;
    let mut current = match read_state(&transaction, identity)? {
        Some(state) => state,
        None => {
            let initialized = initialize(&transaction, identity, now_ms)?;
            PersistedState {
                snapshot_bytes: initialized.snapshot_bytes,
                heads: initialized.heads,
                migration: None,
                loaded: None,
            }
        }
    };
    if let Some(migration) = current.migration.as_ref() {
        persist_local_result(&transaction, identity, migration, now_ms, Some(now_ms))?;
    }
    // Inspection callers consume complete projections. Mutations only need the
    // changed domains, provided SQLite reflects their exact starting heads.
    let projection_mode = match &command.command {
        DocumentCommand::Inspect | DocumentCommand::InspectDependencies { .. } => {
            ProjectionMode::Full
        }
        _ => update_projection_mode(&transaction, &current.heads)?,
    };
    let document = take_document(&mut current, identity)?;
    let result = execute_loaded_document_command(
        document,
        request(identity, current.heads, command.command),
        None,
        projection_mode,
    )?;
    if !result.changes.is_empty() {
        persist_local_result(&transaction, identity, &result, now_ms, None)?;
    } else {
        rebuild_projection(&transaction, &result, now_ms)?;
    }
    transaction.commit().map_err(database_error)?;
    Ok(result)
}

/// Atomically persist a mutation and its affected projection domains.
pub fn execute_local_database_mutation<F>(
    database_path: &str,
    identity: &DatabaseIdentity,
    now_ms: i64,
    mutate: F,
) -> Result<DocumentCommandResult, SyncError>
where
    F: FnOnce(&mut automerge::AutoCommit) -> Result<(), SyncError>,
{
    let mut connection = open_connection(database_path)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(database_error)?;
    let mut current = match read_state(&transaction, identity)? {
        Some(state) => state,
        None => {
            let initialized = initialize(&transaction, identity, now_ms)?;
            PersistedState {
                snapshot_bytes: initialized.snapshot_bytes,
                heads: initialized.heads,
                migration: None,
                loaded: None,
            }
        }
    };
    if let Some(migration) = current.migration.as_ref() {
        persist_local_result(&transaction, identity, migration, now_ms, Some(now_ms))?;
    }
    let projection_mode = update_projection_mode(&transaction, &current.heads)?;
    let document = take_document(&mut current, identity)?;
    let result = execute_loaded_document_mutation(
        document,
        identity.library_uuid.as_str(),
        current.heads,
        projection_mode,
        mutate,
    )?;
    if !result.changes.is_empty() {
        persist_local_result(&transaction, identity, &result, now_ms, None)?;
    } else {
        rebuild_projection(&transaction, &result, now_ms)?;
    }
    transaction.commit().map_err(database_error)?;
    Ok(result)
}

pub fn ensure_database_document(
    database_path: &str,
    identity: &DatabaseIdentity,
    now_ms: i64,
) -> Result<DocumentCommandResult, SyncError> {
    execute_local_database_command(
        database_path,
        identity,
        now_ms,
        SyncDatabaseCommand {
            command: DocumentCommand::Inspect,
        },
    )
}

#[cfg(test)]
pub fn list_pending_outbox(database_path: &str) -> Result<Vec<SyncOutboxEntry>, SyncError> {
    let connection = open_connection(database_path)?;
    read_pending_outbox(&connection)
}

fn publishable_outbox_is_blocked(connection: &Connection) -> Result<bool, SyncError> {
    connection
        .query_row(
            "SELECT EXISTS (
               SELECT 1
               FROM pending_book_imports AS pending
               LEFT JOIN file_state AS file ON file.path = pending.relative_path
               WHERE file.id IS NULL OR file.local_state <> 'present'
             )",
            [],
            |row| row.get::<_, bool>(0),
        )
        .map_err(database_error)
}

pub fn list_publishable_outbox(
    database_path: &str,
) -> Result<Option<Vec<SyncOutboxEntry>>, SyncError> {
    let mut connection = open_connection(database_path)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Deferred)
        .map_err(database_error)?;
    let blocked = publishable_outbox_is_blocked(&transaction)?;
    let pending = if blocked {
        None
    } else {
        Some(read_pending_outbox(&transaction)?)
    };
    transaction.commit().map_err(database_error)?;
    Ok(pending)
}

/// Captures the document and the exact outbox rows it covers in one SQLite read snapshot.
pub fn load_publishable_database_snapshot(
    database_path: &str,
    identity: &DatabaseIdentity,
) -> Result<Option<PublishableDatabaseSnapshot>, SyncError> {
    let mut connection = open_connection(database_path)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Deferred)
        .map_err(database_error)?;
    let blocked = publishable_outbox_is_blocked(&transaction)?;
    if blocked {
        return Ok(None);
    }
    let token = remote::snapshot_token(&transaction)?;
    let pending = read_pending_outbox(&transaction)?;
    transaction.commit().map_err(database_error)?;
    let state = decode_state(token, identity)?
        .ok_or_else(|| sync_error("Local Automerge state is missing"))?;
    Ok(Some(PublishableDatabaseSnapshot {
        snapshot_bytes: state.snapshot_bytes,
        heads: state.heads,
        pending,
    }))
}

fn read_pending_outbox(connection: &Connection) -> Result<Vec<SyncOutboxEntry>, SyncError> {
    let mut statement = connection
        .prepare(
            "SELECT storage_key_json, bytes, sha256, change_count
             FROM sync_automerge_outbox
             ORDER BY rowid",
        )
        .map_err(database_error)?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Vec<u8>>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
            ))
        })
        .map_err(database_error)?;
    rows.map(|row| {
        let (storage_key_json, bytes, sha256, change_count) = row.map_err(database_error)?;
        Ok(SyncOutboxEntry {
            storage_key: decode_storage_key(&storage_key_json)?,
            bytes,
            sha256,
            change_count: usize::try_from(change_count)
                .map_err(|_| sync_error("Stored Automerge change count is invalid"))?,
        })
    })
    .collect()
}

pub fn delete_outbox_entry(database_path: &str, storage_key: &[String]) -> Result<(), SyncError> {
    let storage_key_json = encode_storage_key(storage_key)?;
    let mut connection = open_connection(database_path)?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(database_error)?;
    transaction
        .execute(
            "DELETE FROM sync_automerge_outbox
             WHERE storage_key_json = ?1",
            [storage_key_json],
        )
        .map_err(database_error)?;
    transaction.commit().map_err(database_error)
}

fn validate_remote_objects(objects: &[SyncRemoteObject]) -> Result<(), SyncError> {
    for object in objects {
        if sha256_hex(&object.bytes) != object.sha256 {
            return Err(sync_error("Remote Automerge object digest mismatch"));
        }
    }
    Ok(())
}

fn display_storage_key(key: &[String]) -> String {
    key.join("/")
}

pub use remote::apply_remote_database_objects;

#[cfg(test)]
mod lifecycle_tests {
    #[tokio::test]
    async fn removal_should_drain_sync_connections_and_reject_new_sync_opens() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("myreader.db");
        let connection = super::open_connection(path.to_str().unwrap()).unwrap();
        let mut removing = Box::pin(crate::database::close_database_file(&path));
        std::future::poll_fn(|cx| {
            assert!(std::future::Future::poll(removing.as_mut(), cx).is_pending());
            std::task::Poll::Ready(())
        })
        .await;
        assert!(super::open_connection(path.to_str().unwrap()).is_err());
        drop(connection);
        let removal = removing.await.unwrap();
        assert!(super::open_connection(path.to_str().unwrap()).is_err());
        std::fs::remove_file(&path).unwrap();
        removal.commit();
        assert!(super::open_connection(path.to_str().unwrap()).is_err());
        assert!(!path.exists());
    }
}
