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

For a hosted database such as Neon, paste the **pooled** connection string into
`DATABASE_URL` (its host contains `-pooler`). Migrations automatically use the
direct, unpooled endpoint; set `DIRECT_URL` if your provider's pooler uses a
different host shape. `npm run db:setup` only applies migrations on a hosted
database, since it already exists. `npm run db:reset` refuses remote hosts
unless `ALLOW_REMOTE_RESET=1` is set.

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

| Role    | Email                          | Password     | Where to sign in |
| ------- | ------------------------------ | ------------ | ---------------- |
| Student | arif.hossain@demo.du.ac.bd     | campus1234   | `/`              |

Every seeded person uses `@demo.du.ac.bd` with the password `campus1234`.
The reserved domain keeps demo rows from colliding with a real `@du.ac.bd`
sign-in, so they are safe to delete once you have real users.

Demo data is only seeded outside production. The login page no longer fills a
demo account for you; use the form, or the Google button when it is configured.

Admins are **not** part of the member app. Create one with:

```bash
npm run admin:create          # prompts for email, name, password
```

Then sign in at **`http://localhost:5174/admin/`** while developing the console
(`npm run dev:admin`, or `npm run dev:all` for everything), or at
`http://localhost:4000/admin` after `npm run build` + `npm run preview`. The
seed data does not create an admin, so this is the only way in.

## Admin console

A separate, deliberately small app at `/admin` — plain HTML/CSS/JS, not part of
the member bundle.

- **Separate identity** — admins sign in on their own page. The member login
  rejects admin accounts, and the admin cookie is scoped to `Path=/admin`, so
  neither surface can use the other's session.
- **Overview** — user/post/session counts, a 14-day activity spark, role
  breakdown, and the verification queue that needs attention.
- **Users** — search and filter, change role or status. The last admin cannot
  be demoted, and changes are audited.
- **Role requests** — review student/alumni/faculty change requests, open the
  uploaded evidence, approve or reject.
- **Audit log** — every sign-in, privileged action, database read and query,
  with actor, target, IP and timestamp.
- **Database** — table browser and a read-only SQL runner. Sensitive columns
  are hidden, non-whitelisted tables are blocked, only one `SELECT`/`WITH` runs
  at a time, and Postgres enforces `READ ONLY` plus a 5s timeout.

### Security measures

- Admin session tokens are random 256-bit values; the database stores only a
  SHA-256 hash, so a dump cannot be replayed.
- 8-hour sessions, `HttpOnly`, `SameSite=Strict`, `Secure` in production.
- Double-submit CSRF: every mutating console request needs an
  `X-Admin-CSRF` header matching a readable cookie.
- Tighter login limit (8 attempts / 15 min) and a generic error message that
  does not reveal whether an email is an admin.
- Admin responses are `no-store`; the console sends `Content-Security-Policy`
  with no inline script, `X-Frame-Options: DENY`, and `noindex`.
- All rendering in the console escapes values before inserting HTML.

## Demo accounts (legacy)

A few mentor accounts still exist in the API for the old `/api/experts`
endpoints, but they are not part of the app UI.

## Environment

