# Phase 4.1: public deployment preparation

**Historical single-host alternative; current target is [managed browsing](../managed/BROWSING.md). Nothing has been deployed.** Next.js was explicitly upgraded from 15.1.6 to the officially patched 15.5.31 maintenance release. Its production build and frontend regressions passed. The broader dependency audit still has findings; see the managed report before public promotion. These Compose files keep execution closed and are not instructions to provision Oracle resources for the current deployment.

The web entry point allows only the reviewed 15.5.31 release. Do not override it. This release allowlist is not a comprehensive dependency vulnerability scanner.

## Architecture and hosting

- OCI Ubuntu ARM64 host: request an actually available Always Free A1 allocation in the tenancy's home region. Plan for **2 OCPUs / 12 GiB**, not an assumed universal 4/24 entitlement. Oracle currently documents 1,500 OCPU-hours, 9,000 GB-hours, 200 GB combined boot/block and 20 GB object storage for eligible free tenancies; paid-tenancy allowances differ. Capacity is not guaranteed and idle resources may be reclaimed. Confirm the Console's free-eligible label, remaining entitlement, network egress and backup quotas before provisioning. [Oracle allowances](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm), [paid A1 allowances](https://www.oracle.com/cloud/price-list/).
- One PostgreSQL 16 instance, one persistent Redis 7.2 instance, API, standalone Next.js and HTTPS Nginx. ARM-capable public base images are used; AWS Judge0 remains the existing **x86 m7i-flex.large** and must not be copied to ARM.
- Runtime caps: API 768 MiB, web 512 MiB, PostgreSQL 1 GiB, Redis 256 MiB, proxy 128 MiB. Optional worker caps are 512 MiB each. Reserve at least 2 GiB for OS/filesystem caches and additional build headroom. This is a preparation budget, not a measured production capacity claim. The single VM is not HA; maintain off-host encrypted backups.
- Only proxy ports 80/443 are published. SSH is restricted to operator addresses. Do not publish 3000, 3001, 5432, 6379 or Judge0. Cloud firewall and host Docker firewall rules both matter; UFW alone does not reliably restrict Docker-published ports. No Docker socket, AWS credentials or host filesystem is mounted into application containers.
- No paid load balancer, NAT gateway, managed database, always-on AWS tunnel service, Elastic IP or extra instance is required by this template.

## Execution availability and public abuse

Compose fixes `NODE_ENV=production`, `RUNTIME_PROFILE=DISABLED`, both admission flags false, processing/dispatch/reconciliation flags false. The actual runtime service remains injected: Run never selects the unprotected legacy path; Submit keeps its existing permission and quota gate. The backend has **zero execution admission capacity**, including while EC2 is stopped. Polling/history and committed replay handling retain existing semantics; closing a proxy route is not substituted for backend authorization.

Do not change `NODE_ENV` to development, use `PROTECTED_LOCAL`, reuse isolated-test authorization, edit a manifest to invent permission, or start an old unprotected worker. Existing production configuration explicitly rejects admission. `RuntimeAuthority.activateLocal()` does not provide production activation. Enabling a Compose profile does not change that.

Nginx supplies supplemental per-IP API/login/mail-request throttling and site HTTP connection bounds, an exact trusted Origin check for mutations, bounded request bodies, query-free access logs, no upstream request retry, and no public runtime identity endpoint. It preserves normal cookies, backend authorization, CSRF and per-user quotas. It assumes direct DNS to this proxy; do not trust arbitrary X-Forwarded-For or put another proxy in front without an explicit trusted-client-IP configuration. Application audit IPs currently remain the proxy address because Express trust-proxy is not broadly enabled.

**Public judging remains blocked.** Per-user quotas and one worker do not bound global accepted backlog, account farming or session-wide provider cost. Before demos, production admission/processing capabilities, an authenticated remote supervisor fence and durable combined Run+Submit outstanding/session admission budgets must be implemented and tested. Queue concurrency and Nginx `limit_conn` are not outstanding-job limits. Define the global budget against worst-case 50-test submissions, not only HTTP request counts; release only through authoritative terminal paths, preserve idempotent replay and fail closed on uncertainty. No new quota algorithm or public activation bypass is introduced in Phase 4.1.

## Secrets, TLS and authentication

`production.env.example` contains non-secret inputs. Keep its real copy and all secrets outside the exported source. Compose file secrets are **host bind mounts, not an encrypted vault**; protect the host, Docker administration, disk and backups. UID 1000 reads application secrets; database/Redis UID/GID 999 require group access to their own mounted files. Verify IDs against the exact pinned images before use. Administrative PostgreSQL and Redis secrets are not mounted into API/workers. Do not run `docker compose config --environment`, echo secrets, put passwords in argv, or publish raw inspection/log output.

The secret loader reads only explicitly named `/run/secrets/*` files, rejects conflicting inline values and passes one environment snapshot to the existing bootstrap. The bootstrap still never implicitly loads `.env` in production. Environment secrets remain visible to privileged host/container operators; this is not a hardware-secret boundary.

- Use one canonical HTTPS origin, e.g. `https://codecadence.example.com`, both as build-time API origin and backend `FRONTEND_URL`. Changing a `NEXT_PUBLIC_*` value requires rebuilding web.
- Existing production cookies are `__Host-codecadence_session`, Secure, HttpOnly, SameSite=Lax, Path=/ and no Domain. Do not change them to make HTTP tests pass.
- Google currently uses the browser credential/ID-token flow: configure the exact HTTPS **authorized JavaScript origin** and matching public client ID on frontend/backend; the API route is `POST /api/v1/auth/google`. There is no implemented `/auth/google/callback` redirect-code endpoint. Add an OAuth redirect URI only if a future actual flow uses it. Keep the existing COOP popup header. Verify a real consent/login, refresh persistence, logout and CSRF after TLS.
- Configure a verified SMTP sender with SPF/DKIM/DMARC and a low-volume plan. MailService now validates/normalizes the environment port, selects implicit TLS correctly for port 465 and requires TLS with a minimum TLS 1.2 in production. Development fixture SMTP behavior is preserved. Transport-option tests do not establish real delivery or DNS reputation. Never use a local dummy mail password in public production.
- Install real terms/privacy policies, domain ownership, abuse/contact details and email delivery before opening registration. Edge rate limiting supplements, rather than replaces, application abuse review.

## Budget: INR 1,000 TOTAL, not compute-only

`budget.example.json` intentionally leaves fixed costs unknown. Preflight refuses unknown costs or totals above INR 1,000. Use a conservative **planning** INR/USD rate, tax and contingency; this is not a current FX quote. Account for all existing AWS EBS (including stopped instances), snapshots/recovery AMI storage, KMS, ECR, S3/versions, egress, logging, domain amortization, SMTP, OCI and backups. Existing resources were not deleted and their current invoices were not inspected in this phase. See [AWS EBS pricing](https://aws.amazon.com/ebs/pricing/) and [IPv4 pricing](https://aws.amazon.com/vpc/pricing/).

The template budgets only **2 operator-controlled Judge0 hours/month** initially. Reference compute $0.1008/h plus public IPv4 $0.005/h gives $0.2116 for two hours before tax/storage/FX; verify the actual regional rate before a session. Example ONLY: fixed AWS $4/month, OCI 0, domain INR 100, mail/backups 0, contingency INR 150, planning FX 100 and tax factor 1.18 produces **INR 746.97**. Those assumed fixed costs/entitlements are not verified. This does not guarantee the real account fits INR 1,000. AWS budgets are delayed alerts, not an instantaneous hard spending cap. If the real retained-resource floor exceeds budget, do not deploy paid capacity or delete recovery resources without separate approval.

For a strict cash-spend ceiling, enter the entire renewal/prepayment in its billing month rather than spreading an annual domain charge across months. The planning worksheet is not an enforcement mechanism for AWS billing or operator session duration.

## Clean source export (operator workstation; no cloud operation)

```powershell
Set-Location D:\CodeCadence
node --test scripts/production/preparation.test.mjs
node scripts/production/export.mjs
```

The result is a new ignored `.dev-runtime/production-export/<uuid>` directory with a file SHA-256 manifest. It exports approved application files from **HEAD**, plus the specifically reviewed production files, standalone Next config and SMTP hardening. The unrelated Google identity service edit is excluded. It does not copy `.git`, old infrastructure documentation/configuration, tests/build outputs, `.env`, runtime evidence, Terraform state/plans, private files or credentials. A known-local-secret/key/token check rejects unsafe content. A new clean-source release must be created after any other intended application change is committed; this is not a copy of arbitrary dirty working-tree source.

Transfer only that directory (not `D:\CodeCadence`, not history) to `/opt/codecadence/releases/<manifest-sha>`. A clean export does not erase historical Git exposure or revoke credentials. Do not push existing history as a deployment shortcut.

## Exact future deployment procedure — NOT executed in Phase 4.1

The following commands run in **Bash on the selected OCI host**, after separate deployment approval, dependency remediation, native ARM verification, cost assessment and DNS ownership. They are not PowerShell binary-pipeline commands. Install Docker Engine/Compose, Node 24, OpenSSL, Certbot and `age` through reviewed host administration first; do not install unreviewed remote shell scripts.

```bash
set -euo pipefail
set +x
cd /opt/codecadence/releases/REPLACE_WITH_EXPORT_SHA
export CONFIG=/opt/codecadence/private/production.env
export SECRETS=/opt/codecadence/private/secrets
export RUNTIME=/opt/codecadence/private/runtime
sudo install -d -m 0700 -o 1000 -g 1000 /opt/codecadence/private "$SECRETS" "$RUNTIME" /opt/codecadence/private/provider /opt/codecadence/private/backups
cp infrastructure/production/production.env.example "$CONFIG"
chmod 0600 "$CONFIG"
# Edit CONFIG privately: real host/origin/client ID/SMTP, pinned image digests,
# release SHA, reviewed budget JSON and dependency-review lockfile SHA.
# Generate fresh DB/runtime/operator passwords ONCE; never overwrite existing ones.
for name in owner_pg_password app_pg_password redis_password redis_operator_password; do
  test ! -e "$SECRETS/$name"
  (umask 077; openssl rand -hex 32 > "$SECRETS/$name")
done
# Install SMTP secret privately, with no echo/argv. While execution is closed,
# judge0_token may be a fresh non-operational random token; it is NOT AWS authority.
test ! -e "$SECRETS/judge0_token"
(umask 077; openssl rand -hex 32 > "$SECRETS/judge0_token")
# Securely create mail_password using the real verified SMTP credential.
test -s "$SECRETS/mail_password"
sudo chown 1000:999 "$SECRETS/"{owner_pg_password,app_pg_password,redis_password,redis_operator_password,judge0_token,mail_password}
chmod 0440 "$SECRETS/"{owner_pg_password,app_pg_password,redis_password,redis_operator_password,judge0_token,mail_password}
node scripts/production/preflight.mjs "$CONFIG"
# This MUST currently fail; do not bypass the known Next/security/budget gates.
node scripts/production/render.mjs "$CONFIG"
dc() { docker compose --env-file "$CONFIG" -f infrastructure/production/compose.yaml "$@"; }
dc config --quiet
# Build on ARM natively, or use buildx --platform linux/arm64 with equivalent args.
dc --profile maintenance --profile recovery build
```

**Fresh database only:** before starting storage, reject a pre-existing `codecadence-prod_postgres_data` / `codecadence-prod_redis_data` volume unless that exact retained target is explicitly approved. Do not rename the project to hide a collision. Verify the intended Docker context/host, labels, image digests and named-volume ownership; no remote or development database is an acceptable fallback.

```bash
dc up -d postgres redis
PG_CID=$(dc ps -q postgres)
test -n "$PG_CID"
docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}} {{.Config.Image}}' "$PG_CID"
# Require the exact chosen project, service postgres, pinned image and owned volume.
dc exec -T postgres sh -ec 'export PGPASSWORD="$(cat /run/secrets/owner_pg_password)"; exec psql -X -q -A -t -v ON_ERROR_STOP=1 -U cc_owner -d codecadence -c "SELECT json_build_object('\''database'\'',current_database(),'\''role'\'',current_user,'\''version'\'',current_setting('\''server_version_num'\''),'\''systemIdentifier'\'',(SELECT system_identifier::text FROM pg_control_system()))"'
# Privately set EXPECTED_POSTGRES_SYSTEM_IDENTIFIER in CONFIG to the verified ID.
dc --profile maintenance run --rm maintenance migration-status
# Privately set DATABASE_OPERATION_APPROVAL=APPROVED_FRESH_CODECADENCE_DATABASE.
dc --profile maintenance run --rm maintenance migrate
dc --profile maintenance run --rm maintenance grant-runtime
dc --profile maintenance run --rm maintenance seed-catalog
dc --profile maintenance run --rm maintenance migration-status
# Immediately restore DATABASE_OPERATION_APPROVAL=NOT_APPROVED in CONFIG.
node scripts/production/preflight.mjs "$CONFIG"
```

Migrations are explicit, all-in-one TypeORM transactions using the actual 16-class registry; startup never migrates or synchronizes. Maintenance first verifies the exact cluster/database/role/version in a read-only transaction, checks receipt ordering and requires no application clients before mutation. `cc_owner` is the Docker PostgreSQL administrative/migration owner; its secret never reaches the application. `cc_app` is non-superuser without DDL, truncate or receipt-write grants. Existing application passwords are never silently reset.

The new seed is one fresh-install Two Sum problem, four language templates, one approved SAMPLE and zero statistics. It locks the parent and advances the test-set version atomically. A non-empty catalog/submission/progress/statistics database is rejected; rerunning does not overwrite it. **Do not run `database/seed-problems.ts` in production:** it writes fabricated counters and updates existing editorial data. Historical migration version-0 rows are not reclassified/backfilled. No down migration is a routine production rollback.

## HTTPS and website startup

Before DNS/public startup, complete the security blocker above and verify the native closed stack privately. Issue the first certificate while the proxy is not running:

```bash
sudo certbot certonly --standalone --non-interactive --agree-tos \
  --email REPLACE_WITH_OPERATOR_EMAIL -d REPLACE_WITH_PUBLIC_HOST
sudo install -d -m 0700 -o 101 -g 101 "$SECRETS/tls"
sudo install -o 101 -g 101 -m 0400 /etc/letsencrypt/live/REPLACE_WITH_PUBLIC_HOST/fullchain.pem "$SECRETS/tls/fullchain.pem"
sudo install -o 101 -g 101 -m 0400 /etc/letsencrypt/live/REPLACE_WITH_PUBLIC_HOST/privkey.pem "$SECRETS/tls/privkey.pem"
node scripts/production/preflight.mjs "$CONFIG"
dc up -d api web
dc ps
# API health must be DISABLED with both admissions false; no worker is running.
dc exec -T api node -e "fetch('http://127.0.0.1:3001/api/v1/health/runtime').then(async r=>{const x=await r.json();if(x.state!=='DISABLED'||x.admission.run||x.admission.submit)process.exit(1)})"
dc run --rm --no-deps proxy nginx -t
dc up -d proxy
```

Verify externally HTTPS redirect/certificate, login, email verification/reset, cookies, Google consent, onboarding, profile/privacy, workspace, history, wrong-Origin rejection, login/mail throttling and Run/Submit unavailable responses. Internal runtime health is liveness/closed-state evidence, not proof of continuous database health or full protected authorization. No successful Judge0 execution is claimed while closed.

For renewal, configure a reviewed Certbot webroot path to the owned `acme_challenges` volume; use a deploy hook to install the two renewed files with the same restrictive owner/modes, run `dc exec -T proxy nginx -t`, then `nginx -s reload`. Test `certbot renew --dry-run`. This renewal hook/host timer is an operator prerequisite, not installed by these files. Do not expose private keys, use self-signed production certificates or enable HSTS preload before validating renewal.

## Private AWS connectivity — prepared, not activated

Keep the AWS EC2 ingress policy and loopback-only Judge0 listener unchanged. A future approved session can reuse the operator workstation's owned SSM forwarding on 127.0.0.1:2358, then forward it to a **Unix socket** on OCI:

```powershell
# FUTURE SESSION ONLY, after production authorization/capacity/remote-fence work.
# Start through the existing guarded lifecycle CLI, never an AWS console shortcut.
# In a separate owned terminal, with a verified Oracle SSH host key:
ssh -N -T -o ExitOnForwardFailure=yes -o StreamLocalBindUnlink=no -R /opt/codecadence/private/provider/judge0.sock:127.0.0.1:2358 ubuntu@REPLACE_WITH_OCI_HOST
```

The restricted 0700 host directory is mounted only into `provider-relay`, running as the same UID 1000 as the socket owner. The relay listens only on its internal Docker network, preserves the application's real authentication header, never retries upstream POSTs, and publishes no port. Use the existing current deployed credential authority and encrypted historical checks; do not mistake the closed-mode random token for a valid AWS token. If the tunnel is unavailable, fail closed; never auto-start EC2.

There is an important remaining lifecycle gap: the existing Windows supervisor/named-pipe attestation is local, not an authenticated attestation of Oracle processes. Do not spoof a local admission-closed receipt for Oracle. Production activation needs the reviewed remote equivalent and the same drain/ownership checks before an operator can safely stop AWS. No production demo start/stop command is represented as ready until this exists. The `recovery` profile is packaging only; its shipped flags remain false and it grants no permission. Shared future global budgets must span both workers, not be duplicated per service.

## Backups, recovery and shutdown

Daily encrypted PostgreSQL dumps, a matching drained Redis AOF backup, seven daily/four weekly retention targets, and an off-host encrypted copy are the initial policy. Confirm actual storage stays within the assessed budget; do not assume unused free storage elsewhere. A PostgreSQL-only restore cannot reconstruct Run Redis quota/reservation state. Stop admission, settle admitted work/provider attempts, verify drain and then quiesce both data stores before a recovery-point backup. Source code, sessions and profile data are private backup contents.

After all execution is closed/drained (as shipped), stop API/workers and run this on the Linux host, never through a PowerShell 5 binary pipeline:

```bash
dc stop api run-worker submit-worker
umask 077
backup=/opt/codecadence/private/backups/$(date -u +%Y%m%dT%H%M%SZ).pgdump.age
set -o pipefail
dc exec -T postgres sh -ec 'export PGPASSWORD="$(cat /run/secrets/owner_pg_password)"; exec pg_dump -U cc_owner -d codecadence -Fc --no-owner --no-acl' \
  | age -r REPLACE_WITH_OFFLINE_AGE_PUBLIC_RECIPIENT > "$backup.partial"
mv "$backup.partial" "$backup"
sha256sum "$backup" > "$backup.sha256"
dc stop redis
REDIS_CID=$(dc ps -aq redis)
test -n "$REDIS_CID"
# Verify this exact owned container ID/labels before copying its stopped data.
redis_stage=$(mktemp -d /opt/codecadence/private/backups/redis-staging.XXXXXXXX)
chmod 0700 "$redis_stage"
docker cp "$REDIS_CID:/data/." "$redis_stage/"
tar -C "$redis_stage" -cf - . | age -r REPLACE_WITH_OFFLINE_AGE_PUBLIC_RECIPIENT > "$backup.redis.tar.age.partial"
mv "$backup.redis.tar.age.partial" "$backup.redis.tar.age"
sha256sum "$backup.redis.tar.age" > "$backup.redis.tar.age.sha256"
# The raw staging directory is private. Remove ONLY this captured directory after
# off-host ciphertext verification and the isolated restore test are successful.
# Transfer ciphertext/checksums off-host and verify before any retention deletion.
dc up -d redis api
```

Keep the age private key offline. Test decryption, archive listing and full restore into a **new isolated** database/Redis target before accepting backup readiness; never overwrite the existing development or production volume for a restore test. Recreate private credentials/grants, verify all migration receipts and snapshot/attempt/quota consistency, issue fresh resource identities/manifests for any protected recovery, and preserve unresolved-provider evidence. PostgreSQL dumps are consistent snapshots but do not by themselves supply cross-store/PITR guarantees. No automatic retention deletion, restore or backup job was installed or run here.

Normal browse-only shutdown preserves data:

```bash
dc stop proxy web api
# Execution is disabled; no workers/provider work should exist in this release.
dc stop run-worker submit-worker provider-relay
dc stop redis postgres
# NEVER use down -v, volume prune, state edits or force-stop for routine shutdown.
```

Once judging is supported, stopping the website, a worker, a tunnel or a queue is not an outstanding-slot release. Follow the authoritative application/provider drain and lifecycle stop protocol. Roll back application images only against a compatible schema; preserve previous images and encrypted backups. Incompatible migrations require an approved forward correction or isolated restore, not blind `migration:revert`.

## Readiness acceptance

Required before public release: patched/audited frontend dependencies; digest-pinned ARM images and native Argon2/Next/auth tests; real domain/TLS renewal/SMTP; verified fresh production database identity/migrations/seed/grants; secret and cookie/Origin tests; isolated backup restore; actual full-account budget. Before public judging additionally require production capability activation, durable global session/outstanding limits, reviewed Oracle-to-AWS remote admission fence/drain, authenticated tunnel verification and controlled real-provider tests. Existing Phase 3.8 performance comparison remains incomplete and must not be used as a production savings claim.
