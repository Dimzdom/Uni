//! One system WebView2 (Chromium) view per tab, plus the events the interface needs.

use crate::{
    adblock,
    data::{self, Data, Download},
    devtools, extensions, mods, passwords, pip,
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::result::Result;
use serde::Deserialize;
use serde_json::json;
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    path::PathBuf,
    rc::Rc,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Mutex,
    },
    time::Duration,
};
use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    window::{Effect, EffectsBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Theme, Webview, WebviewUrl,
};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    core::{Interface, BOOL, HSTRING, PWSTR},
    Win32::{
        Graphics::Gdi::{CombineRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn, HRGN, RGN_DIFF},
        System::Com::{IStream, STATFLAG_NONAME, STATSTG, STREAM_SEEK_SET},
        UI::{Input::KeyboardAndMouse::GetKeyState, Shell::SHCreateMemStream},
    },
};

/// Keeps SmartScreen on (the Tauri default turns it off).
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI";
const STORE_SCRIPT: &str = include_str!("store.js");
const LOGIN_SCRIPT: &str = include_str!("passwords.js");
pub const STORE_HOST: &str = "chromewebstore.google.com";

#[derive(Default)]
pub struct Engine {
    /// Serialises view creation so two layouts can't create the same tab twice.
    lock: Mutex<()>,
    /// The tabs the user is looking at, whether or not something is drawn over them.
    current: Mutex<HashSet<String>>,
    /// What is on screen, to reshape it when the cover moves.
    placed: Mutex<Vec<Placed>>,
    docks: Mutex<Vec<devtools::Dock>>,
    cover: Mutex<Option<Cover>>,
    minimized: AtomicBool,
}

thread_local! {
    // COM objects stay on the UI thread.
    static DOWNLOADS: RefCell<HashMap<u64, ICoreWebView2DownloadOperation>> = Default::default();
    // The changeable scripts registered in each tab (ad blocking, mods), so they can be
    // replaced. The number drops late arrivals from an earlier replacement.
    static SCRIPTS: RefCell<HashMap<String, (u64, Vec<String>)>> = Default::default();
}

#[derive(Deserialize)]
pub struct View {
    id: String,
    url: String,
    private: bool,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    radius: f64,
}

/// Where the interface is drawn over the pages, as the auto-hiding sidebar is.
#[derive(Deserialize, Clone, Copy)]
pub struct Cover {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    /// Corner radius.
    r: f64,
}

/// Cut `cover` out of a native window's region, so the interface beneath shows and takes the
/// mouse there. `x` and `y` are where the region starts in the main window, in pixels.
pub unsafe fn cut(region: HRGN, cover: Cover, scale: f64, x: i32, y: i32) {
    let px = |n: f64| (n * scale).round() as i32;
    let (left, top) = (px(cover.x) - x, px(cover.y) - y);
    let (right, bottom) = (px(cover.x + cover.w) - x, px(cover.y + cover.h) - y);
    let round = px(cover.r * 2.0);
    let hole = CreateRoundRectRgn(left, top, right + 1, bottom + 1, round, round);
    CombineRgn(Some(region), Some(region), Some(hole), RGN_DIFF);
    let _ = DeleteObject(hole.into());
}

/// Where a page view was last put.
#[derive(Clone)]
struct Placed {
    name: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    radius: f64,
}

/// Round a page's corners and leave out whatever the interface is drawn over.
fn shape(app: &AppHandle, page: &Placed, cover: Option<Cover>, scale: f64) {
    let Some(view) = app.get_webview(&page.name) else { return };
    let Placed { x, y, w, h, radius, .. } = *page;
    let _ = view.with_webview(move |pw| unsafe {
        let mut hwnd = Default::default();
        if pw.controller().ParentWindow(&mut hwnd).is_ok() {
            let px = |n: f64| (n * scale).round() as i32;
            let region = (radius > 0.0 || cover.is_some()).then(|| {
                let region = CreateRoundRectRgn(0, 0, px(w) + 1, px(h) + 1, px(radius * 2.0), px(radius * 2.0));
                if let Some(cover) = cover {
                    cut(region, cover, scale, px(x), px(y));
                }
                region
            });
            // Windows takes ownership of the region.
            SetWindowRgn(hwnd, region, true);
        }
    });
}

fn scale_of(app: &AppHandle) -> f64 {
    app.get_window("main")
        .and_then(|m| m.scale_factor().ok())
        .unwrap_or(1.0)
}

/// Called for every frame of the sidebar's slide. Not async, so frames arrive in order.
#[tauri::command]
pub fn set_cover(app: AppHandle, cover: Option<Cover>) {
    let engine = app.state::<Engine>();
    *engine.cover.lock().unwrap() = cover;
    let scale = scale_of(&app);
    let placed = engine.placed.lock().unwrap().clone();
    for page in &placed {
        shape(&app, page, cover, scale);
    }
    let docks = engine.docks.lock().unwrap().clone();
    devtools::arrange(&docks, cover, scale);
}

