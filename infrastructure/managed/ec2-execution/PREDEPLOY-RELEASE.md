# Pre-deployment worker release and self-review handoff

Execution remains disabled. No Terraform apply, EC2 startup, Git push, registry
publication or administrator-policy attachment was performed.

## Narrow IAM self-review delta

Use `infrastructure/terraform/execution-host/console-self-review.json` as a new
customer-managed policy named `CodeCadenceExecutionSelfReview`, attached only to
the existing deployment user by an already-authorized administrator. Do not use
Create inline policy: the user's aggregate inline quota was already reached.

Exactly four actions are allowed, all against
`arn:aws:iam::068091562483:user/codecadence-terraform`:

- iam:GetUser
- iam:ListUserPolicies
- iam:ListAttachedUserPolicies
- iam:SimulatePrincipalPolicy

The simulator Resource is the IAM principal whose policies are simulated, not
the target EC2 role. No Resource wildcard, provisioning mutation, access-key
creation, policy attachment privilege or AdministratorAccess is included.
Policy documents/default versions remain separate administrator inspection;
these four actions do not include GetUserPolicy/GetPolicyVersion.

Administrator console: IAM -> Users -> codecadence-terraform -> Permissions ->
Permissions boundary. Confirm Not set, or provide the actual boundary ARN/JSON.
Do not remove an existing boundary. The operator has now confirmed Not set.
After the scoped delta is attached, repeat GetUser and the action/resource
simulations with the existing codecadence profile and required context values.

## Built candidate (local only)

- Source-only export:
  `.dev-runtime/production-export/43c37553-65b1-4856-9253-0a0d351ba276`
- Source manifest SHA-256:
  `f9450c41fe736d6d5bfffb35eb756af83bf003dfe1e32625e98b8b059bdbe06f`
- 471 source files; no Git history; all manifest hashes and known-credential
  scanning passed before build. No runtime secrets were passed to the build.
- Existing `infrastructure/production/Dockerfile.api`, target `run-worker`.
- Linux/amd64 base pinned to
  `node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202`.
- Local tag: `codecadence-worker:source-f9450c41fe736d6d`.
- Local build manifest digest:
  `sha256:0c8bcac1d7852e09cb815b4148d1e292521bbd25fa067bc93fd3d233406d2ed6`.
- Config digest:
  `sha256:517c2fa212c9036c5583499afe85450d4a4283725e66a55d5b5628ebbe479776`.
- Docker-reported image size: 102,521,608 bytes.

This single artifact contains both worker entry points; existing Compose passes
`run-worker` or `submit-worker` to the same guarded entrypoint. The local digest
is not proof that any registry has this image. A deployment reference must not
be issued until publication and remote digest verification succeed.

Verification in owned containers with network=none, read-only root and no private
environment: native Argon2 passed, compiled API/Run/Submit entries and protected
control modules exist, all 16 migrations load offline, protocol constants match,
and UID is 1000. Both unconfigured worker commands exited nonzero. All three
containers were removed. No database/provider/queue was contacted by these tests.
15 focused policy/export tests passed, zero failures/skips.

## Publication and cost: target selected, not created

Read-only ECR inventory found only the existing private `codecadence/judge0`
repository. It is not an application-worker target and will not be reused.
The operator selected the separate private repository
`068091562483.dkr.ecr.ap-south-1.amazonaws.com/codecadence/execution-workers`.
It does not exist yet. `registry.tf` prepares its creation and a separate
host pull-only policy; `registry-creation-policy.json` and
`registry-publisher-policy.json` document separately scoped operator permissions.
Nothing has been created or published. See `REGISTRY-RELEASE.md` for the
coordinated API/worker release and the superseding plan requirements.

ECR Standard storage currently costs $0.10/GB-month; in-region ECR-to-EC2 image
transfer is free. Roughly 0.10 GB of billable retained storage would be around
$0.01/month, but Docker's reported size is not an authoritative ECR billing
measurement. Measure actual compressed/shared-layer storage after publication;
do not assume Free Tier eligibility. No new registry storage charge was incurred
by this local build. The existing Judge0 repository's charges are unaffected.

The prepared host pull policy permits only GetAuthorizationToken (the AWS API
requires Resource=*), and BatchGetImage/GetDownloadUrlForLayer against the new
repository. It grants no push, deletion or Judge0 repository access. The new
repository and host inline policy add two planned resources; the old 13-create
plan is obsolete. Review the normally refreshed complete plan before any apply.

## Deployed API compatibility: not yet certified

The local deployment repository HEAD is
`01a411b8de437a793805b513c7f8e0981e686dc8`. This is not authenticated proof of
Render's deployed commit by itself. The operator has now confirmed this exact
active Render SHA; the source comparison therefore applies to that reported
deployment. No authenticated Render API lookup was performed.

Comparison to that local HEAD, with CRLF normalized, found runtime protection
differences in contracts/authorization, module/service/verifier, enqueue and
submission creation. The new distributed-admission helper and control controller
are absent there. Run/Submit/finalization protocol names still match, but that
alone does not prove protected-runtime compatibility. If Render uses that commit,
a coordinated protected-runtime API release is required before execution can be
enabled. No API deployment is authorized or performed by this artifact build.

The worker artifact remains retained. A matching local managed-api artifact has
now been built from the identical sanitized snapshot. Their 610 compiled dist/
and ops/ files have the same combined SHA-256:
`89a9b3f67a930f8ef8793624247b10187ddf4848e567012bf6df6876719e75b5`.
Both passed offline checks of their compiled role-bound control authentication,
admission fencing and ambiguous-flight handling. This is local candidate
agreement, not proof of a deployed API or live distributed-resource handshake.

References:
https://docs.aws.amazon.com/service-authorization/latest/reference/list_iam.html
https://docs.aws.amazon.com/IAM/latest/UserGuide/permissions-required_policy-simulator.html
https://aws.amazon.com/ecr/pricing/
