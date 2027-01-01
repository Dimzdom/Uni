//! Mods: small folders that restyle Uni or change websites.
//!
//! Uni's own interface only ever receives CSS, checked so it can't load anything from the
//! network. Scripts run on websites alone, and only once the mod has been switched on.

use crate::{
    data::{write_atomic, Data},
    engine,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::{
    collections::{BTreeSet, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::RwLock,
};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

const MAX_FILE: u64 = 256 * 1024;

/// Mods that come with Uni: id, manifest, and the one file it names.
const BUILT_IN: [(&str, &str, &str, &str); 3] = [
    (
        "glow-tabs",
        include_str!("../../mods/glow-tabs/mod.json"),
        "chrome.css",
        include_str!("../../mods/glow-tabs/chrome.css"),
    ),
    (
        "slim-scrollbars",
        include_str!("../../mods/slim-scrollbars/mod.json"),
        "page.css",
        include_str!("../../mods/slim-scrollbars/page.css"),
    ),
    (
        "reading-time",
        include_str!("../../mods/reading-time/mod.json"),
        "page.js",
        include_str!("../../mods/reading-time/page.js"),
    ),
];

#[derive(Deserialize, Serialize, Clone)]
pub struct Setting {
    id: String,
    label: String,
    #[serde(rename = "type")]
    kind: String,
    default: Value,
    #[serde(default)]
    options: Vec<(String, String)>,
    min: Option<f64>,
    max: Option<f64>,
    step: Option<f64>,
    unit: Option<String>,
}

#[derive(Deserialize)]
struct Page {
    matches: Vec<String>,
    css: Option<String>,
    js: Option<String>,
}

#[derive(Deserialize)]
struct Manifest {
    name: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    version: String,
    chrome: Option<String>,
    page: Option<Page>,
    #[serde(default)]
    settings: Vec<Setting>,
}

#[derive(Default, Deserialize, Serialize)]
struct State {
    enabled: BTreeSet<String>,
    prefs: HashMap<String, Map<String, Value>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mod {
    id: String,
    name: String,
    description: String,
    author: String,
    version: String,
    built_in: bool,
    enabled: bool,
    settings: Vec<Setting>,
    prefs: Map<String, Value>,
    /// Sites it changes; empty if it only restyles Uni.
    sites: Vec<String>,
    scripts: bool,
    /// Who published it, if it came from the marketplace.
    from: Option<String>,
    chrome_css: Option<String>,
    error: Option<String>,
}

struct Loaded {
    manifest: Manifest,
    chrome: Option<String>,
    page_css: Option<String>,
    page_js: Option<String>,
}

/// Scripts to register in every tab, rebuilt whenever mods change.
static SCRIPTS: RwLock<Vec<String>> = RwLock::new(Vec::new());

pub fn page_scripts() -> Vec<String> {
    SCRIPTS.read().unwrap_or_else(|e| e.into_inner()).clone()
}

fn root(app: &AppHandle) -> PathBuf {
    app.state::<Data>().dir.join("mods")
}

fn read_state(app: &AppHandle) -> State {
    fs::read(app.state::<Data>().dir.join("mods.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn write_state(app: &AppHandle, state: &State) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(state).map_err(|e| e.to_string())?;
    write_atomic(&app.state::<Data>().dir.join("mods.json"), &bytes).map_err(|e| e.to_string())
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 48 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn slug(name: &str) -> String {
    let dashed: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let parts: Vec<&str> = dashed.split('-').filter(|p| !p.is_empty()).collect();
    let mut id = parts.join("-");
    id.truncate(48);
    if id.is_empty() { "mod".into() } else { id }
}

/// Mod CSS must be self-contained: nothing it says may make a network request.
/// Backslashes are refused because they can spell `url` in ways a check would miss.
fn check_css(css: &str) -> Result<(), String> {
    let css = css.to_ascii_lowercase();
    if css.contains('\\') || css.contains("@import") || css.contains("image-set") {
        return Err("Styles may not use @import, image-set or backslashes.".into());
    }
    let only_data = css.match_indices("url(").all(|(at, _)| {
        css[at + 4..]
            .trim_start_matches(|c: char| c.is_whitespace() || c == '"' || c == '\'')
            .starts_with("data:")
    });
    if only_data {
        Ok(())
    } else {
        Err("Styles may only use url() with data: addresses.".into())
    }
}

fn check_manifest(m: &Manifest) -> Result<(), String> {
    let settings_ok = m.settings.iter().all(|s| {
        valid_id(&s.id) && matches!(s.kind.as_str(), "toggle" | "slider" | "color" | "select") && accepts(s, &s.default)
    });
    if !settings_ok {
        return Err("A setting has a bad id, type or default value.".into());
    }
    let hosts_ok = m.page.as_ref().is_none_or(|p| {
        !p.matches.is_empty()
            && p.matches
                .iter()
                .all(|h| h == "*" || h.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-'))
    });
    if !hosts_ok {
        return Err("\"matches\" must list host names, such as example.com, or \"*\".".into());
    }
    Ok(())
}

/// Values end up inside CSS and scripts, so only exactly what the setting describes gets in.
fn accepts(s: &Setting, v: &Value) -> bool {
    match s.kind.as_str() {
        "toggle" => v.is_boolean(),
        "slider" => v.as_f64().is_some_and(f64::is_finite),
        "color" => v.as_str().is_some_and(|c| c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit())),
        "select" => v.as_str().is_some_and(|c| {
            s.options.iter().any(|(value, _)| value == c)
                && c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        }),
        _ => false,
    }
}

fn file_name(name: &str) -> Result<&str, String> {
    if name.is_empty() || name.contains(['/', '\\', ':']) || name.starts_with('.') {
        Err(format!("\"{name}\" must be a file inside the mod's folder."))
    } else {
        Ok(name)
    }
}

fn parse(read: impl Fn(&str) -> Result<String, String>) -> Result<Loaded, String> {
    let manifest: Manifest = serde_json::from_str(&read("mod.json")?).map_err(|e| format!("mod.json: {e}"))?;
    check_manifest(&manifest)?;
    let file = |name: Option<&String>| name.map(|n| read(file_name(n)?)).transpose();
    let chrome = file(manifest.chrome.as_ref())?;
    let page = manifest.page.as_ref();
    let page_css = file(page.and_then(|p| p.css.as_ref()))?;
    let page_js = file(page.and_then(|p| p.js.as_ref()))?;
    for css in [&chrome, &page_css].into_iter().flatten() {
        check_css(css)?;
    }
    Ok(Loaded { manifest, chrome, page_css, page_js })
}

fn read_file(path: &Path) -> Result<String, String> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let size = fs::metadata(path).map_err(|_| format!("{name} is missing."))?.len();
    if size > MAX_FILE {
        return Err(format!("{name} is larger than 256 KB."));
    }
    fs::read_to_string(path).map_err(|e| format!("{name}: {e}"))
}

/// Every mod, built-in ones first. The flag says whether it came with Uni.
fn all(app: &AppHandle) -> Vec<(String, bool, Result<Loaded, String>)> {
    let mut mods: Vec<_> = BUILT_IN
        .iter()
        .map(|(id, manifest, name, content)| {
            let loaded = parse(|file| match file {
                "mod.json" => Ok(manifest.to_string()),
                f if f == *name => Ok(content.to_string()),
                f => Err(format!("{f} is missing.")),
            });
            (id.to_string(), true, loaded)
        })
        .collect();
    let mut own: Vec<_> = fs::read_dir(root(app))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let id = e.file_name().into_string().ok()?;
            let dir = e.path();
            (valid_id(&id) && !BUILT_IN.iter().any(|b| b.0 == id))
                .then(|| (id, false, parse(|file| read_file(&dir.join(file)))))
        })
        .collect();
    own.sort_by(|a, b| a.0.cmp(&b.0));
    mods.append(&mut own);
    mods
}

/// The chosen values, falling back to defaults for anything unset or no longer valid.
fn prefs(m: &Manifest, chosen: Option<&Map<String, Value>>) -> Map<String, Value> {
    m.settings
        .iter()
        .map(|s| {
            let value = chosen
                .and_then(|c| c.get(&s.id))
                .filter(|v| accepts(s, v))
                .unwrap_or(&s.default);
            (s.id.clone(), value.clone())
        })
        .collect()
}

/// A script that applies one mod's page changes on the sites it names.
fn page_script(loaded: &Loaded, values: &Map<String, Value>) -> Option<String> {
    let page = loaded.manifest.page.as_ref()?;
    let css = loaded.page_css.as_ref().map(|css| {
        let vars: String = loaded
            .manifest
            .settings
            .iter()
            .filter_map(|s| {
                let v = values.get(&s.id)?;
                let text = v.as_str().map(String::from).unwrap_or_else(|| v.to_string());
                Some(format!("--mod-{}:{text}{};", s.id, s.unit.as_deref().filter(|u| matches!(*u, "px" | "%" | "ms" | "s" | "em")).unwrap_or("")))
            })
            .collect();
        format!(":root{{{vars}}}\n{css}")
    });
    let css = css.map_or(String::new(), |css| {
        format!("const s=new CSSStyleSheet();s.replaceSync({});document.adoptedStyleSheets=[...document.adoptedStyleSheets,s];\n", json!(css))
    });
    let js = loaded.page_js.as_ref().map_or(String::new(), |js| {
        format!("const uni=Object.freeze({{settings:Object.freeze({})}});\n{js}\n", json!(values))
    });
    Some(format!(
        "(()=>{{if(window.top!==window||!/^https?:$/.test(location.protocol))return;\nif(!{}.some(m=>m==='*'||location.hostname===m||location.hostname.endsWith('.'+m)))return;\n{css}{js}}})()",
        json!(page.matches)
    ))
}

/// Re-read the mods from disk and hand the page scripts to every tab.
pub fn rebuild(app: &AppHandle) {
    let state = read_state(app);
    let scripts = all(app)
        .into_iter()
        .filter(|(id, _, _)| state.enabled.contains(id))
        .filter_map(|(id, _, loaded)| {
            let loaded = loaded.ok()?;
            let values = prefs(&loaded.manifest, state.prefs.get(&id));
            page_script(&loaded, &values)
        })
        .collect::<Vec<_>>();
    let changed = {
        let mut current = SCRIPTS.write().unwrap_or_else(|e| e.into_inner());
        let changed = *current != scripts;
        *current = scripts;
        changed
    };
    if changed {
        engine::refresh_scripts(app);
    }
}

pub fn changed(app: &AppHandle) {
    rebuild(app);
    let _ = app.emit_to("ui", "mods", ());
}

#[tauri::command]
pub async fn mods_list(app: AppHandle) -> Vec<Mod> {
    let state = read_state(&app);
    all(&app)
        .into_iter()
        .map(|(id, built_in, loaded)| {
            let enabled = state.enabled.contains(&id);
            match loaded {
                Ok(l) => {
                    let values = prefs(&l.manifest, state.prefs.get(&id));
                    Mod {
                        from: origin(&app, &id),
                        enabled,
                        built_in,
                        prefs: values,
                        sites: l.manifest.page.as_ref().map(|p| p.matches.clone()).unwrap_or_default(),
                        scripts: l.page_js.is_some(),
                        chrome_css: l.chrome.filter(|_| enabled),
                        name: l.manifest.name,
                        description: l.manifest.description,
                        author: l.manifest.author,
                        version: l.manifest.version,
                        settings: l.manifest.settings,
                        error: None,
                        id,
                    }
                }
                Err(error) => Mod {
                    from: origin(&app, &id),
                    name: id.clone(),
                    id,
                    built_in,
                    enabled: false,
                    description: String::new(),
                    author: String::new(),
                    version: String::new(),
                    settings: Vec::new(),
                    prefs: Map::new(),
                    sites: Vec::new(),
                    scripts: false,
                    chrome_css: None,
                    error: Some(error),
                },
            }
        })
        .collect()
}

#[tauri::command]
pub async fn mods_set(app: AppHandle, id: String, enabled: bool) -> Result<(), String> {
    let mut state = read_state(&app);
    if enabled {
        state.enabled.insert(id);
    } else {
        state.enabled.remove(&id);
    }
    write_state(&app, &state)?;
    changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn mods_pref(app: AppHandle, id: String, key: String, value: Value) -> Result<(), String> {
    let mut state = read_state(&app);
    state.prefs.entry(id).or_default().insert(key, value);
    write_state(&app, &state)?;
    changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn mods_disable_all(app: AppHandle) -> Result<(), String> {
    let mut state = read_state(&app);
    state.enabled.clear();
    write_state(&app, &state)?;
    changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn mods_reload(app: AppHandle) {
    changed(&app);
}

/// Copy a mod in from a folder. Only `mod.json` and the files it names are taken,
/// and it starts switched off.
#[tauri::command]
pub async fn mods_install(app: AppHandle) -> Result<Option<String>, String> {
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    let from = picked.into_path().map_err(|e| e.to_string())?;
    let loaded = parse(|file| read_file(&from.join(file)))?;
    let id = slug(&loaded.manifest.name);
    if BUILT_IN.iter().any(|b| b.0 == id) {
        return Err("A mod that comes with Uni already has that name.".into());
    }
    save(&app, &id, &loaded.manifest, |file| read_file(&from.join(file)))?;
    // A copy you added yourself is yours again, whatever was there before.
    let _ = fs::remove_file(root(&app).join(&id).join("origin.json"));
    changed(&app);
    Ok(Some(loaded.manifest.name))
}

#[tauri::command]
pub async fn mods_remove(app: AppHandle, id: String) -> Result<(), String> {
    if !valid_id(&id) || BUILT_IN.iter().any(|b| b.0 == id) {
        return Err("That mod can't be removed.".into());
    }
    fs::remove_dir_all(root(&app).join(&id)).map_err(|e| e.to_string())?;
    let mut state = read_state(&app);
    state.enabled.remove(&id);
    state.prefs.remove(&id);
    write_state(&app, &state)?;
    changed(&app);
    Ok(())
}

/// The files a manifest names, which are all that ever gets copied or shared.
fn named(m: &Manifest) -> impl Iterator<Item = &str> {
    let page = m.page.as_ref();
    [
        Some("mod.json"),
        m.chrome.as_deref(),
        page.and_then(|p| p.css.as_deref()),
        page.and_then(|p| p.js.as_deref()),
    ]
    .into_iter()
    .flatten()
}

/// Put a checked mod's files in place, switched off.
fn save(app: &AppHandle, id: &str, manifest: &Manifest, read: impl Fn(&str) -> Result<String, String>) -> Result<(), String> {
    let files = named(manifest)
        .map(|file| Ok((file, read(file)?)))
        .collect::<Result<Vec<_>, String>>()?;
    let mut state = read_state(app);
    state.enabled.remove(id);
    write_state(app, &state)?;
    let to = root(app).join(id);
    fs::create_dir_all(&to).map_err(|e| e.to_string())?;
    for (file, content) in files {
        fs::write(to.join(file), content).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn origin(app: &AppHandle, id: &str) -> Option<String> {
    let bytes = fs::read(root(app).join(id).join("origin.json")).ok()?;
    serde_json::from_slice::<Value>(&bytes).ok()?["author"].as_str().map(String::from)
}

/// Install from the marketplace. Everything fetched is checked like any other mod.
pub fn install_remote(
    app: &AppHandle,
    id: &str,
    author: &str,
    fetch: impl Fn(&str) -> Result<String, String>,
) -> Result<(), String> {
    if !valid_id(id) || BUILT_IN.iter().any(|b| b.0 == id) {
        return Err("A mod that comes with Uni already has that name.".into());
    }
    if root(app).join(id).exists() && origin(app, id).is_none() {
        return Err("You already have a mod of your own with that name.".into());
    }
    // Fetch each file once, so what is checked is exactly what gets written.
    let cache = std::cell::RefCell::new(HashMap::<String, String>::new());
    let read = |file: &str| {
        if let Some(found) = cache.borrow().get(file) {
            return Ok(found.clone());
        }
        let content = fetch(file)?;
        if content.len() as u64 > MAX_FILE {
            return Err(format!("{file} is larger than 256 KB."));
        }
        cache.borrow_mut().insert(file.into(), content.clone());
        Ok(content)
    };
    let loaded = parse(read)?;
    save(app, id, &loaded.manifest, read)?;
    let note = json!({ "author": author }).to_string();
    fs::write(root(app).join(id).join("origin.json"), note).map_err(|e| e.to_string())
}

/// The files of one of your own mods, checked, ready to be published.
pub fn files_to_share(app: &AppHandle, id: &str) -> Result<HashMap<String, String>, String> {
    if !valid_id(id) || origin(app, id).is_some() || BUILT_IN.iter().any(|b| b.0 == id) {
        return Err("Only mods you made can be published.".into());
    }
    let dir = root(app).join(id);
    let loaded = parse(|file| read_file(&dir.join(file)))?;
    named(&loaded.manifest)
        .map(|file| Ok((file.to_string(), read_file(&dir.join(file))?)))
        .collect()
}

/// Write a starter mod and open its folder.
#[tauri::command]
pub async fn mods_create(app: AppHandle, name: String) -> Result<(), String> {
    let name = name.trim();
    if name.chars().filter(|c| c.is_ascii_alphanumeric()).count() < 3 || name.len() > 48 {
        return Err("Use a name with 3 to 48 characters.".into());
    }
    let root = root(&app);
    let id = slug(name);
    if root.join(&id).exists() || BUILT_IN.iter().any(|b| b.0 == id) {
        return Err(format!("You already have a mod called {name}."));
    }
    let dir = root.join(&id);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let manifest = json!({
        "name": name,
        "description": "Edit the files in this folder, then press Reload.",
        "author": "",
        "version": "1.0.0",
        "chrome": "chrome.css",
        "settings": [{ "id": "corners", "label": "Tab corners", "type": "slider", "default": 16, "min": 0, "max": 20, "unit": "px" }]
    });
    let css = format!("/* Restyle Uni here. Settings, Mods, Guide lists the class names and variables. */\n.tab,\n.htab {{\n  border-radius: var(--mod-{id}-corners);\n}}\n");
    fs::write(dir.join("mod.json"), serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?)
        .and_then(|_| fs::write(dir.join("chrome.css"), css))
        .map_err(|e| e.to_string())?;
    let _ = open::that_detached(&dir);
    changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn mods_open_folder(app: AppHandle) -> Result<(), String> {
    let dir = root(&app);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    open::that_detached(dir).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn styles_cannot_reach_the_network() {
        assert!(check_css(".a{background:url(data:image/png;base64,AA)} .b{color:red}").is_ok());
        assert!(check_css(".a{background:url( 'data:image/png;base64,AA')}").is_ok());
        for bad in [
            "input[value^=a]{background:url(https://x.test/a)}",
            ".a{background:URL('//x.test/a')}",
            "@import 'https://x.test/a.css';",
            ".a{background:image-set('https://x.test/a.png' 1x)}",
            ".a{background:u\\72l(https://x.test/a)}",
        ] {
            assert!(check_css(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn built_in_mods_load() {
        for (id, manifest, name, content) in BUILT_IN {
            let loaded = parse(|file| Ok(if file == "mod.json" { manifest } else { content }.to_string()));
            let loaded = loaded.unwrap_or_else(|e| panic!("{id}: {e}"));
            assert!(valid_id(id) && !name.is_empty());
            let values = prefs(&loaded.manifest, None);
            assert_eq!(values.len(), loaded.manifest.settings.len());
            assert_eq!(page_script(&loaded, &values).is_some(), loaded.manifest.page.is_some());
        }
    }

    #[test]
    fn settings_only_accept_what_they_describe() {
        let manifest: Manifest = serde_json::from_str(
            r##"{"name":"t","settings":[{"id":"c","label":"C","type":"color","default":"#000000"}]}"##,
        )
        .unwrap();
        let chosen = |v: &str| Map::from_iter([("c".to_string(), json!(v))]);
        assert_eq!(prefs(&manifest, Some(&chosen("#ff00aa")))["c"], "#ff00aa");
        assert_eq!(prefs(&manifest, Some(&chosen("url(https://x.test)")))["c"], "#000000");
        assert!(file_name("../passwords.dat").is_err());
        assert_eq!(slug("My Mod!! 2"), "my-mod-2");
    }
}