fn label(id: &str) -> String {
    format!("tab-{id}")
}

fn web_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.state::<Data>().dir.join("web-profile"))
}

fn builder(app: &AppHandle, label: &str) -> tauri::Result<WebviewBuilder<tauri::Wry>> {
    let blank = WebviewUrl::External("about:blank".parse().expect("valid url"));
    Ok(WebviewBuilder::new(label, blank)
        .data_directory(web_dir(app)?)
        .browser_extensions_enabled(true)
        // Ctrl with plus, minus, 0 or the wheel.
        .zoom_hotkeys_enabled(true)
        .additional_browser_args(BROWSER_ARGS)
        .disable_drag_drop_handler())
}

fn add(app: &AppHandle, b: WebviewBuilder<tauri::Wry>) -> tauri::Result<Webview> {
    let window = app.get_window("main").ok_or(tauri::Error::WindowNotFound)?;
    window.add_child(b, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0))
}

/// A hidden page for profile work (extensions, clearing data). Made only when first needed,
/// so it costs no memory until then.
pub fn host(app: &AppHandle) -> Result<Webview, String> {
    let engine = app.state::<Engine>();
    let _guard = engine.lock.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(view) = app.get_webview("host") {
        return Ok(view);
    }
    let make = || -> tauri::Result<Webview> {
        let view = add(app, builder(app, "host")?.focused(false))?;
        view.hide()?;
        Ok(view)
    };
    make().map_err(|e| e.to_string())
}

fn create_tab(app: &AppHandle, id: &str, url: String, private: bool) -> tauri::Result<Webview> {
    let popup_app = app.clone();
    let b = builder(app, &label(id))?
        .incognito(private)
        .initialization_script(STORE_SCRIPT)
        .initialization_script(LOGIN_SCRIPT)
        .on_new_window(move |url, features| {
            // Sized popups (sign-in windows) need a real window to talk back to their opener.
            if features.size().is_some() {
                return NewWindowResponse::Allow;
            }
            let _ = popup_app.emit_to("ui", "open-url", url.to_string());
            NewWindowResponse::Deny
        });
    let view = add(app, b)?;
    let (app, id) = (app.clone(), id.to_string());
    view.with_webview(move |pw| unsafe {
        let controller = pw.controller();
        if let Err(e) = attach(&app, &id, private, &controller, &pw.environment()) {
            eprintln!("tab setup failed: {e}");
        }
        if let Ok(core) = controller.CoreWebView2() {
            // Navigate only once the scripts are in place.
            let page = core.clone();
            // A reopened tab reuses its name, but not the old view's scripts.
            SCRIPTS.with(|s| s.borrow_mut().remove(&label(&id)));
            set_scripts(&core, label(&id), move || {
                let _ = page.Navigate(&HSTRING::from(url));
            });
        }
    })?;
    Ok(view)
}

/// The interface describes what should be on screen; everything else is hidden.
#[tauri::command]
pub async fn layout(
    app: AppHandle,
    views: Vec<View>,
    docks: Vec<devtools::Dock>,
    current: Vec<String>,
) -> Result<(), String> {
    let engine = app.state::<Engine>();
    let _guard = engine.lock.lock().unwrap_or_else(|e| e.into_inner());
    let now: HashSet<String> = current.iter().map(|id| label(id)).collect();
    let before = std::mem::replace(&mut *engine.current.lock().unwrap(), now.clone());
    for name in now.difference(&before) {
        auto_pip(&app, name, false);
    }
    for name in before.difference(&now) {
        auto_pip(&app, name, true);
    }
    for (name, view) in app.webviews() {
        if name.starts_with("tab-") && !views.iter().any(|v| label(&v.id) == name) {
            let _ = view.hide();
            set_memory(&app, &name, false);
        }
    }
    let mut placed = Vec::new();
    for v in views {
        let view = match app.get_webview(&label(&v.id)) {
            Some(view) => view,
            None => create_tab(&app, &v.id, v.url.clone(), v.private).map_err(|e| e.to_string())?,
        };
        view.set_bounds(Rect {
            position: LogicalPosition::new(v.x, v.y).into(),
            size: LogicalSize::new(v.w, v.h).into(),
        })
        .map_err(|e| e.to_string())?;
        view.show().map_err(|e| e.to_string())?;
        set_memory(&app, &label(&v.id), true);
        let page = Placed { name: label(&v.id), x: v.x, y: v.y, w: v.w, h: v.h, radius: v.radius };
        shape(&app, &page, *engine.cover.lock().unwrap(), scale_of(&app));
        placed.push(page);
    }
    *engine.placed.lock().unwrap() = placed;
    *engine.docks.lock().unwrap() = docks.clone();
    let scale = scale_of(&app);
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let cover = *handle.state::<Engine>().cover.lock().unwrap();
        devtools::arrange(&docks, cover, scale)
    })
    .map_err(|e| e.to_string())
}

