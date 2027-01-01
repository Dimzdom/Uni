//! Everything Uni remembers: session, history and downloads.

use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};

const HISTORY_LIMIT: usize = 20_000;

#[derive(Clone, Serialize, Deserialize)]
pub struct Visit {
    pub url: String,
    pub title: String,
    pub visits: u32,
    pub last: u64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Download {
    pub id: u64,
    pub name: String,
    pub path: String,
    pub url: String,
    pub received: i64,
    pub total: i64,
    /// "active", "done" or "failed"
    pub state: String,
}

pub struct Data {
    pub dir: PathBuf,
    pub history: Mutex<HashMap<String, Visit>>,
    pub downloads: Mutex<Vec<Download>>,
    pub dirty: AtomicBool,
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Write to a temp file first so a crash can't leave a half-written file.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes)?;
    fs::rename(tmp, path)
}

fn read_json<T: serde::de::DeserializeOwned + Default>(path: &Path) -> T {
    fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

impl Data {
    pub fn open(dir: PathBuf) -> Self {
        let history: Vec<Visit> = read_json(&dir.join("history.json"));
        let mut downloads: Vec<Download> = read_json(&dir.join("downloads.json"));
        for d in downloads.iter_mut().filter(|d| d.state == "active") {
            d.state = "failed".into();
        }
        Data {
            history: Mutex::new(history.into_iter().map(|v| (v.url.clone(), v)).collect()),
            downloads: Mutex::new(downloads),
            dirty: AtomicBool::new(false),
            dir,
        }
    }

    pub fn record_visit(&self, url: &str, title: &str) {
        if !url.starts_with("http") {
            return;
        }
        let mut history = self.history.lock().unwrap();
        let v = history.entry(url.to_string()).or_insert_with(|| Visit {
            url: url.to_string(),
            title: String::new(),
            visits: 0,
            last: 0,
        });
        v.visits += 1;
        v.last = now();
        if !title.is_empty() {
            v.title = title.to_string();
        }
        self.dirty.store(true, Ordering::Relaxed);
    }

    pub fn retitle(&self, url: &str, title: &str) {
        if let Some(v) = self.history.lock().unwrap().get_mut(url) {
            v.title = title.to_string();
            self.dirty.store(true, Ordering::Relaxed);
        }
    }

    pub fn flush(&self) {
        if !self.dirty.swap(false, Ordering::Relaxed) {
            return;
        }
        let mut visits: Vec<Visit> = self.history.lock().unwrap().values().cloned().collect();
        visits.sort_by(|a, b| b.last.cmp(&a.last));
        visits.truncate(HISTORY_LIMIT);
        if let Ok(b) = serde_json::to_vec(&visits) {
            let _ = write_atomic(&self.dir.join("history.json"), &b);
        }
        if let Ok(b) = serde_json::to_vec(&*self.downloads.lock().unwrap()) {
            let _ = write_atomic(&self.dir.join("downloads.json"), &b);
        }
    }
}

pub fn start_autosave(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(4));
        app.state::<Data>().flush();
    });
}

#[tauri::command]
pub fn load_state(data: State<Data>) -> Option<String> {
    fs::read_to_string(data.dir.join("session.json")).ok()
}

#[tauri::command]
pub fn save_state(data: State<Data>, json: String) -> Result<(), String> {
    write_atomic(&data.dir.join("session.json"), json.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn history_query(data: State<Data>, query: String, limit: usize) -> Vec<Visit> {
    let q = query.trim().to_lowercase();
    let history = data.history.lock().unwrap();
    let mut hits: Vec<&Visit> = history
        .values()
        .filter(|v| {
            q.is_empty()
                || v.url.to_lowercase().contains(&q)
                || v.title.to_lowercase().contains(&q)
        })
        .collect();
    if q.is_empty() {
        hits.sort_by(|a, b| b.last.cmp(&a.last));
    } else {
        // Most used first, recency breaks ties.
        hits.sort_by(|a, b| b.visits.cmp(&a.visits).then(b.last.cmp(&a.last)));
    }
    hits.into_iter().take(limit).cloned().collect()
}

/// Remove one address, or everything when `url` is empty.
#[tauri::command]
pub fn history_delete(data: State<Data>, url: Option<String>) {
    {
        let mut history = data.history.lock().unwrap();
        match url {
            Some(u) => drop(history.remove(&u)),
            None => history.clear(),
        }
    }
    data.dirty.store(true, Ordering::Relaxed);
}

#[tauri::command]
pub async fn suggest(query: String) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let body = ureq::get("https://suggestqueries.google.com/complete/search")
            .query("client", "firefox")
            .query("q", &query)
            .config()
            .timeout_global(Some(Duration::from_millis(1500)))
            .build()
            .call()
            .ok()?
            .body_mut()
            .read_to_string()
            .ok()?;
        let v: serde_json::Value = serde_json::from_str(&body).ok()?;
        Some(
            v.get(1)?
                .as_array()?
                .iter()
                .filter_map(|s| s.as_str().map(String::from))
                .take(5)
                .collect::<Vec<_>>(),
        )
    })
    .await
    .ok()
    .flatten()
    .unwrap_or_default()
}

#[tauri::command]
pub fn downloads(data: State<Data>) -> Vec<Download> {
    data.downloads.lock().unwrap().clone()
}
