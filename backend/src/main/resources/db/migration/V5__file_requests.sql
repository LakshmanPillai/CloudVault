CREATE TABLE file_requests (
 id uuid PRIMARY KEY,owner_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE, folder_id uuid,
 title varchar(100) NOT NULL, description varchar(800) NOT NULL,
 expires_at timestamptz NOT NULL, max_bytes bigint NOT NULL CHECK(max_bytes>0),
 allowed varchar(100) NOT NULL, maximum int NOT NULL CHECK(maximum BETWEEN 1 AND 500),
 submissions int NOT NULL DEFAULT 0 CHECK(submissions BETWEEN 0 AND maximum),
 active boolean NOT NULL DEFAULT true, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 password_hash varchar(100),token_hash varchar(64) NOT NULL UNIQUE,
 FOREIGN KEY(owner_id,folder_id) REFERENCES items(owner_id,id) ON DELETE SET NULL (folder_id)
);
CREATE INDEX requests_owner ON file_requests(owner_id,created_at DESC);
CREATE TABLE submissions (
 id uuid PRIMARY KEY,request_id uuid NOT NULL REFERENCES file_requests ON DELETE CASCADE,
 item_id uuid REFERENCES items(id) ON DELETE SET NULL, filename varchar(200) NOT NULL, bytes bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX submissions_history ON submissions(request_id,created_at DESC);
