import { useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { ChevronRight, Folder, FolderOpen, FolderPlus, Moon, Plus, Volume2, VolumeX, X, VenetianMask, LoaderCircle } from 'lucide-react'
import * as store from '../store'
import Favicon from './Favicon'
import { PanelButtons, Panels, spaceMenu, tabMenu, useTabDrag, type ChromeProps, type Menu } from './parts'

export default function Sidebar(props: ChromeProps & { onEditing: (editing: boolean) => void }) {
  const { panel, setPanel, onNewTab } = props
  const s = store.useStore()
  const aside = useRef<HTMLElement>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const { dragProps, dropProps } = useTabDrag()
  const space = s.spaces.find((x) => x.id === s.spaceId)!
  const activeId = s.active[s.spaceId]
  const mine = s.tabs.filter((t) => t.spaceId === s.spaceId)
  const favorites = s.tabs.filter((t) => t.kind === 'fav')
  const pinned = mine.filter((t) => t.kind === 'pinned')
  // A blank tab is what "New tab" stands for, so it doesn't get its own row.
  const today = mine.filter((t) => t.kind === 'today' && (t.url !== store.NEW_TAB || t.private))
  const blank = mine.some((t) => t.id === activeId && t.url === store.NEW_TAB && !t.private)

  const openMenu = (e: React.MouseEvent, items: Menu['items']) =>
    props.openMenu(e, items, aside.current!.getBoundingClientRect())

  const row = (t: store.Tab) => {
    const live = s.live[t.id]
    return (
      <div
        key={t.id}
        className={`tab${t.id === activeId ? ' active' : ''}${s.split?.includes(t.id) ? ' paired' : ''}${t.kind === 'pinned' && !live ? ' idle' : ''}`}
        onClick={() => store.select(t.id)}
        onAuxClick={(e) => e.button === 1 && store.closeTab(t.id)}
        onContextMenu={(e) => openMenu(e, tabMenu(s, t))}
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

  return (
    <aside
      ref={aside} className="sidebar"
      // Typing a new name must not be cut short by the sidebar hiding.
      onFocus={(e) => e.target.tagName === 'INPUT' && props.onEditing(true)}
      onBlur={(e) => e.target.tagName === 'INPUT' && props.onEditing(false)}
    >
      <div className="favorites" {...dropProps('favs', 'fav')}>
        {favorites.map((t) => (
          <div key={t.id} className={`fav${t.id === activeId ? ' active' : ''}${s.live[t.id] ? ' loaded' : ''}`}>
            <button
              title={t.title}
              onClick={() => store.select(t.id)}
              onAuxClick={(e) => e.button === 1 && store.closeTab(t.id)}
              onContextMenu={(e) => openMenu(e, tabMenu(s, t))}
              {...dragProps(t.id)}
              {...dropProps(t.id, 'fav', t.id)}
            >
              <Favicon tab={t} size={18} />
            </button>
            {s.live[t.id] && (
              <button className="close-fav" title={`Close ${t.title}`} onClick={() => store.closeTab(t.id)}><X /></button>
            )}
          </div>
        ))}
        {!favorites.length && <p>Drag a tab here to favorite it</p>}
      </div>

      <div className="space-name" onContextMenu={(e) => openMenu(e, spaceMenu(s, () => setRenaming(space.id)))}>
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

      <Panels {...props} />

      <footer>
        <PanelButtons only="downloads" panel={panel} setPanel={setPanel} />
        <PanelButtons only="extensions" panel={panel} setPanel={setPanel} />
        <div className="spaces">
          {s.spaces.map((x) => (
            <button key={x.id} title={x.name} className={x.id === s.spaceId ? 'active' : ''} onClick={() => store.switchSpace(x.id)}><i style={{ background: x.colors?.[0] ?? s.settings.look.color }} /></button>
          ))}
          <button title="New space" onClick={store.addSpace}><Plus /></button>
        </div>
        <PanelButtons only="menu" panel={panel} setPanel={setPanel} />
      </footer>
    </aside>
  )
}

