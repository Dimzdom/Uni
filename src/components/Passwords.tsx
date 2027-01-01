import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Copy, Download, Eye, EyeOff, KeyRound, Lock, Pencil, Trash2, Upload } from 'lucide-react'
import { Switch } from './Appearance'

interface Login { id: number; site: string; username: string }
interface Status { pin: boolean; unlocked: boolean; available: boolean }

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
      setMessage(String(e) === 'locked' ? 'Your passwords are locked. Unlock them in Settings first.' : String(e))
    }
  }
  return { message, run }
}

/** Saved logins, behind Windows Hello when the lock is on. */
export default function Passwords() {
  const [status, setStatus] = useState<Status>()
  const [error, setError] = useState('')
  const check = useCallback(() => invoke<Status>('pw_status').then((s) => (setStatus(s), s)), [])
  const unlock = useCallback(async () => {
    setError('')
    try {
      await invoke('pw_unlock')
      await check()
    } catch (e) {
      setError(String(e))
    }
  }, [check])

  useEffect(() => {
    check()
    // Lock again as soon as the list is closed.
    return () => void invoke('pw_lock')
  }, [check])

  const setPin = async (enabled: boolean) => {
    setError('')
    try {
      await invoke('pw_set_pin', { enabled })
    } catch (e) {
      setError(String(e))
    }
    check()
  }

  if (!status) return <h2>Passwords</h2>
  return (
    <>
      <h2>Passwords</h2>
      <p className="lede">Encrypted on this PC for your Windows account. Click a sign-in box on a website to fill one.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {status.unlocked ? (
        <>
          <Switch label="Require Windows PIN" help={status.available || status.pin
            ? 'Windows Hello asks before passwords are shown, edited, added or filled.'
            : 'Set up a PIN in Windows Settings, under Accounts and Sign-in options, to use this.'}
            checked={status.pin} onChange={(on) => (status.available || status.pin) && setPin(on)} />
          <Vault onLocked={check} />
        </>
      ) : (
        <div className="locked">
          <Lock />
          <strong>Your passwords are locked</strong>
          <button className="primary" autoFocus onClick={unlock}>Unlock with Windows Hello</button>
        </div>
      )}
    </>
  )
}

function Vault({ onLocked }: { onLocked: () => void }) {
  const [list, setList] = useState<Login[]>([])
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState<Record<number, string>>({})
  const [confirm, setConfirm] = useState(0)
  const [editing, setEditing] = useState(0)
  const [adding, setAdding] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  // The unlock runs out after a few minutes; go back to the lock screen when it does.
  const fail = useCallback((e: unknown) => {
    if (String(e) === 'locked') onLocked()
    else setError(String(e))
  }, [onLocked])
  const load = useCallback(() => void invoke<Login[]>('pw_list').then(setList, fail), [fail])
  useEffect(load, [load])
  const importer = useImport(load)

  const password = async (id: number) => {
    const value = await invoke<string | null>('pw_reveal', { id })
    if (value === null) onLocked()
    return value
  }
  const reveal = async (id: number) => {
    if (id in shown) {
      const { [id]: _, ...rest } = shown
      return setShown(rest)
    }
    const value = await password(id)
    if (value !== null) setShown({ ...shown, [id]: value })
  }
  const submit = (command: string, extra: object, done: () => void) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError('')
    try {
      await invoke(command, { ...extra, ...Object.fromEntries(new FormData(e.currentTarget)) })
      done()
      load()
    } catch (err) {
      fail(err)
    }
  }
  const exportCsv = async () => {
    setExporting(false)
    setError('')
    try {
      const count = await invoke<number | null>('pw_export')
      if (count !== null) setMessage(`Exported ${count} passwords. The file is plain text, so delete it when you’re done with it.`)
    } catch (e) {
      fail(e)
    }
  }
  const q = query.toLowerCase()
  const hits = list.filter((l) => l.site.includes(q) || l.username.toLowerCase().includes(q))

  return (
    <>
      <div className="actions">
        <button className="primary" onClick={() => setAdding(!adding)}>Add password</button>
        <button className="secondary" onClick={importer.run}><Upload />Import CSV</button>
        <button className="secondary" disabled={!list.length} onClick={() => setExporting(!exporting)}><Download />Export CSV</button>
      </div>
      {exporting && (
        <div className="callout">
          <p>The exported file holds every password in plain text. Anyone who can open it can read them.</p>
          <div className="actions">
            <button className="primary" onClick={exportCsv}>Choose where to save</button>
            <button className="secondary" onClick={() => setExporting(false)}>Cancel</button>
          </div>
        </div>
      )}
      {(importer.message || message) && <p className="callout" role="status">{importer.message || message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {adding && (
        <form className="add-login" onSubmit={submit('pw_add', {}, () => setAdding(false))}>
          <input name="url" placeholder="Website" required autoFocus />
          <input name="username" placeholder="Username or email" />
          <input name="password" type="password" placeholder="Password" required />
          <button className="primary">Save password</button>
        </form>
      )}
      {list.length > 0 && <input type="search" placeholder={`Search ${list.length} passwords`} value={query} onChange={(e) => setQuery(e.target.value)} />}
      <div className="logins">
        {hits.slice(0, 300).map((l) => editing === l.id ? (
          <form className="add-login edit" key={l.id} onSubmit={submit('pw_update', { id: l.id }, () => { setEditing(0); setShown({}) })}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(0)}>
            <input name="url" aria-label="Website" defaultValue={l.site} required autoFocus />
            <input name="username" aria-label="Username" placeholder="Username or email" defaultValue={l.username} />
            <input name="password" aria-label="New password" type="password" placeholder="Keep current password" autoComplete="new-password" />
            <span>
              <button className="primary">Save</button>
              <button type="button" className="secondary" onClick={() => setEditing(0)}>Cancel</button>
            </span>
          </form>
        ) : (
          <div className="login" key={l.id}>
            <KeyRound />
            <div>
              <strong>{l.site}</strong>
              <small>{l.username || 'No username'}</small>
            </div>
            <code>{l.id in shown ? shown[l.id] : '••••••••'}</code>
            <button className="icon" title={l.id in shown ? 'Hide password' : 'Show password'} onClick={() => reveal(l.id)}>{l.id in shown ? <EyeOff /> : <Eye />}</button>
            <button className="icon" title="Copy password" onClick={() => password(l.id).then((p) => { if (p !== null) navigator.clipboard.writeText(p) })}><Copy /></button>
            <button className="icon" title="Edit" onClick={() => setEditing(l.id)}><Pencil /></button>
            <button className={`icon${confirm === l.id ? ' danger' : ''}`} title={confirm === l.id ? 'Click again to delete' : 'Delete'}
              onMouseLeave={() => setConfirm(0)}
              onClick={() => confirm === l.id ? invoke('pw_delete', { id: l.id }).then(load, fail) : setConfirm(l.id)}><Trash2 /></button>
          </div>
        ))}
      </div>
      {!list.length && <p className="hint">No passwords yet. Import them from your old browser, or sign in somewhere and Uni will offer to keep it.</p>}
      {hits.length > 300 && <p className="hint">Showing 300. Search to find the rest.</p>}
    </>
  )
}
