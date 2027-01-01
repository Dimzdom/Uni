//! Uni's own pages: new tab, history, downloads, extensions and settings.
import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Puzzle, Search, Trash2, VenetianMask, X } from 'lucide-react'
import * as store from '../store'
import Favicon from './Favicon'
import { DownloadRow, useDownloads } from './Sidebar'
import type { Extension } from './InstallDialog'
import Passwords from './Passwords'
import OrbitMark, { Star } from './OrbitMark'
import { ColorControls, LayoutControls, MaterialControls, NewTabControls, Switch, resetLook } from './Appearance'

export default function Pages({ tab, onSearch }: { tab: store.Tab; onSearch: () => void }) {
  return (
    <div className="page" key={tab.url}>
      {tab.url === 'uni://history' ? <History />
        : tab.url === 'uni://downloads' ? <Downloads />
        : tab.url === 'uni://extensions' ? <Extensions />
        : tab.url === 'uni://settings' ? <SettingsPage />
        : tab.url === 'uni://passwords' ? <Passwords />
        : <NewTab isPrivate={!!tab.private} onSearch={onSearch} />}
    </div>
  )
}

/** The logo's orbit, with your favorites riding on it. */
function NewTab({ isPrivate, onSearch }: { isPrivate: boolean; onSearch: () => void }) {
  const s = store.useStore()
  const favorites = s.tabs.filter((t) => t.kind === 'fav').slice(0, 8)
  const { look } = s.settings
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10_000)
    return () => clearInterval(timer)
  }, [])

  return (
    <div className="newtab">
      {look.clock && <time>{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !look.clock24 })}</time>}
      {(isPrivate || look.clock) && <p>{isPrivate ? 'Private tab. History and cookies are forgotten when you close it.' : now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
      {look.orbit && <div className="orbit">
        <OrbitMark />
        <button className="star" onClick={onSearch} title="Search (Ctrl+L)">
          {isPrivate ? <VenetianMask /> : <Star />}
        </button>
        {favorites.map((t, i) => {
          // Spread evenly along the tilted ellipse.
          const a = (i / favorites.length) * Math.PI * 2 + 0.55
          const [ex, ey] = [372 * Math.cos(a), 175 * Math.sin(a)]
          const tilt = (-26 * Math.PI) / 180
          const x = 400 + ex * Math.cos(tilt) - ey * Math.sin(tilt)
          const y = 260 + ex * Math.sin(tilt) + ey * Math.cos(tilt)
          return (
            <button key={t.id} className="planet" style={{ left: `${x / 8}%`, top: `${y / 5.2}%` }} onClick={() => store.select(t.id)}>
              <Favicon tab={t} size={20} />
              <span>{t.title}</span>
            </button>
          )
        })}
      </div>}
      <button className="search" onClick={onSearch}><Search />Search {store.ENGINES[s.settings.engine].name} or enter address</button>
    </div>
  )
}

function History() {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<{ url: string; title: string; last: number }[]>([])
  const load = useCallback(() => void invoke<typeof items>('history_query', { query, limit: 300 }).then((r) => setItems(r.sort((a, b) => b.last - a.last))), [query])
  useEffect(load, [load])
  const remove = (url: string | null) => invoke('history_delete', { url }).then(load)
  let day = ''
  return (
    <article>
      <h1>History</h1>
      <input type="search" placeholder="Search history" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
      {items.map((h) => {
        const date = new Date(h.last).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })
        const heading = date !== day && <h2>{date}</h2>
        day = date
        return (
          <div key={h.url}>
            {heading}
            <div className="line">
              <time>{new Date(h.last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
              <button className="grow" onClick={() => store.openTab(h.url)}><span>{h.title || h.url}</span><small>{store.titleFor(h.url)}</small></button>
              <button className="icon" title="Remove from history" onClick={() => remove(h.url)}><X /></button>
            </div>
          </div>
        )
      })}
      {!items.length && <p className="hint">{query ? 'Nothing matches that search.' : 'Pages you visit appear here.'}</p>}
      {items.length > 0 && !query && <button className="secondary" onClick={() => remove(null)}><Trash2 />Clear all history</button>}
    </article>
  )
}

function Downloads() {
  const items = useDownloads()
  return (
    <article>
      <h1>Downloads</h1>
      {items.map((d) => <DownloadRow key={d.id} item={d} />)}
      {!items.length && <p className="hint">Files you download appear here.</p>}
    </article>
  )
}

