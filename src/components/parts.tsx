//! Menus, panels and drag handling shared by the sidebar and the tab strip.
import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { Download, Ellipsis, KeyRound, LoaderCircle, Puzzle } from 'lucide-react'
import * as store from '../store'
import type { Extension } from './InstallDialog'
import type { Offer } from '../App'
import { PRESETS } from '../theme'

export type Panel = 'extensions' | 'downloads' | 'menu' | null
export interface DownloadItem {
  id: number; name: string; path: string; url: string
  received: number; total: number; state: 'active' | 'done' | 'failed' | 'review'
}
export interface Menu { x: number; y: number; items: ([string, () => void] | null)[] }
/** `within` keeps the menu inside a column, where no page can be drawn over it. */
export type OpenMenu = (e: React.MouseEvent, items: Menu['items'], within?: DOMRect) => void

/** What the tab layouts need from the app. */
export interface ChromeProps {
  panel: Panel
  setPanel: (p: Panel) => void
  openMenu: OpenMenu
  notice: { text: string; busy?: boolean } | null
  popup: string | null
  setPopup: (url: string | null) => void
  onNewTab: () => void
  offer: Offer | null
  clearOffer: () => void
}

export function useDownloads() {
  const [items, setItems] = useState<DownloadItem[]>([])
  const refresh = useCallback(() => void invoke<DownloadItem[]>('downloads').then(setItems), [])
  useEffect(() => {
    refresh()
    const subs = [listen('downloads', refresh), listen('download-started', refresh)]
    return () => subs.forEach((p) => p.then((off) => off()))
  }, [refresh])
  return items
}

/** Pop the page's video out into its own window, or put it back. */
export async function togglePip(id: string) {
  if ((await invoke<string>('tab_pip', { id })) === 'none') {
    window.dispatchEvent(new CustomEvent('uni-notice', { detail: 'No video found on this page.' }))
  }
}

export function tabMenu(s: store.State, t: store.Tab): Menu['items'] {
  const live = s.live[t.id]
  return [
    t.kind !== 'fav' ? ['Add to favorites', () => store.setKind(t.id, 'fav')] : ['Remove from favorites', () => store.setKind(t.id, 'today')],
    t.kind === 'pinned' ? ['Unpin', () => store.setKind(t.id, 'today')] : ['Pin to this space', () => store.setKind(t.id, 'pinned')],
    ['Duplicate', () => store.openTab(t.url, { private: t.private })],
    ['Copy link', () => void navigator.clipboard.writeText(t.url)],
    ['Open in split view', () => store.toggleSplit(t.id)],
    ...(live ? [['Picture in picture', () => void togglePip(t.id)]] as Menu['items'] : []),
    ...(live ? [[live.muted ? 'Unmute' : 'Mute', () => void invoke('tab_action', { id: t.id, action: 'mute' })]] as Menu['items'] : []),
    null,
    // Favorites and pinned tabs stay where they are when closed; they only stop using memory.
    ...(t.kind === 'today'
      ? [['Close', () => store.closeTab(t.id)]] as Menu['items']
      : [
          ...(live ? [['Close', () => store.closeTab(t.id)]] as Menu['items'] : []),
          ['Delete', () => { store.setKind(t.id, 'today'); store.closeTab(t.id) }],
        ] as Menu['items']),
  ]
}

/** Right-click menu for the current space. */
export function spaceMenu(s: store.State, rename: () => void): Menu['items'] {
  const space = s.spaces.find((x) => x.id === s.spaceId)!
  return [
    ['Rename space', rename],
    ['Next color', () => {
      const at = PRESETS.findIndex((p) => p.color === space.colors?.[0])
      const p = PRESETS[(at + 1) % PRESETS.length]
      store.patchSpace(space.id, { colors: [p.color, p.color2] })
    }],
    ['Customize colors', () => store.openTab('uni://settings')],
    ['Use app colors', () => store.patchSpace(space.id, { colors: undefined })],
    ['New folder', store.addFolder],
    null,
    ['Delete space', () => store.removeSpace(space.id)],
  ]
}

/** Drag and drop between favorites, pinned tabs and today's tabs. */
export function useTabDrag() {
  const [drop, setDrop] = useState<string | null>(null)
  const dragProps = (id: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => e.dataTransfer.setData('text/uni-tab', id),
  })
  const dropProps = (key: string, kind: store.Kind, beforeId?: string, folderId?: string) => ({
    'data-drop': drop === key || undefined,
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('text/uni-tab')) return
      e.preventDefault()
      e.stopPropagation()
      setDrop(key)
    },
    onDragLeave: () => setDrop(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setDrop(null)
      store.moveTab(e.dataTransfer.getData('text/uni-tab'), kind, beforeId, folderId)
    },
  })
  return { dragProps, dropProps }
}

export function ContextMenu({ menu, close }: { menu: Menu; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <>
      <div className="scrim" onClick={close} onContextMenu={(e) => { e.preventDefault(); close() }} />
      <div ref={ref} className="context" style={{ left: menu.x, top: menu.y }} role="menu">
        {menu.items.map((item, i) => item
          ? <button key={i} role="menuitem" onClick={() => { item[1](); close() }}>{item[0]}</button>
          : <hr key={i} />)}
      </div>
    </>
  )
}

/** The buttons that open the panels. */
export function PanelButtons({ panel, setPanel, only }: Pick<ChromeProps, 'panel' | 'setPanel'> & { only: Exclude<Panel, null> }) {
  const downloads = useDownloads()
  const label = { downloads: 'Downloads (Ctrl+J)', extensions: 'Extensions', menu: 'More' }[only]
  const Icon = { downloads: Download, extensions: Puzzle, menu: Ellipsis }[only]
  return (
    <button title={label} className={panel === only ? 'on' : ''} onClick={() => setPanel(panel === only ? null : only)}>
      <Icon />{only === 'downloads' && downloads.some((d) => d.state === 'active') && <i className="dot" />}
    </button>
  )
}

