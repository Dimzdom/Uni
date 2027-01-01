import { useState } from 'react'
import { Clock, Download, Globe, KeyRound, Puzzle, Settings, Sparkle } from 'lucide-react'
import type { Tab } from '../store'

const PAGES: Record<string, typeof Globe> = {
  'uni://newtab': Sparkle,
  'uni://history': Clock,
  'uni://passwords': KeyRound,
  'uni://downloads': Download,
  'uni://extensions': Puzzle,
  'uni://settings': Settings,
}

export default function Favicon({ tab, size = 16 }: { tab: Pick<Tab, 'url' | 'favicon'> & { title?: string }; size?: number }) {
  const [broken, setBroken] = useState<string>()
  if (tab.favicon && tab.favicon !== broken) {
    return <img className="favicon" width={size} height={size} src={tab.favicon} alt="" draggable={false} onError={() => setBroken(tab.favicon)} />
  }
  if (tab.title && tab.url.startsWith('http')) {
    return <b className="favicon letter" style={{ width: size, height: size }}>{tab.title[0].toUpperCase()}</b>
  }
  const Icon = PAGES[tab.url] ?? Globe
  return <Icon className="favicon" size={size} />
}
