# Separate registry and coordinated protected-runtime release

Preparation only. No repository creation, publication, deployment or admission
activation is authorized by this document. Keep Render browsing in DISABLED and
all execution flags false. Do not use the existing Judge0 ECR repository.

## Selected registry and permissions

Account 068091562483, region ap-south-1, profile codecadence.

- URI: `068091562483.dkr.ecr.ap-south-1.amazonaws.com/codecadence/execution-workers`
- ARN: `arn:aws:ecr:ap-south-1:068091562483:repository/codecadence/execution-workers`
- `infrastructure/terraform/execution-host/registry.tf`: private ECR repository,
  immutable tags, AES256 encryption, scan-on-push, force_delete=false and
  prevent_destroy. No lifecycle expiry rule can remove the rollback image.
- `registry-creation-policy.json`: exact-repository create/tag/read reference.
  It is not a blanket grant for repository updates or deletion.
- `registry-publisher-policy.json`: exact-repository upload and digest read-back
  reference. It cannot create/delete repositories or edit access policies.
- `aws_iam_role_policy.worker_image_pull`: host-role token authentication plus
  exact-repository BatchGetImage/GetDownloadUrlForLayer. No worker push rights.
  Authentication belongs to the host instance role, not the assumed tunnel role.
- ECR GetAuthorizationToken requires Resource=*; that action does not by itself
  grant access to another repository. Its use is region-restricted.

These two JSON references are not additional missing grants to attach blindly:
the reported PowerUserAccess already grants ECR service operations. Effective
permissions, explicit denies and the user's boundary still need verification.
The prepared scoped PutRolePolicy on CodeCadenceExecutionHost covers the new inline
pull policy. Do not broaden PassRole, modify the Judge0 role, or attach a public
repository policy. No cross-account repository policy is needed for this design.

The complete Terraform plan now adds 15 resources: the previous 13 plus
aws_ecr_repository.execution_workers and aws_iam_role_policy.worker_image_pull.
Do not apply the old 13-resource plan. No target-only apply or unmanaged
create-repository workaround is prescribed. Basic scanning is intended; verify
account registry scanning configuration and any enhanced scanning cost before
creation. ECR storage is $0.10/GB-month, approximately $0.01/month if billable
retained layers total 0.10 GB; local image size is not a billing measurement.

Prepared normally refreshed plan (2026-12-28T12:29:42Z):
`.dev-runtime/execution-host/reviewed-medium.tfplan`, SHA-256
`c5d91f7bd09a894f43197255b67184451ef66c43bbb054942ddca753dafa6d54`.
Exact inventory review passed in both Node and PowerShell: 15 creates, zero
updates/deletions/replacements and no Judge0 managed changes. All seven
prevent_destroy declarations remain (the original six plus ECR). This hash
identifies the saved plan, not permission to apply it. If inputs or state change,
generate and review a fresh plan. No apply, repository creation or EC2 start
occurred. Retained host storage/EIP plus 30 compute hours remain approximately
$6.58/month before ECR, existing Judge0, backups, tax and transfer.

## Verified source mismatch, not a protocol-name bump

Comparison target: local sanitized deployment repository commit
`01a411b8de437a793805b513c7f8e0981e686dc8`.
The operator has now confirmed this exact active commit for Render service
srv-dcoa02dckfvc73823680. This upgrades the earlier local-only comparison to an
operator-confirmed deployment source comparison, not an authenticated Render API
lookup. The operator also confirmed the deployment user has no permissions
boundary. No administrator credentials were requested or supplied.

