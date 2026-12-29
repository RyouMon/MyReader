use std::path::{Path, PathBuf};

fn bindings_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/lib/tauri-specta.ts")
}

fn export(path: &Path) {
    my_reader_lib::specta_builder::<tauri::Wry>()
        .export(specta_typescript::Typescript::default(), path)
        .unwrap();
}

#[test]
fn checked_in_bindings_should_match_runtime_commands_and_events() {
    let temp = tempfile::tempdir().unwrap();
    let generated = temp.path().join("tauri-specta.ts");
    export(&generated);
    let read = |path| std::fs::read_to_string(path).unwrap().replace("\r\n", "\n");
    assert!(
        read(bindings_path()) == read(generated),
        "Stale Tauri bindings. Run cargo test -p my-reader --test export_bindings -- --ignored"
    );
}

#[test]
#[ignore = "explicitly regenerate the checked-in bindings"]
fn export_tauri_specta_typescript_bindings() {
    export(&bindings_path());
}
