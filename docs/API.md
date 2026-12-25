# HTTP API

Local base URL is [http://localhost:8086/api](http://localhost:8086/api). See [OpenAPI JSON](http://localhost:8086/v3/api-docs) and [Swagger UI](http://localhost:8086/swagger-ui/index.html) after startup. Routes below are relative to `/api`. All writes require `X-CloudVault: 1`. Use the app or the PowerShell example for cookie-authenticated writes. Swagger is useful for schemas and read calls.

| Method and path | Input or behavior |
| --- | --- |
| GET /health | Public process liveness |
| POST /auth/register | JSON name, email and password. Returns 201, profile and cookies |
| POST /auth/login | JSON email and password |
| POST /auth/refresh | Refresh cookie. Issues another access cookie |
| POST /auth/logout | Invalidates session and clears cookies |
| GET /auth/me, GET /storage/usage | Profile, used bytes, saved bytes from shared objects, quota and maximum upload |
| PATCH /auth/profile | JSON name |
| POST /auth/password | JSON current and password. Invalidates existing sessions |
| GET /items | Owner inventory with parent IDs, timestamps, viewer type, bytes, deletion and star state |
| POST /folders | JSON name and optional parentId |
| POST /files/upload | Multipart field file and optional parentId. A duplicate gives 409 and `duplicate.{name,location}`. To keep a copy, resend with `keepCopy=true` |
| PATCH /items/{id} | Optional name, starred or move=true plus parentId. Null parent moves to root |
| POST /items/{id}/visit | Record access and return the entry |
| GET /files/{id}/preview | Binary attachment, restricted formats |
| GET /files/{id}/download | JSON url for a signed GET |
| DELETE /items/{id} | Trash one file or a subtree |
| POST /items/{id}/restore | Restore a deletion root |
| DELETE /items/{id}/permanent | Purge one deletion root |
| DELETE /trash | Purge all trashed items for the caller |
| POST /files/{id}/shares | JSON hours (1, 24, 168) or expires (UTC instant within a year), optional limit (1–10,000) and password. Returns url once |
| GET /shares | Status, downloads, remaining (null for unlimited), password flag, expiry and file info |
| DELETE /shares/{id} | Revoke by record UUID |
| GET /public/shares/{token} | Metadata with protected names and sizes withheld |
| POST /public/shares/{token}/download | JSON `{}` or `{"password":"…"}`. Returns binary attachment after reserving a download |
| GET /public/shares/{token}/preview | Attachment for unrestricted preview only |
| GET /public/shares/{token}/download | Legacy unlimited, passwordless route. Returns an app URL for GET /public/shares/{token}/content which rechecks eligibility |
| GET /vault | Owner's salt, encrypted verifier and file envelopes, or empty initial state |
| POST /vault | One-time setup with base64 salt and encrypted verifier |
| POST /vault/files | Multipart id (UUID), sealedName (base64) and file (binary envelope) |
| GET or DELETE /vault/files/{id} | Retrieve encrypted bytes or permanently delete |
| POST /requests | JSON title, description (may be empty), folderId, expires (UTC instant), maxBytes, allowed (array), maximum and optional password. Returns url once |
| GET /requests | Owner list including status, submissions and maximum |
| PATCH or DELETE /requests/{id} | JSON `{"active":false}` pauses, true resumes. DELETE permanently revokes |
| GET /requests/{id}/submissions | Owner-only history with submitted filename, size and time |
| GET /public/requests/{token} | Title, description, expires, maxBytes, allowed and password flag only |
| POST /public/requests/{token} | Multipart file and optional password. Success returns 204 without a file ID, path or duplicate information |
| GET /activity | Owner timeline, 25 events per page, newest first. Returns events and more |
| GET /activity/export | CSV attachment with the same filters across pages. Narrow filters if over 10,000 matches |

Both activity routes accept optional `category` (Security, Files, Sharing, Requests, Vault), `from` inclusive, `to` exclusive (ISO instants) and `q` (up to 120 characters of literal text). The timeline also accepts `page` starting at zero. The browser converts inclusive local calendar dates to these boundaries. The authenticated session supplies the owner.

### Access rules

A share password or request password, if supplied, needs at least eight characters and at most 72 UTF-8 bytes. Send it separately from the link. Public downloads consume one allowance **at authorization**, after size and password checks and before streaming. Disconnecting does not refund a download. A protected or capped link cannot use GET download, content or preview. Revocation and expiry block future authorizations while preserving originals and previously received copies.

Upload requests accept one nonempty file at a time, 1–500 submissions, an active destination folder and an expiry up to 365 days away. Allowed values are `pdf`, `png`, `jpg` (including JPEG) and `txt`. Request settings are public to the bearer, even when submission requires a password. The link confers no inventory or read permission.

Example for an existing local account using PowerShell. Credentials stay out of command history. Use the generated backend URL if the port changed.

```powershell
$api = 'http://localhost:8086/api'
$headers = @{ 'X-CloudVault' = '1' }
$credentials = Get-Credential -Message 'CloudVault email and password'
$body = @{ email=$credentials.UserName; password=$credentials.GetNetworkCredential().Password } | ConvertTo-Json
Invoke-RestMethod "$api/auth/login" -Headers $headers -Method Post -Body $body -ContentType application/json -SessionVariable vault
Invoke-RestMethod "$api/items" -WebSession $vault
Invoke-RestMethod "$api/auth/logout" -Headers $headers -Method Post -WebSession $vault
Remove-Variable body,credentials,vault
```

Expected results include 200, 201 for creation and 204 for completed actions without content. Errors normally use a JSON `message`. Invalid input gives 400, missing login 401, origin or registration rejection 403, missing or foreign resources 404, name conflict 409, expired or revoked sharing 410, quota or size limit 413, unavailable preview 415, rate limit 429 and storage outage 503. A reverse proxy can return its own errors. Never forward cookie values, real public tokens or presigned URLs in issue reports.
