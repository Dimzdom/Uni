import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import Demo, { Orbit } from './Demo'
import { PRESETS } from '../../src/theme'
import browsing from '../../docs/images/browsing.jpg'
import horizontal from '../../docs/images/horizontal.jpg'
import setup from '../../docs/images/setup.jpg'
import mods from '../../docs/images/mods.jpg'
import market from '../../docs/images/marketplace.jpg'
import devtools from '../../docs/images/devtools.jpg'

const REPO = 'https://github.com/Dimzdom/Uni'
const MODS = 'https://github.com/Dimzdom/Uni-Mods'
const FILE = `${REPO}/releases/latest/download/Uni-setup.exe`

const Get = () => (
  <a className="get" href={FILE}><Download />Download for Windows</a>
)

export default function Site() {
  const [sky, setSky] = useState(0)
  useEffect(() => {
    const { color, color2 } = PRESETS[sky]
    document.documentElement.style.setProperty('--c1', color)
    document.documentElement.style.setProperty('--c2', color2)
  }, [sky])

  return (
    <>
      <header className="top">
        <a href="#" className="brand"><img src="./logo.png" alt="" />Uni</a>
        <nav>
          <a href="#features">Features</a>
          <a href="#setup">Setup</a>
          <a href={MODS}>Mods</a>
          <a href={REPO}>GitHub</a>
        </nav>
      </header>

      <main>
        <section className="hero">
          <Orbit />
          <h1>A browser that looks like it’s yours.</h1>
          <p>Uni is a calm, fast browser for Windows with your colors, your layout and your mods. Free and open source.</p>
          <div className="actions">
            <Get />
            <span>Windows 10 and 11, about 5 MB</span>
          </div>
          <div className="skies" role="radiogroup" aria-label="Pick your sky">
            <span>Pick your sky</span>
            {PRESETS.map((p, i) => (
              <button key={p.name} role="radio" aria-checked={i === sky} title={p.name} aria-label={p.name} onClick={() => setSky(i)}
                style={{ background: `linear-gradient(135deg, ${p.color}, ${p.color2})` }} />
            ))}
          </div>
          <Demo />
        </section>

        <section id="features">
          <div className="feature">
            <div>
              <h2>Room for the page</h2>
              <p>Tabs sit down the side with spaces, folders, pinned tabs and favorites, or across the top if you’d rather. Split the window to read two things at once. Closing a favorite keeps its place and frees its memory.</p>
            </div>
            <img src={browsing} alt="Uni with vertical tabs beside an article" loading="lazy" />
          </div>
          <div className="feature flip">
            <div>
              <h2>Change anything you like</h2>
              <p>Blend any two colors, choose Mica, Acrylic or solid, add grain, move the sidebar, round the corners. Each space can have its own sky so you always know where you are.</p>
            </div>
            <img src={setup} alt="Choosing colors during setup" loading="lazy" />
          </div>
          <div className="feature">
            <div>
              <h2>Mods, and a marketplace for them</h2>
              <p>Restyle Uni or change how websites behave with a few lines of CSS or JavaScript. Publish yours, or get other people’s from <a href={MODS}>Uni-Mods</a>. You see the code and any reports before you download.</p>
            </div>
            <div className="pair">
              <img src={mods} alt="The installed mods list" loading="lazy" />
              <img src={market} alt="Downloading a mod, with its safety warning" loading="lazy" />
            </div>
          </div>
          <div className="feature flip">
            <div>
              <h2>Tools stay in the window</h2>
              <p>Developer tools dock at the bottom or the right. Extensions install from the Chrome Web Store with one “Add to Uni” button.</p>
            </div>
            <img src={devtools} alt="Developer tools docked under a page" loading="lazy" />
          </div>

          <dl className="more">
            <div><dt>Ads and trackers blocked</dt><dd>Brave’s filter engine with EasyList and uBlock Origin’s lists, including YouTube video ads.</dd></div>
            <div><dt>Passwords kept on your PC</dt><dd>Encrypted by Windows, with CSV import and export and an optional Windows PIN lock.</dd></div>
            <div><dt>Picture in picture</dt><dd>A playing video floats when you switch away and returns when you come back.</dd></div>
            <div><dt>No account</dt><dd>Uni has no sign-in, sync or telemetry of its own. Search suggestions can be switched off.</dd></div>
          </dl>
        </section>

        <section id="setup" className="setup">
          <h2>Set up in a few minutes</h2>
          <ol>
            <li><h3>Download and run</h3><p>Open <code>Uni-setup.exe</code>. It isn’t code signed yet, so if Windows SmartScreen appears, choose <b>More info</b>, then <b>Run anyway</b>.</p></li>
            <li><h3>Pick your sky</h3><p>Uni walks you through colors, tab layout and blocking the first time it opens. Everything can be changed later.</p></li>
            <li><h3>Bring your passwords</h3><p>Export a CSV from your old browser, then import it under <b>Settings, Passwords</b>. Delete the CSV afterwards.</p></li>
            <li><h3>Make it your default</h3><p>Press <b>Make Uni default</b> under <b>Settings, Browsing</b>, then <b>Set default</b> in the Windows page that opens.</p></li>
          </ol>
          <Get />
          <p className="note">Uni adds itself to Windows’ list of browsers, but only you can make it the default. To remove it, open Windows Settings, then Apps, Installed apps, Uni, Uninstall.</p>
        </section>

        <section id="signing" className="signing">
          <h2>Code signing policy</h2>
          <p>Free code signing provided by <a href="https://about.signpath.io">SignPath.io</a>, certificate by <a href="https://signpath.org">SignPath Foundation</a>.</p>
          <p>Current releases are not signed yet; signing is being applied for. Releases are built from the public source by GitHub Actions.</p>
          <p>Committer, reviewer and approver: <a href="https://github.com/Dimzdom">Dimzdom</a>.</p>
          <p>Uni sends no data to its developer. The <a href="./privacy.html">privacy policy</a> lists every service it connects to.</p>
        </section>

        <section className="open">
          <img src={horizontal} alt="Uni with tabs across the top" loading="lazy" />
          <div>
            <h2>Built in the open</h2>
            <p>Uni is MIT licensed, written with Tauri, Rust and React on the WebView2 engine in Windows. Ideas, bug reports and pull requests are welcome.</p>
            <p><b>Have a Mac?</b> Uni needs people to help bring it to macOS. <a href={`${REPO}/blob/main/CONTRIBUTING.md`}>See what the port involves.</a></p>
            <p className="links"><a href={REPO}>Uni on GitHub</a><a href={MODS}>Uni-Mods on GitHub</a></p>
          </div>
        </section>
      </main>

      <footer>Uni is free software under the MIT license. <a href="./privacy.html">Privacy policy</a> <a href="#signing">Code signing policy</a></footer>
    </>
  )
}