| File under apps/api/src                            | Difference in the prepared candidate                                                                                                                                                                                                                                               |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| config/runtime-contracts.ts                        | TLS transport/SAN/CA pin in manifest and readiness; receipt-reader and control-definition digest pins. No change to the three quota/finalization protocol names.                                                                                                                   |
| config/runtime-authorization.ts                    | Readiness includes the verified Redis transport identity.                                                                                                                                                                                                                          |
| config/protected-runtime.module.ts                 | Registers the authenticated control controller for the API role only.                                                                                                                                                                                                              |
| config/protected-runtime.service.ts                | Production admission requires durable enter/finish fencing; control scope binds resource identities, release and epoch; verifies control SQL definitions; signed close/status, repeated closure observation, in-flight and drain evidence; role-specific loopback worker controls. |
| config/distributed-admission.ts                    | New: transaction-bounded enter/finish, ownership token, uncertain outcome preservation, role/method/body/time-bound HMAC.                                                                                                                                                          |
| config/execution-control.controller.ts             | New: bounded authenticated API status and close endpoints; safe errors.                                                                                                                                                                                                            |
| config/runtime-resource.verifier.ts                | Verifies narrow SECURITY DEFINER receipt-reader identity/permissions/hash rather than granting runtime table access; verifies actual Redis TLS options and sockets, rechecks after reconnect.                                                                                      |
| judging/execution/execution-enqueue.service.ts     | New work enters distributed fence after committed replay lookup; existing quota algorithm is unchanged.                                                                                                                                                                            |
| judging/submissions/submission-creation.service.ts | Committed replay/fingerprint resolution precedes the new distributed fence; existing quota transaction is unchanged.                                                                                                                                                               |

Supporting release inputs also include redis-transport.ts and its consumers,
runtime-manifest.ts, execution-integration-preflight.ts, environment validation,
database transport/configuration and production launch scripts. Deploy the
whole matching API release, not nine independently copied files. The complete
path-level comparison is retained privately as coordinated-release-diff.json.
All 16 migration identities agree; no application migrations are changed here.

The old API cannot be certified for the new control coordinator just because
RUN_CODE_REDIS_RESERVATION_V1, SUBMIT_POSTGRES_QUOTA_V1 and
SUBMIT_ATOMIC_FINALIZATION_V1 match. No artificial protocol bump or guard removal
is used to conceal this source mismatch.

## Coordinated local candidates

Both roles use the existing history-free, secret-scanned source snapshot:

```
.dev-runtime/production-export/43c37553-65b1-4856-9253-0a0d351ba276
source SHA-256: f9450c41fe736d6d5bfffb35eb756af83bf003dfe1e32625e98b8b059bdbe06f
base: node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
API target: managed-api
worker target: run-worker (same image also supports submit-worker)
```

The frozen application snapshot is retained without editing its manifest.
The newer infrastructure preparations in this document/registry.tf are separate
from that application snapshot; export.mjs now includes them in future exports.
Do not claim the old snapshot includes those later infrastructure changes.

Local candidates have byte-identical compiled dist/ and ops/ inventories:
610 files, combined digest
`89a9b3f67a930f8ef8793624247b10187ddf4848e567012bf6df6876719e75b5`.
Both executed offline role-bound HMAC rejection, durable admission enter/finish,
closed-entry rejection and uncertain-failure preservation checks. Focused runtime
tests exercise wrong-role/DI mismatch, closed replay, resource revocation and
TLS fail-closed behavior. These are offline/mocked checks, not hosted resource
compatibility or real worker recovery evidence.

Local build manifest digests (not yet published registry references):

- API: `sha256:822f3042ed0c58bc7500620f111c4cef00a4de7c7714e7700640b0d31180a6d0`
- Workers: `sha256:0c8bcac1d7852e09cb815b4148d1e292521bbd25fa067bc93fd3d233406d2ed6`

The different image digests reflect their different guarded entrypoint/CMD
metadata, not different compiled application trees. Both local verification
containers were removed. Focused checks: 64 API runtime/fence/private-CA tests
and 29 managed/policy/export tests passed with no failures or skips. These counts
exclude build success and do not claim new live PostgreSQL/Redis verification.

## Ordered release gates (future execution, not performed)

