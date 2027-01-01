//! The marketplace: browse, download, report and publish mods through the Uni-Mods repository.
import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { ExternalLink, Flag, ImagePlus, X } from 'lucide-react'
import * as store from '../store'
import Dialog from './Dialog'
import OrbitMark from './OrbitMark'
import type { Mod } from '../mods'

export const REGISTRY = 'https://github.com/Dimzdom/Uni-Mods'
const RAW = 'https://raw.githubusercontent.com/Dimzdom/Uni-Mods/main'

interface Entry {
  id: string; name: string; description: string; author: string; version: string
  sites: string[]; scripts: boolean; images: string[]; reports: number
}
interface Market { mods: Entry[]; authors: { name: string; reports: number }[]; me?: string }

const times = (n: number) => (n === 1 ? '1 time' : `${n} times`)
const reports = (n: number) => (n === 1 ? '1 report' : `${n} reports`)
const where = (sites: string[]) => (sites.includes('*') ? 'every website' : sites.join(', '))
const picture = (id: string, file: string) => `${RAW}/mods/${id}/images/${file}`

export function reportMod(id: string) {
  const query = new URLSearchParams({
    title: `[report] ${id}`,
    body: 'What is wrong with this mod? Describe what it did, then press Submit.\n\n',
  })
  store.openTab(`${REGISTRY}/issues/new?${query}`)
}

export default function Marketplace({ installed }: { installed: Mod[] }) {
  const [market, setMarket] = useState<Market>()
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [author, setAuthor] = useState<string | null>(null)
  const [open, setOpen] = useState<Entry | null>(null)
  const load = useCallback(() => {
    setError('')
    setMarket(undefined)
    invoke<Market>('market_list').then(setMarket, (e) => setError(String(e)))
  }, [])
  useEffect(load, [load])

  if (error) return <><p className="error" role="alert">{error}</p><button className="secondary" onClick={load}>Try again</button></>
  if (!market) return <p className="hint">Loading the marketplace…</p>

  const totals = (name: string) => market.authors.find((a) => a.name === name)?.reports ?? 0
  const q = query.trim().toLowerCase()
  const shown = market.mods.filter((m) => (!author || m.author === author) &&
    `${m.name} ${m.description} ${m.author}`.toLowerCase().includes(q))

  return (
    <>
      {market.me && <p className="lede">You publish as {market.me}, with {reports(totals(market.me))} in total.</p>}
      {market.mods.length > 0 && <input type="search" placeholder="Search mods" value={query} onChange={(e) => setQuery(e.target.value)} />}
      {author && (
        <p className="by-author">
          Mods by {author}. {reports(totals(author))} in total.
          <button className="link" onClick={() => setAuthor(null)}>Show everyone</button>
        </p>
      )}
      <div className="market">
        {shown.map((m) => {
          const have = installed.some((x) => x.id === m.id)
          return (
            <section key={m.id} className="tile">
              <button className="preview-image" onClick={() => setOpen(m)} aria-label={`About ${m.name}`}>
                {m.images[0] ? <img src={picture(m.id, m.images[0])} alt="" loading="lazy" /> : <OrbitMark />}
              </button>
              <h3>{m.name}</h3>
              <p>by <button className="link" onClick={() => setAuthor(m.author)}>{m.author}</button></p>
              <p className="facts">
                {m.scripts && <span>Runs scripts</span>}
                {m.reports > 0 && <span className="warn"><Flag />{reports(m.reports)}</span>}
              </p>
              <button className="secondary" onClick={() => setOpen(m)}>{have ? 'Downloaded' : 'Get'}</button>
            </section>
          )
        })}
      </div>
      {!shown.length && <p className="hint">{market.mods.length ? 'Nothing matches that search.' : 'No mods have been published yet. Yours can be the first.'}</p>}
      {open && <Get mod={open} total={totals(open.author)} have={installed.some((x) => x.id === open.id)} onClose={() => setOpen(null)} />}
    </>
  )
}

