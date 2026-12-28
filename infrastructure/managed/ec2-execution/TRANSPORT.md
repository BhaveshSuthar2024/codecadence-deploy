# Managed Judge0 transport — prepared, not deployed

Do not apply the firewall plan, publish these candidates, start EC2 or enable
admission during preparation. The deployed API remains DISABLED. Quota,
idempotency, finalization, provider verification and verdict logic are unchanged.

## One provider identity

All roles use **JUDGE0_URL=http://127.0.0.1:2359**. The verifier hashes that exact
URL together with the actual provider version and configuration digest. Do not
substitute a public URL in only one role or fabricate matching resource IDs.

- Workers: canonical loopback → fixed SSM tunnel → existing Judge0 loopback 2358.
- Render: canonical loopback → bundled egress relay → mTLS
  https://65.2.231.227:8443 → execution-host ingress → fixed SSM loopback 2359.

The API and worker images include the same existing relay module. The managed
launcher starts egress only for an approved PROTECTED_PRODUCTION configuration,
after its existing closed-admission validation and before spawning NestJS.
DISABLED browsing starts no relay. Workers continue to use the existing SSM path;
the shared worker image also hosts the separate Compose ingress service.

Egress listens only on 127.0.0.1:2359, independent of Render's PORT. The ingress
uses port 8443 as UID 1000 without privileged-port capability, Docker socket or
new IAM grants. No direct Judge0 ingress, purchased domain or Elastic IP is added.

The relay performs at most one upstream attempt per incoming request, preserves
the Judge0 authentication header and body/query, rejects redirects, and bounds
requests. It does not guarantee exactly-once provider execution. A disconnect or
timeout after a POST is ambiguous and must never trigger blind resubmission.

## Certificates and private sources

The actual private directory is recorded in the ignored file
.dev-runtime/execution-host/provider-transport-preparation.json. It is a new
child of the existing ACL-restricted private directory outside Git.

| Destination                             | Private source relative to that directory                                |
| --------------------------------------- | ------------------------------------------------------------------------ |
| Host private/provider_server_key        | host/provider_server_key                                                 |
| Host private/provider_server_cert       | host/provider_server_cert                                                |
| Host private/provider_client_ca         | host/provider_client_ca                                                  |
| Host private/provider-relay.env         | host/provider-relay.env; remains NOT_APPROVED until the approved session |
| Render secret file provider_client_key  | render/provider_client_key                                               |
| Render secret file provider_client_cert | render/provider_client_cert                                              |
| Render secret file provider_server_ca   | render/provider_server_ca                                                |

The independent provider CA is separate from Redis. Its encrypted signing key and
passphrase stay offline and are never deployed. Server SAN includes the retained
IP 65.2.231.227; the client has clientAuth usage. Both key pairs, issuer signatures,
validity and server IP identity were checked. Certificates expire after 90 days;
the exact dates and public fingerprints are in the ignored preparation record.
No current Judge0 token was fabricated or copied from historical tracked files.

Ingress requires the trusted client CA AND exact approved client certificate
SHA-256 fingerprint. Egress verifies the server's chain, expiry and IP SAN; it
sends no invalid IP SNI and never overrides hostname verification. Startup also
checks certificate usage, key pairing and direct issuer relationship.

Host private directory remains root-owned 0700. For the ingress, install its
private key as UID 1000, mode 0600, and mount only the three required files.
Do not rely on Compose uid/gid settings to change bind-mounted file ownership.
The role-manifest directory must be traversable by UID 1000 (owner 1000, 0700)
when the separately verified role manifests are installed.

Render mounts files at /etc/secrets. The guarded launcher copies only the three
named PEM files into an owned temporary directory (0700, files 0600), verifies
them, binds the loopback relay, then starts the API. It removes those copies on
startup failure or child exit. Relay failure requests API shutdown; failed
transport cannot select a legacy provider or grant admission authorization.

For rotation: issue new leaves privately, stage the new client fingerprint with
the old one only for the approved transition, keep admission closed, drain,
restart ingress/API to discard TLS sessions, verify the new certificate, then
remove the old fingerprint. CA or retained-IP changes require newly verified
trust/identity configuration. Never change permissions to expose the signing key.

## Exact Render settings

Keep existing verified Neon TLS, authentication, Google, mail and origin values.
Keep Docker context at repository root, Dockerfile at
infrastructure/production/Dockerfile.api, and command override empty. Deploy only
the exact reviewed matching API/worker candidate release after approval.

Upload the three Render secret files listed above; never put their contents into
the source export, build arguments, logs or frontend variables. Then set:

```dotenv
NODE_ENV=production
NODE_IMAGE=node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
JUDGE0_URL=http://127.0.0.1:2359
PROVIDER_RELAY_APPROVAL=APPROVED_PRIVATE_TRANSPORT
PROVIDER_RELAY_MODE=egress
PROVIDER_RELAY_ORIGIN=https://65.2.231.227:8443
PROVIDER_CLIENT_KEY_FILE=/etc/secrets/provider_client_key
PROVIDER_CLIENT_CERT_FILE=/etc/secrets/provider_client_cert
PROVIDER_SERVER_CA_FILE=/etc/secrets/provider_server_ca
RUN_CODE_ADMISSION_ENABLED=false
SUBMISSION_ADMISSION_ENABLED=false
RUN_CODE_WORKER_ENABLED=false
SUBMISSION_WORKER_ENABLED=false
SUBMISSION_LOCAL_ENABLED=false
EXECUTION_PROTECTED_INTEGRATION_ENABLED=false
EXECUTION_PROTECTED_ENQUEUE_ENABLED=false
```

