import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Copy, Eye, EyeOff, KeyRound, Trash2, Upload } from 'lucide-react'

interface Login { id: number; site: string; username: string }

export function useImport(done?: () => void) {
  const [message, setMessage] = useState('')
  const run = async () => {
    setMessage('')
    try {
      const r = await invoke<{ added: number; updated: number; skipped: number } | null>('pw_import')
      if (!r) return
      const parts = [`Added ${r.added}`, r.updated && `updated ${r.updated}`, r.skipped && `skipped ${r.skipped}`].filter(Boolean)
      setMessage(`${parts.join(', ')}. Now delete the CSV file: it holds your passwords in plain text.`)
      done?.()
    } catch (e) {
      setMessage(String(e))
    }
  }
  return { message, run }
}

export default function Passwords() {
  const [list, setList] = useState<Login[]>([])
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState<Record<number, string>>({})
  const [confirm, setConfirm] = useState(0)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(() => void invoke<Login[]>('pw_list').then(setList, (e) => setError(String(e))), [])
  useEffect(load, [load])
  const importer = useImport(load)

  const reveal = async (id: number) => {
    if (id in shown) {
      const { [id]: _, ...rest } = shown
      return setShown(rest)
    }
    const password = await invoke<string | null>('pw_reveal', { id })
    if (password !== null) setShown({ ...shown, [id]: password })
  }
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError('')
    try {
      await invoke('pw_add', Object.fromEntries(new FormData(e.currentTarget)))
      setAdding(false)
      load()
    } catch (err) {
      setError(String(err))
    }
  }
  const q = query.toLowerCase()
  const hits = list.filter((l) => l.site.includes(q) || l.username.toLowerCase().includes(q))

  return (
    <article>
      <h1>Passwords</h1>
      <p className="lede">Encrypted on this PC for your Windows account. Click a sign-in box on a website to fill one.</p>
      <div className="actions">
        <button className="primary" onClick={importer.run}><Upload />Import CSV</button>
        <button className="secondary" onClick={() => setAdding(!adding)}>Add password</button>
      </div>
      {importer.message && <p className="callout" role="status">{importer.message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {adding && (
        <form className="add-login" onSubmit={add}>
          <input name="url" placeholder="Website" required autoFocus />
          <input name="username" placeholder="Username or email" />
          <input name="password" type="password" placeholder="Password" required />
          <button className="primary">Save password</button>
        </form>
      )}
      {list.length > 0 && <input type="search" placeholder={`Search ${list.length} passwords`} value={query} onChange={(e) => setQuery(e.target.value)} />}
      <div className="logins">
        {hits.slice(0, 300).map((l) => (
          <div className="login" key={l.id}>
            <KeyRound />
            <div>
              <strong>{l.site}</strong>
              <small>{l.username || 'No username'}</small>
            </div>
            <code>{l.id in shown ? shown[l.id] : '••••••••'}</code>
            <button className="icon" title={l.id in shown ? 'Hide password' : 'Show password'} onClick={() => reveal(l.id)}>{l.id in shown ? <EyeOff /> : <Eye />}</button>
            <button className="icon" title="Copy password" onClick={() => invoke<string>('pw_reveal', { id: l.id }).then((p) => navigator.clipboard.writeText(p))}><Copy /></button>
            <button className={`icon${confirm === l.id ? ' danger' : ''}`} title={confirm === l.id ? 'Click again to delete' : 'Delete'}
              onMouseLeave={() => setConfirm(0)}
              onClick={() => confirm === l.id ? invoke('pw_delete', { id: l.id }).then(load) : setConfirm(l.id)}><Trash2 /></button>
          </div>
        ))}
      </div>
      {!list.length && !error && <p className="hint">No passwords yet. Import them from your old browser, or sign in somewhere and Uni will offer to keep it.</p>}
      {hits.length > 300 && <p className="hint">Showing 300. Search to find the rest.</p>}
    </article>
  )
}