/// Ask hidden pages to give memory back; they keep running.
fn set_memory(app: &AppHandle, name: &str, visible: bool) {
    with_core(app, name, move |core, _| unsafe {
        core.cast::<ICoreWebView2_19>()?.SetMemoryUsageTargetLevel(if visible {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        })
    });
}

/// Move a playing video into its own window when you look away, and back when you return.
fn auto_pip(app: &AppHandle, name: &str, leaving: bool) {
    if leaving && !pip::automatic() {
        return;
    }
    with_core(app, name, move |core, _| unsafe {
        let script = if leaving { pip::enter_script() } else { pip::LEAVE_SCRIPT.into() };
        pip::run(&core, &script, |_| {})
    });
}

/// Minimizing the window counts as looking away.
pub fn minimized(app: &AppHandle, now: bool) {
    let engine = app.state::<Engine>();
    if engine.minimized.swap(now, Ordering::SeqCst) != now {
        let current = engine.current.lock().unwrap().clone();
        for name in current {
            auto_pip(app, &name, now);
        }
    }
}

/// The toolbar button: returns "in", "out" or "none" (no video) to the interface.
#[tauri::command]
pub async fn tab_pip(app: AppHandle, id: String) -> String {
    let (tx, rx) = mpsc::channel::<String>();
    with_core(&app, &label(&id), move |core, _| unsafe {
        pip::run(&core, &pip::toggle_script(), move |value| {
            let _ = tx.send(value.as_str().unwrap_or("none").to_string());
        })
    });
    tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(Duration::from_secs(3)).ok())
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "none".into())
}

/// Hand every open tab the current ad-blocking and mod scripts.
pub fn refresh_scripts(app: &AppHandle) {
    for name in app.webviews().into_keys().filter(|n| n.starts_with("tab-")) {
        let key = name.clone();
        with_core(app, &name, move |core, _| {
            set_scripts(&core, key, || {});
            Ok(())
        });
    }
}

/// Replace a tab's changeable scripts, then call `then` once they are all in place.
fn set_scripts(core: &ICoreWebView2, name: String, then: impl FnOnce() + 'static) {
    let (generation, old) = SCRIPTS.with(|s| {
        let mut all = s.borrow_mut();
        let entry = all.entry(name.clone()).or_default();
        entry.0 += 1;
        (entry.0, std::mem::take(&mut entry.1))
    });
    for id in old {
        let _ = unsafe { core.RemoveScriptToExecuteOnDocumentCreated(&HSTRING::from(id)) };
    }
    let scripts: Vec<String> = adblock::youtube_script().into_iter().chain(mods::page_scripts()).collect();
    if scripts.is_empty() {
        return then();
    }
    let left = Rc::new(std::cell::Cell::new(scripts.len()));
    let then = Rc::new(RefCell::new(Some(then)));
    let finish = move || {
        left.set(left.get() - 1);
        if left.get() == 0 {
            if let Some(then) = then.borrow_mut().take() {
                then();
            }
        }
    };
    for script in scripts {
        let (name, view, done) = (name.clone(), core.clone(), finish.clone());
        let added = unsafe {
            core.AddScriptToExecuteOnDocumentCreated(
                &HSTRING::from(script),
                &AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(move |_, id| {
                    let stale = SCRIPTS.with(|s| match s.borrow_mut().get_mut(&name) {
                        Some(entry) if entry.0 == generation => {
                            entry.1.push(id.clone());
                            false
                        }
                        _ => true,
                    });
                    if stale {
                        let _ = view.RemoveScriptToExecuteOnDocumentCreated(&HSTRING::from(id));
                    }
                    done();
                    Ok(())
                })),
            )
        };
        if added.is_err() {
            finish.clone()();
        }
    }
}

/// Run something against a tab's WebView2, if the tab is loaded.
fn with_core(
    app: &AppHandle,
    name: &str,
    f: impl FnOnce(ICoreWebView2, ICoreWebView2Controller) -> windows::core::Result<()> + Send + 'static,
) {
    if let Some(view) = app.get_webview(name) {
        let _ = view.with_webview(move |pw| unsafe {
            let controller = pw.controller();
            if let Ok(core) = controller.CoreWebView2() {
                if let Err(e) = f(core, controller) {
                    eprintln!("webview action failed: {e}");
                }
            }
        });
    }
}

#[tauri::command]
pub async fn tab_navigate(app: AppHandle, id: String, url: String) {
    with_core(&app, &label(&id), move |core, _| unsafe { core.Navigate(&HSTRING::from(url)) });
}

