//! An occasional, easy-to-dismiss ask to star Uni on GitHub. Gone for good once clicked.
import { Star, X } from 'lucide-react'
import * as store from '../store'

const REPO = 'https://github.com/Dimzdom/Uni'
const LATER = 3 * 24 * 60 * 60 * 1000

export default function StarCard() {
  const { star } = store.useStore().settings
  // Not before you've had a chance to use it.
  if (star.done || star.opened < 3 || Date.now() < star.next) return null
  const snooze = () => store.setSettings({ star: { ...star, next: Date.now() + LATER } })
  return (
    <aside className="star-card" role="dialog" aria-label="Star Uni on GitHub">
      <button className="icon dismiss" title="Not now" onClick={snooze}><X /></button>
      <strong>Enjoying Uni?</strong>
      <p>A star on GitHub helps other people find it.</p>
      <div>
        <button className="primary" onClick={() => {
          store.setSettings({ star: { ...star, done: true } })
          store.openTab(REPO)
        }}><Star />Star on GitHub</button>
        <button className="secondary" onClick={snooze}>Maybe later</button>
      </div>
    </aside>
  )
}
