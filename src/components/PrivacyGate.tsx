//! Shown before Uni first connects to anything: the privacy policy, to accept or leave.
import { getCurrentWindow } from '@tauri-apps/api/window'
import * as store from '../store'
import OrbitMark from './OrbitMark'

export const PRIVACY_VERSION = 1

export default function PrivacyGate() {
  return (
    <div className="setup">
      <header data-tauri-drag-region />
      <section className="hero privacy">
        <OrbitMark />
        <h1>Your privacy</h1>
        <p>Uni has no account, telemetry or servers of its own. Your history, passwords and settings stay on this PC.</p>
        <div className="policy" tabIndex={0}>
          <p>To work, Uni connects to other services, which see your IP address as any website would:</p>
          <ul>
            <li><b>Websites you visit</b> and your search engine.</li>
            <li><b>Google</b>, to suggest searches as you type. You can turn this off.</li>
            <li><b>Filter list publishers</b>, for ad blocking. Off when blocking is off.</li>
            <li><b>GitHub</b>, to check for updates (you can turn this off) and for the mod marketplace.</li>
            <li><b>The Chrome Web Store</b>, when you install an extension.</li>
            <li><b>Microsoft</b>, whose Edge engine Uni runs on. It may send diagnostic data according to your Windows settings. Its SmartScreen protection checks addresses and downloads for dangers.</li>
          </ul>
          <p>If you publish a mod, your username, GitHub account name and a one-way code for this PC become public. Extensions and mods are made by others and can read the sites you visit.</p>
          <p>The full policy is at <span className="selectable">dimzdom.github.io/Uni/privacy.html</span></p>
        </div>
        <button className="primary big" autoFocus onClick={() => store.setSettings({ privacy: PRIVACY_VERSION })}>Accept and continue</button>
        <button className="link" onClick={() => getCurrentWindow().close()}>Decline and close Uni</button>
      </section>
    </div>
  )
}
