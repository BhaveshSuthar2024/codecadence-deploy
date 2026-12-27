# Managed-hosting readiness

The supported browsing path is **Vercel frontend -> same-origin API rewrite ->
Render Free API -> Neon PostgreSQL**. Run/Submit, workers and all execution
admission remain disabled. No Redis, Judge0 or AWS credentials are needed for
closed browsing.

- [BROWSING.md](BROWSING.md): exact account values, Vercel/Render settings,
  Neon read-only identity and receipt preflight, explicit migration/seed/grants,
  backups, cookies/CSRF, email requirements and rollback.
- [REDIS-TLS.md](REDIS-TLS.md): the minimum deferred Redis factory/verifier change.
  This is design only; it does not authorize workers or certify Upstash.

## Prepared files

- `render.yaml`: Free Docker API, automatic deployment off, disabled profile.
- `vercel.json`: exact pnpm installation and reviewed-version/proxy build check.
- `api.env.example`, `web.env.example`: dashboard input templates, no secrets.
- `neon-owner.env.example`: private operator-only template; never put owner
  credentials in the API/frontend or upload the filled file.
- `neon-grants.sql`: identity-checked, transactional fresh runtime-role grants
  with an interactive encrypted password operation.
- `neon-client.sh`: PostgreSQL client wrapper with verified TLS and secrets in
  environment only, avoiding Windows shell-command quoting and secret argv.
- `railway.run-worker.json`, `railway.submit-worker.json`, `workers.env.example`:
  prepared command separation only. Managed launch rejects both worker roles.

## Verified locally

Next.js and eslint-config-next **15.5.31**, officially patched in the December
2026 maintenance security release, replace 15.1.6. The frozen production build
passed lint/types and generated all 14 pages. All 211 frontend tests passed.

A real production API started against fresh disposable PostgreSQL 16.2 with a
least-privilege runtime role, **without Redis/Judge0 services or credentials**.
All 16 migrations applied only to that disposable database. Login, restored
session and workspace reads returned 200. Run and Submit returned 503, invalid
CSRF returned 403, and submissions/quota/enqueue attempts/executions stayed zero.
The owned containers/internal network were removed; existing databases were not
accessed.

A local production Next HTTPS rewrite test preserved Origin, Sec-Fetch-Site,
Cookie and host-only Secure/HttpOnly/Lax Set-Cookie headers, returned no-store,
and preserved cross-site rejection. TLS verification stayed enabled with an
explicit local test CA. Actual Vercel/Render cookie behavior still needs the
post-deployment smoke checklist using the real account URLs.

## Readiness limits

The [complete 33-advisory assessment](DEPENDENCIES.md) records compatible fixes
and actual deployed-code reachability. The unsuppressed npm audit now reports
two findings: Zod high and cron-parser moderate, both inapplicable to this exact
browsing path. The separately inspected pinned Monaco CDN also has two
conditional sanitizer findings whose required template mode is never enabled.
Remaining applicable critical/high findings are zero. The dependency gate is
**GO for browsing only**, not worker activation or future schema/scheduler modes.
No advisory ignores, severity filters or unrelated major upgrades were used.

Hosted Neon permissions/migrations, transactional email delivery, Google account settings and
live Vercel/Render smoke tests are pending the operator's account values and
separately approved deployment. No live managed service or AWS was contacted.
No repository history was published, and historical credential revocation is
not resolved by source export.

## Execution hosting remains NO-GO

Upstash documents TCP/TLS, durable storage and optional eviction (must be OFF),
but exact BullMQ/Lua, ACL, cross-connection consistency and resource-identity
requirements remain unverified. Current clients do not support the required TLS
binding. Never substitute REST, plaintext, skipVersionCheck or weaker identity
checks. Existing protected production admission is deliberately closed.

Railway **actual account** limits remain unverified: no authenticated account
access was available. Published Free limits are 3 services/project and 0.5 GB
RAM/service, with $5 monthly usage. Trial/account outbound restrictions must be
checked privately. Planning estimate for two Node/Nest workers is 300-500 MB
combined idle RAM (not measured Railway RSS), roughly $3-$5/month RAM alone if
continuous, plus CPU, egress and Redis commands. Queue polling can prevent sleep;
stop workers explicitly after trustworthy admission closure and drain. The
Rs1,000 total budget is not certified.

Scheduled demos also require supported production capabilities, fresh worker
and provider readiness, global capacity/abuse protection and a server-side
private Judge0 route. Laptop SSM forwarding is not a deployment solution. A
reviewed relay using short-lived workload identity, private networking and mTLS
is a candidate, but no route, IAM credential, tunnel or worker was provisioned.
The current local supervisor cannot attest distributed Render/Railway drains.
Do not stop demo workers/EC2 on an assumed drain or unknown provider work.

Sources: [Next security release](https://nextjs.org/blog/december-2026-security-release),
[Vercel rewrites](https://vercel.com/docs/routing/rewrites),
[Render Free](https://render.com/docs/free),
[Neon secure connections](https://neon.com/docs/connect/connect-securely),
[Railway limits](https://docs.railway.com/pricing/plans),
[Upstash BullMQ](https://upstash.com/docs/redis/integrations/bullmq),
[Upstash consistency](https://upstash.com/docs/redis/features/consistency),
[Upstash eviction](https://upstash.com/docs/redis/features/eviction).
