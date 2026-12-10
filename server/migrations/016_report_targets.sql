-- 016_report_targets.sql
-- Allows reporting comments, users, and groups in addition to posts and help questions.

ALTER TABLE reports
  DROP CONSTRAINT IF EXISTS reports_target_type_check;

ALTER TABLE reports
  ADD CONSTRAINT reports_target_type_check
  CHECK (target_type IN ('post', 'question', 'comment', 'user', 'group'));
