#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

mod attachments;
mod commands;
mod core_launch;
mod core_version;
mod ipc;
mod issue_report;
mod os_open;
mod recovery;
mod renderer_log;

use ipc::CoreBridge;
use tauri::{DragDropEvent, Manager, RunEvent, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let built = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(CoreBridge::default())
        .manage(attachments::AllowedImagePaths::default())
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Destroyed) && window.label() == "main" {
                tauri::async_runtime::block_on(
                    window.app_handle().state::<CoreBridge>().shutdown_core(),
                );
            } else if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                attachments::allow_paths(&window.state::<attachments::AllowedImagePaths>(), paths);
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::core_connect,
            commands::core_call,
            commands::core_restart,
            commands::open_external_url,
            renderer_log::log_renderer_error,
            issue_report::open_issue_report,
            os_open::open_path,
            os_open::open_desktop_app,
            attachments::save_pasted_image,
            attachments::stat_local_file,
            attachments::read_image_preview,
            attachments::read_attachment_image,
            attachments::pick_attachments
        ])
        .build(tauri::generate_context!());
    let app = match built {
        Ok(app) => app,
        Err(err) => {
            eprintln!("pandora-app error: {err}");
            return;
        }
    };
    app.run(|app_handle, event| {
        if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
            tauri::async_runtime::block_on(app_handle.state::<CoreBridge>().shutdown_core());
        }
    });
}
