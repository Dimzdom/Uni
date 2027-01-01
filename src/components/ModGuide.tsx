//! How to write a mod, available offline. The fuller version lives in Uni-Mods.
import { ExternalLink } from 'lucide-react'
import * as store from '../store'
import { REGISTRY } from './Market'

const MANIFEST = `{
  "name": "My mod",
  "description": "What it does.",
  "version": "1.0.0",
  "chrome": "chrome.css",
  "page": { "matches": ["example.com"], "css": "page.css", "js": "page.js" },
  "settings": [
    { "id": "size", "label": "Size", "type": "slider", "default": 8,
      "min": 0, "max": 20, "unit": "px" }
  ]
}`

export default function ModGuide() {
  return (
    <div className="guide">
      <h3>Start a mod</h3>
      <p>Choose <b>Create a mod</b>, name it, and edit the files in the folder that opens. Press <b>Reload</b> to apply your changes, then turn the mod on. Only <code>mod.json</code> and the files it names are used.</p>
      <h3>mod.json</h3>
      <pre>{MANIFEST}</pre>
      <p>Only <code>name</code> is required, plus at least one file. Setting types are <code>toggle</code>, <code>slider</code>, <code>color</code> and <code>select</code>, which takes <code>"options": [["value", "Label"]]</code>.</p>
      <h3>Restyling Uni</h3>
      <p>Classes: <code>.sidebar .strip .topbar .address .tab .htab .fav .stage .newtab .settings</code></p>
      <p>Variables: <code>--accent --c1 --c2 --ink --soft --radius --gap --row</code></p>
      <p>A setting <code>size</code> in the folder <code>my-mod</code> is <code>var(--mod-my-mod-size)</code>. Toggles and selects are also root attributes, such as <code>:root[data-mod-my-mod-on="true"]</code>.</p>
      <p>Uni’s interface takes CSS only. No <code>@import</code>, <code>image-set</code>, backslashes, or <code>url()</code> except <code>data:</code>.</p>
      <h3>Changing websites</h3>
      <p><code>matches</code> lists hosts and their subdomains; <code>"*"</code> is every site. In page CSS a setting is <code>var(--mod-size)</code>; in scripts it is <code>uni.settings.size</code>. Scripts run before the page loads, so wait for <code>DOMContentLoaded</code> before touching it.</p>
      <h3>Publishing</h3>
      <p>Press <b>Publish</b> on a mod you made. You’ll need a GitHub account. Publishing again with the same name updates it.</p>
      <button className="link" onClick={() => store.openTab(`${REGISTRY}/blob/main/GUIDE.md`)}><ExternalLink />Full guide on GitHub</button>
    </div>
  )
}
