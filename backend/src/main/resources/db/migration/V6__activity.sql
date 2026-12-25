CREATE TABLE activity_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  category varchar(24) NOT NULL,
  action varchar(80) NOT NULL,
  detail varchar(200) NOT NULL,
  client varchar(64) NOT NULL
);
CREATE INDEX activity_time ON activity_events(owner_id,created_at DESC,id DESC);
CREATE INDEX activity_category ON activity_events(owner_id,category,created_at DESC,id DESC);
