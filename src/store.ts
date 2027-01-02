import { useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { DEFAULT_LOOK, PRESETS, type Look } from './theme'

export type Kind = 'fav' | 'pinned' | 'today'

export interface Tab {
  id: string
  spaceId: string
  kind: Kind
  url: string
  title: string
  favicon?: string
  /** Where a pinned tab or favorite returns to when closed. */
  home?: string
  folderId?: string
  private?: boolean
}
export interface Space { id: string; name: string; colors?: [string, string] }
export interface Folder { id: string; spaceId: string; name: string; open: boolean }
export interface Settings {
  theme: 'system' | 'light' | 'dark'
  engine: keyof typeof ENGINES
  suggestions: boolean
  adblock: boolean
  sleepMinutes: number
  cookies: boolean
  /** Sites where blocking is switched off. */
  allow: string[]
  look: Look
  /** Where developer tools dock, and how much of the page area they take. */
  devDock: 'bottom' | 'right'
  devSize: number
  /** Bring back today's tabs on the next launch. Favorites and pinned tabs always return. */
  restoreTabs: boolean
  pipAuto: boolean
  pipSize: 'small' | 'medium' | 'large' | 'auto'
  pipButton: boolean
  star: { done: boolean; opened: number; next: number }
  defaultAsk: { done: boolean; next: number }
  autoUpdate: boolean
  downloadWarnings: 'uni' | 'edge'
  /** Which version of the privacy policy has been accepted. */
  privacy: number
}
export interface Saved {
  spaces: Space[]
  folders: Folder[]
  tabs: Tab[]
  spaceId: string
  active: Record<string, string>
  sidebar: boolean
  settings: Settings
  setupDone?: boolean
}
/** Facts about a loaded page that aren't worth saving. */
export interface Live {
  loading?: boolean
  canBack?: boolean
  canForward?: boolean
  audible?: boolean
  muted?: boolean
  seen: number
  asleep?: boolean
  blocked?: number
}
export interface State extends Saved {
  live: Record<string, Live>
  split: [string, string] | null
  ready: boolean
}

export const ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
}

export const NEW_TAB = 'uni://newtab'
export const uid = () => Math.random().toString(36).slice(2, 10)
export const isPage = (url: string) => url.startsWith('uni://')

const favorite = (title: string, url: string): Tab => ({
  id: uid(),
  spaceId: 'home',
  kind: 'fav',
  title,
  url,
  home: url,
  favicon: new URL('/favicon.ico', url).href,
})

const initial = (): State => ({
  spaces: [{ id: 'home', name: 'Home' }],
  folders: [],
  tabs: [
    favorite('Google', 'https://www.google.com/'),
    favorite('YouTube', 'https://www.youtube.com/'),
    favorite('Wikipedia', 'https://www.wikipedia.org/'),
  ],
  spaceId: 'home',
  active: {},
  sidebar: true,
  settings: {
    theme: 'system', engine: 'google', suggestions: true, adblock: true, sleepMinutes: 10,
    cookies: false, allow: [], look: DEFAULT_LOOK, devDock: 'bottom', devSize: 0.4,
    restoreTabs: true, pipAuto: true, pipSize: 'medium', pipButton: true,
    star: { done: false, opened: 0, next: 0 },
    defaultAsk: { done: false, next: 0 },
    autoUpdate: true,
    downloadWarnings: 'uni', privacy: 0,
  },
  live: {},
  split: null,
  ready: false,
})

let state = initial()
const listeners = new Set<() => void>()
let saveTimer: number | undefined
const closed: Tab[] = []

export const get = () => state

function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
  if (!state.ready) return
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(save, 500)
}

function save() {
  const { live: _l, split: _s, ready: _r, ...saved } = state
  let tabs = saved.tabs.filter((t) => !t.private)
  if (!saved.settings.restoreTabs) {
    // Write only what should come back: favorites and pinned tabs, at their home address.
    tabs = tabs.filter((t) => t.kind !== 'today').map((t) => ({ ...t, url: t.home ?? t.url }))
    saved.active = {}
  }
  invoke('save_state', { json: JSON.stringify({ ...saved, tabs }) }).catch(console.error)
}

export function useStore() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    get,
  )
}

export async function hydrate() {
  try {
    const json = await invoke<string | null>('load_state')
    if (json) {
      const saved: Saved = JSON.parse(json)
      const look = { ...DEFAULT_LOOK, ...saved.settings?.look }
      set({ ...saved, settings: { ...state.settings, ...saved.settings, look } })
    }
  } catch (e) {
    console.error('Could not restore the last session', e)
  }
  const { star } = state.settings
  set({ ready: true, settings: { ...state.settings, star: { ...star, opened: star.opened + 1 } } })
  if (!activeTab()) openTab(NEW_TAB)
}

