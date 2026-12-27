# Browsing-only deployment: Vercel + Render Free + Neon

Execution remains OFF. No Redis, Judge0, workers, AWS credentials or runtime
manifests are required for browsing/auth/profile. These instructions prepare a
deployment; no hosted database was contacted or deployed during verification.

## Verified release and remaining gate

Next.js and eslint-config-next are pinned to **15.5.31**, the official December
2026 patched 15.x maintenance release. Node 24 and pnpm 10.28.0 are used. The
patched frozen-lockfile production build passed, including lint/types and 14
pages; 211 frontend tests passed. Run/Submit guards, quotas and judging semantics
are unchanged. The closed Run queue now avoids eager BullMQ construction.

The production dependency gate is **GO for this browsing configuration**. All
33 original advisories have a path/version/shipping/reachability assessment in
[DEPENDENCIES.md](DEPENDENCIES.md). Compatible fixes remove 31 npm findings;
the unsuppressed audit still exits 1 for Zod high and cron-parser moderate,
whose vulnerable parsers are not reachable here. The actual Monaco CDN version
and its remaining inactive template-mode advisories were checked separately.
There are zero remaining applicable critical/high findings. No major Zod or
cron-parser override, advisory suppression or execution activation was used.
Account setup and actual hosted smoke checks below are still mandatory; this
does not certify unrelated future features, libraries or provider execution.

## Minimum account-specific values

1. Stable production Vercel URL, e.g. `https://YOUR-PROJECT.vercel.app`.
2. Exact Render API URL, e.g. `https://YOUR-API.onrender.com`.
3. Neon project/branch, PostgreSQL **16**, direct endpoint, database, owner role
   and password. Runtime role `cc_app` is created by the grant procedure below.
4. Google Web OAuth client ID, identical on frontend and API, with the exact
   stable Vercel origin added to Authorized JavaScript Origins. This application
   exchanges frontend ID tokens: do not invent an OAuth callback route. Configure
   consent/testing/publication and authorized users in Google Console.
5. Brevo transactional-email API key and an approved sender. Set
   `MAIL_TRANSPORT=brevo`, `BREVO_API_KEY=<SECRET>` and
   `MAIL_FROM=CodeCadence <YOUR-VERIFIED-SENDER@gmail.com>` in Render. Verify the
   exact sender in Brevo and confirm transactional sending is enabled for your
   account; an arbitrary Gmail address is not automatically authorized. The key
   is a Brevo API key, not an SMTP key or Gmail password. No SMTP settings are
   required for Brevo. A paid website domain is not required by cookie/CSRF
   design; provider verification, deliverability and sending allowances remain
   account-specific. Do not disable email verification if mail is unavailable.
6. `TERMS_VERSION` and `PRIVACY_VERSION`: stable identifiers for your published
   policy revisions. These are required by registration and Google onboarding.

Free account quotas, SMTP limits and Neon backup/PITR retention are account
values to confirm privately, not guaranteed free production entitlements.

## Same-origin proxy, cookies and CSRF

Set Vercel `NEXT_PUBLIC_API_URL=/api/v1` and server/build variable
`API_PROXY_ORIGIN=https://YOUR-API.onrender.com`. Next rewrites only
`/api/v1/:path*` to that fixed HTTPS Render origin. No request header, query or
body selects the upstream. Do not configure a redirect instead of a rewrite.

Set Render `FRONTEND_URL=https://YOUR-PROJECT.vercel.app` exactly (no slash).
The browser sees a same-origin request and sends `Origin` and fetch metadata
for the Vercel site. The API retains its exact-origin CORS and CSRF guards.
The API's host-only `__Host-codecadence_session` Set-Cookie passes back through
the proxy without a Domain attribute, so the browser associates it with the
Vercel HTTPS origin. Secure, HttpOnly, Path=/ and SameSite=Lax are unchanged.
There is no SameSite=None or wildcard-origin workaround. API responses,
including errors, are `Cache-Control: private, no-store` at origin and proxy.

Use the stable production domain only. Preview deployments are not automatically
trusted. Do not add *.vercel.app to CORS or CSRF. API secrets are never NEXT_PUBLIC
variables. Render's direct URL remains public; browser cross-site mutations are
rejected, but CORS/CSRF are not general bot protection. Confirm authentication,
mail/signup abuse controls and platform limits before inviting public traffic.

