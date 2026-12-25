# Architecture

CloudVault is a single Spring Boot application with a React client. Keeping one transactional database makes it easier to reason about authorization and quota limits.

```mermaid
flowchart LR
  Browser[Browser · React] -->|same origin| Web[Nginx or Vercel]
  Web -->|/api| Api[Spring Security and controllers]
  Api --> Services[AuthService, Drive, PrivateVault, Requests and Activity]
  Services -->|JPA and JDBC| PG[(PostgreSQL)]
  Services --> Store[ObjectStorage]
  Store -->|AWS SDK v2| S3[(Private MinIO, R2 or S3)]
  PG -->|pending_deletes| Sweep[Cleanup]
  Sweep --> Store
  Browser -->|ordinary owner download| S3
```

## Interface and API

- `main.tsx` keeps public links separate from the authenticated router. React Hook Form validates the account forms. TanStack Query caches the session, owner-scoped item list and share list. A mutation invalidates the drive data.
- `Workspace.tsx` derives the current folder, search, type filter, selection and sort order from the route and cached records. A 220 ms debounce avoids repeated filtering while typing. The default ceiling of 1,000 items per account including trash bounds this approach. A larger service should page queries by parent and move search to PostgreSQL.
- `Actions.tsx` contains native dialog flows and settings. `Transfers.tsx` uploads one file at a time within a batch through XMLHttpRequest, exposing progress and abort. A multi-selection runs a sequence of API calls. Each item commits separately. A conflict can leave the preceding items completed.
- Controllers translate HTTP input into validated records and obtain the owner from the security context. Services decide ownership, legal state changes and transaction boundaries. Repositories encapsulate persistence. DTOs prevent object keys, password hashes and session records from reaching normal metadata responses.
- The API is documented at [Swagger UI](http://localhost:8086/swagger-ui/index.html) locally. Write requests need an `X-CloudVault: 1` header. The web client adds this header. For direct calls, use the [API guide](API.md).

## Session lifecycle

```mermaid
sequenceDiagram
  participant B as Browser
  participant F as RequestGuard
  participant A as AuthService
  participant P as PostgreSQL
  B->>F: POST login with origin and custom header
  F->>A: Valid request
  A->>P: Lock normalized account and check BCrypt
  A->>P: Store session ID and refresh digest
  A-->>B: Profile plus two HttpOnly cookies
  B->>F: GET items with access cookie
  F->>P: Verify signed JWT session is live
  F-->>B: Owner-scoped data
  B->>A: POST refresh after 401
  A->>P: Match refresh digest and fixed expiry
  A-->>B: New access cookie
```

The HS256 JWT contains the owner as subject and the session ID as JWT ID. The decoder checks signature, issuer and timing. A second database read checks the session for every protected request so logout and password changes can invalidate sessions immediately. This costs a query and deliberately trades stateless operation for revocation. Sessions expire seven days after sign-in. Refresh credentials are random, hashed at rest and fixed for that period. Logout removes the current session. A password change removes all sessions and creates a new one.

Cookies are HttpOnly, SameSite Strict and Secure outside local development. Hosting the API behind the frontend origin avoids cross-site cookie dependence. A custom non-simple write header, an exact origin check when Origin is supplied and restricted CORS implement CSRF protection. Spring's default form-token mechanism is disabled. Cross-origin browser scripts must pass preflight. A simple HTML form cannot set the header. This does not protect against script execution in the trusted frontend. See [Spring Security CSRF guidance](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html).

## File lifecycle

```mermaid
sequenceDiagram
  actor User
  participant A as Drive
  participant P as PostgreSQL
  participant S as Private storage
  User->>A: New ordinary upload with optional parent
  A->>A: Hash ordinary bytes
  A->>P: Lock capacity guard, then owner
  A->>P: Sum stored sizes and validate tree
  A->>P: Flush pending metadata
  A->>S: PUT random object key
  alt Successful upload
    A->>P: Commit
    A-->>User: Safe item record
  else Failure
    A->>P: Roll back
    A->>S: Attempt compensating delete
  end
  User->>A: Request download
  A->>P: Confirm authenticated owner and active file
  A->>S: HEAD and verify length
  A-->>User: Short-lived signed URL
  User->>S: GET attachment
```

A single capacity lock serializes upload checks and writes, including the object PUT. It prevents two servers admitting bytes against the same remaining budget. The cost is limited upload throughput and a held database connection during storage I/O. At higher scale use short-lived reservations, idempotency keys and a reconciliation worker. Folder operations lock the owner and reject cycles by walking ancestors. Original names are metadata. Keys use independent UUIDs so moving or renaming items does not copy bytes.

Trash retains bytes and tags every active descendant with its deletion root. Previously trashed items remain separate. Restoring a group clears its tags. If its original parent is unavailable the root returns to My Files. A name collision is rejected. Permanent deletion removes metadata and enqueues unreferenced object keys in the same transaction. A periodic worker deletes objects then removes the queue records. Failed rows remain charged to global capacity. Local retry runs every five seconds, production every fifteen minutes while running. A crash between upload and database completion or a failed rollback callback can leave an orphan. Reconcile inventories and backups before bulk cleanup.

## Storage, previews and sharing

`ObjectStorage` is the port and `S3Storage` implements it with the AWS SDK for Java v2. The server's endpoint can use internal DNS. The signer must use a URL the browser can actually reach. Changing the hostname after signing can invalidate a request. The server creates only the local MinIO bucket. R2 disables chunked uploads [per Cloudflare's Java guidance](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-java/).

