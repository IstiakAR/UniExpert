import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

// Check if .env points to a remote DATABASE_URL (e.g. Neon); if so, don't spin up local Postgres.
let isRemoteDb = false
if (existsSync('.env')) {
  const envText = readFileSync('.env', 'utf8')
  const match = /^DATABASE_URL=(.+)$/m.exec(envText)
  if (match) {
    const url = match[1].trim()
    isRemoteDb = Boolean(url && !url.includes('localhost') && !url.includes('127.0.0.1'))
  }
}

// On Windows with local portable PostgreSQL (C:\Users\USER\pg17), auto-start
// PostgreSQL only when using a local database.
if (!isRemoteDb && process.platform === 'win32') {
  const pgBin = 'C:\\Users\\USER\\pg17\\pgsql\\bin'
  const pgData = 'C:\\Users\\USER\\pg17\\data'
  const pgCtl = `${pgBin}\\pg_ctl.exe`
  const pgIsReady = `${pgBin}\\pg_isready.exe`
  if (existsSync(pgCtl) && existsSync(pgData)) {
    const check = spawnSync(pgIsReady, ['-h', 'localhost', '-p', '5432'], { stdio: 'ignore' })
    if (check.status !== 0) {
      console.log('[dev] Starting local PostgreSQL 17...')
      spawnSync(pgCtl, ['-D', pgData, '-l', 'C:\\Users\\USER\\pg17\\postgres.log', 'start'], {
        stdio: 'inherit',
      })
    }
  }
}

// Runs the API, the member app and the admin console together so
// `npm run dev:all` boots everything you need.
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const useShell = process.platform === 'win32'

const children = [
  spawn('node', ['--env-file-if-exists=.env', '--watch', 'server/index.js'], {
    stdio: 'inherit',
  }),
  spawn(npm, ['run', 'dev'], { stdio: 'inherit', shell: useShell }),
  spawn(npm, ['run', 'dev:admin'], { stdio: 'inherit', shell: useShell }),
]

let closing = false
function shutdown(code = 0) {
  if (closing) return
  closing = true
  for (const child of children) child.kill('SIGTERM')
  process.exit(code)
}

process.on('SIGINT', () => shutdown())
process.on('SIGTERM', () => shutdown())
for (const child of children) {
  child.on('exit', (code) => shutdown(code ?? 0))
}
