<img src="assets/logo.png" width="96" alt="">

# Uni

A Chromium browser for Windows with vertical tabs and Mica, built with Tauri, Rust and React.
It uses the WebView2 runtime that ships with Windows, so no Chromium source is ever downloaded or compiled.

## Run it

```
npm install
npm run app      # development, hot reload for the interface
npm run bundle   # release build and installer in src-tauri/target/release/bundle/nsis
```

Needs Node, Rust and the Visual Studio C++ build tools.

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+T / Ctrl+L | New tab / edit address |
| Ctrl+W, Ctrl+Shift+T | Close, reopen |
| Ctrl+Tab, Ctrl+1–9 | Switch tabs |
| Ctrl+Shift+N | Private tab |
| Ctrl+S | Hide the sidebar |
| Ctrl+D | Pin or unpin |
| Ctrl+\ | Split view |
| Ctrl+H, Ctrl+J, Ctrl+Shift+E, Ctrl+, | History, downloads, extensions, settings |
| Ctrl+F, Ctrl+P, Ctrl+R, F12 | Find, print, reload, developer tools |

## Features

- **Passwords:** stored in Uni's own vault, encrypted with Windows data protection for your account.
  Import a CSV from Chrome, Edge, Firefox, Bitwarden, LastPass or 1Password. Delete the CSV afterwards.
- **Blocking:** Brave's filter engine with EasyList, EasyPrivacy and uBlock Origin's lists (refreshed
  every four days), plus a YouTube module. The shield in the address bar switches it off per site.
- **Appearance:** any two colors, per space if you like, Mica / Mica Alt / Acrylic / solid,
  transparency, grain and grain size, sidebar side and width, spacing, corners and typeface.

## Layout

- `src/` — interface: `store.ts` (tabs, spaces, folders), `theme.ts` (appearance), `App.tsx`, `components/`
- `src-tauri/src/engine.rs` — one WebView2 view per tab and the events from it
- `src-tauri/src/adblock.rs`, `youtube.js` — blocking
- `src-tauri/src/passwords.rs`, `passwords.js` — vault and autofill
- `src-tauri/src/extensions.rs`, `store.js` — Chrome Web Store installs

Run the tests with `cargo test` in `src-tauri`. A development build started with `UNI_DATA_DIR`
set uses that folder instead of your real profile.

## Limits

- Extensions have no native toolbar. Their popups open in a side panel and can't tell which tab
  you're on, so per-site buttons inside a popup don't work. Content scripts run normally.
- Extensions installed from the store don't update themselves.
- Logins inside embedded frames aren't filled. Anyone using your unlocked Windows account can view
  saved passwords; there is no separate master password.
- YouTube changes its ads often, so that module may need updating.
- No account sync. Windows only.

## License

MIT. See [LICENSE](LICENSE). Filter lists are downloaded at run time and keep their own licenses.
