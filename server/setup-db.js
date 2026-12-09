#!/usr/bin/env node
// Applies the schema to the configured database.
//
//   npm run db:setup            # database from DATABASE_URL (default: uniexpert)
//   DATABASE_URL=... npm run db:setup
//
// Safe to run repeatedly: it only creates what is missing and then applies any
// pending migration files, so it is also the "pull and get up to date" command.
// Local PostgreSQL databases are created on demand; hosted databases such as
// Neon already exist, so the script only migrates them.
//
// Migrations use DIRECT_URL when set and otherwise the unpooled form of a Neon
// pooler URL, because the advisory lock needs a stable session.
import pg from 'pg'
import { config } from './config.js'

const target = new URL(config.databaseDirectUrl)
const databaseName = decodeURIComponent(target.pathname.replace(/^\//, ''))
if (!databaseName) {
  console.error(
    '[db:setup] No database name in the connection string. Example: postgres:///uniexpert or postgres://user:pass@localhost:5432/uniexpert',
  )
  process.exit(1)
}

const { migrate, closeDatabase } = await import('./db.js')

const host = target.hostname || 'the local socket'

async function createDatabase() {
  // Connect to the maintenance database to create the target.
  const adminUrl = new URL(target)
  adminUrl.pathname = '/postgres'
  const admin = new pg.Client({ connectionString: adminUrl.toString() })

  try {
    await admin.connect()
  } catch (error) {
    console.error(`[db:setup] Could not reach PostgreSQL at ${host}.`)
    console.error(`           ${error.message}`)
    process.exit(1)
  }

  // Identifiers cannot be parameterized, so quote it safely.
  await admin.query(`CREATE DATABASE "${databaseName.replace(/"/g, '""')}"`)
  await admin.end()
  console.log(`[db:setup] created database "${databaseName}"`)
}

try {
  try {
    await migrate()
  } catch (error) {
    // 3D000 = invalid_catalog_name: the database itself does not exist yet.
    if (error.code !== '3D000') {
      console.error(`[db:setup] Could not connect to PostgreSQL at ${host}.`)
      console.error(`           ${error.message}`)
      console.error(
        '           Is the server running? Try: sudo systemctl start postgresql',
      )
      process.exit(1)
    }
    await createDatabase()
    await migrate()
  }
  console.log(`[db:setup] schema is up to date on "${databaseName}"`)
} finally {
  await closeDatabase()
}
