import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { devHost,devPorts } from './scripts/dev-settings.mjs'

const ports=devPorts()

export default defineConfig({
  plugins: [vue(), {
    name: 'exam-gzip-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0].endsWith('.json.gz')) {
          res.setHeader('Content-Encoding', 'gzip')
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
        }
        next()
      })
    },
  }],
  server: {
    host: devHost,
    port: ports.web,
    strictPort: true,
    fs: { deny: ['.env', '.env.*', '.exam-sync.key', '**/.exam-sync.key', '**/*.key', '*.{crt,pem}', '**/.git/**', '**/data/**', '**/server/**', '**/tools/**', '**/docs/**', '**/*.xlsx'] },
    // String shorthand defaults to changeOrigin:true in Vite. Preserve the browser's
    // Host so the API can compare it with Origin for localhost and LAN requests.
    proxy: { '/api': { target: `http://127.0.0.1:${ports.api}`, changeOrigin: false } },
  },
})
