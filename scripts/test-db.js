// Shared test bootstrap.
//
// Imported first by every test file, before any server module, so a run gets
// its own throwaway database and never touches the configured development or
// hosted database. Uses TEST_DATABASE_URL when given; otherwise the local
// PostgreSQL server, even when DATABASE_URL points at Neon or another host.
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { after } from 'node:test'

const LOCAL_HOSTS = new Set(['', 'localhost', '127.0.0.1', '::1'])
const defaultLocalUrl = `postgres:///${process.env.PGUSER || 'postgres'}`
const configuredUrl =
  process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || process.env.PG_URL

let baseUrlObject = new URL(defaultLocalUrl)
if (configuredUrl) {
  const candidate = new URL(configuredUrl)
  if (LOCAL_HOSTS.has(candidate.hostname.toLowerCase())) {
    baseUrlObject = candidate
  } else {
    console.warn(
      '[test] DATABASE_URL is remote; using the local PostgreSQL for this run. Set TEST_DATABASE_URL to override.',
    )
  }
}

process.env.NODE_ENV = 'test'
process.env.SEED_DEMO_DATA = '0'
process.env.RATE_LIMIT_DISABLED = '1'

export const testDatabaseName = `uniexpert_test_${randomBytes(6).toString('hex')}`
const testUrl = new URL(baseUrlObject)
testUrl.pathname = `/${testDatabaseName}`
process.env.DATABASE_URL = testUrl.toString()
// Migrations read DIRECT_URL; never let the app's hosted URL leak into a test.
delete process.env.DIRECT_URL
delete process.env.DATABASE_URL_DIRECT

const adminUrl = new URL(baseUrlObject)
adminUrl.pathname = '/postgres'
const admin = new pg.Client({ connectionString: adminUrl.toString() })
await admin.connect()
await admin.query(`CREATE DATABASE "${testDatabaseName}"`)
await admin.end()

after(async () => {
  const { pool } = await import('../server/db.js')
  await pool.end().catch(() => {})

  const cleanup = new pg.Client({ connectionString: adminUrl.toString() })
  await cleanup.connect()
  await cleanup.query(`DROP DATABASE IF EXISTS "${testDatabaseName}" WITH (FORCE)`)
  await cleanup.end()
})
