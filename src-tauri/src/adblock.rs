//! Ad and tracker blocking with Brave's filter engine and the usual community lists.

use adblock::{
    lists::{FilterSet, ParseOptions},
    request::Request,
    Engine,
};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        LazyLock, RwLock,
    },
    time::{Duration, SystemTime},
};
use tauri::{AppHandle, Emitter, Manager};

const LISTS: &[&str] = &[
    "https://easylist.to/easylist/easylist.txt",
    "https://easylist.to/easylist/easyprivacy.txt",
    "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt",
    "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/privacy.txt",
    "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext",
];
const COOKIE_LIST: &str = "https://secure.fanboy.co.nz/fanboy-cookiemonster.txt";
/// Used until the real lists have arrived, so a first run isn't unprotected.
const STARTER: &str = "||doubleclick.net^\n||googlesyndication.com^\n||googleadservices.com^\n\
||google-analytics.com^\n||adnxs.com^\n||amazon-adsystem.com^\n||taboola.com^\n||outbrain.com^\n\
||criteo.com^\n||scorecardresearch.com^\n";
const MAX_AGE: Duration = Duration::from_secs(4 * 24 * 60 * 60);
const YOUTUBE: &str = include_str!("youtube.js");

#[derive(Default, Clone, PartialEq)]
pub struct Config {
    pub enabled: bool,
    pub cookies: bool,
    /// Sites the user switched blocking off for, without "www.".
    pub allow: HashSet<String>,
}

static CONFIG: LazyLock<RwLock<Config>> = LazyLock::new(Default::default);
static ENGINE: LazyLock<RwLock<Engine>> = LazyLock::new(|| RwLock::new(build(&[STARTER.into()])));
static LOADED: AtomicBool = AtomicBool::new(false);
static UPDATING: AtomicBool = AtomicBool::new(false);
static TOTAL: AtomicU64 = AtomicU64::new(0);

fn build(lists: &[String]) -> Engine {
    let mut set = FilterSet::new(false);
    for list in lists {
        set.add_filter_list(list.clone(), ParseOptions::default());
    }
    Engine::new_with_filter_set(set)
}

pub fn site_of(url: &str) -> Option<String> {
    let url: tauri::Url = url.parse().ok()?;
    Some(url.host_str()?.trim_start_matches("www.").to_string())
}

/// Returns true when the settings actually changed.
pub fn configure(app: &AppHandle, next: Config) -> bool {
    let was_enabled = CONFIG.read().unwrap().enabled;
    let (changed, cookies_changed) = {
        let mut config = CONFIG.write().unwrap();
        let changed = *config != next;
        let cookies = config.cookies != next.cookies;
        *config = next;
        (changed, cookies)
    };
    // The first call also starts the initial load, and so does switching blocking back on.
    let enabled = CONFIG.read().unwrap().enabled;
    if !LOADED.swap(true, Ordering::SeqCst) || (enabled && !was_enabled) {
        load(app, false);
    } else if cookies_changed {
        load(app, true);
    }
    changed
}

fn active_for(page: &str) -> bool {
    let config = CONFIG.read().unwrap();
    config.enabled && site_of(page).is_none_or(|s| !config.allow.contains(&s))
}

pub fn should_block(url: &str, page: &str, kind: &str, method: &str) -> bool {
    if !active_for(page) {
        return false;
    }
    let Ok(request) = Request::new(url, page, kind, method) else { return false };
    let blocked = ENGINE.read().unwrap().check_network_request(&request).should_block();
    if blocked {
        TOTAL.fetch_add(1, Ordering::Relaxed);
    }
    blocked
}

/// Selectors to hide on this page, plus what's needed to look up generic ones.
pub fn cosmetics(page: &str) -> Option<(Vec<String>, HashSet<String>, bool)> {
    if !active_for(page) {
        return None;
    }
    let found = ENGINE.read().unwrap().url_cosmetic_resources(page);
    Some((
        found.hide_selectors.into_iter().collect(),
        found.exceptions,
        found.generichide,
    ))
}

pub fn generic_selectors(
    classes: &[String],
    ids: &[String],
    exceptions: &HashSet<String>,
) -> Vec<String> {
    ENGINE.read().unwrap().hidden_class_id_selectors(classes, ids, exceptions)
}

