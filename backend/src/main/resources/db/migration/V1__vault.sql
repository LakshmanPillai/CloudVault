CREATE TABLE accounts (
 id uuid PRIMARY KEY, full_name varchar(80) NOT NULL, email varchar(254) NOT NULL UNIQUE,
 password_hash varchar(100) NOT NULL, quota bigint NOT NULL CHECK(quota>0),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);
CREATE TABLE sessions (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 token_hash varchar(64) UNIQUE NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_owner ON sessions(owner_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TABLE items (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 parent_id uuid, name varchar(200) NOT NULL, original_name varchar(200),
 folder boolean NOT NULL, starred boolean NOT NULL DEFAULT false, object_key varchar(120) UNIQUE,
 mime varchar(100), bytes bigint NOT NULL CHECK(bytes>=0),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, accessed_at timestamptz NOT NULL,
 deleted_at timestamptz, trash_root uuid,
 UNIQUE(owner_id,id),
 FOREIGN KEY(owner_id,parent_id) REFERENCES items(owner_id,id) DEFERRABLE INITIALLY DEFERRED,
 CHECK (id <> parent_id),
 CHECK ((deleted_at IS NULL) = (trash_root IS NULL)),
 CHECK ((folder AND object_key IS NULL AND bytes=0) OR
        (NOT folder AND object_key IS NOT NULL AND mime IS NOT NULL AND original_name IS NOT NULL))
);
CREATE UNIQUE INDEX sibling_names ON items(owner_id,parent_id,lower(name)) NULLS NOT DISTINCT WHERE deleted_at IS NULL;
CREATE INDEX item_recent ON items(owner_id,accessed_at DESC);
CREATE INDEX item_trash ON items(owner_id,trash_root);
CREATE TABLE links (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, file_id uuid NOT NULL, token_hash varchar(64) UNIQUE NOT NULL,
 created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz,
 FOREIGN KEY(owner_id,file_id) REFERENCES items(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX link_file ON links(owner_id,file_id);
CREATE TABLE pending_deletes (object_key varchar(120) PRIMARY KEY, bytes bigint NOT NULL);
-- A single, lockable row serializes quota checks across application instances.
CREATE TABLE capacity_guard (id integer PRIMARY KEY);
INSERT INTO capacity_guard VALUES (1);
