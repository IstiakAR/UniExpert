// Copies the framework-free admin console into dist/admin so the production
// server can serve it. The console is not bundled: it has no dependencies and
// lives outside the member app, which keeps it out of the public JS payload.
import { cp, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const from = fileURLToPath(new URL('../admin/', import.meta.url))
const to = fileURLToPath(new URL('../dist/admin/', import.meta.url))

await mkdir(to, { recursive: true })
await cp(from, to, { recursive: true })
console.log('[build] copied admin console to dist/admin')
