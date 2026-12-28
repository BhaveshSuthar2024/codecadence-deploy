# Execution host: current deployment review

Public execution is disabled. The authorized Neon control/receipt-reader setup
completed on 2026-12-28 while Render was operator-suspended. No Terraform apply,
Render deployment, EC2 startup, credential rotation or active manifest change
occurred. The earlier 8-resource t3a.small local-state plan is **obsolete: do not
apply it**. This file supersedes the older README's deployment instructions.

## Remaining gates

- Isolated SQL/HTTP verification is complete: 43 actual API/worker runtime
  assertions passed using PostgreSQL 16.2, Redis and a simulated provider.
  Receipt-reader permissions and SQL NULL/token/closure invariants also passed.
  Evidence: `scripts/phase6c-results/680d484c5fe74a9795954d814342eab2/`.
  No host ports were published; owned disposable resources and temporary
  credential/context files were removed successfully. This is not live Render,
  Neon or AWS Judge0 verification.
- Render identities supplied by the operator: service
  `srv-dcoa02dckfvc73823680`, origin `https://codecadence-api.onrender.com`, and
  CIDRs `74.220.52.0/24`, `74.220.60.0/24`. No authenticated Render dashboard/API
  connection is available to the agent; no hosted configuration was changed.
- Repeated checks with profile `codecadence` confirm account 068091562483 and
  user codecadence-terraform. The formerly denied GetRole/GetRolePolicy/
  ListRolePolicies/ListAttachedRolePolicies/GetInstanceProfile calls now pass
  authorization and return NoSuchEntity for the two new roles and host profile.
  Both SSM documents also return absent. No new-name collision is observed.
- Remaining actual denials: iam:GetUser, iam:ListUserPolicies,
  iam:ListAttachedUserPolicies on codecadence-terraform, and
  iam:SimulatePrincipalPolicy for its own constrained PassRole check. Boundary
  metadata and effective PassRole therefore remain unverified. The supplied
  policy's exact role/EC2-only constraint is statically verified; no write or
  real SSM session is attempted as an authorization test.
  Rechecked at 2026-12-28 07:22 UTC: these four denials remain; the required
  role/profile reads still pass and the two role/profile/document names are
  available. A read-only plan does not prove CreateRole/RunInstances/PassRole
  write authorization. No permissions were broadened to run the verifier.
- The 11 unnamed idle owner sessions drained naturally to 9, then 2, then zero
  at 07:09:46 UTC. No local Node maintenance process or running CodeCadence
  container remained. A named probe backend disappeared after its Client.end().
  No unidentified session was terminated; their origin remains unconfirmed.
- With Render suspension confirmed and zero other clients freshly verified, the
  tested control-schema.sql owner transaction completed at 07:10:27 UTC.
  Post-verification at 07:10:49 passed: 16 receipts unchanged, seven users and
  zero submissions preserved, two restricted NOLOGIN owners, five SECURITY
  DEFINER functions with fixed search_path and no PUBLIC execution. cc_app can
  read receipts through the function and execute control functions, but cannot
  directly access migration columns/control tables or assume either owner.
  Control tables are empty; no epoch or admission activation was created.
  The existing database-permission preflight passed and actual definition pins
  were saved privately. The owned maintenance client was removed.
- The encrypted pg_dump backup passed archive-catalog and encryption-round-trip
  checks; its newly created plaintext was removed. No migrations, seeds, account
  repair or public-table data mutations ran. Render may resume browsing with its
  unchanged execution-disabled configuration. Owner credentials remain private
  and are not deployed to API/workers.
- TLS material, three independent control keys, dedicated Redis secrets and
  DISABLED role configuration are prepared in a new ACL-restricted private
  directory outside the repository. The CA key is encrypted and not deployed;
  the server certificate's private-CA chain/SAN passed an actual local TLS check.
  The private path is recorded only in ignored preparation evidence. No active
  runtime flags or hosted environment values were changed.
  Rechecked 2026-12-28: CA/leaf validity, issuer signature, exact SAN, private-key
  match and restrictive key ACLs passed. The leaf expires 2027-03-28 at
  06:41:46 UTC. Runtime application-role Neon verification passed again; logical
  identity, cached server address, receipt-reader pin and all four control
  definition pins match. No owner connection or mutation was needed for this
  recheck.
