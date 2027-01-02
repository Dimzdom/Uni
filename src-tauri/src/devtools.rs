//! Docks DevTools inside Uni's window.
//!
//! WebView2 only knows how to open DevTools as a separate window, so we wait for that
//! window to appear and adopt it. This covers F12, "Inspect" and the menu alike,
//! without opening a remote-debugging port that other programs could use.

use std::{
    collections::HashSet,
    sync::{LazyLock, Mutex, OnceLock},
};
use crate::engine::{cut, Cover};
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager};
use windows::core::w;
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
    Graphics::Gdi::{CreateRectRgn, SetWindowRgn},
    UI::{
        Accessibility::{SetWinEventHook, HWINEVENTHOOK},
        Input::KeyboardAndMouse::SetFocus,
        Shell::{DefSubclassProc, SetWindowSubclass},
        WindowsAndMessaging::*,
    },
};

static APP: OnceLock<AppHandle> = OnceLock::new();
/// Engine processes already being watched. A new one appears if the last page closes.
static HOOKED: LazyLock<Mutex<HashSet<u32>>> = LazyLock::new(Default::default);
static DOCKED: LazyLock<Mutex<HashSet<isize>>> = LazyLock::new(Default::default);

#[derive(Deserialize, Clone)]
pub struct Dock {
    hwnd: isize,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// Watch the web engine's process for DevTools windows. Call on the UI thread.
pub fn watch(app: &AppHandle, browser_pid: u32) {
    let _ = APP.set(app.clone());
    if HOOKED.lock().unwrap_or_else(|e| e.into_inner()).insert(browser_pid) {
        unsafe {
            SetWinEventHook(
                EVENT_OBJECT_DESTROY,
                EVENT_OBJECT_NAMECHANGE,
                None,
                Some(on_window),
                browser_pid,
                0,
                WINEVENT_OUTOFCONTEXT,
            );
        }
    }
}

unsafe extern "system" fn on_window(
    _: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    object: i32,
    child: i32,
    _: u32,
    _: u32,
) {
    if object != OBJID_WINDOW.0 || child != 0 || hwnd.is_invalid() {
        return;
    }
    let Some(app) = APP.get() else { return };
    let id = hwnd.0 as isize;
    let mut docked = DOCKED.lock().unwrap_or_else(|e| e.into_inner());
    if event == EVENT_OBJECT_DESTROY {
        crate::pip::window_closed(id);
        if docked.remove(&id) {
            let _ = app.emit_to("ui", "devtools-closed", id);
        }
        return;
    }
    if (event != EVENT_OBJECT_SHOW && event != EVENT_OBJECT_NAMECHANGE) || docked.contains(&id) {
        return;
    }
    let mut class = [0u16; 64];
    let len = GetClassNameW(hwnd, &mut class) as usize;
    if String::from_utf16_lossy(&class[..len]) != "Chrome_WidgetWin_1" || !IsWindowVisible(hwnd).as_bool() {
        return;
    }
    let mut title = [0u16; 16];
    let len = GetWindowTextW(hwnd, &mut title) as usize;
    if !String::from_utf16_lossy(&title[..len]).starts_with("DevTools") {
        drop(docked);
        crate::pip::size_window(hwnd);
        return;
    }
    let Some(main) = app.get_window("main").and_then(|w| w.hwnd().ok()) else { return };
    docked.insert(id);
    drop(docked);

    let _ = ShowWindow(hwnd, SW_HIDE);
    let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
    let frame = WS_POPUP.0 | WS_CAPTION.0 | WS_THICKFRAME.0 | WS_SYSMENU.0 | WS_MINIMIZEBOX.0 | WS_MAXIMIZEBOX.0;
    SetWindowLongPtrW(hwnd, GWL_STYLE, ((style & !frame) | WS_CHILD.0 | WS_CLIPSIBLINGS.0) as isize);
    let _ = SetParent(hwnd, Some(main));
    let _ = SetWindowSubclass(main, Some(on_main), 1, 0);
    let _ = app.emit_to("ui", "devtools-opened", id);
}

/// A window that has become a child is never "activated", so clicking in DevTools would not
/// give it the keyboard. The main window hears about clicks in its children; pass focus on.
unsafe extern "system" fn on_main(
    main: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    let button = (wparam.0 & 0xffff) as u32;
    if message == WM_PARENTNOTIFY && matches!(button, WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN) {
        let at = POINT { x: (lparam.0 & 0xffff) as i16 as i32, y: (lparam.0 >> 16) as i16 as i32 };
        let hit = ChildWindowFromPointEx(main, at, CWP_SKIPINVISIBLE);
        if DOCKED.lock().unwrap_or_else(|e| e.into_inner()).contains(&(hit.0 as isize)) {
            let view = FindWindowExW(Some(hit), None, w!("Chrome_RenderWidgetHostHWND"), None);
            let _ = SetFocus(Some(hit));
            if let Ok(view) = view {
                let _ = SetFocus(Some(view));
            }
        }
    }
    DefSubclassProc(main, message, wparam, lparam)
}

/// Show the panels the interface asked for and hide the rest. Call on the UI thread.
pub fn arrange(docks: &[Dock], cover: Option<Cover>, scale: f64) {
    let docked = DOCKED.lock().unwrap_or_else(|e| e.into_inner()).clone();
    for id in docked {
        let hwnd = HWND(id as *mut _);
        unsafe {
            match docks.iter().find(|d| d.hwnd == id) {
                Some(d) => {
                    let px = |n: f64| (n * scale).round() as i32;
                    let (side, top) = frame(hwnd);
                    let (w, h) = (px(d.w), px(d.h));
                    let _ = SetWindowPos(
                        hwnd,
                        Some(HWND_TOP),
                        px(d.x) - side,
                        px(d.y) - top,
                        w + side * 2,
                        h + top + side,
                        SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED,
                    );
                    // Clip away the title bar and border the window draws for itself.
                    let region = CreateRectRgn(side, top, side + w, top + h);
                    if let Some(cover) = cover {
                        cut(region, cover, scale, px(d.x) - side, px(d.y) - top);
                    }
                    SetWindowRgn(hwnd, Some(region), true);
                }
                None => {
                    let _ = ShowWindow(hwnd, SW_HIDE);
                }
            }
        }
    }
}

/// How far the window's content sits from its left and top edges.
unsafe fn frame(hwnd: HWND) -> (i32, i32) {
    let (mut outer, mut inner) = (RECT::default(), RECT::default());
    let found = FindWindowExW(Some(hwnd), None, w!("Chrome_RenderWidgetHostHWND"), None)
        .is_ok_and(|view| GetWindowRect(view, &mut inner).is_ok());
    if !found || GetWindowRect(hwnd, &mut outer).is_err() {
        return (0, 0);
    }
    ((inner.left - outer.left).clamp(0, 24), (inner.top - outer.top).clamp(0, 64))
}

#[tauri::command]
pub fn devtools_close(hwnd: isize) {
    if DOCKED.lock().unwrap_or_else(|e| e.into_inner()).contains(&hwnd) {
        unsafe {
            let _ = PostMessageW(Some(HWND(hwnd as *mut _)), WM_CLOSE, WPARAM(0), LPARAM(0));
        }
    }
}