Copy `.env.example` to `.env` if you want local overrides; the server scripts
load it automatically with `--env-file-if-exists` (real environment variables
take precedence).

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `SESSION_SECRET` | dev-only fallback | **Required in production**, 32+ characters. The server refuses to boot without it when `NODE_ENV=production`. Also signs OAuth state cookies and keys admin login rate limits separately. |
| `ADMIN_RATE_LIMIT_MAX` | `8` | Admin console login attempts per IP per 15 minutes. |
| `NODE_ENV` | development | Set to `production` to require `SESSION_SECRET` and mark cookies `Secure`. |
| `PORT` | `4000` | API / production server port. |
| `DATABASE_URL` | `postgres:///uniexpert` | PostgreSQL connection string. For Neon, use the pooled (`-pooler`) URL. Tests create their own throwaway database. |
| `DIRECT_URL` | derived | Optional direct/unpooled connection used only for migrations. Derived automatically for Neon pooler hosts. |
| `DATABASE_POOL_MAX` | `10` | Maximum pooled connections per process. |
| `SEED_DEMO_DATA` | enabled | Set to `0` to skip demo seeding. |
| `SESSION_TTL_DAYS` | `7` | Session and cookie lifetime. |
| `TRUST_PROXY` | off | Set to `1` behind a trusted reverse proxy so `req.ip` is correct. |
| `LOGIN_RATE_LIMIT_MAX` / `_WINDOW_MS` | `20` / `900000` | Login attempts per IP. |
| `REGISTER_RATE_LIMIT_MAX` / `_WINDOW_MS` | `10` / `3600000` | Registrations per IP. |
| `WRITE_RATE_LIMIT_MAX` / `_WINDOW_MS` | `60` / `60000` | Posts and legacy requests per IP. |
| `RATE_LIMIT_DISABLED` | off | Disable limiters for automated tests only. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | empty | Google OAuth client for institutional Gmail sign-in. Empty hides the button. |
| `GOOGLE_REDIRECT_URI` | `http://localhost:5173/api/auth/google/callback` | Development only. A deployed build ignores it and always sends `https://uniexpert.vercel.app/api/auth/google/callback`, hardcoded in `server/config.js`. |
| `APP_ORIGIN` | `http://localhost:5173` | Public member-app URL used to redirect back after sign-in. Ignored in production, where `PRODUCTION_ORIGIN` in `server/config.js` wins. |
| `GOOGLE_ALLOWED_DOMAINS` | `du.ac.bd` | Comma-separated email domains allowed to use Google sign-in. Subdomains match, so `du.ac.bd` covers `cs.du.ac.bd` and `math.du.ac.bd`. |
| `GOOGLE_HOSTED_DOMAIN` | empty | Optional Workspace domain passed to Google's account chooser. |
| `MEDIA_BUCKET` | empty | Bucket that holds uploaded files. Uploads are disabled while the storage variables are unset. |
| `AWS_ENDPOINT_URL_S3` | empty | S3-compatible endpoint from your Neon branch (path-style requests are forced). |
| `AWS_REGION` | `us-east-1` | Bucket region, e.g. `ap-southeast-1`. |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | empty | Neon storage credential with the `storage:read` and `storage:write` scopes. |
| `MEDIA_BUCKET_ACCESS` | `private` | `private` redirects to short-lived signed GET URLs; `public_read` serves public media from plain bucket URLs. |
| `MAX_UPLOAD_BYTES` | `50000000` | Per-file (and per-post total) ceiling in bytes. |
| `MAX_PROFILE_BYTES` | `2000000` | Ceiling for profile and cover photos. |
| `MEDIA_MULTIPART_THRESHOLD_BYTES` | `10485760` | Files above this size use S3 multipart upload. |
| `MEDIA_MULTIPART_CHUNK_BYTES` | `10485760` | Multipart part size (minimum 5 MiB enforced). |
| `MEDIA_UPLOAD_CONCURRENCY` | `3` | Concurrent part uploads (capped at 10). |
| `MEDIA_MAX_PENDING_UPLOADS` | `20` | Unfinished uploads allowed per member. |
| `MEDIA_USER_QUOTA_BYTES` | `262144000` | Total stored bytes allowed per member (250 MiB). |
| `MEDIA_UPLOAD_URL_TTL_SECONDS` / `MEDIA_DOWNLOAD_URL_TTL_SECONDS` | `300` / `300` | Lifetime of presigned upload and download URLs. |
| `UPLOAD_RATE_LIMIT_MAX` / `_WINDOW_MS` | `120` / `60000` | Upload authorization and signing calls per IP. |

### Institutional Gmail sign-in

The "Sign in with institutional Gmail" button is a real Google OpenID Connect
flow, not a shortcut. It is inactive until you supply a Google OAuth client:

1. In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials),
   create an **OAuth client ID → Web application**.
2. Add an **Authorised redirect URI** of
   `http://localhost:5173/api/auth/google/callback` for development (the member
   app on :5173 proxies `/api` to the API), or your deployed origin's
   `/api/auth/google/callback` in production.
3. Put the client ID and secret in `.env` as `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`, and set `GOOGLE_REDIRECT_URI` to that exact URI. The
   default already matches the development setup above. If a deployed app is
   still configured with a localhost redirect, the server logs a warning and
   uses the public origin instead, but fix the variable and the console entry.
4. Configure the OAuth consent screen; an **Internal** user type keeps it to
   your Workspace. On the consent screen, request the `email`, `profile` and
   `openid` scopes — nothing else.

How it behaves:

