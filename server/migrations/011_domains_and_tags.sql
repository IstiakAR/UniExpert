-- 011_domains_and_tags.sql
-- Organises posts, user follows, and expertise around the 6 UniExpert domains and #tags.

ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS domain TEXT;

CREATE TABLE IF NOT EXISTS tags (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN (
    'academics',
    'career',
    'higher-studies',
    'skills-projects',
    'community',
    'campus-life'
  )),
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'pending')),
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tags_domain ON tags (domain);

CREATE TABLE IF NOT EXISTS post_tags (
  post_id BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  tag_id BIGINT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_post_tags_tag_id ON post_tags (tag_id);

CREATE TABLE IF NOT EXISTS tag_follows (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag_id BIGINT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, tag_id)
);

-- Seed canonical example tags from the UniExpert Feature Plan
INSERT INTO tags (slug, label, domain, status)
VALUES
  ('physics', '#physics', 'academics', 'approved'),
  ('accounting', '#accounting', 'academics', 'approved'),
  ('cse2101', '#cse2101', 'academics', 'approved'),
  ('thesis', '#thesis', 'academics', 'approved'),
  ('notes', '#notes', 'academics', 'approved'),
  ('job', '#job', 'career', 'approved'),
  ('internship', '#internship', 'career', 'approved'),
  ('bcs', '#bcs', 'career', 'approved'),
  ('banking', '#banking', 'career', 'approved'),
  ('cvreview', '#cvreview', 'career', 'approved'),
  ('ielts', '#ielts', 'higher-studies', 'approved'),
  ('gre', '#gre', 'higher-studies', 'approved'),
  ('scholarship', '#scholarship', 'higher-studies', 'approved'),
  ('sop', '#sop', 'higher-studies', 'approved'),
  ('research', '#research', 'higher-studies', 'approved'),
  ('webdev', '#webdev', 'skills-projects', 'approved'),
  ('english', '#english', 'skills-projects', 'approved'),
  ('design', '#design', 'skills-projects', 'approved'),
  ('hackathon', '#hackathon', 'skills-projects', 'approved'),
  ('teamup', '#teamup', 'skills-projects', 'approved'),
  ('volunteer', '#volunteer', 'community', 'approved'),
  ('startup', '#startup', 'community', 'approved'),
  ('ngo', '#ngo', 'community', 'approved'),
  ('hall', '#hall', 'campus-life', 'approved'),
  ('clubs', '#clubs', 'campus-life', 'approved'),
  ('event', '#event', 'campus-life', 'approved'),
  ('buysell', '#buysell', 'campus-life', 'approved')
ON CONFLICT (slug) DO NOTHING;
