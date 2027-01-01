# Closed production runtime: bounded operator smoke activation

Prepared offline, 2026-12-31. This is a candidate extending coordinated release
`55df9611a90b2023a81ef159a943fc62d4fb082e`, not authorization to deploy or run EC2.
The prior closed integration remains successful; its historical reports and
[dated reconciliation](SESSION-RECONCILIATION-2026-12-31.md) are preserved.
The [2027-01-01 complete packaged-image rehearsal](PRODUCTION-SMOKE-RESULTS-2027-01-01.md)
passed 29 checks; this remains offline review evidence, not hosted activation approval.

## What changed

Previously, production admission was rejected by configuration, the only active
authority transition was protected-local, and the authenticated control API had
status/close only. Merely changing flags could not activate production.

The candidate adds POST `/api/v1/internal/execution-control/activate` using the
existing role-specific HMAC format. It is an operator control, not a user route.
Origin/cookie-bearing controls are rejected. The signed body, command nonce and
timestamp must authenticate. The command contains release, API launch, resources,
epoch, expiry and three signed status envelopes; it contains **no account ID**.
The account comes exclusively from the server-owned, manifest-pinned private
policy. Ordinary requests use the existing server-side session identity.

Startup remains RECOVERY_ONLY. An expired pinned policy may be loaded for closed
recovery only; it cannot activate or restore admission. Both configured admission flags are only ceilings;
they do not grant admission. The actual API bootstrap verifies the same DI
resources, ordered migration receipts, schema, provider, release and clients.
An API configured for smoke closes its epoch on startup after validating the
control definitions/schema/privileges. It never resumes an old activation.

Activation requires all three fresh authenticated peer receipts, with matching
role/launch/release/source digest/resources/epoch, challenge nonce, CLOSED fence
version, settled flights, processing readiness and zero application/queue counts.
Receipt observation and request age must be at most 15 seconds and not future
dated. Expiry must be within every signed authorization lease and the API's actual
lease, at most 20 seconds from the request, and before private policy `notAfter`.
The operator client chooses at most 15 seconds and refuses less than eight seconds
of usable lease. No lease/freshness limit is extended.

PostgreSQL serializes OPEN, close and entry against the epoch row lock. Successful
activation consumes its nonce durably; replay cannot reopen or reset budgets.
Only after SQL success does the runtime mint an opaque process-local smoke grant
and transition through ARMED to ACTIVE_PROTECTED. Plain objects do not authorize.
An authenticated failed/ambiguous activation closes locally and attempts durable
closure; SQL expiry independently fences entry. Local close generations also
prevent a delayed activation callback undoing a concurrent close.

## Private policy and account/action scope

`EXECUTION_SMOKE_POLICY_FILE=/etc/secrets/smoke-policy.json` is API-only.
See [the placeholder example](smoke-policy.example.json); it is deliberately not
a usable approval. It contains:

- One explicitly approved immutable internal account UUID.
- `actions: ["RUN", "SUBMIT"]`; each has a fixed durable one-attempt slot.
- `notAfter`: the session testing cutoff as integer Unix milliseconds, no more
  than 30 minutes ahead when validated. Never a string from the example.
- Exactly three role/launch/key records. These are the existing independent
  API/Run/Submit control keys, not new credentials and not rotated by this flow.

The API needs the worker HMAC keys to verify their receipts. Treat this additional
private mount as an operator credential: root/runtime-owned, readable by UID/GID
1000, no world access or group/world write. Keys never enter manifests, public
health, build context, Git, exports, command arguments or ordinary logs. Render's
bounded timestamp-directory mounts are supported: resolved target must remain
under the configured parent and keep the filename. Unsafe escapes, permissions,
file types and substitutions are rejected. Do not chmod managed mounts.

The manifest retains version 2 and adds optional
`operatorSmokePolicySha256` and `operatorSmokeSchemaSha256`. Both are required
only for this opt-in API mode. Account/keys are absent from public readiness;
authenticated status may report action/spent booleans, not account identifiers.
The entire policy is frozen after validation.

