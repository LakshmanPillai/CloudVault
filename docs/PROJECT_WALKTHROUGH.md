# A first tour of CloudVault

Imagine you are storing `notes.txt` inside a folder named Semester 6. CloudVault remembers two kinds of information. PostgreSQL knows that the name is notes.txt, its owner is your account and its parent is Semester 6. MinIO holds the actual text under a generated key. Java connects these records. The two systems never need to query each other directly.

## See it work

Run `.\start.bat` after setup. Open the printed frontend URL and create an account. Choose My Files, create Semester 6, open it and drag in a small text file. Click the file name to see the text. Click the row around the name to inspect details. Use the three-dot menu to rename, move or share. Create a one-hour link and open it in a private browser window. Revoke it in Shared Links and reload the private window. Finally, move the file to Trash and restore it.

Watch the Network tab during this exercise. Look at route names, HTTP methods and status codes. Avoid copying cookie headers or signed URLs into screenshots.

## Follow one login

1. `Auth.tsx` collects the form. The API helper posts to /api/auth/login with the custom write header.
2. Spring Security checks the browser origin and request header. `AuthController` validates the JSON record. `AuthService` normalizes the email, locks the matching account and checks the submitted password with BCrypt.
3. Java generates an opaque session credential and stores only its digest. It signs a short-lived JWT with the account ID and session ID. The controller writes two HttpOnly cookies. React receives a profile with byte usage.
4. On the next private request, `RequestGuard` checks the JWT and database session. The server uses that owner ID for all private item access. After a 401 the frontend requests a fresh JWT and retries once. A failed renewal returns the user to sign-in.

## Upload, download and delete

For the text upload, the frontend builds multipart form data with a file and parent UUID. The percentage shown during transfer measures data leaving the browser. Completion waits for the API. The service hashes the bytes, locks capacity and the owner, validates the folder chain and checks for a duplicate. For new content it checks physical usage and allocates a random key.

Java flushes metadata to catch constraints early, then sends the stream to storage. PostgreSQL commits only after the PUT succeeds. A rollback triggers a cleanup attempt. An interrupted process can still leave an orphan because the systems have separate transaction boundaries.

An ordinary owner download starts with the file UUID. Spring resolves the owner, checks the item is active and performs a storage HEAD. The response contains a short-lived URL. The browser downloads from storage with an attachment filename. Previews instead read binary data through Java. React renders supported content in a controlled viewer.

Soft deletion sets a deletion time and group ID. The storage meter does not drop yet. Purging removes the logical item. Only the final reference releases its bytes from the account and queues object cleanup. The worker retries actual storage deletion. Global capacity still counts the queued bytes.

## What a share allows

A sharing token grants access to one file. It is shown once in the creation dialog. When a visitor follows the link, the service computes its digest and looks up the grant. Every metadata, preview and download operation checks expiry, revocation and trash state. Owners can stop new downloads by revoking a grant. The backend consumes a slot before streaming. An interrupted download counts and an existing copy remains usable. The public view omits the owner's profile and their folder tree.

## Portfolio demonstration

Use harmless test files throughout. Keep temporary passwords, complete links and cookies off the projector.

1. Open **Private Vault**, set a unique passphrase and upload a small text file. The multipart filename is `sealed.bin`. Lock, enter a wrong phrase, then unlock with the right one. Decrypt and download. Explain why the server cannot reset this passphrase and why the size is visible.
2. Upload an ordinary file and share it with a single download, custom expiry and password. Try an incorrect password in another browser, then download once. Refresh **Shared Links** and show the exhausted allowance. The original is still accessible to its owner.
3. Upload identical ordinary bytes under a different name. Check the displayed match path. Choose **Keep a copy** and compare the savings meter with the byte count. Move the first copy to Trash, purge it, then preview the survivor.
4. Create an Applications folder. Under **File Requests** select it, set PDF or TXT, size and submission limits, then copy the link. Submit a sample from a guest window. Show the owner history, pause and activate the request, then revoke it. Explain why guests never get a list of files.
5. Review **Activity Center**, choose a date range and event type and export CSV. Show the difference between an authorization and evidence of a completed download. Explain that a local vault unlock is invisible to the server.

## Source map

Java paths are under `backend/src/main/java/com/cloudvault`. React paths are under `frontend/src`.

| Start here | Look for |
| --- | --- |
| main.tsx and Auth.tsx | Routing, protected pages and form fields |
| api.ts | Cookie-based requests, shared refresh promise and XHR progress |
| Workspace.tsx | Folder and search projections, selection, shortcuts and menus |
| Actions.tsx and Transfers.tsx | Confirmation flows, settings, progress and cancellation |
| Preview.tsx | Object URL lifetime, canvas PDF and public share view |
| security/SecurityConfig.java and RequestGuard.java | CORS, request rules, signature checks and principal |
| controller/AuthController.java and service/AuthService.java | Cookie paths, hashing, login and logout |
| controller/DriveController.java | HTTP routes, signed downloads and binary responses |
| service/Drive.java and Names.java | Tree rules, quota, link checks and naming policy |
| repository/Accounts.java and Items.java | Pessimistic locks and byte sums |
| storage/ObjectStorage.java and S3Storage.java | SDK requests, endpoints and presigner |
| service/Cleanup.java | Durable delete retries and link retention |
| crypto.ts, Vault.tsx and service/PrivateVault.java | Browser encryption, idle lock, opaque storage and nonce reservations |
| service/ObjectsIndex.java and V4 migration | Streaming hashes, path resolution and reference counts |
| repository/Links.java and Preview.tsx | Atomic allowance and recipient download |
| Requests.tsx, service/Requests.java and IncomingFiles.java | Upload-only capability, admission and validation |
| Activity.tsx and service/Activity.java | Chronology, account filters, client classification and CSV |
| backend/src/main/resources/db/migration | Tables, constraints and indexes |
| backend/src/test and frontend/e2e | Repeatable evidence for the design |

## Three-day learning plan

**Day 1 · Trace requests.** Start the stack, draw the four services and repeat the login and upload demo. Read the route, DTO and service together. Finish by explaining why the browser receives metadata and why the bucket stays private.

**Day 2 · Trace state changes.** Read the migrations and draw a folder containing two files. Predict what happens when one file is trashed before the folder. Run the Java tests and explain why the simultaneous upload test must yield one success and one rejection. Compare application share expiry with signed URL expiry.

**Day 3 · Practice the interview.** Run the browser suite, inspect a screenshot and walk through a failed request. Explain the cold-start and quota trade-offs. Rehearse the short and long introductions in [RESUME](RESUME.md), then answer the questions in [INTERVIEW_PREPARATION](INTERVIEW_PREPARATION.md) without reading the answers. Identify the local integrations separately from the hosted configuration.
