import { invoke } from '@tauri-apps/api/core'
import { Puzzle } from 'lucide-react'
import { useState } from 'react'

export interface Extension {
  id: string; name: string; version: string; description: string
  icon?: string; popup?: string; options?: string
  permissions: string[]; enabled: boolean
}

const PLAIN: Record<string, string> = {
  '<all_urls>': 'Read and change data on every website',
  '*://*/*': 'Read and change data on every website',
  'https://*/*': 'Read and change data on every secure website',
  'http://*/*': 'Read and change data on every insecure website',
  tabs: 'See the addresses and titles of your tabs',
  history: 'Read and change your browsing history',
  cookies: 'Read and change cookies',
  storage: 'Save its own settings',
  downloads: 'Manage downloads',
  clipboardRead: 'Read what you copy',
  clipboardWrite: 'Change what you copy',
  webRequest: 'Watch your network requests',
  nativeMessaging: 'Talk to programs on this computer',
  notifications: 'Show notifications',
  scripting: 'Run scripts on pages it can access',
}

export default function InstallDialog({ extension, onClose }: { extension: Extension; onClose: (notice?: string) => void }) {
  const [busy, setBusy] = useState(false)
  const answer = async (accept: boolean) => {
    setBusy(true)
    try {
      await invoke('ext_confirm', { id: extension.id, accept })
      onClose(accept ? `Added ${extension.name}` : undefined)
    } catch (e) {
      onClose(String(e))
    }
  }
  const asks = [...new Set(extension.permissions.map((p) => PLAIN[p] ?? (p.includes('://') ? `Read and change data on ${p.split('/')[2]}` : `Use the “${p}” feature`)))]
  return (
    <div className="overlay center">
      <div className="dialog" role="alertdialog" aria-labelledby="install-title">
        <header>
          {extension.icon ? <img src={extension.icon} alt="" /> : <Puzzle size={40} />}
          <div>
            <h2 id="install-title">Add {extension.name} to Uni?</h2>
            <p>Version {extension.version}</p>
          </div>
        </header>
        {asks.length > 0 && (
          <>
            <p>It will be able to:</p>
            <ul>{asks.map((a) => <li key={a}>{a}</li>)}</ul>
          </>
        )}
        <footer>
          <button className="secondary" autoFocus disabled={busy} onClick={() => answer(false)}>Cancel</button>
          <button className="primary" disabled={busy} onClick={() => answer(true)}>Add to Uni</button>
        </footer>
      </div>
    </div>
  )
}
