# Deferred minimum Redis TLS change (design only)

Browsing uses no execution Redis. Do not activate workers or point current
plaintext clients at Upstash. TLS support alone is not Upstash certification.

1. Add a validated `EXECUTION_REDIS_TLS` option, closed/default false for existing
   local deployments. Managed production Redis requires true. Use the configured
   exact hostname as SNI, OS CA roots, minVersion TLSv1.2 and rejectUnauthorized
   true. No NODE_TLS_REJECT_UNAUTHORIZED=0, custom permissive identity callback,
   REST adapter, untrusted URL override or plaintext fallback.
2. Put these options in `createExecutionRedisConnection` in execution.queue.ts.
   Submission queue and worker helpers already inherit it. Reuse that helper in
   RateLimitModule instead of maintaining a separate TLS implementation. Keep
   current retry budgets, maxRetriesPerRequest, blocking duplicates, offline
   queue, reservation/Lua behavior, ownership and quotas unchanged.
3. Change RuntimeResourceVerifier's blanket `options.tls` rejection to an exact
   transport binding: expected TLS options + SNI + actual authorized TLS socket
   - configured host/port/user/database. Digest the bounded options as before;
     reject unexpected callbacks/cert overrides and any client/transport change.
     Do not merely remove the TLS rejection. Validate all actual DI producer,
     quota, worker and duplicated blocking clients.
4. Extend the existing manifest/readiness schema and release/protocol agreement
   to pin the reviewed transport. Fresh manifests must be generated for actual
   resources; stale plaintext manifests must not authorize TLS or vice versa.
   Preserve marker immutability, ACL WHOAMI, INFO run_id, resource ownership,
   role, release, cutover and opaque capability checks.
5. Upstash INFO run_id/ACL behavior and distributed consistency remain separate
   blockers. If the service cannot supply the current trusted identity or
   cross-connection guarantees, stop: do not replace server identity with just
   a hostname or accept eventually inconsistent quota ownership reads. A new
   reviewed provider attestation contract or a compatible managed Redis service
   is required. The PostgreSQL identity checks likewise must not be weakened to
   activate Neon processing.
6. Test trusted CA/hostname acceptance, invalid/expired/wrong-host certificates,
   plaintext and forged-client rejection, TLS reconnect and blocking duplicate
   behavior; then exact BullMQ 5.81.5/ioredis 5.11.1 BZPOPMIN fractional waits,
   XREAD BLOCK, Lua/PEXPIRE NX, retries/stalls, crash recovery and negative ACLs
   on a dedicated approved managed database. Confirm eviction OFF, persistence,
   plan/connection/command limits and failover behavior. Existing OSS Redis
   tests and the provider's generic BullMQ example are not proof of these gates.

No transport code, algorithms, runtime protocols or authorization flags were
changed for this deferred design. Scheduled execution still requires reviewed
production capabilities, fresh worker/provider readiness, a server-side private
Judge0 route and trustworthy remote admission fencing/drain before shutdown.
