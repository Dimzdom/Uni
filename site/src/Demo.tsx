//! A small working model of the Uni window. Tabs switch, and the tab bar can move to the top.
import { useEffect, useState } from 'react'

const TABS = [
  { id: 'new', title: 'New tab', dot: 'var(--accent)' },
  { id: 'nebula', title: 'How nebulae form', dot: '#5eead4' },
  { id: 'recipe', title: 'Sunday flatbread', dot: '#fbbf24' },
] as const
type Id = (typeof TABS)[number]['id']

const PAGES = {
  nebula: {
    heading: 'How nebulae form',
    text: 'A nebula is a cloud of gas and dust between the stars. Some are left behind when a star dies. In others, gravity is slowly pulling the cloud together into new ones.',
  },
  recipe: {
    heading: 'Sunday flatbread',
    text: 'Mix flour, salt, yogurt and a little water into a soft dough. Rest it for half an hour, roll it thin, and cook each side in a very hot pan until it blisters.',
  },
}

export default function Demo() {
  const [tab, setTab] = useState<Id>('new')
  const [top, setTop] = useState(false)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5000)
    return () => clearInterval(timer)
  }, [])

  return (
    <figure className="demo">
      <div className={`window${top ? ' tabs-top' : ''}`}>
        <div className="bar">
          <span className="address">{tab === 'new' ? 'Search or enter an address' : PAGES[tab].heading}</span>
          <span className="controls" aria-hidden="true"><i /><i /><i /></span>
        </div>
        <nav aria-label="Demo tabs">
          <div className="favorites" aria-hidden="true"><i /><i /><i /></div>
          <span className="space">Home</span>
          {TABS.map((t) => (
            <button key={t.id} aria-pressed={t.id === tab} onClick={() => setTab(t.id)}>
              <i style={{ background: t.dot }} />{t.title}
            </button>
          ))}
        </nav>
        <div className={`view${tab === 'new' ? '' : ' reading'}`}>
          {tab === 'new' ? (
            <>
              <Orbit />
              <time>{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
              <span className="search">Search the web</span>
            </>
          ) : (
            <>
              <h3>{PAGES[tab].heading}</h3>
              <p>{PAGES[tab].text}</p>
              <i /><i /><i />
            </>
          )}
        </div>
      </div>
      <figcaption>
        Click a tab, or
        <button onClick={() => setTop(!top)}>{top ? 'move the tabs to the side' : 'move the tabs to the top'}</button>
      </figcaption>
    </figure>
  )
}

export const Orbit = () => (
  <svg className="orbit" viewBox="235 380 800 520" aria-hidden="true">
    <path d="M522 529C640 462 760 408 868 408C945 408 990 445 990 490C990 590 840 705 677 767C800 690 899 600 899 522C899 480 855 459 785 459C705 461 615 488 522 529Z" />
    <path d="M497 596C380 645 286 730 286 802C286 848 335 873 410 873C520 873 660 820 748 772C660 800 575 821 495 821C415 821 372 795 372 752C372 698 420 642 497 596Z" />
  </svg>
)
