import { useEffect, useState } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import * as store from '../store'
import { Switch } from './Appearance'
import { checkForUpdate, installUpdate, useUpdate } from '../update'

export default function UpdateSetting() {
  const { autoUpdate } = store.useStore().settings
  const { ready, checking, message } = useUpdate()
  const [version, setVersion] = useState('')
  useEffect(() => void getVersion().then(setVersion, () => {}), [])
  return (
    <>
      <Switch label="Update automatically" help="Downloads new versions from GitHub in the background. You choose when to restart."
        checked={autoUpdate} onChange={(autoUpdate) => store.setSettings({ autoUpdate })} />
      <div className="setting">
        <span>Uni {version}<small role="status">{ready ? `Version ${ready} is ready to install.` : message || 'Check for a newer version now.'}</small></span>
        {ready
          ? <button className="primary" onClick={installUpdate}>Restart to update</button>
          : <button className="secondary" disabled={checking} onClick={checkForUpdate}>{checking ? 'Checking' : 'Check for updates'}</button>}
      </div>
    </>
  )
}