/// The YouTube script for the current settings, or nothing when blocking is off.
pub fn youtube_script() -> Option<String> {
    let config = CONFIG.read().unwrap();
    config.enabled.then(|| {
        let allow = serde_json::to_string(&config.allow).unwrap_or_else(|_| "[]".into());
        YOUTUBE.replace("__ALLOW__", &allow)
    })
}

fn cache(app: &AppHandle) -> PathBuf {
    app.state::<crate::data::Data>().dir.join("filters")
}

fn modified(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).ok()?.modified().ok()
}

fn age(path: &Path) -> Option<Duration> {
    SystemTime::now().duration_since(modified(path)?).ok()
}

fn fetch(url: &str) -> Option<String> {
    ureq::get(url)
        .config()
        .timeout_global(Some(Duration::from_secs(60)))
        .build()
        .call()
        .ok()?
        .body_mut()
        .with_config()
        .limit(30 * 1024 * 1024)
        .read_to_string()
        .ok()
        .filter(|text| text.len() > 500)
}

/// Parse cached lists straight away, then refresh any that are stale.
fn load(app: &AppHandle, reparse_only: bool) {
    let app = app.clone();
    std::thread::spawn(move || {
        let dir = cache(&app);
        let _ = fs::create_dir_all(&dir);
        let wanted = || {
            let mut urls: Vec<&str> = LISTS.to_vec();
            if CONFIG.read().unwrap().cookies {
                urls.push(COOKIE_LIST);
            }
            urls
        };
        let file = |url: &str| {
            let name: String = url.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
            dir.join(format!("{}.txt", &name[name.len().saturating_sub(60)..]))
        };
        let apply = || {
            // One compiled copy per combination of lists.
            let compiled = dir.join(format!("engine-{}.dat", wanted().len()));
            let newest = wanted().iter().filter_map(|u| modified(&file(u))).max();
            if newest.is_some() && modified(&compiled) > newest {
                let mut engine = Engine::new_with_filter_set(FilterSet::new(false));
                if fs::read(&compiled).is_ok_and(|b| engine.deserialize(&b).is_ok()) {
                    *ENGINE.write().unwrap() = engine;
                    let _ = app.emit_to("ui", "filters", ());
                    return;
                }
            }
            let lists: Vec<String> = wanted()
                .iter()
                .filter_map(|u| fs::read_to_string(file(u)).ok())
                .collect();
            if !lists.is_empty() {
                let engine = build(&lists);
                let _ = crate::data::write_atomic(&compiled, &engine.serialize());
                *ENGINE.write().unwrap() = engine;
                let _ = app.emit_to("ui", "filters", ());
            }
        };
        apply();

        let stale: Vec<&str> = wanted()
            .into_iter()
            .filter(|u| age(&file(u)).is_none_or(|a| !reparse_only && a > MAX_AGE))
            .collect();
        if stale.is_empty() || !CONFIG.read().unwrap().enabled {
            return;
        }
        update(&stale, &file);
        apply();
    });
}

fn update(urls: &[&str], file: &dyn Fn(&str) -> PathBuf) {
    UPDATING.store(true, Ordering::SeqCst);
    for url in urls {
        if let Some(text) = fetch(url) {
            let _ = crate::data::write_atomic(&file(url), text.as_bytes());
        }
    }
    UPDATING.store(false, Ordering::SeqCst);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    blocked: u64,
    updating: bool,
    /// Milliseconds since the lists were last downloaded.
    age: Option<u64>,
    lists: usize,
}

#[tauri::command]
pub async fn ads_status(app: AppHandle) -> Status {
    let files: Vec<_> = fs::read_dir(cache(&app))
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "txt"))
        .collect();
    Status {
        blocked: TOTAL.load(Ordering::Relaxed),
        updating: UPDATING.load(Ordering::SeqCst),
        age: files.iter().filter_map(|p| age(p)).min().map(|a| a.as_millis() as u64),
        lists: files.len(),
    }
}

#[tauri::command]
pub async fn ads_update(app: AppHandle) {
    for entry in fs::read_dir(cache(&app)).into_iter().flatten().flatten() {
        let _ = fs::remove_file(entry.path());
    }
    load(&app, false);
}
