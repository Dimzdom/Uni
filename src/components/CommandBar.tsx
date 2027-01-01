import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Clock, Download, Globe, KeyRound, Puzzle, Search, Settings, VenetianMask } from 'lucide-react'
import * as store from '../store'
import Favicon from './Favicon'

export type CommandMode = 'new' | 'current'

interface Result { key: string; icon: React.ReactNode; title: string; note: string; run: () => void }

export default function CommandBar({ mode, onClose }: { mode: CommandMode; onClose: () => void }) {
  const s = store.useStore()
  const current = store.activeTab(s)
  const [query, setQuery] = useState(mode === 'current' && current && !store.isPage(current.url) ? current.url : '')
  const [typed, setTyped] = useState(false)
  const [history, setHistory] = useState<{ url: string; title: string }[]>([])
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [picked, setPicked] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const q = typed ? query.trim() : ''

  useEffect(() => {
    let stale = false
    invoke<{ url: string; title: string }[]>('history_query', { query: q, limit: 5 }).then((h) => !stale && setHistory(h))
    // Addresses and private tabs are never sent to the suggestion service.
    const ask = s.settings.suggestions && q.length > 1 && !current?.private && !/[./:]/.test(q)
    const timer = setTimeout(() => {
      if (ask) invoke<string[]>('suggest', { query: q }).then((r) => !stale && setSuggestions(r))
      else setSuggestions([])
    }, 120)
    return () => { stale = true; clearTimeout(timer) }
  }, [q])

  const results = useMemo(() => {
    const visit = (url: string) => (mode === 'new' ? store.openTab(url, { private: current?.private && current.url === store.NEW_TAB }) : store.go(url))
    const out: Result[] = []
    const match = (text: string) => text.toLowerCase().includes(q.toLowerCase())
    if (q) {
      const url = store.toUrl(q)
      const search = url.startsWith(store.ENGINES[s.settings.engine].url)
      out.push({
        key: 'go', icon: search ? <Search size={16} /> : <Globe size={16} />, title: q,
        note: search ? `Search ${store.ENGINES[s.settings.engine].name}` : 'Open address',
        run: () => visit(url),
      })
    }
    s.tabs
      .filter((t) => t.id !== current?.id && t.url !== store.NEW_TAB && (match(t.title) || match(t.url)))
      .slice(0, 4)
      .forEach((t) => out.push({ key: t.id, icon: <Favicon tab={t} />, title: t.title, note: 'Switch to tab', run: () => store.select(t.id) }))
    suggestions.filter((x) => x !== q).slice(0, 4).forEach((x) =>
      out.push({ key: `s${x}`, icon: <Search size={16} />, title: x, note: '', run: () => visit(store.toUrl(x)) }))
    history.forEach((h) =>
      out.push({ key: `h${h.url}`, icon: <Clock size={16} />, title: h.title || h.url, note: store.titleFor(h.url), run: () => visit(h.url) }))
    const actions: [string, React.ReactNode, () => void][] = [
      ['New private tab', <VenetianMask size={16} />, () => store.openTab(store.NEW_TAB, { private: true })],
      ['History', <Clock size={16} />, () => store.openTab('uni://history')],
      ['Downloads', <Download size={16} />, () => store.openTab('uni://downloads')],
      ['Passwords', <KeyRound size={16} />, () => store.openTab('uni://passwords')],
      ['Extensions', <Puzzle size={16} />, () => store.openTab('uni://extensions')],
      ['Settings', <Settings size={16} />, () => store.openTab('uni://settings')],
    ]
    actions.filter(([name]) => q && match(name)).forEach(([name, icon, run]) =>
      out.push({ key: name, icon, title: name, note: 'Command', run }))
    return out
  }, [q, suggestions, history, s.tabs])

  useEffect(() => setPicked(0), [q])
  useEffect(() => { list.current?.children[picked]?.scrollIntoView({ block: 'nearest' }) }, [picked])

  const run = (r?: Result) => {
    if (r) r.run()
    else if (query.trim()) store.go(store.toUrl(query))
    onClose()
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="command" role="dialog" aria-label="Search or enter address">
        <label>
          <Search />
          <input
            autoFocus spellCheck={false} value={query} placeholder="Search or enter address"
            onFocus={(e) => e.target.select()}
            onChange={(e) => { setQuery(e.target.value); setTyped(true) }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              else if (e.key === 'Enter') run(typed || !query ? results[picked] : undefined)
              else if (e.key === 'ArrowDown') { e.preventDefault(); setPicked((p) => Math.min(p + 1, results.length - 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setPicked((p) => Math.max(p - 1, 0)) }
            }}
          />
        </label>
        <ul ref={list}>
          {results.map((r, i) => (
            <li key={r.key} className={i === picked ? 'picked' : ''} onMouseMove={() => setPicked(i)} onClick={() => run(r)}>
              {r.icon}<span>{r.title}</span><small>{r.note}</small>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
