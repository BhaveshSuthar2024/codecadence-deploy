# codecadence-terraform: verified permission gaps

Policy review and local JSON preparation, 2026-12-28. No live IAM policy, access
key, infrastructure or runtime configuration was changed. This assessment supersedes the generic
suggestion to attach all three policies in IAM-REVIEW.md wholesale.

## Verified identity and access

- Profile `codecadence`, account `068091562483`, IAM user
  `arn:aws:iam::068091562483:user/codecadence-terraform`.
- Existing authorized ListRoles returned neither CodeCadenceExecutionHost nor
  CodeCadenceExecutionTunnel. No additional ListRoles permission is needed.
- GetRole, GetRolePolicy, ListRolePolicies, ListAttachedRolePolicies and
  ListRoleTags are denied for both proposed roles. GetInstanceProfile is denied
  for CodeCadenceExecutionHost. A denied read does not prove a write is denied.
- GetPolicy on the four supplied policy ARNs was denied. GetUserPolicy for each
  of the three custom names was also denied. The user subsequently supplied three
  policy documents; the comparison below uses those documents, not an assertion
  of independent AWS verification of their attachment/default versions.
- Self-simulation is denied; previous self policy/group/boundary metadata reads
  were denied too. Do not grant administrator access to work around this.

## Planning reads: paste-ready scope

Use `console-planning-reads.json`, which contains actual account and
resource identifiers. It adds only the required scoped role/policy/profile
reads; no account-wide IAM listing, provisioning or PassRole. The additional
denied ListRoleTags call was diagnostic and is not added to this planning policy.
An administrator must first rule out an explicit deny or boundary restriction;
another Allow cannot override those restrictions.

## Backend access: no additional policy recommended

Given the user's stated PowerUserAccess attachment, its current documented
default policy allows S3, SSM, EC2 and ECR actions; its main exclusion is IAM,
Organizations and Account actions (with listed exceptions). The preceding real
Terraform plan also successfully initialized the separate backend and acquired
and released its lock. Do not attach backend-policy.json.example merely because
it exists: it is the complete scoped requirement, not a proven missing delta for
this user. A narrow additive Allow cannot narrow existing PowerUserAccess.

No new SSM document/provisioning permission policy is recommended on this
evidence either. Any effective boundary, explicit deny or bucket/organization
restriction still requires administrator review; duplication is not a remedy.

## Supplied documents: comparison result

The first document grants role management and EC2 PassRole only for
`CodeCadenceJudge0EC2Role`, profile management only for
`CodeCadenceJudge0InstanceProfile`, and GetPolicy/GetPolicyVersion only for
AmazonSSMManagedInstanceCore. Its global listing statements are already enough
for ListRoles/ListInstanceProfiles/ListPolicies. None of these scoped management
grants matches either new role or the new profile.

The second document adds GetRolePolicy/ListRolePolicies only for the old Judge0
role. The third document is identical to the first: it contains IAM statements,
not ECR permissions. Confirm its console label/default version; do not assume
its name is evidence of different contents. None of the supplied documents
contains a Deny; other policies and boundaries remain unverified.

## Provisioning: paste-ready additions for the reviewed create plan

Use `console-provisioning.json` together with the separate planning policy.
It contains only new-role CreateRole/TagRole/PutRolePolicy, the constrained SSM
managed-policy attachment, the new-profile Create/Tag/AddRole operations and
the exact new-host EC2 PassRole grant. All those action/resource pairs are absent
from the supplied documents. There is no duplicate S3/EC2/SSM/ECR grant and no
duplicate GetPolicy/GetPolicyVersion/ListRoles/ListInstanceProfiles/ListPolicies.

These additions target the reviewed **13-create** plan, not arbitrary future
IAM maintenance or destroy. UpdateAssumeRolePolicy, untagging, detach/remove,
role/profile deletion and boundary mutation are intentionally omitted. Initial
CreateRole carries the trust document; the current configuration uses separate
inline-policy resources and has no in-role inline/managed-policy block needing
destructive creation cleanup. A later update, rollback or destroy needs its own
reviewed plan and permissions. Partial apply must be investigated; do not grant
delete rights or retry mutations blindly to clean it up.

