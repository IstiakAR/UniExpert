#!/usr/bin/env node
// Drops and recreates the development database (or clears its schema when the
// database is hosted and cannot be dropped), then re-applies the schema.
// Destructive — asks for confirmation unless --yes is passed.
//
//   npm run db:reset -- --yes
//   ALLOW_REMOTE_RESET=1 npm run db:reset -- --yes   # hosted database
import { createInterface } from 'node:readline/promises'
import pg from 'pg'
import { config } from './config.js'

const url = new URL(config.databaseDirectUrl)

const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''))
if (!databaseName) {
  console.error('[db:reset] No database name in the connection string.')
  process.exit(1)
}

if (process.env.NODE_ENV === 'production') {
  console.error('[db:reset] Refusing to run with NODE_ENV=production.')
  process.exit(1)
}

// Resetting a hosted database drops every row in it. Require an explicit opt-in
// so a .env pointing at Neon cannot be wiped by muscle memory.
const localHosts = new Set(['', 'localhost', '127.0.0.1', '::1'])
const isRemote = !localHosts.has(url.hostname.toLowerCase())
if (isRemote && process.env.ALLOW_REMOTE_RESET !== '1') {
  console.error(
    `[db:reset] Refusing to reset the remote database at ${url.hostname}.`,
  )
  console.error(
    '           Set ALLOW_REMOTE_RESET=1 if you really mean to drop every row there.',
  )
  process.exit(1)
}

if (!process.argv.includes('--yes')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question(
    isRemote
      ? `Drop every table in "${databaseName}" at ${url.hostname}? All data there is lost. [y/N] `
      : `Drop and recreate "${databaseName}"? All local data is lost. [y/N] `,
  )
  rl.close()
  if (!/^y(es)?$/i.test(answer.trim())) {
    console.log('[db:reset] cancelled')
    process.exit(0)
  }
}

if (isRemote) {
  // Hosted providers usually do not allow dropping the database you connect
  // with, so clear the public schema instead.
  const client = new pg.Client({ connectionString: url.toString() })
  await client.connect()
  await client.query('DROP SCHEMA IF EXISTS public CASCADE')
  await client.query('CREATE SCHEMA public')
  await client.end()
  console.log(`[db:reset] cleared schema "public" on "${databaseName}"`)
} else {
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
}

const { migrate, closeDatabase } = await import('./db.js')
try {
  await migrate()
  console.log('[db:reset] schema applied')
} finally {
  await closeDatabase()
}