Both normal Run and Submit pass the authenticated internal user ID into the
existing admission fence. Missing identity/key, wrong account, expired grant or
wrong action fails before quota, reservation, durable attempt or queue creation.
Normal session verification/onboarding, CSRF, validation, quota, cooldown,
concurrency, judging and finalization remain in force. Supplying owner fields or
headers cannot select the account. Committed owner replays/fingerprint conflicts
remain available through the existing non-mutating lookup while admission closes.

## Durable smoke budget and recovery semantics

This is an **at-most-one admission attempt per action**, separate from ordinary
quotas. The SQL fence claims the slot before quota/reservation/enqueue mutations.
Conservative consequence: a later quota rejection, validation failure inside the
admission operation, crash or uncertain outcome can leave the smoke slot spent
with no completed job. This deliberately favors bounded cost over automatic retry
and avoids pretending PostgreSQL and Redis share one transaction. No refund or
counter reset is introduced. Inspect the result; never delete a slot to retry.

Concurrent same-key attempts cannot execute the operation twice. A still-active
matching attempt returns 409; if the winner has committed, a non-mutating read
returns its existing result. Different keys cannot spend a second slot. Replaying
activation, closing/reopening, API restart and changing the activation nonce do
not reset spent slots. Scope/account/policy cannot change within the epoch.

Before any attempt or quota mutation, the authenticated flight binds its durable
slot to one concrete work UUID. The slot also retains the originating activation
nonce. The SQL authority also pins both approved worker launches from the signed
policy. A different launch or wrong-role launch cannot authorize work. These
bindings are immutable, including across reactivation. Workers verify
the exact work UUID, authenticated owner, idempotency-key hash, action, epoch and
release/resource scope through the pinned `smoke_work` operation and their own role-specific launch before claiming
work and again before authorizing a fresh provider intent. The worker checks use
durable state, never a client header or an unverified job claim. Unbound or
mismatched jobs fail before provider execution. No additional table privileges
are granted.

Expiry closes new admission, but admitted work retains its settlement context
while its resource trust remains valid. Closure does not cancel queued work,
finalization or recovery. Redis/provider revocation closes the smoke grant;
dependency recovery does not automatically reopen it. Runtime authorization
leases still expire/reverify normally. Do not claim instantaneous detection of
arbitrary Redis data loss or worker failure between health observations.

Two action slots do not by themselves mean two provider executions if Submit has
multiple cases. The later two-provider-job smoke MUST verify exactly one approved
case in the existing seed and no unrelated work. Otherwise abort; do not change
the catalog, hide tests or change judging semantics.

## Schema and least privilege

[smoke-control-upgrade.sql](smoke-control-upgrade.sql) is an explicit, transactional
owner upgrade of the separately managed control schema V1. It is **not** startup
DDL or a TypeORM migration. The existing 16 application migration identities and
all quota tables/algorithms remain unchanged.

The script repeats the expected database OID/name/owner/PostgreSQL-16 checks using
private `NEON_EXPECTED_DATABASE_OID`, `NEON_EXPECTED_DATABASE` and
`NEON_EXPECTED_ROLE`. Require the existing certificate-verified owner preflight,
CLOSED epochs and settled flights first. The transaction locks both control
tables before rechecking those conditions, serializing the upgrade with control
writers. Do not execute it remotely in this phase.

The owner command uses `psql` error exit status, never printed-error matching.
Supply connection/TLS credentials and the three expected identity values through
the approved private environment, not command arguments. After the backup and
identity/closure preflights, the separately authorized PowerShell command is:

```powershell
& psql -X -q -A -t -v ON_ERROR_STOP=1 -f .\infrastructure\managed\ec2-execution\smoke-control-upgrade.sql
if ($LASTEXITCODE -ne 0) {
    throw 'SMOKE_OWNER_UPGRADE_FAILED'
}
# Only now perform post-upgrade verification. Do not continue after an error.
```