- Final manifests are **not issued**: host/EIP/Redis run_id/marker identity,
  verified worker release/launch identities and a verified current Judge0
  credential remain required. Database definition pins are now prepared.
  No historical tracked credential was copied or fabricated resource pin issued.
  The worker Linux release image is not yet digest-pinned; API and workers must
  deploy the same verified protected-runtime release before runtime bootstrap.
  Actual new Redis TLS/ACL/persistence/recovery and owned SSM transport checks
  require separately approved provisioning. Judge0 readiness/authentication and
  deployed-patch verification require a separately authorized running session.
- Public Render runtime health returned HTTP 200 at 07:31:39 UTC, reporting
  DISABLED with Run=false and Submit=false. This is a public closed-state
  observation, not authenticated distributed control/release verification.

A fresh normally refreshed binary plan is now available for review only; it has
not been approved for apply. Effective administrator privileges
and the remaining deployment gates still require review. No old plan is reused.

## Fresh plan for operator review

Generated 2026-12-28 at 07:21:50 UTC using Terraform 1.15.7 and the locked AWS
provider 6.73.0, after isolated verification and cleanup succeeded:

- Binary: `.dev-runtime/execution-host/reviewed-medium.tfplan`
- Text: `.dev-runtime/execution-host/reviewed-medium.txt`
- Machine-readable: `.dev-runtime/execution-host/reviewed-medium.json`
- Summary: `.dev-runtime/execution-host/reviewed-medium-summary.json`
- SHA-256: `3bba077859e6bf65e6cb051ef13e5d439e4e3b94a57c810cdb595acb34c49a63`
- **13 creates, 0 updates, 0 deletes, 0 replacements.**

The plan creates the separate host, security group, encrypted Redis volume and
attachment, retained Elastic IP, two roles, two inline policies, one SSM policy
attachment, one instance profile, and two fixed session documents. The target
is t3a.medium with Standard credits, 16-GiB encrypted retained root plus 8-GiB
encrypted Redis gp3. Only Redis TCP/TLS 6379 is exposed, and only to the two
supplied Render CIDRs. No SSH, worker-control or Judge0 ingress is added.

Exact Terraform resource actions (all create):

| Address                              | Planned purpose                                                          |
| ------------------------------------ | ------------------------------------------------------------------------ |
| aws_instance.execution               | t3a.medium, Standard credits, encrypted retained 16-GiB gp3 root, IMDSv2 |
| aws_security_group.execution         | Redis TCP/TLS 6379 from the two operator-supplied Render ranges          |
| aws_ebs_volume.redis                 | Separate encrypted 8-GiB gp3 Redis data volume                           |
| aws_volume_attachment.redis          | Attach only the new data volume to the new host; no forced detach        |
| aws_eip.redis                        | Retained VPC Elastic IP for the stable Redis endpoint                    |
| aws_iam_role.execution               | CodeCadenceExecutionHost                                                 |
| aws_iam_role.execution_tunnel        | CodeCadenceExecutionTunnel                                               |
| aws_iam_instance_profile.execution   | New host profile                                                         |
| aws_iam_role_policy.tunnel           | Host may assume only the fixed tunnel role/session name                  |
| aws_iam_role_policy.execution_tunnel | Fixed existing Judge0 target/document and owned sessions only            |
| aws_iam_role_policy_attachment.ssm   | AmazonSSMManagedInstanceCore on the new host role                        |
| aws_ssm_document.judge0_tunnel       | Fixed target-local 2358 to connector-local 2359                          |
| aws_ssm_document.execution_control   | Only worker-control loopback ports 3361/3362                             |

The separate remote backend was initialized with owner/account checks,
encryption, versioning, public-access blocking and conditional S3 locking; the
state key was absent before initialization. No Terraform apply occurred.
The backend lock was verified absent after planning. The existing Judge0
instance was verified stopped both before and after planning. No existing
Judge0 AMI, volume, VPC, subnet, security group or instance is in the managed
change set. A clean plan does not establish apply permissions or rule out name
collisions hidden by missing IAM read permissions. Plans are point-in-time:
refresh/review again if state, source, account or resource identity changes.

Additional read-only prerequisite checks passed for VPC DNS and the existing
subnet's active internet-gateway default route. GetEbsDefaultKmsKeyId reports
`alias/aws/ebs`, the AWS-managed default. No key was created or initialized to
inspect it; actual key state/grant behavior was not proven by a mutation. Both
new volumes are explicitly encrypted in the plan; existing volumes are untouched.

