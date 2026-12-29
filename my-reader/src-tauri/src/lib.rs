mod asset_scope;
pub mod auth;
pub mod cache;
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
use tauri::Manager;
#[cfg(target_os = "macos")]
use tauri_specta::Event;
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

pub fn specta_builder<R: tauri::Runtime>() -> tauri_specta::Builder<R> {
    tauri_specta::Builder::<R>::new()
        .error_handling(tauri_specta::ErrorHandlingMode::Result)
        .dangerously_cast_bigints_to_number()
        .events(tauri_specta::collect_events![
            events::AppMenuAction,
            events::sync_status::SyncStatusObservation,
            events::sync_status::SidecarSyncCompletedEvent,
            services::book_transfer_scheduler::BookUploadProgressPayload,
            services::download_service::DownloadProgressPayload,
            commands::progress::ReadingProgressChangedPayload,
        ])
        .commands(my_reader_bindings::desktop_commands![
            app_update,
            shared,
            library,
            source,
            cloud_source,
            book,
            book_file,
            reader_image,
            book_reading_format,
            favorite,
            progress,
            reading_statistics,
            annotation,
            bookmark,
            reader,
            tts,
            llm,
            narration,
            sync,
            download,
        ])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> Result<(), tauri::Error> {
    let specta_builder = specta_builder();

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
        .invoke_handler(specta_builder.invoke_handler())
        .setup(move |app| {
            specta_builder.mount_events(app)?;
            initialize_application(app)
        })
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
        .run(tauri::generate_context!())
}

fn initialize_application(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    info!("Start to initialize application.");
    let app_data_dir = app.path().app_data_dir()?;
    let config_path = config::config_path(&app_data_dir);
    let config = config::load_config(&config_path)?;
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
    use events::AppMenuAction;

    let action = match menu_id {
        "menu.settings" => AppMenuAction::Settings,
        "menu.import" => AppMenuAction::Import,
        "menu.sync" => AppMenuAction::Sync,
        "menu.search" => AppMenuAction::Search,
        _ => return,
    };
    let _ = action.emit(app);
}
