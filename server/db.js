import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { hashPassword } from './auth.js'
import { config } from './config.js'

if (config.isTest && !process.env.DB_PATH) {
  throw new Error(
    'Refusing to open the development database in tests. Set DB_PATH to a temporary file.',
  )
}

if (config.databasePath !== ':memory:') {
  mkdirSync(dirname(config.databasePath), { recursive: true })
}

export const db = new DatabaseSync(config.databasePath)

db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')
db.exec('PRAGMA busy_timeout = 5000;')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT    NOT NULL,
    email         TEXT    NOT NULL UNIQUE,
    password_hash TEXT    NOT NULL,
    role          TEXT    NOT NULL DEFAULT 'student',
    campus        TEXT    NOT NULL,
    headline      TEXT,
    expertise     TEXT,
    status        TEXT    NOT NULL DEFAULT 'pending',
    created_at    TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id         TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS posts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body       TEXT    NOT NULL,
    tag        TEXT,
    created_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS post_likes (
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (post_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS post_comments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body       TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS requests (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expert_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message    TEXT    NOT NULL,
    status     TEXT    NOT NULL DEFAULT 'pending',
    created_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
  CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
  CREATE INDEX IF NOT EXISTS idx_post_likes_user ON post_likes(user_id);
  CREATE INDEX IF NOT EXISTS idx_post_comments_post ON post_comments(post_id);
  CREATE INDEX IF NOT EXISTS idx_requests_student ON requests(student_id, status);
  CREATE INDEX IF NOT EXISTS idx_requests_expert ON requests(expert_id, status);
`)

// Add profile fields to databases created by earlier app versions.
const userColumns = new Set(
  db.prepare('PRAGMA table_info(users)').all().map((column) => column.name),
)
for (const [name, type] of [
  ['about', 'TEXT'],
  ['department', 'TEXT'],
  ['study_year', 'TEXT'],
  ['location', 'TEXT'],
  ['interests', "TEXT NOT NULL DEFAULT '[]'"],
]) {
  if (!userColumns.has(name)) {
    db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`)
  }
}

// Runs synchronous database work in a transaction and rolls back on failure.
export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // The original error is the one worth reporting.
    }
    throw error
  }
}

export function closeDatabase() {
  db.close()
}

// UniExpert is only for the University of Dhaka community: no other campus
// domain can register, so the network stays local by construction.
export function campusFromEmail(email) {
  if (typeof email !== 'string' || email.length > 254) return null

  const domain = email.split('@')[1]?.toLowerCase().trim()
  return domain === 'du.ac.bd' ? 'University of Dhaka' : null
}

