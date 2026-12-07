// Groups feature entry point, registered from server/app.js.
import { registerGroupPostRoutes } from './posts.js'
import { registerGroupMembershipRoutes } from './routes.js'

export function registerGroupRoutes(app, deps) {
  registerGroupMembershipRoutes(app, deps)
  registerGroupPostRoutes(app, deps)
}
