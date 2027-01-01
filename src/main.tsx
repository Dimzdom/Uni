import { createRoot } from 'react-dom/client'
import '@fontsource-variable/onest'
import './styles.css'
import App from './App'

document.addEventListener('contextmenu', (e) => {
  if (!(e.target as HTMLElement).closest('input, textarea')) e.preventDefault()
})

createRoot(document.getElementById('root')!).render(<App />)