export function seed() {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM users').get()
  if (count > 0) return false

  const demo = hashPassword('campus1234')
  const admin = hashPassword('admin1234')

  return transaction(() => {
    // Re-check inside the transaction so two concurrent first boots cannot
    // both seed the database.
    const again = db.prepare('SELECT COUNT(*) AS count FROM users').get()
    if (again.count > 0) return false

    const insertUser = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, campus, headline, expertise, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertPost = db.prepare(
      'INSERT INTO posts (author_id, body, tag) VALUES (?, ?, ?)',
    )
    const insertLike = db.prepare(
      'INSERT INTO post_likes (post_id, user_id) VALUES (?, ?)',
    )
    const insertRequest = db.prepare(
      'INSERT INTO requests (student_id, expert_id, message) VALUES (?, ?, ?)',
    )

    const people = [
      ['Dr. Naila Rahman', 'naila@du.ac.bd', demo, 'expert', 'University of Dhaka', 'Faculty, Department of Computer Science', 'Machine Learning, Research, Thesis', 'verified'],
      ['Marcus Reid', 'marcus@du.ac.bd', demo, 'expert', 'University of Dhaka', 'Design lead, campus tech club', 'Design, Figma, Product', 'verified'],
      ['Priya Nair', 'priya@du.ac.bd', demo, 'expert', 'University of Dhaka', 'Backend engineer, Dhaka', 'Node.js, Systems, Interviews', 'verified'],
      ['Tom Whitfield', 'tom@du.ac.bd', demo, 'expert', 'University of Dhaka', 'PhD candidate, Economics', 'Economics, Data Analysis', 'verified'],
      ['Sara Ortiz', 'sara@du.ac.bd', demo, 'expert', 'University of Dhaka', 'Public health researcher, DU', 'Medicine, Research, Admissions', 'verified'],
      ['Jonas Berg', 'jonas@du.ac.bd', demo, 'expert', 'University of Dhaka', 'Founder, student startup', 'Entrepreneurship, Fundraising', 'verified'],
      ['Alex Rivera', 'alex@du.ac.bd', demo, 'student', 'University of Dhaka', 'CSE junior · study group organizer', null, 'verified'],
      ['Maya Chen', 'maya@du.ac.bd', demo, 'student', 'University of Dhaka', 'Design + HCI, class of 2027', null, 'verified'],
      ['Dan Osei', 'dan@du.ac.bd', demo, 'student', 'University of Dhaka', 'CSE senior, backend curious', null, 'verified'],
      ['Campus Admin', 'admin@du.ac.bd', admin, 'admin', 'University of Dhaka', 'Platform verification team', null, 'verified'],
      ['Ife Adeyemi', 'ife@du.ac.bd', demo, 'expert', 'University of Dhaka', 'Data scientist, Dhaka', 'Data Science, SQL, Careers', 'pending'],
    ]

    const ids = {}
    for (const person of people) {
      const { lastInsertRowid } = insertUser.run(...person)
      ids[person[1]] = Number(lastInsertRowid)
    }

    const postIds = [
      insertPost.run(
        ids['naila@du.ac.bd'],
        'Office hours are open this Friday at the CSE department — bring a paper you want to tear apart. First-years very welcome.',
        'Research',
      ).lastInsertRowid,
      insertPost.run(
        ids['marcus@du.ac.bd'],
        'Portfolio review thread: drop a link and I will give you three concrete fixes, no fluff.',
        'Design',
      ).lastInsertRowid,
      insertPost.run(
        ids['priya@du.ac.bd'],
        'Interviewed 40 new grads this quarter. The thing that separates offers: you can explain a tradeoff you chose.',
        'Careers',
      ).lastInsertRowid,
      insertPost.run(
        ids['alex@du.ac.bd'],
        'Anyone else taking CSE 311 this semester and want to form a study group? Thinking Thursday afternoons at the central library.',
        'Study Group',
      ).lastInsertRowid,
      insertPost.run(
        ids['tom@du.ac.bd'],
        'Reminder that the economics seminar series is open to students — the causal inference session is the one to catch.',
        'Events',
      ).lastInsertRowid,
      insertPost.run(
        ids['jonas@du.ac.bd'],
        'Internship openings at a Dhaka product studio — reply if you want the application link.',
        'Internships',
      ).lastInsertRowid,
      insertPost.run(
        ids['priya@du.ac.bd'],
        'Hiring: junior backend role at a DU alumni startup. Send your CV and a project you are proud of.',
        'Jobs',
      ).lastInsertRowid,
      insertPost.run(
        ids['maya@du.ac.bd'],
        'Best quiet spots on campus before finals? The central library is getting packed by 10am.',
        'General',
      ).lastInsertRowid,
    ].map(Number)

    insertLike.run(postIds[0], ids['maya@du.ac.bd'])
    insertLike.run(postIds[2], ids['dan@du.ac.bd'])
    insertLike.run(postIds[2], ids['alex@du.ac.bd'])

    insertRequest.run(
      ids['maya@du.ac.bd'],
      ids['naila@du.ac.bd'],
      'Hi Dr. Rahman — I am working on an HCI thesis about model explanations and would love 20 minutes of your perspective.',
    )

    return true
  })
}