- Only **verified** Google emails from `GOOGLE_ALLOWED_DOMAINS` are accepted.
  The match is on the domain suffix, so `du.ac.bd` also admits
  `cs.du.ac.bd`, `math.du.ac.bd`, and any other departmental subdomain, while
  lookalikes such as `notdu.ac.bd` or `du.ac.bd.example.com` are refused.
- A first-time Google sign-in creates a **verified student** account, since
  Google has already proven the university address.
- An existing password account is **never auto-linked**. If the email already
  exists you are asked to sign in with the password first, then link Google
  from the profile menu. This prevents someone registering a colleague's
  address and inheriting their Google sign-in.
- `state`, PKCE verifier and nonce travel in a signed, `HttpOnly`,
  `Path=/api/auth/google` cookie; the ID token's signature, issuer, audience,
  expiry and nonce are all verified locally against Google's keys.
- Admin accounts cannot use Google sign-in.

Without credentials the button is disabled with a clear message, and the OAuth
routes answer `503` rather than failing halfway through.

## File storage

Post attachments and profile/cover photos live in **Neon Object Storage** (an
S3-compatible bucket); Postgres keeps only metadata. File bytes never pass
through Express on upload. The flow is:

1. The browser asks `POST /api/uploads` for authorization with the file name,
   type and size. The server authenticates the member, validates the type,
   extension, size, attachment count, pending-upload cap and per-user quota,
   reserves a pending `media_objects` row with a random key
   (`<category>/<uuid>.<ext>`), and returns presigned URL(s).
2. Small files receive one presigned `PUT`. Larger files receive a presigned
   multipart create URL; the browser (Uppy AWS S3) asks `POST /api/uploads/sign`
   for each part, lists uploaded parts to resume, completes, or aborts.
3. The browser uploads directly to the bucket, then calls
   `POST /api/uploads/:id/complete`. The server checks the object with
   `HeadObject` (exists, exact size, content type) before marking the row
   `ready`; a mismatch deletes the object and fails the upload.
4. The composer/profile saves the returned media UUID on the post or user
   (`profile_photo_id` / `cover_photo_id`).
5. `GET /api/media/:id` (and the legacy `/media/:id`) authenticates the viewer,
   checks visibility (post audience, group membership, ownership, profile/cover
   visibility) and redirects with `302` to a short-lived signed URL, or streams
   a not-yet-migrated legacy BYTEA row unchanged.

### Bucket setup

1. In the Neon console, open the branch that backs production and create a
   bucket. Copy the branch's S3 endpoint and region.
2. Create a storage credential with the `storage:read` and `storage:write`
   scopes and note the access key pair.
3. Allow the browser to upload directly with a CORS rule on the bucket that
   permits your app origin, `GET`/`PUT`/`POST`/`DELETE`/`HEAD`, the
   `Content-Type` header (signed on uploads), and exposes `ETag` and
   `Location` (Uppy reads both):

   ```bash
   aws s3api put-bucket-cors --bucket "$MEDIA_BUCKET" \
     --endpoint-url "$AWS_ENDPOINT_URL_S3" \
     --cors-configuration '{"CORSRules":[{"AllowedOrigins":["https://uniexpert.vercel.app","http://localhost:5173"],"AllowedMethods":["GET","PUT","POST","DELETE","HEAD"],"AllowedHeaders":["Content-Type"],"ExposeHeaders":["ETag","Location"],"MaxAgeSeconds":3000}]}'
   ```

   Add your preview domain too if previews should upload. Neon does not enforce
   S3 lifecycle rules, so abandoned multipart uploads are cleaned up by the
   script below rather than a bucket rule.
