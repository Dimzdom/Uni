import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { ChevronRight, Download, Ellipsis, Folder, FolderOpen, FolderPlus, Moon, Plus, Puzzle, Volume2, VolumeX, X, VenetianMask, LoaderCircle, KeyRound } from 'lucide-react'
import * as store from '../store'
import Favicon from './Favicon'
import type { Extension } from './InstallDialog'
import type { Offer } from '../App'
import { PRESETS } from '../theme'

export type Panel = 'extensions' | 'downloads' | 'menu' | null
export interface DownloadItem {
  id: number; name: string; path: string; url: string
  received: number; total: number; state: 'active' | 'done' | 'failed'
}

interface Menu { x: number; y: number; items: ([string, () => void] | null)[] }

interface Props {
  panel: Panel
  setPanel: (p: Panel) => void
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

export default function Sidebar({ panel, setPanel, notice, popup, setPopup, onNewTab, offer, clearOffer }: Props) {
  const s = store.useStore()
  const aside = useRef<HTMLElement>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [drop, setDrop] = useState<string | null>(null)
  const downloads = useDownloads()
  const space = s.spaces.find((x) => x.id === s.spaceId)!
  const activeId = s.active[s.spaceId]
  const mine = s.tabs.filter((t) => t.spaceId === s.spaceId)
  const favorites = s.tabs.filter((t) => t.kind === 'fav')
  const pinned = mine.filter((t) => t.kind === 'pinned')
  // A blank tab is what "New tab" stands for, so it doesn't get its own row.
  const today = mine.filter((t) => t.kind === 'today' && (t.url !== store.NEW_TAB || t.private))
  const blank = mine.some((t) => t.id === activeId && t.url === store.NEW_TAB && !t.private)

  const openMenu = (e: React.MouseEvent, items: Menu['items']) => {
    e.preventDefault()
    e.stopPropagation()
    // Stay inside the sidebar; pages are drawn over anything that leaves it.
    const height = items.length * 30 + 12
    const side = aside.current!.getBoundingClientRect()
    const x = Math.max(side.left + 4, Math.min(e.clientX, side.right - 204))
    setMenu({ x, y: Math.min(e.clientY, window.innerHeight - height - 8), items })
  }

  const tabMenu = (t: store.Tab): Menu['items'] => [
    t.kind !== 'fav' ? ['Add to favorites', () => store.setKind(t.id, 'fav')] : ['Remove from favorites', () => store.setKind(t.id, 'today')],
    t.kind === 'pinned' ? ['Unpin', () => store.setKind(t.id, 'today')] : ['Pin to this space', () => store.setKind(t.id, 'pinned')],
    ['Duplicate', () => store.openTab(t.url, { private: t.private })],
    ['Copy link', () => void navigator.clipboard.writeText(t.url)],
    ['Open in split view', () => store.toggleSplit(t.id)],
    ...(s.live[t.id] ? [
      [s.live[t.id].muted ? 'Unmute' : 'Mute', () => void invoke('tab_action', { id: t.id, action: 'mute' })],
    ] as Menu['items'] : []),
    // Unloading what's on screen would only reload it.
    ...(s.live[t.id] && t.id !== activeId && !s.split?.includes(t.id) ? [['Unload', () => store.unload(t.id)]] as Menu['items'] : []),
    null,
    t.kind === 'today'
      ? ['Close', () => store.closeTab(t.id)]
      : ['Delete', () => { store.setKind(t.id, 'today'); store.closeTab(t.id) }],
  ]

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

  const row = (t: store.Tab) => {
    const live = s.live[t.id]
    return (
      <div
        key={t.id}
        className={`tab${t.id === activeId ? ' active' : ''}${s.split?.includes(t.id) ? ' paired' : ''}${t.kind === 'pinned' && !live ? ' idle' : ''}`}
        onClick={() => store.select(t.id)}
        onAuxClick={(e) => e.button === 1 && store.closeTab(t.id)}
        onContextMenu={(e) => openMenu(e, tabMenu(t))}
        title={t.title}
        {...dragProps(t.id)}
        {...dropProps(t.id, t.kind, t.id, t.folderId)}
      >
        {live?.loading ? <LoaderCircle className="favicon spin" size={16} /> : <Favicon tab={t} />}
        <span>{t.title}</span>
        {t.private && <VenetianMask className="badge" />}
        {live?.asleep && <Moon className="badge" />}
        {(live?.audible || live?.muted) && (
          <button title={live.muted ? 'Unmute' : 'Mute'} onClick={(e) => { e.stopPropagation(); invoke('tab_action', { id: t.id, action: 'mute' }) }}>
            {live.muted ? <VolumeX /> : <Volume2 />}
          </button>
        )}
        {(t.kind === 'today' || live) && (
          <button className="x" title="Close (Ctrl+W)" onClick={(e) => { e.stopPropagation(); store.closeTab(t.id) }}><X /></button>
        )}
      </div>
    )
  }

  const rename = (id: string, value: string, save: (v: string) => void) =>
    renaming === id ? (
      <input
        autoFocus defaultValue={value} onClick={(e) => e.stopPropagation()}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => { save(e.target.value.trim() || value); setRenaming(null) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') setRenaming(null)
        }}
      />
    ) : <span onDoubleClick={() => setRenaming(id)}>{value}</span>