function Extensions() {
  const [list, setList] = useState<Extension[]>()
  const [error, setError] = useState('')
  const load = useCallback(() => {
    invoke<Extension[]>('ext_list').then(setList, (e) => { setList([]); setError(String(e)) })
  }, [])
  useEffect(() => {
    load()
    // Installs can finish while this page is open.
    const timer = setInterval(load, 3000)
    return () => clearInterval(timer)
  }, [load])
  const run = (command: string, args?: object) => {
    setError('')
    invoke(command, args as Record<string, unknown>).then(load, (e) => setError(String(e)))
  }
  return (
    <article>
      <h1>Extensions</h1>
      <div className="actions">
        <button className="primary" onClick={() => store.openTab('https://chromewebstore.google.com/')}>Open Chrome Web Store</button>
        <button className="secondary" onClick={() => run('ext_load_unpacked')}>Load unpacked folder</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="cards">
        {list?.map((e) => (
          <section key={e.id} className={e.enabled ? '' : 'off'}>
            {e.icon ? <img src={e.icon} alt="" /> : <Puzzle size={36} />}
            <div>
              <h2>{e.name}</h2>
              <p>{e.description}</p>
              <small>Version {e.version}</small>
            </div>
            <input type="checkbox" role="switch" aria-label={`Enable ${e.name}`} checked={e.enabled} onChange={() => run('ext_set_enabled', { id: e.id, enabled: !e.enabled })} />
            <footer>
              {e.options && e.enabled && <button className="link" onClick={() => store.openTab(e.options!)}>Options</button>}
              <button className="link" onClick={() => run('ext_remove', { id: e.id })}>Remove</button>
            </footer>
          </section>
        ))}
      </div>
      {list && !list.length && <p className="hint">No extensions yet. Find one in the Chrome Web Store and choose “Add to Uni”.</p>}
    </article>
  )
}

function SettingsPage() {
  const { settings } = store.useStore()
  const [cleared, setCleared] = useState(false)
  return (
    <article>
      <h1>Settings</h1>

      <h2>Color</h2>
      <ColorControls />
      <h2>Material</h2>
      <MaterialControls />
      <h2>Layout</h2>
      <LayoutControls />
      <h2>New tab</h2>
      <NewTabControls />
      <button className="link" onClick={resetLook}>Reset appearance to default</button>

      <h2>Browsing</h2>
      <label className="setting">
        <span>Search engine<small>Used by the address bar.</small></span>
        <select value={settings.engine} onChange={(e) => store.setSettings({ engine: e.target.value as store.Settings['engine'] })}>
          {Object.entries(store.ENGINES).map(([key, v]) => <option key={key} value={key}>{v.name}</option>)}
        </select>
      </label>
      <Switch label="Search suggestions" help="Sends what you type to Google to suggest searches." checked={settings.suggestions} onChange={(suggestions) => store.setSettings({ suggestions })} />
      <label className="setting">
        <span>Sleep background tabs<small>Frees memory and battery.</small></span>
        <select value={settings.sleepMinutes} onChange={(e) => store.setSettings({ sleepMinutes: Number(e.target.value) })}>
          <option value={5}>After 5 minutes</option><option value={10}>After 10 minutes</option><option value={30}>After 30 minutes</option><option value={0}>Never</option>
        </select>
      </label>

      <h2>Privacy</h2>
      <Switch label="Block ads and trackers" help="Including video ads on YouTube." checked={settings.adblock} onChange={(adblock) => store.setSettings({ adblock })} />
      <Switch label="Hide cookie banners" checked={settings.cookies} onChange={(cookies) => store.setSettings({ cookies })} />
      {settings.adblock && <Filters />}
      {settings.allow.length > 0 && (
        <div className="setting">
          <span>Blocking is off on<small>{settings.allow.map((site) => (
            <button key={site} className="chip" title={`Block on ${site} again`} onClick={() => store.toggleSite(site)}>{site}<X /></button>
          ))}</small></span>
        </div>
      )}
      <div className="setting">
        <span>Passwords<small>View, import and delete saved logins.</small></span>
        <button className="secondary" onClick={() => store.openTab('uni://passwords')}>Open passwords</button>
      </div>
      <div className="setting">
        <span>Browsing data<small>Cookies, cache, form data and history. Signs you out of sites. Saved passwords stay.</small></span>
        <button className="secondary" onClick={() => {
          Promise.all([invoke('clear_data'), invoke('history_delete', { url: null })]).then(() => setCleared(true))
        }}>{cleared ? 'Cleared' : 'Clear browsing data'}</button>
      </div>
      <div className="setting">
        <span>Welcome tour<small>Go through first-time setup again.</small></span>
        <button className="secondary" onClick={store.restartSetup}>Run setup</button>
      </div>
    </article>
  )
}

function Filters() {
  const [status, setStatus] = useState<{ blocked: number; updating: boolean; age?: number; lists: number }>()
  useEffect(() => {
    const load = () => invoke<typeof status>('ads_status').then(setStatus)
    load()
    const timer = setInterval(load, 2000)
    return () => clearInterval(timer)
  }, [])
  const when = status?.age === undefined || status.age === null ? '' : status.age < 3_600_000 ? 'just now' : status.age < 86_400_000 ? 'today' : `${Math.floor(status.age / 86_400_000)} days ago`
  return (
    <div className="setting">
      <span>Filter lists<small>{!status ? 'Checking' : status.updating ? 'Downloading' : status.lists ? `${status.lists} lists, updated ${when}. ${status.blocked.toLocaleString()} requests blocked since Uni opened.` : 'Not downloaded yet. A short built-in list is in use.'}</small></span>
      <button className="secondary" disabled={status?.updating} onClick={() => invoke('ads_update')}>Update now</button>
    </div>
  )
}