These transport values and mounts may be staged with RUNTIME_PROFILE=DISABLED;
that profile will not launch the relay or contact Judge0. Do not switch to the
closed protected profile until the real provider, Redis and role pins are ready.

During the separately approved live session, the remaining closed API settings
come from generated, validated private configuration, not guessed values:

| Variable                          | Value/source                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| RUNTIME_PROFILE                   | PROTECTED_PRODUCTION                                                                            |
| RUN_CODE_RECOVERY_ENABLED         | true                                                                                            |
| SUBMISSION_DISPATCH_ENABLED       | true                                                                                            |
| SUBMISSION_RECONCILIATION_ENABLED | true                                                                                            |
| EXECUTION_REDIS_TLS               | true                                                                                            |
| EXECUTION_REDIS_HOST              | 65.2.231.227                                                                                    |
| EXECUTION_REDIS_PORT              | 6379                                                                                            |
| EXECUTION_REDIS_TLS_SERVERNAME    | redis.codecadence.internal                                                                      |
| EXECUTION_REDIS_TLS_CA_PEM        | Existing private server/redis_ca certificate; not the provider CA                               |
| EXECUTION_REDIS_USERNAME          | cc_runtime                                                                                      |
| EXECUTION_REDIS_PASSWORD          | Existing private server/redis_runtime_password, entered as secret                               |
| EXECUTION_CONTROL_KEY             | API key from existing private render/execution-overlay.private.json, entered as secret          |
| JUDGE0_AUTH_TOKEN                 | Privately verified current deployed Judge0 authority; not available from this preparation       |
| RUNTIME_RELEASE_ID                | Generated common coordinated release ID                                                         |
| RUNTIME_LAUNCH_ID                 | Generated API-specific launch ID                                                                |
| RUNTIME_SOURCE_DIGEST             | runtimeDigest(runtimeReleaseFiles()) of the exact compiled artifact, NOT the source-export hash |
| RUNTIME_POSTGRES_RESOURCE_ID      | Freshly verified Neon identity                                                                  |
| RUNTIME_REDIS_RESOURCE_ID         | Verified Redis marker identity                                                                  |
| RUNTIME_PROVIDER_RESOURCE_ID      | Hash of canonical URL, verified version and configuration digest                                |
| RUNTIME_CUTOVER_EPOCH             | Generated shared closed epoch                                                                   |
| RUNTIME_CUTOVER_AT                | Validated cutover timestamp                                                                     |
| RUNTIME_MANIFEST_PATH             | /etc/secrets/runtime-api.json, uploaded as Render secret file runtime-api.json                  |

Preserve all admission/worker flags false on the API and all test-only variables
unset. Use the exact generated manifest for API, not a worker manifest. Stage
secret files/variables, save and manually deploy the reviewed commit. Verify the
displayed commit, protected closed readiness, actual TLS clients and signed
three-peer control. Never enable admission to repair startup failure.

## Host start order after separate approval

1. Revalidate both resource identities and the freshly reviewed firewall plan.
   Apply only after explicit approval. This preparation does not apply it.
2. Start both instances through the guarded operator procedures. Mount the exact
   retained Redis disk and verify its marker; do not replace the marker.
3. Privately verify current Judge0 credentials, image/source patches, limits and
   provider queues. Establish the existing fixed SSM tunnel on loopback 2359.
4. Install the reviewed digest-pinned image, private ingress files and exact
   client pin. Enable only the transport profile after that approval:

   ```bash
   docker compose --env-file /etc/codecadence-execution/host.env -f /opt/codecadence/infrastructure/managed/ec2-execution/compose.yaml --profile transport up -d provider-relay
   ```

5. Verify mTLS through the restricted endpoint, then create actual per-role
   manifests using fresh Redis run_id, verified provider and database identities.
   Start authorized workers with admission still closed and activate only the
   Render closed protected profile described above.
6. Run OPERATOR-SMOKE.md and signed repeated drains. Stop normally; no forced
   shutdown with unresolved work. Stop the relay only after provider drains so
   response loss is not mistaken for a safe provider retry.

## Verification scope

The Windows/local relay unit suite and disposable Linux transport suite use only
ephemeral certificates and an HTTP provider fixture. The latter exercises the
actual managed launcher as UID 1000 with private file mounts, real mTLS and
loopback binding. Its application child is a test double; it is not evidence of
Nest/Neon startup, real Judge0 verdicts or deployed Render operation.

Local API/worker image IDs and the normally refreshed firewall plan are recorded
under ignored .dev-runtime/execution-host. No image publication, Render rollout,
active manifest generation, AWS startup or firewall apply occurs in this phase.