export const activeTab = (s: State = state) => s.tabs.find((t) => t.id === s.active[s.spaceId])

export function patchTab(id: string, patch: Partial<Tab>) {
  set({ tabs: state.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) })
}

export function patchLive(id: string, patch: Partial<Live>) {
  const prev = state.live[id] ?? { seen: Date.now() }
  set({ live: { ...state.live, [id]: { ...prev, ...patch } } })
}

export function select(id: string) {
  const tab = state.tabs.find((t) => t.id === id)
  if (!tab) return
  const spaceId = tab.kind === 'fav' ? state.spaceId : tab.spaceId
  const split = state.split?.includes(id) ? state.split : null
  set({ spaceId, active: { ...state.active, [spaceId]: id }, split })
  patchLive(id, { seen: Date.now(), asleep: false })
}

export function openTab(url: string, opts: { private?: boolean; background?: boolean } = {}) {
  // One new-tab page per space is enough.
  const blank = url === NEW_TAB && state.tabs.find(
    (t) => t.url === NEW_TAB && t.spaceId === state.spaceId && !!t.private === !!opts.private,
  )
  if (blank) return select(blank.id)
  const page = isPage(url) && url !== NEW_TAB && state.tabs.find((t) => t.url === url)
  if (page) return select(page.id)
  const tab: Tab = {
    id: uid(),
    spaceId: state.spaceId,
    kind: 'today',
    url,
    title: titleFor(url),
    private: opts.private,
  }
  set({ tabs: [...state.tabs, tab] })
  if (!opts.background) select(tab.id)
}

export function titleFor(url: string) {
  if (url === NEW_TAB) return 'New tab'
  if (isPage(url)) return url.slice(6, 7).toUpperCase() + url.slice(7)
  try {
    return new URL(url).hostname.replace(/^www\./, '') || url
  } catch {
    return url
  }
}

/** Go somewhere in the current tab, opening one if needed. */
export function go(url: string) {
  const tab = activeTab()
  if (!tab) return openTab(url)
  const wasPage = isPage(tab.url)
  patchTab(tab.id, { url, title: titleFor(url), favicon: undefined })
  if (isPage(url)) unload(tab.id)
  // A tab coming from an internal page is (re)loaded by the next layout.
  else if (!wasPage && state.live[tab.id]) invoke('tab_navigate', { id: tab.id, url })
  else unload(tab.id)
}

export function unload(id: string) {
  invoke('tab_close', { id })
  const { [id]: _, ...live } = state.live
  set({ live })
}

/** `keepView` drops the tab but leaves its page running (it's still downloading). */
export function closeTab(id: string, keepView = false) {
  const tab = state.tabs.find((t) => t.id === id)
  if (!tab) return
  const visible = state.tabs.filter((t) => t.kind === 'fav' || t.spaceId === state.spaceId)
  const at = visible.findIndex((t) => t.id === id)
  const neighbours = [...visible.slice(at + 1), ...visible.slice(0, at).reverse()]
  // Closing a favorite or pinned tab is about freeing memory, so go back to a page that's
  // already open rather than loading another one.
  const recent = neighbours.filter((t) => state.live[t.id]).sort((a, b) => state.live[b.id].seen - state.live[a.id].seen)[0]
  const next = tab.kind === 'today' ? neighbours.find((t) => t.kind === 'today') ?? recent : recent
  const wasActive = state.active[state.spaceId] === id

  if (keepView) {
    const { [id]: _, ...live } = state.live
    set({ live })
  } else unload(id)
  if (state.split?.includes(id)) set({ split: null })
  if (tab.kind === 'today') {
    if (!keepView && !tab.private && tab.url !== NEW_TAB) closed.push(tab)
    set({ tabs: state.tabs.filter((t) => t.id !== id) })
  } else {
    // Pinned tabs and favorites stay put; they just go back home.
    patchTab(id, { url: tab.home ?? tab.url })
    // Other spaces that had it open would otherwise load it again when you switch to them.
    const active = Object.fromEntries(Object.entries(state.active).filter(([space, on]) => on !== id || space === state.spaceId))
    set({ active })
  }
  if (!wasActive) return
  if (next && next.id !== id) select(next.id)
  else openTab(NEW_TAB)
}

export function reopen() {
  const tab = closed.pop()
  if (!tab) return
  const spaceId = state.spaces.some((s) => s.id === tab.spaceId) ? tab.spaceId : state.spaceId
  set({ tabs: [...state.tabs, { ...tab, spaceId }] })
  select(tab.id)
}

export function setKind(id: string, kind: Kind, folderId?: string) {
  const tab = state.tabs.find((t) => t.id === id)
  if (!tab || tab.private || (kind !== 'today' && isPage(tab.url))) return
  patchTab(id, {
    kind,
    folderId,
    spaceId: state.spaceId,
    home: kind === 'today' ? undefined : tab.home ?? tab.url,
  })
}

