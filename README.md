<p align="center">
  <img src="assets/logo.png" width="112" alt="Uni logo">
</p>

<h1 align="center">Uni</h1>

<p align="center">
  A calm, fast browser for Windows that you can make your own.<br>
  Chromium inside, Mica outside, built with Tauri, Rust and React.
</p>

<p align="center">
  <a href="https://dimzdom.github.io/Uni/"><b>Website</b></a> &nbsp;&nbsp;
  <a href="https://github.com/Dimzdom/Uni/releases/latest/download/Uni-setup.exe"><b>Download for Windows</b></a> &nbsp;&nbsp;
  <a href="https://github.com/Dimzdom/Uni-Mods"><b>Mods</b></a>
</p>

![Uni showing an article, with favorites, a folder and pinned tabs in the sidebar](docs/images/browsing.jpg)

> **Help wanted:** Uni is Windows only, and we'd love a macOS version. If you have a Mac, or want to
> contribute anything else, start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Contents

- [What you get](#what-you-get)
- [Screenshots](#screenshots)
- [Install](#install)
- [Using Uni](#using-uni)
- [Mods](#mods)
- [Privacy and security](#privacy-and-security)
- [Building from source](#building-from-source)
- [How it works](#how-it-works)
- [Contributing](#contributing)
- [Limits](#limits)

## What you get

Uni uses the WebView2 engine that ships with Windows, so no Chromium source is downloaded or
compiled, and the installer is only a few megabytes.

| | |
| --- | --- |
| **Tabs your way** | Vertical or horizontal, with spaces, folders, pinned tabs, favorites and split view. |
| **Chrome Web Store** | Install extensions with the “Add to Uni” button. |
| **Blocking built in** | Brave's filter engine with EasyList, EasyPrivacy and uBlock Origin's lists, including YouTube video ads. |
| **Passwords** | An encrypted vault with CSV import and export, and an optional Windows PIN lock. |
| **Picture in picture** | A playing video floats when you switch away, and comes back when you return. |
| **Mods** | Restyle the browser or change websites. Write your own, or get them from the marketplace. |
| **Appearance** | Any two colors, per space if you like. Mica, Mica Alt, Acrylic or solid, transparency, grain, layout and typeface. |
| **Developer tools** | Docked inside the window, at the bottom or on the right. |

## Screenshots

| New tab | Horizontal tabs |
| --- | --- |
| ![New tab page with the clock, search bar and favorites over Uni's orbit](docs/images/newtab.jpg) | ![Tabs across the top of the window](docs/images/horizontal.jpg) |

| Appearance | Developer tools |
| --- | --- |
| ![Appearance settings with layout and color controls](docs/images/appearance.jpg) | ![Developer tools docked under a page](docs/images/devtools.jpg) |

| Mods | Marketplace |
| --- | --- |
| ![The installed mods list](docs/images/mods.jpg) | ![Downloading a mod, with its safety warning and report count](docs/images/marketplace.jpg) |

| Passwords |
| --- |
| ![The saved passwords list](docs/images/passwords.jpg) |

| First launch | Setup |
| --- | --- |
| ![Welcome screen](docs/images/welcome.jpg) | ![Choosing colors during setup, with a live preview](docs/images/setup.jpg) |

## Install

Uni runs on Windows 10 and 11. Download
[Uni-setup.exe](https://github.com/Dimzdom/Uni/releases/latest/download/Uni-setup.exe) and run it. It
isn’t code signed, so if Windows SmartScreen appears, choose **More info**, then **Run anyway**.

To open links in Uni, go to **Settings → Browsing → Make Uni default**, then press **Set default** in
the Windows page that opens.

Uni keeps itself up to date: it downloads new releases from GitHub, checks their signature, and shows
an **Update** button when one is ready. You can turn this off under **Settings → Browsing**.

## Using Uni

### Tabs and spaces

- **Favorites** (the tiles at the top) are shared by every space. **Pinned tabs** belong to one space
  and can be grouped into folders. Everything else is for today.
- Closing a favorite or pinned tab keeps it in place and frees its memory. A dot marks the ones that
  are open.
- Drag tabs between sections to favorite or pin them.
- **Settings → Browsing → Reopen tabs on startup** decides whether today's tabs return.
- Background tabs go to sleep after a while to save memory.

### Picture in picture

Use the button in the address bar, or a tab's right-click menu. With **Automatic** on, a video with
sound pops out when you switch tabs or minimize, and returns when you come back. Drag the window's
edges to resize it, and pick its starting size in **Settings → Browsing**.

### Passwords

Uni offers to save logins, and fills them when you click a sign-in box. Manage them under
**Settings → Passwords**. Import a CSV from Chrome, Edge, Firefox, Bitwarden, LastPass or 1Password,
or export one. CSV files are plain text, so delete them afterwards. **Require Windows PIN** asks
Windows Hello before passwords are shown, changed or filled.

### Keyboard shortcuts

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
| Ctrl+Shift+M | Turn all mods off |
| Ctrl+F, Ctrl+P, Ctrl+R, F12 | Find, print, reload, developer tools |

## Mods

A mod is a folder with a `mod.json` and the files it names. It can restyle Uni (CSS only), change
websites (CSS and JavaScript), and offer its own settings. Everything is under **Settings → Mods**:

- **Installed:** turn mods on and off, change their settings, or **Create a mod** by giving it a name.
- **Marketplace:** mods other people published to [Uni-Mods](https://github.com/Dimzdom/Uni-Mods).
  Before downloading you see a warning, a link to the code, and how often the mod and its author have
  been reported.
- **Guide:** how to write one. The [full guide](https://github.com/Dimzdom/Uni-Mods/blob/main/GUIDE.md)
  also covers publishing.

To share a mod, press **Publish** on it, choose a username, add up to three pictures, and submit the
issue Uni opens on GitHub. Your username is tied to your GitHub account and your PC.

## Privacy and security

- History, sessions and passwords stay on your PC. Uni has no account, sync or telemetry of its own.
  Microsoft's WebView2 engine has its own behavior, including SmartScreen checks.
- Search suggestions send what you type to Google, and can be switched off.
- The marketplace is read from GitHub when you open it. Publishing makes your username, GitHub
  account name and a one-way code for your PC public.
- With automatic updates on, Uni asks GitHub for the latest release when it starts and every few
  hours.
- Filter lists are downloaded from their publishers and refreshed every four days.
- Passwords are encrypted with Windows data protection for your account. There is no master password.
  The PIN lock is a screen in Uni, not extra encryption, so other programs running as you are not
  held back by it.
- The interface runs in its own browser profile, so websites and extensions can't call into it.
- Mods can't run code in Uni's interface, and their styles can't load anything from the network.
  A mod with page scripts can read and change the sites it matches, including what you type there.
  Only add mods you trust.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org). Current releases are not signed yet; signing is being
applied for. Committer, reviewer and approver: [Dimzdom](https://github.com/Dimzdom).

[Privacy policy](https://dimzdom.github.io/Uni/privacy.html)

## Downloads

Uni asks before keeping a downloaded program. If you prefer Edge’s own pop-up, choose it under
**Settings → Browsing → Download warnings**.

## Building from source

You need [Node.js](https://nodejs.org), [Rust](https://rustup.rs) and the Visual Studio C++ build
tools. WebView2 is already part of current Windows.

```
git clone https://github.com/Dimzdom/Uni.git
cd Uni
npm install
npm run app      # development, with hot reload for the interface
npm run bundle   # release build and installer
npm run site     # the website, in site/
```

Run the tests with `cargo test` in `src-tauri`. A development build started with `UNI_DATA_DIR`
set uses that folder instead of your real profile.

## How it works

The window holds one small webview for Uni's own interface and one WebView2 view per tab, which Rust
positions over it.

| Path | What's there |
| --- | --- |
| `src/` | The interface: `store.ts` (tabs, spaces, settings), `theme.ts`, `App.tsx`, `components/` |
| `src-tauri/src/engine.rs` | Tab views and the events from them |
| `src-tauri/src/adblock.rs`, `youtube.js` | Blocking |
| `src-tauri/src/passwords.rs`, `passwords.js`, `hello.rs` | Vault, autofill and Windows Hello |
| `src-tauri/src/extensions.rs`, `store.js` | Chrome Web Store installs |
| `src-tauri/src/mods.rs`, `mods/` | The mod loader and the bundled mods |
| `src-tauri/src/market.rs` | The marketplace |
| `src-tauri/src/default_browser.rs` | Registering as a browser |
| `src-tauri/src/updater.rs` | Signed updates from GitHub releases |
| `site/` | The website |
| `.github/workflows/` | Builds the release installer and deploys the website |
| `src-tauri/src/pip.rs` | Picture in picture |
| `src-tauri/src/devtools.rs`, `window_state.rs` | Docked developer tools and window memory |

## Releasing

Set the same version in `src-tauri/tauri.conf.json`, `Cargo.toml` and `package.json`, commit, then push
a matching tag such as `v0.3.0`. The release workflow builds and signs the installer with the
`TAURI_SIGNING_PRIVATE_KEY` secret. A fork needs its own key (`npx tauri signer generate`) and its own
`pubkey` and `endpoints` in `tauri.conf.json`.

## Contributing

Bug reports, fixes and ideas are welcome, and a **macOS port** most of all.
[CONTRIBUTING.md](CONTRIBUTING.md) says where to start.

## Limits

- Windows only, with no sync between devices.
- Extensions have no native toolbar. Their popups open in a side panel and can't tell which tab
  you're on, so per-site buttons inside a popup don't work. Content scripts run normally.
- Extensions installed from the store don't update themselves.
- Logins and videos inside embedded frames aren't filled or popped out.
- YouTube changes its ads often, so that module may need updating.

## License

[MIT](LICENSE). Filter lists are downloaded at run time and keep their own licenses. Wikipedia text
and images in the screenshots belong to their authors, under their Creative Commons licenses.
