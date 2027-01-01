//! Updates from the latest GitHub release.
//!
//! The release carries `latest.json` and a signed installer. Only installers signed with the
//! project's private key are accepted, so a tampered download is refused. An update is fetched
//! in the background and installed when the user asks for the restart.

use crate::{data::Data, window_state};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Default)]
pub struct Pending(Mutex<Option<(Update, Vec<u8>)>>);

/// Look for a newer release and download it. Returns its version, if there is one.
#[tauri::command]
pub async fn update_check(app: AppHandle, pending: State<'_, Pending>) -> Result<Option<String>, String> {
    if let Some((update, _)) = pending.0.lock().unwrap().as_ref() {
        return Ok(Some(update.version.clone()));
    }
    let exiting = app.clone();
    let updater = app
        .updater_builder()
        // Installing ends the process, so save first.
        .on_before_exit(move || {
            if let Some(window) = exiting.get_window("main") {
                window_state::save(&window);
            }
            exiting.state::<Data>().flush();
        })
        .build()
        .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| format!("Couldn't check for updates: {e}"))? else {
        return Ok(None);
    };
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|e| format!("Couldn't download the update: {e}"))?;
    let version = update.version.clone();
    *pending.0.lock().unwrap() = Some((update, bytes));
    Ok(Some(version))
}

/// Run the downloaded installer. Uni closes and reopens.
#[tauri::command]
pub fn update_install(pending: State<'_, Pending>) -> Result<(), String> {
    let pending = pending.0.lock().unwrap();
    let (update, bytes) = pending.as_ref().ok_or("There is no update to install.")?;
    update.install(bytes).map_err(|e| format!("Couldn't install the update: {e}"))
}
