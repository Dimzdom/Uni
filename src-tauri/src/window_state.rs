//! Reopen the window the way it was left: size, place and whether it was maximized.
//!
//! Windows' own "placement" keeps the normal size even while maximized, and moves a
//! window back on screen if the monitor it was on has gone.

use crate::data::{write_atomic, Data};
use serde::{Deserialize, Serialize};
use std::fs;
use tauri::{Manager, Window};
use windows::Win32::{
    Foundation::RECT,
    UI::WindowsAndMessaging::{
        GetWindowPlacement, SetWindowPlacement, SW_HIDE, SW_SHOWMAXIMIZED, SW_SHOWMINIMIZED,
        WINDOWPLACEMENT, WPF_RESTORETOMAXIMIZED,
    },
};

#[derive(Serialize, Deserialize)]
struct Bounds {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    maximized: bool,
}

/// Apply the saved size and place to the still-hidden window.
/// Returns true if it should also be maximized.
pub fn restore(window: &Window) -> bool {
    let file = window.state::<Data>().dir.join("window.json");
    let saved: Option<Bounds> = fs::read(file)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok());
    let (Some(saved), Ok(hwnd)) = (saved, window.hwnd()) else {
        return false;
    };
    if saved.right - saved.left >= 400 && saved.bottom - saved.top >= 300 {
        let placement = WINDOWPLACEMENT {
            length: size_of::<WINDOWPLACEMENT>() as u32,
            showCmd: SW_HIDE.0 as u32,
            rcNormalPosition: RECT {
                left: saved.left,
                top: saved.top,
                right: saved.right,
                bottom: saved.bottom,
            },
            ..Default::default()
        };
        let _ = unsafe { SetWindowPlacement(hwnd, &placement) };
    }
    saved.maximized
}

pub fn save(window: &Window) {
    // A page in full screen isn't a size worth remembering.
    if window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let Ok(hwnd) = window.hwnd() else { return };
    let mut placement = WINDOWPLACEMENT {
        length: size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    if unsafe { GetWindowPlacement(hwnd, &mut placement) }.is_err() {
        return;
    }
    let shown = placement.showCmd;
    let rect = placement.rcNormalPosition;
    let bounds = Bounds {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        maximized: shown == SW_SHOWMAXIMIZED.0 as u32
            || (shown == SW_SHOWMINIMIZED.0 as u32 && placement.flags.contains(WPF_RESTORETOMAXIMIZED)),
    };
    if let Ok(bytes) = serde_json::to_vec(&bounds) {
        let _ = write_atomic(&window.state::<Data>().dir.join("window.json"), &bytes);
    }
}
