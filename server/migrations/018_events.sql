-- 018_events.sql
-- The events and event_attendees tables exist since 001_init.sql; this adds
-- what the Events feature needs on top: an edit timestamp and the indexes its
-- list and RSVP queries use.

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_events_group_id ON events(group_id);
CREATE INDEX IF NOT EXISTS idx_events_organizer_id ON events(organizer_id);
CREATE INDEX IF NOT EXISTS idx_event_attendees_user ON event_attendees(user_id);
