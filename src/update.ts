//! What Uni knows about updates, shared by the toolbar button and Settings.
import { useEffect, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'

const FIRST = 10_000
const AGAIN = 6 * 60 * 60 * 1000

interface Status { ready: string | null; checking: boolean; message: string }
let status: Status = { ready: null, checking: false, message: '' }
const listeners = new Set<() => void>()
const set = (patch: Partial<Status>) => {
  status = { ...status, ...patch }
  listeners.forEach((l) => l())
}

export const useUpdate = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => status)

export async function checkForUpdate() {
  if (status.checking || status.ready) return
  set({ checking: true, message: '' })
  try {
    const ready = await invoke<string | null>('update_check')
    set({ ready, checking: false, message: ready ? '' : 'You have the latest version.' })
  } catch (e) {
    set({ checking: false, message: String(e) })
  }
}

export const installUpdate = () => invoke('update_install').catch((e) => set({ message: String(e) }))

/** Check soon after starting and then now and again, unless turned off. */
export function useAutoUpdate(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const first = setTimeout(checkForUpdate, FIRST)
    const again = setInterval(checkForUpdate, AGAIN)
    return () => {
      clearTimeout(first)
      clearInterval(again)
    }
  }, [enabled])
}
