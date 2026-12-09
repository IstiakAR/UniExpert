import { pool } from './db.js'
import { listPostsByAuthor } from './posts/queries.js'
import { asString, parseId } from './validation.js'

export const PEOPLE_ROLES = ['student', 'faculty', 'alumni']
const PUBLIC_PROFILE_ROLES = [...PEOPLE_ROLES, 'expert']

const PROFILE_RECORDS = [
  ['previousWork', ['organization', 'position', 'duration', 'workLocation']],
  ['experienceHistory', ['organization', 'position', 'duration', 'details']],
  ['previousPositions', ['institution', 'designation', 'duration']],
  ['degrees', ['degree', 'institution', 'department', 'graduationYear', 'thesis']],
  ['educationHistory', ['institution', 'degree', 'group', 'passingYear']],
]

const recordSearchText = PROFILE_RECORDS.map(([key, fields]) => {
  const values = fields.map((field) => `profile_item.value->>'${field}'`)
  return `COALESCE((
    SELECT string_agg(concat_ws(' ', ${values.join(', ')}), ' ')
    FROM jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(u.profile_data->'${key}') = 'array'
          THEN u.profile_data->'${key}'
        ELSE '[]'::jsonb
      END
    ) AS profile_item(value)
  ), '')`
})

const SEARCH_DOCUMENT = `concat_ws(
  ' ',
  u.name,
  u.department,
  u.campus,
  u.headline,
  u.about,
  u.profile_data->>'degreeProgram',
  u.profile_data->>'currentUniversity',
  u.profile_data->>'facultyDepartment',
  u.profile_data->>'designation',
  u.profile_data->>'currentDesignation',
  u.profile_data->>'currentOrganization',
  u.profile_data->>'industry',
  u.profile_data->>'workLocation',
  u.profile_data->>'previousUniversity',
  ${recordSearchText.join(',\n  ')}
)`

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&')
}

export function registerPeopleRoutes(app, { route, requireAuth, publicUser }) {
  app.get('/api/people', requireAuth, route(async (req, res) => {
    const q = asString(req.query.q).trim().slice(0, 100)
    const terms = q
      ? q.split(/\s+/).filter(Boolean).slice(0, 8).map(escapeLike)
      : []
    const requestedRole = asString(req.query.role).trim()
    if (
      requestedRole &&
      requestedRole !== 'all' &&
      !PEOPLE_ROLES.includes(requestedRole)
    ) {
      return res.status(400).json({ error: 'Choose a valid people category.' })
    }

    const role = requestedRole && requestedRole !== 'all' ? requestedRole : null
    const { rows } = await pool.query(
      `SELECT u.*
       FROM users u
       WHERE u.status = 'verified'
         AND u.role = ANY($1::text[])
         AND u.id <> $2
         AND ($3::text IS NULL OR u.role = $3)
         AND NOT EXISTS (
           SELECT 1
           FROM unnest($4::text[]) AS search_term(value)
           WHERE ${SEARCH_DOCUMENT} NOT ILIKE '%' || search_term.value || '%'
         )
       ORDER BY u.name, u.id
       LIMIT 50`,
      [PEOPLE_ROLES, req.user.id, role, terms],
    )

    res.json({ people: rows.map(publicUser) })
  }))

  app.get('/api/people/:id', requireAuth, route(async (req, res) => {
    const personId = parseId(req.params.id)
    if (!personId) {
      return res.status(400).json({ error: 'That person id is invalid.' })
    }

    const { rows } = await pool.query(
      `SELECT *
       FROM users
       WHERE id = $1 AND status = 'verified' AND role = ANY($2::text[])`,
      [personId, PUBLIC_PROFILE_ROLES],
    )
    if (!rows[0] || Number(rows[0].id) === Number(req.user.id)) {
      return res.status(404).json({ error: 'That person could not be found.' })
    }

    res.json({
      person: publicUser(rows[0]),
      posts: await listPostsByAuthor(personId, req.user.id),
    })
  }))
}
