//! Windows Hello: the PIN, fingerprint or face the user signs in to Windows with.

use tauri::{AppHandle, Manager};
use windows::{
    core::{factory, HSTRING},
    Security::Credentials::UI::{
        UserConsentVerificationResult, UserConsentVerifier, UserConsentVerifierAvailability,
    },
    Win32::System::WinRT::IUserConsentVerifierInterop,
};
use windows_future::IAsyncOperation;

pub fn available() -> bool {
    UserConsentVerifier::CheckAvailabilityAsync()
        .and_then(|op| op.join())
        .is_ok_and(|a| a == UserConsentVerifierAvailability::Available)
}

/// Blocks while Windows asks. Never call this on the UI thread.
pub fn verify(app: &AppHandle, reason: &str) -> Result<(), String> {
    let window = app.get_window("main").ok_or("No window.")?;
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    let result = factory::<UserConsentVerifier, IUserConsentVerifierInterop>()
        .and_then(|interop| unsafe {
            interop.RequestVerificationForWindowAsync::<IAsyncOperation<UserConsentVerificationResult>>(
                hwnd,
                &HSTRING::from(reason),
            )
        })
        .and_then(|op| op.join())
        .map_err(|e| format!("Windows Hello isn't available: {e}"))?;
    match result {
        UserConsentVerificationResult::Verified => Ok(()),
        _ => Err("Windows didn't confirm it's you.".into()),
    }
}
