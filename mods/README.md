# Writing a mod

A mod is a folder with a `mod.json` and the files it names. Open **Settings → Mods**, choose
**Create a mod** to get a starting folder, edit it, then press **Reload**.
**Ctrl+Shift+M** turns every mod off, in case one hides something you need.

The three folders here ship with Uni and are good examples.

## mod.json

```json
{
  "name": "My mod",
  "description": "What it does.",
  "author": "You",
  "version": "1.0.0",
  "chrome": "chrome.css",
  "page": { "matches": ["example.com"], "css": "page.css", "js": "page.js" },
  "settings": [
    { "id": "size", "label": "Size", "type": "slider", "default": 8, "min": 0, "max": 20, "step": 1, "unit": "px" },
    { "id": "on", "label": "Extra", "type": "toggle", "default": true },
    { "id": "tint", "label": "Tint", "type": "color", "default": "#7c4dff" },
    { "id": "look", "label": "Look", "type": "select", "default": "soft", "options": [["soft", "Soft"], ["sharp", "Sharp"]] }
  ]
}
```

Every key except `name` is optional.

## Styling Uni (`chrome`)

Useful hooks: `.sidebar`, `.strip`, `.topbar`, `.address`, `.tab`, `.htab`, `.fav`, `.stage`,
`.newtab`, `.settings`, and the variables `--accent`, `--c1`, `--c2`, `--ink`, `--soft`,
`--radius`, `--gap`, `--row`.

A setting with id `size` in a mod folder named `my-mod` is `var(--mod-my-mod-size)`. Toggles and
selects are also attributes on the root: `:root[data-mod-my-mod-on="true"]`.

Uni's own interface takes CSS only, never scripts. Its styles may not use `@import`, `image-set`,
backslashes, or `url()` other than `data:` URLs.

## Changing websites (`page`)

`matches` lists hosts; subdomains are included and `"*"` means every site. In `page.css` a setting
is `var(--mod-size)`. In `page.js` it is `uni.settings.size`. Scripts run before the page loads and
can read and change everything on the sites they match, so only install mods you trust.
Reload open pages after changing a mod.
