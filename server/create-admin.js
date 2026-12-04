#!/usr/bin/env node
// Creates an admin account, or promotes an existing user to admin.
//
//   npm run admin:create                                  # interactive
//   npm run admin:create -- --email a@du.ac.bd --name "A" --password '...'
//   npm run admin:create -- --email a@du.ac.bd --yes      # promote existing
//
// The console at /admin is the only place admins can sign in; the member app
// rejects admin accounts. Credentials are scrypt-hashed like every other
// account. Values not passed as flags are prompted for when stdin is a TTY;
// otherwise the script fails instead of hanging.
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { hashPassword } from './auth.js'
import { closeDatabase, migrate, query } from './db.js'

function arg(name) {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  // `--yes` is a bare flag; a following `--flag` is not its value.
  return value === undefined || value.startsWith('--') ? '' : value
}

const interactive = stdin.isTTY
let rl = null

async function ask(question) {
  if (!interactive) {
    throw new Error(`Missing value. Pass it as a flag (non-interactive terminal).`)
  }
  rl ??= createInterface({ input: stdin, output: stdout })
  return (await rl.question(question)).trim()
}

function finish(code) {
  rl?.close()
  return code
}

try {
  await migrate()

  const email = (arg('email') ?? (await ask('Admin email: '))).trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('[admin:create] A valid email is required.')
    process.exit(finish(1))
  }

  const existing = await query('SELECT id, role FROM users WHERE email = $1', [email])

  if (existing.rows[0]) {
    const user = existing.rows[0]
    if (user.role === 'admin') {
      console.log(`[admin:create] ${email} is already an admin (id ${user.id}).`)
    } else {
      const promote =
        process.argv.includes('--yes') ||
        /\by(es)?\b/i.test(
          await ask(`${email} exists as a ${user.role} (id ${user.id}). Promote to admin? [y/N] `),
        )
      if (!promote) {
        console.log('[admin:create] cancelled')
        process.exit(finish(0))
      }
      await query(
        "UPDATE users SET role = 'admin', status = 'verified', updated_at = now() WHERE id = $1",
        [user.id],
      )
      console.log(`[admin:create] promoted ${email} to admin (id ${user.id}).`)
    }
    console.log('[admin:create] Sign in at /admin — member login will reject this account.')
    process.exit(finish(0))
  }

  const name = (arg('name') ?? (await ask('Admin name: '))).slice(0, 80) || 'Administrator'
  // Password is never echoed or logged. Flags are discouraged here because
  // they land in shell history; the prompt is the safe path.
  let password = arg('password')
  if (password === undefined) {
    password = await ask('Password (min 12 characters): ')
  }
  if (typeof password !== 'string' || password.length < 12) {
    console.error('[admin:create] Password must be at least 12 characters.')
    process.exit(finish(1))
  }

  const { rows } = await query(
    `INSERT INTO users
       (name, email, password_hash, role, campus, status, headline)
     VALUES ($1, $2, $3, 'admin', $4, 'verified', $5)
     RETURNING id`,
    [
      name,
      email,
      hashPassword(password),
      'University of Dhaka',
      'Platform administrator',
    ],
  )
  console.log(`[admin:create] created admin ${email} (id ${rows[0].id}).`)
  console.log('[admin:create] Sign in at /admin — member login will reject this account.')
  process.exit(finish(0))
} catch (error) {
  console.error(`[admin:create] ${error.message}`)
  process.exit(finish(1))
} finally {
  await closeDatabase().catch(() => {})
}
