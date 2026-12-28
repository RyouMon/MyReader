mod asset_scope;
pub mod auth;
pub mod cache;
mod catalog_models;
pub mod clients;
pub mod commands;
mod config;
mod constants;
mod error;
mod events;
pub mod models;
mod protocols;
mod reader_ui_prefs;
pub mod services;
mod storage;
pub mod streamer;
mod utils;

// Re-exports for integration tests under `src-tauri/tests/`.
// Curated; do not grow this list without a use-case (hard cap at 8 names).
pub use config::{config_path, load_config, save_config};
pub use error::AppError;

use std::collections::HashMap;

use log::LevelFilter;
#[cfg(target_os = "macos")]
use tauri::Emitter;
use tauri::Manager;
use time::{macros::format_description, OffsetDateTime};
use tokio::sync::RwLock;
use tracing::{error, info};

use commands::AppState;
use services::book_transfer_scheduler::BookTransferScheduler;
use services::download_service::DownloadService;
use services::sidecar_sync_scheduler::{SidecarSyncReason, SidecarSyncScheduler};
use streamer::StreamerState;

/// Local datetime with millisecond precision. Falls back to UTC when the local
/// timezone cannot be resolved. Do not use incorrectly nested `[[[year]…]]`.
const LOG_LINE_TIMESTAMP: &[time::format_description::FormatItem<'static>] =
    format_description!("[year]-[month]-[day] [hour]:[minute]:[second].[subsecond digits:3]");

fn specta_builder() -> tauri_specta::Builder<tauri::Wry> {
    tauri_specta::Builder::<tauri::Wry>::new()
        .dangerously_cast_bigints_to_number()
        .commands(tauri_specta::collect_commands![
            commands::app_update::get_app_update::<tauri::Wry>,
            commands::app_update::check_app_update::<tauri::Wry>,
            commands::app_update::download_app_update::<tauri::Wry>,
            commands::app_update::set_app_update_preferences::<tauri::Wry>,
            commands::app_update::open_app_update_installer::<tauri::Wry>,
            commands::library::list_libraries::<tauri::Wry>,
            commands::source::list_data_sources,
            commands::cloud_source::connect_cloud_source::<tauri::Wry>,
            commands::cloud_source::add_s3_source::<tauri::Wry>,
            commands::cloud_source::remote_list_folders::<tauri::Wry>,
            commands::cloud_source::remote_create_folder::<tauri::Wry>,
            commands::source::test_webdav_connection,
            commands::library::add_library::<tauri::Wry>,
            commands::library::create_myreader_library::<tauri::Wry>,
            commands::library::create_default_myreader_library::<tauri::Wry>,
            commands::library::open_myreader_library::<tauri::Wry>,
            commands::library::create_remote_myreader_library::<tauri::Wry>,
            commands::library::open_remote_myreader_library::<tauri::Wry>,
            commands::library::add_webdav_library::<tauri::Wry>,
            commands::library::add_onedrive_library::<tauri::Wry>,
            commands::library::add_remote_library::<tauri::Wry>,
            commands::library::refresh_library::<tauri::Wry>,
            commands::library::refresh_webdav_library::<tauri::Wry>,
            commands::library::refresh_onedrive_library::<tauri::Wry>,
            commands::library::refresh_remote_library::<tauri::Wry>,
            commands::source::add_local_data_source::<tauri::Wry>,
            commands::source::add_webdav_data_source::<tauri::Wry>,
            commands::library::remove_library::<tauri::Wry>,
            commands::source::remove_data_source::<tauri::Wry>,
            commands::library::switch_library::<tauri::Wry>,
            commands::library::get_active_library_id,
            commands::source::webdav_list_folders::<tauri::Wry>,
            commands::source::onedrive_start_auth,
            commands::source::add_onedrive_data_source::<tauri::Wry>,
            commands::source::onedrive_list_folders::<tauri::Wry>,
            commands::book::get_books::<tauri::Wry>,
            commands::book::list_pending_book_uploads::<tauri::Wry>,
            commands::book::has_local_only_books::<tauri::Wry>,
            commands::book::get_books_page::<tauri::Wry>,
            commands::book::query_catalog_books::<tauri::Wry>,
            commands::book::get_catalog_navigation::<tauri::Wry>,
            commands::book::get_book_detail::<tauri::Wry>,
            commands::book::get_series_books::<tauri::Wry>,
            commands::book::import_book::<tauri::Wry>,
            commands::book::request_book_upload,
            commands::book::update_book_metadata::<tauri::Wry>,
            commands::book::delete_book::<tauri::Wry>,
            commands::book_file::copy_book_file_path::<tauri::Wry>,
            commands::book_file::reveal_book_file::<tauri::Wry>,
            commands::book_file::save_book_file_as::<tauri::Wry>,
            commands::reader_image::reader_image_action,
            commands::book_reading_format::list_book_reading_formats::<tauri::Wry>,
            commands::book_reading_format::set_book_reading_format::<tauri::Wry>,
            commands::favorite::list_favorite_book_ids::<tauri::Wry>,
            commands::favorite::add_favorite_book::<tauri::Wry>,
            commands::favorite::remove_favorite_book::<tauri::Wry>,
            commands::progress::get_reading_progress::<tauri::Wry>,
            commands::progress::list_reading_progress::<tauri::Wry>,
            commands::progress::set_reading_progress::<tauri::Wry>,
            commands::progress::list_reading_position_candidates::<tauri::Wry>,
            commands::reading_statistics::add_reading_session_interval::<tauri::Wry>,
            commands::reading_statistics::get_reading_statistics::<tauri::Wry>,
            commands::annotation::list_reader_annotations::<tauri::Wry>,
            commands::annotation::add_reader_annotation::<tauri::Wry>,
            commands::annotation::update_reader_annotation::<tauri::Wry>,
            commands::annotation::delete_reader_annotation::<tauri::Wry>,
            commands::bookmark::list_reader_bookmarks::<tauri::Wry>,
            commands::bookmark::add_reader_bookmark::<tauri::Wry>,
            commands::bookmark::delete_reader_bookmark::<tauri::Wry>,
            commands::reader::get_reader_ui_preferences,
            commands::reader::set_reader_ui_preferences::<tauri::Wry>,
            commands::reader::prepare_book_source::<tauri::Wry>,
            commands::reader::write_epub_readium_manifest,
            commands::reader::set_reader_traffic_lights_visible::<tauri::Wry>,
            commands::reader::close_book_streamer,
            commands::tts::get_tts_config::<tauri::Wry>,
            commands::tts::get_tts_credential::<tauri::Wry>,
            commands::tts::get_tts_change_usage::<tauri::Wry>,
            commands::tts::save_tts_provider::<tauri::Wry>,
            commands::llm::get_llm_config::<tauri::Wry>,
            commands::llm::get_llm_credential::<tauri::Wry>,
            commands::llm::save_llm_provider::<tauri::Wry>,
            commands::llm::upsert_llm_profile::<tauri::Wry>,
            commands::llm::remove_llm_profile::<tauri::Wry>,
            commands::llm::select_llm_profile::<tauri::Wry>,
            commands::llm::list_llm_models::<tauri::Wry>,
            commands::llm::probe_llm_profile::<tauri::Wry>,
            commands::narration::get_book_narration::<tauri::Wry>,
            commands::narration::save_book_narration::<tauri::Wry>,
            commands::narration::cancel_book_narration::<tauri::Wry>,
            commands::narration::import_book_characters::<tauri::Wry>,
            commands::narration::search_book_character_sources::<tauri::Wry>,
            commands::narration::draft_book_characters::<tauri::Wry>,
            commands::narration::auto_cast_book_characters::<tauri::Wry>,
            commands::narration::prepare_book_narration::<tauri::Wry>,
            commands::narration::analyze_book_narration::<tauri::Wry>,
            commands::narration::get_book_reading_plan::<tauri::Wry>,
            commands::narration::clear_book_reading_plan::<tauri::Wry>,
            commands::narration::reassign_book_reading_plan_entry::<tauri::Wry>,
            commands::narration::preview_book_narration_merge::<tauri::Wry>,
            commands::narration::merge_book_narration::<tauri::Wry>,
            commands::tts::list_qwen_tts_models::<tauri::Wry>,
            commands::tts::discover_qwen_tts_voices::<tauri::Wry>,
            commands::tts::upsert_tts_profile::<tauri::Wry>,
            commands::tts::remove_tts_profile::<tauri::Wry>,
            commands::tts::set_tts_default_engine::<tauri::Wry>,
            commands::tts::set_tts_playback_preferences::<tauri::Wry>,
            commands::tts::set_tts_voice_for_language::<tauri::Wry>,
            commands::tts::set_tts_archetype_voice::<tauri::Wry>,
            commands::tts::get_tts_provider_capabilities::<tauri::Wry>,
            commands::tts::probe_tts_provider::<tauri::Wry>,
            commands::tts::test_tts_provider::<tauri::Wry>,
            commands::tts::discover_tts_models::<tauri::Wry>,
            commands::tts::discover_tts_voices::<tauri::Wry>,
            commands::tts::list_tts_voices::<tauri::Wry>,
            commands::tts::synthesize_tts::<tauri::Wry>,
            commands::tts::synthesize_tts_request::<tauri::Wry>,
            commands::tts::cancel_tts_synthesis,
            commands::sync::sync_db_for_library::<tauri::Wry>,
            commands::sync::notify_sidecar_network_reconnected,
            commands::download::check_book_file_state::<tauri::Wry>,
            commands::download::check_book_file_states::<tauri::Wry>,
            commands::download::download_book_file::<tauri::Wry>,
            commands::download::delete_local_book_file::<tauri::Wry>,
            commands::download::cancel_book_download::<tauri::Wry>,
        ])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> Result<(), tauri::Error> {
    let specta_builder = specta_builder();

    #[cfg(debug_assertions)]
    if let Err(e) = specta_builder.export(
        specta_typescript::Typescript::default(),
        "../src/lib/tauri-specta.ts",
    ) {
        eprintln!("Failed to export tauri-specta types: {e}");
    }

    let base = tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(if cfg!(debug_assertions) {
                    LevelFilter::Debug
                } else {
                    LevelFilter::Info
                })
                .level_for("automerge", LevelFilter::Warn)
                .level_for("hyper", LevelFilter::Warn)
                .level_for("hyper_util", LevelFilter::Warn)
                .level_for("keyring", LevelFilter::Warn)
                .level_for("opendal", LevelFilter::Warn)
                .level_for("reqwest", LevelFilter::Warn)
                .level_for("rustls", LevelFilter::Warn)
                .level_for("sea_orm_migration", LevelFilter::Warn)
                .level_for("sqlx", LevelFilter::Warn)
                .level_for("tungstenite", LevelFilter::Warn)
                .format(|out, message, record| {
                    let ts = OffsetDateTime::now_local()
                        .unwrap_or_else(|_| OffsetDateTime::now_utc())
                        .format(LOG_LINE_TIMESTAMP)
                        .unwrap_or_else(|_| "?".into());
                    out.finish(format_args!(
                        "{} [{}] [{}] {}",
                        ts,
                        record.target(),
                        record.level(),
                        message
                    ));
                })
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_vnidrop_share::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(if cfg!(target_os = "windows") {
                    // Keep the configured custom title bar when restoring older window state.
                    tauri_plugin_window_state::StateFlags::all()
                        - tauri_plugin_window_state::StateFlags::DECORATIONS
                } else {
                    tauri_plugin_window_state::StateFlags::all()
                })
                .build(),
        );

    #[cfg(feature = "e2e")]
    let base = base.plugin(tauri_plugin_wdio_webdriver::init());

    #[cfg(debug_assertions)]
    let builder = base.plugin(
        tauri_plugin_mcp_bridge::Builder::new()
            .bind_address("127.0.0.1")
            .build(),
    );
    #[cfg(not(debug_assertions))]
    let builder = base;

    builder
        .manage(std::sync::Mutex::new(models::AppConfig::default()))
        .manage(StreamerState::new(RwLock::new(HashMap::new())))
        .manage(DownloadService::new())
        .manage(services::app_update_service::DesktopAppUpdater::default())
        .manage(commands::tts::TtsSynthesisCoordinator::default())
        .setup(initialize_application)
        .on_menu_event(|app, event| {
            #[cfg(target_os = "macos")]
            handle_macos_menu_event(app, event.id().as_ref());
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Focused(true)) {
                if let Some(scheduler) = window.app_handle().try_state::<SidecarSyncScheduler>() {
                    scheduler.schedule_active_pull(SidecarSyncReason::AppFocused);
                }
                if let Some(scheduler) = window.app_handle().try_state::<BookTransferScheduler>() {
                    scheduler.request_all();
                }
            }
        })
        .register_asynchronous_uri_scheme_protocol("bookcover", protocols::bookcover_handler)
        .register_asynchronous_uri_scheme_protocol("bookfile", protocols::bookfile_handler)
        .invoke_handler(specta_builder.invoke_handler())
        .run(tauri::generate_context!())
}

