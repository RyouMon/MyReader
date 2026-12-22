use crate::{
    commands::{common, AppState},
    error::AppError,
    services::{
        library_service::LibraryService,
        llm_service::{selected_credential, LlmStreamEventDto},
        narration_dto::*,
        tts_service::TtsVoiceRefDto,
    },
    utils::paths::library_sidecar_path,
};
use my_reader_core::api::narration::NarrationService;
use tauri::{ipc::Channel, AppHandle, State};

async fn resolve_settings<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state: &State<'_, AppState>,
    library_id: &str,
    book_id: i64,
) -> Result<my_reader_core::models::BookNarrationSettings, AppError> {
    let app_data = common::app_data_dir(app)?;
    let library =
        LibraryService::resolve_library(Some(library_id), &common::config_snapshot(state))?;
    Ok(NarrationService::get_library_settings(
        &library_sidecar_path(&library, &app_data),
        &crate::utils::paths::library_root_path(&library, &app_data),
        library.library_type.into(),
        book_id,
        &crate::config::config_path(&app_data),
    )
    .await?)
}

#[tauri::command]
#[specta::specta]
pub async fn analyze_book_narration<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    coordinator: State<'_, crate::commands::tts::TtsSynthesisCoordinator>,
    library_id: String,
    request_id: String,
    requests: Vec<NarrationRequestDto>,
    on_progress: Channel<LlmStreamEventDto>,
) -> Result<(), AppError> {
    let Some(mut cancelled) = coordinator.start(&request_id) else {
        return Err(AppError::Config("NARRATION_CANCELLED".into()));
    };
    let work = async {
        let (root, config) = paths(&app, &state, &library_id)?;
        if let Some(first) = requests.first() {
            resolve_settings(&app, &state, &library_id, first.book_id).await?;
        }
        let credential = selected_credential(&config)?;
        let progress = |event| {
            let _ = on_progress.send(LlmStreamEventDto::from(event));
        };
        Ok(NarrationService::analyze_batch_with_progress(
            &root,
            &config,
            requests.into_iter().map(Into::into).collect(),
            Some(&credential),
            Some(&progress),
        )
        .await?)
    };
    let result = tokio::select! { biased; _ = &mut cancelled => Err(AppError::Config("NARRATION_CANCELLED".into())), result = work => result };
    coordinator.finish(&request_id);
    result
}

#[tauri::command]
#[specta::specta]
pub async fn get_book_reading_plan<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    book_id: i64,
    content_version: String,
    default_voice: TtsVoiceRefDto,
) -> Result<Vec<NarrationPlanEntryDto>, AppError> {
    let (root, config) = paths(&app, &state, &library_id)?;
    resolve_settings(&app, &state, &library_id, book_id).await?;
    Ok(NarrationService::reading_plan(
        &root,
        &config,
        book_id,
        &content_version,
        default_voice.into(),
    )
    .await?
    .into_iter()
    .map(Into::into)
    .collect())
}

#[tauri::command]
#[specta::specta]
pub async fn clear_book_reading_plan<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    book_id: i64,
    content_version: String,
    ids: Vec<String>,
) -> Result<(), AppError> {
    let (root, _) = paths(&app, &state, &library_id)?;
    Ok(NarrationService::clear_reading_plan(&root, book_id, &content_version, ids).await?)
}

#[tauri::command]
#[specta::specta]
pub async fn reassign_book_reading_plan_entry<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    book_id: i64,
    content_version: String,
    entry_id: String,
    character_id: String,
) -> Result<(), AppError> {
    let (root, _) = paths(&app, &state, &library_id)?;
    resolve_settings(&app, &state, &library_id, book_id).await?;
    Ok(NarrationService::reassign_reading_plan_entry(
        &root,
        book_id,
        &content_version,
        &entry_id,
        &character_id,
    )
    .await?)
}

fn paths<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state: &State<'_, AppState>,
    library_id: &str,
) -> Result<(std::path::PathBuf, std::path::PathBuf), AppError> {
    let app_data = common::app_data_dir(app)?;
    let library =
        LibraryService::resolve_library(Some(library_id), &common::config_snapshot(state))?;
    Ok((
        library_sidecar_path(&library, &app_data),
        crate::config::config_path(&app_data),
    ))
}

#[tauri::command]
#[specta::specta]
pub async fn get_book_narration<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    book_id: i64,
) -> Result<BookNarrationSettingsDto, AppError> {
    Ok(resolve_settings(&app, &state, &library_id, book_id)
        .await?
        .into())
}
#[tauri::command]
#[specta::specta]
pub async fn save_book_narration<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    settings: BookNarrationSettingsDto,
) -> Result<BookNarrationSettingsDto, AppError> {
    let (root, _) = paths(&app, &state, &library_id)?;
    resolve_settings(&app, &state, &library_id, settings.book_id).await?;
    Ok(NarrationService::save_settings(&root, settings.into())
        .await?
        .into())
}
#[tauri::command]
#[specta::specta]
pub async fn cancel_book_narration<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    book_id: i64,
) -> Result<(), AppError> {
    let (root, _) = paths(&app, &state, &library_id)?;
    Ok(NarrationService::cancel(&root, book_id).await?)
}
#[tauri::command]
#[specta::specta]
pub async fn import_book_characters<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    request: CharacterImportRequestDto,
) -> Result<Vec<CharacterImportCandidateDto>, AppError> {
    let (root, config) = paths(&app, &state, &library_id)?;
    resolve_settings(&app, &state, &library_id, request.book_id).await?;
    let credential = selected_credential(&config)?;
    Ok(
        NarrationService::import_characters(&root, &config, request.into(), Some(&credential))
            .await?
            .into_iter()
            .map(Into::into)
            .collect(),
    )
}
#[tauri::command]
#[specta::specta]
pub async fn search_book_character_sources<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    request: CharacterImportRequestDto,
) -> Result<Vec<CharacterSourceDto>, AppError> {
    let (root, _) = paths(&app, &state, &library_id)?;
    resolve_settings(&app, &state, &library_id, request.book_id).await?;
    Ok(
        NarrationService::search_character_sources(&root, request.into())
            .await?
            .into_iter()
            .map(Into::into)
            .collect(),
    )
}

