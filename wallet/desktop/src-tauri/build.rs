fn main() {
    // Without this list every page in the window could call every command. With it a command also needs a line in
    // `capabilities/main.json`.
    let commands = &[
        "get_view",
        "act",
        "request_review",
        "find_clients",
        "connect_client",
        "quit",
    ];
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("the configuration of Tauri is valid");
}
