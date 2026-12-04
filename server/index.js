import { createApp } from './app.js'
import { config } from './config.js'
import { migrate, seed } from './db.js'

await migrate()

// Demo accounts use published passwords. config.seedDemoData is false in
// production unless SEED_DEMO_DATA=1 is set explicitly, so a normal deployment
// starts empty; create the first admin with `npm run admin:create`.
if (config.seedDemoData) await seed()

const app = createApp()

app.listen(config.port, () => {
  console.log(`UniExpert API listening on http://localhost:${config.port}`)
  console.log(`[db] ${config.databaseUrl.replace(/:[^:@/]+@/, ':****@')}`)
})
