CREATE TABLE IF NOT EXISTS visitors (
  visitor_id TEXT PRIMARY KEY NOT NULL,
  first_visit TEXT NOT NULL,
  last_visit TEXT NOT NULL,
  visit_count INTEGER NOT NULL CHECK (visit_count >= 1)
);
