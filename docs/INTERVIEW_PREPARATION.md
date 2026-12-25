# CloudVault interview preparation

Start each answer with the behavior a user can see. Name the class or database rule that produces it, then explain one trade-off. Use the follow-ups to practice reasoning beyond the first answer.

## Java and object-oriented design

1. **What problem does CloudVault solve?** It gives each user a private workspace for storing and organizing files. A separately authorized recipient can preview or download one shared file for a limited time.

2. **Why use Java 21?** It provides a stable runtime for Spring Boot, immutable record syntax for API data, a mature standard library for time and streams, and typed AWS SDK clients. The Maven build and Docker runtime both target Java 21.

3. **Where is abstraction visible?** `Drive` calls the `ObjectStorage` interface. It expresses operations such as upload, delete and sign. `S3Storage` handles endpoint URLs, AWS SDK request objects and credentials.

4. **Where does polymorphism help testing?** Spring injects the real S3 adapter into a running server and a Mockito implementation into `VaultTest`. The same service logic runs in both cases. A mock can throw a repeatable upload failure.

5. **What is encapsulated by a service?** The controllers do not need to understand the full quota calculation or subtree traversal. `Drive` exposes actions and keeps its active-item, ownership and parent validation helpers private.

6. **Why are DTOs Java records?** A record declares exactly the values crossing the HTTP boundary and gives them an initialization constructor and accessors. For example, `Entry` has a display name and byte size but has no storage key.

7. **Why are JPA entities ordinary classes?** Hibernate needs to instantiate and track mutable rows. The service changes fields on managed objects during a transaction. The response is a separate snapshot so API clients do not depend on persistence internals.

8. **How does Java represent time and size?** The backend stores times as `Instant` and PostgreSQL stores timezone-aware timestamps. Bytes use `long` so totals can safely grow beyond the range of a signed 32-bit integer.

9. **Why use a queue when deleting a folder?** `Drive.trash` groups children by parent and uses an ArrayDeque to visit descendants. An iterative walk avoids a deep Java call stack. Already deleted descendants are excluded from this group.

10. **How are streams closed?** The upload service opens a MultipartFile input stream in try-with-resources. The preview controller returns an InputStreamResource and Spring writes it to the HTTP response. The frontend revokes temporary object URLs when viewers unmount.

**Follow-up practice.** How would you add another object store? Implement the interface, provide a configuration-selected bean and rerun the same contract checks for upload, metadata, read and deletion. If the new store lacks signed URLs, revise the download abstraction to support streaming.

## Spring Boot and HTTP

11. **What does Spring Boot configure?** The starters bring web request handling, validation, security and JPA infrastructure. Application properties supply database configuration. Application-specific beans define the security chain and storage adapter.

12. **What is dependency injection in this project?** Spring constructs `Drive` with repositories, settings, storage and cleanup components. Constructor parameters make required collaborators visible and allow tests to replace the storage component.

13. **What are controller, service and repository responsibilities?** `DriveController` reads HTTP parameters and returns response objects. `Drive` applies ownership and state rules. `Items` loads and saves PostgreSQL records through Spring Data.

14. **Why use one items endpoint?** Files and folders share names, parents, stars and trash state. A common collection and mutation path reduces repeated logic. Only files support byte transfers and sharing.

15. **What is the difference between POST and PATCH?** Creating a folder uses POST to produce a new resource. Editing a name or moving an existing item uses PATCH with the fields to change. A move flag distinguishes leaving a parent alone from moving to the root.

16. **Which HTTP codes can an interviewer see?** Registration and upload return 201. Deletion returns 204. A missing session returns 401, a foreign item 404, a duplicate sibling 409 and an expired link 410. The UI uses the response message to explain failures.

17. **Where is input validated?** Jakarta Bean Validation constrains request fields. `Names.safe` rejects control characters, paths and unsafe names. Service methods validate relationships, quota and expiry choices. PostgreSQL enforces final integrity rules.

