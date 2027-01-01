//! Mods as the interface sees them. Their CSS restyles Uni; nothing of theirs runs here.
import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

export interface ModSetting {
  id: string
  label: string
  type: 'toggle' | 'slider' | 'color' | 'select'
  options: [string, string][]
  min?: number
  max?: number
  step?: number
  unit?: string
}
export interface Mod {
  id: string
  name: string
  description: string
  author: string
  version: string
  builtIn: boolean
  enabled: boolean
  settings: ModSetting[]
  prefs: Record<string, string | number | boolean>
  sites: string[]
  scripts: boolean
  /** The publisher, if it came from the marketplace. */
  from?: string
  chromeCss?: string
  error?: string
}

export function useMods() {
  const [mods, setMods] = useState<Mod[]>()
  useEffect(() => {
    const load = () => void invoke<Mod[]>('mods_list').then(setMods)
    load()
    const sub = listen('mods', load)
    return () => void sub.then((off) => off())
  }, [])
  return mods
}

/** Put enabled mods' styles and settings on the interface, replacing what was there. */
export function useModStyles() {
  const mods = useMods()
  useEffect(() => {
    if (!mods) return
    const root = document.documentElement
    const sheets: CSSStyleSheet[] = []
    const names: string[] = []
    const attributes: string[] = []
    for (const mod of mods.filter((m) => m.enabled)) {
      for (const setting of mod.settings) {
        const value = mod.prefs[setting.id]
        const name = `--mod-${mod.id}-${setting.id}`
        root.style.setProperty(name, `${value}${setting.type === 'slider' ? setting.unit ?? '' : ''}`)
        names.push(name)
        if (setting.type === 'toggle' || setting.type === 'select') {
          const attribute = `data-mod-${mod.id}-${setting.id}`
          root.setAttribute(attribute, String(value))
          attributes.push(attribute)
        }
      }
      if (mod.chromeCss) {
        const sheet = new CSSStyleSheet()
        sheet.replaceSync(mod.chromeCss)
        sheets.push(sheet)
      }
    }
    document.adoptedStyleSheets = sheets
    return () => {
      names.forEach((n) => root.style.removeProperty(n))
      attributes.forEach((a) => root.removeAttribute(a))
    }
  }, [mods])
}
