// `uni.settings` holds the values chosen in Settings, Mods.
addEventListener('DOMContentLoaded', () => {
  const article = document.querySelector('#mw-content-text')
  const heading = document.querySelector('#firstHeading')
  if (!article || !heading) return
  const words = article.innerText.split(/\s+/).length
  const note = document.createElement('p')
  note.textContent = `${Math.max(1, Math.round(words / uni.settings.speed))} minute read`
  note.style.cssText = 'opacity:.65;font-size:14px;margin:4px 0'
  heading.after(note)
})
