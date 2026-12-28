# Administrator review: execution host only

For the existing `codecadence-terraform` user with the stated PowerUserAccess
attachment, consult [USER-POLICY-GAPS.md](USER-POLICY-GAPS.md) first. The generic
grant commands below are a complete requirement set, not a verified missing-only
delta for that user. Do not attach duplicate backend/SSM permissions or assume
custom IAM provisioning grants are absent without inspecting their documents.
The user-supplied documents have now been compared: the missing-only console
files are `console-planning-reads.json` and `console-provisioning.json`. Boundary
and default-version/attachment checks remain administrator prerequisites.
The user's aggregate inline-policy quota has been reached. Install provisioning
as a **customer-managed** policy using USER-POLICY-GAPS.md, not the generic inline
commands below. Leave any successfully installed planning policy unchanged.
The separately prepared `console-self-review.json` adds only GetUser,
ListUserPolicies, ListAttachedUserPolicies and SimulatePrincipalPolicy on the
deployment user's exact ARN. It is a customer-managed read/simulation delta,
not a provisioning grant. See the managed execution PREDEPLOY-RELEASE.md handoff
for administrator confirmation and the local worker-build verification results.

These files request review, not permission to attach policies or apply Terraform.
Do not edit the existing Judge0 role, instance profile, instance or state.

## Administrator preflight: exact handoff

Verified locally: the `codecadence` profile is an IAM user in account 068091562483. It cannot GetRole for either proposed role, GetUser for itself,
or enumerate its attached/inline/group policies. The locally configured
`default` profile belongs to a different account and was not used for resource
access. No authorized administrator profile for this account was found locally.
The administrator must use their **existing** authorized profile/session for
068091562483, on their own workstation if necessary. Do not create access keys
or send credentials to chat. No grants have been changed by this preflight.

### 1. Verify identity and name availability (read-only)

In PowerShell, select the administrator's already-existing profile. Do not
select the unrelated default profile or assume the deployment user is an admin.

```powershell
Set-Location D:\CodeCadence
$adminProfile = 'REPLACE_WITH_EXISTING_AUTHORIZED_PROFILE'
$common = @('--profile', $adminProfile, '--region', 'ap-south-1')
$identityText = & aws @common sts get-caller-identity --output json
if ($LASTEXITCODE -ne 0) { throw 'Administrator identity lookup failed.' }
$identity = $identityText | ConvertFrom-Json
if ($identity.Account -ne '068091562483') { throw 'Wrong AWS account.' }

aws @common iam get-role --role-name CodeCadenceExecutionHost --query 'Role.{Arn:Arn,Boundary:PermissionsBoundary,Trust:AssumeRolePolicyDocument}' --output json
aws @common iam get-role --role-name CodeCadenceExecutionTunnel --query 'Role.{Arn:Arn,Boundary:PermissionsBoundary,Trust:AssumeRolePolicyDocument}' --output json
aws @common iam get-instance-profile --instance-profile-name CodeCadenceExecutionHost --output json
aws @common ssm describe-document --name CodeCadence-Judge0Tunnel --output json
aws @common ssm describe-document --name CodeCadence-ExecutionControl --output json
```

Classify **each** result before continuing: NoSuchEntity / InvalidDocument is
absent; AccessDenied is **unverified**, never absent. An existing object is a
collision: stop and review ownership, policies and state. Do not delete, import,
overwrite or adopt it merely to match the create plan. These five reads change
no resources. Do not continue to grants while a collision is unresolved.

### 2. Review the deployment user's policies and boundaries

On the deployment workstation, derive the existing IAM user's name without
printing credentials (the ARN/name is identity metadata):

```powershell
$deploymentText = aws --profile codecadence --region ap-south-1 sts get-caller-identity --output json
if ($LASTEXITCODE -ne 0) { throw 'Deployment identity lookup failed.' }
$deployment = $deploymentText | ConvertFrom-Json
if ($deployment.Account -ne '068091562483' -or $deployment.Arn -notmatch '^arn:aws:iam::068091562483:user/') { throw 'Unexpected deployment principal.' }
$deploymentUser = ($deployment.Arn -split '/')[-1]
# Run these with the administrator profile/session, preserving this identity.
aws @common iam get-user --user-name $deploymentUser --output json
aws @common iam list-attached-user-policies --user-name $deploymentUser --output json
aws @common iam list-user-policies --user-name $deploymentUser --output json
aws @common iam list-groups-for-user --user-name $deploymentUser --output json
```

Check every exit code. Retrieve the default versions of attached/group policies,
each inline policy, and the exact PermissionsBoundary policy if present. Review
applicable organization SCP/RCP and state-bucket restrictions through the
administrator's existing account access. Never remove a boundary or an explicit
deny to make deployment pass. Do not grant AdministratorAccess.

**Plan limitation:** both new Terraform roles currently have
`permissions_boundary = null`. The scoped policy files are identity policies,
not actual IAM permissions boundaries. If account policy requires a boundary on
new roles, obtain its approved managed-policy ARN, add it explicitly to both
role definitions with the required creation condition, and regenerate/review the
plan. Do not pretend that an unconfigured boundary has been verified.

