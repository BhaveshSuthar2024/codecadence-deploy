# Managed execution: offline implementation, deployment NO-GO

No hosted Redis tests, Railway deployment, AWS API calls or EC2 startup occurred.
Managed credentials were unavailable. Admission/processing/recovery flags remain
false. The browsing API remains independent of Redis and Judge0.

| Component                             | Verified result                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Redis factories/verifier              | Implemented; local unit and actual certificate-handshake tests passed                                            |
| Upstash BullMQ/Lua/blocking/recovery  | Pending: no disposable target credentials                                                                        |
| Upstash consistency                   | NO-GO under the documented single-connection/eventual contract; finite tests cannot replace guarantees           |
| Railway account limits and worker RSS | Pending: no account access or authorized running workers; no numbers fabricated                                  |
| Private provider transport            | Local mTLS relay tested; server/IAM/DNS/certs/SSM installation and actual Judge0 verification pending            |
| Neon execution bootstrap              | Not certified: verifier requires system identity and migration receipts unavailable to the browsing runtime role |
| Distributed admission closure/drain   | Pending; a local supervisor receipt cannot attest Render/Railway closure                                         |

## Railway account and service setup (do not deploy yet)

1. Open workspace Billing/Plan. Confirm actual plan, remaining credits, RAM/CPU,
   service/project limits, network restrictions, egress and spend caps. Published
   [plan limits](https://docs.railway.com/pricing/plans) are not actual-account
   verification. [Free services](https://docs.railway.com/pricing/free-plan) can
   remain awake while workers poll queues. Do not certify the INR 1,000 budget
   from public prices or assumed sleeping behavior.
2. Prepare two private services from the sanitized monorepo, root `.`, Dockerfile
   `infrastructure/production/Dockerfile.api`, config paths
   `infrastructure/managed/railway.run-worker.json` and
   `infrastructure/managed/railway.submit-worker.json`. One replica each, auto
   deploy OFF, restart NEVER, no public domain or TCP proxy. **Do not deploy.**
   Current managed worker commands intentionally reject startup. Never select a
   raw entrypoint to evade that boundary. Verify effective Docker ENTRYPOINT/CMD
   on the actual platform before startup; do not duplicate a command as CMD.
3. Keep `workers.env.example` closed. Later resource manifests must pin the exact
   release, schema receipts, role, Redis TLS/socket identity, provider and cutover.
   No test-only authorization or Neon owner credentials on Railway. Do not relax
   PostgreSQL/Redis verifier contracts to make managed services appear ready.
4. After genuinely authorized isolated worker bootstrap, measure existing worker
   processes, not the Node measurement process:

   ```powershell
   railway ssh --service codecadence-run-worker -- node ops/worker-memory.mjs
   railway ssh --service codecadence-submit-worker -- node ops/worker-memory.mjs
   ```

   Confirm project/environment selection first. Record idle and loaded RSS/HWM
   and Railway container metrics. Missing processes remain missing. RSS is not
   container billing RAM. Estimate cost from measured container GB * hours/730 *
   account RAM price, plus CPU, egress, Redis commands and relay usage. Actual
   worker idle/peak measurements are pending; the reader's tests use synthetic
   /proc data and are not measurements.

## Server-owned private Judge0 connection

```text
Run/Submit workers -> Railway private egress relay
 -> certificate-verified HTTPS + approved client certificate
 -> operator-controlled Linux connector
 -> loopback 2359 SSM forwarding -> existing EC2 loopback Judge0:2358
```

The private egress service uses `Dockerfile.provider-relay`, contains no AWS
credentials and has no public domain. Both relay modes retain the actual Judge0
X-Auth-Token; neither fills in a token for anonymous callers. Ingress requires
trusted client certificates and exact approved certificate fingerprints. No
redirects, blind retries or payload logs; methods, paths, body and time are bounded.
Client revocation requires removing its fingerprint and a controlled restart;
do not assume instantaneous distributed revocation.

Account-specific prerequisites, NOT provisioned here:

1. Identify an existing approved Linux connector host, its cost and stable DNS.
   No host was created or included in a verified budget.
2. Install Node 24, AWS CLI v2 and the Session Manager plugin there. Configure
   server-owned short-lived profile `codecadence`, using dedicated assumed role
   `CodeCadenceJudge0Tunnel` in account 068091562483 / ap-south-1. Do not copy
   workstation keys into Railway. Scope IAM to required metadata reads and the
   exact instance/session document; review trust/session-channel permissions.
3. Under a separate AWS-change approval, install `provider-session-document.json`
   as `CodeCadence-Judge0Tunnel`. It fixes remote port 2358/local port 2359 and has
   no arbitrary remote-host parameter. The source follows the [Session document
   schema](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-schema.html);
   no AWS-side validation or IAM/document change occurred.
4. Fill `provider.env.example` privately with current AMI, subnet/VPC, primary
   ENI, security groups and certificate paths. Preflight verifies caller and
   instance/volume/network identity, refuses stopped instances and never starts
   or stops EC2. Install `provider-tunnel.service` as
   `codecadence-provider-tunnel.service` and `provider-relay.service` as
   `codecadence-provider-relay.service`, without enabling boot startup. Use
   separate OS accounts `codecadence-provider` and `codecadence-relay`; the relay
   must not read the tunnel account's AWS credential cache.
5. Issue a connector server certificate with its DNS SAN and separate restricted
   client CA/leaf credentials. Keep keys private (0600 for files). Ingress needs
   the server key/cert, client CA and approved client certificate SHA-256 pins.
   Map TCP 443 to relay 8443 with L4 pass-through; do not terminate mTLS in a
   generic HTTP proxy. Never publish EC2 Judge0 or connector port 2359.
6. Railway egress secrets: `PROVIDER_RELAY_MODE=egress`, fixed
   `PROVIDER_RELAY_ORIGIN=https://CONNECTOR_DNS`, `PROVIDER_CLIENT_KEY_PEM`,
   `PROVIDER_CLIENT_CERT_PEM`, `PROVIDER_SERVER_CA_PEM`. Use private multiline
   variables, or reviewed `/run/secrets/` files; conflicting sources are rejected.
   Approval defaults to NOT_APPROVED. Only after installation review set
   `PROVIDER_RELAY_APPROVAL=APPROVED_PRIVATE_TRANSPORT`. This approves transport,
   not application judging or admission.
7. Future worker URL: `http://judge0-egress.railway.internal:2358`, with the real
   private Judge0 token. Never put AWS keys, Redis REST tokens or client keys in
   the frontend. The actual runtime verifier must establish authenticated
   provider identity/configuration/language/MLE compatibility through this route.

Only during a separately authorized future session, after the existing lifecycle
CLI has started EC2 and all server installation checks pass:

```bash
sudo systemctl start codecadence-provider-tunnel.service
sudo systemctl status codecadence-provider-tunnel.service --no-pager
sudo systemctl start codecadence-provider-relay.service
sudo systemctl status codecadence-provider-relay.service --no-pager
```

The tunnel is operator-controlled, restart disabled, and cannot wake EC2. Missing
identity or a port conflict aborts; never replace another listener. Unit/process
startup is not application readiness. Real AWS connectivity remains unverified.

## Final gates and safe shutdown

Use the real matrix in REDIS-TLS.md, provider identity, process/resource loss,
recovery/idempotency, quotas and authenticated distributed admission fences.
Before shutdown close BOTH admissions, settle in-flight admissions, repeatedly
verify application and provider drain including unresolved attempts, stop
workers, stop the ingress relay and server tunnel, then use the existing lifecycle stop operation.
Unknown evidence means BLOCKED. The local Windows supervisor cannot attest
distributed closure. No false local receipt, legacy fallback or new quota
algorithm is introduced by these preparation files.
