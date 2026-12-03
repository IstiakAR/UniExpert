# UniExpert

University of Dhaka campus network for students and alumni: React + Vite front
end, Express API, and a PostgreSQL database via the `pg` driver.

Requires Node 24+ (for `--env-file-if-exists`) and PostgreSQL 14+.

## Run it

```bash
# 1. one-time: create the local database and apply the schema
npm install
npm run db:setup

# 2. run the API and the front end
npm run dev:all      # API on :4000 + Vite on :5173
```

Or run the two processes separately:

```bash
npm run server       # Express API, auto-restarts on change
npm run dev          # Vite, proxies /api to :4000
```

`npm run db:setup` connects with `DATABASE_URL` — by default
`postgres:///uniexpert`, i.e. the local PostgreSQL over its Unix socket as your
OS user. If your local server uses a different user or password, copy
`.env.example` to `.env` and set `DATABASE_URL`:

```bash
DATABASE_URL=postgres://postgres:postgres@localhost:5432/uniexpert
```

Migrations in `server/migrations/` are applied automatically on boot and by
`db:setup`, so after `git pull` you only restart the server. Demo content is
seeded once; set `SEED_DEMO_DATA=0` to skip it.

Reseed from scratch when the schema or seed makes a breaking change:

```bash
npm run db:reset     # asks for confirmation; -- --yes to skip the prompt
```

### Windows setup

The default `postgres:///uniexpert` (socket, current OS user) works on Linux and
macOS but **not on Windows**: there is no Unix socket, so the app would try to
log in as your Windows username. Windows users need a full URL with a password.