### 3. Grant only reviewed deltas (administrator operation, not executed)

After reviewing the saved plan and the files, the administrator may install these
three separately named **inline policies on the existing deployment user only**.
If a policy name already exists, inspect it first; PutUserPolicy replaces it.
On another workstation use the reviewed copies of these same files and the
verified deployment user identity, not a newly created identity or access key.

```powershell
$policyRoot = 'D:\CodeCadence\infrastructure\terraform\execution-host'
aws @common iam put-user-policy --user-name $deploymentUser --policy-name CodeCadenceExecutionPlanRead --policy-document "file://$policyRoot/iam-review-policy.json.example"
if ($LASTEXITCODE -ne 0) { throw 'Plan-read grant failed.' }
aws @common iam put-user-policy --user-name $deploymentUser --policy-name CodeCadenceExecutionBackend --policy-document "file://$policyRoot/backend-policy.json.example"
if ($LASTEXITCODE -ne 0) { throw 'Backend grant failed.' }
aws @common iam put-user-policy --user-name $deploymentUser --policy-name CodeCadenceExecutionProvision --policy-document "file://$policyRoot/iam-provision-policy.json.example"
if ($LASTEXITCODE -ne 0) { throw 'Reviewed IAM/SSM deployment grant failed.' }
```

The provision delta covers only IAM/SSM. Verify the same administrator-approved
deployment principal used by Terraform has the exact create-plan operations for the pinned
Mumbai VPC/subnet/AMI and the new tagged host resources: RunInstances,
CreateSecurityGroup and its ingress/egress configuration, CreateVolume,
AttachVolume, AllocateAddress, AssociateAddress and CreateTags, plus the provider's
read/Describe calls. Keep encrypted volumes, Standard credits, IMDSv2, subnet,
instance type and Project/Component tags constrained. Do not invent a wildcard
EC2 policy, grant lifecycle rights on Judge0, or test provisioning by creating a
resource. Missing effective permissions remain blockers for that principal;
the supplied IAM delta is not a full apply authorization. If an assumed role is
selected instead of the current IAM user, its trust/profile/provider binding is
an explicit reviewed change, not an automatic fallback to another AWS identity.

### 4. Validate effective permissions without provisioning

Use the administrator's IAM Policy Simulator (or SimulatePrincipalPolicy with
PolicySourceArn set to the **IAM user ARN**, not an STS session ARN). Include
required context keys; MissingContextValues means incomplete verification.
Confirm the attached policies and the existing boundary/organization restrictions,
not just a simulation of the standalone proposed JSON.

| Check                                     | Exact scope / required context                                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| IAM reads and role creation/policy writes | Only the two named new roles; evaluate each action/resource separately                                                      |
| Managed policy attachment                 | Host role only; iam:PolicyARN = AmazonSSMManagedInstanceCore ARN                                                            |
| PassRole                                  | Host role only; iam:PassedToService = ec2.amazonaws.com; arbitrary role or Lambda must not be newly allowed                 |
| Instance-profile operations               | CodeCadenceExecutionHost profile; host role only                                                                            |
| SSM document creation/reads/tags          | The two named documents; aws:RequestedRegion = ap-south-1                                                                   |
| EC2 creation                              | Full RunInstances resource scenario, exact AMI/subnet/VPC, new host/volumes/NIC/SG and required tag/credit/metadata context |
| S3 ListBucket                             | Existing bucket; s3:prefix = execution-host/development/ or its workspace-list prefix                                       |
| S3 state access                           | GetObject/PutObject on the exact new state key; no new DeleteObject grant on state                                          |
| S3 locking                                | GetObject/PutObject/DeleteObject on the exact new .tflock only                                                              |

Use GetContextKeysForPrincipalPolicy to discover additional policy contexts.
Simulations do not execute operations and are not proof that every live service
request will succeed; report denials, missing contexts and unsupported resource
policy scenarios, rather than claiming universal deployment permission.
The existing successfully refreshed plan already exercised backend initialization
and lock acquisition/release, but does not prove RunInstances, CreateRole or
PassRole authorization. After grants, rerun the blocked read-only checks with
`codecadence` and verify the effective policies; no apply/dry-run mutation is needed.

The three proposed grants do not authorize the deployment user to read its own
policy/boundary metadata or simulate arbitrary principals. The administrator
must perform that review/simulation with their existing authorized session and
retain a sanitized report, or make an already-authorized profile available for
read-only verification. Do not silently add self-escalation/administrator rights
to the deployment user to make the verification tool run.

For backend metadata, verify expected bucket owner 068091562483, versioning
Enabled, SSE AES256, all four public-access blocks and the separate state key.
The current backend uses S3 SSE-S3 encryption, so no new KMS key/grant is required.
Never force-unlock, delete state, migrate Judge0 state or weaken a bucket policy.

Worker control StartSession access remains **post-provisioning**: bind it to the
actual new instance ID and fixed document. The Judge0 tunnel's existing hard-coded
instance/document restrictions remain unchanged. No wildcard target grant is
necessary merely to finish this preflight.

