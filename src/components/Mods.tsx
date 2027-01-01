//! Settings, Mods: switch them on, adjust them, add your own.
import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { FolderOpen, Plus, RotateCw, Upload } from 'lucide-react'
import { useMods, type Mod, type ModSetting } from '../mods'

export default function Mods() {
  const mods = useMods()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const run = (command: string, args?: Record<string, unknown>) => {
    setMessage('')
    setError('')
    return invoke(command, args).catch((e) => setError(String(e)))
  }
  const install = async () => {
    const name = await run('mods_install')
    if (typeof name === 'string') setMessage(`Added ${name}. Turn it on below.`)
  }

  return (
    <>
      <h2>Mods</h2>
      <p className="lede">Restyle Uni or change how websites look and behave. Ctrl+Shift+M turns them all off.</p>
      <div className="actions">
        <button className="primary" onClick={() => run('mods_create')}><Plus />Create a mod</button>
        <button className="secondary" onClick={install}><Upload />Add from folder</button>
        <button className="secondary" onClick={() => run('mods_open_folder')}><FolderOpen />Open mods folder</button>
        <button className="secondary" onClick={() => run('mods_reload')}><RotateCw />Reload</button>
      </div>
      {message && <p className="callout" role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="cards">
        {mods?.map((m) => <Card key={m.id} mod={m} run={run} />)}
      </div>
    </>
  )
}

function Card({ mod, run }: { mod: Mod; run: (command: string, args?: Record<string, unknown>) => unknown }) {
  const [asking, setAsking] = useState(false)
  const [removing, setRemoving] = useState(false)
  const everywhere = mod.sites.includes('*')
  const where = everywhere ? 'every website' : mod.sites.join(', ')
  const set = (enabled: boolean) => {
    setAsking(false)
    run('mods_set', { id: mod.id, enabled })
  }
  // Anything of your own that reaches websites needs a yes first.
  const toggle = () => (!mod.enabled && !mod.builtIn && mod.sites.length ? setAsking(true) : set(!mod.enabled))

  return (
    <section className="mod">
      <div>
        <h3>{mod.name}</h3>
        <p>{mod.error ?? mod.description}</p>
        <small>
          {mod.builtIn ? 'Comes with Uni' : [mod.author, mod.version && `version ${mod.version}`].filter(Boolean).join(', ') || 'Added by you'}
          {mod.sites.length > 0 && `. Changes ${where}.`}
        </small>
      </div>
      <input type="checkbox" role="switch" aria-label={`Enable ${mod.name}`} checked={mod.enabled} disabled={!!mod.error} onChange={toggle} />
      {asking && (
        <div className="callout consent">
          <p>{mod.scripts
            ? `This mod runs code on ${where}. It can read and change what's there, including what you type. Turn it on only if you trust it.`
            : `This mod changes how ${where} looks. Turn it on only if you trust it.`}</p>
          <div className="actions">
            <button className="primary" onClick={() => set(true)}>Turn on</button>
            <button className="secondary" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      )}
      {mod.enabled && mod.settings.length > 0 && (
        <div className="mod-settings">
          {mod.settings.map((s) => <Preference key={s.id} mod={mod} setting={s} />)}
        </div>
      )}
      {!mod.builtIn && (
        <footer>
          <button className="link" onMouseLeave={() => setRemoving(false)}
            onClick={() => (removing ? run('mods_remove', { id: mod.id }) : setRemoving(true))}>
            {removing ? 'Click again to delete its folder' : 'Remove'}
          </button>
        </footer>
      )}
    </section>
  )
}

function Preference({ mod, setting }: { mod: Mod; setting: ModSetting }) {
  const saved = mod.prefs[setting.id]
  const [value, setValue] = useState(saved)
  const timer = useRef<number>(undefined)
  useEffect(() => setValue(saved), [saved])
  const change = (next: string | number | boolean) => {
    setValue(next)
    // Sliders fire constantly; save once they settle.
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => invoke('mods_pref', { id: mod.id, key: setting.id, value: next }), 150)
  }
  return (
    <label className="control">
      <span>{setting.label}</span>
      {setting.type === 'toggle' && <input type="checkbox" role="switch" checked={!!value} onChange={(e) => change(e.target.checked)} />}
      {setting.type === 'color' && <span className="well"><input type="color" value={String(value)} onChange={(e) => change(e.target.value)} /></span>}
      {setting.type === 'select' && (
        <select value={String(value)} onChange={(e) => change(e.target.value)}>
          {setting.options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select>
      )}
      {setting.type === 'slider' && (
        <>
          <input type="range" min={setting.min ?? 0} max={setting.max ?? 100} step={setting.step ?? 1} value={Number(value)}
            onChange={(e) => change(Number(e.target.value))}
            style={{ '--fill': `${((Number(value) - (setting.min ?? 0)) / ((setting.max ?? 100) - (setting.min ?? 0))) * 100}%` } as React.CSSProperties} />
          <output>{String(value)}{setting.unit}</output>
        </>
      )}
    </label>
  )
}