Latest local verification: 121 focused API tests and 71 operator/runtime tests
passed, with zero failures or skips. API build TypeScript compilation passed in
an ignored temporary output directory. Terraform formatting and cached-provider
validation passed. The isolated test additionally verified a real blocked
in-flight admission crossing closure, durable settlement, committed replays,
recovery completion, and signed repeated zero-drain evidence from both workers.
Its runtime profile was protected-local with explicit control keys, not a
claim that hosted protected-production has been activated. Repository-wide whitespace checking also
reported an unrelated pre-existing trailing-space line in
`apps/api/src/auth/google-identity.service.ts`; it was left unchanged.

## Narrow migration receipt permission

The old query is `SELECT name,timestamp FROM public.migrations ORDER BY
timestamp,id`. Runtime does **not** receive direct SELECT. The owner setup creates
`cc_receipt_owner`: NOLOGIN, NOSUPERUSER, NOCREATEROLE, NOCREATEDB, NOBYPASSRLS;
only public-schema USAGE and migration columns id/name/timestamp SELECT.
`cc_verification.migration_receipts()` is a no-argument SQL STABLE SECURITY DEFINER
with fixed pg_catalog search_path, fully qualified table reference and no dynamic
SQL. PUBLIC execution is revoked; cc_app receives schema USAGE and function
EXECUTE only. It cannot SET ROLE to the owner or mutate receipts.

Production verifier calls the reader through the **actual application DataSource**.
It pins its pg_get_functiondef SHA-256, checks owner/security/ACL properties and
rejects direct runtime migration-column access. Existing receipt order/identity,
schema, pool, system identifier, database OID/address/port and role checks remain.
The reader grant is not a migration execution privilege.

Owner setup is fresh-only and transactional; it rejects existing conflicting
roles/schemas instead of rewriting them. Use the BROWSING.md direct owner/TLS
identity procedure first, then psql -X -v ON_ERROR_STOP=1 with
NEON_EXPECTED_DATABASE, NEON_EXPECTED_ROLE and NEON_EXPECTED_DATABASE_OID. Never
paste a password into commands. Run the exact reviewed SQL once, not startup DDL.
The operational schemas are deliberately outside public/TypeORM migrations;
the 16-migration registry remains unchanged. Their required function definitions
are separately pinned in runtime manifests, so receipts alone cannot claim readiness.

## Distributed closure and settlement

`POST /api/v1/internal/execution-control/close` and `GET .../status` are operator
HMAC endpoints, not cookie-authenticated administration. They reject cookies and
Origin, require a distinct per-role 64-hex secret, fresh timestamp, nonce, exact
action/body and the current epoch. There is **no open or repair endpoint**.
Worker status listens on loopback 3361/3362 only, reached by owned fixed SSM
control forwards. Responses are signed and bind role, release, launch, epoch,
Postgres/Redis/provider identities, nonce and observation time. Null, missing,
stale, mismatched or unavailable evidence blocks shutdown.

Two owner-controlled operational tables hold deployment closure state and durable
admission flights. Entry serializes briefly on the epoch row and commits before
the existing creation workflow; it does not hold new locks across quota locks.
Both Run and Submit resolve committed replay/conflict first. New admissions enter
the fence before attempts/reservations/quota mutation. Submit's existing REPEATABLE
READ quota/snapshot/outbox transaction remains unchanged. Retries within that
operation use one flight. Existing finalization/release never writes this table.

Closing atomically records CLOSED. Previously entered operations can finish via
a genuine process-local AsyncLocalStorage context, never a request-supplied flag.
New operations fail before quota. A successful operation or a proven 400/404/409/
429 rejection settles its exact token-bound flight; an infrastructure/ambiguous
outcome stays UNCERTAIN. Crashes leave ACTIVE rows. There is no expiry, refund,
automatic clearing or inference from a missing provider token. Unknown flights
from earlier epochs also block settlement. After an ambiguous close, retry only
close/status; never retry a judging POST blindly.

Audited orphan recovery requires all old admission processes/backends to be
settled, existing durable ledgers and provider work reconciled, and repeat drain
evidence. It is owner work, not a privileged HTTP operation or a timeout-based
bypass. Settled-row retention can be owner-managed; unknown rows must never be
deleted merely because they are old.

