ALTER TABLE users ADD COLUMN mentorship_generated_on DATE;

ALTER TABLE mentorship_days
  ADD COLUMN from_profile BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE mentorship_bookings
  ADD COLUMN request_id BIGINT UNIQUE REFERENCES requests(id) ON DELETE SET NULL;

-- Link legacy upcoming sessions only when both sides have a single match.
WITH matches AS (
  SELECT b.id AS booking_id, r.id AS request_id,
         count(*) OVER (PARTITION BY b.id) AS requests,
         count(*) OVER (PARTITION BY r.id) AS bookings
  FROM mentorship_bookings b
  JOIN mentorship_slots s ON s.id = b.slot_id
  JOIN mentorship_days d ON d.id = s.day_id
  JOIN requests r ON r.student_id = b.mentee_id AND r.expert_id = d.mentor_id
  WHERE r.status = 'accepted' AND s.starts_at >= r.created_at AND s.ends_at > now()
)
UPDATE mentorship_bookings b SET request_id = matches.request_id
FROM matches WHERE b.id = matches.booking_id AND matches.requests = 1 AND matches.bookings = 1;
