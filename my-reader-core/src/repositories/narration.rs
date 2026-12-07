mod scopes;
mod tts;

use sea_orm::{
    ConnectionTrait, DatabaseConnection, DbBackend, SqliteTransactionMode, Statement,
    TransactionOptions, TransactionTrait,
};
use uuid::Uuid;

use crate::{
    models::{BookNarrationSettings, NarrationPlan, NarrationRequest},
    CoreError,
};

pub(crate) struct NarrationRepository<'a> {
    db: &'a DatabaseConnection,
}

pub(crate) struct Session {
    pub id: String,
    pub epoch: i64,
}

pub(crate) struct HistoryEntry {
    pub cache_key: String,
    pub seq: i64,
    pub position: f64,
    pub request: NarrationRequest,
    pub plan: NarrationPlan,
}

pub(crate) struct Checkpoint {
    pub through_seq: i64,
    pub position: f64,
    pub summary: String,
}

impl<'a> NarrationRepository<'a> {
    pub(crate) fn new(db: &'a DatabaseConnection) -> Self {
        Self { db }
    }

    pub(crate) async fn settings(&self, book_id: i64) -> Result<BookNarrationSettings, CoreError> {
        scopes::read_settings(self.db, book_id).await
    }

    pub(crate) async fn save_settings(
        &self,
        settings: &BookNarrationSettings,
        expected: u32,
    ) -> Result<(), CoreError> {
        self.store_settings(settings, expected, None).await
    }