#[tauri::command]
pub async fn tab_action(app: AppHandle, id: String, action: String) {
    with_core(&app, &label(&id), move |core, controller| unsafe {
        match action.as_str() {
            "back" => core.GoBack()?,
            "forward" => core.GoForward()?,
            "reload" => core.Reload()?,
            "stop" => core.Stop()?,
            "devtools" => core.OpenDevToolsWindow()?,
            "print" => core
                .cast::<ICoreWebView2_16>()?
                .ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_BROWSER)?,
            "mute" => {
                let audio = core.cast::<ICoreWebView2_8>()?;
                let mut muted = BOOL::default();
                audio.IsMuted(&mut muted)?;
                audio.SetIsMuted(!muted.as_bool())?;
            }
            "zoomIn" | "zoomOut" | "zoomReset" => {
                let mut zoom = 1.0;
                controller.ZoomFactor(&mut zoom)?;
                let next = match action.as_str() {
                    "zoomIn" => (zoom * 1.15).min(4.0),
                    "zoomOut" => (zoom / 1.15).max(0.3),
                    _ => 1.0,
                };
                controller.SetZoomFactor(next)?;
            }
            "focus" => controller.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC)?,
            _ => {}
        }
        Ok(())
    });
}

#[tauri::command]
pub async fn tab_close(app: AppHandle, id: String) {
    if let Some(view) = app.get_webview(&label(&id)) {
        let _ = view.close();
    }
}

/// Freeze a background tab's scripts and release memory. It wakes when shown again.
#[tauri::command]
pub async fn tab_sleep(app: AppHandle, id: String) {
    with_core(&app, &label(&id), |core, _| unsafe {
        let page = core.clone();
        // A video in picture in picture is still being watched, muted or not.
        pip::run(&core, "!!document.pictureInPictureElement", move |floating| {
            if floating != serde_json::Value::Bool(true) {
                if let Ok(core) = page.cast::<ICoreWebView2_3>() {
                    let _ = core.TrySuspend(&TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(()))));
                }
            }
        })
    });
}

/// A still of the page, shown behind menus because native views always sit on top.
#[tauri::command]
pub async fn snapshot(app: AppHandle, id: String) -> Option<String> {
    let (tx, rx) = mpsc::channel::<Option<Vec<u8>>>();
    with_core(&app, &label(&id), move |core, _| unsafe {
        let Some(stream) = SHCreateMemStream(None) else { return Ok(()) };
        let result = stream.clone();
        core.CapturePreview(
            COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_JPEG,
            &stream,
            &CapturePreviewCompletedHandler::create(Box::new(move |status| {
                let _ = tx.send(status.ok().and_then(|_| read_stream(&result).ok()));
                Ok(())
            })),
        )
    });
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_millis(600)).ok().flatten()
    })
    .await
    .ok()
    .flatten()?;
    Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)))
}

unsafe fn read_stream(stream: &IStream) -> windows::core::Result<Vec<u8>> {
    let mut stat = STATSTG::default();
    stream.Stat(&mut stat, STATFLAG_NONAME)?;
    let mut buf = vec![0u8; stat.cbSize as usize];
    stream.Seek(0, STREAM_SEEK_SET, None)?;
    let mut read = 0u32;
    stream
        .Read(buf.as_mut_ptr().cast(), buf.len() as u32, Some(&mut read))
        .ok()?;
    buf.truncate(read as usize);
    Ok(buf)
}

#[derive(Deserialize)]
pub struct Prefs {
    theme: String,
    dark: bool,
    material: String,
    adblock: bool,
    cookies: bool,
    allow: Vec<String>,
    #[serde(rename = "pipAuto")]
    pip_auto: bool,
    #[serde(rename = "pipSize")]
    pip_size: String,
    #[serde(rename = "edgeWarnings")]
    edge_warnings: bool,
}

/// Whether downloaded programs get Edge's own pop-up instead of Uni's question.
static EDGE_WARNINGS: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub async fn set_prefs(app: AppHandle, prefs: Prefs) {
    EDGE_WARNINGS.store(prefs.edge_warnings, Ordering::Relaxed);
    pip::configure(prefs.pip_auto, &prefs.pip_size);
    let changed = adblock::configure(
        &app,
        adblock::Config {
            enabled: prefs.adblock,
            cookies: prefs.cookies,
            allow: prefs.allow.into_iter().collect(),
        },
    );
    if changed {
        refresh_scripts(&app);
    }
    app.set_theme(match prefs.theme.as_str() {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    });
    // Re-applying the backdrop flickers, so only do it when it changes.
    static SHOWN: Mutex<Option<(String, bool)>> = Mutex::new(None);
    let wanted = Some((prefs.material.clone(), prefs.dark));
    let mut shown = SHOWN.lock().unwrap_or_else(|e| e.into_inner());
    if *shown == wanted {
        return;
    }
    *shown = wanted;
    if let Some(window) = app.get_window("main") {
        // "Solid" is drawn by the interface; the backdrop underneath stays Mica.
        let effect = match (prefs.material.as_str(), prefs.dark) {
            ("acrylic", _) => Effect::Acrylic,
            ("micaAlt", true) => Effect::TabbedDark,
            ("micaAlt", false) => Effect::TabbedLight,
            (_, true) => Effect::MicaDark,
            (_, false) => Effect::MicaLight,
        };
        let _ = window.set_effects(None);
        let _ = window.set_effects(EffectsBuilder::new().effect(effect).build());
    }
}

