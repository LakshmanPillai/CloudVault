# Running and deploying CloudVault

The Compose stack was exercised locally. The online topology is prepared for deployment and has not been provisioned or tested against hosted services. All remote accounts, publication decisions, plan choices and credentials remain with the owner.

## 1. Start locally

1. Start Docker Desktop in Linux container mode. Use a JDK 21, Git and Node 24 or newer. Allow internet access for dependency and image downloads. No separate Maven or Go installation is needed.
2. Run `.\setup.bat` from the project root in PowerShell. The script checks prerequisites, creates an ignored `.env` with random secrets and available ports, runs npm ci and packages Java through the wrapper. It builds MinIO from a pinned source release in Docker, then starts the database, storage, backend and frontend. The first build can take several minutes. Cached layers make subsequent builds quicker.
3. Spring runs Flyway, validates the schema and initializes the local private bucket. Wait for all four health checks. Use the exact printed frontend origin. Loopback ports default to 5176 for the app, 8086 for the API, 55432 for PostgreSQL and 9100 for MinIO.
4. Use `.\stop.bat` to stop CloudVault only. `.\start.bat` reuses images, volumes and secrets. Re-run setup after changing source or dependencies. Equivalent shell commands are `sh setup.sh`, `sh stop.sh` and `sh start.sh`.

Manual Docker fallback from the root on either platform follows.

```sh
node scripts/env.mjs
docker compose config --quiet
docker compose build minio
docker compose up -d --wait db minio
docker compose build backend frontend
docker compose up -d --wait --wait-timeout 240
docker compose ps
```