The file also sets `ON_ERROR_STOP` itself. A target mismatch raises the sanitized
SQL exception `SMOKE_UPGRADE_TARGET_MISMATCH` inside the transaction; it does not
use `\quit 1`, whose argument is ignored by psql 16. SQL/permission/lock failures
abort before COMMIT and roll back when the failed connection closes. Repeat
invocation is an error and must stop the operator sequence; do not add `IF NOT
EXISTS` or reset durable slots. On an ambiguous connection loss around COMMIT,
inspect persisted state before any retry: failure exit alone cannot prove that
the server did not commit. Keep admission closed throughout recovery.

It creates three tables (`smoke_authorizations`, `smoke_commands`, `smoke_slots`)
and four SECURITY DEFINER operations (`smoke_activate`, `smoke_enter`,
`smoke_status` and `smoke_work`). `cc_control_owner` remains NOLOGIN and unprivileged. `cc_app`
receives only EXECUTE on these exact operations; no raw control-table access or
owner membership is granted. Verification rejects any owner membership (`MEMBER`),
including `NOINHERIT` membership that would still permit `SET ROLE`. PUBLIC has no execute access. The existing `enter`
is narrowed to reject smoke epochs, so it cannot bypass account/budget checks.

The API verifies eight pinned control definitions, structural schema digest,
non-login/non-superuser function ownership, no PUBLIC execute and no direct
runtime control-table privileges. Closed V1 remains supported when smoke is not
configured and its original four-definition digest matches. Existing closed
issuance still produces no admission capability.

V2 also makes an UNCERTAIN smoke flight close its epoch in the same finish
transaction. The runtime closes its in-memory grant on uncertain settlement;
unknown work still prevents a successful drain. No repair/settlement bypass is
granted. A later fresh operator activation may re-arm a closed still-valid runtime
lease; it does not extend that lease or restore a spent slot.

The local existing `coordinated-neon-snapshot.mjs` adapter now accepts V2 only when
private reviewed pins explicitly say `controlVersion=2`, require eight functions
and match `operatorSmokeSchemaSha256`. V1 still requires four. This is an offline
adapter change; no owner connections or private production pins were changed.
It must be carried into the next approved operator tooling package.

Do not downgrade/drop the schema or delete nonce/slot history during rollback.
The old protected release cannot use V2 with its old definition pin. Roll back
to DISABLED browsing, preserving V2 and all work, or use the reviewed matching
candidate in closed recovery mode. Owner rollback is not a reset of smoke budgets.

## Local verification commands

From PowerShell at `D:\CodeCadence`, with existing dependencies and local Docker
Desktop Linux running:

```powershell
Push-Location apps/api
node node_modules/typescript/bin/tsc -p tsconfig.build.json --outDir ../../.dev-runtime/production-smoke-candidate/dist --incremental false
node node_modules/typescript/bin/tsc -p tsconfig.worker.json --outDir ../../.dev-runtime/production-smoke-candidate/worker --incremental false
Pop-Location
node scripts/verify-production-smoke.mjs --disposable-local-only
```

The verifier uses only cached local parent images from 55df961, overlays matching
compiled source and operator scripts, and checks all three candidate identities.
Production smoke forks the attested image's native `dist` code. Do not reintroduce
the redundant Windows compiled-code bind mount: measured import/scan overhead
consumed existing startup and freshness budgets. Non-production Phase 6C callers
retain their original mounted-build path. No readiness/expiry timeout was extended.
It uses a uniquely labeled internal network, PostgreSQL 16.2/Redis 7.2.4 tmpfs,
random local credentials, generated Redis TLS certificate and a fixture provider.
There are no published ports, AWS credentials or inherited application `.env`
files. SQL mutations require the disposable identity checks. Its private `/etc/secrets`
fixture is tmpfs; private fixture files disappear with the runner. Only owned
containers/network/temp files are cleaned. Candidate images and sanitized results
remain for review under `.dev-runtime/production-smoke/<run-id>`.

