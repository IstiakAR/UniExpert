ALTER TABLE requests DROP CONSTRAINT requests_status_check;

ALTER TABLE requests ADD CONSTRAINT requests_status_check
  CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn', 'expired'));
