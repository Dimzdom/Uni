import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import * as store from './store'
import TopBar from './components/TopBar'
import Sidebar, { type Panel } from './components/Sidebar'
import CommandBar, { type CommandMode } from './components/CommandBar'
import InstallDialog, { type Extension } from './components/InstallDialog'
import Pages from './components/Pages'
import Onboarding from './components/Onboarding'
import { applyLook } from './theme'

export interface Offer { site: string; username: string; update: boolean }

/** Gap between the two halves of a split view. */
const GAP = 8

export default function App() {
  const s = store.useStore()
  const tab = store.activeTab(s)
  const [command, setCommand] = useState<CommandMode | null>(null)
  const [review, setReview] = useState<Extension | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [notice, setNotice] = useState<{ text: string; busy?: boolean } | null>(null)
  const [still, setStill] = useState<string | null>(null)
  const [covered, setCovered] = useState(false)
  const [popup, setPopup] = useState<string | null>(null)
  const [rect, setRect] = useState({ x: 0, y: 0, w: 0, h: 0 })
  const stage = useRef<HTMLDivElement>(null)

  const [offer, setOffer] = useState<Offer | null>(null)
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)

  const overlay = command !== null || review !== null
  const setup = s.ready && !s.setupDone

  const shortcut = useCallback((key: string, shift: boolean) => {
    const now = store.get()
    if (!now.setupDone) return
    const current = store.activeTab(now)
    const ordered = now.tabs.filter((t) => t.kind === 'fav' || t.spaceId === now.spaceId)
    const order: store.Kind[] = ['fav', 'pinned', 'today']
    ordered.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    if (key === 'tab') {
      const at = ordered.findIndex((t) => t.id === current?.id)
      const next = ordered[(at + (shift ? -1 : 1) + ordered.length) % ordered.length]
      if (next) store.select(next.id)
    } else if (/^[1-9]$/.test(key)) {
      const next = key === '9' ? ordered.at(-1) : ordered[Number(key) - 1]
      if (next) store.select(next.id)
    } else if (shift) {
      if (key === 't') store.reopen()
      if (key === 'n') store.openTab(store.NEW_TAB, { private: true })
      if (key === 'e') store.openTab('uni://extensions')
    } else if (key === 't') setCommand('new')
    else if (key === 'l') setCommand('current')
    else if (key === 'w') current && store.closeTab(current.id)
    else if (key === 's') store.toggleSidebar()
    else if (key === 'd') current && store.setKind(current.id, current.kind === 'today' ? 'pinned' : 'today')
    else if (key === 'h') store.openTab('uni://history')
    else if (key === 'j') store.openTab('uni://downloads')
    else if (key === 'e') setCommand('current')
    else if (key === ',') store.openTab('uni://settings')
    else if (key === '\\') store.toggleSplit()
  }, [])

  // Restore the session, then listen to the engine.
  useEffect(() => {
    const subs = [
      listen<{ id: string } & Partial<store.Tab> & Partial<store.Live>>('tab', ({ payload }) => {
        const { id, url, title, favicon, ...live } = payload
        if (!store.get().tabs.some((t) => t.id === id)) return
        if (url !== undefined) store.patchTab(id, { url })
        if (title) store.patchTab(id, { title })
        if (favicon !== undefined) store.patchTab(id, { favicon: favicon || undefined })
        if (Object.keys(live).length) store.patchLive(id, live)
      }),
      listen<string>('open-url', ({ payload }) => store.openTab(payload)),
      listen<string>('forget-tab', ({ payload }) => store.closeTab(payload, true)),
      listen<{ key: string; shift: boolean }>('shortcut', ({ payload }) => shortcut(payload.key, payload.shift)),
      listen<boolean>('fullscreen', ({ payload }) => setFullscreen(payload)),
      listen<string>('ext-progress', ({ payload }) => setNotice({ text: payload, busy: true })),
      listen<string>('ext-error', ({ payload }) => setNotice({ text: payload })),
      listen<Extension>('ext-review', ({ payload }) => {
        setNotice(null)
        setReview(payload)
      }),
      listen('download-started', () => setPanel('downloads')),
      listen<Offer>('password-offer', ({ payload }) => {
        setOffer(payload)
        if (!store.get().sidebar) store.toggleSidebar()
      }),
    ]
    Promise.all(subs).then(async () => {
      await store.hydrate()
      const url = await invoke<string | null>('startup_url')
      if (url) store.openTab(url)
    })
    return () => subs.forEach((p) => p.then((off) => off()))
  }, [shortcut])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey) return
      const key = e.key.toLowerCase()
      const ours = e.shiftKey ? ['t', 'n', 'e', 'tab'] : [...'twlsdhje,\\123456789', 'tab']
      if (ours.includes(key)) {
        e.preventDefault()
        shortcut(key, e.shiftKey)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shortcut])

  const { theme, adblock, cookies, allow, look, sleepMinutes } = s.settings
  const dark = theme === 'dark' || (theme === 'system' && systemDark)
  const space = s.spaces.find((x) => x.id === s.spaceId)
  const colors: [string, string] = tab?.private ? ['#8a3ffc', '#35125e'] : space?.colors ?? [look.color, look.color2]

  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)')
    const change = () => setSystemDark(system.matches)
    system.addEventListener('change', change)
    return () => system.removeEventListener('change', change)
  }, [])
  useLayoutEffect(() => applyLook(look, dark, colors), [look, dark, colors[0], colors[1]])
  useEffect(() => {
    if (!s.ready) return
    invoke('set_prefs', { prefs: { theme, dark, material: look.material, adblock, cookies, allow } })
  }, [s.ready, theme, dark, look.material, adblock, cookies, allow])

  // Background tabs go to sleep after a while.
  useEffect(() => {
    if (!sleepMinutes) return
    const timer = setInterval(() => {
      const now = store.get()
      for (const [id, live] of Object.entries(now.live)) {
        const onScreen = id === now.active[now.spaceId] || now.split?.includes(id)
        if (onScreen) store.patchLive(id, { seen: Date.now() })
        else if (!live.asleep && !live.audible && Date.now() - live.seen > sleepMinutes * 60_000) {
          invoke('tab_sleep', { id })
          store.patchLive(id, { asleep: true })
        }
      }
    }, 30_000)
    return () => clearInterval(timer)
  }, [sleepMinutes])

  useLayoutEffect(() => {
    const el = stage.current!
    const measure = () => {
      const r = el.getBoundingClientRect()
      setRect({ x: r.x, y: r.y, w: r.width, h: r.height })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [s.sidebar, fullscreen, look.sidebarSide, look.sidebarWidth, look.gap])

  // Native page views sit above the interface, so freeze a still before drawing over them.
  const webTab = tab && !store.isPage(tab.url) ? tab : undefined
  useEffect(() => {
    if (!overlay) {
      setCovered(false)
      return
    }
    let cancelled = false
    const shot = webTab ? invoke<string | null>('snapshot', { id: webTab.id }) : Promise.resolve(null)
    shot.catch(() => null).then((image) => {
      if (cancelled) return
      setStill(image)
      setCovered(true)
    })
    return () => {
      cancelled = true
    }
  }, [overlay])

  // Tell the engine exactly which pages belong on screen.
  const splitIds = s.split && tab && s.split.includes(tab.id) ? s.split : null
  const ids = splitIds ?? (tab ? [tab.id] : [])
  const shown = ids
    .map((id) => s.tabs.find((t) => t.id === id))
    .filter((t): t is store.Tab => !!t && !store.isPage(t.url))
  const views = covered || setup || !rect.w ? [] : shown.map((t, i) => {
    const w = splitIds ? (rect.w - GAP) / 2 : rect.w
    // Leave room beside the page for an extension's popup.
    const room = popup && i === shown.length - 1 ? 380 : 0
    return {
      id: t.id, url: t.url, private: !!t.private,
      x: rect.x + i * (w + GAP), y: rect.y, w: w - room, h: rect.h,
      radius: fullscreen ? 0 : look.radius,
    }
  })
  // One view per popup address, so switching extensions can't show the previous one.
  const popupId = popup ? `popup-${new URL(popup).host}` : null
  if (popup && popupId && !covered && rect.w) {
    views.push({
      id: popupId, url: popup, private: false,
      x: rect.x + rect.w - 372, y: rect.y, w: 372, h: rect.h, radius: look.radius,
    })
  }
  const signature = JSON.stringify(views)
  useEffect(() => {
    if (!s.ready) return
    invoke('layout', { views }).then(
      () => shown.forEach((t) => !store.get().live[t.id] && store.patchLive(t.id, {})),
      (e) => setNotice({ text: `Couldn't show the page: ${e}` }),
    )
  }, [signature, s.ready])

  useEffect(() => {
    if (!popupId) return
    return () => void invoke('tab_close', { id: popupId })
  }, [popupId])
  useEffect(() => setPopup(null), [tab?.id])

  useEffect(() => {
    if (!notice || notice.busy) return
    const timer = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  return (
    <div className={`app${fullscreen ? ' full' : ''}${s.sidebar ? '' : ' compact'}${look.sidebarSide === 'right' ? ' mirrored' : ''}${setup ? ' setting-up' : ''}`}>
      <i className="grain" />
      <TopBar onAddress={() => setCommand('current')} />
      <Sidebar
        panel={panel}
        setPanel={setPanel}
        notice={notice}
        popup={popup}
        setPopup={setPopup}
        onNewTab={() => setCommand('new')}
        offer={offer}
        clearOffer={() => setOffer(null)}
      />
      <main ref={stage} className="stage">
        {tab && store.isPage(tab.url) && <Pages tab={tab} onSearch={() => setCommand('current')} />}
        {webTab && overlay && still && <img className="still" src={still} alt="" />}
      </main>
      {setup && <Onboarding />}
      {command && <CommandBar mode={command} onClose={() => setCommand(null)} />}
      {review && <InstallDialog extension={review} onClose={(text) => {
        setReview(null)
        if (text) setNotice({ text })
      }} />}
    </div>
  )
}