#[tauri::command]
#[specta::specta]
pub async fn draft_book_characters<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    coordinator: State<'_, crate::commands::tts::TtsSynthesisCoordinator>,
    library_id: String,
    request_id: String,
    request: CharacterDraftRequestDto,
    on_progress: Channel<LlmStreamEventDto>,
) -> Result<Vec<BookCharacterDto>, AppError> {
    let Some(mut cancelled) = coordinator.start(&request_id) else {
        return Err(AppError::Config("NARRATION_CANCELLED".into()));
    };
    let work = async {
        let (root, config) = paths(&app, &state, &library_id)?;
        resolve_settings(&app, &state, &library_id, request.book.book_id).await?;
        let credential = selected_credential(&config)?;
        let progress = |event| {
            let _ = on_progress.send(LlmStreamEventDto::from(event));
        };
        Ok(NarrationService::draft_characters_with_progress(
            &root,
            &config,
            request.into(),
            Some(&credential),
            Some(&progress),
        )
        .await?
        .into_iter()
        .map(Into::into)
        .collect())
    };
    let result = tokio::select! {
        biased;
        _ = &mut cancelled => Err(AppError::Config("NARRATION_CANCELLED".into())),
        result = work => result,
    };
    coordinator.finish(&request_id);
    result
}

#[tauri::command]
#[specta::specta]
pub async fn auto_cast_book_characters<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    coordinator: State<'_, crate::commands::tts::TtsSynthesisCoordinator>,
    library_id: String,
    request_id: String,
    request: NarrationAutoCastRequestDto,
    on_progress: Channel<LlmStreamEventDto>,
) -> Result<BookNarrationSettingsDto, AppError> {
    let Some(mut cancelled) = coordinator.start(&request_id) else {
        return Err(AppError::Config("NARRATION_CANCELLED".into()));
    };
    let work = async {
        let (root, config) = paths(&app, &state, &library_id)?;
        resolve_settings(&app, &state, &library_id, request.book_id).await?;
        let credential = selected_credential(&config)?;
        let progress = |event| {
            let _ = on_progress.send(LlmStreamEventDto::from(event));
        };
        Ok(NarrationService::auto_cast_characters_with_progress(
            &root,
            &config,
            request.into(),
            Some(&credential),
            Some(&progress),
        )
        .await?
        .into())
    };
    let result = tokio::select! {
        biased;
        _ = &mut cancelled => Err(AppError::Config("NARRATION_CANCELLED".into())),
        result = work => result,
    };
    coordinator.finish(&request_id);
    result
}

#[tauri::command]
#[specta::specta]
pub async fn prepare_book_narration<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    coordinator: State<'_, crate::commands::tts::TtsSynthesisCoordinator>,
    library_id: String,
    request_id: String,
    request: NarrationRequestDto,
    default_voice: TtsVoiceRefDto,
) -> Result<Vec<NarrationSpeechDto>, AppError> {
    let Some(mut cancelled) = coordinator.start(&request_id) else {
        return Err(AppError::Config("NARRATION_CANCELLED".into()));
    };
    let work = async {
        let (root, config) = paths(&app, &state, &library_id)?;
        let enabled = resolve_settings(&app, &state, &library_id, request.book_id)
            .await?
            .enabled;
        let credential = if enabled {
            Some(selected_credential(&config)?)
        } else {
            None
        };
        Ok(NarrationService::prepare(
            &root,
            &config,
            request.into(),
            default_voice.into(),
            credential.as_ref(),
        )
        .await?
        .into_iter()
        .map(Into::into)
        .collect())
    };
    let result = tokio::select! {
        biased;
        _ = &mut cancelled => Err(AppError::Config("NARRATION_CANCELLED".into())),
        result = work => result,
    };
    coordinator.finish(&request_id);
    result
}

#[tauri::command]
#[specta::specta]
pub async fn preview_book_narration_merge<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    book_id: i64,
    automatic: bool,
) -> Result<NarrationMergePlanDto, AppError> {
    let (root, config) = paths(&app, &state, &library_id)?;
    resolve_settings(&app, &state, &library_id, book_id).await?;
    let credential = if automatic {
        Some(selected_credential(&config)?)
    } else {
        None
    };
    Ok(
        NarrationService::preview_merge(&root, &config, book_id, automatic, credential.as_ref())
            .await?
            .into(),
    )
}

#[tauri::command]
#[specta::specta]
pub async fn merge_book_narration<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    library_id: String,
    book_id: i64,
    plan: NarrationMergePlanDto,
) -> Result<BookNarrationSettingsDto, AppError> {
    let (root, _) = paths(&app, &state, &library_id)?;
    resolve_settings(&app, &state, &library_id, book_id).await?;
    Ok(
        NarrationService::merge_settings(&root, book_id, plan.into())
            .await?
            .into(),
    )
}
