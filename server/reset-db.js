#!/usr/bin/env node
// Drops and recreates the local development database, then re-applies the
// schema. Destructive — asks for confirmation unless --yes is passed.
//
//   npm run db:reset -- --yes
import { createInterface } from 'node:readline/promises'
import pg from 'pg'

const target = process.env.DATABASE_URL || process.env.PG_URL
const url = new URL(
  target ||
    `postgres:///${process.env.PGDATABASE || process.env.PGUSER || 'uniexpert'}`,
)

const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''))
if (!databaseName) {
  console.error('[db:reset] No database name in the connection string.')
  process.exit(1)
}

if (process.env.NODE_ENV === 'production') {
  console.error('[db:reset] Refusing to run with NODE_ENV=production.')
  process.exit(1)
}

if (!process.argv.includes('--yes')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question(
    `Drop and recreate "${databaseName}"? All local data is lost. [y/N] `,
  )
  rl.close()
  if (!/^y(es)?$/i.test(answer.trim())) {
    console.log('[db:reset] cancelled')
    process.exit(0)
  }
}

const adminUrl = new URL(url)
adminUrl.pathname = '/postgres'
const admin = new pg.Client({ connectionString: adminUrl.toString() })
await admin.connect()
await admin.query(
  `DROP DATABASE IF EXISTS "${databaseName.replace(/"/g, '""')}" WITH (FORCE)`,
)
await admin.query(`CREATE DATABASE "${databaseName.replace(/"/g, '""')}"`)
await admin.end()
console.log(`[db:reset] recreated database "${databaseName}"`)

process.env.DATABASE_URL = url.toString()
const { migrate, closeDatabase } = await import('./db.js')
try {
  await migrate()
  console.log('[db:reset] schema applied')
} finally {
  await closeDatabase()
}