## 1. Prepare a clean release locally (no deployment)

Use the existing history-free source exporter. Do not push the historical repo.
The exporter includes the current manifest, lockfile, TLS/closed-queue fixes and
deployment files; it excludes operational env files and unrelated dirty edits.

```powershell
Set-Location D:\CodeCadence
$export = node .\scripts\production\export.mjs | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Source export failed' }
$sourcePath = $export.destination
$clientPath = "$sourcePath\infrastructure\managed\neon-client.sh"
$releaseImage = 'codecadence-browse-api:15.5.31'
docker --context desktop-linux build --target managed-api -f "$sourcePath\infrastructure\production\Dockerfile.api" -t $releaseImage $sourcePath
if ($LASTEXITCODE -ne 0) { throw 'API release build failed' }
```

The exporter places the approved vercel.json at apps/web and covers it in the
source hash/secret scan. Do not modify the verified upload tree. Do not include
.git, .dev-runtime, backups or private config in a new source-only import.
Historical credential revocation remains a separate unresolved obligation.
No push or deployment is authorized by running these preparation commands.

## 2. Neon identity, migrations and permissions

Create/configure only the separately approved application Neon target. Never
use the Judge0 PostgreSQL service or an existing development database. Choose
PostgreSQL 16 and keep application roles separate from the owner role. Use the
direct `*.neon.tech` endpoint, not `-pooler`, for maintenance.

Copy `neon-owner.env.example` to a **private directory outside the export** and
fill the exact endpoint, database and owner credentials from Neon Console.
DB_HOST and NEON_EXPECTED_HOST must agree; likewise database and role pins.
The file is not an application dotenv file; Docker supplies its values directly
to an explicit maintenance process. Do not print it or put secrets in arguments.

The maintenance image uses verified TLS/system CA roots. It disables automatic
extension installation, synchronization and startup migrations. Identity and
receipt checks occur on the same QueryRunner/connection before DDL; required
extensions are uuid-ossp, citext and pg_trgm. A database advisory lock serializes
these maintenance operations. Migration execution is transactional and uses the
authoritative registry. Partial/unknown catalogs fail closed instead of backfill.

```powershell
$ownerEnv = 'C:\PRIVATE\codecadence-neon-owner.env'
# READ ONLY: no migration table or extension is created by status.
$statusText = docker --context desktop-linux run --rm --env-file $ownerEnv --entrypoint node $releaseImage ops/maintenance-neon.mjs status
if ($LASTEXITCODE -ne 0) { throw 'Neon identity/permission/receipt preflight failed' }
$status = $statusText | ConvertFrom-Json
$oid = [string]$status.databaseOid
$receipt = [string]$status.receiptSha256
# Confirm the printed non-secret identity against the selected Neon branch.
$status
```

Before mutation, suspend any API using this target and close other owner SQL
sessions. Confirm a recoverable Neon restore point or private pg_dump backup
under your account's retention policy. No destructive down migration is used
as a backup. If backup/permission/identity verification fails, stop here.

For a local backup, use a private directory **outside** the source export. The
PostgreSQL client uses verified TLS and writes binary data directly to a bind
mount (PowerShell 5.1 stdout redirection is not safe for binary pg_dump output):

```powershell
$backupRoot = 'C:\PRIVATE\codecadence-backups' # existing access-controlled parent
$backupDir = Join-Path $backupRoot ([guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $backupDir -ErrorAction Stop | Out-Null
$backupFile = 'pre-migration-' + (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss') + '.dump'
docker --context desktop-linux run --rm --env-file $ownerEnv --mount "type=bind,src=$clientPath,dst=/ops/neon-client.sh,readonly" --mount "type=bind,src=$backupDir,dst=/backups" --entrypoint sh postgres:16.2 /ops/neon-client.sh dump
if ($LASTEXITCODE -ne 0) { throw 'Backup failed' }
Move-Item -LiteralPath "$backupDir\backup.dump" -Destination "$backupDir\$backupFile"
```

Use a new empty private backup directory per operation so backup.dump cannot
overwrite an existing backup. Restrict/encrypt stored backups before real user
data exists. A restore must be verified on a separately approved recovery target,
using its own pinned endpoint/credentials and `pg_restore --exit-on-error
--single-transaction --no-owner`, never over the original live database.