1. **Install PostgreSQL** from
   [enterprisedb.com/downloads/postgres-postgresql-downloads](https://www.enterprisedb.com/downloads/postgres-postgresql-downloads).
   Take the current 16/17/18 Windows x86-64 installer. During setup:
   - keep the default port `5432` and the default superuser `postgres`;
   - **remember the password** you choose for `postgres`;
   - leave the Stack Builder step at the end unchecked.
2. **Check it is running.** Open *Services* (Win+R → `services.msc`) and confirm
   `postgresql-x64-<version>` is running. The installer usually starts it.
3. **Add the tools to PATH** (optional but makes `psql` usable). Add
   `C:\Program Files\PostgreSQL\<version>\bin` in *System Properties →
   Environment Variables → Path*, then reopen the terminal.
4. **Create the project database** in PowerShell or Command Prompt:

   ```bat
   set PGPASSWORD=your_postgres_password
   "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres uniexpert
   ```

   You can also do this in pgAdmin (right-click *Databases → Create*), or skip
   it: `npm run db:setup` creates the database if the role is allowed to.
5. **Create `.env`** in the project folder (copy `.env.example`) and set:

   ```bat
   DATABASE_URL=postgres://postgres:your_postgres_password@localhost:5432/uniexpert
   ```

   If the password contains `@`, `:`, `/` or `#`, URL-encode it: `p@ss` becomes
   `p%40ss`. Easiest is to pick a password using only letters and digits.
6. **Run the app**, then the tests:

   ```bat
   npm install
   npm run db:setup
   npm run dev:all
   ```

   `npm test` now also loads `.env`, so it picks up the same `DATABASE_URL` and
   creates a temporary `uniexpert_test_…` database. The `postgres` superuser can
   create databases, so this works out of the box.

If `npm run db:setup` fails with `password authentication failed`, the password
in `DATABASE_URL` is wrong. If it fails with `ECONNREFUSED`, the PostgreSQL
service is not running. If it fails with `database "uniexpert" does not exist`
and the role cannot create databases, run step 4 manually.

## Demo accounts

| Role    | Email               | Password     |
| ------- | ------------------- | ------------ |
| Student | alex@du.ac.bd       | campus1234   |
| Admin   | admin@du.ac.bd      | admin1234    |

The login card's SSO button fills the student account for you. A few legacy
mentor accounts still exist in the API for the old verification endpoints, but
they are not part of the app UI.

## Environment

Copy `.env.example` to `.env` if you want local overrides; the server scripts
load it automatically with `--env-file-if-exists` (real environment variables
take precedence).

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `SESSION_SECRET` | dev-only fallback | **Required in production**, 32+ characters. The server refuses to boot without it when `NODE_ENV=production`. |
| `NODE_ENV` | development | Set to `production` to require `SESSION_SECRET` and mark cookies `Secure`. |
| `PORT` | `4000` | API / production server port. |
| `DATABASE_URL` | `postgres:///uniexpert` | PostgreSQL connection string. Tests create their own throwaway database. |
| `DATABASE_POOL_MAX` | `10` | Maximum pooled connections per process. |
| `SEED_DEMO_DATA` | enabled | Set to `0` to skip demo seeding. |
| `SESSION_TTL_DAYS` | `7` | Session and cookie lifetime. |
| `TRUST_PROXY` | off | Set to `1` behind a trusted reverse proxy so `req.ip` is correct. |
| `LOGIN_RATE_LIMIT_MAX` / `_WINDOW_MS` | `20` / `900000` | Login attempts per IP. |
| `REGISTER_RATE_LIMIT_MAX` / `_WINDOW_MS` | `10` / `3600000` | Registrations per IP. |
| `WRITE_RATE_LIMIT_MAX` / `_WINDOW_MS` | `60` / `60000` | Posts and legacy requests per IP. |
| `RATE_LIMIT_DISABLED` | off | Disable limiters for automated tests only. |

## Tests

```bash
npm test             # node:test, isolated throwaway database
npm run test:watch
npm run lint
npm run build
```

The suite never touches the development database: before importing any server
module it creates a database named `uniexpert_test_<random>`, applies the
migrations, and drops it afterwards. Each test truncates the tables, so it is
safe to run repeatedly or in parallel. The role in `DATABASE_URL` needs
`CREATEDB`; on a stock local PostgreSQL your OS user already has it.

## How the pieces fit

- **University gate** — registration only accepts University of Dhaka
  addresses (`@du.ac.bd`); every other domain is rejected. Student accounts are
  verified automatically from the domain. The legacy mentor role and its admin
  verification queue remain in the API but no longer appear in the app UI.
- **Auth** — passwords are scrypt-hashed. A signed, httpOnly, SameSite=Lax
  cookie carries a session id; the matching row in the `sessions` table is
  checked on every request, so logout truly revokes the session. Sessions
  expire after seven days by default and `Remember Me` controls whether the
  cookie outlives the browser.
- **Authorisation** — the server is the source of truth: role and ownership
  checks run on every mutating endpoint, admin routes are role-gated, and
  request bodies only ever update known fields.
- **Data** — PostgreSQL with `BIGINT` identity keys, `TIMESTAMPTZ` timestamps,
  and foreign keys with `ON DELETE CASCADE`. Multi-step writes (registration +
  session, reacting + counter update) run in transactions. Posts are
  soft-deleted via `deleted_at`.
- **Schema** — `server/migrations/` is the single source of truth and is
  versioned by `schema_migrations`. Edit an existing migration only before it
  has been shared; afterwards add a new numbered file. The schema already
  includes the tables for groups, events, jobs, lost and found, messaging,
  notifications, follows, media and verification so feature owners can build
  on them without another migration round.
- **Front end** — `src/App.jsx` restores the session on load, then renders
  either `LoginPage` or `DashboardPage`. All HTTP goes through `src/lib/api.js`.
  `createdAt` / `joinedAt` are ISO-8601 UTC strings from Postgres and render
  correctly with the existing `timeAgo` / `joined` helpers.

## API

| Method | Route                          | Purpose                              |
| ------ | ------------------------------ | ------------------------------------ |
| GET    | `/api/health`                  | Liveness + database check            |
| POST   | `/api/auth/register`           | Join with a `@du.ac.bd` email        |
| POST   | `/api/auth/login`              | Sign in                              |
| POST   | `/api/auth/logout`             | Revoke the current session           |
| GET    | `/api/auth/me`                 | Current user                         |
| GET    | `/api/stats`                   | Network counters                     |
| GET    | `/api/experts?q=`              | Legacy verified mentors, searchable  |
| GET    | `/api/posts`                   | Campus feed                          |
| POST   | `/api/posts`                   | Create a post                        |
| POST   | `/api/posts/:id/like`          | Toggle like                          |
| GET    | `/api/posts/:id/comments`      | Replies on a post                    |
| POST   | `/api/posts/:id/comments`      | Reply to a post                      |
| DELETE | `/api/posts/:id`               | Delete your own post (admin: any)    |
| GET    | `/api/requests`                | Legacy incoming/outgoing asks        |
| POST   | `/api/requests`                | Legacy request to a verified mentor  |
| PATCH  | `/api/requests/:id`            | Legacy mentor accepts / declines     |
| GET    | `/api/admin/pending`           | Legacy verification queue (admin)    |
| PATCH  | `/api/admin/users/:id/approve` | Legacy verify account (admin)        |

Errors are always `{ "error": "message" }`. Malformed JSON returns 400,
invalid ids 400, missing resources 404, permission failures 403, conflicts 409,
and rate limits 429 with `Retry-After`.

## Production

```bash
export NODE_ENV=production
export SESSION_SECRET="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")"
export DATABASE_URL="postgres://user:password@host:5432/uniexpert"
npm run build
npm run preview      # Express serves dist/ and the API on :4000
```

The server refuses to start in production without a 32+ character
`SESSION_SECRET`, and it applies any pending migrations on boot. Run
`npm run db:setup` once against the production database to create it. Serve it behind TLS (the app itself does not terminate TLS)
and set `TRUST_PROXY=1` only when a trusted proxy is in front.

## Known limitations

- Rate limiting is in-memory: per process, reset on restart, not shared across
  multiple instances.
- No CSRF token. `SameSite=Lax` plus JSON request bodies is the current
  mitigation; add tokens before exposing sensitive cross-site flows.
- No email delivery, password reset, or email ownership verification beyond the
  `@du.ac.bd` domain check.
- Sessions are revoked on logout and expire by TTL, but there is no "sign out
  everywhere" endpoint.
- No audit log, pagination, or account lockout beyond the IP rate limits.
- No connection-level retry: a database restart drops in-flight requests; the
  pool reconnects on the next request.
- Full-text search is a case-insensitive `includes` over the expert list, not
  Postgres FTS or a search service.
