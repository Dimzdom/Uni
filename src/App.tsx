import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import * as store from './store'
import TopBar from './components/TopBar'
import Sidebar from './components/Sidebar'
import TabStrip from './components/TabStrip'
import DevTools, { useDevTools } from './components/DevTools'
import { ContextMenu, Panels, useDownloads, type ChromeProps, type Menu, type Panel } from './components/parts'
import CommandBar, { type CommandMode } from './components/CommandBar'
import InstallDialog, { type Extension } from './components/InstallDialog'
import Pages from './components/Pages'
import Onboarding from './components/Onboarding'
import { applyLook } from './theme'
import { useModStyles } from './mods'
import { useAutoUpdate } from './update'
import PrivacyGate, { PRIVACY_VERSION } from './components/PrivacyGate'
import KeepDialog from './components/KeepDialog'
import { TOP, useAutoHide } from './autohide'

export interface Offer { site: string; username: string; update: boolean }

/** Keys that act on the page itself. */
function pageAction(e: KeyboardEvent) {
  if (e.altKey) return null
  if (e.key === 'F12') return 'devtools'
  if (e.key === 'F5') return 'reload'
  if (!e.ctrlKey) return null
  if (e.shiftKey && e.code === 'KeyI') return 'devtools'
  if (e.key === '+' || e.key === '=') return 'zoomIn'
  if (e.key === '-' || e.key === '_') return 'zoomOut'
  if (e.key === '0') return 'zoomReset'
  if (e.shiftKey) return null
  return e.code === 'KeyR' ? 'reload' : e.code === 'KeyP' ? 'print' : null
}

/** Gap between the two halves of a split view. */
const GAP = 8