```powershell
# EXPLICIT MUTATION, only against the approved fresh Neon database:
$afterText = docker --context desktop-linux run --rm --env-file $ownerEnv -e "NEON_EXPECTED_DATABASE_OID=$oid" -e "NEON_EXPECTED_RECEIPT_SHA256=$receipt" -e NEON_OPERATION_APPROVAL=APPROVED_FRESH_NEON_INITIALIZATION --entrypoint node $releaseImage ops/maintenance-neon.mjs migrate
if ($LASTEXITCODE -ne 0) { throw 'Migration failed or outcome unresolved; run read-only status before any retry' }
$after = $afterText | ConvertFrom-Json
if ($after.pending.Count -ne 0) { throw 'Migration registry/receipt disagreement' }
$receipt = [string]$after.receiptSha256
# Fresh-only catalog seed: one published problem, all statistics zero.
docker --context desktop-linux run --rm --env-file $ownerEnv -e "NEON_EXPECTED_DATABASE_OID=$oid" -e "NEON_EXPECTED_RECEIPT_SHA256=$receipt" -e NEON_OPERATION_APPROVAL=APPROVED_FRESH_NEON_INITIALIZATION --entrypoint node $releaseImage ops/maintenance-neon.mjs seed-catalog
if ($LASTEXITCODE -ne 0) { throw 'Fresh seed failed; do not reset populated data' }
```

Create the least-privilege runtime role **once**, using psql's hidden password
prompt. Store the new `cc_app` password in Render secrets. It is never a Vercel
variable. The script refuses an existing role rather than resetting credentials.
Only this approved database is touched; there is no automatic role creation at
application startup. Keep the API suspended until grants verification completes.

```powershell
$grantsPath = "$sourcePath\infrastructure\managed\neon-grants.sql"
$count = [string]$after.applied.Count
$pgClient = 'postgres:16.2'
docker --context desktop-linux run --rm -it --env-file $ownerEnv -e "NEON_EXPECTED_DATABASE_OID=$oid" -e "NEON_EXPECTED_MIGRATION_COUNT=$count" --mount "type=bind,src=$clientPath,dst=/ops/neon-client.sh,readonly" --mount "type=bind,src=$grantsPath,dst=/ops/neon-grants.sql,readonly" --entrypoint sh $pgClient /ops/neon-client.sh grants
if ($LASTEXITCODE -ne 0) { throw 'Runtime role creation failed; inspect with owner before retrying' }
```

The same endpoint/database/role/OID and migration-count checks run before grant
DDL. `cc_app` gets CONNECT, schema USAGE, table CRUD and sequence USAGE/SELECT;
no superuser, role creation, DB creation, bypass-RLS or schema creation. It cannot
read/write migration receipts. Default privileges cover future owner-created
application tables, not owner credentials. Verify from a separate TLS cc_app
session that table SELECT works and the following are false:

```sql
SELECT current_user,
       has_schema_privilege(current_user,'public','CREATE') AS must_be_false,
       has_table_privilege(current_user,'public.migrations','SELECT') AS must_be_false,
       has_table_privilege(current_user,'public.migrations','INSERT') AS must_be_false;
SELECT rolcreatedb, rolcreaterole, rolsuper, rolbypassrls
FROM pg_roles WHERE rolname=current_user;
```

## 3. Render Free API settings

Use `infrastructure/managed/render.yaml` from the clean source import. Repository
root `.`, Dockerfile `infrastructure/production/Dockerfile.api`, context `.`,
Free, Singapore (or nearest mutually supported region), auto-deploy **OFF**,
health `/api/v1`. Image default starts `node ops/managed.mjs api`; do not replace
it with a legacy queue entry point. Render sets PORT; production binds 0.0.0.0.

Enter `api.env.example` values in the dashboard: production, DISABLED, verified
Neon TLS with cc_app credentials, exact stable Vercel FRONTEND_URL, Google ID,
Brevo API key/verified sender and policy versions. All execution flags stay false. **Do not supply Redis or
Judge0 variables, owner credentials, runtime manifests or AWS keys.** No shell,
pre-deploy migration or bootstrap seed is required on the free service.

Free services sleep after 15 minutes and can cold-start for about a minute.
Warm the API with an ordinary browser/read-only request when testing auth;
never auto-retry authentication or execution POSTs to conceal a cold start.
Public browsing does not imply continuous availability or an SLA.

