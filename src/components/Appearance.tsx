//! Controls for color, material, grain and layout. Used by Settings and onboarding.
import { useState } from 'react'
import * as store from '../store'
import { DEFAULT_LOOK, PRESETS, type Look } from '../theme'

const setLook = (patch: Partial<Look>) => {
  const { settings } = store.get()
  store.setSettings({ look: { ...settings.look, ...patch } })
}

export function Segmented<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void
}) {
  return (
    <div className="control">
      <span>{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map(([v, name]) => (
          <button key={v} role="radio" aria-checked={v === value} onClick={() => onChange(v)}>{name}</button>
        ))}
      </div>
    </div>
  )
}

function Slider({ label, value, min, max, step = 1, unit = '', onChange }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void
}) {
  return (
    <label className="control">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} />
      <output>{value}{unit}</output>
    </label>
  )
}

export function Switch({ label, help, checked, onChange }: { label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="setting">
      <span>{label}{help && <small>{help}</small>}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

export function ColorControls({ perSpace = true }: { perSpace?: boolean }) {
  const s = store.useStore()
  const look = s.settings.look
  const space = s.spaces.find((x) => x.id === s.spaceId)!
  const [own, setOwn] = useState(!!space.colors)
  const [c1, c2] = own && space.colors ? space.colors : [look.color, look.color2]
  const paint = (color: string, color2: string) =>
    own ? store.patchSpace(space.id, { colors: [color, color2] }) : setLook({ color, color2 })

  return (
    <div className="controls">
      <Segmented label="Theme" value={s.settings.theme} onChange={(theme) => store.setSettings({ theme })}
        options={[['system', 'Windows'], ['light', 'Light'], ['dark', 'Dark']]} />
      {perSpace && (
        <Segmented label="Colors for" value={own ? 'space' : 'all'} options={[['all', 'All spaces'], ['space', `Only ${space.name}`]]}
          onChange={(v) => {
            setOwn(v === 'space')
            store.patchSpace(space.id, { colors: v === 'space' ? [c1, c2] : undefined })
          }} />
      )}
      <div className="swatches">
        {PRESETS.map((p) => (
          <button key={p.name} title={p.name} aria-pressed={p.color === c1 && p.color2 === c2}
            style={{ background: `linear-gradient(135deg, ${p.color}, ${p.color2})` }}
            onClick={() => paint(p.color, p.color2)} />
        ))}
      </div>
      <div className="control">
        <span>Your own</span>
        <label className="well" title="First color"><input type="color" value={c1} onChange={(e) => paint(e.target.value, c2)} /></label>
        <label className="well" title="Second color"><input type="color" value={c2} onChange={(e) => paint(c1, e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={look.accentFollows} onChange={(e) => setLook({ accentFollows: e.target.checked })} />Accent matches</label>
        {!look.accentFollows && <label className="well" title="Accent color"><input type="color" value={look.accent} onChange={(e) => setLook({ accent: e.target.value })} /></label>}
      </div>
      <Slider label="Color strength" value={look.strength} min={0} max={70} unit="%" onChange={(strength) => setLook({ strength })} />
    </div>
  )
}

export function MaterialControls() {
  const { look } = store.useStore().settings
  return (
    <div className="controls">
      <Segmented label="Material" value={look.material} onChange={(material) => setLook({ material })}
        options={[['mica', 'Mica'], ['micaAlt', 'Mica Alt'], ['acrylic', 'Acrylic'], ['solid', 'Solid']]} />
      {look.material !== 'solid' && <Slider label="Transparency" value={look.clear} min={0} max={100} unit="%" onChange={(clear) => setLook({ clear })} />}
      <Slider label="Grain" value={look.grain} min={0} max={100} unit="%" onChange={(grain) => setLook({ grain })} />
      {look.grain > 0 && <Slider label="Grain size" value={look.grainSize} min={0.5} max={3} step={0.25} unit="×" onChange={(grainSize) => setLook({ grainSize })} />}
    </div>
  )
}

export function LayoutControls() {
  const { look } = store.useStore().settings
  return (
    <div className="controls">
      <Segmented label="Tabs" value={look.tabs} options={[['vertical', 'Vertical'], ['horizontal', 'Horizontal']]} onChange={(tabs) => setLook({ tabs })} />
      {look.tabs === 'vertical' && (
        <>
          <Segmented label="Sidebar" value={look.sidebarSide} options={[['left', 'Left'], ['right', 'Right']]} onChange={(sidebarSide) => setLook({ sidebarSide })} />
          <Segmented label="Show sidebar" value={look.sidebarAutoHide ? 'auto' : 'always'} options={[['always', 'Always'], ['auto', 'Auto-hide']]} onChange={(v) => setLook({ sidebarAutoHide: v === 'auto' })} />
          <Slider label="Sidebar width" value={look.sidebarWidth} min={210} max={360} step={2} unit="px" onChange={(sidebarWidth) => setLook({ sidebarWidth })} />
          <Segmented label="Tab spacing" value={look.density} options={[['compact', 'Compact'], ['cozy', 'Cozy'], ['roomy', 'Roomy']]} onChange={(density) => setLook({ density })} />
          <Segmented label="Favorites per row" value={look.favColumns} options={[[2, '2'], [3, '3'], [4, '4'], [5, '5']]} onChange={(favColumns) => setLook({ favColumns })} />
        </>
      )}
      <Slider label="Page corners" value={look.radius} min={0} max={24} unit="px" onChange={(radius) => setLook({ radius })} />
      <Slider label="Page margin" value={look.gap} min={0} max={16} unit="px" onChange={(gap) => setLook({ gap })} />
      <Segmented label="Typeface" value={look.font} options={[['onest', 'Onest'], ['system', 'Segoe'], ['serif', 'Sitka'], ['mono', 'Cascadia']]} onChange={(font) => setLook({ font })} />
    </div>
  )
}

export function NewTabControls() {
  const { look } = store.useStore().settings
  return (
    <>
      <Segmented label="Style" value={look.newTab} options={[['clean', 'Clean'], ['orbit', 'Orbit']]} onChange={(newTab) => setLook({ newTab })} />
      {look.newTab === 'clean' && <Switch label="Uni backdrop" help="The orbit and stars behind the search bar." checked={look.backdrop} onChange={(backdrop) => setLook({ backdrop })} />}
      <Switch label="Clock and date" checked={look.clock} onChange={(clock) => setLook({ clock })} />
      <Switch label="24-hour time" checked={look.clock24} onChange={(clock24) => setLook({ clock24 })} />
      <Switch label="Animations" checked={look.motion} onChange={(motion) => setLook({ motion })} />
    </>
  )
}

export const resetLook = () => {
  store.setSettings({ look: DEFAULT_LOOK, theme: 'system' })
  store.get().spaces.forEach((s) => store.patchSpace(s.id, { colors: undefined }))
}