The operator client verifies all three roles independently and repeats zero
checks for SQL lifecycles/outbox/quota pointers/provider attempts plus both queue
waiting/active/paused/delayed/prioritized/waiting-children states. It uses actual
verified nonblocking DI Redis clients. Read-only polling creates no flight and
does not count as judging activity. Final recheck is mandatory. Existing Judge0
lifecycle uses its real identity/freshness/Resque/provider checks as well; a mock
fetch or plain object cannot mint its production closure proof. Automatic idle
shutdown is not enabled for this deployment.

Put a completed distributed-control JSON outside the repository, beneath the
existing lifecycle privateDirectory; set distributedControlFile in its private
config. The existing lifecycle target stays pinned to Judge0, never the new EC2.
The execution host may be stopped only after verified cluster/provider drain,
normal worker/Redis stop and closure of owned forwards. No forced shutdown or
repointing of the Judge0 CLI is supplied as a shortcut.

Keep the server-owned Judge0 forwarding session alive during the repeated drain
checks and the guarded Judge0 stop. The operator lifecycle validates and closes
only its own captured forwarding session; it must not terminate the server's
session using operator ownership. Normal Judge0 shutdown ends that connection;
stop the execution-host tunnel process normally afterwards. Worker-control
forwards must remain available through the final application drain check.
Distributed automatic-idle and resize handoff are not enabled by this work.

## Private CA and stable addressing without buying a domain

The draft reserves one retained Elastic IP. Render uses that pinned IPv4 and
EXECUTION_REDIS_TLS_SERVERNAME=redis.codecadence.internal; workers resolve the same
private SAN name to loopback. Both use the exact approved CA bundle, whose
canonical PEM SHA-256 is part of the TLS manifest. Node verifies the chain,
certificate validity and SAN; no insecure callbacks or global TLS disabling.
Redis ACL credentials remain mandatory. Host/IP, actual client/socket, run_id,
marker and pool verification remain independent checks.

Keep the CA signing key offline, outside Git/Render/EC2. Only the public CA bundle
goes to Render's private EXECUTION_REDIS_TLS_CA_PEM variable and worker
/run/secrets/redis_ca; server leaf key remains UID999-readable on EC2 only.
Issue a short-lived server certificate with DNS SAN redis.codecadence.internal.
No public DNS validation or purchased domain is required. Never use a self-signed
leaf as a trust anchor; the explicit bundle contains 1-3 valid distinct CA certs.

Leaf renewal: close/settle/drain, replace key/cert safely, restart Redis normally,
verify the retained data and new run_id, then issue fresh role manifests/epoch
before any admission. Elastic IP remains assigned across stop/start; do not
release/reallocate it. A new run_id still requires fresh runtime pins.
CA rotation: distribute a reviewed old+new-root bundle and matching manifest hash
to all clients first; renew server leaf under the new root; after all roles are
verified remove the old root and reissue pins. Keep admission closed throughout.
Revocation is controlled restart/key removal, not an instantaneous CRL guarantee.

## Backend and least-privilege AWS draft

Read-only AWS checks: existing state bucket versioning Enabled, SSE AES256, all
four public-access blocks true, proposed state key HEAD returned 404.
`backend.hcl.example` selects a **different state key**, account-pinned profile,
encryption and S3 conditional lockfile. Terraform >=1.10 is required; no DynamoDB
table/new bucket/KMS key is proposed. backend-policy.json.example grants only the
state prefix, Get/Put of that state and Get/Put/Delete of its lock. No state-file
delete, Judge0 state access, force-unlock, force-copy or state migration is needed.
Only default workspace is supported; non-default state objects have no write grant.

Expected source configuration: **13 new managed resources**, no intended existing
resource edits: original 8 host resources plus Elastic IP, fixed Judge0 forwarding
document, restricted worker-control forwarding document, new tunnel role and its
inline policy. This is a source inventory, not a substitute for a refreshed plan.
No Judge0 ingress/type/volume/AMI changes, new VPC, NAT, ALB or public provider port.

The new host may assume only CodeCadenceExecutionTunnel with exact session name
codecadence-execution-tunnel. That role may read required EC2/SSM metadata in
Mumbai, start only the fixed document on the existing Judge0 instance, and manage
only its own target-tagged sessions. Its trust names only the new host role.
SessionDocumentAccessCheck is required; no default shell/arbitrary remote host.
The existing CodeCadenceJudge0Tunnel role is not edited or silently imported.

