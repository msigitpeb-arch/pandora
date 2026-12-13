use std::sync::Arc;

use pandora_proto::Event;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};

use crate::ipc::{CoreBridge, EventSink};

fn tauri_sink(app: AppHandle) -> EventSink {
    Arc::new(move |ev: Event| {
        let _ = app.emit_to("main", "core-event", &ev);
    })
}

#[tauri::command]
pub async fn core_connect(app: AppHandle, bridge: State<'_, CoreBridge>) -> Result<Value, String> {
    bridge.call("status", json!({}), tauri_sink(app)).await
}

#[tauri::command]
pub async fn core_call(
    app: AppHandle,
    bridge: State<'_, CoreBridge>,
    method: String,
    params: Option<Value>,
) -> Result<Value, String> {
    bridge
        .call(
            &method,
            params.unwrap_or_else(|| json!({})),
            tauri_sink(app),
        )
        .await
}

#[tauri::command]
pub async fn core_restart(app: AppHandle, bridge: State<'_, CoreBridge>) -> Result<Value, String> {
    let sink = tauri_sink(app);
    let _ = bridge.call("restart", json!({}), Arc::clone(&sink)).await?;
    bridge.disconnect().await;
    bridge.reconnect(Arc::clone(&sink)).await?;
    bridge.call("status", json!({}), sink).await
}