Before owned-resource cleanup, the runner copies only sanitized child logs,
readiness/timing summaries, failure-only lifecycle/outbox/queue observations,
terminal/quota receipts and exit/OOM metadata. It records a scoped production-code
and harness fingerprint in `source-inputs.json` and `verification.json`. It does
not copy private environments, policies, keys or connection strings. Inspect the
full captured chain on a failure; do not retry judging POSTs or reset spent slots.
The final-candidate record must show an overall complete pass, not an isolated
test or a prior run's success. See the dated results for exact commands and IDs.

These tests do not establish actual AWS Judge0 correctness, hosted connectivity,
current Render settings, browser UI behavior or hosted availability.

## One later coordinated session, only after review and explicit authorization

1. Confirm the operator has Render open for the entire 30-minute session. Prepare
   browsing rollback, private immutable account approval, matching API/worker
   artifacts and schema/definition pins before startup. Do not reuse 55df961 as
   the admitting release; publish a new coordinated release only with approval.
2. Begin one immutable clock before the first guarded start of the two existing
   instances. Verify exact AWS/resource identities, Redis TLS/ACL/AOF, tunnel-role
   SSM, authenticated Judge0 and mTLS readiness; record each actual timestamp.
   No credential rotation, resize, sandbox or quota changes.
3. Suspend Render only after readiness. Prove incompatible browsing clients have
   drained with the existing exact predicate; close owned observers normally.
   Apply the separately approved guarded owner control upgrade only if still
   needed. Capture/review new V2 pins; do not blindly accept metadata drift.
4. Use the existing fresh CLOSED issuer within its minute-15 cutoff. Capture all
   actual observations; never stamp an old observation as fresh. Issue the three
   matching role manifests and environments, preserving current credentials.
5. Prepare `smoke-handoff-input.private.json` from the real fresh inputs below.
   Run the packaged file-only helper; it rejects stale receipts/schema evidence
   and creates a new output directory without OPEN or database calls:

   ```text
   node ops/prepare-smoke-handoff.mjs /run/private/smoke-handoff-input.private.json /run/private/smoke-issued
   ```

   | Input key        | Private source                                                                                                                                                                                  |
   | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `apiEnvironment` | Complete fresh `live-issued/runtime-api.environment.private.json`                                                                                                                               |
   | `manifest`       | Fresh CLOSED `live-issued/runtime-api.json`                                                                                                                                                     |
   | `control`        | Fresh `live-issued/distributed-control.private.json`                                                                                                                                            |
   | `approval`       | Operator-approved `accountId`, exact new `releaseId` and `epoch`; never email/username                                                                                                          |
   | `receipt`        | Fresh issuer `issuance-receipt.json` with `at`, session ID, epoch, release, source digest and `publicAdmission=false`                                                                           |
   | `session`        | Current session ID/start/testingCutoffAt/deadlineAt; max 30 minutes, test cutoff no later than minute 20                                                                                        |
   | `schema`         | Actual identity-verified read-only V2 snapshot: `at`, PostgreSQL `resourceId`, `controlDefinitionsDigest`, `schemaDigest` from `operatorSmokeSchemaSha256`, `controlVersion=2`, `readOnly=true` |

   Receipt and schema must be at most 60 seconds old at preparation. The helper
   pins both admission ceilings and private policy, not activation. Keep output
   mode 0600 in an operator-only directory. No synthetic or previous-session input.

6. While suspended, import complete `smoke-issued/runtime-api.env`, apply its
   `remove-before-smoke.txt` to service AND inherited groups, and install Secret
   Files `runtime-api.json` and `smoke-policy.json`. Preserve the three provider
   PEMs, Node pin, Neon/auth/mail/origins and empty Docker command override.
   Run complete packaged preflight under UID/GID 1000 with all actual mounts and
   networking disabled. It validates policy/release/TLS/mounts without capability
   issuance. Do not interpret the two true ceilings as permission to judge.
7. Follow MODE-TRANSITION's repeated clean observations, close the observer,
   refresh signed workers and initiate the exact prepared Render release within
   the 30-second initiation receipt window. Record click UTC, platform accepted
   timestamp, deployment ID and Live/startup independently. API startup performs
   its own fresh verification; no 30-second build deadline is invented.