18. **How are exceptions handled?** `Errors` maps expected exceptions to HTTP status and safe JSON messages. Unexpected failures log the exception category and return a generic error. The security filter handles rejected requests before the controller.

19. **What do OpenAPI and Swagger add?** Springdoc derives the API schema from controller signatures and DTOs. Swagger UI makes the routes inspectable locally. The production profile disables both, and the API guide explains authenticated requests.

20. **Why disable Open Session in View?** Data is loaded and converted in service transactions. A serializer cannot accidentally issue hidden queries to fill a response after service work has ended.

**Follow-up practice.** What happens when a batch partly fails? Each file or item has a separate request and transaction. The UI refreshes the inventory. A future atomic bulk-move endpoint could validate all selected IDs and destinations in a single transaction.

## PostgreSQL, Hibernate and consistency

21. **What is the relationship between JPA, Hibernate and Spring Data?** JPA defines mapping and persistence APIs. Hibernate implements those APIs and performs SQL operations. Spring Data creates implementations of interfaces such as `Accounts` and `Items`.

22. **Why store metadata in PostgreSQL?** A relational database can enforce owners, unique names and parent relationships, and aggregate usage. An object store handles binary payloads separately. A generated key connects the two.

23. **How is the database normalized?** User information appears in accounts. A session references an account and a sharing grant references a file. Name changes do not require editing every link. Usage sums physical objects and encrypted payloads. Logical references avoid counting the same key twice.

24. **Why does the link table repeat an owner ID?** It supports both owner-scoped queries and a composite foreign key to the matching file. PostgreSQL rejects a link whose owner disagrees with the file owner.

25. **How do nested folders work?** Each item stores its immediate parent UUID. The root has a null parent. Breadcrumbs walk those references upward. A move changes the top item's parent, leaving descendant keys and references intact.

26. **How do you prevent folder cycles?** Lock the owner, walk from the proposed destination toward the root and reject the operation if the moved ID appears. Also reject a file, missing folder, deleted folder or foreign folder as a parent.

27. **Why is a partial unique index helpful?** It checks name uniqueness only among active siblings. Trashed names can be reused. `NULLS NOT DISTINCT` treats root entries as siblings, and lowercasing makes the comparison case-insensitive.

28. **What are the costs of indexes?** Indexes speed up matching owner, token and expiry fields but occupy disk and require maintenance on writes. Verify benefits with query plans and realistic data before adding more.

29. **What does Flyway do on startup?** It reads versioned SQL migrations, records successful versions and checksums and applies outstanding changes. After migration, Hibernate validates its mapping against the resulting tables.

30. **How do simultaneous uploads avoid exceeding quota?** A shared guard row and the account row are locked before usage is read. A second transaction must wait, then sees the first one's committed usage. Trashed bytes still count.

31. **Why is a database transaction insufficient for file storage?** PostgreSQL cannot roll back an S3 PUT. CloudVault registers a callback that attempts removal after a rollback. A process crash or cleanup outage can leave an orphan requiring reconciliation.

32. **Why queue permanent deletion?** The database transaction removes metadata and inserts the object key into pending_deletes. The worker can retry after a storage failure. If removal succeeds and the worker crashes before clearing the row, it can safely request deletion again on the unversioned local bucket.

**Follow-up practice.** What would you do about quota lock contention? Reserve bytes in a short transaction, upload outside the lock, and finalize the reservation. Persist an expiration and a unique request ID so a retry or crash cannot double-charge the user.

## Authentication, authorization and cybersecurity

33. **How do authentication and authorization differ?** Authentication establishes who made the request. Authorization decides what that identity can do. A valid JWT from another account cannot authorize a private download.

34. **How does Spring Security recognize a user?** The security chain runs `RequestGuard` before username-password authentication. It reads the access cookie, verifies JWT claims, checks the live session and sets a UUID principal on the security context.

