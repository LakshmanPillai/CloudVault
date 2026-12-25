CREATE TABLE private_vaults (
 owner_id uuid PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
 salt varchar(44) NOT NULL, verifier varchar(128) NOT NULL,
 version smallint NOT NULL DEFAULT 1 CHECK (version = 1),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sealed_files (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES private_vaults ON DELETE CASCADE,
 sealed_name varchar(1600) NOT NULL, object_key varchar(120) NOT NULL UNIQUE,
 bytes bigint NOT NULL CHECK(bytes >= 28), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sealed_owner ON sealed_files(owner_id,created_at DESC);
-- Keep reservations after a file is purged. A key must never reuse an IV.
CREATE TABLE vault_nonces (
 owner_id uuid NOT NULL REFERENCES private_vaults ON DELETE CASCADE,
 nonce bytea NOT NULL CHECK(octet_length(nonce)=12), PRIMARY KEY(owner_id,nonce)
);
