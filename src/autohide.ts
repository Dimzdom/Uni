//! The auto-hiding sidebar: out of sight until the pointer reaches its edge of the window.
import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'

/** Strip along the window edge that brings the sidebar out. Pages keep clear of it. */
const EDGE = 6
/** The toolbar's height. The sidebar sits below it. */
export const TOP = 44
/** Space between the sidebar and the window's edges. */
export const INSET = 6
/** Grace period before it slides away. */
const LINGER = 30
/** How long it takes to slide all the way out. */
const SLIDE = 180

/** `held` keeps it out while something in it is in use, wherever the pointer is. */
export function useAutoHide(enabled: boolean, right: boolean, width: number, held: boolean) {
  const [out, setOut] = useState(false)
  const [editing, setEditing] = useState(false)
  const open = enabled && (out || held || editing)
  const shown = useRef(open)
  shown.current = open

  useEffect(() => {
    if (!enabled) return
    let timer: number | undefined
    // Opened from the keyboard or toolbar, it waits for the pointer to visit before following it.
    let visited = false
    // While it is still sliding out, the pointer can be ahead of it, over the page.
    let arrives = 0
    const stay = () => {
      clearTimeout(timer)
      timer = undefined
    }
    const leave = () => {
      if (!visited || timer !== undefined) return
      timer = window.setTimeout(() => {
        timer = undefined
        visited = false
        setOut(false)
      }, Math.max(LINGER, arrives - performance.now()))
    }
    const move = (e: MouseEvent) => {
      const from = right ? window.innerWidth - e.clientX : e.clientX
      if (e.clientY < TOP || from > (shown.current ? width + INSET : EDGE)) return leave()
      stay()
      visited = true
      if (!shown.current) arrives = performance.now() + SLIDE
      setOut(true)
    }
    const peek = () => {
      stay()
      visited = false
      setOut(!shown.current)
    }
    const page = document.documentElement
    window.addEventListener('mousemove', move)
    // Pages are separate windows, so moving onto one leaves the interface.
    page.addEventListener('mouseleave', leave)
    window.addEventListener('uni-peek', peek)
    return () => {
      stay()
      setOut(false)
      window.removeEventListener('mousemove', move)
      page.removeEventListener('mouseleave', leave)
      window.removeEventListener('uni-peek', peek)
    }
  }, [enabled, right, width])

  return { open, setEditing }
}

/**
 * Slides the sidebar in and out. Pages are native windows above the interface, so the hole cut
 * in them has to move along with it.
 */
export function useSlide(on: boolean, open: boolean, right: boolean, width: number, radius: number, motion: boolean) {
  /** How far out it is, 0 to 1. */
  const at = useRef(0)

  useEffect(() => {
    const el = document.querySelector<HTMLElement>('.app > .sidebar')
    if (!on || !el) return
    return () => {
      at.current = 0
      el.style.visibility = el.style.transform = ''
      invoke('set_cover', { cover: null })
    }
  }, [on])

  useEffect(() => {
    const el = document.querySelector<HTMLElement>('.app > .sidebar')
    if (!on || !el) return
    const away = (p: number) => (1 - p) * (width + INSET) * (right ? 1 : -1)
    const place = (p: number) => {
      el.style.visibility = p > 0 ? 'visible' : 'hidden'
      el.style.transform = `translateX(${away(p)}px)`
    }
    const hole = (p: number) => {
      const x = (right ? window.innerWidth - INSET - width : INSET) + away(p)
      invoke('set_cover', { cover: p > 0 ? { x, y: TOP, w: width, h: window.innerHeight - TOP - INSET, r: radius } : null })
    }
    const from = at.current
    const to = open ? 1 : 0
    const still = !motion || matchMedia('(prefers-reduced-motion: reduce)').matches
    const time = still ? 0 : SLIDE * Math.abs(to - from)
    let start: number | undefined
    let frame = 0
    // Where it was in the last few frames. The page is cut at once, but painting takes longer.
    const trail = [from, from, from]
    const draw = (now: number) => {
      start ??= now
      const t = time ? Math.min(1, (now - start) / time) : 1
      const p = from + (to - from) * (1 - (1 - t) ** 3)
      at.current = p
      place(p)
      trail.push(p)
      trail.shift()
      // The hole never runs ahead of what's painted, or a bare strip would show.
      hole(Math.min(...trail))
      if (t < 1 || trail.some((x) => x !== p)) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    const resized = () => hole(at.current)
    window.addEventListener('resize', resized)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resized)
    }
  }, [on, open, right, width, radius, motion])
}