4. Set `MEDIA_BUCKET`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`,
   `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` locally and in Vercel.
   `/api/config` reports `mediaStorage: "object"` once they are picked up.

### Migrating existing media

Migration is a separate, rerunnable script. It is dry-run by default, verifies
each uploaded object with `HeadObject` (existence and exact byte length) before
switching a row over, logs failures without stopping, and never deletes the
original BYTEA/base64 copy.

```bash
npm run db:migrate                            # adds migration 025 (media storage columns)
npm run media:migrate -- --dry-run            # report what would move
npm run media:migrate -- --apply              # upload, verify, record object keys
npm run media:migrate -- --apply --category=profile --limit=50
```

Re-running is safe: rows that already have an object key are skipped, and an
interrupted profile/cover migration reuses its pending upload. Once you are
satisfied, the cleanup script reclaims space; it is dry-run until `--apply`,
and legacy BYTEA bytes are only cleared when you also pass
`--purge-legacy-bytes` (after re-verifying the object exists with the expected
size):

```bash
npm run media:cleanup                                  # report stale pending, multipart and orphaned media
npm run media:cleanup -- --apply                       # expire stale uploads, abort multipart, delete orphans
npm run media:cleanup -- --apply --purge-legacy-bytes  # also null legacy BYTEA copies
```

## Tests

```bash
npm test             # node:test, isolated throwaway database
npm run test:watch
npm run lint
npm run build
```

The suite never touches the configured database: before importing any server
module it creates a database named `uniexpert_test_<random>` on the local
PostgreSQL server, applies the migrations, and drops it afterwards. Each test
truncates the tables, so it is safe to run repeatedly or in parallel. A remote
`DATABASE_URL` (Neon, for example) is ignored; set `TEST_DATABASE_URL` to run
the suite somewhere else. The role that creates the test database needs
`CREATEDB`; on a stock local PostgreSQL your OS user already has it.

## How the pieces fit

- **Registration** — registration accepts any valid email address. Student,
  faculty, and alumni accounts are verified automatically. The legacy mentor
  role and its admin verification queue remain in the API but no longer appear
  in the app UI.
- **Auth** — passwords are scrypt-hashed. A signed, httpOnly, SameSite=Lax
  cookie carries a session id; the matching row in the `sessions` table is
  checked on every request, so logout truly revokes the session. Sessions
  expire after seven days by default and `Remember Me` controls whether the
  cookie outlives the browser.
- **Authorisation** — the server is the source of truth: role and ownership
  checks run on every mutating endpoint, and request bodies only ever update
  known fields. The member app has no admin routes at all; administration
  lives only in `/admin`.
- **Data** — PostgreSQL with `BIGINT` identity keys, `TIMESTAMPTZ` timestamps,
  and foreign keys with `ON DELETE CASCADE`. Multi-step writes (registration +
  session, reacting + counter update) run in transactions. Posts are
  soft-deleted via `deleted_at`.
- **Media** — `server/storage/` wraps the S3 client and presigning,
  `server/media/` owns upload authorization, completion verification, delivery
  and cleanup, and `src/lib/upload.js` drives Uppy in the browser. Post
  attachments keep the same JSON shape (`{ url, type, name }`); profile and
  cover photos are stored as `profile_photo_id` / `cover_photo_id` references
  and exposed as `profilePhoto` / `coverPhoto` URLs. Legacy rows without an
  object key still serve from BYTEA; see **File storage** above.
- **Schema** — `server/migrations/` is the single source of truth and is
  versioned by `schema_migrations`. Edit an existing migration only before it
  has been shared; afterwards add a new numbered file. The schema already
  includes the tables for groups, events, jobs, lost and found, messaging,
  notifications, follows, media and verification so feature owners can build
  on them without another migration round.
- **Admin front end** — `admin/` holds the console as static files with no
  build step. `npm run build` copies it to `dist/admin`; `npm run dev:admin`
  serves it on `http://localhost:5174/admin/` with an API proxy, and
  `npm run dev:all` starts it alongside the API and member app.
- **Front end** — `src/App.jsx` restores the session on load, then renders
  either `LoginPage` or `DashboardPage`. All HTTP goes through `src/lib/api.js`.
  `createdAt` / `joinedAt` are ISO-8601 UTC strings from Postgres and render
  correctly with the existing `timeAgo` / `joined` helpers.
- **Categories vs groups** — categories are public topics
  (`All Posts`, `Campus Life`, `Internships`, `Jobs`, `Events`, `Opportunities`)
  reached from the header, the sidebar and the "Browse Categories" rail; a post
  carries one tag and tags map to a category. Groups are private communities
  with membership (`groups` / `group_members` tables exist, no routes yet), so
  the Groups page only shows an honest empty state and never invents members.
