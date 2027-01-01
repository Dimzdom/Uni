//! Uni's password vault, encrypted for the signed-in Windows user (DPAPI).
//!
//! Rule that matters: a page only ever receives logins for its own address, taken from
//! the browser's record of where the message came from, never from the message itself.

use crate::data::{write_atomic, Data};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, fs, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use windows::Win32::{
    Foundation::{LocalFree, HLOCAL},
    Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    },
};

#[derive(Clone, Serialize, Deserialize)]
pub struct Entry {
    id: u64,
    site: String,
    username: String,
    password: String,
}

#[derive(Default)]
pub struct Vault {
    entries: Mutex<Vec<Entry>>,
    /// A login waiting for the user to say whether to keep it.
    pending: Mutex<Option<Entry>>,
    /// Set when a vault file exists but can't be read, so it is never overwritten.
    locked: bool,
}

fn seal(data: &[u8], protect: bool) -> Option<Vec<u8>> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        if protect {
            CryptProtectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output)
        } else {
            CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output)
        }
        .ok()?;
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(Some(HLOCAL(output.pbData.cast())));
        Some(bytes)
    }
}

impl Vault {
    pub fn open(data: &Data) -> Self {
        let path = data.dir.join("passwords.dat");
        if !path.exists() {
            return Vault::default();
        }
        let entries = fs::read(path)
            .ok()
            .and_then(|b| seal(&b, false))
            .and_then(|b| serde_json::from_slice(&b).ok());
        Vault {
            locked: entries.is_none(),
            entries: Mutex::new(entries.unwrap_or_default()),
            pending: Mutex::default(),
        }
    }

    fn save(&self, app: &AppHandle, entries: &[Entry]) -> Result<(), String> {
        if self.locked {
            return Err("The password file can't be opened by this Windows account, so Uni won't change it.".into());
        }
        let plain = serde_json::to_vec(entries).map_err(|e| e.to_string())?;
        let sealed = seal(&plain, true).ok_or("Windows couldn't encrypt the passwords.")?;
        write_atomic(&app.state::<Data>().dir.join("passwords.dat"), &sealed).map_err(|e| e.to_string())
    }
}

/// The address a login belongs to: host and unusual port, without "www.".
fn site(url: &str) -> Option<String> {
    let url = url.trim();
    let url = if url.contains("://") { url.to_string() } else { format!("https://{url}") };
    let url: tauri::Url = url.parse().ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let host = url.host_str()?.trim_start_matches("www.");
    Some(match url.port() {
        Some(port) => format!("{host}:{port}"),
        None => host.to_string(),
    })
}

/// Logins are only filled over an encrypted connection, or on this computer.
fn fillable(source: &str) -> Option<(String, String)> {
    let url: tauri::Url = source.parse().ok()?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return None;
    }
    Some((site(source)?, url.origin().ascii_serialization()))
}

fn upsert(entries: &mut Vec<Entry>, new: Entry) -> bool {
    match entries
        .iter_mut()
        .find(|e| e.site == new.site && e.username == new.username)
    {
        Some(old) => {
            old.password = new.password;
            false
        }
        None => {
            let id = entries.iter().map(|e| e.id).max().unwrap_or(0) + 1;
            entries.push(Entry { id, ..new });
            true
        }
    }
}

/// A message from the login script in a tab. Returns script to run in that same page.
pub fn page_message(app: &AppHandle, source: &str, msg: &Value, private: bool) -> Option<String> {
    let (site, origin) = fillable(source)?;
    let vault = app.state::<Vault>();
    let origin = json!(origin);
    match msg["uni"].as_str()? {
        "pw-query" => {
            let logins: Vec<Value> = vault
                .entries
                .lock()
                .unwrap()
                .iter()
                .filter(|e| e.site == site)
                .map(|e| json!({ "id": e.id, "username": e.username }))
                .collect();
            Some(format!("window.__uniLogins?.({origin}, {})", json!(logins)))
        }
        "pw-fill" => {
            let id = msg["id"].as_u64()?;
            let entries = vault.entries.lock().unwrap();
            let e = entries.iter().find(|e| e.id == id && e.site == site)?;
            Some(format!(
                "window.__uniFill?.({origin}, {}, {})",
                json!(e.username),
                json!(e.password)
            ))
        }
        "pw-submit" if !private => {
            let password = msg["password"].as_str().filter(|p| !p.is_empty() && p.len() < 1000)?;
            let username: String = msg["username"].as_str().unwrap_or_default().chars().take(200).collect();
            let entries = vault.entries.lock().unwrap();
            let existing = entries.iter().find(|e| e.site == site && e.username == username);
            if existing.is_some_and(|e| e.password == password) || vault.locked {
                return None;
            }
            let _ = app.emit_to(
                "ui",
                "password-offer",
                json!({ "site": site, "username": username, "update": existing.is_some() }),
            );
            *vault.pending.lock().unwrap() = Some(Entry {
                id: 0,
                site,
                username,
                password: password.to_string(),
            });
            None
        }
        _ => None,
    }
}

#[derive(Serialize)]
pub struct Login {
    id: u64,
    site: String,
    username: String,
}

#[tauri::command]
pub fn pw_list(vault: State<Vault>) -> Result<Vec<Login>, String> {
    if vault.locked {
        return Err("The password file can't be opened by this Windows account.".into());
    }
    let mut list: Vec<Login> = vault
        .entries
        .lock()
        .unwrap()
        .iter()
        .map(|e| Login { id: e.id, site: e.site.clone(), username: e.username.clone() })
        .collect();
    list.sort_by(|a, b| a.site.cmp(&b.site).then(a.username.cmp(&b.username)));
    Ok(list)
}

