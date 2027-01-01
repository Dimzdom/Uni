// Offers saved logins under a sign-in box, and notices new ones.
(() => {
  if (window.top !== window || !/^https?:$/.test(location.protocol)) return
  const post = (message) => window.chrome.webview.postMessage(message)
  let field = null
  let menu = null

  const visible = (el) => el.getClientRects().length > 0 && !el.disabled && !el.readOnly
  const passwords = () => [...document.querySelectorAll('input[type="password"]')].filter(visible)
  const marked = (el) => el.dataset.uniUser === '1'
  const isUser = (el) =>
    marked(el) ||
    ['text', 'email', 'tel'].includes(el.type) &&
    (/user|login|email|identifier/i.test(`${el.autocomplete} ${el.name} ${el.id}`) ||
      !!el.form?.querySelector('input[type="password"]'))
  const userFor = (password) => {
    const inputs = [...(password.form ?? document).querySelectorAll('input')]
    return inputs
      .slice(0, inputs.indexOf(password))
      .reverse()
      .find((i) => ['text', 'email', 'tel'].includes(i.type) && visible(i))
  }

  const close = () => {
    menu?.remove()
    menu = null
  }

  window.__uniLogins = (origin, logins) => {
    close()
    if (origin !== location.origin || !field || !logins.length || document.activeElement !== field) return
    const box = field.getBoundingClientRect()
    menu = document.createElement('div')
    menu.style.cssText = `position:fixed;z-index:2147483647;left:${box.left}px;top:${box.bottom + 6}px`
    // A closed shadow root keeps the page's styles and scripts out.
    const root = menu.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = `div{min-width:${Math.max(box.width, 240)}px;max-height:220px;overflow:auto;padding:5px;border-radius:12px;background:#1a1330;color:#efe9ff;box-shadow:0 12px 34px #0008,0 0 0 1px #ffffff1f;font:13px system-ui}
      button{display:block;width:100%;text-align:left;border:0;border-radius:8px;padding:8px 10px;background:none;color:inherit;font:inherit;cursor:pointer}
      button:hover{background:#7c4dff}small{display:block;opacity:.65;font-size:11px}`
    const list = document.createElement('div')
    for (const login of logins) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = login.username || '(no username)'
      const note = document.createElement('small')
      note.textContent = 'Fill from Uni'
      button.append(note)
      button.addEventListener('mousedown', (event) => {
        event.preventDefault()
        if (event.isTrusted) post({ uni: 'pw-fill', id: login.id })
        close()
      })
      list.append(button)
    }
    root.append(style, list)
    document.documentElement.append(menu)
  }

  const setValue = (input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }

  window.__uniFill = (origin, username, password) => {
    if (origin !== location.origin) return
    const target = field?.type === 'password' ? field : passwords()[0]
    const user = field && field.type !== 'password' ? field : target && userFor(target)
    if (user && username) setValue(user, username)
    if (target) setValue(target, password)
  }

  const offer = (event) => {
    const el = event.target
    if (!(el instanceof HTMLInputElement) || !visible(el)) return
    if (el.type === 'password' || isUser(el)) {
      field = el
      // Remember what this box was before changing its autocomplete hint.
      if (el.type !== 'password') el.dataset.uniUser = '1'
      // The engine's form history would open on top of the saved logins.
      el.setAttribute('autocomplete', el.type === 'password' ? 'new-password' : 'off')
      post({ uni: 'pw-query' })
    }
  }
  document.addEventListener('focusin', offer, true)
  document.addEventListener('click', offer, true)
  document.addEventListener('focusout', () => setTimeout(close, 150), true)
  document.addEventListener('input', close, true)
  window.addEventListener('scroll', close, true)

  // Two-step sign-ins ask for the name on one page and the password on the next.
  document.addEventListener(
    'change',
    (event) => {
      const el = event.target
      if (el instanceof HTMLInputElement && el.type !== 'password' && isUser(el)) {
        try {
          sessionStorage.setItem('__uniUser', el.value)
        } catch {}
      }
    },
    true,
  )

  let sent = ''
  const capture = () => {
    const filled = passwords().filter((p) => p.value)
    if (!filled.length) return
    // On "change password" forms the last box holds the new one.
    const password = filled[filled.length - 1].value
    let username = userFor(filled[0])?.value ?? ''
    try {
      username ||= sessionStorage.getItem('__uniUser') ?? ''
    } catch {}
    const key = `${username}\n${password}`
    if (key === sent) return
    sent = key
    post({ uni: 'pw-submit', username, password })
  }
  document.addEventListener('submit', capture, true)
  document.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.type === 'password' && capture(), true)
  document.addEventListener(
    'click',
    (e) => e.isTrusted && e.target.closest?.('button, input[type="submit"], [role="button"]') && capture(),
    true,
  )
})()