See `infrastructure/terraform/execution-host/IAM-REVIEW.md` and
`iam-provision-policy.json.example` for the administrator-only scoped IAM/SSM
delta. It is intentionally separate from plan-read and backend permissions;
no policy has been attached by this work. Role-edit privileges cannot be
constrained by IAM to one JSON policy body and require administrator review.

On the new execution host only, use the instance role as credential source for
the separately scoped tunnel profile (no copied AWS access keys):

```ini
[profile codecadence]
role_arn = arn:aws:iam::068091562483:role/CodeCadenceExecutionTunnel
credential_source = Ec2InstanceMetadata
role_session_name = codecadence-execution-tunnel
region = ap-south-1
```

The server preflight additionally requires
`PROVIDER_EXPECTED_ROLE=CodeCadenceExecutionTunnel`. Its default old-role check
is unchanged for existing local tooling. Use only the fixed Judge0 forwarding
document, with the approved loopback port 2359; this role cannot open a shell or
forward to an arbitrary remote host. Actual role assumption and document access
remain post-provisioning verification gates, not locally proven permissions.

Target: **t3a.medium, Standard credits**, retained encrypted 16-GiB root + 8-GiB
Redis gp3. At 30 compute hours and a 730-hour retained-IPv4 month:
compute $0.738 + gp3 $2.1888 + EIP $3.65 = **$6.5768/month incremental**.
Prices re-queried on 2026-12-28 from AWS Price List Query API: Mumbai Linux
shared t3a.medium SKU 3CWQ29MQC8QRRGVZ = $0.0246/hour; single-AZ gp3 SKU
D7RMW443YWTMZ4V5 = $0.0912/GiB-month. Public IPv4 remains $0.005/hour on the
AWS VPC pricing page, including retained idle addresses. Storage plus IPv4
therefore cost about $5.84/month even with zero compute hours. Continuous
730-hour operation would total about $23.80/month before the same exclusions.
Standard credits have no surplus fee but can throttle. This excludes existing
Judge0, backup storage, transfer, taxes and FX; the earlier INR 1,000 total budget
is not certified. An existing/free controlled DNS name with dynamic addressing
could avoid EIP charges, but that requires an explicit alternative endpoint choice.

## Commands after mandatory gates pass (not executed)

```powershell
Set-Location D:\CodeCadence
# Verify caller account and expected bucket owner before any backend write.
aws sts get-caller-identity --profile codecadence --region ap-south-1
aws s3api get-bucket-versioning --profile codecadence --region ap-south-1 --bucket codecadence-terraform-state-068091562483 --expected-bucket-owner 068091562483
if ($env:TF_WORKSPACE -and $env:TF_WORKSPACE -ne 'default') { throw 'Use default workspace only.' }
if (Test-Path infrastructure/terraform/execution-host/terraform.tfstate) { throw 'Unexpected local state: stop for review.' }
$env:TF_DATA_DIR="$PWD\.dev-runtime\execution-host\remote-terraform-data"
terraform -chdir=infrastructure/terraform/execution-host init -backend-config=backend.hcl.example -lockfile=readonly
terraform -chdir=infrastructure/terraform/execution-host validate
terraform -chdir=infrastructure/terraform/execution-host plan -input=false -out="$PWD\.dev-runtime\execution-host\reviewed-medium.tfplan"
terraform -chdir=infrastructure/terraform/execution-host show -json "$PWD\.dev-runtime\execution-host\reviewed-medium.tfplan" > "$PWD\.dev-runtime\execution-host\reviewed-medium.json"
Get-FileHash .dev-runtime/execution-host/reviewed-medium.tfplan -Algorithm SHA256
```

Check every native exit code before running the next command. Inspect all actions,
IAM policies and defaults; verify zero updates/deletes/replacements of existing
resources. Stop on an occupied state key/name collision or unexpected permissions.
There is no apply command in this review. AWS apply would start a billable host.
Render protected closed processing must use fresh pins and explicit false admission
flags. Existing production admission guards remain in force. Rolling deployment
must not retain incompatible old PG clients; use coordinated closure/suspension,
not a pg_stat_activity bypass. Restore the original DISABLED browsing configuration
outside demos if dependencies will be stopped. No active deployment was changed.