The older iam-provision-policy.json.example is a broader generic requirement
set, not this user's missing-only console policy. Do not attach both. These
new local JSON files do not alter the Terraform configuration or saved plan.

The missing new-host PassRole statement included in console-provisioning.json is:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PassOnlyExecutionHostRoleToEC2",
      "Effect": "Allow",
      "Action": "iam:PassRole",
      "Resource": "arn:aws:iam::068091562483:role/CodeCadenceExecutionHost",
      "Condition": {
        "StringEquals": { "iam:PassedToService": "ec2.amazonaws.com" }
      }
    }
  ]
}
```

The supplied policies grant PassRole only on the old Judge0 role. This grants no
PassRole on CodeCadenceExecutionTunnel or any existing Judge0 role. Do not bind
it to a fabricated future instance ID. An additional narrow statement cannot
restrict any broader PassRole permission already present in a custom policy.

## Console inspection needed

1. Use an existing authorized administrator console session in account 068091562483. The restricted user's console has the same read restrictions
   as its CLI; do not use the locally configured unrelated default account.
2. IAM -> Users -> codecadence-terraform -> Permissions: verify the four supplied
   policies are actually attached, directly or through a group. Record type/ARN.
3. For a managed policy, verify that the supplied JSON is its default version
   (not an obsolete version); for an inline policy compare its JSON. In particular
   resolve the duplicated first/third documents. Do not replace existing policies.
4. Inspect the user's Permissions boundary and its actual managed-policy JSON,
   plus applicable inherited/group policies and organization/resource denies.
   The planned new roles currently have no configured permissions boundary;
   an account-mandated boundary is a Terraform input change requiring a new plan.
5. The user's inline-policy aggregate quota was reached when adding provisioning.
   Do not retry Create inline policy, split policies or strip whitespace. Using
   an existing authorized administrator session, open IAM -> Policies -> Create
   policy -> JSON, paste the unchanged console-provisioning.json and name this
   **customer-managed policy** `CodeCadenceExecutionProvision`. Then open IAM ->
   Users -> codecadence-terraform -> Permissions -> Add permissions -> Attach
   policies directly, select that exact customer-managed policy and attach it.
   Expected ARN: `arn:aws:iam::068091562483:policy/CodeCadenceExecutionProvision`.
   Inspect any same-named policy before changing or reusing it. Leave an already
   successful planning-read policy and all existing policies untouched. If the
   planning-read policy has not been added and cannot fit inline, use the same
   customer-managed procedure with console-planning-reads.json and its distinct
   name. Do not attach duplicate planning grants or a backend policy. No AWS
   attachment or Terraform apply was performed by this local correction.

IAM's user inline quota is 2,048 characters **in aggregate across all inline
policies**; whitespace does not count. Each customer-managed policy has a
6,144-character quota. The unchanged provisioning JSON is 1,221 non-whitespace
characters and the planning JSON is 493, so the provisioning document fits the
customer-managed limit. The error is not evidence that this individual document
is too large or that its permission constraints need shortening. Administrative
CreatePolicy/AttachUserPolicy rights stay with the existing administrator;
do not add self-grant rights to the deployment user.

The repository's similarly named CodeCadenceJudge0ECRAccess is an inline policy
on the Judge0 instance role in infrastructure/terraform/judge0/iam.tf. That does
not establish the contents or attachment of the user policy supplied by name.

References:
https://docs.aws.amazon.com/aws-managed-policy/latest/reference/PowerUserAccess.html
https://docs.aws.amazon.com/IAM/latest/APIReference/API_AddRoleToInstanceProfile.html
https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_iam-quotas.html
https://raw.githubusercontent.com/hashicorp/terraform-provider-aws/v6.73.0/internal/service/iam/role.go
