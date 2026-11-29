import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

const developmentCsp: Plugin = {
  name: 'deskgrid-dev-csp',
  apply: 'serve',
  transformIndexHtml(html) {
    return html.replace("script-src 'self';", "script-src 'self' 'unsafe-inline';")
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react(), developmentCsp],
    server: { host: '127.0.0.1' },
    build: { minify: true }
  }
})
