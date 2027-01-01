//! Offering to be the default browser: once in a while on the new tab page, and in Settings.
import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { X } from 'lucide-react'
import * as store from '../store'

const LATER = 7 * 24 * 60 * 60 * 1000

/** null until known. Checked again whenever you come back from Windows Settings. */
export function useIsDefault() {
  const [is, setIs] = useState<boolean | null>(null)
  useEffect(() => {
    const check = () => invoke<boolean>('default_status').then(setIs, () => {})
    check()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [])
  return is
}

export const requestDefault = () =>
  invoke('default_request').catch((e) => window.dispatchEvent(new CustomEvent('uni-notice', { detail: String(e) })))

export default function DefaultCard() {
  const { defaultAsk } = store.useStore().settings
  if (defaultAsk.done || Date.now() < defaultAsk.next) return null
  const answer = (patch: Partial<typeof defaultAsk>) => store.setSettings({ defaultAsk: { ...defaultAsk, ...patch } })
  return (
    <aside className="star-card" role="dialog" aria-label="Make Uni your default browser">
      <button className="icon dismiss" title="Not now" onClick={() => answer({ next: Date.now() + LATER })}><X /></button>
      <strong>Open links in Uni?</strong>
      <p>In the Windows settings that open, press Set default.</p>
      <div>
        <button className="primary" onClick={() => { answer({ next: Date.now() + LATER }); requestDefault() }}>Make default</button>
        <button className="secondary" onClick={() => answer({ done: true })}>Don’t ask again</button>
      </div>
    </aside>
  )
}

export function DefaultSetting() {
  const is = useIsDefault()
  return (
    <div className="setting">
      <span>Default browser<small>{is ? 'Links from other apps open in Uni.' : 'Opens Windows settings, where you press Set default.'}</small></span>
      {is ? <span className="hint">Uni is your default</span> : <button className="secondary" onClick={requestDefault}>Make Uni default</button>}
    </div>
  )
}
