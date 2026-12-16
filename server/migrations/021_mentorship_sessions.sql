CREATE TABLE mentorship_days (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mentor_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_date DATE NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 60),
  modes TEXT[] NOT NULL CHECK (cardinality(modes) BETWEEN 1 AND 3 AND modes <@ ARRAY['video', 'audio', 'text']),
  room_created_at TIMESTAMPTZ,
  UNIQUE (mentor_id, session_date)
);

CREATE TABLE mentorship_slots (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day_id BIGINT NOT NULL REFERENCES mentorship_days(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
  UNIQUE (day_id, starts_at)
);

CREATE TABLE mentorship_bookings (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slot_id BIGINT NOT NULL UNIQUE REFERENCES mentorship_slots(id) ON DELETE CASCADE,
  mentee_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description TEXT NOT NULL CHECK (char_length(description) <= 500),
  modes TEXT[] NOT NULL CHECK (cardinality(modes) BETWEEN 1 AND 3 AND modes <@ ARRAY['video', 'audio', 'text'])
);

CREATE INDEX mentorship_bookings_mentee ON mentorship_bookings (mentee_id);

CREATE TABLE mentorship_room_members (
  booking_id BIGINT NOT NULL REFERENCES mentorship_bookings(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT,
  connection_id UUID NOT NULL,
  media_id UUID,
  PRIMARY KEY (booking_id, user_id)
);

CREATE TABLE mentorship_room_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id BIGINT NOT NULL REFERENCES mentorship_bookings(id) ON DELETE CASCADE,
  sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX mentorship_room_messages_booking
  ON mentorship_room_messages (booking_id, id DESC);

CREATE TABLE mentorship_room_signals (
  booking_id BIGINT NOT NULL REFERENCES mentorship_bookings(id) ON DELETE CASCADE,
  sender_media_id UUID NOT NULL,
  recipient_media_id UUID NOT NULL,
  sdp TEXT NOT NULL,
  PRIMARY KEY (booking_id, sender_media_id, recipient_media_id)
);

ALTER TABLE notifications
  ADD COLUMN mentorship_booking_id BIGINT REFERENCES mentorship_bookings(id) ON DELETE CASCADE;

CREATE INDEX notifications_mentorship_booking
  ON notifications (mentorship_booking_id) WHERE mentorship_booking_id IS NOT NULL;
