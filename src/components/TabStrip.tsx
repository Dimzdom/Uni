//! Horizontal tabs: favorites, pinned and today's tabs in one strip across the top.
import { useState } from 'react'
import { LoaderCircle, Moon, Plus, VenetianMask, Volume2, VolumeX, X } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import * as store from '../store'
import Favicon from './Favicon'
import WindowButtons from './WindowButtons'
import { spaceMenu, tabMenu, useTabDrag, type ChromeProps } from './parts'

export default function TabStrip({ openMenu, onNewTab }: ChromeProps) {
  const s = store.useStore()
  const { dragProps, dropProps } = useTabDrag()
  const [renaming, setRenaming] = useState(false)
  const space = s.spaces.find((x) => x.id === s.spaceId)!
  const activeId = s.active[s.spaceId]
  const mine = s.tabs.filter((t) => t.spaceId === s.spaceId)
  const favorites = s.tabs.filter((t) => t.kind === 'fav')
  const pinned = mine.filter((t) => t.kind === 'pinned')
  const today = mine.filter((t) => t.kind === 'today')

  const item = (t: store.Tab) => {
    const live = s.live[t.id]
    const small = t.kind !== 'today'
    return (
      <div
        key={t.id}
        className={`htab${small ? ' small' : ''}${t.id === activeId ? ' active' : ''}${s.split?.includes(t.id) ? ' paired' : ''}${live ? ' loaded' : ''}`}
        title={t.title}
        onClick={() => store.select(t.id)}
        onAuxClick={(e) => e.button === 1 && store.closeTab(t.id)}
        onContextMenu={(e) => openMenu(e, tabMenu(s, t))}
        {...dragProps(t.id)}
        {...dropProps(t.id, t.kind, t.id, t.folderId)}
      >
        {live?.loading ? <LoaderCircle className="favicon spin" size={16} /> : <Favicon tab={t} />}
        {!small && <span>{t.title}</span>}
        {!small && t.private && <VenetianMask className="badge" />}
        {!small && live?.asleep && <Moon className="badge" />}
        {!small && (live?.audible || live?.muted) && (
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

  return (
    <div className="strip" data-tauri-drag-region>
      <div className="strip-space" onContextMenu={(e) => openMenu(e, [
        ...spaceMenu(s, () => setRenaming(true)),
        null,
        ...s.spaces.filter((x) => x.id !== s.spaceId).map((x): [string, () => void] => [`Go to ${x.name}`, () => store.switchSpace(x.id)]),
        ['New space', store.addSpace],
      ])}>
        <button title="Spaces" onClick={(e) => e.currentTarget.parentElement!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: e.clientX, clientY: e.clientY }))}>
          <i />
          {!renaming && space.name}
        </button>
        {renaming && (
          <input autoFocus defaultValue={space.name} onFocus={(e) => e.target.select()}
            onBlur={(e) => { store.patchSpace(space.id, { name: e.target.value.trim() || space.name }); setRenaming(false) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setRenaming(false)
            }} />
        )}
      </div>

      <div className="strip-tabs" data-tauri-drag-region>
        <div className="strip-group" {...dropProps('favs', 'fav')}>{favorites.map(item)}</div>
        {pinned.length > 0 && <div className="strip-group" {...dropProps('pinned', 'pinned')}>{pinned.map(item)}</div>}
        {(favorites.length > 0 || pinned.length > 0) && <i className="strip-divider" />}
        <div className="strip-today" {...dropProps('today', 'today')}>{today.map(item)}</div>
        <button className="strip-new" title="New tab (Ctrl+T)" onClick={onNewTab}><Plus /></button>
      </div>

      <WindowButtons />
    </div>
  )
}
