// Vercel's Node runtime imports this module and calls the exported handler.
// It must stay side-effect free at import time: no listen(), no migrations, no
// seeding. Cold starts happen per instance and must not mutate the schema.
//
// Local development and long-running hosts use server/index.js instead, which
// does run migrations before listening.
import { createApp } from '../server/app.js'

export default createApp()
