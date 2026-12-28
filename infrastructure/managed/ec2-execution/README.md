# Separate application Redis and worker host — preparation only

**Superseded deployment draft:** use [DEPLOYMENT-REVIEW.md](DEPLOYMENT-REVIEW.md)
for the current t3a.medium/private-CA/Elastic-IP/control-plane proposal. The
older 8-resource plan and startup commands below are historical preparation,
not current apply instructions. Measurements remain valid as bounded evidence.

No Terraform apply, EC2 startup, public execution, IAM grant, Neon grant or
Judge0 change is authorized by these files. The new root is separate from
`infrastructure/terraform/judge0`; never import or move Judge0 state here.

## Measured sizing

On 2026-12-27 the existing Phase 6C runtime fixture was rebuilt from current
source on local Docker Desktop Linux, with added /proc sampling only. Real API,
Run Worker and Submit Worker bootstrapped against dedicated PostgreSQL 16.2 and
Redis 7.2.4. All 36 runtime assertions passed, including authenticated admissions,
quota accounting, provider-fixture completion, finalization and negative startup
checks. No AWS Judge0 execution was used. No published ports or application DBs.

| Process       |   Idle RSS | Observed peak RSS | Process lifetime high-water |
| ------------- | ---------: | ----------------: | --------------------------: |
| Run Worker    | 149.27 MiB |        154.59 MiB |                  160.19 MiB |
| Submit Worker | 149.21 MiB |        152.22 MiB |                  160.14 MiB |

These are process measurements under a bounded smoke workload, not container
working-set, maximum source/test-set load or production peak guarantees. The
measurement fixture has no per-worker production cgroup cap. All captured named
runtime containers, network, test image and private temporary context were removed.

Recommend **t3a.small provisionally**, 2 vCPU / 2 GiB, Standard credits. Compilation
and untrusted code run on Judge0, not this host. Both small and medium earn
24 credits/hour (20% baseline per vCPU); medium doubles RAM, not baseline CPU.
Budget: 384 MiB per worker, 384 MiB Redis including AOF rewrite/COW headroom,
512 MiB OS/Docker/SSM, remaining nominal 384 MiB reserve. Actual usable RAM is
less than the advertised 2 GiB. Keep worker concurrency at the reviewed settings.
Before admission, require loaded host MemAvailable >=256 MiB, no OOM/restarts,
worker working sets below caps and sufficient disk/CPU credits. Upgrade to medium
if actual peaks fail; do not mask shortage with swap or alter judging limits.

## Reviewed AWS resources and price basis

Read-only AWS identity matched account 068091562483, region ap-south-1. Judge0
`i-0cb8b2e5473dcdb23` was stopped, m7i-flex.large, root
`vol-0d6abf0e66f1375f3`, AMI `ami-09d8c1e69d114dbf7`.
Existing VPC `vpc-0c5bef9bdd60b7d53`, public subnet
`subnet-02e68846c02a72ade` / ap-south-1a, Judge0 security group
`sg-06613d9b4784fb3cd` has no ingress. This root only reads that VPC/subnet/AMI.

Fresh normally refreshed plan: 8 managed resources created, zero existing
resource updates/deletions/replacements: execution security group, EC2 instance,
IAM role, instance profile, SSM managed-policy attachment, fixed tunnel-role
assumption policy, 8-GiB encrypted gp3 data volume and volume attachment.
The EC2 resource also creates its retained encrypted 16-GiB gp3 root disk.
`prevent_destroy` protects instance, data disk and security group. No EIP, NAT,
load balancer, new VPC, Judge0 ingress or cross-instance volume attachment.
User data only ensures the SSM management agent; no automatic application,
Redis, tunnel, admission or monitor startup is installed.

AWS Price List read on 2026-12-27 (Linux, shared, Mumbai, On Demand):