#[tauri::command]
pub fn pw_reveal(vault: State<Vault>, id: u64) -> Option<String> {
    let entries = vault.entries.lock().unwrap();
    entries.iter().find(|e| e.id == id).map(|e| e.password.clone())
}

#[tauri::command]
pub fn pw_add(app: AppHandle, url: String, username: String, password: String) -> Result<(), String> {
    let site = site(&url).ok_or("That doesn't look like a website address.")?;
    if password.is_empty() {
        return Err("Enter a password.".into());
    }
    let vault = app.state::<Vault>();
    let mut entries = vault.entries.lock().unwrap();
    let mut next = entries.clone();
    upsert(&mut next, Entry { id: 0, site, username, password });
    vault.save(&app, &next)?;
    *entries = next;
    Ok(())
}

#[tauri::command]
pub fn pw_delete(app: AppHandle, id: u64) -> Result<(), String> {
    let vault = app.state::<Vault>();
    let mut entries = vault.entries.lock().unwrap();
    let mut next = entries.clone();
    next.retain(|e| e.id != id);
    vault.save(&app, &next)?;
    *entries = next;
    Ok(())
}

#[tauri::command]
pub fn pw_answer(app: AppHandle, save: bool) -> Result<(), String> {
    let vault = app.state::<Vault>();
    let Some(entry) = vault.pending.lock().unwrap().take() else { return Ok(()) };
    if !save {
        return Ok(());
    }
    let mut entries = vault.entries.lock().unwrap();
    let mut next = entries.clone();
    upsert(&mut next, entry);
    vault.save(&app, &next)?;
    *entries = next;
    Ok(())
}

#[derive(Default, Serialize)]
pub struct Imported {
    added: usize,
    updated: usize,
    skipped: usize,
}

/// Read the CSV that Chrome, Edge, Firefox, Bitwarden, LastPass or 1Password export.
fn parse_csv(bytes: &[u8]) -> Result<(Vec<Entry>, usize), String> {
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    let mut reader = csv::ReaderBuilder::new().flexible(true).from_reader(bytes);
    let headers: HashMap<String, usize> = reader
        .headers()
        .map_err(|_| "That file isn't a readable CSV.".to_string())?
        .iter()
        .enumerate()
        .map(|(i, h)| (h.trim().to_lowercase(), i))
        .collect();
    let column = |names: &[&str]| names.iter().find_map(|n| headers.get(*n).copied());
    let url = column(&["url", "login_uri", "website", "web site", "origin_url", "login url"]);
    let user = column(&["username", "login_username", "user name", "login", "email"]);
    let pass = column(&["password", "login_password"]);
    let (Some(url), Some(pass)) = (url, pass) else {
        return Err("The file needs columns for the website and the password.".into());
    };
    let mut found = Vec::new();
    let mut skipped = 0;
    for row in reader.records() {
        let Ok(row) = row else {
            skipped += 1;
            continue;
        };
        let password = row.get(pass).unwrap_or_default().to_string();
        match row.get(url).and_then(site) {
            Some(site) if !password.is_empty() => found.push(Entry {
                id: 0,
                site,
                username: user.and_then(|u| row.get(u)).unwrap_or_default().to_string(),
                password,
            }),
            _ => skipped += 1,
        }
    }
    Ok((found, skipped))
}

#[tauri::command]
pub async fn pw_import(app: AppHandle) -> Result<Option<Imported>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Password export", &["csv"])
        .blocking_pick_file();
    let Some(file) = picked else { return Ok(None) };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let bytes = fs::read(path).map_err(|e| format!("Couldn't read the file: {e}"))?;
    let (found, skipped) = parse_csv(&bytes)?;
    let vault = app.state::<Vault>();
    let mut entries = vault.entries.lock().unwrap();
    let mut next = entries.clone();
    let mut result = Imported { skipped, ..Default::default() };
    for entry in found {
        if upsert(&mut next, entry) {
            result.added += 1;
        } else {
            result.updated += 1;
        }
    }
    vault.save(&app, &next)?;
    *entries = next;
    Ok(Some(result))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_common_exports() {
        let chrome = "\u{feff}name,url,username,password,note\nGit,https://www.github.com/login,me,\"a,b\"\"c\",\nbad,android://x@com.app/,me,pw,\n";
        let (found, skipped) = parse_csv(chrome.as_bytes()).unwrap();
        assert_eq!((found.len(), skipped), (1, 1));
        assert_eq!(found[0].site, "github.com");
        assert_eq!(found[0].password, "a,b\"c");

        let bitwarden = "name,login_uri,login_username,login_password\nX,example.com,u,p\n";
        assert_eq!(parse_csv(bitwarden.as_bytes()).unwrap().0[0].site, "example.com");
        assert!(parse_csv(b"a,b\n1,2\n").is_err());
    }

    #[test]
    fn only_secure_pages_get_logins() {
        assert!(fillable("http://example.com/").is_none());
        assert!(fillable("http://localhost:3000/").is_some());
        assert_eq!(fillable("https://www.example.com/x").unwrap().0, "example.com");
        assert_ne!(site("https://example.com.evil.test").unwrap(), "example.com");
    }

    #[test]
    fn windows_encryption_round_trips() {
        let sealed = seal(b"secret", true).unwrap();
        assert!(!sealed.windows(6).any(|w| w == b"secret"));
        assert_eq!(seal(&sealed, false).unwrap(), b"secret");
    }
}