1. Retain the confirmed old Render SHA above and prior browsing artifact for
   rollback. Boundary status is operator-confirmed NOT SET. Complete the remaining
   effective scoped ECR/IAM checks described below before any create/push.
2. Review the refreshed complete Terraform plan, encrypted locked backend and
   exact source inputs. Separately approve creation; do not create/push now.
3. Publish the verified worker candidate to the selected repository only. Use a
   fresh immutable source/build tag, never latest. Supply ECR login via password
   stdin, never command arguments or log output; use a private temporary Docker
   auth store and remove it after the operation. Check every process exit code.
4. Read back DescribeImages and BatchGetImage, verify the remote manifest digest
   against the local build digest, then pull by digest on the authorized host.
   Pin WORKER_IMAGE=selected-repository@sha256:REMOTE_VERIFIED_DIGEST only then.
5. Prepare a new history-free API deployment repository from the SAME frozen
   application snapshot. Retain Dockerfile.api and its monorepo context. Do not
   overwrite the existing dirty deployment repository. Verify its manifest and
   scan for secrets before any separately authorized GitHub/Render update.
6. Deploy API browsing-only: RUNTIME_PROFILE=DISABLED, admission/worker/recovery
   flags false, existing verified Neon TLS/auth/mail configuration unchanged.
   Set the non-secret Render NODE_IMAGE build argument/environment variable to
   the pinned node@sha256 base above. Keep Dockerfile path
   infrastructure/production/Dockerfile.api, Docker context repository root and
   Docker command override empty (default managed-api target/entrypoint).
   Render translates environment variables to build args; do not add ARGs for
   runtime credentials. Do not use an unpinned node:24 tag for this release.
   Verify authentication, profiles and browsing with execution rejected before
   quota mutation. Do not infer deployed identity from a local Git HEAD.
7. After real host/Redis/provider identities are known, prepare separate API,
   RUN_WORKER and SUBMISSION_WORKER manifests from the same application release,
   resources, protocols, UTC cutover epoch and scoped role permissions. Keep
   admission disabled. A source manifest is not an authorization capability.
8. In a separately authorized closed protected bootstrap, verify receipt-reader
   and control-definition hashes, actual DI clients, TLS chain/SAN/socket pins,
   signed cross-role status and closure, settled in-flight admissions, repeated
   app/provider drain and authorized recovery. Workers remain unstarted until
   their required readiness authorization passes. Do not certify these gates
   from successful image builds or network-disabled checks.
9. Only a separately approved cutover may open admission. This preparation does
   not create an OPEN epoch, issue active manifests or enable flags.

On rollout failure keep admission closed. Roll back browsing API only after
drain/ownership evidence proves it safe; never replace a protected finalizer with
an incompatible old process while protected work is outstanding. Preserve the
matching worker artifact and Redis data for recovery. No automatic quota refund,
database reset or historical repair is part of rollback.

## Final permission verification and approval scope

Read-only verification on 2026-12-28 confirmed the expected deployment caller
and account. DescribeRepositories on the exact selected URI returns
RepositoryNotFoundException, not AccessDenied. No repository was created.
However, these four operations still return AccessDenied:

- iam:GetUser on user/codecadence-terraform
- iam:ListUserPolicies on user/codecadence-terraform
- iam:ListAttachedUserPolicies on user/codecadence-terraform
- iam:SimulatePrincipalPolicy on user/codecadence-terraform

Therefore effective creation, push, PassRole and backend-write rights are NOT
certified. Successful Terraform planning and existing policy JSON are not proof
of those writes. No speculative upload, dummy repository, role or state write is
used to test them. Administrator action: attach the unchanged four-action
console-self-review.json as customer-managed CodeCadenceExecutionSelfReview to
this user; do not consume more of the exhausted aggregate user-inline quota.
No additional provisioning grant, broad IAM read or AdministratorAccess is needed
for this verification delta. Re-run the saved read/simulation review afterward;
an allowed simulation still does not guarantee future service authorization or
eliminate resource-policy/SCP/runtime preconditions.

