// Runs in every tab, does something only on the Chrome Web Store.
(() => {
  if (location.hostname !== 'chromewebstore.google.com' || window.top !== window) return

  let installed = []
  const currentId = () => location.pathname.match(/\/([a-p]{32})(?:\/|$)/)?.[1]
  const ACTION = /^(add to|remove from|added to) (chrome|desktop|uni)$/i

  const relabel = () => {
    const id = currentId()
    for (const button of document.querySelectorAll('button')) {
      const text = button.textContent.trim()
      if (!button.dataset.uni && !ACTION.test(text)) continue
      const label = id && installed.includes(id) ? 'Added to Uni' : 'Add to Uni'
      button.dataset.uni = '1'
      if (button.disabled) button.disabled = false
      button.removeAttribute('aria-disabled')
      if (text === label) continue
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (ACTION.test(node.nodeValue.trim())) node.nodeValue = label
      }
    }
    // The "switch to Chrome" banner doesn't apply here: hide the box around its link.
    for (const link of document.querySelectorAll('a, button')) {
      if (!/^(install|get) chrome$/i.test(link.textContent.trim())) continue
      let box = link.parentElement
      while (box && box !== document.body && !/switch to chrome|in chrome/i.test(box.textContent)) box = box.parentElement
      if (box && box !== document.body) box.style.display = 'none'
    }
  }

  let queued = false
  const schedule = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      relabel()
    })
  }

  window.__uniInstalled = (ids) => {
    installed = ids
    schedule()
  }

  window.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest?.('button[data-uni]')
      if (!button || !event.isTrusted) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const id = currentId()
      if (!id) return
      window.chrome.webview.postMessage({ uni: installed.includes(id) ? 'manage' : 'install' })
    },
    true,
  )

  const start = () => {
    // Google's "Get Chrome" promo is a cross-origin frame, so hide the frame itself.
    const style = document.createElement('style')
    style.textContent = 'div:has(> iframe[name="callout"]) { display: none !important }'
    document.documentElement.append(style)

    new MutationObserver(schedule).observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    })
    schedule()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
})()