#[tauri::command]
pub async fn clear_data(app: AppHandle) {
    if host(&app).is_err() {
        return;
    }
    with_core(&app, "host", |core, _| unsafe {
        let profile = core.cast::<ICoreWebView2_13>()?.Profile()?;
        profile
            .cast::<ICoreWebView2Profile2>()?
            .ClearBrowsingDataAll(&ClearBrowsingDataCompletedHandler::create(Box::new(|_| Ok(()))))
    });
}

#[tauri::command]
pub async fn download_action(app: AppHandle, id: u64, action: String) {
    let data = app.state::<Data>();
    let found = data
        .downloads
        .lock()
        .unwrap()
        .iter()
        .find(|d| d.id == id)
        .map(|d| (d.path.clone(), d.state.clone()));
    let Some((path, state)) = found else { return };
    match action.as_str() {
        "keep" if state == "review" => {
            if let Some(d) = data.downloads.lock().unwrap().iter_mut().find(|d| d.id == id) {
                d.state = "done".into();
            }
            data.dirty.store(true, Ordering::Relaxed);
            let _ = app.emit_to("ui", "downloads", ());
        }
        "delete" if state == "review" => {
            if std::fs::remove_file(&path).is_ok() || !std::path::Path::new(&path).exists() {
                data.downloads.lock().unwrap().retain(|d| d.id != id);
                data.dirty.store(true, Ordering::Relaxed);
                let _ = app.emit_to("ui", "downloads", ());
            }
        }
        // Nothing runs until it has been kept.
        "open" if state == "done" => drop(open::that_detached(path)),
        "folder" => drop(
            std::process::Command::new("explorer")
                .arg("/select,")
                .arg(path)
                .spawn(),
        ),
        "cancel" => drop(app.run_on_main_thread(move || {
            DOWNLOADS.with(|m| {
                if let Some(op) = m.borrow().get(&id) {
                    let _ = unsafe { op.Cancel() };
                }
            })
        })),
        "remove" => {
            data.downloads.lock().unwrap().retain(|d| d.id != id);
            data.dirty.store(true, Ordering::Relaxed);
            let _ = app.emit_to("ui", "downloads", ());
        }
        _ => {}
    }
}

/// Read a string that WebView2 hands back through an out pointer.
unsafe fn text(get: impl FnOnce(*mut PWSTR) -> windows::core::Result<()>) -> String {
    let mut p = PWSTR::null();
    match get(&mut p) {
        Ok(()) => take_pwstr(p),
        Err(_) => String::new(),
    }
}

pub fn host_of(url: &str) -> Option<String> {
    url.parse::<tauri::Url>()
        .ok()
        .filter(|u| u.scheme() == "https")
        .and_then(|u| u.host_str().map(String::from))
}

