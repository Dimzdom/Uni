//! Uni's own question about a downloaded program.
import { invoke } from '@tauri-apps/api/core'
import Dialog from './Dialog'
import type { DownloadItem } from './parts'

export default function KeepDialog({ item, onLater }: { item: DownloadItem; onLater: () => void }) {
  const act = (action: string) => invoke('download_action', { id: item.id, action })
  let from = ''
  try {
    from = new URL(item.url).hostname
  } catch { /* downloads made by a page have no address worth showing */ }
  return (
    <Dialog label={`Keep ${item.name}?`} onClose={onLater}>
      <h2>Keep this program?</h2>
      <p className="file">{item.name}</p>
      {from && <p className="sub">From {from}</p>}
      <p>Programs can change your PC. Keep it only if you trust where it came from. Uni hasn’t checked whether it’s safe.</p>
      <footer>
        <button className="secondary" onClick={() => act('delete')}>Delete</button>
        <button className="primary" onClick={() => act('keep')}>Keep</button>
      </footer>
    </Dialog>
  )
}