35. **Why use BCrypt?** It is a salted, deliberately expensive password hash. Spring's encoder creates a salt and records the work factor in the stored value. Login verifies the candidate using matches. Passwords are limited to 72 UTF-8 bytes because of BCrypt's input limit.

36. **What makes a JWT trustworthy?** The backend verifies its signature using the configured key and expected algorithm. It checks issuer and timestamps, then matches the subject and session ID to a current record. The signed claims are readable, so they contain no password or secret.

37. **Why keep a database session alongside a JWT?** It permits immediate revocation. Logout deletes a session and a password change clears previous sessions. The trade-off is a database query during protected requests.

38. **What happens when the JWT expires?** The client calls refresh with its HttpOnly refresh cookie. The server matches the credential digest and expiration. If successful it returns a fresh access cookie. Concurrent requests in one tab share a pending refresh promise.

39. **How do cookies reduce exposure?** HttpOnly prevents ordinary frontend JavaScript from reading the cookie. Secure requires HTTPS in hosted environments. SameSite Strict limits cross-site transmission. Active scripts on the app origin can still send authenticated requests.

40. **How does the app handle CSRF?** State-changing requests must carry a custom header and an allowed browser origin if present. A cross-origin script needs CORS preflight permission for that header. Spring's origin allowlist contains the configured frontend. Server authentication and authorization still apply.

41. **How are direct object references defended?** File and folder lookups combine resource ID and the authenticated owner. A different owner's ID resolves to a 404. Link revocation checks link ownership as well. Database constraints separately prevent mismatched relationships.

42. **What prevents a malicious filename from becoming a path?** Names are validated and normalized. The storage key always uses an application-generated UUID and fixed prefix. A user-supplied path cannot select another object's key.

43. **How are previews restricted?** HTML and SVG are excluded. Plain text is escaped by React. PDF.js renders on a canvas, and supported images and media use dedicated elements. Binary responses are served as attachments. Untrusted parsers and browser codecs still need updates.

44. **How is a public link different from a download URL?** A share token is exchanged through the application, which enforces expiry, password, revocation and any remaining allowance. A signed storage URL is reusable briefly, so only the ordinary file owner gets one.

45. **Why use a digest for a sharing token?** The token contains 32 random bytes. The service can find the matching digest without keeping the usable secret. Unlike a human password, a uniformly random token does not need a slow password hash. Copying the link is available only at creation.

46. **What are the limitations of request throttling?** The service counts requests in minute windows in process memory. Multiple application instances have independent counters and a proxy may group clients under one network peer. A deployment should also enforce trusted edge limits.

**Follow-up practice.** Can an owner retrieve a lost share token? They must issue a new link and revoke the old grant. A digest is sufficient to validate a presented token and deliberately provides no recoverable copy.

## Cloud storage and architecture

47. **What is object storage?** A bucket holds objects addressed by keys. CloudVault stores bytes in those objects. The visible folder tree is a relational feature and does not require directory operations on storage.

48. **What does S3 compatibility mean here?** The app sends SDK requests for PUT, HEAD, GET, DELETE and signed GETs. Providers may differ in endpoint, region, path style and supported request features. Compatibility must be tested with the target service.

49. **Why use MinIO locally?** It allows private S3-compatible operations inside Docker without a cloud account. A local browser test can verify real bytes and signed downloads. The archived server release is confined to loopback development.

50. **Where does the AWS SDK fit?** `S3Client` performs server-side operations. `S3Presigner` builds ordinary owner download URLs. Both receive region and credential configuration. The local instance uses different server and browser endpoint hosts.

51. **What would change for Cloudflare R2?** Set the account endpoint, auto region, path style, private bucket and scoped credentials. The R2 setting disables chunked uploads in the Java client. Repeat the upload and signed download checks against the hosted service.

52. **What would change for AWS S3?** Choose the bucket region, omit custom endpoints, use the normal addressing mode and supply a narrowly scoped role through the default credential chain when available. Keep public access blocked and verify permissions.