- **Mentorship** — verified mentors set weekly days, a one-time fixed date, or
  both in **My Profile**, along with hours, session length, and communication
  modes. Saving generates slots for the next four weeks of recurring
  availability and for the fixed date, with a 10-minute break between hourly
  blocks. All schedules use Dhaka time.
  Confirmed sessions keep their times. Vacant slots outside the updated
  availability are withdrawn.
  Participants choose **Request**, pick a slot, and submit their communication
  modes and any discussion notes. The slot is reserved pending mentor approval.
  Pending requests appear in **My requests**. After approval, participants can
  change or withdraw the session in **My sessions** before the slot begins.
  Changes request approval for the new time. Declining or withdrawing releases
  the reserved time.
  **My sessions → Upcoming and active** shows availability windows, booked
  sessions, and accepted requests awaiting a booking. Mentors can create the room
  during the scheduled window. Confirmed participants receive in-app room
  notifications and a reminder 10 minutes before their slot. Signed-in
  participants can join directly from their booking during that slot. The room
  supports chat attachments and calls according to the booked communication
  modes. The host can start alone, reserve space for up to six learners, invite
  people with approved requests, and add time within their availability when
  the extension leaves existing reservations free. The same page shows
  upcoming bookings and session history.
- **Messages** — the `conversations` / `messages` tables exist, but no HTTP
  routes do. The Messages page is a labelled local preview that keeps threads in
  `localStorage` (`uniexpert:preview-messages:<userId>`); nothing is sent to
  another person until a messaging API is added.

Audio and video use WebRTC on HTTPS or localhost. To support networks that
require a relay, set `MENTORSHIP_TURN_URL` to the deployment's TURN URL or
comma-separated URLs and `MENTORSHIP_TURN_SECRET` to its TURN REST shared
secret. The API issues time-limited relay credentials when participants join.
Apply the usual database migration before deploying the serverless API.

## API

| Method | Route                          | Purpose                              |
| ------ | ------------------------------ | ------------------------------------ |
| GET    | `/api/health`                  | Liveness + database check            |
| GET    | `/api/config`                  | Upload limits and storage mode       |
| POST   | `/api/uploads`                 | Authorize an upload, reserve a media row |
| POST   | `/api/uploads/sign`            | Sign a single PUT or multipart call  |
| POST   | `/api/uploads/:id/complete`    | Verify the stored object and mark ready |
| POST   | `/api/uploads/:id/abort`       | Cancel an upload and clean up        |
| DELETE | `/api/uploads/:id`             | Same as abort                        |
| GET    | `/api/media/:id`               | Authorized delivery (302 to storage, or legacy bytes); `/media/:id` is an alias |
| POST   | `/api/auth/register`           | Join with a valid email address      |
| POST   | `/api/auth/login`              | Sign in                              |
| POST   | `/api/auth/logout`             | Revoke the current session           |
| GET    | `/api/auth/me`                 | Current user                         |
| GET    | `/api/stats`                   | Network counters                     |
| GET    | `/api/experts?q=`              | Verified mentors, searchable         |
| GET    | `/api/posts`                   | Campus feed                          |
| POST   | `/api/posts`                   | Create a post                        |
| POST   | `/api/posts/:id/like`          | Toggle like                          |
| GET    | `/api/posts/:id/comments`      | Replies on a post                    |
| POST   | `/api/posts/:id/comments`      | Reply to a post                      |
| DELETE | `/api/posts/:id`               | Delete your own post                 |
| GET    | `/api/requests`                | Your incoming/outgoing mentorship asks |
| POST   | `/api/requests`                | Ask a verified mentor for guidance   |
| PATCH  | `/api/requests/:id`            | Mentor accepts / declines a request  |

### Admin console API (`/admin/api`)

All routes require an admin session; mutating routes also require the CSRF
header. Responses are `no-store`.

| Method | Route                     | Purpose                              |
| ------ | ------------------------- | ------------------------------------ |
| GET    | `/session`                | Current admin or `null`              |
| POST   | `/login`                  | Sign in (admins only)                |
| POST   | `/logout`                 | Revoke the console session           |
| GET    | `/overview`               | Counts, roles, 14-day activity       |
| GET    | `/users`                  | Search/filter, paginated             |
| PATCH  | `/users/:id/role`         | Change role (last-admin guard)       |
| PATCH  | `/users/:id/status`       | Verify / reject / reset              |
| GET    | `/role-requests`          | Pending role changes                 |
| GET    | `/role-requests/:id/evidence` | Download the uploaded document    |
| PATCH  | `/role-requests/:id`      | Approve or reject                    |
| GET    | `/logs`                   | Audit trail, filterable              |
| GET    | `/db/tables`              | Table list with browsable flags      |
| GET    | `/db/tables/:name`        | Paginated rows, sensitive columns hidden |
| POST   | `/db/query`               | Read-only `SELECT`/`WITH` runner     |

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
`npm run db:setup` once against the production database to create or migrate it
(hosted databases such as Neon are migrated only). Serve it behind TLS (the app
itself does not terminate TLS) and set `TRUST_PROXY=1` only when a trusted proxy
is in front.