  const active = downloads.filter((d) => d.state === 'active')
  const toggle = (p: Panel) => setPanel(panel === p ? null : p)

  return (
    <aside ref={aside} className="sidebar" onClick={() => setMenu(null)}>
      <div className="favorites" {...dropProps('favs', 'fav')}>
        {favorites.map((t) => (
          <button
            key={t.id} title={t.title}
            className={`${t.id === activeId ? 'active' : ''}${s.live[t.id] ? ' loaded' : ''}`}
            onClick={() => store.select(t.id)}
            onContextMenu={(e) => openMenu(e, tabMenu(t))}
            {...dragProps(t.id)}
            {...dropProps(t.id, 'fav', t.id)}
          >
            <Favicon tab={t} size={18} />
          </button>
        ))}
        {!favorites.length && <p>Drag a tab here to favorite it</p>}
      </div>

      <div className="space-name" onContextMenu={(e) => openMenu(e, [
        ['Rename space', () => setRenaming(space.id)],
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
      ])}>
        <i />
        {rename(space.id, space.name, (name) => store.patchSpace(space.id, { name }))}
        <button title="New folder" onClick={store.addFolder}><FolderPlus /></button>
      </div>

      <div className="tabs">
        <div className="section" {...dropProps('pinned', 'pinned')}>
          {s.folders.filter((f) => f.spaceId === s.spaceId).map((f) => {
            const inside = pinned.filter((t) => t.folderId === f.id)
            return (
              <div key={f.id} className="folder" {...dropProps(f.id, 'pinned', undefined, f.id)}>
                <div
                  className="tab"
                  onClick={() => store.patchFolder(f.id, { open: !f.open })}
                  onContextMenu={(e) => openMenu(e, [
                    ['Rename folder', () => setRenaming(f.id)],
                    ['Delete folder', () => store.removeFolder(f.id)],
                  ])}
                >
                  {f.open ? <FolderOpen className="favicon" size={16} /> : <Folder className="favicon" size={16} />}
                  {rename(f.id, f.name, (name) => store.patchFolder(f.id, { name }))}
                  <ChevronRight className={`badge chevron${f.open ? ' open' : ''}`} />
                </div>
                {f.open && <div className="folder-items">{inside.map(row)}</div>}
              </div>
            )
          })}
          {pinned.filter((t) => !s.folders.some((f) => f.id === t.folderId)).map(row)}
          {!pinned.length && <p className="hint">Drag tabs here to pin them</p>}
        </div>

        <div className="divider">
          {today.length > 1 && <button onClick={store.clearToday}>Clear</button>}
        </div>

        <button className={`tab new${blank ? ' active' : ''}`} onClick={onNewTab}><Plus size={16} /><span>New tab</span></button>
        <div className="section today" {...dropProps('today', 'today')}>
          {[...today].reverse().map(row)}
        </div>
      </div>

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

      <footer>
        <button title="Downloads (Ctrl+J)" className={panel === 'downloads' ? 'on' : ''} onClick={() => toggle('downloads')}>
          <Download />{active.length > 0 && <i className="dot" />}
        </button>
        <button title="Extensions" className={panel === 'extensions' ? 'on' : ''} onClick={() => toggle('extensions')}><Puzzle /></button>
        <div className="spaces">
          {s.spaces.map((x) => (
            <button key={x.id} title={x.name} className={x.id === s.spaceId ? 'active' : ''} onClick={() => store.switchSpace(x.id)}><i style={{ background: x.colors?.[0] ?? s.settings.look.color }} /></button>
          ))}
          <button title="New space" onClick={store.addSpace}><Plus /></button>
        </div>
        <button title="More" className={panel === 'menu' ? 'on' : ''} onClick={() => toggle('menu')}><Ellipsis /></button>
      </footer>

      {menu && (
        <>
          <div className="scrim" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null) }} />
          <div className="context" style={{ left: menu.x, top: menu.y }} role="menu">
            {menu.items.map((item, i) => item
              ? <button key={i} role="menuitem" onClick={() => { item[1](); setMenu(null) }}>{item[0]}</button>
              : <hr key={i} />)}
          </div>
        </>
      )}
    </aside>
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
        {item.state === 'active' ? `${size(item.received)}${item.total > 0 ? ` of ${size(item.total)}` : ''}` : item.state === 'done' ? size(item.received) : 'Download stopped'}
      </small>
      {item.state === 'active'
        ? <button className="link" onClick={() => act('cancel')}>Cancel</button>
        : <>
            {item.state === 'done' && <button className="link" onClick={() => act('folder')}>Show in folder</button>}
            <button className="link" onClick={() => act('remove')}>Remove</button>
          </>}
      {item.state === 'active' && item.total > 0 && <progress value={item.received} max={item.total} />}
    </div>
  )
}
