mod adblock;
mod data;
mod default_browser;
mod devtools;
mod engine;
mod extensions;
mod hello;
mod market;
mod mods;
mod passwords;
mod pip;
mod updater;
mod window_state;

use tauri::{
    webview::WebviewBuilder,
    window::{Color, Effect, EffectsBuilder, WindowBuilder},
    Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WindowEvent,
};

pub fn run() {
    let handler: Box<dyn Fn(tauri::ipc::Invoke) -> bool + Send + Sync> =
        Box::new(tauri::generate_handler![
            engine::layout,
            engine::set_cover,
            engine::tab_navigate,
            engine::tab_action,
            engine::tab_close,
            engine::tab_sleep,
            engine::snapshot,
            engine::set_prefs,
            engine::clear_data,
            engine::download_action,
            data::load_state,
            data::save_state,
            data::history_query,
            data::history_delete,
            data::suggest,
            data::downloads,
            extensions::ext_list,
            extensions::ext_set_enabled,
            extensions::ext_remove,
            extensions::ext_confirm,
            extensions::ext_load_unpacked,
            startup_url,
            adblock::ads_status,
            adblock::ads_update,
            passwords::pw_list,
            passwords::pw_reveal,
            passwords::pw_add,
            passwords::pw_delete,
            passwords::pw_answer,
            passwords::pw_import,
            passwords::pw_export,
            passwords::pw_update,
            passwords::pw_status,
            passwords::pw_unlock,
            passwords::pw_lock,
            passwords::pw_set_pin,
            devtools::devtools_close,
            engine::tab_pip,
            mods::mods_list,
            mods::mods_set,
            mods::mods_pref,
            mods::mods_disable_all,
            mods::mods_reload,
            mods::mods_install,
            mods::mods_remove,
            mods::mods_create,
            mods::mods_open_folder,
            market::market_list,
            market::market_install,
            market::mods_publish,
            default_browser::default_status,
            default_browser::default_request,
            updater::update_check,
            updater::update_install,
        ]);

    // Development builds can use a throwaway profile, alongside a running Uni.
    let scratch = cfg!(debug_assertions)
        .then(|| std::env::var_os("UNI_DATA_DIR"))
        .flatten()
        .map(std::path::PathBuf::from);

    let mut builder = tauri::Builder::default();
    if scratch.is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(url) = web_arg(args.into_iter()) {
                let _ = app.emit_to("ui", "open-url", url);
            }
            if let Some(w) = app.get_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::Pending::default())
        // Web pages and extensions must never reach app commands.
        .invoke_handler(move |invoke| {
            if invoke.message.webview_ref().label() != "ui" {
                invoke.resolver.reject("forbidden");
                return true;
            }
            handler(invoke)
        })
        .setup(move |app| {
            // Keeps Uni listed in Windows' default apps, with the right path after an update.
            #[cfg(not(debug_assertions))]
            let _ = default_browser::register();

            let dir = match &scratch {
                Some(dir) => dir.clone(),
                None => app.path().app_local_data_dir()?,
            };
            std::fs::create_dir_all(&dir)?;
            let store = data::Data::open(dir.clone());
            app.manage(passwords::Vault::open(&store));
            app.manage(store);
            app.manage(engine::Engine::default());
            mods::rebuild(app.handle());

            let window = WindowBuilder::new(app, "main")
                .title("Uni")
                .inner_size(1360.0, 860.0)
                .min_inner_size(760.0, 480.0)
                .decorations(false)
                .transparent(true)
                .shadow(true)
                // Without this Windows paints an opaque white surface over Mica.
                .no_redirection_bitmap(true)
                .effects(EffectsBuilder::new().effect(Effect::Mica).build())
                .center()
                .visible(false)
                .build()?;
            let maximized = window_state::restore(&window);

            // The interface has its own browser profile so extensions can't touch it.
            let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
            window.add_child(
                WebviewBuilder::new("ui", WebviewUrl::App("index.html".into()))
                    .data_directory(dir.join("ui-profile"))
                    .transparent(true)
                    .background_color(Color(0, 0, 0, 0))
                    .browser_accelerator_keys(false)
                    .zoom_hotkeys_enabled(false)
                    // The interface can reach passwords, so only development builds may inspect it.
                    .devtools(cfg!(debug_assertions))
                    .disable_drag_drop_handler()
                    .auto_resize(),
                LogicalPosition::new(0.0, 0.0),
                LogicalSize::new(size.width, size.height),
            )?;

            // Show, then maximize: maximizing a hidden window would lose its normal size.
            // Both come after the interface exists so it follows the window.
            window.show()?;
            if maximized {
                window.maximize()?;
            }
            data::start_autosave(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // Restoring doesn't always report a resize, but it does bring focus.
            WindowEvent::Resized(_) | WindowEvent::Focused(_) if window.label() == "main" => {
                engine::minimized(window.app_handle(), window.is_minimized().unwrap_or(false));
            }
            WindowEvent::CloseRequested { .. } if window.label() == "main" => {
                window_state::save(window);
                window.state::<data::Data>().flush();
                window.app_handle().exit(0);
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("error while running Uni");
}

/// A web address, or a local page that Windows asked Uni to open.
fn web_arg(args: impl Iterator<Item = String>) -> Option<String> {
    args.into_iter().find_map(|a| {
        if a.starts_with("http://") || a.starts_with("https://") {
            return Some(a);
        }
        let path = std::path::Path::new(&a);
        let page = path.extension().is_some_and(|e| {
            ["htm", "html", "shtml", "xhtml"].iter().any(|x| e.eq_ignore_ascii_case(x))
        });
        (page && path.is_file()).then(|| tauri::Url::from_file_path(path).ok().map(String::from))?
    })
}

#[tauri::command]
fn startup_url() -> Option<String> {
    web_arg(std::env::args().skip(1))
}