After that gate and separate operator approval, the exact proposed actions are:

1. Apply the reviewed complete plan only, with hash/state/source revalidation.
   Create the execution host (t3a.medium Standard; Terraform starts this NEW host),
   retained encrypted 16-GiB root and 8-GiB Redis data disk/attachment, SG, stable
   EIP, two roles, instance profile, SSM attachment, three inline role policies,
   two fixed SSM documents and the separate ECR repository. That is 15 managed
   creates; the root disk is part of the EC2 resource. Existing Judge0 is not
   started, modified or used during provisioning. User data starts only SSM.
2. Authenticate to account 068091562483 ECR in ap-south-1 using profile
   codecadence and password-stdin, with an ACL-protected temporary Docker auth
   directory. Never pass the returned password as an argument or log it.
3. Tag local codecadence-worker:source-f9450c41fe736d6d as
   068091562483.dkr.ecr.ap-south-1.amazonaws.com/codecadence/execution-workers:source-f9450c41fe736d6d-build-0c8bcac1d7852e09
   and push precisely that tag. No Judge0 image or API image is pushed to this
   workers repository. The one worker artifact serves both worker commands.
4. Use DescribeImages and BatchGetImage on that repository/tag; require remote
   manifest digest sha256:0c8bcac1d7852e09cb815b4148d1e292521bbd25fa067bc93fd3d233406d2ed6.
   Only then pin the same repository@digest in the private host configuration.
   On mismatch stop; do not substitute another digest or overwrite the immutable
   tag. Remove only the temporary Docker authentication material from this run.
5. Separately authorize publication of the matching history-free API source and
   the closed Render rollout. No Git push/deployment is included in repository
   creation or worker-image publication approval. No Vercel change is required
   for this backend/worker-only coordinated release.

Creation/publication approval does NOT authorize execution admission, an OPEN
control epoch, Judge0 startup, quota changes, private-key publication, broad
runtime grants or removal of drain/recovery guards. Post-provision resource
verification, private configuration transfer and closed protected bootstrap
remain prerequisites for a later separately approved execution cutover.

## Cost presented for approval

At 30 running hours/month, 730 retained EIP hours and 24 GiB retained gp3:

| Item                                             | Monthly USD |
| ------------------------------------------------ | ----------: |
| t3a.medium Standard at $0.0246/hour              |      0.7380 |
| 24 GiB gp3 at $0.0912/GiB-month                  |      2.1888 |
| One retained public IPv4 at $0.005/hour          |      3.6500 |
| ECR, assuming 0.10 GB retained at $0.10/GB-month |      0.0100 |
| Incremental estimate                             |  **6.5868** |

The actual formula is 0.0246 * compute-hours + 0.0912 * retained-gp3-GiB +
0.005 * allocated-IPv4-hours + 0.10 * billable-ECR-GB-months. Startup/drain time
counts as running time. The storage/IP/ECR floor with the new host stopped is
about $5.85/month under these assumptions; 730 compute hours would total about
$23.81/month. Standard credits have no surplus-credit fee but can throttle.
Do not claim Free Tier credits, local image size as billable storage, or an exact
future bill. Additional retained rollback images increase ECR storage.

This is the incremental host/registry estimate, NOT the complete CodeCadence
bill: existing Judge0 compute/EBS/AMI/snapshots, other existing AWS resources,
state requests/storage, off-host backups, outbound transfer, taxes, FX and paid
hosting/email tiers are excluded. The INR 1,000 all-services budget remains
uncertified. No new resources or registry charges were incurred by preparation.

References:
https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-push-iam.html
https://docs.aws.amazon.com/service-authorization/latest/reference/list_ecr.html
https://aws.amazon.com/ecr/pricing/
https://aws.amazon.com/vpc/pricing/
https://render.com/docs/docker-secrets
