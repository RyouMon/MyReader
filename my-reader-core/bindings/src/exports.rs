//! Public operations shared by both platforms. A bare method uses the Core
//! name everywhere. Aliases and modifiers only describe existing platform APIs.
use super::shared::Group;
use quote::quote;
use syn::{Error, Ident, Result};

/// Context-free services and services taking a Core config path mount on
/// both platforms automatically, even for a new domain.
pub(super) fn ordinary() -> Vec<Group> {
    vec![Group::new("services/tts/usage.rs", "tts", "TtsService")
        .mobile(quote!(direct TtsModelVoices, TtsSelectionUsage;))
        .methods(quote!(change_usage as tts_change_usage => get_tts_change_usage;))]
}

pub(super) fn group(name: &Ident) -> Result<Group> {
    let reading = || {
        Group::new("services/reading.rs", "reading", "ReadingService").mobile(quote! {
            rename sidecar_root => sidecar_root_path;
            rename library_root => library_root_path;
            rename locator_json => locator;
        })
    };
    let narration = |file| {
        Group::new(file, "narration", "NarrationService").service(
            "narration_service",
            "DesktopNarrationService",
            "book",
            None,
        )
    };
    let tts = |file| {
        Group::new(file, "tts", "TtsService").service(
            "tts_service",
            "DesktopTtsService",
            "config",
            None,
        )
    };
    let group = match name.to_string().as_str() {
        "bookmark" => reading()
            .library("bookmark_service", "BookmarkService", quote!(project ReaderBookmark => ReaderBookmarkDto, bookmark_dto;))
            .methods(quote! {
                list_reader_bookmarks as reading_list_bookmarks via list_for_library;
                add_reader_bookmark as reading_add_bookmark via add_for_library push;
                remove_reader_bookmark as reading_remove_bookmark via delete_for_library => delete_reader_bookmark push;
            }),
        "annotation" => reading()
            .library("annotation_service", "AnnotationService", quote!(project ReaderAnnotation => ReaderAnnotationDto, annotation_dto;))
            .methods(quote! {
                list_reader_annotations as reading_list_annotations via list_for_library;
                add_reader_annotation as reading_add_annotation via add_for_library push;
                update_reader_annotation as reading_update_annotation via update_for_library push;
                remove_reader_annotation as reading_remove_annotation via delete_for_library => delete_reader_annotation push;
            }),
        "progress" => reading()
            .library("progress_service", "ProgressService", quote!(project ReadingPosition => ReadingProgressDto, progress_dto;))
            .methods(quote! {
                get_reading_position as reading_get_position via get_reading_progress_for_library => get_reading_progress;
                list_reading_positions as reading_list_positions via list_reading_progress_for_library => list_reading_progress;
                list_reading_position_candidates as reading_list_position_candidates via list_reading_position_candidates_for_library;
                set_reading_position as reading_set_position via set_reading_progress_for_library custom;
            }),
        "favorite" => reading()
            .library("favorite_book_service", "FavoriteBookService", quote!())
            .methods(quote! {
                list_favorite_book_ids as reading_list_favorite_book_ids via list_favorite_book_ids_for_library;
                set_favorite_book as reading_set_favorite_book via write_favorite_for_library custom;
            }),
        "statistics" => reading()
            .library("reading_statistics_service", "ReadingStatisticsService", quote!())
            .methods(quote! {
                add_reading_session_interval as reading_add_session_interval via add_session_interval_for_library adapted push;
                get_reading_statistics as reading_get_statistics via get_reading_statistics_for_library;
            }),
        "formats" => Group::new("services/content.rs", "content", "ContentService")
            .mobile(quote! {
                rename sidecar_root => sidecar_root_path;
                rename library_root => library_root_path;
                map BTreeMap => ReadingFormat;
            })
            .library("book_reading_format_service", "BookReadingFormatService", quote!(required;))
            .methods(quote! {
                list_reading_formats as content_list_reading_formats via list => list_book_reading_formats;
                set_reading_format as content_set_reading_format via set => set_book_reading_format;
            }),
        "catalog" => Group::new("services/catalog.rs", "catalog", "CatalogLibrary")
            .mobile(quote!(receiver(context: CatalogContext) => context.resolve().await.map_err(crate::CoreFfiError::from_core)?;))
            .service("book_service", "BookService", "book", Some(quote!()))
            .methods(quote! {
                list_library_books as catalog_list_library_books via get_library_books => get_books;
                query_library_books as catalog_query_books via query_catalog_books => query_catalog_books required;
                catalog_navigation => get_catalog_navigation required;
                list_library_books_page as catalog_list_library_books_page via get_library_books_page => get_books_page adapted;
                list_library_books_page_by_last_read as catalog_list_library_books_page_by_last_read via get_library_books_page_by_last_read custom;
                get_library_book_detail as catalog_get_library_book_detail => get_book_detail;
                list_library_series_books as catalog_list_library_series_books via get_library_series_books => get_series_books;
            }),
        "narration" | "plan" => {
            let (file, methods) = if name == "plan" {
                ("services/narration/reading_plan.rs", quote!(clear_reading_plan as narration_clear_reading_plan => clear_book_reading_plan;))
            } else {
                ("services/narration.rs", quote!(cancel as narration_cancel => cancel_book_narration;))
            };
            Group::new(file, "narration", "NarrationService")
                .mobile(quote!(rename sidecar_root => root;))
                .library("narration_service", "DesktopNarrationService", quote!(required;))
                .methods(methods)
        }
        "narration_settings" => narration("services/narration.rs")
            .mobile(quote!(map LibraryType => String via parse_library_type;))
            .methods(quote! {
                get_library_settings as narration_resolve_settings via get_settings => get_book_narration required;
                save_settings as narration_save_settings => save_book_narration required;
            }),
        "reading_plan" => narration("services/narration/reading_plan.rs")
            .mobile(quote!(map TtsVoiceRef => NarrationVoice;))
            .methods(quote! {
                reading_plan as narration_reading_plan => get_book_reading_plan required;
                reassign_reading_plan_entry as narration_reassign_reading_plan_entry => reassign_book_reading_plan_entry required;
            }),
        "characters" => narration("services/narration/import.rs")
            .mobile(quote!(direct LlmCredential, CharacterImportCandidate;))
            .methods(quote!(import_characters as narration_import => import_book_characters required;)),
        "sources" => narration("services/narration/draft.rs")
            .mobile(quote!(direct CharacterSource; rename book => request;))
            .methods(quote!(search_character_sources as narration_search_sources => search_book_character_sources required;)),
        "merge" => narration("services/narration/merge.rs")
            .mobile(quote!(direct LlmCredential, NarrationMergePlan;))
            .methods(quote! {
                preview_merge as narration_preview_merge => preview_book_narration_merge required;
                merge_settings as narration_merge_settings => merge_book_narration required;
            }),
        "registration" => Group::new("services/library.rs", "library", "LibraryService")
            .mobile(quote! {
                direct LocalLibraryRequest, RemoteLibraryRequest;
                returns LibraryResult;
            })
            .service("library_service", "LibraryService", "register", None)
            .methods(quote! {
                create_local_myreader as library_create_local_myreader via create_myreader_library_with_scope_sync => create_myreader_library push;
                open_local_myreader as library_open_local_myreader via open_myreader_library_with_scope_sync => open_myreader_library;
                create_remote_myreader as library_create_remote_myreader via create_remote_myreader_library_with_scope_sync => create_remote_myreader_library;
                open_remote_myreader as library_open_remote_myreader via open_remote_myreader_library_with_scope_sync => open_remote_myreader_library;
                add_local as library_add_local via add_library_with_scope_sync => add_library;
                add_remote as library_add_remote via add_remote_library_with_scope_sync => add_remote_library;
            }),
        "refresh" => Group::new("services/library.rs", "library", "LibraryService")
            .mobile(quote!(returns LibraryResult;))
            .service("library_service", "LibraryService", "library", None)
            .methods(quote!(refresh_remote as library_refresh_remote via refresh_remote_library => refresh_remote_library;)),
        "updater" => Group::new("services/app_update/mod.rs", "app_update", "AppUpdateService").updater()
            .mobile(quote!(receiver() => updater()?; direct i64;))
            .methods(quote! {
                sync snapshot as app_update_snapshot => get_app_update;
                check as app_update_check => check_app_update;
                download as app_update_download => download_app_update;
                set_preferences as app_update_set_preferences => set_app_update_preferences;
            }),
        "tts" => Group::new("services/tts.rs", "tts", "TtsService")
            .mobile(quote! {
                direct TtsPlaybackPreferences, TtsProviderCapabilities;
                map TtsEngineSelection => TtsEngine;
                map TtsVoiceRef => TtsLanguageVoice;
            })
            .methods(quote! {
                get_config as tts_get_config => get_tts_config;
                set_default_engine as tts_set_default_engine => set_tts_default_engine;
                set_voice_for_language as tts_set_voice => set_tts_voice_for_language;
                set_playback_preferences as tts_set_playback => set_tts_playback_preferences;
                provider_capabilities as tts_provider_capabilities => get_tts_provider_capabilities;
            }),
        "archetype" => Group::new("services/tts.rs", "tts", "TtsService")
            .mobile(quote! {
                map TtsVoiceRef => TtsArchetypeVoice;
                map VoiceArchetype => String via parse_voice_archetype;
            })
            .methods(quote! {
                set_archetype_voice as tts_set_archetype_voice => set_tts_archetype_voice;
            }),
        "tts_discovery" => tts("services/tts.rs")
            .mobile(quote!(direct TtsVoice, TtsProviderCapabilities;))
            .methods(quote! {
                qwen_models as tts_qwen_models => list_qwen_tts_models;
                discover_qwen_voices as tts_discover_qwen_voices => discover_qwen_tts_voices;
                probe_provider as tts_probe_provider => probe_tts_provider;
                list_voices as tts_list_voices => list_tts_voices;
                discover_models as tts_discover_models => discover_tts_models;
                discover_voices as tts_discover_voices => discover_tts_voices;
            }),
        "tts_provider" => tts("services/tts/usage.rs")
            .methods(quote!(save_provider as tts_save_provider => save_tts_provider;)),
        "tts_profile" => tts("services/tts/usage.rs")
            .mobile(quote! {
                map TtsProvider => TtsProviderProfile;
                rename provider => profile;
                rename provider_id => profile_id;
            })
            .methods(quote! {
                save_provider as tts_upsert_profile via upsert_profile => upsert_tts_profile;
                delete_provider as tts_remove_profile via remove_profile => remove_tts_profile;
            }),
        "llm_profile" => Group::new("services/llm.rs", "llm", "LlmService")
            .mobile(quote!(rename path => config_path; rename id => profile_id;))
            .service("llm_service", "DesktopLlmService", "config", None)
            .methods(quote! {
                upsert_provider as llm_save_provider via save_provider => save_llm_provider;
                upsert_profile as llm_upsert_profile via upsert => upsert_llm_profile;
                remove_profile as llm_remove_profile via remove => remove_llm_profile(id => profile_id);
                list_models as llm_list_models via models => list_llm_models;
                probe as llm_probe => probe_llm_profile;
            }),
        "llm" => Group::new("services/llm.rs", "llm", "LlmService")
            .mobile(quote!(rename path => config_path; rename id => profile_id;))
            .methods(quote! {
                get_config as llm_get_config => get_llm_config;
                select_profile as llm_select_profile => select_llm_profile(id => profile_id);
            }),
        _ => return Err(Error::new(name.span(), "unknown shared API group")),
    };
    Ok(group)
}
