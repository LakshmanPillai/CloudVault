# CloudVault — Privacy-First Cloud Storage & Secure File Exchange Platform

**Stack** · Java 21, Spring Boot, Spring Security, Spring Data JPA, JDBC, PostgreSQL, Flyway, React, TypeScript, Web Crypto, AWS SDK for Java v2, MinIO, Docker Compose, JUnit, Testcontainers and Playwright.

## Four résumé bullets

- Built a React and Spring Boot storage platform with a browser-encrypted vault using AES-256-GCM, PBKDF2, per-vault salts, independent IVs and automatic locking.
- Enforced expiring, password-protected file sharing through atomic PostgreSQL download reservations and server-streamed attachments. Verified one successful authorization in six competing requests for the last slot.
- Implemented per-account SHA-256 deduplication, transactional reference counting and physical storage accounting for private S3-compatible objects on local MinIO.
- Developed upload-only request portals with file validation, quotas and submission limits, plus an owner-scoped security timeline with search, date filters and CSV export.

## 30-second introduction

I built CloudVault to explore three ways people exchange files. You can organize everyday files, keep confidential documents encrypted in your browser, or collect submissions from someone without an account. I used React, Spring Boot, PostgreSQL and MinIO. One challenge was preventing multiple people from spending the same final download. I used a conditional database update and verified it with six simultaneous requests.

## Two-minute explanation

Imagine a teacher who wants to collect assignments without giving students access to each other's work. CloudVault lets the teacher create an upload-only link, choose a folder and set file types, size, deadline and submission count. The server validates each submission, locks the relevant records and commits the file and its history together. Students receive confirmation without a folder listing.

For ordinary files I compute SHA-256 during upload. If the owner keeps an identical copy, two file entries point to the same object. PostgreSQL maintains the reference count. Purging the last entry schedules the object for deletion. I can show how much storage this saves and explain why the comparison stays inside one account.

Confidential documents follow a different path. Web Crypto derives an AES key from a separate passphrase and encrypts the name and contents before upload. The server can see ciphertext length and access times. Losing the passphrase means losing access. Vault files cannot be shared or deduplicated through the regular drive.

Public download limits presented another interesting problem. A signed storage URL can be reused. I made the server authorize each public delivery and reserve a slot before streaming. A disconnect counts. I tested simultaneous downloads, wrong passwords, modified ciphertext and account isolation in Chrome against PostgreSQL and MinIO. The Activity Center records server decisions without recording vault filenames or credentials.

## Design decisions to demonstrate

| Decision | Evidence |
| --- | --- |
| Separate vault data model | Lock the vault, compare the opaque response with the decrypted download |
| Atomic share budget | Show the guarded update in `Links.reserve` and the browser race test |
| Physical storage accounting | Keep a copy, purge the original and open the survivor |
| Restricted upload capability | Submit from a guest window and review history as the owner |
| Explicit audit semantics | Compare a failed login with a download authorization in the filtered export |
| Bounded local design | Explain the capacity lock during object I/O and how reservations could reduce contention |

Use the [test report](../TEST_REPORT.md) for measured results. The verified object store is local MinIO. AWS S3 and Cloudflare R2 remain configuration options. Avoid claims about public deployment, security certification or production scale.
