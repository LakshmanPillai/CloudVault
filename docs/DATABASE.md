# Database guide

Flyway applies [versioned migrations](../backend/src/main/resources/db/migration) in order. Hibernate validates mapped entities on startup. V1 remains unchanged. V2 adds the vault, V3 adds sharing controls, V4 records physical objects, V5 adds upload requests and V6 adds activity. PostgreSQL 17 is used locally. The schema requires PostgreSQL 15 or newer for the unique index's null semantics.

```mermaid
erDiagram
  ACCOUNTS ||--o{ SESSIONS : has
  ACCOUNTS ||--o{ ITEMS : owns
  ITEMS o|--o{ ITEMS : contains
  ITEMS ||--o{ LINKS : grants
  ACCOUNTS ||--o| PRIVATE_VAULTS : configures
  PRIVATE_VAULTS ||--o{ SEALED_FILES : protects
  PRIVATE_VAULTS ||--o{ VAULT_NONCES : reserves
  ACCOUNTS ||--o{ STORED_OBJECTS : owns
  STORED_OBJECTS o|--|{ ITEMS : backs
  ACCOUNTS ||--o{ FILE_REQUESTS : creates
  ITEMS o|--o{ FILE_REQUESTS : receives
  FILE_REQUESTS ||--o{ SUBMISSIONS : tracks
  ITEMS o|--o| SUBMISSIONS : produces
  ACCOUNTS ||--o{ ACTIVITY_EVENTS : sees
  ACCOUNTS {
    uuid id PK
    varchar email UK
    varchar full_name
    varchar password_hash
    bigint quota
    timestamptz created_at
    timestamptz updated_at
  }
  SESSIONS {
    uuid id PK
    uuid owner_id FK
    varchar token_hash UK
    timestamptz expires_at
  }
  ITEMS {
    uuid id PK
    uuid owner_id FK
    uuid parent_id FK
    varchar name
    varchar original_name
    boolean folder
    boolean starred
    varchar mime
    varchar object_key FK
    bigint bytes
    timestamptz accessed_at
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
    uuid trash_root
  }
  LINKS {
    uuid id PK
    uuid owner_id FK
    uuid file_id FK
    varchar token_hash UK
    timestamptz created_at
    timestamptz expires_at
    timestamptz revoked_at
    varchar password_hash
    integer download_limit
    bigint downloads
  }
  STORED_OBJECTS {
    varchar object_key PK
    uuid owner_id FK
    bigint bytes
    varchar sha256
    integer refs
  }
  PRIVATE_VAULTS {
    uuid owner_id PK,FK
    varchar salt
    varchar verifier
    smallint version
    timestamptz created_at
  }
  VAULT_NONCES {
    uuid owner_id PK,FK
    bytea nonce PK
  }
  SEALED_FILES {
    uuid id PK
    uuid owner_id FK
    varchar sealed_name
    varchar object_key UK
    bigint bytes
    timestamptz created_at
  }
  FILE_REQUESTS {
    uuid id PK
    uuid owner_id FK
    uuid folder_id FK
    varchar token_hash UK
    varchar title
    varchar description
    varchar password_hash
    varchar allowed
    bigint max_bytes
    integer maximum
    integer submissions
    boolean active
    timestamptz expires_at
    timestamptz revoked_at
    timestamptz created_at
  }
  SUBMISSIONS {
    uuid id PK
    uuid request_id FK
    uuid item_id FK
    varchar filename
    bigint bytes
    timestamptz created_at
  }
  ACTIVITY_EVENTS {
    bigint id PK
    uuid owner_id FK
    varchar category
    varchar action
    varchar detail
    varchar client
    timestamptz created_at
  }
  PENDING_DELETES {
    varchar object_key PK
    bigint bytes
  }
  CAPACITY_GUARD {
    integer id PK
  }
```

## Modeling decisions

`accounts` stores normalized lowercase email once. Quota is assigned at registration, so changing the default affects future accounts. Sessions and shares have independent expiry and lifetime. A login creates one session. A file may have several links. No table holds uploaded file contents.

