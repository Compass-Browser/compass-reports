-- Feedback and crash reports, private until published (admin.ts). No IP
-- address, no install or user identifier: only what schema/v1.json allows.
CREATE TABLE reports (
  id TEXT PRIMARY KEY,               -- random, 32 hex
  type TEXT NOT NULL,                -- 'feedback' | 'crash'
  kind TEXT NOT NULL,                -- feedback: 'bug' | 'idea'; crash: the process
  status TEXT NOT NULL DEFAULT 'new',-- 'new' | 'dismissed' | 'published'
  created_at INTEGER NOT NULL,       -- Unix seconds
  platform TEXT NOT NULL,
  os TEXT NOT NULL,
  version TEXT NOT NULL,
  channel TEXT NOT NULL,
  language TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',     -- feedback text, or the crash's note
  contact TEXT,                      -- only if the user typed one
  system TEXT,                       -- JSON, only if the user added it
  file_key TEXT,                     -- R2 key of the screenshot or dump
  file_type TEXT,
  file_size INTEGER,
  issue_url TEXT,                    -- once published
  public_token TEXT                  -- a published screenshot's link (/a/<token>)
);
CREATE INDEX reports_list ON reports (type, status, created_at DESC);
CREATE INDEX reports_age ON reports (created_at);

-- Proof-of-work challenges already used (pow.ts); emptied daily.
CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  used_at INTEGER NOT NULL
);