/** Drag and drop: put `id` before `beforeId` (or at the end) of a section. */
export function moveTab(id: string, kind: Kind, beforeId?: string, folderId?: string) {
  if (id === beforeId) return
  setKind(id, kind, folderId)
  const tab = state.tabs.find((t) => t.id === id)
  if (!tab) return
  const tabs = state.tabs.filter((t) => t.id !== id)
  const at = beforeId ? tabs.findIndex((t) => t.id === beforeId) : -1
  tabs.splice(at < 0 ? tabs.length : at, 0, tab)
  set({ tabs })
}

export function clearToday() {
  state.tabs
    .filter((t) => t.kind === 'today' && t.spaceId === state.spaceId && t.id !== state.active[state.spaceId])
    .forEach((t) => closeTab(t.id))
}

export function addFolder() {
  set({ folders: [...state.folders, { id: uid(), spaceId: state.spaceId, name: 'New folder', open: true }] })
}
export function patchFolder(id: string, patch: Partial<Folder>) {
  set({ folders: state.folders.map((f) => (f.id === id ? { ...f, ...patch } : f)) })
}
export function removeFolder(id: string) {
  set({
    folders: state.folders.filter((f) => f.id !== id),
    tabs: state.tabs.map((t) => (t.folderId === id ? { ...t, folderId: undefined } : t)),
  })
}

export function switchSpace(id: string) {
  set({ spaceId: id, split: null })
  if (!activeTab()) openTab(NEW_TAB)
}
export function addSpace() {
  const id = uid()
  // Give each new space its own colors so you can tell where you are.
  const preset = PRESETS[state.spaces.length % PRESETS.length]
  const space: Space = { id, name: `Space ${state.spaces.length + 1}`, colors: [preset.color, preset.color2] }
  set({ spaces: [...state.spaces, space] })
  switchSpace(id)
}
export function patchSpace(id: string, patch: Partial<Space>) {
  set({ spaces: state.spaces.map((s) => (s.id === id ? { ...s, ...patch } : s)) })
}
export function removeSpace(id: string) {
  if (state.spaces.length < 2) return
  state.tabs.filter((t) => t.spaceId === id && t.kind !== 'fav').forEach((t) => unload(t.id))
  const spaces = state.spaces.filter((s) => s.id !== id)
  set({
    spaces,
    tabs: state.tabs
      .filter((t) => t.spaceId !== id || t.kind === 'fav')
      .map((t) => (t.spaceId === id ? { ...t, spaceId: spaces[0].id } : t)),
    folders: state.folders.filter((f) => f.spaceId !== id),
  })
  if (state.spaceId === id) switchSpace(spaces[0].id)
}

export function toggleSidebar() {
  const { look } = state.settings
  // An auto-hiding sidebar is only brought out or put away; the setting stays.
  if (look.tabs === 'vertical' && look.sidebarAutoHide) window.dispatchEvent(new Event('uni-peek'))
  else set({ sidebar: !state.sidebar })
}
export const setSettings = (patch: Partial<Settings>) => set({ settings: { ...state.settings, ...patch } })

export function toggleSplit(other?: string) {
  const tab = activeTab()
  if (state.split) return set({ split: null })
  if (!tab || isPage(tab.url)) return
  const partner = other ?? [...state.tabs]
    .filter((t) => t.id !== tab.id && !isPage(t.url) && state.live[t.id])
    .sort((a, b) => state.live[b.id].seen - state.live[a.id].seen)[0]?.id
  if (partner && partner !== tab.id) set({ split: [tab.id, partner] })
}

export function toggleFavorite(title: string, url: string) {
  const existing = state.tabs.find((t) => t.kind === 'fav' && t.home === url)
  if (!existing) return set({ tabs: [...state.tabs, { ...favorite(title, url), spaceId: state.spaceId }] })
  unload(existing.id)
  set({ tabs: state.tabs.filter((t) => t.id !== existing.id) })
}

export function finishSetup() {
  set({ setupDone: true })
  if (!activeTab()) openTab(NEW_TAB)
}
export const restartSetup = () => set({ setupDone: false })

export function toggleSite(site: string) {
  const { allow } = state.settings
  setSettings({ allow: allow.includes(site) ? allow.filter((s) => s !== site) : [...allow, site] })
}

/** Turn whatever was typed into an address. */
export function toUrl(input: string) {
  const q = input.trim()
  if (/^(https?|file|chrome-extension|uni):\/\//i.test(q) || /^about:/i.test(q)) return q
  if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/\S*)?$/i.test(q)) return `http://${q}`
  if (/^[^\s/]+\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(q)) return `https://${q}`
  return ENGINES[state.settings.engine].url + encodeURIComponent(q)
}
