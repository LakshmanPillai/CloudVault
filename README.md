# CloudVault — Privacy-First Cloud Storage & Secure File Exchange Platform

CloudVault is a personal cloud storage and file sharing application built with Java 21, Spring Boot and React. PostgreSQL records ownership, organization and access grants. Private S3-compatible storage holds the file bytes. The complete local stack runs through Docker Compose.

![CloudVault Home with recent folders and files](docs/screenshots/home.png)

## What you can do

- Register, sign in, change your name or password, sign out and choose a persistent light or dark theme.
- Upload one or more files by picker or drag-and-drop. See progress, cancel a transfer and monitor actual storage usage.
- Create nested folders, rename and move items, search, sort, filter, star and select multiple items. Switch between a table and a thumbnail grid.
- Preview images, PDFs, text and browser-supported audio or video. Download private objects under the display name.
- Keep sensitive files in **Private Vault**. Set a separate passphrase, encrypt files and names locally with Web Crypto, then unlock to decrypt a download. Lock manually or let five idle minutes lock the vault. **A forgotten vault passphrase cannot be recovered.**
- Create expiring links with optional passwords, limited downloads (1, 3, 5, 10 or custom), remaining counts and immediate revocation for future authorizations.
- See duplicate names and locations before committing an identical ordinary upload. Skip it or keep another reference. The sidebar shows actual object bytes saved.
- Collect files through **File Requests**. Pick a folder and constrain the type, size, deadline, password and number of submissions. Review history without giving guests read access.
- Search **Activity Center** by event, file or device. Filter by type and date and export the matching rows as CSV.
- Move trees to Trash, restore them or permanently delete them. Trash counts toward the quota until purged.

## Start on Windows

Install a JDK 21, Node.js 24 or newer, Git and Docker Desktop with Linux containers and Compose. Start the Docker engine. Maven Wrapper is included. From PowerShell in the repository root, run the first command once. It starts the app too.

```powershell
.\setup.bat
```