## Deploy to Vercel with Neon

Everything runs on Vercel: the Vite build is static, and `api/index.js` exports
the same Express app as a serverless function. Neon provides Postgres.

1. **Create the Neon database** and copy both connection strings. Use the
   pooled one (host contains `-pooler`) for `DATABASE_URL`; migrations use the
   direct host, which is derived automatically, or set `DIRECT_URL`.
2. **Run migrations from your machine**, not from the function. Cold starts must
   stay side-effect free:

   ```bash
   DATABASE_URL="postgres://...-pooler...neon.tech/neondb?sslmode=require" \
     npm run db:migrate
   ```

   Create the first admin afterwards with `npm run admin:create`.
3. **Set env vars in Vercel** (Production and Preview):

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Neon pooled connection string |
   | `DIRECT_URL` | Neon direct string (optional; derived otherwise) |
   | `SESSION_SECRET` | 32+ random characters |
   | `APP_ORIGIN` | `https://your-app.vercel.app` (optional; defaults to the project's production domain) |
   | `GOOGLE_REDIRECT_URI` | `https://your-app.vercel.app/api/auth/google/callback` |
   | `TRUST_PROXY` | `1` |
   | `DATABASE_POOL_MAX` | `2` |
   | `SEED_DEMO_DATA` | `0` |
   | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | only if using Gmail sign-in |
   | `MEDIA_BUCKET` | Neon Object Storage bucket name |
   | `AWS_ENDPOINT_URL_S3` | Branch storage endpoint (`https://<branch>.storage.<...>.aws.neon.tech`) |
   | `AWS_REGION` | Branch region, e.g. `ap-southeast-1` |
   | `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | Neon storage credential (`storage:read` + `storage:write`) |
   | `MAX_UPLOAD_BYTES` / `MAX_PROFILE_BYTES` | Optional overrides for the upload ceilings |

4. **Deploy.** `vercel.json` builds `npm run build`, serves `dist/`, and routes
   `/api/*` to `api/index.js`. Add the production redirect URI above to the
   Google OAuth client.

Notes that matter on a serverless host:

- **Media bytes never pass through the function.** The browser uploads directly
  to Neon Object Storage using presigned URLs; Express only signs URLs, writes
  `media_objects` metadata and redirects `GET /api/media/:id` to storage. This
  avoids Vercel's ~4.5 MB request-body limit for uploads. Vercel's filesystem is
  read-only and temporary, so nothing is written to disk.
- **Delivery is authorized, not public.** `GET /api/media/:id` requires a
  signed-in viewer and only redirects when the viewer can see the post/profile
  that owns the media; signed URLs expire after `MEDIA_DOWNLOAD_URL_TTL_SECONDS`.
  (Legacy BYTEA rows still stream through Express until migrated.)
- **Rate limits use Postgres** automatically on Vercel (`RATE_LIMIT_STORE`),
  since an in-memory Map resets on every cold start and instance.
- **Migrations do not run in the function.** Use `npm run db:migrate` before
  deploying schema changes.
- Function duration is 30s and memory 1 GB (set in `vercel.json`). A cold Neon
  connection can take a second; that is normal.

## Known limitations

- Rate limiting is in-memory by default: per process, reset on restart, not
  shared across instances. Set `RATE_LIMIT_STORE=postgres` (automatic on Vercel)
  to share the windows through the database.
- No CSRF token. `SameSite=Lax` plus JSON request bodies is the current
  mitigation; add tokens before exposing sensitive cross-site flows.
- No email delivery, password reset, or email ownership verification.
- Sessions are revoked on logout and expire by TTL, but there is no "sign out
  everywhere" endpoint.
- No account lockout beyond the IP rate limits; the audit log records failures
  but does not disable an account automatically.
- Audit logs are append-only by convention, not by database rule. A determined
  database owner could still modify them.
- The console has no two-factor authentication yet.
- No connection-level retry: a database restart drops in-flight requests; the
  pool reconnects on the next request.
- Full-text search is a case-insensitive `includes` over the expert list, not
  Postgres FTS or a search service.
- Messaging is a browser-local preview. There is no message API, delivery,
  read state, or unread count, and clearing site data erases the threads.
- Object storage is a single region with no CDN in front of it, and Neon may
  return `503 SlowDown` under burst load; the upload client retries transient
  failures, but very large video libraries would benefit from a CDN later.
- Neon Object Storage does not enforce S3 lifecycle rules, so abandoned
  multipart uploads are only cleaned up when `npm run media:cleanup -- --apply`
  runs (schedule it, e.g. as a cron job, in production).
- Media delivery requires a signed-in member (`401` for anonymous requests);
  public post links shared outside the app will not render their attachments.
- Role-request evidence and other `POST`-body documents are still stored as
  base64/BYTEA; only post attachments and profile/cover photos use object
  storage.
- The free Neon project includes 5 GB of object storage; per-user quota defaults
  to 250 MiB (`MEDIA_USER_QUOTA_BYTES`) and the total should be monitored.

---

## Recent Updates

### 1. Email OTP & Forgot Password (Nodemailer + Gmail SMTP)
- **Database Migration:** Added `server/migrations/010_otp_codes.sql` (`otp_codes` table for 6-digit hashed OTPs with 10-minute TTL, 60-second resend cooldown, and 5-attempt limit).
- **SMTP Mailer:** Added `server/mailer.js` using `nodemailer` with Gmail App Password (`SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` in `.env`, with console fallback when unset).
- **API Routes (`server/otp.js`):**
  - `POST /api/auth/otp/send` — sends a 6-digit registration verification code.
  - `POST /api/auth/otp/verify` — verifies the 6-digit code.
  - `POST /api/auth/forgot-password` — sends a 6-digit password reset code.
  - `POST /api/auth/reset-password` — verifies code, updates password, and revokes all existing user sessions.
- **UI (`src/pages/LoginPage.jsx`):** Added inline Email OTP verification during registration (with 60s resend countdown) and a full Forgot Password reset flow.
- **Tests:** Added `test/otp.test.js` covering OTP issuance, 60s cooldown, verification, password reset, and session revocation.

### 2. Docker & Windows Dev Ergonomics
- Added `docker-compose.yml` (PostgreSQL 17 + pgAdmin 4), `Dockerfile`, and `.dockerignore`.
- Updated `server/dev.mjs` for Windows Node.js v22 compatibility (`shell: true`) and automatic local portable PostgreSQL startup when installed.

### 3. Dynamic 3D & Hover UI Enhancements
- **3D Login Showcase (`src/components/CampusIllustration.jsx` & `src/pages/LoginPage.css`):** Interactive mouse-tracking 3D stage with dual orbiting holographic rings, volumetric pedestal, levitating graduation cap, floating 3D campus badges, and 3D tilt on the glass login card.
- **Floating Dock (`src/components/dashboard/FloatingDock.jsx`):** Glassmorphic quick-navigation dock at the bottom of the dashboard with slow, smooth hover lift and tooltips.
- **Card & Hover Polish (`src/pages/DashboardPage.css`):** Added smooth slow hover elevation and refined rounded card styling across feed posts, sidebar cards, groups, mentors, and all profile cards.

### 4. 6 Domains & `#Tag` System (Feature Plan Phases 1–2)
- **Database Migration:** Added `server/migrations/011_domains_and_tags.sql` (`tags`, `post_tags`, `tag_follows`, and `posts.domain`), seeded with canonical tags across all 6 domains (`Academics`, `Career`, `Higher Studies`, `Skills & Projects`, `Community`, `Campus Life`).
- **Backend API (`server/tags.js`):**
  - `GET /api/domains` — returns the 6 domains with tag counts.
  - `GET /api/tags?domain=...&q=...` — `#` autocomplete search.
  - `POST /api/tags` — creates new tags under a domain.
  - `GET /api/tags/:slug` & `POST /api/tags/:slug/follow` — Tag Page data (posts, follower count, verified experts) and follow/unfollow toggle.
- **UI (`src/components/dashboard/Composer.jsx`, `FeedView.jsx`, `PostCard.jsx`, `TagView.jsx`, `RightSidebar.jsx`):**
  - Top Bar updated to the 6 domains, domain pages include clickable tag filter chips and `Hot / New / Top` sorting, Composer supports domain selection and `#` tag autocomplete (1–5 tags), and clicking any `#tag` opens its Tag Page.
- **Tests:** Added `test/tags.test.js` (2/2 passing).

### 5. Help System: Ask, My Questions & Help Inbox (Feature Plan Phase 3)
- **Database Migration:** Added `server/migrations/012_help_system.sql` (`help_questions`, `help_question_tags`, `help_answers`, `help_skips`, `user_expertise_tags`).
- **Backend API (`server/help.js`):**
  - `GET /api/help/similar` — surfaces similar answered/solved questions before asking.
  - `POST /api/help/questions` & `GET /api/help/questions/mine` — ask tagged questions (all matching experts or a specific expert) and track `Open → Answered → Solved`.
  - `GET /api/help/inbox` — routes matching open questions to verified alumni/experts.
  - `POST /api/help/questions/:id/answers`, `/skip`, and `/accept` — answer (with optional mentorship offer), skip from inbox, and accept one answer to mark `Solved`.
- **UI (`src/components/dashboard/HelpView.jsx`, `FloatingDock.jsx`, `shared.js`):** Added the **Help** view (`Ask`, `My Questions`, `Help Inbox`) to the sidebar and Floating Dock.
- **Tests:** Added `test/help.test.js` (passing).

### 6. Security, Community & Admin Governance (Feature Plan Phases 4–5)
- **Database Migration:** Added `server/migrations/013_lockout_reports_notifications.sql` (`users.failed_login_attempts`, `users.locked_until`, and `reports` table).
- **15-Minute Login Lockout (`server/app.js`):** Automatically locks an account for 15 minutes after 5 consecutive failed login attempts and resets counters on successful login.
- **Live Notifications & Content Reporting (`server/notifications.js`, `Header.jsx`, `PostCard.jsx`):**
  - `GET /api/notifications` & `POST /api/notifications/read` power the Header bell popover with unread count badge and automatic alerts for verification status updates, per-tag expertise decisions, Help Inbox answers, and solved questions.
  - `POST /api/reports` lets members flag inappropriate posts from any post card.
- **Home Feed Mode (`FeedView.jsx` & `DashboardPage.jsx`):** Added **For You / All University** toggle on the Home feed.
- **Admin Console (`server/admin-routes.js` & `admin/app.js`):**
  - **Tag Management tab:** Approve pending tags, merge duplicate tags into a canonical tag (re-linking posts, help questions, follows, and expertise), or delete unused tags.
  - **Reports & Moderation tab:** Review flagged posts/questions and either remove offending content & resolve or dismiss.
  - **Verification & Expertise:** `PATCH /admin/api/users/:id/status` supports a `reason` and notifies the member; added `/admin/api/expertise-tags` for per-tag expertise verification.
- **Tests:** Added `test/phase45.test.js` (2/2 passing; total new suites: 7/7 passing, 0 failures).

### 7. Object Storage Uploads (Neon Object Storage / S3)
- **Database Migration:** Added `server/migrations/025_media_object_storage.sql` — extends `media_objects` with `user_id`, `object_key`, `original_name`, `category`, `status`, multipart upload id, timestamps and constraints; adds `users.profile_photo_id` / `cover_photo_id`. Existing `data` rows are untouched (nullable) for non-destructive migration.
- **Direct Browser Uploads:** `POST /api/uploads` validates metadata (type, extension, size, attachment count, pending cap, per-user quota), reserves a pending row with a random key and returns presigned single-PUT or multipart URLs; `POST /api/uploads/sign` signs Uppy's multipart create/part/list/complete/abort calls; `POST /api/uploads/:id/complete` verifies with `HeadObject` (existence, size, type) before marking ready. File bytes never pass through Express.
- **Delivery (`GET /api/media/:id` and `/media/:id`):** Authenticates the viewer, checks post/group/ownership visibility and redirects to a short-lived signed URL (or streams legacy BYTEA rows unchanged). Legacy base64 profile photos are never returned to clients.
- **Uppy Client (`src/lib/upload.js`):** Single-PUT above/below threshold, multipart with 10 MiB chunks, 3 concurrent parts, retries, progress, cancel and cleanup of reserved uploads on failure; wired into `Composer.jsx` and `ProfileView.jsx`.
- **Scripts:** `npm run media:migrate` (dry-run by default, `--apply` to upload/verify/record, idempotent, preserves originals) and `npm run media:cleanup` (stale pending/multipart/orphan cleanup; `--purge-legacy-bytes --apply` explicitly reclaims BYTEA).
- **Tests:** Added `test/media-storage.test.js` with 25 tests using a stubbed S3 client (upload authorization/validation/quota, single/multipart lifecycle, ownership, delivery rules, legacy compatibility, profile/cover migration, cleanup helpers). Full suite: 113/113 passing.