    pub(crate) async fn session(&self, book_id: i64, version: &str) -> Result<Session, CoreError> {
        self.db.execute_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
            "INSERT OR IGNORE INTO narration_sessions(id, book_id, content_version) VALUES (?, ?, ?)",
            vec![Uuid::new_v4().to_string().into(), book_id.into(), version.into()])).await?;
        let row = self.db.query_one_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
            "SELECT id, epoch FROM narration_sessions WHERE book_id = ? AND content_version = ?",
            vec![book_id.into(), version.into()])).await?.ok_or_else(stale)?;
        Ok(Session {
            id: row.try_get("", "id")?,
            epoch: row.try_get("", "epoch")?,
        })
    }

    pub(crate) async fn invalidate(&self, book_id: i64) -> Result<(), CoreError> {
        self.db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Sqlite,
                "UPDATE narration_sessions SET epoch = epoch + 1 WHERE book_id = ?",
                [book_id.into()],
            ))
            .await?;
        Ok(())
    }

    pub(crate) async fn cached(
        &self,
        session: &Session,
        key: &str,
    ) -> Result<Option<NarrationPlan>, CoreError> {
        let plan: Option<NarrationPlan> = self
            .db
            .query_one_raw(Statement::from_sql_and_values(
                DbBackend::Sqlite,
                "SELECT plan_json FROM narration_entries WHERE session_id = ? AND cache_key = ?",
                vec![session.id.clone().into(), key.into()],
            ))
            .await?
            .map(|row| {
                Ok::<_, CoreError>(serde_json::from_str(
                    &row.try_get::<String>("", "plan_json")?,
                )?)
            })
            .transpose()?;
        Ok(plan.filter(|plan| !plan.fallback))
    }

    pub(crate) async fn entries(
        &self,
        session: &Session,
        settings: &BookNarrationSettings,
    ) -> Result<Vec<HistoryEntry>, CoreError> {
        self.db.query_all_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
            "SELECT seq, cache_key, position, request_json, plan_json FROM narration_entries WHERE session_id = ? AND scope_id = ? ORDER BY position, seq",
            vec![session.id.clone().into(), settings.scope_id.clone().into()])).await?
            .into_iter().map(|row| Ok(HistoryEntry {
                seq: row.try_get("", "seq")?, cache_key: row.try_get("", "cache_key")?, position: row.try_get("", "position")?,
                request: serde_json::from_str(&row.try_get::<String>("", "request_json")?)?,
                plan: serde_json::from_str(&row.try_get::<String>("", "plan_json")?)?,
            })).collect()
    }

    pub(crate) async fn clear(
        &self,
        session: &Session,
        ranges: &[(String, u32, u32)],
    ) -> Result<(), CoreError> {
        let tx = self.db.begin().await?;
        tx.execute_raw(Statement::from_sql_and_values(
            DbBackend::Sqlite,
            "UPDATE narration_sessions SET epoch = epoch + 1 WHERE id = ?",
            [session.id.clone().into()],
        ))
        .await?;
        // Summaries may contain any removed attribution. Never replay them after a clear.
        tx.execute_raw(Statement::from_sql_and_values(
            DbBackend::Sqlite,
            "DELETE FROM narration_checkpoints WHERE session_id = ?",
            [session.id.clone().into()],
        ))
        .await?;
        if ranges.is_empty() {
            tx.execute_raw(Statement::from_sql_and_values(
                DbBackend::Sqlite,
                "DELETE FROM narration_entries WHERE session_id = ?",
                [session.id.clone().into()],
            ))
            .await?;
        } else {
            for (key, start, end) in ranges {
                let row = tx.query_one_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
                    "SELECT request_json, plan_json FROM narration_entries WHERE session_id = ? AND cache_key = ?", vec![session.id.clone().into(), key.clone().into()])).await?;
                let Some(row) = row else {
                    continue;
                };
                let request: NarrationRequest =
                    serde_json::from_str(&row.try_get::<String>("", "request_json")?)?;
                let source: Vec<u16> = request.text.encode_utf16().collect();
                let valid = source
                    .get(*start as usize..*end as usize)
                    .is_some_and(|range| String::from_utf16(range).is_ok());
                if !valid {
                    return Err(CoreError::Config("NARRATION_REQUEST_INVALID".into()));
                }
                let mut plan: NarrationPlan =
                    serde_json::from_str(&row.try_get::<String>("", "plan_json")?)?;
                plan.segments = plan
                    .segments
                    .into_iter()
                    .flat_map(|segment| {
                        if segment.end_utf16 <= *start || segment.start_utf16 >= *end {
                            return vec![segment];
                        }
                        let mut retained = Vec::new();
                        if segment.start_utf16 < *start {
                            retained.push(crate::models::NarrationSegment {
                                end_utf16: *start,
                                ..segment.clone()
                            });
                        }
                        if segment.end_utf16 > *end {
                            retained.push(crate::models::NarrationSegment {
                                start_utf16: *end,
                                ..segment
                            });
                        }
                        retained
                    })
                    .collect();
                // Partial plans remain visible, but cannot be used for playback or scene memory.
                plan.fallback = true;
                tx.execute_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
                    "UPDATE narration_entries SET plan_json = ? WHERE session_id = ? AND cache_key = ?",
                    vec![serde_json::to_string(&plan)?.into(), session.id.clone().into(), key.clone().into()])).await?;
            }
        }
        tx.commit().await?;
        Ok(())
    }

    pub(crate) async fn reassign(
        &self,
        session: &Session,
        key: &str,
        start: u32,
        end: u32,
        character_id: &str,
    ) -> Result<(), CoreError> {
        let tx = self.db.begin().await?;
        let row = tx
            .query_one_raw(Statement::from_sql_and_values(
                DbBackend::Sqlite,
                "SELECT position, request_json, plan_json FROM narration_entries WHERE session_id = ? AND cache_key = ?",
                vec![session.id.clone().into(), key.into()],
            ))
            .await?
            .ok_or_else(|| CoreError::Config("NARRATION_REQUEST_INVALID".into()))?;
        let position: f64 = row.try_get("", "position")?;
        let request: NarrationRequest =
            serde_json::from_str(&row.try_get::<String>("", "request_json")?)?;
        let source: Vec<u16> = request.text.encode_utf16().collect();
        let valid = source
            .get(start as usize..end as usize)
            .is_some_and(|range| String::from_utf16(range).is_ok());
        if !valid {
            return Err(CoreError::Config("NARRATION_REQUEST_INVALID".into()));
        }
        let mut plan: NarrationPlan =
            serde_json::from_str(&row.try_get::<String>("", "plan_json")?)?;
        plan.segments = reassign_segments(plan.segments, start, end, character_id);
        tx.execute_raw(Statement::from_sql_and_values(
            DbBackend::Sqlite,
            "UPDATE narration_sessions SET epoch = epoch + 1 WHERE id = ?",
            [session.id.clone().into()],
        ))
        .await?;
        tx.execute_raw(Statement::from_sql_and_values(
            DbBackend::Sqlite,
            "DELETE FROM narration_checkpoints WHERE session_id = ? AND position >= ?",
            vec![session.id.clone().into(), position.into()],
        ))
        .await?;
        tx.execute_raw(Statement::from_sql_and_values(
            DbBackend::Sqlite,
            "UPDATE narration_entries SET plan_json = ? WHERE session_id = ? AND cache_key = ?",
            vec![
                serde_json::to_string(&plan)?.into(),
                session.id.clone().into(),
                key.into(),
            ],
        ))
        .await?;
        tx.commit().await?;
        Ok(())
    }

    pub(crate) async fn checkpoint(
        &self,
        session: &Session,
        position: f64,
        scope_id: &str,
    ) -> Result<Checkpoint, CoreError> {
        let row = self.db.query_one_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
            "SELECT through_seq, position, summary FROM narration_checkpoints WHERE session_id = ? AND position < ? AND scope_id = ? ORDER BY position DESC, through_seq DESC LIMIT 1",
            vec![session.id.clone().into(), position.into(), scope_id.into()])).await?;
        match row {
            Some(row) => Ok(Checkpoint {
                through_seq: row.try_get("", "through_seq")?,
                position: row.try_get("", "position")?,
                summary: row.try_get("", "summary")?,
            }),
            None => Ok(Checkpoint {
                through_seq: 0,
                position: -1.0,
                summary: String::new(),
            }),
        }
    }

    pub(crate) async fn history(
        &self,
        session: &Session,
        position: f64,
        after: i64,
        after_position: f64,
        scope_id: &str,
    ) -> Result<Vec<HistoryEntry>, CoreError> {
        let rows = self.db.query_all_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
            "SELECT seq, cache_key, position, request_json, plan_json FROM narration_entries WHERE session_id = ? AND (seq > ? OR position > ?) AND position < ? AND scope_id = ? ORDER BY position DESC, seq DESC LIMIT 64",
            vec![session.id.clone().into(), after.into(), after_position.into(), position.into(), scope_id.into()])).await?;
        let mut entries: Vec<HistoryEntry> = rows
            .into_iter()
            .map(|row| {
                Ok(HistoryEntry {
                    cache_key: row.try_get("", "cache_key")?,
                    seq: row.try_get("", "seq")?,
                    position: row.try_get("", "position")?,
                    request: serde_json::from_str(&row.try_get::<String>("", "request_json")?)?,
                    plan: serde_json::from_str(&row.try_get::<String>("", "plan_json")?)?,
                })
            })
            .collect::<Result<_, CoreError>>()?;
        entries.reverse();
        entries.retain(|entry| !entry.plan.fallback);
        Ok(entries)
    }

    pub(crate) async fn commit(
        &self,
        session: &Session,
        settings: &BookNarrationSettings,
        key: &str,
        request: &NarrationRequest,
        plan: &NarrationPlan,
        checkpoint: Option<(i64, f64, String)>,
    ) -> Result<(), CoreError> {
        self.commit_batch(session, settings, &[(key, request, plan)], checkpoint)
            .await
    }

    pub(crate) async fn commit_batch(
        &self,
        session: &Session,
        settings: &BookNarrationSettings,
        entries: &[(&str, &NarrationRequest, &NarrationPlan)],
        checkpoint: Option<(i64, f64, String)>,
    ) -> Result<(), CoreError> {
        // Reserve the writer before reading the guard; a deferred read-to-write
        // upgrade fails immediately when reading-progress persistence is active.
        let transaction = self
            .db
            .begin_with_options(TransactionOptions {
                sqlite_transaction_mode: Some(SqliteTransactionMode::Immediate),
                ..Default::default()
            })
            .await?;
        let current = transaction.query_one_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
            "SELECT s.epoch, g.settings_json FROM narration_sessions s JOIN narration_books b ON b.book_id = s.book_id JOIN narration_scopes g ON g.id = b.scope_id WHERE s.id = ?",
            [session.id.clone().into()])).await?.ok_or_else(stale)?;
        let saved: BookNarrationSettings =
            serde_json::from_str(&current.try_get::<String>("", "settings_json")?)?;
        if current.try_get::<i64>("", "epoch")? != session.epoch
            || saved.scope_id != settings.scope_id
            || !saved.enabled
            || saved.identity_revision != settings.identity_revision
        {
            return Err(stale());
        }
        for &(key, request, plan) in entries {
            transaction.execute_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
                "INSERT INTO narration_entries(session_id, seq, cache_key, identity_revision, position, source_key, request_json, plan_json, scope_id) SELECT ?, COALESCE(MAX(seq), 0) + 1, ?, ?, ?, ?, ?, ?, ? FROM narration_entries WHERE session_id = ? ON CONFLICT(session_id, cache_key) DO UPDATE SET plan_json = excluded.plan_json",
                vec![session.id.clone().into(), key.into(), settings.identity_revision.into(), request.position.into(), request.source_key.clone().into(), serde_json::to_string(request)?.into(), serde_json::to_string(plan)?.into(), settings.scope_id.clone().into(), session.id.clone().into()])).await?;
        }
        if let Some((seq, position, summary)) = checkpoint {
            transaction.execute_raw(Statement::from_sql_and_values(DbBackend::Sqlite,
                "INSERT OR REPLACE INTO narration_checkpoints(session_id, through_seq, position, identity_revision, summary, scope_id) VALUES (?, ?, ?, ?, ?, ?)",
                vec![session.id.clone().into(), seq.into(), position.into(), settings.identity_revision.into(), summary.into(), settings.scope_id.clone().into()])).await?;
        }
        transaction.commit().await?;
        Ok(())
    }
}

