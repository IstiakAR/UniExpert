import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { hashPassword } from './auth.js'
import { config } from './config.js'

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url))

// pg returns BIGINT/NUMERIC as strings by default to avoid precision loss.
// Our ids are well inside Number.MAX_SAFE_INTEGER, so returning numbers keeps
// the API JSON identical to what the frontend already expects.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value))
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value))
// Return DATE columns as YYYY-MM-DD strings rather than local-midnight Date
// objects, which shift depending on the server timezone.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value)

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: config.databasePoolMax,
})

// Fail fast at boot with a readable message instead of on the first request.
pool.on('error', (error) => {
  console.error('[db] idle client error', error.message)
})

export async function query(text, params = []) {
  return pool.query(text, params)
}

// Runs `fn(client)` inside a transaction, rolling back on any thrown error.
// Every statement in `fn` must use the passed client, not the pool.
export async function transaction(fn) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // The original error is the one worth reporting.
    }
    throw error
  } finally {
    client.release()
  }
}

export async function migrate() {
  // Migrations run on the direct connection; a pooled endpoint can reassign
  // the underlying session and silently release the advisory lock.
  const client = new pg.Client({ connectionString: config.databaseDirectUrl })
  try {
    await client.connect()
  } catch (error) {
    await client.end().catch(() => {})
    throw error
  }

  let locked = false
  try {
    // A single advisory lock means two booting processes cannot migrate at
    // the same time; the second waits, then re-runs the idempotent file.
    await client.query('SELECT pg_advisory_lock(728391)')
    locked = true
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `)

    const applied = new Set(
      (await client.query('SELECT name FROM schema_migrations')).rows.map(
        (row) => row.name,
      ),
    )

    const files = readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith('.sql'))
      .sort()

    for (const file of files) {
      if (applied.has(file)) continue
      const sql = readFileSync(`${MIGRATIONS_DIR}${file}`, 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query(
          'INSERT INTO schema_migrations (name) VALUES ($1)',
          [file],
        )
        await client.query('COMMIT')
        console.log(`[db] applied migration ${file}`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
  } finally {
    if (locked) {
      await client.query('SELECT pg_advisory_unlock(728391)').catch(() => {})
    }
    await client.end()
  }
}

export async function closeDatabase() {
  await pool.end()
}

// Accounts retain the University of Dhaka campus label while accepting any
// email domain for registration.
export function campusFromEmail(email) {
  if (typeof email !== 'string' || email.length > 254) return null

  const at = email.lastIndexOf('@')
  if (at <= 0 || at === email.length - 1) return null
  return 'University of Dhaka'
}

export async function seed() {
  const { rows } = await query('SELECT COUNT(*)::int AS count FROM users')
  if (rows[0].count > 0) return false

  const demo = hashPassword('campus1234')

  return transaction(async (client) => {
    // Re-check inside the transaction so two concurrent first boots cannot
    // both seed the database.
    const again = await client.query('SELECT COUNT(*)::int AS count FROM users')
    if (again.rows[0].count > 0) return false

    const people = [
      ['Dr. Farhana Yasmin', 'farhana.yasmin@demo.du.ac.bd', demo, 'expert', 'University of Dhaka', 'Faculty, Department of Computer Science', 'Machine Learning, Research, Thesis', 'verified'],
      ['Tanvir Hasan', 'tanvir.hasan@demo.du.ac.bd', demo, 'expert', 'University of Dhaka', 'Design lead, campus tech club', 'Design, Figma, Product', 'verified'],
      ['Rifat Chowdhury', 'rifat.chowdhury@demo.du.ac.bd', demo, 'expert', 'University of Dhaka', 'Backend engineer, Dhaka', 'Node.js, Systems, Interviews', 'verified'],
      ['Shahriar Kabir', 'shahriar.kabir@demo.du.ac.bd', demo, 'expert', 'University of Dhaka', 'PhD candidate, Economics', 'Economics, Data Analysis', 'verified'],
      ['Dr. Sabrina Haque', 'sabrina.haque@demo.du.ac.bd', demo, 'expert', 'University of Dhaka', 'Public health researcher, DU', 'Medicine, Research, Admissions', 'verified'],
      ['Imran Hossain', 'imran.hossain@demo.du.ac.bd', demo, 'expert', 'University of Dhaka', 'Founder, student startup', 'Entrepreneurship, Fundraising', 'verified'],
      ['Arif Hossain', 'arif.hossain@demo.du.ac.bd', demo, 'student', 'University of Dhaka', 'CSE junior · study group organizer', null, 'verified'],
      ['Maliha Rahman', 'maliha.rahman@demo.du.ac.bd', demo, 'student', 'University of Dhaka', 'Design + HCI, class of 2027', null, 'verified'],
      ['Sajid Alam', 'sajid.alam@demo.du.ac.bd', demo, 'student', 'University of Dhaka', 'CSE senior, backend curious', null, 'verified'],
      ['Nafis Iqbal', 'nafis.iqbal@demo.du.ac.bd', demo, 'expert', 'University of Dhaka', 'Data scientist, Dhaka', 'Data Science, SQL, Careers', 'pending'],
    ]

    const ids = {}
    for (const person of people) {
      const { rows } = await client.query(
        `INSERT INTO users (name, email, password_hash, role, campus, headline, expertise, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        person,
      )
      ids[person[1]] = rows[0].id
    }

    const posts = [
      ['farhana.yasmin@demo.du.ac.bd', 'Office hours are open this Friday at the CSE department — bring a paper you want to tear apart. First-years very welcome.', 'Research'],
      ['tanvir.hasan@demo.du.ac.bd', 'Portfolio review thread: drop a link and I will give you three concrete fixes, no fluff.', 'Design'],
      ['rifat.chowdhury@demo.du.ac.bd', 'Interviewed 40 new grads this quarter. The thing that separates offers: you can explain a tradeoff you chose.', 'Careers'],
      ['arif.hossain@demo.du.ac.bd', 'Anyone else taking CSE 311 this semester and want to form a study group? Thinking Thursday afternoons at the central library.', 'Study Group'],
      ['shahriar.kabir@demo.du.ac.bd', 'Reminder that the economics seminar series is open to students — the causal inference session is the one to catch.', 'Events'],
      ['imran.hossain@demo.du.ac.bd', 'Internship openings at a Dhaka product studio — reply if you want the application link.', 'Internships'],
      ['rifat.chowdhury@demo.du.ac.bd', 'Hiring: junior backend role at a DU alumni startup. Send your CV and a project you are proud of.', 'Jobs'],
      ['maliha.rahman@demo.du.ac.bd', 'Best quiet spots on campus before finals? The central library is getting packed by 10am.', 'General'],
    ]

    const postIds = []
    for (const [email, body, tag] of posts) {
      const { rows } = await client.query(
        'INSERT INTO posts (author_id, body, tag) VALUES ($1, $2, $3) RETURNING id',
        [ids[email], body, tag],
      )
      postIds.push(rows[0].id)
    }

    const likes = [
      [0, 'maliha.rahman@demo.du.ac.bd'],
      [2, 'sajid.alam@demo.du.ac.bd'],
      [2, 'arif.hossain@demo.du.ac.bd'],
    ]
    for (const [index, email] of likes) {
      await client.query(
        `INSERT INTO post_reactions (post_id, user_id)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [postIds[index], ids[email]],
      )
    }

    // Keep the denormalized counters in step with the seeded rows.
    await client.query(`
      UPDATE posts p SET like_count = (
        SELECT COUNT(*)::int FROM post_reactions r WHERE r.post_id = p.id
      )
    `)

    return true
  })
}