### 5. Private preparation after administrator confirmation

Only after the effective-permission/name checks succeed, prepare the owner-only
Neon operation under BROWSING.md's verified TLS/identity/backup procedure and the
reviewed control-schema.sql. Do not run migrations or seeds again. Suspend or
coordinate existing API clients for the explicit owner transaction; never send
owner credentials to workers or Render. Prepare the offline CA, bounded-validity
Redis SAN certificate, and three independent private control keys outside Git;
keep all application admission flags false.

Final runtime manifests cannot be signed off before the new Redis resource,
actual TLS socket/run_id/marker, role launch identities and provider identities
exist and pass verification. Prepare templates/release input hashes only; never
substitute invented resource identities. The instance ID, EIP and worker-control
session bindings are also unknown until separately approved provisioning.

If any Terraform input, boundary, tag/credit/network constraint, document or
backend input changes, regenerate a normally refreshed plan and request approval
for its new hash. Permission grants alone do not alter the old binary, but its
freshness and name-collision findings still require review before any later apply.
No apply or admission activation is part of this administrator handoff.

Simulator and boundary references:
https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_testing-policies.html
https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_boundaries.html

## Planning principal

Attach `iam-review-policy.json.example` only to the operator's approved planning
principal if the named reads are currently denied. It reads the two **new** roles
and one new instance profile; it grants no role mutation, PassRole, session, EC2
startup or admission. Existing read-only EC2/SSM metadata permissions are also
required for the normal refresh. A missing resource is acceptable; AccessDenied
must not be mistaken for absence.

`backend-policy.json.example` is separate: only the new S3 state object and its
lockfile, plus listing its prefix. No existing Judge0 state or state deletion.
The bucket must remain versioned, encrypted and private. The first plan cannot
be produced if this principal cannot read and lock that separate key.

## Provisioning principal (future, separately approved apply)

`iam-provision-policy.json.example` is the proposed IAM/SSM delta, not a complete
EC2 deployment policy. Review the exact trust and inline permission documents in
the saved plan before granting it. It permits only the two named roles, the
single named instance profile, the SSM agent managed-policy attachment, EC2-only
PassRole for the host role, and creation of the two fixed session documents.
It grants no DeleteRole/DeleteDocument, shell/RunCommand, credential creation,
old-role edits, or StartInstances/StopInstances. EC2/EBS/EIP provisioning still
requires the administrator's independently reviewed account deployment role.
No broad EC2 permissions are added to an application identity to make apply work.

Important: IAM cannot constrain PutRolePolicy/UpdateAssumeRolePolicy to one JSON
body. Someone authorized to edit these role definitions can broaden them. These
are administrator-only deployment privileges, never runtime, Render or worker
permissions. Do not grant this delta to an untrusted application principal.
Any absent permissions or organization boundaries must be resolved explicitly;
do not use AdministratorAccess or suppress Terraform refresh errors as a fallback.

## Exact runtime changes already expressed in main.tf

1. `CodeCadenceExecutionHost`: EC2 service trust; AmazonSSMManagedInstanceCore for
   the host agent; inline policy only AssumeRole on CodeCadenceExecutionTunnel,
   requiring session name `codecadence-execution-tunnel`.
2. `CodeCadenceExecutionTunnel`: trust only CodeCadenceExecutionHost with that
   exact session name. Read-only Mumbai EC2/SSM identity queries; StartSession
   only on Judge0 `i-0cb8b2e5473dcdb23`, requiring SessionDocumentAccessCheck,
   and only the CodeCadence-Judge0Tunnel document. Resume/terminate/data-channel
   permissions are restricted to the fixed session prefix **and** AWS session
   ownership/target tags. No EC2 lifecycle permissions.
3. `CodeCadence-Judge0Tunnel`: session document with fixed target-local 2358 to
   connector-local 2359, no arbitrary host/port parameters.
4. `CodeCadence-ExecutionControl`: session document limited to loopback worker
   ports 3361/3362. Creating it does not give anybody StartSession permission.

For worker-control sessions, use an administrator-reviewed operator role and the
**actual new instance ID after apply**. Grant StartSession on that exact instance
with SessionDocumentAccessCheck and only the execution-control document. Do not
grant wildcard-instance or shell-document access while the instance ID is unknown.
Restrict resume/terminate to that operator's own AWS session identity. Those
post-provisioning ARN bindings are intentionally not fabricated in this proposal.

Session document and ownership policy basis:
https://docs.aws.amazon.com/systems-manager/latest/userguide/getting-started-restrict-access-examples.html
https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-restrict-command-access.html

## Public API identity supplied by the operator

- Render service: `srv-dcoa02dckfvc73823680`
- API origin: `https://codecadence-api.onrender.com`
- Outbound IPv4 CIDRs: `74.220.52.0/24`, `74.220.60.0/24`

These are operator-supplied identities, not an authenticated dashboard assertion.
No Render configuration or deployment is changed by this preparation.
