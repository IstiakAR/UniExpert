#!/usr/bin/env node
// Creates the local development database and applies the schema.
//
//   npm run db:setup            # database from DATABASE_URL (default: uniexpert)
//   DATABASE_URL=... npm run db:setup
//
// Safe to run repeatedly: it only creates what is missing and then applies any
// pending migration files, so it is also the "pull and get up to date" command.
import pg from 'pg'

const target = process.env.DATABASE_URL || process.env.PG_URL

let url
try {
  url = new URL(
    target ||
      `postgres:///${process.env.PGDATABASE || process.env.PGUSER || 'uniexpert'}`,
  )
} catch {
  console.error('[db:setup] DATABASE_URL is not a valid connection string.')
  process.exit(1)
}

const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''))
if (!databaseName) {
  console.error(
    '[db:setup] No database name in the connection string. Example: postgres:///uniexpert or postgres://user:pass@localhost:5432/uniexpert',
  )
  process.exit(1)
}

// Connect to the maintenance database to create the target if needed.
const adminUrl = new URL(url)
adminUrl.pathname = '/postgres'

const admin = new pg.Client({ connectionString: adminUrl.toString() })

try {
  await admin.connect()
} catch (error) {
  console.error(
    `[db:setup] Could not reach PostgreSQL at ${adminUrl.host || 'the local socket'}.`,
  )
  console.error(`           ${error.message}`)
  console.error(
    '           Is the server running? Try: sudo systemctl start postgresql',
  )
  process.exit(1)
}

const existing = await admin.query(
  'SELECT 1 FROM pg_database WHERE datname = $1',
  [databaseName],
)
if (existing.rowCount === 0) {
  // Identifiers cannot be parameterized, so quote it safely.
  await admin.query(`CREATE DATABASE "${databaseName.replace(/"/g, '""')}"`)
  console.log(`[db:setup] created database "${databaseName}"`)
} else {
  console.log(`[db:setup] database "${databaseName}" already exists`)
}
await admin.end()

process.env.DATABASE_URL = url.toString()

const { migrate, closeDatabase } = await import('./db.js')
try {
  await migrate()
  console.log('[db:setup] schema is up to date')
} finally {
  await closeDatabase()
}
