import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Copy, Minus, Square, X } from 'lucide-react'

export default function WindowButtons() {
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    const win = getCurrentWindow()
    const check = () => win.isMaximized().then(setMaximized)
    check()
    const sub = win.onResized(check)
    return () => void sub.then((off) => off())
  }, [])
  return (
    <div className="window-buttons">
      <button title="Minimize" onClick={() => getCurrentWindow().minimize()}><Minus /></button>
      <button title={maximized ? 'Restore' : 'Maximize'} onClick={() => getCurrentWindow().toggleMaximize()}>
        {maximized ? <Copy className="flip" /> : <Square />}
      </button>
      <button title="Close" className="close" onClick={() => getCurrentWindow().close()}><X /></button>
    </div>
  )
}