| Item                                |                   Rate |              30 hours/month |
| ----------------------------------- | ---------------------: | --------------------------: |
| t3a.small, SKU T8SWDHAUEQUNJTCT     |           $0.0123/hour |                     $0.3690 |
| t3a.medium, SKU 3CWQ29MQC8QRRGVZ    |           $0.0246/hour |                     $0.7380 |
| Single-AZ gp3, SKU D7RMW443YWTMZ4V5 |      $0.0912/GiB-month | $2.1888 for retained 24 GiB |
| Auto-assigned public IPv4           |            $0.005/hour |                     $0.1500 |
| Standard surplus-credit charge      | $0; throttling instead |                          $0 |
| New-host subtotal, small / medium   |                        |       **$2.7078 / $3.0768** |

Small saves only $0.369/month at this uptime; medium is reasonable for unmeasured
load headroom. The estimate excludes startup/drain overtime, DNS/domain costs,
off-host backups/snapshots, outbound transfer, taxes, FX, Neon and existing
Judge0 costs. It is not a total INR 1,000 budget certification. Root/data EBS
charges continue while stopped. No Elastic IP: its retained idle hours would
add ongoing IPv4 cost. A paid stable EIP is not silently included.

At 730 hours, subtotals are $14.8178 small / $23.7968 medium, before those extras.
Standard credits are deliberate; depleted credits throttle. Never switch to
Unlimited automatically. Reconfirm [pricing](https://aws.amazon.com/ec2/pricing/on-demand/),
[public IPv4 charges](https://aws.amazon.com/vpc/pricing/) and
[credit behavior](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html)
before applying. The Price List API uses us-east-1 with Mumbai product filters.

## Connections and identities

Render cannot address the VPC private IP directly. Use an owned stable DNS name,
certificate with that exact SAN and a publicly trusted chain, verified Redis TLS
and strong restricted ACL credentials. DNS A must be updated and checked at every
start because an auto-assigned IPv4 changes. DNS-only proxy mode, not an HTTP
CDN. Provision/renew via DNS-01 without opening port 80. No insecure TLS flags,
IP-address certificates, public default user or REST proxy.

Get actual outbound CIDRs from the Render service dashboard. Supply only verified
IPv4 /24 or narrower ranges; default `[]` leaves port 6379 completely closed.
Shared Render egress ranges are not exclusive identity: TLS plus ACL passwords
remain mandatory. No 0.0.0.0/0 ingress. Copy runtime secrets only to the API's
private dashboard variables, never frontend build settings. Runtime and verifier
identities and marker/run_id must pass the existing verifier before readiness.

Workers use Linux host networking and exact DNS->127.0.0.1 mapping to retain TLS
hostname verification. They are trusted application processes, never sandboxes.
The existing server-owned fixed SSM tunnel listens on loopback 2359 and reaches
Judge0 loopback 2358. No Judge0 port, PostgreSQL or Judge0 Redis is published.
The host profile may assume only `CodeCadenceJudge0Tunnel`; destination-role
trust and the fixed session document need separate verification/approval.
No such trust/document was created by this plan. Configure the existing
`codecadence` server profile with credential_source=Ec2InstanceMetadata and the
dedicated role ARN, not workstation AWS keys. Install the existing tunnel unit,
Node 24, AWS CLI v2 and Session Manager plugin manually after host approval.
Do not run the tunnel as a worker or give containers private AWS credential files.

Read-only follow-up: SSM DescribeDocument returned InvalidDocument for the fixed
`CodeCadence-Judge0Tunnel` document. IAM GetRole for `CodeCadenceJudge0Tunnel`
returned AccessDenied, so its existence/trust cannot be certified. These are
explicit prerequisites beyond the 8-resource host plan: obtain authorized role
inspection and separately approve/install the existing fixed document and any
required narrowly scoped destination role/trust. Do not assume a successful plan
proves IAM prerequisites or future apply permissions. No IAM or SSM writes occurred.

## Neon and runtime activation blockers

Actual read-only TLS-verified preflight against the privately pinned direct Neon
endpoint, database OID and runtime role passed identity, PG16, read-only transaction,
certificate and `pg_control_system()` system-identifier access. **SELECT on
public.migrations is denied.** Protected bootstrap is NO-GO. No privileges changed.
Do not use the owner login. A separately reviewed execution-role grant needs
SELECT on receipts and existing verifier schema introspection, then all exact
manifest identity/definition pins must be checked on the actual clients. A
Neon compute restart can change server address; regenerate/reverify approved
pins rather than weakening address or system-identity checks.

Production admission remains expressly prohibited by the current profile guard;
the managed launcher also blocks worker roles. Named production Docker targets
use the existing guarded entrypoint, not a new authorization bypass. DISABLED
Submit Worker exits by design. Do not describe process creation as readiness.
Compose's `processing` profile is preparation only until manifests, authorization,
Neon receipts and distributed admission/drain integration are reviewed and tested.

The current lifecycle CLI pins the original Judge0 instance, volume, network and
Windows supervisor; do not repoint it at this host. Reuse it unchanged for Judge0.
The Render API needs an authenticated distributed closure/settlement receipt;
the local supervisor cannot attest it. This preparation does not implement that
missing controller or remove guards. No supported new-host automatic stop command
is provided until that closure and all queue/provider evidence can be verified.

## Future operator sequence (not executed)

PowerShell plan preparation, after verifying the host AWS profile:

```powershell
Set-Location D:\CodeCadence
$env:TF_DATA_DIR="$PWD\.dev-runtime\execution-host\terraform-data"
terraform -chdir=infrastructure/terraform/execution-host init -backend=false -lockfile=readonly
terraform -chdir=infrastructure/terraform/execution-host validate
terraform -chdir=infrastructure/terraform/execution-host plan -input=false -out="$PWD\.dev-runtime\execution-host\execution-host.tfplan"
terraform -chdir=infrastructure/terraform/execution-host show -json "$PWD\.dev-runtime\execution-host\execution-host.tfplan" > "$PWD\.dev-runtime\execution-host\plan.json"
Get-FileHash .dev-runtime/execution-host/execution-host.tfplan -Algorithm SHA256
```

The captured preparation plan is closed-ingress only. Before future apply,
configure approved encrypted/locked separate state backend and verified Render
CIDRs, regenerate and review the entire plan, then obtain explicit approval for
that exact plan. **Apply creates and starts a billable EC2 instance.** Only after
that approval: `terraform -chdir=infrastructure/terraform/execution-host apply <exact-approved-plan>`.
Never apply a plan generated from the Judge0 root. No apply was run here.

After provisioning approval, through authenticated SSM:

1. Verify the NEW instance, root/data volume IDs, AZ, network and Standard credits
   against approved Terraform outputs. Keep API admission closed.
2. Install Docker/Compose and tools. Inspect NVMe serial and `lsblk -f`; identify
   the exact new 8-GiB volume by EBS ID. Do not assume `/dev/sdf` naming, format an
   existing filesystem or run broad disk cleanup. Initialize only that approved
   blank disk, mount by UUID at `/srv/codecadence-redis`; require mountpoint and
   correct EBS ID before Docker. Set data directory owner 999:999.
3. Install reviewed source-only release under `/opt/codecadence`, digest-pinned
   linux/amd64 images and private files in `/etc/codecadence-execution/private`.
   Three independent 64-hex passwords; default user remains disabled. Redis key
   must be readable by UID/GID 999 only (e.g. owner root, group 999, mode 0640);
   worker secret files likewise must be readable only by the intended UID1000.
   Protect the host directory; never print `docker compose config` with resolved
   private env. AOF and logs contain application data; protect backups accordingly.
4. Fill host.env from the example. TLS cert/chain/CA, DNS, marker secret, runtime
   manifests and worker.env are private. Add the two closed role override files
   from run-worker.env.example and submit-worker.env.example; do not share one
   role manifest or launch identity between workers. Certs must be valid before
   service starts.
5. Build from a scanned source export, without enabling workers:

   ```bash
   docker build --target run-worker -f infrastructure/production/Dockerfile.api -t codecadence-api:REVIEWED_RELEASE .
   docker compose --env-file /etc/codecadence-execution/host.env -f infrastructure/managed/ec2-execution/compose.yaml up -d redis
   ```

6. Owner-authenticate via secret files; verify exact instance/disk, TLS, Redis
   version/run_id, empty DB and correct new target before SET marker NX. Never
   reinsert a marker automatically when existing state disappears. Runtime cannot
   mutate the marker or administer Redis; verifier is read-only. Start the existing
   fixed tunnel only after Judge0 identity/readiness is approved; no auto wakeup.
7. Resolve all activation blockers first. With separately verified role manifests
   and processing authorization, future command:

   ```bash
   docker compose --env-file /etc/codecadence-execution/host.env -f infrastructure/managed/ec2-execution/compose.yaml --profile processing up -d run-worker submit-worker
   ```

   Fresh digest is required per role/release/resource pin. Verify actual DI clients,
   queue/worker readiness, terminal release and provider identity before any new
   admission. Do not edit flags to work around unsupported production admission.

## Session shutdown, backup and restore

Local disposable Redis verification passed five assertion groups: TLS-only/
noeviction/AOF settings; restricted ACLs; actual BullMQ 5.81.5, Lua and separate
blocking clients; graceful same-volume recovery; and cold-copy restoration onto
a separate volume retaining quota evidence, marker and completed job.
These assertions also passed against the prepared image, Redis 7.2.17 pinned to
`sha256:6a8e28edea75d4d5e9c98447447cc6c69f5ddb451f79177b10d76e877a6bdee5`.
The original 7.2.4 version remains a legacy local fixture only, not a proposed
new public deployment. The [7.2.17 security release](https://github.com/redis/redis/releases/tag/7.2.17)
is a patch in the existing compatibility line, not a change to quota algorithms.
One configuration defect was found and fixed **only in the new entrypoint**:
Redis 7.2.4 AOF `EXEC` replay rejects transactions when `user default off` also
leaves its command permissions empty. The explicit default user now has internal
replay permissions but remains `off resetpass`, with no usable authentication.
Tests require anonymous/default-user rejection, all negative runtime ACL checks,
no CRITICAL AOF errors and retained queue state after both restarts. A PING-only
health check is insufficient evidence of successful replay. Existing Redis
deployment files and Lua scripts were not changed.

Close Run and Submit admissions through the future authenticated distributed
fence, settle in-flight admissions, and repeatedly verify: submission/outbox
state, worker leases, unresolved provider attempts, BullMQ active/waiting/delayed/
prioritized/waiting-children work and Judge0 Resque/working/pending requests.
Unknown evidence blocks stopping either host. Keep recovery and terminal quota
release authorized while admission is closed. Preserve committed replays.

After all gates pass, stop workers normally, stop the fixed tunnel, then gracefully
stop Redis (AOF fsync, no force). Check exit/logs and verify no listener/process
continues writing. Cold-back up the **whole** mounted Redis data directory,
including multipart `appendonlydir` manifest, base and increment files. Hash and
encrypt the archive, copy off-host through the approved operator connection and
verify its checksum before any storage operation. Retaining only a dump or one
increment file is not a valid AOF backup. Keep the original disk; do not delete,
detach or overwrite it. EBS snapshots are an optional separately priced approval.

Restore only onto a new empty isolated disk first, with the same verified Redis
version/ACL config and correct UID999 ownership. Restore all files, start with
admission and workers closed, validate marker and queue/reservation evidence,
then run PostgreSQL-authoritative reconciliation. Redis rollback alone cannot
rewind Neon: old reservations and jobs need existing recovery/fencing rules and
new runtime pins. Cold restore testing does not prove arbitrary power-loss,
network partition, disk loss or combined Neon/Redis point-in-time recovery.

Use the existing guarded Judge0 lifecycle stop only after its own application and
provider drain evidence is valid. New-host stop requires a separately integrated
identity/drain receipt; do not use a raw AWS stop as a substitute. Never force
stop, `compose down -v`, FLUSHDB/FLUSHALL, reset quotas or delete volumes.
