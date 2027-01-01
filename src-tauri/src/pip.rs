//! Picture in picture, by hand or automatically when a playing video goes out of sight.
//!
//! The floating window is the engine's own, so it can be dragged and resized freely.
//! Uni only chooses the size it starts at.

use serde_json::{json, Value};
use std::{
    collections::HashSet,
    sync::{LazyLock, Mutex, RwLock},
};
use webview2_com::{CallDevToolsProtocolMethodCompletedHandler, Microsoft::Web::WebView2::Win32::ICoreWebView2};
use windows::{
    core::HSTRING,
    Win32::{
        Foundation::{HWND, RECT},
        UI::{HiDpi::GetDpiForWindow, WindowsAndMessaging::*},
    },
};

/// Starting width in logical pixels; 0 leaves it to the engine.
static WIDTH: RwLock<i32> = RwLock::new(0);
static AUTO: RwLock<bool> = RwLock::new(true);
static SIZED: LazyLock<Mutex<HashSet<isize>>> = LazyLock::new(Default::default);

pub fn configure(auto: bool, size: &str) {
    *AUTO.write().unwrap() = auto;
    *WIDTH.write().unwrap() = match size {
        "small" => 360,
        "medium" => 520,
        "large" => 720,
        _ => 0,
    };
}

pub fn automatic() -> bool {
    *AUTO.read().unwrap()
}

/// The largest video that fits `test`.
const PICK: &str = "const pick=(test)=>[...document.querySelectorAll('video')].filter(v=>v.readyState>1&&test(v))
  .sort((a,b)=>b.offsetWidth*b.offsetHeight-a.offsetWidth*a.offsetHeight)[0];";

pub fn toggle_script() -> String {
    format!(
        "(async()=>{{{PICK}
        if(document.pictureInPictureElement){{await document.exitPictureInPicture();return 'out'}}
        const v=pick(v=>!v.paused&&v.offsetWidth>0)||pick(()=>true);
        if(!v)return 'none';
        v.disablePictureInPicture=false;await v.requestPictureInPicture();return 'in'}})()"
    )
}

/// Only a video you can hear and see counts, so muted previews and adverts don't pop out.
pub fn enter_script() -> String {
    format!(
        "(async()=>{{{PICK}
        if(document.pictureInPictureElement)return;
        const v=pick(v=>!v.paused&&!v.ended&&!v.muted&&v.volume>0&&v.offsetWidth>=200);
        if(!v)return;
        v.disablePictureInPicture=false;await v.requestPictureInPicture();window.__uniAutoPip=v}})()"
    )
}

pub const LEAVE_SCRIPT: &str = "(()=>{const v=window.__uniAutoPip;window.__uniAutoPip=null;
  if(v&&document.pictureInPictureElement===v)document.exitPictureInPicture()})()";

/// Run a script as though the user had just clicked, which picture in picture requires.
pub unsafe fn run(
    core: &ICoreWebView2,
    script: &str,
    done: impl FnOnce(Value) + 'static,
) -> windows::core::Result<()> {
    let params = json!({ "expression": script, "userGesture": true, "awaitPromise": true, "returnByValue": true });
    core.CallDevToolsProtocolMethod(
        &HSTRING::from("Runtime.evaluate"),
        &HSTRING::from(params.to_string()),
        &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |_, reply| {
            let reply: Value = serde_json::from_str(&reply).unwrap_or_default();
            done(reply["result"]["value"].clone());
            Ok(())
        })),
    )
}

/// Give a newly shown picture-in-picture window the chosen size, keeping its
/// bottom-right corner where the engine put it.
pub unsafe fn size_window(hwnd: HWND) {
    // The floating window is the only always-on-top, resizable window the engine owns.
    let topmost = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0;
    let resizable = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32 & WS_THICKFRAME.0 != 0;
    let width = *WIDTH.read().unwrap();
    if !topmost || !resizable || width == 0 {
        return;
    }
    let mut r = RECT::default();
    if GetWindowRect(hwnd, &mut r).is_err() || r.right - r.left < 100 {
        return;
    }
    if !SIZED.lock().unwrap().insert(hwnd.0 as isize) {
        return;
    }
    let w = width * GetDpiForWindow(hwnd) as i32 / 96;
    let h = w * (r.bottom - r.top) / (r.right - r.left);
    let _ = SetWindowPos(hwnd, None, r.right - w, r.bottom - h, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
}

pub fn window_closed(hwnd: isize) {
    SIZED.lock().unwrap().remove(&hwnd);
}