Use `docker compose logs --tail 100 backend` to diagnose startup. Do not share rendered Compose configuration because it resolves secrets. Keep the original `.env` with its volumes. Randomly regenerating a password will not update an initialized PostgreSQL volume. The [MinIO source repository](https://github.com/minio/minio) was archived in April 2026. The image here uses its last tagged source release for loopback development. Keep it away from the public internet. Review upstream licensing before redistributing images.

### Upgrading an existing installation

Keep the existing project name, local environment file, database and bucket. Pause writes and back up PostgreSQL and the matching private object data together. Build both application images, stop any older API writer and start the new pair. The V4 trigger assumes every new ordinary file has a physical object record. Do not run a V1 writer against the upgraded schema.

```powershell
docker compose build backend frontend
docker compose up -d --no-build --wait --wait-timeout 240 backend frontend
docker compose exec -T db psql -U cloudvault -d cloudvault -c "select version,success from flyway_schema_history order by installed_rank"
```

Check versions 1–6 and the [reference query](DATABASE.md). V4 imports current object keys, including trash, and computes old digests on demand. Existing links keep their previous expiry and begin without a password or cap. Previously issued storage URLs may still be valid until they expire. Roll back using matching backups and software versions. Avoid volume removal, database resets or editing applied migration checksums.

## 2. Establish the deployment boundary

Create a repository under your account only when you are ready to publish. Check `git status --ignored`, keep real environment files and test logs out of Git, and review your screenshot fixtures. The GitHub Actions workflow verifies builds and tests without any cloud credentials or deployment step.

Plan for one canonical HTTPS app origin. Reserve a Vercel project name and a Render service name. Put **only** the variables from [the production template](../.env.production.example) into the backend's private environment. Fill all blank values. Never reuse the local file or prefix credentials with VITE_. Set `SPRING_PROFILES_ACTIVE=prod`, `LOCAL_SETUP=false`, `SECURE_COOKIES=true` and `FRONTEND_ORIGIN` to the app origin with scheme and no trailing slash. Generate an independent signing secret on a trusted machine, for example with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Transfer the result directly to the provider's secret settings and clear the terminal.

## 3. Create Neon PostgreSQL

1. Create a project and database in a region close to the API. Select PostgreSQL 17 where available. Use the [Neon connection dialog](https://neon.com/docs/connect/connect-from-any-app) to obtain the host, role, password and database name.
2. Set `DB_URL` to `jdbc:postgresql://HOST/DATABASE?sslmode=verify-full`, and put the role and password in `DB_USERNAME` and `DB_PASSWORD` separately. Prefer a direct host for migrations. Ensure the container trusts the provider CA, configuring the JDBC root certificate if necessary. Keep TLS verification enabled.
3. The role must be able to create tables and indexes in this application's schema. Use a dedicated role and database. The API runs Flyway at startup. Back up before upgrading. The connection pool allows six connections and releases idle connections.

## 4. Configure a private object store

For Cloudflare R2, create a bucket in the dashboard. Keep all public development URLs and custom public domains disabled. Create a [bucket-scoped Object Read and Write token](https://developers.cloudflare.com/r2/api/tokens/). Save the S3 access key ID and secret access key to `STORAGE_ACCESS_KEY` and `STORAGE_SECRET_KEY`. Do not substitute the general Cloudflare API token.

Set `STORAGE_PROVIDER=r2`, `STORAGE_BUCKET` to the exact bucket name, `STORAGE_REGION=auto`, `STORAGE_PATH_STYLE=true` and `STORAGE_ENDPOINT` to the HTTPS S3 API endpoint shown for the account, including jurisdiction where applicable. Leave `STORAGE_PUBLIC_ENDPOINT` unset to sign against that endpoint. The SDK client disables chunked PUT encoding [as required for R2](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-java/). Previews, public attachments and encrypted vault transfers travel through the API. Only ordinary authenticated owner downloads use signed browser navigations, so this design needs no permissive bucket CORS.

For AWS S3, create a private general-purpose bucket, enable [Block Public Access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html) and select the region. Set `STORAGE_PROVIDER=s3`, `STORAGE_REGION`, `STORAGE_BUCKET` and `STORAGE_PATH_STYLE=false`. Omit both endpoint variables. Use an instance or task role with the default SDK credential chain on AWS, or narrowly scoped backend credentials. Grant s3:GetObject, s3:PutObject and s3:DeleteObject on that bucket's `objects/*` prefix. Restricted ListBucket can help distinguish missing objects from permission denials on HEAD. If versioning is enabled, configure retention and cost controls for old versions. Changing providers does not migrate existing data. Copy and verify all keys before switching a database with existing records.

## 5. Deploy the API on Render

1. Choose a Web Service from the source repository, Docker runtime, root directory `backend`, Dockerfile `./Dockerfile` and the selected region. Enter the backend variables. Let Render set PORT. The Docker image runs as a non-root user with a percentage-based heap.
2. Configure the health check path `/api/health`. It reports process liveness. Check migration logs and perform a private test upload to validate the database and storage separately. Swagger and OpenAPI are disabled in the production profile.
3. Start with `MAX_USERS=1` for a private demo and register your account before sharing the origin. Set `MAX_USERS=0` to close registration afterward. New accounts inherit `USER_QUOTA_BYTES`. Keep `GLOBAL_QUOTA_BYTES`, `MAX_ITEMS` and `MAX_UPLOAD_BYTES` conservative. The example uses 3 MiB per file to leave room for hosted proxy limits. Multipart request overhead counts at the proxy.
4. Persistent state belongs in Neon and the bucket. Temporary multipart spooling is disposable. Free instances may sleep, and scheduled deletion retries only run while the service is awake. Allow a cold start, then retry the login page if needed.

## 6. Deploy the browser app on Vercel

1. In [vercel.json](../frontend/vercel.json), replace just `https://your-api.onrender.com` with the actual HTTPS Render origin. The path suffix must stay intact. Commit the nonsecret configuration. Use the `frontend` root, Vite preset, `npm ci`, `npm run build` and `dist` output directory.
2. The first [external rewrite](https://vercel.com/docs/rewrites) proxies /api through the frontend origin. The second supports React Router on reload. Keep caching disabled for API traffic and signed URLs. Keep session cookies host-only. No backend secret belongs in Vercel build variables.
3. Match `FRONTEND_ORIGIN` to the deployed canonical URL. The browser should see only same-origin /api requests with the custom header on writes. Verify Set-Cookie propagation, Secure and HttpOnly flags, origin forwarding, no-store responses and HTTPS redirects. A cross-site fetch straight to Render would conflict with SameSite Strict cookies. Preview deployment URLs require their own backend origin configuration.
4. Verify registration, refresh, sign-out, private download, a clean-browser public link and revocation with harmless content. Confirm the bucket itself rejects unsigned access. Inspect the provider's access logs for share-path exposure and configure redaction or restricted retention. Place rate limits at the trusted edge before inviting untrusted traffic. The app's in-memory throttle is per network peer and may group users behind a proxy.

### Privacy and exchange checks

- Serve the app over HTTPS. Web Crypto also works on localhost during development. Protect the frontend delivery pipeline because compromised scripts could inspect unlocked files. Database and object backups cannot replace a lost vault passphrase.
- Proxy `/api` without caching or body logging. Route `/s/*` and `/r/*` through the SPA. Redact these and the corresponding public API paths, query strings, multipart bodies, cookies and signed URLs in every logging layer. The bundled Nginx config disables access logging and suppresses error output for sensitive routes. Keep diagnostic logs private.
- Budget for inbound multipart overhead and outbound API bandwidth. Encrypted bodies add 28 bytes to each file, so the largest vault input is `MAX_UPLOAD_BYTES - 28`. Check the provider's request, response and timeout limits. Maintain private permissions over all `objects/*` keys including `objects/vault/*`.
- RequestGuard limits public API traffic to 120 requests per minute per network peer and authentication writes to 40. These fixed windows reset per instance. Add distributed edge controls for untrusted traffic. The app checks signatures or text encoding, without malware scanning. Use an isolated scanning workflow for public intake.
- Before wider use, set retention and access controls for activity and submission records, add storage reconciliation, and test backups. Verify a wrong password, last-slot race, request revocation, guest read denial and owner-only CSV export after any provider switch.

## Operating costs and limitations

The goal is a small portfolio demo. A zero bill cannot be guaranteed. Review the current plans before activating any service, especially if a billing method is requested. As checked on 22 December 2026, [Render Free](https://render.com/docs/free) describes idle spin-down after 15 minutes and 750 shared instance hours per workspace monthly. [Neon Free](https://neon.com/pricing) lists 100 CU-hours per project and a network transfer limit. [R2 Standard](https://developers.cloudflare.com/r2/pricing/) includes a monthly storage allowance of 10 GB-months with separate request allowances. Verify [Vercel Hobby eligibility](https://vercel.com/docs/plans/hobby) and [fair-use terms](https://vercel.com/docs/limits/fair-use-guidelines) for the intended audience. AWS S3 usage can incur charges. Storage quotas alone cannot bound request volume, bandwidth, compute, object versions or backups. Configure alerts and restrictive spending controls where available.

| Symptom | Check |
| --- | --- |
| First build slow or Go dependency errors | Retry `docker compose build minio` with connectivity to GitHub and Go module servers. Ensure Docker has sufficient disk and memory. |
| Port already taken after installation | Change the affected port and its matching origin, endpoint or JDBC URL in the local file. Restart the CloudVault stack. |
| Login loop or 403 | Check canonical scheme and host, cookie paths, proxy forwarding, X-CloudVault and CORS. Do not mix localhost with 127.0.0.1 in browser URLs. |
| 413 during upload | Compare app limit, actual bytes including trash, pending global cleanup and upstream limits. |
| Signed URL rejected | Check region, endpoint, clock, permissions and expiry. Preserve query encoding and host exactly. |
| 502 or database startup failure | Check provider sleep, TLS trust, database role, migration logs, service memory and correct PORT binding. |
| Preview missing | Test attachment download, verify supported type and inspect worker MIME and CSP. Some media codecs are browser-dependent. |
| Usage appears stuck | Trash retains bytes. Check pending_deletes, storage credentials and the next cleanup run. |
