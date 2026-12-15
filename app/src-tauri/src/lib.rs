#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

mod commands;
mod core_launch;
mod ipc;

use ipc::CoreBridge;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(CoreBridge::default())
        .invoke_handler(tauri::generate_handler![
            commands::core_connect,
            commands::core_call,
            commands::core_restart,
            commands::open_external_url,
            commands::open_path
        ])
        .run(tauri::generate_context!());
    if let Err(err) = app {
        eprintln!("pandora-app error: {err}");
    }
}
