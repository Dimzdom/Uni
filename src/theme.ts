//! Everything about how Uni looks, turned into CSS variables.

export interface Look {
  color: string
  color2: string
  accent: string
  accentFollows: boolean
  /** How much of your color is in the chrome, 0–100. */
  strength: number
  /** How much of the Windows backdrop shows through, 0–100. */
  clear: number
  material: 'mica' | 'micaAlt' | 'acrylic' | 'solid'
  grain: number
  grainSize: number
  radius: number
  gap: number
  sidebarSide: 'left' | 'right'
  sidebarWidth: number
  /** Keep the sidebar hidden until the pointer reaches its edge. */
  sidebarAutoHide: boolean
  density: 'compact' | 'cozy' | 'roomy'
  favColumns: number
  font: 'onest' | 'system' | 'serif' | 'mono'
  tabs: 'vertical' | 'horizontal'
  newTab: 'clean' | 'orbit'
  backdrop: boolean
  clock: boolean
  clock24: boolean
  motion: boolean
}

export const DEFAULT_LOOK: Look = {
  color: '#7c4dff', color2: '#2b1b6b', accent: '#9d7bff', accentFollows: true,
  strength: 22, clear: 45, material: 'mica', grain: 18, grainSize: 1,
  radius: 10, gap: 8, sidebarSide: 'left', sidebarWidth: 248, sidebarAutoHide: false, density: 'cozy', favColumns: 3,
  font: 'onest', tabs: 'vertical', newTab: 'clean', backdrop: true, clock: true, clock24: false, motion: true,
}

export const PRESETS: { name: string; color: string; color2: string }[] = [
  { name: 'Nebula', color: '#7c4dff', color2: '#2b1b6b' },
  { name: 'Aurora', color: '#14b8a6', color2: '#6d28d9' },
  { name: 'Ember', color: '#f97316', color2: '#be123c' },
  { name: 'Rose', color: '#ec4899', color2: '#7c3aed' },
  { name: 'Ocean', color: '#0ea5e9', color2: '#1e3a8a' },
  { name: 'Moss', color: '#65a30d', color2: '#0f766e' },
  { name: 'Dune', color: '#d4a373', color2: '#8d5a4a' },
  { name: 'Graphite', color: '#8b8f9c', color2: '#3b3f4a' },
]

const FONTS = {
  onest: "'Onest Variable', system-ui, sans-serif",
  system: "'Segoe UI Variable Text', 'Segoe UI', sans-serif",
  serif: "'Sitka Text', Cambria, Georgia, serif",
  mono: "'Cascadia Mono', Consolas, monospace",
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

let noise = ''
/** A small tile of random speckle, made once. */
function noiseTile() {
  if (noise) return noise
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 160
  const context = canvas.getContext('2d')!
  const image = context.createImageData(160, 160)
  for (let i = 0; i < image.data.length; i += 4) {
    const shade = Math.random() < 0.5 ? 0 : 255
    image.data.set([shade, shade, shade, Math.random() * 255], i)
  }
  context.putImageData(image, 0, 0)
  return (noise = `url(${canvas.toDataURL()})`)
}

export function applyLook(look: Look, dark: boolean, colors: [string, string]) {
  const root = document.documentElement
  const [c1, c2] = colors
  let accent = look.accentFollows ? `color-mix(in oklab, ${c1} 78%, ${dark ? 'white' : 'black'})` : look.accent
  const bright = luminance(look.accentFollows ? c1 : look.accent) > (dark ? 0.16 : 0.4)
  const vars: Record<string, string> = {
    '--c1': c1,
    '--c2': c2,
    '--accent': accent,
    '--on-accent': bright ? '#0e0229' : '#ffffff',
    '--strength': `${look.strength}%`,
    '--alpha': look.material === 'solid' ? '100%' : `${100 - look.clear}%`,
    '--grain': noiseTile(),
    '--grain-amount': String((look.grain / 100) * 0.3),
    '--grain-size': `${160 * look.grainSize}px`,
    '--radius': `${look.radius}px`,
    '--gap': `${look.gap}px`,
    '--side-width': `${look.sidebarWidth}px`,
    '--row': { compact: '29px', cozy: '34px', roomy: '41px' }[look.density],
    '--columns': String(look.favColumns),
    '--font': FONTS[look.font],
  }
  Object.entries(vars).forEach(([k, v]) => root.style.setProperty(k, v))
  root.dataset.mode = dark ? 'dark' : 'light'
  root.dataset.motion = look.motion ? 'on' : 'off'
}