/** Password offer, notices and whichever panel is open. */
export function Panels({ panel, setPanel, notice, popup, setPopup, offer, clearOffer }: ChromeProps) {
  const s = store.useStore()
  const downloads = useDownloads()
  const activeId = s.active[s.spaceId]
  return (
    <>
      {offer && (
        <div className="panel offer" role="alertdialog" aria-label="Save password">
          <h3><KeyRound />{offer.update ? 'Update password?' : 'Save password?'}</h3>
          <p>{offer.username || 'No username'} on {offer.site}</p>
          <div>
            <button className="secondary" onClick={() => { invoke('pw_answer', { save: false }); clearOffer() }}>Not now</button>
            <button className="primary" onClick={() => { invoke('pw_answer', { save: true }).finally(clearOffer) }}>{offer.update ? 'Update' : 'Save'}</button>
          </div>
        </div>
      )}

      {notice && (
        <div className="notice" role="status">
          {notice.busy && <LoaderCircle className="spin" />}
          {notice.text}
        </div>
      )}

      {panel === 'extensions' && <ExtensionPanel popup={popup} setPopup={setPopup} close={() => setPanel(null)} />}
      {panel === 'downloads' && (
        <div className="panel">
          <h3>Downloads</h3>
          {downloads.slice(0, 4).map((d) => <DownloadRow key={d.id} item={d} />)}
          {!downloads.length && <p className="hint">Files you download appear here.</p>}
          <button className="link" onClick={() => { setPanel(null); store.openTab('uni://downloads') }}>Show all downloads</button>
        </div>
      )}
      {panel === 'menu' && (
        <div className="panel menu-list" onClick={() => setPanel(null)}>
          <button onClick={() => store.openTab(store.NEW_TAB, { private: true })}>New private tab<kbd>Ctrl+Shift+N</kbd></button>
          <button onClick={() => store.reopen()}>Reopen closed tab<kbd>Ctrl+Shift+T</kbd></button>
          <button onClick={() => store.openTab('uni://history')}>History<kbd>Ctrl+H</kbd></button>
          <button onClick={() => store.openTab('uni://passwords')}>Passwords</button>
          <button onClick={() => store.openTab('uni://settings')}>Settings<kbd>Ctrl+,</kbd></button>
          {['print', 'devtools', 'zoomIn', 'zoomOut', 'zoomReset'].map((action) => (
            <button key={action} disabled={!s.live[activeId]} onClick={() => invoke('tab_action', { id: activeId, action })}>
              {{ print: 'Print', devtools: 'Developer tools', zoomIn: 'Zoom in', zoomOut: 'Zoom out', zoomReset: 'Actual size' }[action]}
              <kbd>{{ print: 'Ctrl+P', devtools: 'F12', zoomIn: 'Ctrl++', zoomOut: 'Ctrl+-', zoomReset: 'Ctrl+0' }[action]}</kbd>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function ExtensionPanel({ popup, setPopup, close }: { popup: string | null; setPopup: (u: string | null) => void; close: () => void }) {
  const [list, setList] = useState<Extension[]>()
  useEffect(() => {
    invoke<Extension[]>('ext_list').then(setList, () => setList([]))
  }, [])
  return (
    <div className="panel">
      <h3>Extensions</h3>
      {list?.filter((e) => e.enabled).map((e) => {
        const page = e.popup ?? e.options
        return (
          <button key={e.id} className={`row${popup === page ? ' on' : ''}`} disabled={!page} onClick={() => setPopup(popup === page ? null : page!)}>
            {e.icon ? <img src={e.icon} alt="" width={18} height={18} /> : <Puzzle size={18} />}
            <span>{e.name}</span>
          </button>
        )
      })}
      {list && !list.length && <p className="hint">Nothing installed yet. Get one from the Chrome Web Store.</p>}
      <button className="link" onClick={() => { close(); store.openTab('uni://extensions') }}>Manage extensions</button>
      <button className="link" onClick={() => { close(); store.openTab('https://chromewebstore.google.com/') }}>Open Chrome Web Store</button>
    </div>
  )
}

export function DownloadRow({ item }: { item: DownloadItem }) {
  const act = (action: string) => invoke('download_action', { id: item.id, action })
  const size = (n: number) => n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1e3)} KB`
  return (
    <div className="download">
      <button className="name" title={item.path} disabled={item.state !== 'done'} onClick={() => act('open')}>{item.name}</button>
      <small>
        {item.state === 'active' && item.total > 0 && item.received >= item.total ? 'Waiting for you to choose Keep' : item.state === 'active' ? `${size(item.received)}${item.total > 0 ? ` of ${size(item.total)}` : ''}` : item.state === 'done' ? size(item.received) : item.state === 'review' ? 'Keep this program?' : 'Download stopped'}
      </small>
      {item.state === 'active'
        ? <button className="link" onClick={() => act('cancel')}>Cancel</button>
        : item.state === 'review'
        ? <>
            <button className="link" onClick={() => act('keep')}>Keep</button>
            <button className="link" onClick={() => act('delete')}>Delete</button>
          </>
        : <>
            {item.state === 'done' && <button className="link" onClick={() => act('folder')}>Show in folder</button>}
            <button className="link" onClick={() => act('remove')}>Remove</button>
          </>}
      {item.state === 'active' && item.total > 0 && <progress value={item.received} max={item.total} />}
    </div>
  )
}
