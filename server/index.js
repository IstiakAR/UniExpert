import { createApp } from './app.js'
import { config } from './config.js'
import { migrate, seed } from './db.js'

await migrate()
if (config.seedDemoData) await seed()

const app = createApp()

app.listen(config.port, () => {
  console.log(`UniExpert API listening on http://localhost:${config.port}`)
  console.log(`[db] ${config.databaseUrl.replace(/:[^:@/]+@/, ':****@')}`)
})