8. Require actual protected RECOVERY_ONLY health with both admissions false,
   real provider path and fresh three-peer CLOSED readiness. Prepare normal
   authenticated Vercel browser workspace before sending the activation command.
   Capture baseline quotas/history read-only using authorized trusted consumers.
9. On the execution host, where both worker loopback controls are reachable,
   invoke the packaged operator client with the private three-peer config from
   `smoke-issued` and a NEW private evidence-directory path:

   ```text
   node ops/operator-smoke.mjs /run/private/distributed-control.private.json /run/private/evidence/activation-1 --approve-one-run-one-submit
   ```

   The client collects and saves all original envelopes with a shared challenge,
   writes intent BEFORE its single activation POST, verifies the response and
   prints only confirmation/expiry. No automatic activation retries. A lost
   response triggers one authenticated protective close and records whether its
   signature/closure were confirmed. If unreachable, closure is unconfirmed:
   inspect immediately; the independent bounded expiry still fences new work.
   No second judging POST based on guesswork. Never invoke
   this command during offline preparation.

10. Use the Vercel browser with the approved account: published Two Sum, approved
    C++, existing sample `4\n2 7 11 15\n9`. Independently expected stdout `0 1`;
    perform exactly one Run and one Submit. Require Run COMPLETED, Submit
    ACCEPTED 1/1, exactly two provider submissions, separate +1 daily usage,
    released Run reservation/Submit outstanding pointer, and owner history/profile
    effects. Reuse the source/oracle in the earlier smoke preparation. Preserve
    sessions/CSRF; no direct queue calls or synthetic submissions. If the short
    authorization expires after Run, close and obtain new fresh operator approval
    for remaining Submit using the SAME epoch/budget; never reset or repeat Run.
11. Close immediately after admission/any failure using the existing authenticated
    three-peer control. Retain raw envelopes privately, sanitized results publicly.
    In-flight admissions must settle; repeated application/provider checks and
    final resource checks must prove zero unresolved work. Recovery continues
    while trustworthy; it is never replaced by deleting rows or counters.
12. Stop testing/new admissions by minute 20. Import the NEW session's
    `rollback/render-browsing.env`, never `runtime-api.env`; remove the nine
    RUNTIME binding keys, stale authorization/alternate PG/Redis variables AND
    `EXECUTION_SMOKE_POLICY_FILE` at service/inherited-group level. All ten flags
    false, `RUNTIME_PROFILE=DISABLED`. Preserve PEMs/current credentials; unused
    SMTP password remains absent. Cancel pending protected deploys, deploy the
    approved browsing release and verify actual health DISABLED/both false and
    authenticated browsing, not only the dashboard Live badge.
13. With fresh repeated drains, use existing graceful quiesce/normal-stop adapters
    and verify both stopped, owned forwarding closed and locks released by minute 30. Never force-stop unresolved work or leave an unattended overnight session.
    Unknown state blocks stopping and requires immediate attended recovery.

Retain deployment/initiation/health times separately; signed envelopes, validation
results, operation IDs, terminal verdicts, per-action budget/quota changes,
settlement, provider counts, shutdown times and session costs stay in the private
operator folder. Do not log cookies, keys, raw environments or hidden test data.
Testing consumes real quotas and leaves durable submissions/progress/statistics;
no destructive cleanup or counter reset is authorized.

Current historical 30-minute compute/allocated-IPv4 estimate is approximately
$0.0677 using old $0.1008/h Judge0, $0.0246/h execution host and $0.010/h combined
IPv4 assumptions. It is not a current price quote and excludes retained storage,
ECR, transfer and tax. No AWS/billing lookup occurred during preparation.

## Review boundary

Local results, candidate image/source identities, changed-file inventory and any
remaining limitations are recorded in the accompanying implementation results.
This phase does not authorize schema mutation on Neon, publication, Render
deployment, either EC2 start or a real activation. Those require explicit approval
of the new coordinated release, owner upgrade/pins, named immutable test account,
temporary two-action scope, persistent effects and one bounded session.
