use crate::{
    commands::{common, AppState},
    error::AppError,
    services::{
        library_service::LibraryService,
        llm_service::{selected_credential, LlmStreamEventDto},
        narration_service::*,
        tts_service::TtsVoiceRefDto,
    },
};
use my_reader_core::api::narration::NarrationService;
use tauri::{ipc::Channel, AppHandle, State};

my_reader_bindings::desktop_service! {
    "services/narration_service.rs";
    DesktopNarrationService;
    context library;
    cancel_book_narration = cancel;
    clear_book_reading_plan = clear_reading_plan;
}

my_reader_bindings::desktop_service! {
    "services/narration_service.rs";
    DesktopNarrationService;
    context book;
    required get_book_reading_plan = reading_plan;
    required reassign_book_reading_plan_entry = reassign_reading_plan_entry;
    required get_book_narration = get_settings;
    required save_book_narration = save_settings;
    required import_book_characters = import_characters;
    required search_book_character_sources = search_character_sources;
    required preview_book_narration_merge = preview_merge;
    required merge_book_narration = merge_settings;
}

fn paths<R: tauri::Runtime>(
    app: &AppHandle<R>,
    state: &State<'_, AppState>,
    library_id: &str,
) -> Result<NarrationPaths, AppError> {
    let app_data = common::app_data_dir(app)?;
    let library =
        LibraryService::resolve_library(Some(library_id), &common::config_snapshot(state))?;
    Ok(NarrationPaths::new(&library, &app_data))
}

#[tauri::command]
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
        let paths = paths(&app, &state, &library_id)?;
        if let Some(first) = requests.first() {
            paths.resolve_settings(first.book_id).await?;
        }
        let credential = selected_credential(&paths.config)?;
        let progress = |event| {
            let _ = on_progress.send(event);
        };
        Ok(NarrationService::analyze_batch_with_progress(
            &paths.root,
            &paths.config,
            requests,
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
        let paths = paths(&app, &state, &library_id)?;
        paths.resolve_settings(request.book.book_id).await?;
        let credential = selected_credential(&paths.config)?;
        let progress = |event| {
            let _ = on_progress.send(event);
        };
        Ok(NarrationService::draft_characters_with_progress(
            &paths.root,
            &paths.config,
            request,
            Some(&credential),
            Some(&progress),
        )
        .await?)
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
        let paths = paths(&app, &state, &library_id)?;
        paths.resolve_settings(request.book_id).await?;
        let credential = selected_credential(&paths.config)?;
        let progress = |event| {
            let _ = on_progress.send(event);
        };
        Ok(NarrationService::auto_cast_characters_with_progress(
            &paths.root,
            &paths.config,
            request,
            Some(&credential),
            Some(&progress),
        )
        .await?)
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
        let paths = paths(&app, &state, &library_id)?;
        let enabled = paths.resolve_settings(request.book_id).await?.enabled;
        let credential = if enabled {
            Some(selected_credential(&paths.config)?)
        } else {
            None
        };
        Ok(NarrationService::prepare(
            &paths.root,
            &paths.config,
            request,
            default_voice,
            credential.as_ref(),
        )
        .await?)
    };
    let result = tokio::select! {
        biased;
        _ = &mut cancelled => Err(AppError::Config("NARRATION_CANCELLED".into())),
        result = work => result,
    };
    coordinator.finish(&request_id);
    result
}
