# Local verification report

**22 December 2026 · Windows · Docker Desktop with WSL 2**

The privacy upgrade was exercised on Windows with Docker Desktop, PostgreSQL 17, private MinIO, Java 21 and Chrome. Browser checks used a separate Compose project with temporary accounts. This kept test mutations, expiry changes and quota fixtures away from existing data.

## Results

| Check | Observed outcome |
| --- | --- |
| `.\mvnw.cmd -B -ntp verify` | **15 passed**, zero failures, errors or skips. Produced an executable Spring Boot JAR |
| `npm.cmd test` | **8 passed** in Vitest |
| `npm.cmd run lint` | ESLint reported no findings |
| `npm.cmd run build` | TypeScript and Vite production build passed |
| Docker Compose | Built frontend and backend images. Tested with both local PostgreSQL and MinIO |
| Playwright upgrade suite | **5 of 5 passed** on the rebuilt stack |
| Original Playwright drive scenario | **1 of 1 passed on rerun**. First run timed out at the final account cleanup. Kept the same assertions and raised local timeouts. |
| Live rate limiting | Requests for a missing upload grant through the QA Nginx returned 404 until the peer's public budget was reached, then 429 |
| axe-core | No violations reported on desktop My Files, Private Vault, Shared Links, File Requests, the guest upload page or Activity Center for the selected WCAG 2 A, AA and 2.1 AA rules |
| Local stack after migration | All four services healthy. Proxied API health returned up, Swagger UI returned 200 and the served JavaScript bundle contained all five features |
| Generated API | 35 OpenAPI paths. The activity route includes category, from, to, q and page parameters |

**29 passing tests across the completed runs**. The first combined browser run passed all five new scenarios and hit an eight-second API timeout during cleanup of the original drive scenario. The remaining synthetic drive records were removed in the separate QA project. Rerunning the original scenario with a 20-second action timeout succeeded. The final QA query found zero accounts, items, stored objects, sealed files, pending deletions and activity events. Its containers were stopped with volumes retained.

## Local data preservation

Flyway upgraded the existing installation from V1 to V6 in order. PostgreSQL reported success for all six versions. A digest comparison before and after the upgrade matched owner and item IDs, object key, byte length, creation timestamp and the corresponding MinIO `xl.meta` checksum. SQL found zero incorrect reference counts and zero unmatched ordinary files. The check used existing metadata without inspecting the owner's file contents. Both original volumes were retained.

## Tests of the upgrade

[upgrade.spec.ts](frontend/e2e/upgrade.spec.ts) creates separate temporary accounts. Each feature had its own browser run before the next feature was implemented. The integrated rerun used the production images, a separate PostgreSQL database and local MinIO bucket.

| Area | Checks |
| --- | --- |
| Private Vault | Real file input, outgoing body checks for test passphrase, filename and content, three nonce reservations, a 28-byte increase in stored length, direct comparison of the API ciphertext to the small inline MinIO object, no plaintext bytes in that object, owner-only reads, no ordinary listing or sharing, incorrect passphrase, local byte and filename round trip, simulated ciphertext corruption, manual lock and simulated five-minute idle lock. Activity omitted vault names. |
| Sharing | Custom two-download grant, redacted protected metadata, rejected GET download, preview and content alternatives, wrong password, matching downloaded bytes. After one success, six simultaneous requests produced one 200 and five 410 responses. A separate test link expired while its source remained accessible. |
| Duplicates | Same content across accounts, same-size legacy lookup with an unset digest, duplicate name and parent, skip and keep, two references charging one payload with one payload saved, reference release and survival after purge. Three simultaneous uploads gave one 201 and two 409s. A new copy racing a purge stayed readable. |
| Portal | Password and passwordless intake, invalid signature, controls in text, disallowed type, independent size and owner quota rejection, pause and activation, anonymous submission and byte comparison. Two simultaneous submissions for one slot gave 204 and 410. Verified history, revocation, expiry and denial of anonymous and second-account reads. |
| Activity | Twelve operations in timestamp order, known-account failure and success, file events, share events and password rotation. Date and category filters, search, formula-like and comma-containing CSV input, filtered browser export, credentials and token exclusion and foreign owner queries. Portal and vault tests also assert their events. |

The Java suite adds negative checks for vault quota, reused IVs, a failed storage HEAD size comparison without spending a download and per-peer public throttling. The guard now handles a servlet mapping whose path is empty. Two concurrent ordinary quota fixtures use different payloads so that they exercise the byte limit.

## Backend coverage