53. **Why generate a signed GET for the ordinary owner after checking metadata?** The server first confirms access and the expected object length. Once authorized, the browser can download the content directly without passing all bytes through the application server.

54. **Can revocation stop an existing download?** It prevents the application from issuing more permissions. A stream that already won its allowance can continue. Previously downloaded content is outside the owner's control.

55. **What is a cold start?** A hosting service may suspend an idle backend. A new request must wait for the JVM, Spring, database connection and other initialization. The UI shows loading and retry states. Background cleanup also waits while the service sleeps.

56. **Why can a free deployment still create costs?** Storage quotas constrain admitted bytes. Traffic, request counts, retained versions, compute and backups are separate resources. Use restrictive registration, provider alerts, budget controls and regular usage checks.

**Follow-up practice.** How would large uploads change the design? Reserve quota before issuing multipart upload permissions, validate final size and ownership on completion, expire unfinished uploads and reconcile unused reservations.

## Frontend, Docker, testing and scaling

57. **What does TanStack Query manage?** It tracks session, item and link query results, loading states and refreshes after mutations. UI-only state such as selection and the current dialog stays in React.

58. **How does search work?** After a short debounce the workspace filters active items for a case-insensitive name match. Type filtering and sorting run locally. The account item cap bounds this work. A much larger inventory needs indexed server-side search.

59. **Why use XMLHttpRequest for uploads?** Its upload progress events and abort support make per-file progress and cancellation straightforward. If a cancellation reaches the server after commit, the user may still see the completed file on refresh.

60. **How does responsive design work?** The sidebar becomes a native dialog drawer. Container queries hide lower-priority columns and put size and date below the name. Small screens use an up-folder control. Theme tokens apply across pages.

61. **What does Docker Compose provide?** It defines the application network, two persistent data volumes, four services, health checks and startup dependencies. Java connects to db and minio by service name. The browser uses loopback URLs.

62. **Why use multi-stage Docker builds?** Build stages contain the JDK, wrapper or Node compiler. Runtime stages receive only the packaged JAR or static frontend assets and their runtime. The application services use non-root users.

63. **What does the CI workflow verify?** It installs locked frontend dependencies, runs lint and tests, builds both projects, launches Compose and runs Playwright. The workflow is defined locally. A hosted GitHub Actions execution requires a connected repository.

64. **How do the testing layers complement each other?** Vitest checks browser components and session logic. MockMvc calls Spring through its HTTP dispatch layer. Testcontainers supplies real PostgreSQL. Mockito can force storage failures. Playwright verifies the integrated UI and real MinIO.

65. **How does the concurrency test prove its claim?** Two threads synchronize at a barrier. Each submits six bytes to an account with ten bytes available. The test checks one successful upload, one 413 rejection and a final usage of six bytes. A single test exercises the race but is no substitute for load testing.

66. **How do you prove a download is correct?** The end-to-end test checks file metadata with SQL, verifies the corresponding object on MinIO, fetches a signed URL without cookies and compares the buffer to the original. It also checks an unsigned request and another account's private access are denied.

67. **Which bugs did integration tests expose?** A failed session refresh used to detach the active query and leave the login skeleton visible. The production web server also served the PDF worker with a binary MIME type. Narrower cache cleanup and an explicit worker MIME rule resolved them.

68. **What would you improve first for scale?** Replace long-held upload locks with durable reservations, move sorting and filtering to paginated SQL, precompute thumbnails, add reconciliation and monitor retries. Introduce distributed rate controls and storage scanning before a public multi-tenant launch.

**Follow-up practice.** Which performance figures can you quote? Report measured local checks with their conditions. The test suite verifies functional outcomes. Claim throughput, latency or availability only after repeatable benchmarks and monitoring.

## Privacy and secure exchange