Open [CloudVault](http://localhost:5176) and choose **Create account**. There is no shared demo password. The setup script finds free loopback ports, creates the ignored `.env` with fresh credentials, installs dependencies, packages the Java app and builds the Docker images. Spring applies migrations and creates the private local bucket. The MinIO source build can take several minutes on first use. Allow internet access to the image registries, Maven Central, npm, GitHub and Go modules.

| Service | Default local address |
| --- | --- |
| Web app | [localhost:5176](http://localhost:5176) |
| API health | [localhost:8086/api/health](http://localhost:8086/api/health) |
| Swagger UI | [localhost:8086/swagger-ui/index.html](http://localhost:8086/swagger-ui/index.html) |
| OpenAPI | [localhost:8086/v3/api-docs](http://localhost:8086/v3/api-docs) |
| PostgreSQL | 127.0.0.1 port 55432 |
| MinIO object API | localhost port 9100, private bucket, console disabled |

Use the printed URLs if a port changed. Use `.\start.bat` on later visits and `.\stop.bat` to stop the four project containers while keeping data. Re-run setup to rebuild after source changes. Shell equivalents are `sh setup.sh`, `sh start.sh` and `sh stop.sh`. See [manual Compose commands and troubleshooting](docs/DEPLOYMENT.md).

## Using the workspace

Click the file name to open a preview, the row to display details, or checkboxes for multi-selection. Right-click or use the ellipsis for actions. Press **Ctrl+K** to focus search, **Delete** to open a confirmation for selected items, and **Escape** to dismiss a dialog. On phones the menu opens navigation and a parent link appears above a nested folder.

| My Files | Dark theme |
| --- | --- |
| ![Files table](docs/screenshots/files.png) | ![Dark theme](docs/screenshots/dark.png) |
| **Grid** | **Sharing** |
| ![Thumbnail grid](docs/screenshots/grid.png) | ![Sharing dialog](docs/screenshots/share-dialog.png) |

[Sign-in](docs/screenshots/login.png) · [Public preview](docs/screenshots/public-share.png) · [Tablet](docs/screenshots/tablet.png) · [Tablet dark](docs/screenshots/tablet-dark.png) · [Mobile](docs/screenshots/mobile.png) · [Mobile dark](docs/screenshots/mobile-dark.png)

[Private Vault](docs/screenshots/private-vault.png) · [Protected sharing](docs/screenshots/limited-dialog.png) · [Duplicate warning](docs/screenshots/duplicate-warning.png) · [Request portal](docs/screenshots/request-portal.png) · [Activity Center](docs/screenshots/activity.png)

Screenshots come from a real Chrome run with temporary users and sample uploads. A new account starts empty.

## How it is built

```mermaid
flowchart LR
  UI[React and TypeScript] -->|same origin /api| Proxy[Nginx]
  Proxy --> API[Java 21 and Spring Boot]
  API -->|JPA and Flyway| SQL[(PostgreSQL)]
  API -->|AWS SDK v2| Objects[(Private MinIO)]
  UI -->|ordinary owner download only| Objects
```

| Layer | Technologies and decisions |
| --- | --- |
| Browser | Web Crypto, React 19, Vite, TypeScript, Tailwind CSS, Inter, Lucide, React Router, TanStack Query, React Hook Form, PDF.js |
| API | Spring Boot 3.5, Spring Web, Spring Security, JWT, Bean Validation, Spring Data JPA, JDBC, Hibernate, springdoc |
| Data | PostgreSQL 17, Flyway, AWS SDK for Java v2, private MinIO locally |
| Tooling | Maven Wrapper, Docker Compose, Nginx, GitHub Actions |
| Tests | JUnit 5, Mockito, MockMvc, Testcontainers, Vitest, React Testing Library, Playwright and axe |

[Architecture and request flows](docs/ARCHITECTURE.md) · [Schema and ER diagram](docs/DATABASE.md) · [API reference and example](docs/API.md)

## Configuration

[Local template](.env.example) · [Production template](.env.production.example) · [Vite example](frontend/.env.example)

- `DB_URL`, `DB_USERNAME` and `DB_PASSWORD` configure JDBC. Compose uses its internal database host. Persistent volumes are `database` and `objects` in the cloudvault project.
- `JWT_SECRET` and `JWT_SECONDS` configure signing and access lifetime. `FRONTEND_ORIGIN` controls browser writes and generated sharing links. `BACKEND_URL` is the host URL for Vite and startup messages.
- `STORAGE_PROVIDER`, `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_BUCKET`, `STORAGE_PATH_STYLE` and the two storage credentials configure the adapter. `PRESIGN_SECONDS` defaults to 60.
- Local defaults are 25 MiB per upload, 100 MiB per new account, 1 GiB globally, 1,000 items per account and 50 registrations. Set `MAX_USERS=0` to close registration. The service limits retained sharing records to 500 per account.
- Preserve the generated local file with its volumes. Never commit credentials, paste signed URLs into logs or put secrets into frontend build variables.

For frontend development, keep the Compose backend, database and MinIO running. Stop only the frontend with `docker compose stop frontend` and run `npm run dev` inside frontend. Vite proxies the API to the local backend. Stop Vite before starting the Compose frontend again.

## Tests and continuous integration

With Docker running and frontend dependencies installed, use PowerShell from the project root.

```powershell
Set-Location backend
.\mvnw.cmd -B -ntp verify
Set-Location ..\frontend
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run e2e
Set-Location ..
```

The browser test requires the running local stack, Chrome and developer database access through Compose. It creates temporary test accounts, uploads fixtures, refreshes the screenshot folder and removes its own test records. The Java suite uses an isolated PostgreSQL container. The [workflow](.github/workflows/ci.yml) defines the same checks and Docker builds on GitHub. See the [actual local results](TEST_REPORT.md) and [development log](DEVELOPMENT_LOG.md).

## Security and deployment scope

Private operations check authenticated ownership. Passwords use BCrypt. HttpOnly cookies carry the session credentials, and PostgreSQL holds refresh and share digests. The app applies a custom write header and strict origin rules. A public download passes through Spring. An atomic PostgreSQL update consumes the allowance before the transfer starts. Interrupted transfers count. A recipient can keep downloaded bytes. Only authenticated owners of ordinary files get short-lived storage URLs.

Ordinary and requested files are readable by the server. The separate vault encrypts names and bytes. Object length, timestamps, ownership and encrypted name length remain visible. Use a strong independent passphrase, HTTPS or localhost and a trusted device. A compromised client can read unlocked data. Upload checks cannot guarantee a file is harmless. CloudVault has no antivirus or email password recovery. See [security boundaries and consistency limitations](docs/ARCHITECTURE.md).

The [deployment guide](docs/DEPLOYMENT.md) covers Vercel, Render, Neon, Cloudflare R2 and optional AWS S3. The tested environment uses **local MinIO**. Public deployment requires independent credentials, a real rewrite destination, HTTPS, current plan checks and validation against the actual provider. No cloud or CI deployment is claimed.

## Prepare for an interview

- [Beginner walkthrough and three-day plan](docs/PROJECT_WALKTHROUGH.md)
- [Project-specific interview questions and follow-ups](docs/INTERVIEW_PREPARATION.md)
- [Résumé bullets and two spoken introductions](docs/RESUME.md)
