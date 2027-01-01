//! First run. The window itself is the preview: every choice applies as you make it.
import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Check, Minus, Upload, X } from 'lucide-react'
import * as store from '../store'
import OrbitMark, { Star } from './OrbitMark'
import Favicon from './Favicon'
import { ColorControls, LayoutControls, MaterialControls, Switch } from './Appearance'
import { useImport } from './Passwords'

const SITES: [string, string][] = [
  ['Google', 'https://www.google.com/'], ['YouTube', 'https://www.youtube.com/'], ['Wikipedia', 'https://www.wikipedia.org/'],
  ['GitHub', 'https://github.com/'], ['Gmail', 'https://mail.google.com/'], ['ChatGPT', 'https://chatgpt.com/'],
  ['Claude', 'https://claude.ai/'], ['Reddit', 'https://www.reddit.com/'], ['X', 'https://x.com/'],
  ['Discord', 'https://discord.com/app'], ['Spotify', 'https://open.spotify.com/'], ['WhatsApp', 'https://web.whatsapp.com/'],
]
const STEPS = ['welcome', 'color', 'layout', 'bring', 'shield', 'sites', 'ready'] as const

export default function Onboarding() {
  const s = store.useStore()
  const [step, setStep] = useState(0)
  const name = STEPS[step]
  const importer = useImport()
  const favorites = s.tabs.filter((t) => t.kind === 'fav')
  const next = () => (step === STEPS.length - 1 ? store.finishSetup() : setStep(step + 1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const busy = (e.target as HTMLElement).closest('button, input, select')
      if (e.key === 'Enter' && !busy) next()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="setup">
      <header data-tauri-drag-region>
        <button title="Minimize" onClick={() => getCurrentWindow().minimize()}><Minus /></button>
        <button title="Close" className="close" onClick={() => getCurrentWindow().close()}><X /></button>
      </header>

      {name === 'welcome' || name === 'ready' ? (
        <section className="hero" key={name}>
          <div className="assemble"><OrbitMark /><Star /></div>
          <h1>{name === 'welcome' ? 'Welcome to Uni' : 'You’re all set'}</h1>
          <p>{name === 'welcome' ? 'A calm, fast browser that looks the way you want it to. Setting it up takes about a minute.' : 'A few keys worth knowing.'}</p>
          {name === 'ready' && (
            <dl>
              {[['Ctrl T', 'Search or open anything'], ['Ctrl W', 'Close a tab'], ['Ctrl D', 'Pin a tab'], ['Ctrl \\', 'Split view'], ['Ctrl ,', 'Settings']].map(([k, what]) => (
                <div key={k}><dt>{k.split(' ').map((x) => <kbd key={x}>{x}</kbd>)}</dt><dd>{what}</dd></div>
              ))}
            </dl>
          )}
          <button className="primary big" autoFocus onClick={next}>{name === 'welcome' ? 'Set up Uni' : 'Start browsing'}</button>
          {name === 'welcome' && <button className="link" onClick={store.finishSetup}>Skip setup</button>}
        </section>
      ) : (
        <section className="split-step" key={name}>
          <div className="choices">
            {name === 'color' && (
              <>
                <h1>Pick your sky</h1>
                <p>Choose a preset or mix your own, then decide how much Windows shows through.</p>
                <ColorControls perSpace={false} />
                <MaterialControls />
              </>
            )}
            {name === 'layout' && (
              <>
                <h1>Arrange your space</h1>
                <p>Where things sit and how much room they get.</p>
                <LayoutControls />
              </>
            )}
            {name === 'bring' && (
              <>
                <h1>Bring your things</h1>
                <p>Export your passwords as a CSV from your old browser’s password settings, then import the file here.</p>
                <button className="secondary" onClick={importer.run}><Upload />Import passwords</button>
                {importer.message && <p className="callout" role="status">{importer.message}</p>}
                <label className="setting">
                  <span>Search engine<small>Used by the address bar.</small></span>
                  <select value={s.settings.engine} onChange={(e) => store.setSettings({ engine: e.target.value as store.Settings['engine'] })}>
                    {Object.entries(store.ENGINES).map(([key, v]) => <option key={key} value={key}>{v.name}</option>)}
                  </select>
                </label>
              </>
            )}
            {name === 'shield' && (
              <>
                <h1>Keep it quiet</h1>
                <p>Uni can stop ads and trackers before they load, including video ads on YouTube.</p>
                <Switch label="Block ads and trackers" help="Uses EasyList, EasyPrivacy and uBlock Origin’s lists." checked={s.settings.adblock} onChange={(adblock) => store.setSettings({ adblock })} />
                <Switch label="Hide cookie banners" checked={s.settings.cookies} onChange={(cookies) => store.setSettings({ cookies })} />
                <Switch label="Search suggestions" help="Sends what you type to Google." checked={s.settings.suggestions} onChange={(suggestions) => store.setSettings({ suggestions })} />
                <Switch label="Update automatically" help="Checks GitHub for new versions." checked={s.settings.autoUpdate} onChange={(autoUpdate) => store.setSettings({ autoUpdate })} />
              </>
            )}
            {name === 'sites' && (
              <>
                <h1>Put your favorites in orbit</h1>
                <p>They’re always within reach, in every space.</p>
                <div className="sites">
                  {SITES.map(([title, url]) => {
                    const on = favorites.some((t) => t.home === url)
                    return (
                      <button key={url} aria-pressed={on} onClick={() => store.toggleFavorite(title, url)}>
                        <Favicon tab={{ url, title, favicon: new URL('/favicon.ico', url).href }} size={20} />
                        {title}
                        {on && <Check />}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>
          <Preview />
        </section>
      )}

      {step > 0 && step < STEPS.length - 1 && (
        <footer>
          <button className="secondary" onClick={() => setStep(step - 1)}>Back</button>
          <ol aria-label={`Step ${step} of ${STEPS.length - 2}`}>
            {STEPS.slice(1, -1).map((x, i) => <li key={x} className={i + 1 === step ? 'on' : ''} />)}
          </ol>
          <button className="primary" onClick={next}>Continue</button>
        </footer>
      )}
    </div>
  )
}

/** A small working drawing of the window, laid out like the real one. */
function Preview() {
  const s = store.useStore()
  const favorites = s.tabs.filter((t) => t.kind === 'fav')
  return (
    <div className={`preview ${s.settings.look.tabs === 'horizontal' ? 'top' : s.settings.look.sidebarSide}`} aria-hidden="true">
      <i className="grain" />
      <div className="p-bar"><b /></div>
      <div className="p-side">
        <div className="p-favs">
          {Array.from({ length: Math.max(s.settings.look.favColumns, favorites.length) }, (_, i) => (
            <b key={i}>{favorites[i] && <Favicon tab={favorites[i]} size={12} />}</b>
          ))}
        </div>
        {['Inbox', 'Reading list', 'Weekend plans'].map((t, i) => <span key={t} className={i ? '' : 'on'}><i />{t}</span>)}
      </div>
      <div className="p-page">
        {s.settings.look.newTab === 'orbit' ? <div className="p-orbit"><OrbitMark /><Star /></div> : <b />}
      </div>
    </div>
  )
}
