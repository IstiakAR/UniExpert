// Applies pending migrations against the configured database, then exits.
//
// On a serverless host this replaces the boot-time migration that
// server/index.js does for local development: run it from CI or from your
// machine before deploying, against Neon's *direct* (non-pooler) connection.
//
//   DATABASE_URL="postgres://...-pooler...neon.tech/db" npm run db:migrate
import { migrate } from '../server/db.js'
import { config } from '../server/config.js'

await migrate()
console.log(`[db] migrations applied to ${config.databaseDirectUrl.replace(/:[^:@/]+@/, ':****@')}`)
process.exit(0)
