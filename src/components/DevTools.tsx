//! Developer tools docked beside the page. The tools themselves are a native window that
//! Rust places; this draws their header and the handle that resizes them.
import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { PanelBottom, PanelRight, X } from 'lucide-react'
import * as store from '../store'

interface Rect { x: number; y: number; w: number; h: number }
const HEADER = 28

export function useDevTools(s: store.State, tab: store.Tab | undefined, shown: store.Tab[], stage: Rect) {
  /** Which tab each DevTools window belongs to. */
  const [owners, setOwners] = useState<Record<number, string>>({})

  useEffect(() => {
    const subs = [
      // DevTools can only be opened from the page you're looking at.
      listen<number>('devtools-opened', ({ payload }) => {
        const id = store.activeTab()?.id
        if (id) setOwners((all) => ({ ...all, [payload]: id }))
      }),
      listen<number>('devtools-closed', ({ payload }) => setOwners(({ [payload]: _, ...rest }) => rest)),
    ]
    return () => subs.forEach((p) => p.then((off) => off()))
  }, [])

  // Closing or unloading a page closes its tools.
  useEffect(() => {
    for (const [hwnd, id] of Object.entries(owners)) {
      if (!s.live[id]) invoke('devtools_close', { hwnd: Number(hwnd) })
    }
  }, [s.live, owners])

  const owner = shown.find((t) => t.id === tab?.id) ?? shown[0]
  const found = Object.entries(owners).find(([, id]) => id === owner?.id)
  const hwnd = found ? Number(found[0]) : undefined
  const { devDock, devSize } = s.settings

  if (hwnd === undefined || !stage.w) {
    return { hwnd: undefined, page: stage, panel: stage, docks: [] as (Rect & { hwnd: number })[], dock: devDock, stage }
  }
  const right = devDock === 'right'
  const total = right ? stage.w : stage.h
  const size = Math.round(Math.max(160, Math.min(total * devSize, total - 160)))
  const page = right ? { ...stage, w: stage.w - size - 4 } : { ...stage, h: stage.h - size - 4 }
  const panel = right
    ? { x: stage.x + stage.w - size, y: stage.y, w: size, h: stage.h }
    : { x: stage.x, y: stage.y + stage.h - size, w: stage.w, h: size }
  const docks = [{ hwnd, x: panel.x, y: panel.y + HEADER, w: panel.w, h: panel.h - HEADER }]
  return { hwnd, page, panel, docks, dock: devDock, stage }
}

export default function DevTools({ dev }: { dev: ReturnType<typeof useDevTools> }) {
  const { hwnd, panel, stage, dock } = dev
  if (hwnd === undefined) return null
  const right = dock === 'right'

  const resize = (e: React.PointerEvent) => {
    if (e.buttons !== 1 || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const size = right ? (stage.x + stage.w - e.clientX) / stage.w : (stage.y + stage.h - e.clientY) / stage.h
    store.setSettings({ devSize: Math.max(0.15, Math.min(0.8, size)) })
  }
  const grip = {
    onPointerDown: (e: React.PointerEvent) => {
      if (!(e.target as HTMLElement).closest('button')) e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: resize,
  }

  return (
    <>
      {right && <div className="dev-grip" style={{ left: panel.x - 6, top: panel.y, height: panel.h }} {...grip} />}
      <div className={`dev-header ${dock}`} style={{ left: panel.x, top: panel.y, width: panel.w, height: HEADER }} {...(right ? {} : grip)}>
        <span>Developer tools</span>
        <button title={right ? 'Dock to bottom' : 'Dock to right'} onClick={() => store.setSettings({ devDock: right ? 'bottom' : 'right' })}>
          {right ? <PanelBottom /> : <PanelRight />}
        </button>
        <button title="Close developer tools" onClick={() => invoke('devtools_close', { hwnd })}><X /></button>
      </div>
    </>
  )
}