/** What you're about to download, and what to know before you do. */
function Get({ mod, total, have, onClose }: { mod: Entry; total: number; have: boolean; onClose: () => void }) {
  const [state, setState] = useState<'ready' | 'busy' | 'done'>('ready')
  const [error, setError] = useState('')
  const download = () => {
    setState('busy')
    setError('')
    invoke('market_install', { id: mod.id }).then(() => setState('done'), (e) => { setError(String(e)); setState('ready') })
  }
  const visit = (url: string) => { onClose(); store.openTab(url) }

  return (
    <Dialog label={mod.name} wide onClose={onClose}>
      <h2>{mod.name}</h2>
      <p className="sub">by {mod.author}{mod.version && `, version ${mod.version}`}</p>
      {mod.images.length > 0 && (
        <div className="gallery">
          {mod.images.map((file) => <img key={file} src={picture(mod.id, file)} alt={`${mod.name} preview`} />)}
        </div>
      )}
      <p>{mod.description}</p>
      {mod.sites.length > 0 && <p className="sub">Changes {where(mod.sites)}{mod.scripts ? ' and runs scripts there' : ''}.</p>}
      <div className="warning">
        <p>Mods are made by other people and could contain dangerous content. Read the code before you turn this on.</p>
        <p>This mod has been reported {times(mod.reports)}. {mod.author}’s mods have {reports(total)} in total.</p>
        <button className="link" onClick={() => visit(`${REGISTRY}/tree/main/mods/${mod.id}`)}><ExternalLink />Review the code on GitHub</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {state === 'done' && <p className="callout" role="status">Downloaded. It stays off until you turn it on under Installed.</p>}
      <footer>
        <button className="link report" onClick={() => { onClose(); reportMod(mod.id) }}><Flag />Report</button>
        <button className="secondary" onClick={onClose}>{state === 'done' ? 'Close' : 'Cancel'}</button>
        {state !== 'done' && (
          <button className="primary" disabled={state === 'busy'} onClick={download}>
            {state === 'busy' ? 'Downloading' : have ? 'Download again' : 'Download'}
          </button>
        )}
      </footer>
    </Dialog>
  )
}

/** Shrink a picture until it is small enough for the repository. Returns base64 JPEG. */
async function shrink(file: File) {
  const image = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  for (let width = 960; width >= 320; width -= 160) {
    canvas.width = Math.min(width, image.width)
    canvas.height = Math.round((canvas.width * image.height) / image.width)
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL('image/jpeg', 0.8).split(',')[1]
    if (data.length * 0.75 < 190_000) return data
  }
  throw new Error('That picture is too detailed to shrink. Try another.')
}

export function Publish({ mod, onClose }: { mod: Mod; onClose: () => void }) {
  const [me, setMe] = useState<string>()
  const [username, setUsername] = useState('')
  const [description, setDescription] = useState(mod.description.startsWith('Edit the files') ? '' : mod.description)
  const [images, setImages] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    invoke<Market>('market_list').then((m) => { if (m.me) { setMe(m.me); setUsername(m.me) } }, () => {})
  }, [])

  const add = async (files: FileList | null) => {
    setError('')
    try {
      const next = await Promise.all([...(files ?? [])].slice(0, 3 - images.length).map(shrink))
      setImages((all) => [...all, ...next].slice(0, 3))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That file isn’t a picture.')
    }
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const bundle = await invoke<{ paste?: string; file?: string }>('mods_publish', { id: mod.id, username, description, images })
      if (bundle.paste) await navigator.clipboard.writeText(bundle.paste)
      const step = bundle.paste
        ? 'Your mod is on the clipboard. Click below this line, press Ctrl+V, then Submit.'
        : `Drag this file into this box, then press Submit: ${bundle.file}`
      const query = new URLSearchParams({ title: `[publish] ${mod.name}`, body: `${step}\n\n` })
      onClose()
      store.openTab(`${REGISTRY}/issues/new?${query}`)
    } catch (err) {
      setError(String(err))
      setBusy(false)
    }
  }

  return (
    <Dialog label={`Publish ${mod.name}`} wide onClose={onClose}>
      <form onSubmit={submit}>
        <h2>Publish {mod.name}</h2>
        <p className="sub">It goes to the public Uni-Mods repository, where anyone can read and download it.</p>
        <label className="field">
          <span>Username</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} readOnly={!!me} required
            pattern="[A-Za-z0-9_\-]{3,20}" title="3 to 20 letters, numbers, _ or -" autoFocus={!me} />
          <small>{me ? 'This PC already publishes under this name.' : 'Choose carefully. It is tied to your GitHub account and this PC, and can’t be changed.'}</small>
        </label>
        <label className="field">
          <span>What it does</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={240} rows={2} required />
        </label>
        <div className="field">
          <span>Pictures</span>
          <div className="picks">
            {images.map((data, i) => (
              <button type="button" key={i} title="Remove picture" onClick={() => setImages(images.filter((_, x) => x !== i))}>
                <img src={`data:image/jpeg;base64,${data}`} alt="" /><X />
              </button>
            ))}
            {images.length < 3 && (
              <label className="add-picture" title="Add a picture">
                <ImagePlus /><input type="file" accept="image/*" multiple onChange={(e) => { add(e.target.files); e.target.value = '' }} />
              </label>
            )}
          </div>
          <small>Up to three, to show people what it does.</small>
        </div>
        <p className="sub">Your username, GitHub account name and a one-way code for this PC become public. You’ll finish on GitHub, signed in to your account.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>Continue on GitHub</button>
        </footer>
      </form>
    </Dialog>
  )
}
