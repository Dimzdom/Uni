// YouTube serves ads from the same place as videos, so network rules alone can't stop them.
(() => {
  const host = location.hostname
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(host)) return
  if (__ALLOW__.includes(host.replace(/^www\./, ''))) return

  // 1. Remove the ad schedule from the player's data before the player reads it.
  const KEYS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams']
  const prune = (data) => {
    if (data && typeof data === 'object') {
      for (const key of KEYS) if (key in data) delete data[key]
      if (data.playerResponse) prune(data.playerResponse)
    }
    return data
  }
  const parse = JSON.parse
  JSON.parse = function (...args) {
    return prune(parse.apply(this, args))
  }
  const json = Response.prototype.json
  Response.prototype.json = function () {
    return json.call(this).then(prune)
  }
  let initial
  Object.defineProperty(window, 'ytInitialPlayerResponse', {
    configurable: true,
    get: () => initial,
    set: (value) => (initial = prune(value)),
  })

  // 2. Hide promoted tiles and banners.
  const HIDE = [
    'ytd-ad-slot-renderer',
    'ytd-rich-item-renderer:has(ytd-ad-slot-renderer)',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-banner-promo-renderer',
    'ytd-statement-banner-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-promoted-video-renderer',
    'ytd-display-ad-renderer',
    'ytd-player-legacy-desktop-watch-ads-renderer',
    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"]',
    'ytd-popup-container tp-yt-paper-dialog:has(ytd-enforcement-message-view-model)',
    'ytm-promoted-sparkles-web-renderer',
    '#masthead-ad',
    '#player-ads',
    '.ytp-ad-overlay-container',
  ]
  const style = () => {
    const sheet = new CSSStyleSheet()
    for (const selector of HIDE) {
      try {
        sheet.insertRule(`${selector}{display:none!important}`)
      } catch {}
    }
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  }
  style()

  // 3. Anything that still plays gets skipped.
  let muted = null
  setInterval(() => {
    const player = document.querySelector('.html5-video-player')
    const video = player?.querySelector('video')
    if (!video) return
    if (player.classList.contains('ad-showing')) {
      if (muted === null) muted = video.muted
      video.muted = true
      if (Number.isFinite(video.duration) && video.duration > 0) video.currentTime = video.duration
      document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern')?.click()
    } else if (muted !== null) {
      video.muted = muted
      muted = null
    }
  }, 300)
})()