[VaultTest.java](backend/src/test/java/com/cloudvault/VaultTest.java) uses Spring Boot, MockMvc, PostgreSQL Testcontainers and a Mockito storage replacement. This isolates database behavior and storage failure handling. The object storage integration is tested separately against real MinIO.

| Area | Assertions that passed |
| --- | --- |
| Identity | Missing write header and unapproved origin rejected, email uniqueness, BCrypt hash and matching, invalid login, successful login, HttpOnly cookie, invalid access token, refresh, logout and password-change invalidation |
| Ownership | Foreign parent rejected, second account cannot read a private download, delete the file, create a share or revoke another user's grant |
| Tree | Nested parent IDs, cycle rejection, move, rename, star, subtree trash, restore, detached prior deletion, purge and quota release |
| Quota and consistency | Two synchronized six-byte uploads against ten available bytes resulted in one 201 and one 413. Separate global cap case rejected a file within the account allowance. Failed PUT rolled back metadata and attempted object removal |
| Data validation | Malformed registration, path and control characters, unsupported HTML and SVG, missing object, root duplicate and restore-name conflict, thumbnail reads excluded from access history |
| Sharing | Valid choices, invalid duration and token, hashed storage, simulated expiry by setting a test row in the past, explicit revocation and revocation surviving trash and restore |

PostgreSQL logged expected unique-index errors in the duplicate and restoration tests. The final run also reported closed pooled connections as the disposable test container shut down. Maven returned success. Earlier test runs hit the default registration cap after case expansion. An explicit test-only user limit resolved it.

## Integrated workflow

The [Playwright scenario](frontend/e2e/drive.spec.ts) creates unique accounts and synthetic data. It uses the local Compose project, Chrome, the browser API client and read-only inspection of file metadata and storage before scoped cleanup.

1. Registered a user, logged out and signed back in. Created Engineering and a nested Research folder and uploaded Notes.txt.
2. Confirmed the parent and byte count through the API, then queried PostgreSQL for the matching key and length. Checked the corresponding entry on MinIO disk. Downloaded from its signed browser URL, compared the bytes to the original and confirmed an unsigned request failed.
3. Previewed the text and used the UI download button. Verified the browser attachment filename and file contents. Starred the item, used the context menu, created a link and checked the copy confirmation.
4. Loaded the link and its file preview in an independent anonymous browser context. Compared the public download bytes. Revoked the grant, verified a 410 on further download authorization and checked the public page's revoked message.
5. Registered a second account and verified private download and modification returned 404 and its inventory was empty.
6. Searched via Ctrl+K, trashed, restored, trashed again and permanently deleted the original. Usage returned to zero. The original signed object request subsequently returned 404.
7. Uploaded multiple fixtures, rendered a PDF page, loaded an image thumbnail, renamed inline, selected two records, moved them, filtered by type, sorted in both directions, collapsed and expanded navigation and changed themes.
8. Opened mobile details and navigated nested folders and the parent link. Dragged WebM, WAV and HTML fixtures onto the workspace. Chrome loaded video and audio metadata. HTML showed the download fallback. Used Escape, select all, Delete confirmation and Empty trash. Updated the profile and changed the password in settings.

[Frontend component tests](frontend/src/app.test.tsx) also exercised the failed-refresh regression, one-time request retry, registration validation, password visibility, sign-in rejection, theme persistence, error recovery, loading states, real quota display, file classification and share status actions.

## Visual review

Captured 29 [real browser screenshots](docs/screenshots/) including desktop 1440 × 900, tablet 1024 × 768 and phone 390 × 844 in both themes. Checked the top bar, sidebar, single and multi-column layouts, file actions, sharing dialog, thumbnails, public page and theme contrast. The test checks the main containers for horizontal overflow. Reviewed the new vault, link management, duplicate dialog, file requests, guest upload and timeline. Adjusted compact navigation, grouped privacy tools and clarified download counts.

## Limits of this report

- No hosted GitHub Actions, Vercel, Render, Neon, Cloudflare R2 or AWS S3 execution. No paid resources or public accounts were created.
- No exhaustive accessibility certification, physical mobile-device matrix, sustained load benchmark, independent penetration test, antivirus test or disaster-recovery exercise.
- In-flight cancellation is implemented, but the race between client abort and server commit was not timed. Media checks tested loading, not all browser codecs or long playback. Link expiry used a controlled timestamp instead of waiting hours.
- Run the commands in the [README](README.md) to reproduce the suite. The end-to-end scenario expects the default local bucket, available registration slots, Docker access and a supported Chrome installation.
