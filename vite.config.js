import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// The console has its own dev server; sending /admin from the member app there
// avoids the SPA fallback quietly rendering the member UI at /admin.
function adminRedirect() {
  return {
    name: 'admin-redirect',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/admin' || req.url.startsWith('/admin/')) {
          const rest = req.url.slice('/admin'.length)
          res.writeHead(302, { Location: `http://localhost:5174/admin${rest}` })
          res.end()
          return
        }
        next()
      })
    },
  }
}

export default defineConfig({  plugins: [react(),
    babel({ presets: [reactCompilerPreset()] }),
    adminRedirect(),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:4000',
      '/uploads': 'http://localhost:4000',
      // The console is a separate app on its own dev server (npm run
      // dev:admin). Only its API needs proxying from the member app's server.
      '/admin/api': 'http://localhost:4000',
    },
    // Running the API and Vite together: `npm run dev:all`
  },
})
