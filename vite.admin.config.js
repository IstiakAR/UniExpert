import { defineConfig } from 'vite'

// Dev server for the framework-free admin console. It serves the files in
// admin/ directly and proxies the API, so no build step is needed while
// working on it. Production copies admin/ to dist/admin (see npm run build).
export default defineConfig({
  root: 'admin',
  // Absolute paths like /admin/app.js in index.html resolve against this base,
  // so the same file works standalone and behind the API in production.
  base: '/admin/',
  publicDir: false,
  server: {
    port: 5174,
    proxy: {
      '/admin/api': 'http://localhost:4000',
    },
  },
})