### Mail transport and failure behavior

The API sends the existing verification/reset subject, text and HTML through
`POST https://api.brevo.com/v3/smtp/email` with the `api-key` header. The endpoint
is fixed; redirects are rejected. Each send has a 10-second timeout and is
attempted once. HTTP 201 confirms provider acceptance, not inbox delivery.
Response bodies, keys, tokens and message bodies are never logged. Safe failure
codes distinguish rejection, timeout and uncertain outcomes. Timeouts, network
errors and 5xx responses can mean a message was accepted: do not blindly retry
the POST. Check Brevo's private transactional logs; a user can explicitly request
a resend/reset using the existing flows. Delivery failure does not undo a
committed account or token, and existing generic anti-enumeration responses,
24-hour verification and 30-minute reset expiry are unchanged.

For local development, select `MAIL_TRANSPORT=smtp` and supply `MAIL_HOST`,
`MAIL_PORT`, `MAIL_USER`, `MAIL_PASSWORD` and `MAIL_FROM`. Existing local setups
without the selector retain SMTP as the compatibility default; managed Render
startup requires an explicit selector. Production SMTP retains TLS enforcement.
If choosing SMTP on Render Free, use a provider supporting STARTTLS 2525 because
the runbook's SMTP restrictions still apply; SMTP is not used by the Brevo path.

Render changes: add `MAIL_TRANSPORT=brevo`, secret `BREVO_API_KEY`, approved
`MAIL_FROM`, and published `TERMS_VERSION`/`PRIVACY_VERSION`; SMTP variables can
be removed for this transport. Keep the existing frontend origin, Neon TLS and
all execution-off settings. Redeploy **Render only** for this mail change;
Vercel needs no Brevo key or new variable. Never put the key in `NEXT_PUBLIC_*`.

API contract: [Brevo transactional email](https://developers.brevo.com/reference/send-transac-email).

## 4. Vercel settings

Use a new source-only project, Root Directory `apps/web`, Next.js preset, Node
24.x, include source outside root ON. The copied vercel.json sets exact pnpm
10.28.0 frozen installation and the reviewed-version/proxy build check. Leave
Output Directory at the framework default. Set only:

```dotenv
NEXT_PUBLIC_API_URL=/api/v1
NEXT_PUBLIC_GOOGLE_CLIENT_ID=YOUR_GOOGLE_WEB_CLIENT_ID.apps.googleusercontent.com
API_PROXY_ORIGIN=https://YOUR-API.onrender.com
```

Use the stable production project domain and configure the exact same value in
Render and Google. Do not activate arbitrary previews for authentication. No
custom API proxy function, new framework, Redis REST token or browser AWS key
is used. Keep rewrite caching disabled; the application also returns no-store.

## 5. Hosted smoke checks and rollback

After separately approved deployment, verify through the Vercel origin:
login -> /auth/me -> refresh -> problem workspace -> profile -> logout. Confirm
Set-Cookie Secure/HttpOnly/host-only/Lax, no response caching across two accounts,
same-origin request headers, rejected missing/foreign Origin and cross-site
mutations. Submit and Run must return 503 (not quota exhaustion) and leave quota
rows, attempts, outbox and submissions unchanged. Check email verification and
reset delivery with the approved Brevo sender and private API key. These account-specific hosted
checks cannot be claimed complete from a local fixture.

Rollback: keep all execution flags false, suspend Render/public promotion if
authentication fails, and roll back only to a known patched browsing release
compatible with the same schema. **Never roll back to Next 15.1.6.** Do not run
migration:revert or down migrations on populated Neon data. Failed transactional
migrations roll back; after a lost response, use authoritative status receipts
before retrying. If schema/data recovery is necessary, restore a reviewed backup
or Neon restore point into a separately approved recovery branch, verify it,
then switch endpoint/credentials deliberately. Do not overwrite/delete the
original database. Revoking/disabling a runtime role requires suspended traffic
and coordinated credential handling; this preparation rotates no live secrets.

Sources: [Next December 2026 patches](https://nextjs.org/blog/december-2026-security-release),
[Vercel external rewrites](https://vercel.com/docs/routing/rewrites),
[Neon TLS](https://neon.com/docs/connect/connect-securely),
[Neon roles](https://neon.com/docs/reference/compatibility),
[Render Free](https://render.com/docs/free).
