//! Chrome extensions: fetch from the Web Store, review, then load into WebView2.

use crate::{
    data::{write_atomic, Data},
    engine::{host_of, STORE_HOST},
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::result::Result;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::Cursor,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::core::{Interface, BOOL, HSTRING, PWSTR};

static BUSY: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    id: String,
    name: String,
    version: String,
    description: String,
    icon: Option<String>,
    popup: Option<String>,
    options: Option<String>,
    permissions: Vec<String>,
    enabled: bool,
}

#[derive(Default, Serialize, Deserialize)]
struct Registry(HashMap<String, PathBuf>);

fn registry_path(app: &AppHandle) -> PathBuf {
    app.state::<Data>().dir.join("extensions.json")
}

fn registry(app: &AppHandle) -> Registry {
    fs::read(registry_path(app))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_registry(app: &AppHandle, r: &Registry) -> Result<(), String> {
    let bytes = serde_json::to_vec(r).map_err(|e| e.to_string())?;
    write_atomic(&registry_path(app), &bytes).map_err(|e| e.to_string())
}

pub fn installed_ids(app: &AppHandle) -> Vec<String> {
    registry(app).0.into_keys().collect()
}

fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b))
}

/// A message from a Web Store page. The id comes from the address bar, never the page.
pub fn store_message(app: &AppHandle, source: &str, body: &str) {
    if host_of(source).as_deref() != Some(STORE_HOST) {
        return;
    }
    let Ok(msg) = serde_json::from_str::<Value>(body) else { return };
    match msg["uni"].as_str() {
        Some("manage") => {
            let _ = app.emit_to("ui", "open-url", "uni://extensions");
        }
        Some("install") => {
            let path = source.split(['?', '#']).next().unwrap_or_default();
            let Some(id) = path.split('/').rfind(|s| valid_id(s)) else { return };
            if BUSY.swap(true, Ordering::SeqCst) {
                return;
            }
            let (app, id) = (app.clone(), id.to_string());
            std::thread::spawn(move || {
                let _ = app.emit_to("ui", "ext-progress", "Downloading extension");
                match fetch(&app, &id) {
                    Ok(info) => drop(app.emit_to("ui", "ext-review", info)),
                    Err(e) => drop(app.emit_to("ui", "ext-error", e)),
                }
                BUSY.store(false, Ordering::SeqCst);
            });
        }
        _ => {}
    }
}

fn staging(app: &AppHandle, id: &str) -> PathBuf {
    app.state::<Data>().dir.join("extensions-pending").join(id)
}

fn fetch(app: &AppHandle, id: &str) -> Result<Info, String> {
    let url = format!(
        "https://clients2.google.com/service/update2/crx?response=redirect&prodversion=140.0.0.0&acceptformat=crx3&x=id%3D{id}%26uc"
    );
    let crx = ureq::get(&url)
        .config()
        .timeout_global(Some(Duration::from_secs(120)))
        .build()
        .call()
        .map_err(|e| format!("Download failed: {e}"))?
        .body_mut()
        .with_config()
        .limit(300 * 1024 * 1024)
        .read_to_vec()
        .map_err(|e| format!("Download failed: {e}"))?;
    let dir = staging(app, id);
    let _ = fs::remove_dir_all(&dir);
    unpack(&crx, id, &dir)?;
    describe(id, &dir, false)
}

fn varint(b: &[u8], i: &mut usize) -> Option<u64> {
    let mut value = 0;
    for shift in (0..64).step_by(7) {
        let byte = *b.get(*i)?;
        *i += 1;
        value |= u64::from(byte & 0x7f) << shift;
        if byte & 0x80 == 0 {
            return Some(value);
        }
    }
    None
}

