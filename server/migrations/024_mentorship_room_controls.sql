ALTER TABLE mentorship_bookings
  ADD COLUMN room_ends_at TIMESTAMPTZ,
  ADD COLUMN room_capacity INTEGER NOT NULL DEFAULT 1 CHECK (room_capacity BETWEEN 1 AND 6);

CREATE TABLE mentorship_room_guests (
  booking_id BIGINT NOT NULL REFERENCES mentorship_bookings(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id BIGINT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  invited_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (booking_id, user_id)
);

CREATE INDEX mentorship_room_guests_user ON mentorship_room_guests (user_id, booking_id);

ALTER TABLE mentorship_room_members
  ADD COLUMN seen_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp();

ALTER TABLE mentorship_room_messages
  DROP CONSTRAINT mentorship_room_messages_body_check,
  ADD COLUMN attachment_name TEXT,
  ADD COLUMN attachment_type TEXT,
  ADD COLUMN attachment_data BYTEA,
  ADD CONSTRAINT mentorship_room_messages_content CHECK (
    char_length(body) <= 2000 AND
    (
      (char_length(body) > 0 AND attachment_data IS NULL AND attachment_name IS NULL AND attachment_type IS NULL)
      OR (attachment_data IS NOT NULL AND octet_length(attachment_data) BETWEEN 1 AND 3145728
          AND attachment_name IS NOT NULL AND attachment_type IS NOT NULL)
    )
  );