`items` is an adjacency list. Both folders and files share the same parent relationship, namespace, timestamps, favorites and trash semantics. A null parent denotes the root. Folder rows have zero bytes and no object key. File rows require an original name, key and viewer type. The active display name changes independently of the original name. A stored access time supports recent ordering. Byte use and link status are derived to avoid counter drift.

The composite parent foreign key `(owner_id, parent_id)` must match `(owner_id, id)`. The same technique constrains links. This duplication of the owner on links makes the security boundary enforceable in SQL. The service also checks that a destination is an active folder and the chain contains no cycles. The self-parent check alone cannot exclude longer cycles.

## Upgrade invariants

- `private_vaults` is optional and unique per account. `vault_nonces` reserves each 12-byte IV for that vault's lifetime. `sealed_files` contains base64 name envelopes and distinct object keys. Only the encrypted body is stored in the bucket. There is no relationship to `items` or `links`.
- V3 initializes existing grants to unlimited, passwordless links with zero counted downloads. It preserves original expiry and revocation. `Links.reserve` is the only write to the download counter after creation. The database bounds counts.
- V4 copies every existing ordinary file key with one reference and a null digest. The first same-size comparison computes a legacy digest. Older copies remain separate, so the owner/size/hash index is non-unique. `items` references immutable `(owner_id, object_key, bytes)`. The `item_refs` trigger changes counts on insert and purge. Trash still references the object. The last purge writes `pending_deletes` and removes the physical row atomically.
- `file_requests` constrains the owner and folder as a pair. An independent token digest grants submission only. A deleted destination becomes null and unavailable. An item purge leaves a submission with a null item ID. History includes submitted names and sizes. Neither history nor request counters are recomputed from surviving items.
- Activity IDs distinguish identical timestamps. Indexes support newest-first owner queries with or without a category. The first event can only occur after V6 is installed. Existing account history is never reconstructed.

## Constraints and indexes

- The active sibling index combines owner, parent and lowercased name. `NULLS NOT DISTINCT` prevents duplicate names at the root. Trashed items are excluded. A restore conflict returns 409. Rename or move the conflicting active item first.
- UUID primary keys give stable references. Unique email, physical object keys and token digests support lookup. Opaque identifiers still require ownership checks.
- Owner and access time support recents, owner and trash root support subtree groups, owner and file ID support sharing, and session expiry supports cleanup. At the current scale the client sorts a bounded owner inventory.
- Timestamps use PostgreSQL timezone-aware instants. The UI renders dates in the browser locale. `trash_root` and `deleted_at` must be set together. The parent foreign key is deferred so a tree can be removed in one transaction. Deleting a file cascades to share history.

## Transactions and operations

PostgreSQL's normal READ COMMITTED behavior combines with explicit pessimistic locks. Registration and upload lock the same capacity guard. Upload then locks its account. Tree changes lock the owner. Request admission additionally locks the request. Link downloads use a conditional update. The order avoids inverted lock acquisition. The pending delete table intentionally has no item foreign key because cleanup must survive removal of metadata.

To inspect a running local database without secrets, use the following from the project root.

```powershell
docker compose exec db psql -U cloudvault -d cloudvault -c "select version, success from flyway_schema_history"
docker compose exec db psql -U cloudvault -d cloudvault -c "select count(*), coalesce(sum(bytes),0), coalesce(sum((refs-1)*bytes),0) as saved from stored_objects"
docker compose exec db psql -U cloudvault -d cloudvault -c "select count(*) from stored_objects o where o.refs <> (select count(*) from items i where i.object_key=o.object_key)"
docker compose exec db psql -U cloudvault -d cloudvault -c "select count(*) from pending_deletes"
```

For schema changes add a new versioned migration and run Maven verification against a clean PostgreSQL container. Leave applied migrations intact to preserve checksums. Back up PostgreSQL and object data together and test restore with writes paused. A database backup alone cannot restore object bytes.