/// Length-delimited protobuf fields, which is all a CRX3 header contains.
fn fields(b: &[u8]) -> Vec<(u64, &[u8])> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let Some(tag) = varint(b, &mut i) else { break };
        if tag & 7 != 2 {
            break;
        }
        let Some(len) = varint(b, &mut i) else { break };
        let Some(chunk) = usize::try_from(len)
            .ok()
            .and_then(|l| i.checked_add(l))
            .and_then(|end| b.get(i..end))
        else {
            break;
        };
        i += chunk.len();
        out.push((tag >> 3, chunk));
    }
    out
}

fn extension_id(key: &[u8]) -> String {
    Sha256::digest(key)[..16]
        .iter()
        .flat_map(|b| [b >> 4, b & 15])
        .map(|n| char::from(b'a' + n))
        .collect()
}

fn unpack(crx: &[u8], id: &str, dir: &Path) -> Result<(), String> {
    let bad = || "That download isn't a valid extension.".to_string();
    if crx.get(..4) != Some(b"Cr24") || crx.get(4..8) != Some(&3u32.to_le_bytes()) {
        return Err(bad());
    }
    let len = u32::from_le_bytes(crx.get(8..12).ok_or_else(bad)?.try_into().map_err(|_| bad())?);
    let end = 12usize.checked_add(len as usize).ok_or_else(bad)?;
    let header = crx.get(12..end).ok_or_else(bad)?;
    // The developer's public key keeps the same extension id the store uses.
    let key = fields(header)
        .into_iter()
        .filter(|(n, _)| *n == 2 || *n == 3)
        .flat_map(|(_, proof)| fields(proof))
        .find(|(n, k)| *n == 1 && extension_id(k) == id)
        .map(|(_, k)| STANDARD.encode(k))
        .ok_or_else(|| "The download doesn't match the extension you picked.".to_string())?;

    // `extract` rejects paths that would escape the folder.
    zip::ZipArchive::new(Cursor::new(&crx[end..]))
        .and_then(|mut z| z.extract(dir))
        .map_err(|e| format!("Couldn't unpack: {e}"))?;
    let _ = fs::remove_dir_all(dir.join("_metadata"));

    let path = dir.join("manifest.json");
    let mut manifest = read_manifest(dir)?;
    manifest["key"] = json!(key);
    fs::write(path, serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

fn read_manifest(dir: &Path) -> Result<Value, String> {
    let text = fs::read_to_string(dir.join("manifest.json"))
        .map_err(|_| "No manifest.json in that folder.".to_string())?;
    serde_json::from_str(text.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("Couldn't read manifest.json: {e}"))
}

/// Resolve `__MSG_name__` placeholders from the extension's default locale.
fn localise(dir: &Path, manifest: &Value, raw: &str) -> String {
    let Some(key) = raw.strip_prefix("__MSG_").and_then(|s| s.strip_suffix("__")) else {
        return raw.to_string();
    };
    let locale = manifest["default_locale"].as_str().unwrap_or("en");
    fs::read_to_string(dir.join("_locales").join(locale).join("messages.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(t.trim_start_matches('\u{feff}')).ok())
        .and_then(|v| {
            v.as_object()?
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case(key))
                .and_then(|(_, m)| m["message"].as_str().map(String::from))
        })
        .unwrap_or_else(|| raw.to_string())
}

fn icon(dir: &Path, manifest: &Value) -> Option<String> {
    let (_, file) = manifest["icons"]
        .as_object()?
        .iter()
        .filter_map(|(size, f)| Some((size.parse::<u32>().ok()?, f.as_str()?)))
        .max_by_key(|(size, _)| *size)?;
    let path = dir.join(file.trim_start_matches('/'));
    if !path.canonicalize().ok()?.starts_with(dir.canonicalize().ok()?) {
        return None;
    }
    Some(format!("data:image/png;base64,{}", STANDARD.encode(fs::read(path).ok()?)))
}

fn describe(id: &str, dir: &Path, enabled: bool) -> Result<Info, String> {
    let m = read_manifest(dir)?;
    let s = |v: &Value| v.as_str().map(String::from);
    let page = |p: Option<String>| {
        p.map(|p| format!("chrome-extension://{id}/{}", p.trim_start_matches('/')))
    };
    let permissions = ["permissions", "host_permissions"]
        .iter()
        .filter_map(|k| m[*k].as_array())
        .flatten()
        .filter_map(s)
        .chain(
            m["content_scripts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|c| c["matches"].as_array())
                .flatten()
                .filter_map(s),
        )
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect();
    Ok(Info {
        id: id.to_string(),
        name: localise(dir, &m, m["name"].as_str().unwrap_or("Unnamed extension")),
        version: s(&m["version"]).unwrap_or_default(),
        description: localise(dir, &m, m["description"].as_str().unwrap_or_default()),
        icon: icon(dir, &m),
        popup: page(s(&m["action"]["default_popup"]).or_else(|| s(&m["browser_action"]["default_popup"]))),
        options: page(s(&m["options_ui"]["page"]).or_else(|| s(&m["options_page"]))),
        permissions,
        enabled,
    })
}

/// Run a WebView2 profile call on the UI thread and wait for its answer.
fn on_profile<T: Send + 'static>(
    app: &AppHandle,
    f: impl FnOnce(ICoreWebView2Profile7, mpsc::Sender<Result<T, String>>) -> windows::core::Result<()>
        + Send
        + 'static,
) -> Result<T, String> {
    let host = app.get_webview("host").ok_or("The web engine is still starting.")?;
    let (tx, rx) = mpsc::channel();
    host.with_webview(move |pw| unsafe {
        let profile = pw
            .controller()
            .CoreWebView2()
            .and_then(|c| c.cast::<ICoreWebView2_13>())
            .and_then(|c| c.Profile())
            .and_then(|p| p.cast::<ICoreWebView2Profile7>());
        let errors = tx.clone();
        if let Err(e) = profile.and_then(|p| f(p, tx)) {
            let _ = errors.send(Err(e.to_string()));
        }
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(20))
        .map_err(|_| "The web engine didn't answer.".to_string())?
}

unsafe fn text(get: impl FnOnce(*mut PWSTR) -> windows::core::Result<()>) -> String {
    let mut p = PWSTR::null();
    match get(&mut p) {
        Ok(()) => take_pwstr(p),
        Err(_) => String::new(),
    }
}

fn add_to_profile(app: &AppHandle, dir: PathBuf) -> Result<String, String> {
    on_profile(app, move |profile, tx| unsafe {
        profile.AddBrowserExtension(
            &HSTRING::from(dir.as_os_str()),
            &ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |status, ext| {
                let result = status
                    .map_err(|e| format!("Chromium rejected this extension ({e})."))
                    .and_then(|_| ext.ok_or_else(|| "No extension was loaded.".to_string()))
                    .map(|ext| text(|p| ext.Id(p)));
                let _ = tx.send(result);
                Ok(())
            })),
        )
    })
}

/// Find one loaded extension and act on it.
fn with_extension(
    app: &AppHandle,
    id: String,
    f: impl FnOnce(ICoreWebView2BrowserExtension, mpsc::Sender<Result<(), String>>) -> windows::core::Result<()>
        + Send
        + 'static,
) -> Result<(), String> {
    on_profile(app, move |profile, tx| unsafe {
        profile.GetBrowserExtensions(&ProfileGetBrowserExtensionsCompletedHandler::create(
            Box::new(move |status, list| {
                let found = status.ok().and(list).and_then(|list| {
                    let mut count = 0;
                    list.Count(&mut count).ok()?;
                    (0..count)
                        .filter_map(|i| list.GetValueAtIndex(i).ok())
                        .find(|e| text(|p| e.Id(p)) == id)
                });
                match found {
                    Some(ext) => {
                        let errors = tx.clone();
                        if let Err(e) = f(ext, tx) {
                            let _ = errors.send(Err(e.to_string()));
                        }
                    }
                    None => drop(tx.send(Err("That extension isn't loaded.".into()))),
                }
                Ok(())
            }),
        ))
    })
}

#[tauri::command]
pub async fn ext_list(app: AppHandle) -> Result<Vec<Info>, String> {
    let enabled: HashMap<String, bool> = on_profile(&app, |profile, tx| unsafe {
        profile.GetBrowserExtensions(&ProfileGetBrowserExtensionsCompletedHandler::create(
            Box::new(move |status, list| {
                let mut out = HashMap::new();
                if let (Ok(()), Some(list)) = (status, list) {
                    let mut count = 0;
                    list.Count(&mut count)?;
                    for i in 0..count {
                        let e = list.GetValueAtIndex(i)?;
                        let mut on = BOOL::default();
                        e.IsEnabled(&mut on)?;
                        out.insert(text(|p| e.Id(p)), on.as_bool());
                    }
                }
                let _ = tx.send(Ok(out));
                Ok(())
            }),
        ))
    })?;
    // Only what the user added; the runtime's own built-ins stay hidden.
    let mut list: Vec<Info> = registry(&app)
        .0
        .iter()
        .filter_map(|(id, dir)| describe(id, dir, *enabled.get(id)?).ok())
        .collect();
    list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(list)
}

#[tauri::command]
pub async fn ext_set_enabled(app: AppHandle, id: String, enabled: bool) -> Result<(), String> {
    with_extension(&app, id, move |ext, tx| unsafe {
        ext.Enable(
            enabled,
            &BrowserExtensionEnableCompletedHandler::create(Box::new(move |status| {
                let _ = tx.send(status.map_err(|e| e.to_string()));
                Ok(())
            })),
        )
    })
}

#[tauri::command]
pub async fn ext_remove(app: AppHandle, id: String) -> Result<(), String> {
    let removed = with_extension(&app, id.clone(), |ext, tx| unsafe {
        ext.Remove(&BrowserExtensionRemoveCompletedHandler::create(Box::new(
            move |status| {
                let _ = tx.send(status.map_err(|e| e.to_string()));
                Ok(())
            },
        )))
    });
    let mut r = registry(&app);
    if let Some(dir) = r.0.remove(&id) {
        // Only delete folders Uni created, never a developer's own source folder.
        if dir.starts_with(app.state::<Data>().dir.join("extensions")) {
            let _ = fs::remove_dir_all(dir);
        }
    }
    save_registry(&app, &r)?;
    removed
}

/// Finish (or abandon) an install the user has just reviewed.
#[tauri::command]
pub async fn ext_confirm(app: AppHandle, id: String, accept: bool) -> Result<(), String> {
    if !valid_id(&id) {
        return Err("Unknown extension.".into());
    }
    let pending = staging(&app, &id);
    if !accept {
        let _ = fs::remove_dir_all(pending);
        return Ok(());
    }
    let dir = app.state::<Data>().dir.join("extensions").join(&id);
    fs::create_dir_all(dir.parent().ok_or("bad path")?).map_err(|e| e.to_string())?;
    let _ = fs::remove_dir_all(&dir);
    fs::rename(pending, &dir).map_err(|e| e.to_string())?;
    let loaded = add_to_profile(&app, dir.clone())?;
    let mut r = registry(&app);
    r.0.insert(loaded, dir);
    save_registry(&app, &r)
}

#[tauri::command]
pub async fn ext_load_unpacked(app: AppHandle) -> Result<bool, String> {
    let Some(folder) = app.dialog().file().blocking_pick_folder() else {
        return Ok(false);
    };
    let dir = folder.into_path().map_err(|e| e.to_string())?;
    read_manifest(&dir)?;
    let id = add_to_profile(&app, dir.clone())?;
    let mut r = registry(&app);
    r.0.insert(id, dir);
    save_registry(&app, &r)?;
    Ok(true)
}