fn stale() -> CoreError {
    CoreError::Config("NARRATION_STALE_REQUEST".into())
}

fn reassign_segments(
    segments: Vec<crate::models::NarrationSegment>,
    start: u32,
    end: u32,
    character_id: &str,
) -> Vec<crate::models::NarrationSegment> {
    let mut split = Vec::new();
    for segment in segments {
        if segment.end_utf16 <= start || segment.start_utf16 >= end {
            split.push(segment);
            continue;
        }
        if segment.start_utf16 < start {
            split.push(crate::models::NarrationSegment {
                end_utf16: start,
                ..segment.clone()
            });
        }
        split.push(crate::models::NarrationSegment {
            start_utf16: segment.start_utf16.max(start),
            end_utf16: segment.end_utf16.min(end),
            character_id: character_id.to_owned(),
            delivery: segment.delivery.clone(),
        });
        if segment.end_utf16 > end {
            split.push(crate::models::NarrationSegment {
                start_utf16: end,
                ..segment
            });
        }
    }
    let mut merged: Vec<crate::models::NarrationSegment> = Vec::new();
    for segment in split {
        if let Some(last) = merged.last_mut() {
            if last.end_utf16 == segment.start_utf16
                && last.character_id == segment.character_id
                && last.delivery == segment.delivery
            {
                last.end_utf16 = segment.end_utf16;
                continue;
            }
        }
        merged.push(segment);
    }
    merged
}