export default function App() {
  useModStyles()
  const s = store.useStore()
  const accepted = s.settings.privacy >= PRIVACY_VERSION
  useAutoUpdate(s.ready && accepted && s.settings.autoUpdate)
  // A finished program waits for an answer. "Later" leaves it in the list.
  const downloads = useDownloads()
  const [later, setLater] = useState<number[]>([])
  const review_ = downloads.find((d) => d.state === 'review' && !later.includes(d.id))
  const tab = store.activeTab(s)
  const [command, setCommand] = useState<CommandMode | null>(null)
  const [review, setReview] = useState<Extension | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [offer, setOffer] = useState<Offer | null>(null)
  const [notice, setNotice] = useState<{ text: string; busy?: boolean } | null>(null)
  const [still, setStill] = useState<string | null>(null)
  const [covered, setCovered] = useState(false)
  const [popup, setPopup] = useState<string | null>(null)
  const [rect, setRect] = useState({ x: 0, y: 0, w: 0, h: 0 })
  const stage = useRef<HTMLDivElement>(null)

  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)

  const { look } = s.settings
  const horizontal = look.tabs === 'horizontal'
  // With tabs on top, menus drop over the page, so the page has to step aside for them.
  const dropdown = horizontal && (panel !== null || menu !== null || offer !== null)
  const overlay = command !== null || review !== null || !!review_ || dropdown
  const gated = s.ready && !accepted
  const setup = s.ready && (!s.setupDone || gated)
  const right = look.sidebarSide === 'right'
  const autoHide = !horizontal && look.sidebarAutoHide && !fullscreen
  const sidebar = useAutoHide(autoHide && !setup, right, look.sidebarWidth, offer !== null)
  // Clicks on a page never reach the interface, so what's open in the sidebar leaves with it.
  useEffect(() => {
    if (!autoHide || sidebar.open) return
    setPanel(null)
    setMenu(null)
  }, [autoHide, sidebar.open])

  const shortcut = useCallback((key: string, shift: boolean) => {
    const now = store.get()
    if (!now.setupDone || now.settings.privacy < PRIVACY_VERSION) return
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
      if (key === 'm') invoke('mods_disable_all').then(() => window.dispatchEvent(new CustomEvent('uni-notice', { detail: 'All mods are off.' })))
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
      listen('download-started', () => {
        const { tabs, sidebarAutoHide } = store.get().settings.look
        // An auto-hiding sidebar keeps out of the way; its download button shows a dot.
        if (tabs === 'vertical' && !sidebarAutoHide) setPanel('downloads')
      }),
      listen<Offer>('password-offer', ({ payload }) => {
        setOffer(payload)
        const { sidebar, settings: { look } } = store.get()
        if (!sidebar && look.tabs === 'vertical' && !look.sidebarAutoHide) store.toggleSidebar()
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
      const action = pageAction(e)
      if (action) {
        e.preventDefault()
        const current = store.activeTab()
        if (current && !store.isPage(current.url)) invoke('tab_action', { id: current.id, action })
        return
      }
      if (!e.ctrlKey || e.altKey) return
      const key = e.key.toLowerCase()
      const ours = e.shiftKey ? ['t', 'n', 'e', 'm', 'tab'] : [...'twlsdhje,\\123456789', 'tab']
      if (ours.includes(key)) {
        e.preventDefault()
        shortcut(key, e.shiftKey)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shortcut])

  const { theme, adblock, cookies, allow, sleepMinutes, pipAuto, pipSize, downloadWarnings } = s.settings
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
    // Nothing is fetched before the privacy policy is accepted.
    invoke('set_prefs', { prefs: { theme, dark, material: look.material, adblock: accepted && adblock, cookies, allow, pipAuto, pipSize, edgeWarnings: downloadWarnings === 'edge' } })
  }, [s.ready, accepted, theme, dark, look.material, adblock, cookies, allow, pipAuto, pipSize, downloadWarnings])

  useEffect(() => {
    const show = (e: Event) => setNotice({ text: (e as CustomEvent<string>).detail })
    window.addEventListener('uni-notice', show)
    return () => window.removeEventListener('uni-notice', show)
  }, [])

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
  }, [s.sidebar, fullscreen, horizontal, look.sidebarSide, look.sidebarWidth, look.sidebarAutoHide, look.gap])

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
  const dev = useDevTools(s, tab, !covered && !setup && !fullscreen ? shown : [], rect)
  const page = dev.page
  const views = covered || setup || !page.w ? [] : shown.map((t, i) => {
    const w = splitIds ? (page.w - GAP) / 2 : page.w
    // Leave room beside the page for an extension's popup.
    const room = popup && i === shown.length - 1 ? 380 : 0
    return {
      id: t.id, url: t.url, private: !!t.private,
      x: page.x + i * (w + GAP), y: page.y, w: w - room, h: page.h,
      radius: fullscreen ? 0 : look.radius,
    }
  })
  // One view per popup address, so switching extensions can't show the previous one.
  const popupId = popup ? `popup-${new URL(popup).host}` : null
  // The part of the window where the sidebar is drawn over the pages.
  const cover = sidebar.open ? { x: right ? window.innerWidth - look.sidebarWidth : 0, y: TOP, w: look.sidebarWidth, h: window.innerHeight - TOP } : null
  if (popup && popupId && !covered && rect.w) {
    const edge = cover && right ? Math.min(page.x + page.w, cover.x) : page.x + page.w
    views.push({
      id: popupId, url: popup, private: false,
      x: edge - 372, y: page.y, w: 372, h: page.h, radius: look.radius,
    })
  }
  // The tabs being looked at, even while a menu hides them. Leaving one can pop its video out.
  const current = setup ? [] : shown.map((t) => t.id)
  const signature = JSON.stringify([views, dev.docks, current, cover])
  useEffect(() => {
    if (!s.ready) return
    invoke('layout', { views, docks: dev.docks, current, cover }).then(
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

  const chrome: ChromeProps = {
    panel,
    setPanel,
    openMenu: (e, items, within) => {
      e.preventDefault()
      e.stopPropagation()
      const height = items.length * 30 + 12
      const [left, right] = within ? [within.left + 4, within.right - 204] : [4, window.innerWidth - 208]
      setMenu({ x: Math.max(left, Math.min(e.clientX, right)), y: Math.min(e.clientY, window.innerHeight - height - 8), items })
    },
    notice,
    popup,
    setPopup,
    onNewTab: () => setCommand('new'),
    offer,
    clearOffer: () => setOffer(null),
  }
  const shape = autoHide ? ` autohide${sidebar.open ? ' peek' : ''}` : s.sidebar ? '' : ' compact'
  const layout = horizontal ? ' horizontal' : `${shape}${right ? ' mirrored' : ''}`

  return (
    <div className={`app${layout}${fullscreen ? ' full' : ''}${setup ? ' setting-up' : ''}`}>
      <i className="grain" />
      {horizontal && !gated && <TabStrip {...chrome} />}
      <TopBar onAddress={() => setCommand('current')} horizontal={horizontal} showNotice={horizontal || (autoHide && !sidebar.open)} panel={panel} setPanel={setPanel} notice={notice} />
      {!horizontal && !gated && <Sidebar {...chrome} onEditing={sidebar.setEditing} />}
      <main ref={stage} className="stage">
        {!gated && tab && store.isPage(tab.url) && <Pages tab={tab} onSearch={() => setCommand('current')} />}
        {webTab && overlay && still && <img className="still" src={still} alt="" />}
      </main>
      <DevTools dev={dev} />
      {dropdown && (panel || offer) && (
        <>
          <div className="scrim" onClick={() => { setPanel(null); setOffer(null) }} />
          <div className="dropdown"><Panels {...chrome} notice={null} /></div>
        </>
      )}
      {menu && <ContextMenu menu={menu} close={() => setMenu(null)} />}
      {gated ? <PrivacyGate /> : setup && <Onboarding />}
      {review_ && !setup && <KeepDialog item={review_} onLater={() => setLater([...later, review_.id])} />}
      {command && <CommandBar mode={command} onClose={() => setCommand(null)} />}
      {review && <InstallDialog extension={review} onClose={(text) => {
        setReview(null)
        if (text) setNotice({ text })
      }} />}
    </div>
  )
}