69. **Why AES-256-GCM?** The browser authenticates the encrypted bytes along with context such as the file UUID. If the tag check fails, Web Crypto rejects decryption. CloudVault refuses to save the resulting download. This still requires the correct key and a trustworthy browser.

70. **How does the same passphrase work on another device?** The server sends the public 32-byte salt and verifier. PBKDF2-HMAC-SHA-256 performs 600,000 iterations in the browser to reproduce the key. The client opens the verifier to check the key. The server never receives the vault passphrase. A weak phrase can still be guessed offline.

71. **What is the difference between salt and IV?** One salt personalizes key derivation per vault. Each AES-GCM operation needs a fresh IV under that key. The app draws 12 random bytes separately for the verifier, names and bodies. PostgreSQL retains IV reservations even after deletion.

72. **What do you authenticate alongside the ciphertext?** The format version, owner, file UUID and name or body role are encoded as additional authenticated data. A name moved into the body slot or onto a different item fails verification. Replaying an older valid version of the same envelope is a separate problem.

73. **Why does a 1,000-byte file use 1,028 bytes in the vault?** The object includes its 12-byte IV and a 16-byte tag. An observer can infer the content length. The name has a separate envelope in PostgreSQL. The client releases its in-memory key on lock. Browser memory erasure cannot be guaranteed.

74. **How does SHA-256 find a renamed duplicate?** The Java digest stream reads content only. The server compares owner, length and digest and returns a duplicate warning with an existing name and location. A digest is an equality fingerprint. It offers no confidentiality. Sharing hashes across users could leak who has a file.

75. **What does keeping two copies save?** Two logical 5 MiB files can point to one 5 MiB object. The meter reports 5 MiB saved. A skipped upload creates no second entry, so it adds no savings. Independently encrypted vault files never enter this calculation.

76. **What happens if a purge races another upload?** Both operations acquire the owner lock. If the copy commits first, the trigger keeps the key with a positive reference count. If purge wins, the upload sees no reusable key and writes a fresh object. The cleanup job only deletes keys whose final reference was removed.

77. **Why is reading a counter and then saving it unsafe?** Two clients might both read one remaining allowance. `Links.reserve` puts the condition and increment in one PostgreSQL update. Affected row count one grants the transfer. Zero denies it. Test the invariant by racing multiple requests for one slot.

78. **When is a download charged?** Password, item and object length checks happen first. The server commits the reservation before returning the attachment. Client disconnects consume the allowance. This prevents retrying interrupted requests to get free partial reads.

79. **Why disable preview for a limited link?** A preview can contain the entire file. A reusable signed URL could also be fetched repeatedly without consulting the counter. The application denies those routes and streams protected downloads itself. Expiry cannot erase previously received bytes.

80. **What can a guest learn from a file request?** Title, description, expiry, formats, size limit and whether a password is required. A successful submission gets an empty response. Folder IDs, listings, existing names, history and download capabilities stay private. Type signatures and text checks still leave malware risk.

81. **How do you keep submission counts correct?** The request row is locked after quota and owner locks. The guarded increment, accepted item, history and activity event share a transaction. A quota failure rolls the counter back. Pausing blocks future submissions without removing earlier items.

82. **Why do failed sign-ins need special transaction handling?** Throwing a normal runtime exception would roll back the event. Only the dedicated invalid-credentials exception allows the audit insert to commit. The user gets the same rejection for an unknown account, which has no owner to log against.

83. **How much can the activity log prove?** It shows server operations, including authorizations. A device label is a guess based on request headers. Browser-only unlock attempts never reach the server. The table is useful for review but a privileged database operator can modify it.

84. **How do you export safely?** The query always includes the authenticated owner and the same filters as the timeline. It quotes fields, escapes quotes and protects formula-like prefixes. The export includes ordinary names and dates, so users should store it privately.

**Follow-up practice.** Draw the request flow for a password-protected single download. Identify the line where the server commits the decision and explain an interrupted transfer. Then draw a vault download and identify the only component that ever has the decryption key.
