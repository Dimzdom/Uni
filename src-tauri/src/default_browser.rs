//! Telling Windows that Uni is a browser.
//!
//! Windows only offers an app as the default browser if it has registered what it can open.
//! Everything here is per user, so it needs no administrator rights. Windows doesn't let an app
//! make itself the default, so the last step is the user's, on a Settings page Uni opens.

use windows::{
    core::{HSTRING, PCWSTR},
    Win32::{
        System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ},
        UI::Shell::{
            AssocQueryStringW, SHChangeNotify, ASSOCF_IS_PROTOCOL, ASSOCSTR_EXECUTABLE,
            SHCNE_ASSOCCHANGED, SHCNF_IDLIST,
        },
    },
};

const PROG: &str = "UniHTML";
const CLIENT: &str = "Software\\Clients\\StartMenuInternet\\Uni";

/// Every value Windows needs, as (key, name, data). An empty name is the key's default value.
fn entries(exe: &str) -> Vec<(String, &'static str, String)> {
    let icon = format!("{exe},0");
    let open = format!("\"{exe}\" \"%1\"");
    let class = format!("Software\\Classes\\{PROG}");
    let able = format!("{CLIENT}\\Capabilities");
    let mut all = vec![
        (class.clone(), "", "Uni Web Document".into()),
        (class.clone(), "URL Protocol", String::new()),
        (format!("{class}\\DefaultIcon"), "", icon.clone()),
        (format!("{class}\\shell\\open\\command"), "", open),
        (format!("{class}\\Application"), "ApplicationName", "Uni".into()),
        (format!("{class}\\Application"), "ApplicationIcon", icon.clone()),
        (CLIENT.into(), "", "Uni".into()),
        (format!("{CLIENT}\\DefaultIcon"), "", icon.clone()),
        (format!("{CLIENT}\\shell\\open\\command"), "", format!("\"{exe}\"")),
        (able.clone(), "ApplicationName", "Uni".into()),
        (able.clone(), "ApplicationDescription", "A calm, fast browser for Windows.".into()),
        (able.clone(), "ApplicationIcon", icon),
        (format!("{able}\\StartMenu"), "StartMenuInternet", "Uni".into()),
    ];
    for scheme in ["http", "https"] {
        all.push((format!("{able}\\URLAssociations"), scheme, PROG.into()));
    }
    for extension in [".htm", ".html", ".shtml", ".xhtml"] {
        all.push((format!("{able}\\FileAssociations"), extension, PROG.into()));
    }
    // Last, so Windows never sees a half-written application.
    all.push(("Software\\RegisteredApplications".into(), "Uni", able));
    all
}

pub fn register() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    for (key, name, data) in entries(&exe.display().to_string()) {
        let wide: Vec<u16> = data.encode_utf16().chain([0]).collect();
        let written = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                &HSTRING::from(key),
                &HSTRING::from(name),
                REG_SZ.0,
                Some(wide.as_ptr().cast()),
                (wide.len() * 2) as u32,
            )
        };
        written.ok().map_err(|e| format!("Couldn't register Uni with Windows: {e}"))?;
    }
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    Ok(())
}

/// Whether web links currently open in this copy of Uni.
#[tauri::command]
pub fn default_status() -> bool {
    let mut buffer = [0u16; 1024];
    let mut length = buffer.len() as u32;
    let found = unsafe {
        AssocQueryStringW(
            ASSOCF_IS_PROTOCOL,
            ASSOCSTR_EXECUTABLE,
            &HSTRING::from("https"),
            PCWSTR::null(),
            Some(windows::core::PWSTR(buffer.as_mut_ptr())),
            &mut length,
        )
    };
    let Ok(exe) = std::env::current_exe() else { return false };
    found.is_ok()
        && String::from_utf16_lossy(&buffer[..(length as usize).saturating_sub(1)])
            .eq_ignore_ascii_case(&exe.display().to_string())
}

/// Register, then open Uni's page in Windows Settings, where the user confirms.
#[tauri::command]
pub fn default_request() -> Result<(), String> {
    register()?;
    open::that("ms-settings:defaultapps?registeredAppUser=Uni").map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registers_links_and_pages_with_a_quoted_command() {
        let all = entries("C:\\Program Files\\Uni\\uni.exe");
        let value = |key: &str, name: &str| {
            all.iter().find(|e| e.0.ends_with(key) && e.1 == name).map(|e| e.2.as_str())
        };
        assert_eq!(value("UniHTML\\shell\\open\\command", ""), Some("\"C:\\Program Files\\Uni\\uni.exe\" \"%1\""));
        assert_eq!(value("URLAssociations", "https"), Some(PROG));
        assert_eq!(value("FileAssociations", ".html"), Some(PROG));
        assert_eq!(value("RegisteredApplications", "Uni"), Some("Software\\Clients\\StartMenuInternet\\Uni\\Capabilities"));
    }
}