unsafe fn attach(
    app: &AppHandle,
    id: &str,
    private: bool,
    controller: &ICoreWebView2Controller,
    env: &ICoreWebView2Environment,
) -> windows::core::Result<()> {
    let core = controller.CoreWebView2()?;
    let mut token = 0i64;

    let mut browser = 0u32;
    core.BrowserProcessId(&mut browser)?;
    devtools::watch(app, browser);

    let settings = core.Settings()?;
    settings.SetIsStatusBarEnabled(true)?;
    if let Ok(s) = settings.cast::<ICoreWebView2Settings4>() {
        // Uni has its own vault.
        s.SetIsPasswordAutosaveEnabled(false)?;
        s.SetIsGeneralAutofillEnabled(!private)?;
    }
    let settings2 = settings.cast::<ICoreWebView2Settings2>()?;
    let default_agent = text(|p| settings2.UserAgent(p));

    let tab = id.to_string();
    let emit = {
        let app = app.clone();
        move |mut patch: serde_json::Value| {
            patch["id"] = json!(tab);
            let _ = app.emit_to("ui", "tab", patch);
        }
    };

    let e = emit.clone();
    core.add_NavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let url = text(|p| args.Uri(p));
            // The Web Store only offers installs to Chrome, so drop the Edge token there.
            let agent = if host_of(&url).as_deref() == Some(STORE_HOST) {
                default_agent.split(" Edg/").next().unwrap_or_default()
            } else {
                &default_agent
            };
            settings2.SetUserAgent(&HSTRING::from(agent))?;
            e(json!({ "loading": true }));
            Ok(())
        })),
        &mut token,
    )?;

    let (e, a) = (emit.clone(), app.clone());
    core.add_NavigationCompleted(
        &NavigationCompletedEventHandler::create(Box::new(move |view, args| {
            let (Some(view), Some(args)) = (view, args) else { return Ok(()) };
            let mut ok = BOOL::default();
            args.IsSuccess(&mut ok)?;
            let url = text(|p| view.Source(p));
            if ok.as_bool() && !private {
                a.state::<Data>()
                    .record_visit(&url, &text(|p| view.DocumentTitle(p)));
            }
            if host_of(&url).as_deref() == Some(STORE_HOST) {
                let ids = json!(extensions::installed_ids(&a));
                view.ExecuteScript(
                    &HSTRING::from(format!("window.__uniInstalled?.({ids})")),
                    None,
                )?;
            }
            e(json!({ "loading": false }));
            Ok(())
        })),
        &mut token,
    )?;

    let e = emit.clone();
    core.add_SourceChanged(
        &SourceChangedEventHandler::create(Box::new(move |view, _| {
            if let Some(view) = view {
                let url = text(|p| view.Source(p));
                if url != "about:blank" {
                    e(json!({ "url": url }));
                }
            }
            Ok(())
        })),
        &mut token,
    )?;

    let e = emit.clone();
    core.add_HistoryChanged(
        &HistoryChangedEventHandler::create(Box::new(move |view, _| {
            if let Some(view) = view {
                let (mut back, mut forward) = (BOOL::default(), BOOL::default());
                view.CanGoBack(&mut back)?;
                view.CanGoForward(&mut forward)?;
                e(json!({ "canBack": back.as_bool(), "canForward": forward.as_bool() }));
            }
            Ok(())
        })),
        &mut token,
    )?;

    let (e, a) = (emit.clone(), app.clone());
    core.add_DocumentTitleChanged(
        &DocumentTitleChangedEventHandler::create(Box::new(move |view, _| {
            if let Some(view) = view {
                let title = text(|p| view.DocumentTitle(p));
                if title != "about:blank" {
                    if !private {
                        a.state::<Data>().retitle(&text(|p| view.Source(p)), &title);
                    }
                    e(json!({ "title": title }));
                }
            }
            Ok(())
        })),
        &mut token,
    )?;

    if let Ok(v) = core.cast::<ICoreWebView2_15>() {
        let e = emit.clone();
        v.add_FaviconChanged(
            &FaviconChangedEventHandler::create(Box::new(move |view, _| {
                if let Some(v) = view.and_then(|v| v.cast::<ICoreWebView2_15>().ok()) {
                    e(json!({ "favicon": text(|p| v.FaviconUri(p)) }));
                }
                Ok(())
            })),
            &mut token,
        )?;
    }

    if let Ok(v) = core.cast::<ICoreWebView2_8>() {
        let e = emit.clone();
        v.add_IsDocumentPlayingAudioChanged(
            &IsDocumentPlayingAudioChangedEventHandler::create(Box::new(move |view, _| {
                if let Some(v) = view.and_then(|v| v.cast::<ICoreWebView2_8>().ok()) {
                    let mut on = BOOL::default();
                    v.IsDocumentPlayingAudio(&mut on)?;
                    e(json!({ "audible": on.as_bool() }));
                }
                Ok(())
            })),
            &mut token,
        )?;
        let e = emit.clone();
        v.add_IsMutedChanged(
            &IsMutedChangedEventHandler::create(Box::new(move |view, _| {
                if let Some(v) = view.and_then(|v| v.cast::<ICoreWebView2_8>().ok()) {
                    let mut muted = BOOL::default();
                    v.IsMuted(&mut muted)?;
                    e(json!({ "muted": muted.as_bool() }));
                }
                Ok(())
            })),
            &mut token,
        )?;
    }

    let a = app.clone();
    core.add_ContainsFullScreenElementChanged(
        &ContainsFullScreenElementChangedEventHandler::create(Box::new(move |view, _| {
            if let Some(view) = view {
                let mut full = BOOL::default();
                view.ContainsFullScreenElement(&mut full)?;
                if let Some(w) = a.get_window("main") {
                    let _ = w.set_fullscreen(full.as_bool());
                }
                let _ = a.emit_to("ui", "fullscreen", full.as_bool());
            }
            Ok(())
        })),
        &mut token,
    )?;

    let (a, tab_label) = (app.clone(), label(id));
    core.add_WebMessageReceived(
        &WebMessageReceivedEventHandler::create(Box::new(move |view, args| {
            let (Some(view), Some(args)) = (view, args) else { return Ok(()) };
            let source = text(|p| args.Source(p));
            let body = text(|p| args.WebMessageAsJson(p));
            let Ok(msg) = serde_json::from_str::<serde_json::Value>(&body) else {
                return Ok(());
            };
            if msg["uni"].as_str().is_some_and(|k| k.starts_with("pw-")) {
                if let Some(reply) = passwords::page_message(&a, &tab_label, &source, &msg, private) {
                    view.ExecuteScript(&HSTRING::from(reply), None)?;
                }
            } else {
                extensions::store_message(&a, &source, &body);
            }
            Ok(())
        })),
        &mut token,
    )?;

    // Shortcuts that belong to the browser, even while a page has focus.
    let a = app.clone();
    controller.add_AcceleratorKeyPressed(
        &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN;
            args.KeyEventKind(&mut kind)?;
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN {
                return Ok(());
            }
            let mut key = 0u32;
            args.VirtualKey(&mut key)?;
            let held = |vk: i32| GetKeyState(vk) < 0;
            let (ctrl, shift, alt) = (held(0x11), held(0x10), held(0x12));
            let name = match key {
                0x30..=0x39 | 0x41..=0x5A => char::from(key as u8).to_ascii_lowercase().to_string(),
                0x09 => "tab".into(),
                0xBC => ",".into(),
                0xDC => "\\".into(),
                _ => return Ok(()),
            };
            let ours = ctrl
                && !alt
                && if shift {
                    matches!(name.as_str(), "t" | "n" | "e" | "m" | "tab")
                } else {
                    "twlsdhje,\\123456789".contains(name.as_str()) || name == "tab"
                };
            if ours {
                args.SetHandled(true)?;
                let _ = a.emit_to("ui", "shortcut", json!({ "key": name, "shift": shift }));
            }
            Ok(())
        })),
        &mut token,
    )?;

    if let Ok(v) = core.cast::<ICoreWebView2_4>() {
        let (a, tab) = (app.clone(), id.to_string());
        v.add_DownloadStarting(
            &DownloadStartingEventHandler::create(Box::new(move |view, args| {
                // A tab opened only to fetch a file has nothing to show, so close it.
                // Its view must outlive the download, so it is only hidden until then.
                let blank = view.is_some_and(|v| text(|p| v.Source(p)) == "about:blank");
                if let Some(args) = args {
                    let op = args.DownloadOperation()?;
                    // SmartScreen holds programs until you choose to keep them, and only
                    // WebView2's own pop-up can ask. Everything else stays in Uni's list.
                    let program = is_program(&text(|p| op.ResultFilePath(p)));
                    let edge = EDGE_WARNINGS.load(Ordering::Relaxed);
                    let popup = program && edge;
                    args.SetHandled(!popup)?;
                    // The pop-up belongs to this page, so the page has to stay for it.
                    let spare = blank && !popup;
                    if spare {
                        let _ = a.emit_to("ui", "forget-tab", &tab);
                    }
                    track_download(&a, op, spare.then(|| label(&tab)), program && !edge)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
    }

    // Uni asks about programs itself, so the engine shouldn't also hold them for their type.
    // SmartScreen stays on; only this hold, which Uni's list can't answer, is lifted.
    if let Ok(v) = core.cast::<ICoreWebView2_26>() {
        v.add_SaveFileSecurityCheckStarting(
            &SaveFileSecurityCheckStartingEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    // Only for the files Uni goes on to ask about.
                    let path = text(|p| args.FilePath(p));
                    if !EDGE_WARNINGS.load(Ordering::Relaxed) && is_program(&path) {
                        args.SetSuppressDefaultPolicy(true)?;
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
    }

    // Every request is checked against the filter lists.
    core.AddWebResourceRequestedFilter(&HSTRING::from("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
    let env = env.clone();
    let count = Rc::new(std::cell::Cell::new(0u32));
    let (e, tally) = (emit.clone(), count.clone());
    let reported = Rc::new(std::cell::Cell::new(std::time::Instant::now()));
    core.add_WebResourceRequested(
        &WebResourceRequestedEventHandler::create(Box::new(move |view, args| {
            let (Some(view), Some(args)) = (view, args) else { return Ok(()) };
            let mut context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
            args.ResourceContext(&mut context)?;
            // Never block a page the user chose to open.
            if context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT {
                return Ok(());
            }
            let request = args.Request()?;
            let url = text(|p| request.Uri(p));
            let page = text(|p| view.Source(p));
            if !url.starts_with("http") && !url.starts_with("ws") || page.starts_with("chrome-extension") {
                return Ok(());
            }
            if adblock::should_block(&url, &page, kind(context), &text(|p| request.Method(p))) {
                let response = env.CreateWebResourceResponse(
                    None,
                    403,
                    &HSTRING::from("Blocked"),
                    &HSTRING::new(),
                )?;
                args.SetResponse(&response)?;
                tally.set(tally.get() + 1);
                if tally.get() == 1 || reported.get().elapsed() > Duration::from_millis(400) {
                    reported.set(std::time::Instant::now());
                    e(json!({ "blocked": tally.get() }));
                }
            }
            Ok(())
        })),
        &mut token,
    )?;

    let (e, total) = (emit.clone(), count.clone());
    core.add_NavigationCompleted(
        &NavigationCompletedEventHandler::create(Box::new(move |_, _| {
            e(json!({ "blocked": total.get() }));
            Ok(())
        })),
        &mut token,
    )?;

    let e = emit.clone();
    core.add_ContentLoading(
        &ContentLoadingEventHandler::create(Box::new(move |_, _| {
            count.set(0);
            e(json!({ "blocked": 0 }));
            Ok(())
        })),
        &mut token,
    )?;

    if let Ok(v) = core.cast::<ICoreWebView2_2>() {
        v.add_DOMContentLoaded(
            &DOMContentLoadedEventHandler::create(Box::new(|view, _| {
                if let Some(view) = view {
                    hide_ads(&view)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
    }
    Ok(())
}

fn kind(context: COREWEBVIEW2_WEB_RESOURCE_CONTEXT) -> &'static str {
    match context {
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_STYLESHEET => "stylesheet",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE => "image",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA => "media",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FONT => "font",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT => "script",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST => "xhr",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH => "fetch",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_WEBSOCKET => "websocket",
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_PING => "ping",
        _ => "other",
    }
}

/// One rule per selector, so a single bad one can't disable the rest.
unsafe fn hide(view: &ICoreWebView2, selectors: &[String]) -> windows::core::Result<()> {
    if selectors.is_empty() {
        return Ok(());
    }
    let script = format!(
        "(()=>{{const s=new CSSStyleSheet();for(const q of {}){{try{{s.insertRule(q+'{{display:none!important}}')}}catch{{}}}}document.adoptedStyleSheets=[...document.adoptedStyleSheets,s]}})()",
        json!(selectors)
    );
    view.ExecuteScript(&HSTRING::from(script), None)
}

unsafe fn hide_ads(view: &ICoreWebView2) -> windows::core::Result<()> {
    let page = text(|p| view.Source(p));
    if !page.starts_with("http") {
        return Ok(());
    }
    let Some((selectors, exceptions, generic_off)) = adblock::cosmetics(&page) else {
        return Ok(());
    };
    hide(view, &selectors)?;
    if generic_off {
        return Ok(());
    }
    // Generic rules are looked up by the classes and ids the page actually uses.
    let target = view.clone();
    view.ExecuteScript(
        &HSTRING::from(
            "(()=>{const c=new Set(),i=new Set();for(const e of document.querySelectorAll('[class],[id]')){e.classList.forEach(x=>c.add(x));if(e.id)i.add(e.id)}return [[...c],[...i]]})()",
        ),
        &ExecuteScriptCompletedHandler::create(Box::new(move |_, result| {
            let (classes, ids): (Vec<String>, Vec<String>) =
                serde_json::from_str(&result).unwrap_or_default();
            hide(&target, &adblock::generic_selectors(&classes, &ids, &exceptions))
        })),
    )
}

/// Files that run when opened.
fn is_program(path: &str) -> bool {
    std::path::Path::new(path).extension().is_some_and(|e| {
        [
            "exe", "msi", "msp", "msix", "msixbundle", "appx", "appxbundle", "appinstaller", "application",
            "bat", "cmd", "com", "scr", "pif", "cpl", "msc", "hta", "ps1", "psm1", "vbs", "vbe", "js", "jse",
            "wsf", "wsh", "jar", "reg", "inf", "lnk", "dll",
        ]
            .iter()
            .any(|x| e.eq_ignore_ascii_case(x))
    })
}

unsafe fn track_download(
    app: &AppHandle,
    op: ICoreWebView2DownloadOperation,
    spare_view: Option<String>,
    // Ask whether to keep it once it has arrived.
    review: bool,
) -> windows::core::Result<()> {
    let id = data::now();
    let path = text(|p| op.ResultFilePath(p));
    let mut total = 0i64;
    op.TotalBytesToReceive(&mut total)?;
    {
        let data = app.state::<Data>();
        data.downloads.lock().unwrap().insert(
            0,
            Download {
                id,
                name: PathBuf::from(&path)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                path,
                url: text(|p| op.Uri(p)),
                received: 0,
                total,
                state: "active".into(),
            },
        );
        data.dirty.store(true, Ordering::Relaxed);
    }
    let _ = app.emit_to("ui", "download-started", ());

    let update = {
        let app = app.clone();
        move |op: &ICoreWebView2DownloadOperation| -> windows::core::Result<()> {
            let mut received = 0i64;
            op.BytesReceived(&mut received)?;
            let mut state = COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS;
            op.State(&mut state)?;
            if state != COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS {
                if let Some(view) = spare_view.as_deref().and_then(|l| app.get_webview(l)) {
                    let _ = view.close();
                }
            }
            let data = app.state::<Data>();
            if let Some(d) = data.downloads.lock().unwrap().iter_mut().find(|d| d.id == id) {
                d.received = received;
                d.state = match state {
                    // The answer may already be in.
                    COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED if review && d.state != "done" => "review",
                    COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED => "done",
                    COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED => "failed",
                    _ => "active",
                }
                .into();
            }
            data.dirty.store(true, Ordering::Relaxed);
            let _ = app.emit_to("ui", "downloads", ());
            Ok(())
        }
    };
    let mut token = 0i64;
    let u = update.clone();
    op.add_BytesReceivedChanged(
        &BytesReceivedChangedEventHandler::create(Box::new(move |op, _| match op {
            Some(op) => u(&op),
            None => Ok(()),
        })),
        &mut token,
    )?;
    op.add_StateChanged(
        &StateChangedEventHandler::create(Box::new(move |op, _| match op {
            Some(op) => update(&op),
            None => Ok(()),
        })),
        &mut token,
    )?;
    DOWNLOADS.with(|m| m.borrow_mut().insert(id, op));
    Ok(())
}
