# Redis TCP/TLS: implemented locally; managed execution remains closed

The shared Run/Submit connection factory supports EXECUTION_REDIS_TLS=true,
exact hostname SNI, TLS >=1.2, certificate validation and trusted CA roots.
RateLimitModule reuses it without changing lazy/offline/retry policies. Workers
and BullMQ blocking duplicates inherit the same options. No Lua or quotas changed.

The actual DI verifier retains host/port/user/password/database, marker,
ACL WHOAMI and INFO run_id checks. It additionally requires exact TLS options,
a genuine authorized TLSSocket, peer hostname, immutable options and socket
identity. A reconnected socket requires fresh verification. Plain objects,
permissive callbacks and per-client CA overrides cannot satisfy verification.

TLS requires verification.redis.transport in a fresh release manifest:
{protocol:"REDIS_TLS_V1",servername:"EXACT_HOST",rejectUnauthorized:true,minVersion:"TLSv1.2"}.
An old manifest without transport pins means plaintext only; it cannot authorize
TLS. Protected readiness includes the transport and manifest digest. Stage 4.1
isolated plaintext profiles reject a TLS selector instead of silently ignoring it.
No active manifest or runtime flag was changed.

Local certificate tests cover actual trusted, untrusted, expired and wrong-host
TLS handshakes. These are NOT Redis/BullMQ/Upstash integration results. Docker
Desktop and managed test credentials were unavailable; live suites are pending.

## Upstash compatibility: NO-GO under its documented consistency contract

[Consistency](https://upstash.com/docs/redis/features/consistency) documents
single-connection causal consistency and eventual replication, and says the old
strong-consistency mode was deprecated. API, workers, blocking connections and
reconciliation use independent connections. Finite successful command tests
cannot prove the required cross-connection consistency or failover guarantees.
Do not change Lua, introduce REST sync-token workarounds or weaken identity gates.

[ACL/TLS](https://upstash.com/docs/redis/features/security),
[compatibility](https://upstash.com/docs/redis/overall/compatibility),
[persistence](https://upstash.com/docs/redis/help/faq) and
[eviction](https://upstash.com/docs/redis/features/eviction) are documented.
Actual plan guarantees, real run_id, restricted ACL identities, eviction OFF,
connection budgets and recovery are unverified. Obtain provider evidence that
satisfies the existing contract or choose a compatible managed Redis service.
No provider is silently substituted.

## Dedicated live verification prerequisites (all pending)

Use a disposable database, not an application database. Verify console database
ID and exact TCP hostname, authorized certificate, runtime/verifier ACL users,
pinned run_id and an owner-installed non-expiring unique resource marker before
any test mutation. Runtime clients must not replace/delete that marker. Never
use FLUSHDB/FLUSHALL or wildcard cleanup. Existing local-only suite guards remain.

Required matrix:

- Actual Run quota/queue, Submit queue and both worker/blocking client options.
- EVAL/EVALSHA and actual application reserve/inspect/rollback/release/cancel Lua.
- PEXPIRE NX, hashes/zsets, fractional BZPOPMIN, XREAD BLOCK and streams used by
  BullMQ 5.81.5 / ioredis 5.11.1.
- Duplicate IDs, completed/failed retention, stalled jobs, crash/reconnect recovery.
- Negative ACLs, 10/day boundary, UTC reset, cooldown and concurrency isolation.
- Independent-client and failover guarantees, storage persistence, eviction OFF,
  data-loss response and actual connection/command budgets.

Future private input names: UPSTASH_TEST_DATABASE_ID, UPSTASH_TEST_HOST,
UPSTASH_TEST_PORT, UPSTASH_TEST_RUNTIME_USERNAME, UPSTASH_TEST_RUNTIME_PASSWORD,
UPSTASH_TEST_VERIFIER_USERNAME, UPSTASH_TEST_VERIFIER_PASSWORD,
UPSTASH_TEST_EXPECTED_RUN_ID, UPSTASH_TEST_MARKER,
UPSTASH_TEST_DISPOSABLE_APPROVAL=APPROVED_DISPOSABLE_TEST.
Store only in ignored .dev-runtime/private/. No values in Git, CLI args or chat.
