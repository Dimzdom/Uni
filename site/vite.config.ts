import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: 'site',
  base: './', // works at dimzdom.github.io/Uni/ and anywhere else
  plugins: [react()],
  server: { fs: { allow: ['..'] } },
  build: { outDir: '../site-dist', emptyOutDir: true, rollupOptions: { input: ['site/index.html', 'site/privacy.html'] } },
})
