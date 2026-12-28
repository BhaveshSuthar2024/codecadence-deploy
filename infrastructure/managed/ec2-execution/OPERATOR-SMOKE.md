# Production-compatible operator smoke under closed admission

This procedure uses the deployed API, actual Redis/Neon and authorized EC2
workers. It does not use the isolated localhost supervisor as production evidence.
It does not add an operator bypass, direct queue producer or privileged HTTP route.

## Preconditions

- Transport and all three role manifests are verified against the same canonical
  provider identity/release/epoch. Provider is genuinely ready; workers have real
  processing authorization; API admissions are both false.
- A normal authenticated, onboarded operator account is available. Use existing
  cookie/CSRF/origin protections. Keep credentials and request receipts private.
- Capture baseline SQL, quota and queue counts read-only. Verify owned keys,
  resource identities, signed peer status and no unknown admission flights.
- Set a session deadline and stop sending new requests well before minute 20.

## Closed-path checks

1. Use normal login and owner-scoped reads through the deployed frontend/API.
2. Send at most one bounded new Run request to POST /api/v1/executions and one
   bounded new Submit request to POST /api/v1/submissions, with fresh client UUID
   Idempotency-Key values and valid CSRF/origin. Both must reject as unavailable
   with no new execution/submission ID. A 401/403 authentication failure is NOT
   proof of the closed-admission check; fix authentication before judging it.
3. Recheck SQL/Redis authoritative ledgers. No quota consumption, reservation,
   queue job, new durable attempt or provider submission may have been created.
   Do not retry a judging POST after an ambiguous response; first resolve the
   recorded request identity through existing authoritative lookup.
4. If original private receipts exist for committed operator-owned requests,
   replay precisely the original payload/key through the same deployed endpoints.
   Require the same operation identity and unchanged quota. An altered payload
   must conflict; wrong-owner reads remain 404. Never guess a key or copy another
   account's receipt.

## Positive execution evidence and the closed-admission limit

If genuine bounded operator work was already committed before closure and is
still nonterminal, authorized workers may process it while admission is closed.
Poll its actual owner endpoint, verify the real provider reference/verdict,
terminal database state, exact quota-slot release and no duplicate execution.
Use two repeat signed three-peer/provider drain observations afterward.

A replay of an already-terminal request proves replay behavior only; it does NOT
prove a new provider execution occurred. If there is no suitable pre-admitted
work, mark positive Run/Submit execution **NOT RUN / BLOCKED**, not passed.

The current production code has no operator-only new-admission exception. Fresh
Run/Submit acceptance while the shared fence is closed is impossible by design.
Do not insert fake submissions or outbox rows, enqueue jobs directly, open a
second untracked epoch, use test authorization, toggle public admission, or
present the isolated supervisor as a deployed-stack result.

New positive operator submissions would require a separately approved supported
operator admission policy or legitimate pre-admitted work. Neither is implemented
by this transport preparation. Keep the limitation explicit in the GO/NO-GO.

## Shutdown

Authenticate the existing three-peer close/status controls, settle in-flight
admissions, and repeat both application and provider drain checks with fresh
identity evidence. Keep recovery/finalization and the tunnel available until
drained. Then normally stop workers, relay and Redis, preserve encrypted AOF
backup/state, close only owned forwarding sessions, and normally stop both EC2
instances. Unknown state blocks stopping; never force stop or infer completion
from a missing provider token.
