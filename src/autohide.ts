//! The auto-hiding sidebar: out of sight until the pointer reaches its edge of the window.
import { useEffect, useRef, useState } from 'react'

/** Strip along the window edge that brings the sidebar out. Pages keep clear of it. */
const EDGE = 6
/** The toolbar's height. The sidebar sits below it. */
export const TOP = 44
/** Grace period, so slipping past the edge or cutting a corner doesn't close it. */
const LINGER = 250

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
      }, LINGER)
    }
    const move = (e: MouseEvent) => {
      const from = right ? window.innerWidth - e.clientX : e.clientX
      if (e.clientY < TOP || from > (shown.current ? width : EDGE)) return leave()
      stay()
      visited = true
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