## Private Vault

The vault is an opt-in browser encryption boundary. `Vault.tsx` and `crypto.ts` use Web Crypto in a secure context (HTTPS or localhost). The UI asks for a separate passphrase of at least 12 characters and confirmation. Choose a long unique phrase. There is no password reset, escrow or recovery key for this vault.

1. On setup the browser creates 32 random salt bytes. PBKDF2-HMAC-SHA-256 with 600,000 iterations derives a non-extractable AES-256-GCM key. The version fixes the parameters. See [OWASP's PBKDF2 guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
2. The client seals a fixed check string. Opening this encrypted verifier authenticates the entered key locally. The service receives only the public salt and sealed verifier. The verifier allows offline guessing if someone obtains a database copy.
3. Each verifier, filename and body gets an independent random 96-bit IV. The v1 envelope is IV, ciphertext, then a 128-bit authentication tag. UTF-8 additional authenticated data starts with `CloudVault/v1/` and contains the owner UUID followed by `/check` or `/<file UUID>/name` or `/<file UUID>/body`. This binds a ciphertext to its role and identity. See [Web Crypto AES-GCM parameters](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams).
4. Names and verifier use base64 transport. The multipart body uses the generic filename `sealed.bin`. PostgreSQL rejects reused IVs within one vault, including those reserved before a deletion. This is a storage safeguard. The client must still generate fresh randomness before encryption.
5. Java stores opaque bytes in a separate object prefix and checks owner, envelope shape, nonce reservations, length and quotas. It cannot verify that a modified client encrypted correctly. No ordinary file ID, preview, share, search, request or deduplication endpoint can address a vault file.
6. The browser decrypts names after unlock and bodies only on explicit download. Authentication failure prevents saving corrupted bytes. Locking clears key and name references and invalidates stale operations. Manual locking, leaving the screen, page hide or five idle minutes end the unlocked view. Background tabs may delay timers, so returning also checks elapsed time.

The server can observe account and file IDs, random object keys, count, ciphertext and name lengths, dates, access events, salt, IVs, version and encrypted verifier. Body length exposes exact plaintext length after subtracting 28 bytes. Whole-file processing uses browser memory. Locking cannot erase files already downloaded, guarantee heap erasure, cancel every in-flight transfer, detect rollback of an earlier valid object or defend against compromised JavaScript, extensions or a compromised device. Deletion is permanent after confirmation. Ordinary files and request submissions remain server-readable.

## Ordinary duplicates

The server streams multipart bytes through SHA-256 before acquiring the capacity and owner locks. `ObjectsIndex` considers only same-owner objects of equal length, lazily hashing legacy candidates. An identical digest yields a 409 with the existing display name and folder path. Skip creates no metadata. Keep resends the file, revalidates it and either reuses the existing key after a size check or writes a new object if the match disappeared. The API never accepts a caller-selected object key. At this scale, re-uploading avoids storing a pending copy or trusting a client-provided hash.

A PostgreSQL trigger counts all logical references, including trash. An item cannot change its storage identity. Only removal of the last reference enqueues object deletion. Account usage sums distinct physical records and encrypted payloads. The service also charges queued deletions against global capacity. Storage saved is the sum of `(refs − 1) × bytes` per stored object. Skipped uploads and pre-existing duplicates kept on separate keys add no savings.

## Secure file exchange

A share or request token contains 32 random bytes. Persist only its SHA-256 digest and reveal the URL once. Optional passwords use BCrypt. Keep links out of logs, analytics, referrers and screenshots. A password-protected share hides file metadata until download. Requests expose instructions and limits to anyone with the URL.

```mermaid
sequenceDiagram
  participant Guest
  participant API as Drive
  participant DB as PostgreSQL
  participant Store as Private store
  Guest->>API: POST download with optional password
  API->>DB: Resolve token digest and active file
  API->>Store: Verify object length
  API->>DB: Record event and conditionally increment counter
  alt One updated row
    DB-->>API: Commit
    API->>Store: GET object
    API-->>Guest: Attachment with no-store
  else Grant no longer valid
    DB-->>API: Roll back
    API-->>Guest: 410
  end
```

Authorization consumes a download **before streaming**. A failed password or preflight size check costs nothing. A disconnect or storage failure after commit consumes the slot. The guarded update checks expiry against the database clock, revocation, active item and remaining allowance after row contention. Neither protected nor capped grants can use preview or legacy GET download. An unrestricted public preview is readable file data. Legacy unlimited downloads still traverse the API. Trash permanently revokes related grants. Expired links are retained up to the cleanup run after 30 days. A recipient can keep any bytes received. Only ordinary owner downloads use [short-lived presigned GETs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html).

`Requests.submit` resolves an independent upload-only capability. It checks password, name, length, extension and selected file signatures or UTF-8 text. The server rechecks availability under capacity, owner and request locks and conditionally increments the submission count in the transaction that stores the entry and its history. The guest receives an empty 204. To avoid disclosing duplicate metadata, all incoming files must fit the available budget even if the server can reuse storage. Private conflicts get a suffix. Pausing or trashing the folder suspends submissions. Restoring it can reactivate a previously active request. Purging it removes the destination. Revocation is final.

These checks do not scan for malware or guarantee safety of a PDF, image or disguised file. Never execute submissions or trust client MIME types. Consider quarantine, scanners and tighter edge controls for an open service. See the [OWASP file upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

## Activity Center

The authenticated owner scopes every timeline and CSV query in SQL. Server-side events use the same database transaction as each operation. Known-account credential failures commit only the failure event. Unknown accounts, malformed requests, page-local locks and local passphrase checks do not generate login records. Vault creation, encrypted uploads, authorized retrievals and deletions have no filename detail. A link open means the metadata endpoint was called, which can include reloads or automated requests. Download authorization does not prove completed transfer.

Search covers action, ordinary names or request details, category and coarse browser/device families inferred from User-Agent. This label can be missing or spoofed. No raw User-Agent, IP, file contents, credentials, tokens, salts or keys are captured by the activity service. Activity and submission history can retain ordinary names after deletion. There is no automatic retention limit or tamper-proof external log. Treat exports as sensitive. CSV fields are quoted and formula-like prefixes are escaped. Apply a retention policy before a public rollout. See [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) and [CSV injection](https://owasp.org/www-community/attacks/CSV_Injection).

## File previews

The preview API streams an attachment with a restrictive CSP and binary MIME. The client uses a short list of browser media viewers, escaped plain text up to 512,000 bytes or a PDF.js canvas without embedded page scripts. HTML, SVG and unknown formats are download-only. Viewer selection uses the original extension and does not authenticate file contents. Images in the grid are lazily fetched from original bytes. Large galleries and media can use substantial memory and traffic. There is no antivirus scanning, transcoding or range-streaming service.

## Deployment boundary

Local Compose binds four ports to loopback. Online the intended path is Vercel → Render → Neon and a private R2 bucket, with direct signed downloads for ordinary owners only. Production disables API docs, requires separate HTTPS settings and uses structured ECS console logs. See [deployment](DEPLOYMENT.md) for configuration, untested integrations and cost limits.
