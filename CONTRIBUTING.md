# Contributing to Uni

Help is very welcome: bug reports, fixes, features, design, docs and mods.

## Wanted: macOS support

Uni only runs on Windows today, and its maintainer doesn't have a Mac. If you do, this is the most
useful thing you could take on. Expect a real port rather than a build flag. Tauri and the React
interface are cross-platform, but much of the Rust side talks to Windows directly:

| Part | Windows now | What macOS needs |
| --- | --- | --- |
| Tab views and their events (`engine.rs`) | WebView2 | WKWebView, which is WebKit rather than Chromium |
| Ad blocking (`adblock.rs`) | Request interception | WebKit content rules |
| Passwords (`passwords.rs`) | Data protection API | Keychain |
| PIN lock (`hello.rs`) | Windows Hello | Touch ID |
| Developer tools (`devtools.rs`) | Reparented window | Web Inspector |
| Picture in picture (`pip.rs`) | DevTools protocol | WebKit's own |
| Window material | Mica, Acrylic | Vibrancy |
| Extensions (`extensions.rs`) | WebView2 extensions | No direct equivalent; may stay Windows only |
| Device code (`market.rs`) | Windows installation ID | Hardware UUID |

A good first step is a pull request that moves the Windows code behind `cfg(windows)` so the project
compiles on macOS with those features missing. After that they can be filled in one at a time.
Open an issue before you start so people don't duplicate work.

## Working on Uni

```
npm install
npm run app
```

Before opening a pull request, run `npm run build` and, in `src-tauri`, `cargo test`. Keep pull
requests to one change, and include a screenshot if it changes what people see. Don't add anything
that lets a website, extension or mod reach the interface's commands or the password vault.

## Mods

Mods don't go through this repository. Publish them from Uni; see
[Uni-Mods](https://github.com/Dimzdom/Uni-Mods).
