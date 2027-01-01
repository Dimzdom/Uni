//! The mod marketplace, backed by the public Uni-Mods repository.
//!
//! Uni only ever reads from it. Publishing and reporting go through GitHub issues under the
//! user's own GitHub account, so the app holds no token and the repository's own checks
//! decide what gets in.

use crate::mods;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, time::Duration};
use tauri::{AppHandle, Manager};
use windows::{
    core::w,
    Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ},
};

const RAW: &str = "https://raw.githubusercontent.com/Dimzdom/Uni-Mods/main";
/// Bundles up to this size can be pasted into an issue; larger ones are attached as a file.
const PASTE_LIMIT: usize = 60_000;

#[derive(Serialize, Deserialize, Clone)]
pub struct Entry {
    id: String,
    name: String,
    description: String,
    author: String,
    version: String,
    sites: Vec<String>,
    scripts: bool,
    files: Vec<String>,
    images: Vec<String>,
    reports: u32,
}

#[derive(Deserialize)]
struct Author {
    name: String,
    #[serde(default)]
    devices: Vec<String>,
    reports: u32,
}

#[derive(Deserialize, Default)]
struct Index {
    mods: Vec<Entry>,
    authors: Vec<Author>,
}

#[derive(Serialize)]
pub struct Person {
    name: String,
    reports: u32,
}

#[derive(Serialize)]
pub struct Market {
    mods: Vec<Entry>,
    authors: Vec<Person>,
    /// The name this PC already publishes under, if any.
    me: Option<String>,
}

#[derive(Serialize)]
pub struct Bundle {
    /// Text to paste into the issue.
    paste: Option<String>,
    /// Or a file to attach to it.
    file: Option<String>,
}

/// A one-way code for this PC. It lets the repository notice one machine using two names,
/// without revealing anything about the machine.
fn device() -> Result<String, String> {
    let mut buffer = [0u16; 128];
    let mut size = std::mem::size_of_val(&buffer) as u32;
    let read = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            w!("SOFTWARE\\Microsoft\\Cryptography"),
            w!("MachineGuid"),
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    read.ok().map_err(|e| format!("Couldn't identify this PC: {e}"))?;
    let guid = String::from_utf16_lossy(&buffer[..(size as usize / 2).saturating_sub(1)]);
    Ok(Sha256::digest(format!("uni-mods:v1:{guid}"))
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

fn get(url: &str) -> Result<Option<String>, String> {
    let reply = ureq::get(url)
        .config()
        .timeout_global(Some(Duration::from_secs(15)))
        .build()
        .call();
    match reply {
        Ok(mut response) => response
            .body_mut()
            .with_config()
            .limit(2 * 1024 * 1024)
            .read_to_string()
            .map(Some)
            .map_err(|e| e.to_string()),
        Err(ureq::Error::StatusCode(404)) => Ok(None),
        Err(e) => Err(format!("Couldn't reach the marketplace: {e}")),
    }
}

/// Names from the index end up in addresses and file paths, so they must be plain.
fn plain(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'-' | b'_'))
}

fn index() -> Result<Index, String> {
    let Some(text) = get(&format!("{RAW}/index.json"))? else {
        return Ok(Index::default());
    };
    let mut index: Index = serde_json::from_str(&text).map_err(|e| format!("The marketplace list is damaged: {e}"))?;
    index.mods.retain(|m| mods::valid_id(&m.id) && m.files.iter().chain(&m.images).all(|f| plain(f)));
    Ok(index)
}

#[tauri::command]
pub async fn market_list() -> Result<Market, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let index = index()?;
        let mine = device().ok();
        let me = index
            .authors
            .iter()
            .find(|a| mine.as_ref().is_some_and(|d| a.devices.contains(d)))
            .map(|a| a.name.clone());
        Ok(Market {
            mods: index.mods,
            authors: index.authors.into_iter().map(|a| Person { name: a.name, reports: a.reports }).collect(),
            me,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Download a mod. It arrives switched off.
#[tauri::command]
pub async fn market_install(app: AppHandle, id: String) -> Result<(), String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let entry = index()?
            .mods
            .into_iter()
            .find(|m| m.id == id)
            .ok_or("That mod is no longer in the marketplace.")?;
        mods::install_remote(&handle, &entry.id, &entry.author, |file| {
            get(&format!("{RAW}/mods/{}/{file}", entry.id))?.ok_or_else(|| format!("{file} is missing."))
        })
    })
    .await
    .map_err(|e| e.to_string())??;
    mods::changed(&app);
    Ok(())
}

/// Package one of your own mods for submission.
#[tauri::command]
pub async fn mods_publish(
    app: AppHandle,
    id: String,
    username: String,
    description: String,
    images: Vec<String>,
) -> Result<Bundle, String> {
    let mut files = mods::files_to_share(&app, &id)?;
    let mut manifest: Value = serde_json::from_str(&files["mod.json"]).map_err(|e| e.to_string())?;
    manifest["description"] = json!(description.trim());
    manifest["author"] = json!(username);
    files.insert("mod.json".into(), manifest.to_string());
    let bundle = json!({ "uniMod": 1, "username": username, "device": device()?, "files": files, "images": images });
    let text = bundle.to_string();
    if text.len() <= PASTE_LIMIT {
        return Ok(Bundle { paste: Some(format!("```json\n{text}\n```")), file: None });
    }
    let path = app
        .path()
        .download_dir()
        .map_err(|e| e.to_string())?
        .join(format!("{id}.unimod.json"));
    fs::write(&path, text).map_err(|e| format!("Couldn't save the bundle: {e}"))?;
    Ok(Bundle { paste: None, file: Some(path.display().to_string()) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_device_code_is_a_stable_hash() {
        let code = device().unwrap();
        assert_eq!(code.len(), 64);
        assert_eq!(code, device().unwrap());
    }

    #[test]
    fn index_names_cannot_escape() {
        assert!(plain("chrome.css") && plain("1.jpg"));
        for bad in ["../x.css", "..", "a/b.css", "a\\b", "c:x", "x?y"] {
            assert!(!plain(bad), "{bad}");
        }
    }
}
