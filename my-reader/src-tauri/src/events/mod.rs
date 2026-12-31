pub(crate) mod sync_status;

#[derive(Clone, serde::Serialize, specta::Type, tauri_specta::Event)]
#[tauri_specta(event_name = "app-menu-action")]
#[serde(rename_all = "snake_case")]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) enum AppMenuAction {
    Settings,
    Import,
    Sync,
    Search,
}