fn initialize_application(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    info!("Start to initialize application.");
    let app_data_dir = app.path().app_data_dir()?;
    let config_path = config::config_path(&app_data_dir);
    let config = config::load_config(&config_path).unwrap_or_default();
    *app.state::<AppState>()
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = config.clone();
    if let Err(e) = asset_scope::sync_for_reader_libraries(app.handle(), &config.libraries) {
        error!(
            "Failed to extend asset protocol scope for reader file access. error: {}",
            e
        );
    }
    let scheduler = SidecarSyncScheduler::start(app.handle().clone(), app_data_dir.clone());
    app.manage(scheduler.clone());
    scheduler.recover_pending_work();
    let book_transfers = BookTransferScheduler::start(app.handle().clone(), app_data_dir);
    app.manage(book_transfers.clone());
    book_transfers.request_all();
    install_platform_app_menu(app.handle());
    info!("Success to initialize application.");
    Ok(())
}

fn install_platform_app_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    #[cfg(target_os = "macos")]
    if let Err(err) = install_macos_app_menu(app) {
        error!("Failed to install macOS app menu: {}", err);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

#[cfg(target_os = "macos")]
fn install_macos_app_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};

    let settings_item = MenuItemBuilder::with_id("menu.settings", "Settings…")
        .accelerator("CmdOrCtrl+,")
        .build(app)?;
    let import_item = MenuItemBuilder::with_id("menu.import", "Import Book…")
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let sync_item = MenuItemBuilder::with_id("menu.sync", "Sync Library")
        .accelerator("CmdOrCtrl+R")
        .build(app)?;
    let search_item = MenuItemBuilder::with_id("menu.search", "Find…")
        .accelerator("CmdOrCtrl+F")
        .build(app)?;

    let app_submenu = SubmenuBuilder::new(app, "MyReader")
        .item(&PredefinedMenuItem::about(
            app,
            Some("About MyReader"),
            None,
        )?)
        .separator()
        .item(&settings_item)
        .separator()
        .item(&PredefinedMenuItem::services(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, None)?)
        .item(&PredefinedMenuItem::hide_others(app, None)?)
        .item(&PredefinedMenuItem::show_all(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, None)?)
        .build()?;

    let file_submenu = SubmenuBuilder::new(app, "File")
        .item(&import_item)
        .item(&sync_item)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, None)?)
        .build()?;

    let edit_submenu = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .separator()
        .item(&search_item)
        .build()?;

    let window_submenu = SubmenuBuilder::new(app, "Window")
        .item(&PredefinedMenuItem::minimize(app, None)?)
        .item(&PredefinedMenuItem::maximize(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::fullscreen(app, None)?)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_submenu, &file_submenu, &edit_submenu, &window_submenu])
        .build()?;
    app.set_menu(menu)?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn handle_macos_menu_event<R: tauri::Runtime>(app: &tauri::AppHandle<R>, menu_id: &str) {
    let action = match menu_id {
        "menu.settings" => "settings",
        "menu.import" => "import",
        "menu.sync" => "sync",
        "menu.search" => "search",
        _ => return,
    };
    let _ = app.emit("app-menu-action", action);
}
