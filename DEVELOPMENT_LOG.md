# CloudVault development log

## 2026-12-22 · Environment and design
- Started in an empty Windows workspace. Verified Temurin 21, Node 26, npm 11, Git, Docker Desktop with WSL 2, Compose and available loopback ports. Initialized a local Git repository.
- Reviewed GitChat-AI's stylesheet read-only. Adopted Inter, restrained controls and light borders with an indigo accent.
- Chose PostgreSQL for identity and metadata, MinIO for private objects, a unified tree for files and folders, and same-origin proxying for browser authentication. No external accounts or publication.
- Work sequence covers local infrastructure, transactional API, workspace UI, integration and browser checks, deployment and interview documentation.

## Local services and API
- Docker Hub and Quay denied the historical MinIO images. The old binary endpoint returned HTTP 410. Built the October 2025 MinIO release from the official source archive with SHA-256 verification, a Go build cache and an unprivileged Alpine runtime. The first Docker builder call timed out. The retry built successfully.
- PostgreSQL 17 and MinIO passed their health checks. Verified Flyway version 1 and the private bucket after Spring startup. The internal endpoint uses Compose DNS while the signer uses localhost.
- Added BCrypt, session-bound JWT cookies, opaque hashed refresh credentials, write-header and origin checks, per-peer limits, expiring file links and owner-only operations.
- Implemented database row locks for quotas and tree mutations, rollback compensation for uploads and durable deferred object deletes. Locked login reads against concurrent password changes. Disabled chunked requests for the R2 configuration.
- Ran the Spring Boot and MockMvc suite against Testcontainers PostgreSQL with a Mockito object store. The initial eight tests passed, including concurrent requests and a forced storage failure.

## Browser implementation and fixes
- Resolved a Vitest peer conflict by using jest-dom 6. Upgraded PDF.js to 6 after npm audit identified a security advisory affecting the earlier selection. The repeat audit reported zero vulnerabilities.
- Replaced a missing font subset import with the installed Inter variable package. Corrected response types and selection lint failures.
- An expired-session cache clear detached the active TanStack Query observer and stalled first load. Limited cleanup to other queries and added a regression test.
- Playwright confirmed PostgreSQL metadata, MinIO object creation, byte equality, private bucket behavior, sharing and revocation, two-account isolation, restore, purge and quota release. Nginx initially served the PDF worker as binary. A scoped JavaScript MIME mapping restored canvas previews.
- Inspected real desktop, tablet and phone renders. Added sort arrows and explicit direction choices, a mobile parent-folder control, keyboard focus on the action menu and top-aligned text previews. The first complete browser flow passed with no automated axe violations on the files screen.
- Node 26 exposed an unavailable global localStorage under the unit runner. Replaced that test dependency with a fresh in-memory adapter. Real browser tests retain native storage.

## Verification and delivery
- Verified setup.bat, stop.bat and start.bat with real Docker services. The database and bucket persisted, all four health checks returned healthy and the API was reachable through Nginx.
- The first headless canvas recording produced a 110-byte header with no usable video frames. Replaced it with a reproducible one-second solid-color VP8 test fixture. Chrome then loaded both WebM and WAV media and rejected inline HTML viewing.
- Added regression coverage for thumbnails leaving recents unchanged, global quota rejection, duplicate names, missing objects and invalid registration. The larger suite reached the default registration cap, so its isolated database now has an explicit test account allowance.
- Added a required header description to generated OpenAPI operations and confirmed the served document. Rebuilt all containers and verified the UI download button produces an attachment with the original filename and bytes.
- Final Maven verification passed 12 tests, Vitest passed 8 tests, ESLint and TypeScript passed, and the full Chrome workflow passed. Checked test cleanup in SQL. See TEST_REPORT.md for scope, warnings and untested environments.
- Prepared hosting examples and guides, API notes, diagrams, 68 interview questions, a three-day learning plan and résumé material. No external publication.

## Privacy-first upgrade · 22 December 2026

- Confirmed a live account and item existed. Recorded a local digest of record identifiers and the MinIO object metadata for a post-migration check. Started a separate Compose project for feature testing. Kept the original volumes intact.
- V2 adds private vault settings, encrypted filenames and files, and nonce reservations. Verified local encryption and download, wrong-passphrase rejection, modified ciphertext rejection, no submitted plaintext names or credentials in the tested flow, separation from sharing, and five-minute idle locking in Chrome.
- V3 adds per-link passwords, counters and limits. The app commits a conditional database update before streaming a public download. Protected and capped links do not offer an alternate preview or signed storage route. One remaining download admitted one of six simultaneous requests. Tested password failures, custom limits, expiry and continued owner access.
- V4 preserves original keys. Migrated objects start with one reference and receive a SHA-256 digest on the first relevant same-size lookup. Adapted the concurrency quota fixture to use different payloads because equal bytes now exercise deduplication.

- V4 testing exercised Skip and Keep, same-content uploads under multiple names, cross-account isolation, two-to-one-to-zero references and a purge racing a new copy. The surviving upload stayed readable. The UI derives savings from physical references.
- V5 adds upload-only capabilities and submission history. Invalid credentials, fake PDF bytes, disallowed types, invalid text, excessive size and insufficient owner quota were rejected. Two simultaneous attempts at the last available slot yielded exactly one success. The first guest accessibility run required an explicit browser context. Repeated the scenario with the corrected harness.
- V6 adds owner-scoped activity. Checked ordering of twelve operations, two accounts, category and date filters, search and CSV export. The device label is inferred. Vault actions omit confidential names. Sign-in failures that can be attributed commit their event without opening a session.
- Reviewed screenshots at desktop, tablet and phone sizes. Grouped privacy tools in the existing sidebar, adjusted compact navigation and clarified expired link counts. Fixed the share form's TypeScript event type.
- Added backend tests for quota and nonce enforcement, delivery preflight and throttling. The initial throttle test showed an empty servlet path under MockMvc. The guard now falls back to the context-relative request URI. Maven verification then passed all 15 tests.
- Updated the ER diagram, API, architecture, deployment notes, walkthrough, résumé and interview practice. The guide now includes 84 questions.

- Built production images and ran the integrated browser suite against the isolated stack. Verified that the small test object's inline MinIO bytes contained the exact vault ciphertext. The original drive workflow hit an eight-second API timeout in test cleanup. Removed only the isolated synthetic test records, increased test timeouts and reran the original workflow successfully. All five upgrade tests and the original drive test passed across the two runs. Confirmed live HTTP 429 responses at the public limit and zero remaining QA records before stopping the QA services.

- Upgraded the existing local stack in place. Flyway applied V2 through V6 on top of V1. Compared the owner and item identifiers, storage key, timestamp, size and MinIO metadata checksum with the baseline. All matched. No incorrect reference counts were found.

- Confirmed all four services healthy, API health through the web port, Swagger UI 200 and 35 OpenAPI paths. Checked the served JavaScript bundle for all five features. No external deployment or paid service was used.
