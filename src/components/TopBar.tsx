import { invoke } from '@tauri-apps/api/core'
import { ArrowLeft, ArrowRight, Columns2, Download, Link, Lock, PanelLeft, PictureInPicture2, Pin, RotateCw, X, TriangleAlert, VenetianMask, ShieldCheck, ShieldOff } from 'lucide-react'
import { useState } from 'react'
import * as store from '../store'
import WindowButtons from './WindowButtons'
import { installUpdate, useUpdate } from '../update'
import { PanelButtons, togglePip, type ChromeProps } from './parts'

type Props = Pick<ChromeProps, 'panel' | 'setPanel' | 'notice'> & { onAddress: () => void; horizontal: boolean; showNotice: boolean }

export default function TopBar({ onAddress, horizontal, showNotice, panel, setPanel, notice }: Props) {
  const s = store.useStore()
  const update = useUpdate()
  const tab = store.activeTab(s)
  const live = tab ? s.live[tab.id] : undefined
  const web = !!tab && !store.isPage(tab.url)
  const act = (action: string) => tab && invoke('tab_action', { id: tab.id, action })
  const [copied, setCopied] = useState(false)

  const url = web ? safeParse(tab.url) : null
  const site = url?.protocol.startsWith('http') ? url.hostname.replace(/^www\./, '') : null
  const allowed = !!site && s.settings.allow.includes(site)
  const toggleShield = () => {
    store.toggleSite(site!)
    // Give the engine a moment to take the new rule before reloading.
    setTimeout(() => act('reload'), 300)
  }

  return (
    <header className="topbar" data-tauri-drag-region>
      <div className="nav">
        {!horizontal && <button title="Toggle sidebar (Ctrl+S)" onClick={store.toggleSidebar}><PanelLeft /></button>}
        <button title="Back (Alt+Left)" disabled={!web || !live?.canBack} onClick={() => act('back')}><ArrowLeft /></button>
        <button title="Forward (Alt+Right)" disabled={!web || !live?.canForward} onClick={() => act('forward')}><ArrowRight /></button>
        <button title={live?.loading ? 'Stop' : 'Reload (Ctrl+R)'} disabled={!web} onClick={() => act(live?.loading ? 'stop' : 'reload')}>
          {live?.loading ? <X /> : <RotateCw />}
        </button>
      </div>

      <div className="address">
        <button className="address-main" onClick={onAddress} title="Search or enter address (Ctrl+L)">
          {tab?.private ? <VenetianMask /> : url?.protocol === 'https:' ? <Lock /> : url?.protocol === 'http:' ? <TriangleAlert className="insecure" /> : null}
          {url ? (
            <span className="host">
              {url.protocol === 'chrome-extension:' ? 'Extension page' : url.host.replace(/^www\./, '')}
              <em>{url.pathname === '/' ? '' : url.pathname}{url.search}</em>
            </span>
          ) : (
            <span className="placeholder">{tab && tab.url !== store.NEW_TAB ? tab.title : 'Search or enter address'}</span>
          )}
        </button>
        {web && (
          <>
            {site && s.settings.adblock && (
              <button className="shield" onClick={toggleShield}
                title={allowed ? `Blocking is off for ${site}. Click to turn it on.` : `${live?.blocked ?? 0} blocked here. Click to turn blocking off for ${site}.`}>
                {allowed ? <ShieldOff /> : <ShieldCheck />}
                {!allowed && !!live?.blocked && <small>{live.blocked > 99 ? '99+' : live.blocked}</small>}
              </button>
            )}
            {s.settings.pipButton && (
              <button title="Picture in picture" onClick={() => togglePip(tab.id)}><PictureInPicture2 /></button>
            )}
            <button title={copied ? 'Copied' : 'Copy link'} className={copied ? 'on' : ''} onClick={() => {
              navigator.clipboard.writeText(tab.url)
              setCopied(true)
              setTimeout(() => setCopied(false), 1200)
            }}><Link /></button>
            <button title="Pin tab (Ctrl+D)" className={tab.kind !== 'today' ? 'on' : ''} disabled={tab.private}
              onClick={() => store.setKind(tab.id, tab.kind === 'today' ? 'pinned' : 'today')}><Pin /></button>
          </>
        )}
        {live?.loading && <i className="progress" />}
      </div>

      <div className="window">
        {showNotice && notice && <span className="bar-notice" role="status">{notice.text}</span>}
        {update.ready && (
          <button className="update-ready" title={`Restart to update to Uni ${update.ready}`} onClick={installUpdate}><Download />Update</button>
        )}
        <button title="Split view (Ctrl+\\)" className={s.split ? 'on' : ''} disabled={!web} onClick={() => store.toggleSplit()}><Columns2 /></button>
        {horizontal ? (
          <>
            <PanelButtons only="downloads" panel={panel} setPanel={setPanel} />
            <PanelButtons only="extensions" panel={panel} setPanel={setPanel} />
            <PanelButtons only="menu" panel={panel} setPanel={setPanel} />
          </>
        ) : <WindowButtons />}
      </div>
    </header>
  )
}

function safeParse(url: string) {
  try {
    return new URL(url)
  } catch {
    return null
  }
}
