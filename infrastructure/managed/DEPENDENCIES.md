# Browsing production dependency assessment - 2026-12-26/27

Scope: Vercel Next.js 15.5.31 frontend, Render Linux Node 24 API, Neon PostgreSQL;
RUNTIME_PROFILE=DISABLED and all execution/worker flags false. No deployment,
AWS session or existing-database connection was performed.

## Decision and audit honesty

**Dependency gate: GO for browsing only, subject to the final build/test evidence
below and the ordinary account/hosted smoke checklist. Execution remains NO-GO.**
The initial production audit had 33 findings (1 critical, 17 high, 10 moderate,
5 low). Compatible fixes remove 31 package-graph findings. The unsuppressed audit
still reports two: Zod high and cron-parser moderate. Both are demonstrably
inapplicable to this exact browsing deployment; neither is hidden or downgraded
in audit configuration. The CDN is assessed separately: its two remaining
conditional sanitizer advisories are also inapplicable with the current modes.
**Remaining applicable critical/high findings: zero.** This is a scoped
reachability decision, not a claim that all dependencies or future features
are vulnerability-free.

## Paths, shipping and reachability evidence

| Key      | Original exact path                                                              | Final shipping / exposure                                                                                                                                                                                                                                                                                                                                                |
| -------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A-core   | API > validator-package@1.1.6 > @angular/forms@18.2.14 > @angular/core@18.2.14   | Initially in API production node_modules, never imported; no Angular frontend, compiler, SSR or HTTP-transfer cache. Removed validator-package after repository-wide import search. Final production image must contain neither package nor Angular core/common/forms. Development Angular DevKit tooling is a different package/path, not shipped in the runtime layer. |
| A-common | API > validator-package@1.1.6 > @angular/forms@18.2.14 > @angular/common@18.2.14 | Same removal and artifact checks as A-core. No unrelated Angular major upgrade.                                                                                                                                                                                                                                                                                          |
| B        | web > next@15.5.31 > postcss@8.4.31                                              | Next's dependency edge pinned to 8.5.33, the already locked compatible PostCSS major. Used by controlled CSS builds; no public CSS compilation API. Verify both build dependency resolution and final traces rather than assuming build dependencies are never included in a server artifact.                                                                            |
| C        | web > @monaco-editor/react@4.7.0 > monaco-editor@0.57.0 > dompurify@3.4.15       | npm dependency pinned to 3.5.0. Actual browser previously downloaded Monaco 0.55.1 / bundled DOMPurify 3.2.7; npm override alone did not fix it. Both editors now explicitly load compatible Monaco 0.58.0, whose actual core bundle contains DOMPurify 3.4.17. Browser CDN code is not misrepresented as npm 3.5.0.                                                     |
| D        | API > argon2@0.45.2 > cross-env@10.1.0 > cross-spawn@7.0.6                       | Physically included as an Argon2 installation dependency in API production node_modules. Fixed every affected 7.x consumer to 7.1.2, including build tools. Runtime hashing imports native bindings; it does not pass passwords/source code to cross-env or spawn. See Windows/Linux section.                                                                            |
| E        | API > bullmq@5.81.5 > semver@7.8.5                                               | Compatible 7.8.6 patch. API image includes it; BullMQ checks trusted configured Redis version thresholds using version comparisons. Browsing never connects to Redis.                                                                                                                                                                                                    |
| F        | web > zod@3.25.76                                                                | Ships in auth client chunks and SSR verify-email string parsing. All actual schema constructors are object/string/boolean, not arrays/maps/sets/records; oversized collections are rejected as types, without per-element validation. No API Zod import. See bounded collection evidence.                                                                                |
| G        | API > bullmq@5.81.5 > cron-parser@4.9.0                                          | Ships in API node_modules through BullMQ imports, but parsing is called only by repeat/job-scheduler strategies. No application import, cron string endpoint, repeat job option or job-scheduler API. Real closed API starts without constructing BullMQ. No user path reaches the parser.                                                                               |

The source evidence is in apps/api/package.json, execution-queue.module.ts,
execution.queue.ts, submission.queue.ts, runtime profile/permission guards;
apps/web/src/features/auth/schemas/*, app/(auth)/verify-email/page.tsx and the two
editor component factories. Tests cover actual auth schemas and queue options.
The ordinary production install/build is part of the trust boundary and was
included in the Windows/Linux verification, not excluded just because it is
not an HTTP handler.

## Every original advisory

Patch versions for removed Angular packages are the smallest stable upstream
fix listed in GitHub's advisory metadata, not an instruction to upgrade Angular.
Several supported branches have later fixes; unsupported 18.x often has none.
Removal of the unused parent is the smallest application-compatible correction.

| Advisory                                                                 | Severity | Path key / affected version       | Upstream patched version         | Final disposition                                                                                              |
| ------------------------------------------------------------------------ | -------- | --------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [GHSA-prjf-86w9-mfqv](https://github.com/advisories/GHSA-prjf-86w9-mfqv) | high     | A-core: @angular/core 18.2.14     | 19.2.19 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-qx2v-qp2m-jg93](https://github.com/advisories/GHSA-qx2v-qp2m-jg93) | moderate | B: postcss 8.4.31                 | >=8.5.10                         | Patched to 8.5.33; no public user-CSS compilation path.                                                        |
| [GHSA-g93w-mfhg-p222](https://github.com/advisories/GHSA-g93w-mfhg-p222) | high     | A-core: @angular/core 18.2.14     | 19.2.20 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-jrmj-c5cx-3cw6](https://github.com/advisories/GHSA-jrmj-c5cx-3cw6) | high     | A-core: @angular/core 18.2.14     | 19.2.18 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-58c5-g7wp-6w37](https://github.com/advisories/GHSA-58c5-g7wp-6w37) | high     | A-common: @angular/common 18.2.14 | 19.2.16                          | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-48r7-hpm6-gfxm](https://github.com/advisories/GHSA-48r7-hpm6-gfxm) | high     | A-common: @angular/common 18.2.14 | 20.3.25 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-39pv-4j6c-2g6v](https://github.com/advisories/GHSA-39pv-4j6c-2g6v) | high     | A-common: @angular/common 18.2.14 | 20.3.25 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-f3m7-gqxr-g87x](https://github.com/advisories/GHSA-f3m7-gqxr-g87x) | moderate | A-core: @angular/core 18.2.14     | 19.2.22 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-p3vc-36g9-x9gr](https://github.com/advisories/GHSA-p3vc-36g9-x9gr) | high     | A-common: @angular/common 18.2.14 | 19.2.23 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-q6f4-qqrg-jv6x](https://github.com/advisories/GHSA-q6f4-qqrg-jv6x) | high     | A-common: @angular/common 18.2.14 | 19.2.23 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-692r-grfm-v8x7](https://github.com/advisories/GHSA-692r-grfm-v8x7) | moderate | A-core: @angular/core 18.2.14     | 19.2.23 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-rgjc-h3x7-9mwg](https://github.com/advisories/GHSA-rgjc-h3x7-9mwg) | high     | A-core: @angular/core 18.2.14     | 20.3.25 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-6g55-p6wh-862q](https://github.com/advisories/GHSA-6g55-p6wh-862q) | high     | B: postcss 8.4.31                 | >=8.5.12                         | Patched to 8.5.33; no public user-CSS compilation path.                                                        |
| [GHSA-jhpw-976m-542j](https://github.com/advisories/GHSA-jhpw-976m-542j) | high     | A-common: @angular/common 18.2.14 | 20.3.27 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-jj27-h5hq-8x99](https://github.com/advisories/GHSA-jj27-h5hq-8x99) | high     | A-core: @angular/core 18.2.14     | 20.3.27 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-fxqj-rqcc-2cmp](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp) | moderate | B: postcss 8.4.31                 | >=8.5.23                         | Patched to 8.5.33; no public user-CSS compilation path.                                                        |
| [GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849) | high     | B: postcss 8.4.31                 | >=8.5.18                         | Patched to 8.5.33; no public user-CSS compilation path.                                                        |
| [GHSA-p297-fm68-3q8c](https://github.com/advisories/GHSA-p297-fm68-3q8c) | moderate | A-common: @angular/common 18.2.14 | 20.3.28 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-hh8m-fm6v-7cvg](https://github.com/advisories/GHSA-hh8m-fm6v-7cvg) | moderate | A-core: @angular/core 18.2.14     | 20.3.28 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-p98j-92pf-mc4p](https://github.com/advisories/GHSA-p98j-92pf-mc4p) | low      | C: dompurify 3.4.15               | >=3.4.16                         | npm patched to 3.5.0 and actual CDN bundle to 3.4.17; at/above advisory fix.                                   |
| [GHSA-6688-9rhm-gjv2](https://github.com/advisories/GHSA-6688-9rhm-gjv2) | low      | C: dompurify 3.4.15               | >=3.4.16                         | npm patched to 3.5.0 and actual CDN bundle to 3.4.17; at/above advisory fix.                                   |
| [GHSA-c6gr-qvv4-5v3f](https://github.com/advisories/GHSA-c6gr-qvv4-5v3f) | low      | C: dompurify 3.4.15               | >=3.4.17                         | npm patched to 3.5.0 and actual CDN bundle to 3.4.17; at/above advisory fix.                                   |
| [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) | high     | F: zod 3.25.76                    | >=4.6.6                          | Retained 3.25.76; collection parser absent from every app call site; guarded/tests. Raw high remains.          |
| [GHSA-jfgx-762w-99vr](https://github.com/advisories/GHSA-jfgx-762w-99vr) | moderate | A-common: @angular/common 18.2.14 | 20.3.34 (no patched 18.x listed) | Removed unused dependency; absent from final API production graph.                                             |
| [GHSA-cg2g-xh64-v4q7](https://github.com/advisories/GHSA-cg2g-xh64-v4q7) | low      | C: dompurify 3.4.15               | >=3.4.17                         | npm patched to 3.5.0 and actual CDN bundle to 3.4.17; at/above advisory fix.                                   |
| [GHSA-mrv2-3pqr-j5jr](https://github.com/advisories/GHSA-mrv2-3pqr-j5jr) | low      | C: dompurify 3.4.15               | >=3.4.17                         | npm patched to 3.5.0 and actual CDN bundle to 3.4.17; at/above advisory fix.                                   |
| [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) | critical | D: cross-spawn 7.0.6              | >=7.1.0                          | Patched to 7.1.2 for production and build consumers; Linux + Windows installation and native hashing verified. |
| [GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q) | moderate | C: dompurify 3.4.15               | >=3.4.18                         | npm patched to 3.5.0; CDN 3.4.17 still in range, but SAFE_FOR_TEMPLATES is not enabled.                        |
| [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j) | high     | C: dompurify 3.4.15               | >=3.5.0                          | npm patched to 3.5.0; CDN 3.4.17 still in range, but SAFE_FOR_TEMPLATES is not enabled.                        |
| [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) | high     | D: cross-spawn 7.0.6              | >=7.1.0                          | Patched to 7.1.2 for production and build consumers; Linux + Windows installation and native hashing verified. |
| [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f) | high     | D: cross-spawn 7.0.6              | >=7.1.1                          | Patched to 7.1.2 for production and build consumers; Linux + Windows installation and native hashing verified. |
| [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) | moderate | E: semver 7.8.5                   | >=7.8.6                          | Patched to 7.8.6; Redis checks compare individual versions, not untrusted ranges.                              |
| [GHSA-r9w7-75q6-r884](https://github.com/advisories/GHSA-r9w7-75q6-r884) | moderate | G: cron-parser 4.9.0              | >=5.10.1                         | Retained 4.9.0; no user cron/repeat API; browsing constructs no queue. Raw moderate remains.                   |

## Windows critical finding: complete path assessment

GHSA-ghv9-86vm-4v8m requires attacker-controlled arguments crossing Windows
cmd.exe batch-file escaping. The production Docker build and runtime are Linux,
but that alone was not used to dismiss it. Argon2's install script actually uses
cross-env ZERO_AR_DATE=1 node-gyp-build; its command and arguments come from the
reviewed frozen package, not an HTTP request, password, problem input or source
code. Runtime argon2.cjs loads node-gyp-build/native bindings and hashes bytes;
it never calls cross-env. There is no build/command API in the public service.

We patched it anyway. Initial 7.1.1 testing exposed the upstream Windows PATH
batch-directory regression and failed Argon2 installation. Maintained 7.1.2 fixes
that regression without reverting the security patch. The final verification
must show a normal Windows frozen installation (scripts enabled), Linux frozen
production installation and a native Argon2 hash/verify. No install-script bypass
or advisory ignore is accepted as proof. [7.1.2 release notes](https://github.com/moxystudio/node-cross-spawn/releases).

## Remaining Zod high: no collection parser at the boundary

The advisory concerns oversized array/collection validation, not all calls to
Zod. Every application consumer was inspected. Login/register/reset/forgot forms
have a bounded number of scalar fields. The sole server page consumer first
selects one query parameter value, then uses z.string().trim().email(). No array,
set, map, record, tuple, lazy or union schema exists. API request validation uses
class-validator, not Zod. The collection-shaped regression inputs produce a
constant number of type issues rather than one issue per supplied element.
A source-consumer regression requires review before adding collection factories.

Artifact tracing also finds Next's vendored Zod package, whose package metadata
does not state a version. It was not assumed patched or omitted: references
point to server/config-schema.js, configuration error formatting and development
tools. Production config.js calls configSchema.safeParse(userConfig), where the
config is the reviewed next.config.ts/operator environment, not a visitor's
payload. No Next development server is deployed. This separate bundled copy
does not expose a public collection-validation endpoint in this configuration.

The last 3.x release is 3.25.76; the patched release is 4.6.6. Forcing v4 into the
existing @hookform/resolvers 3.x adapter is not a compatible patch: that adapter
reads error.errors, whereas v4 changed error contracts. A major migration is
unnecessary for a parser the application never invokes. Reassess this decision
if any new schema, import or server validation path is introduced. The high
finding remains visible in pnpm audit.

## Remaining cron-parser moderate: unreachable scheduler functionality

The API image contains 4.9.0, but BullMQ's only parseExpression call sites are
repeat.js and job-scheduler.js. This application never creates cron schedules;
queue.add options are explicit one-shot job IDs/retry/retention options. DTO
whitelisting rejects extra scheduling properties, and both actions are closed
before consumption. Closed browsing constructs no Run queue, and Submit queue
construction remains lazy. Existing regression tests verify admission/replay
behavior; the queue test additionally verifies absence of repeat/pattern options.

The patched release 5.10.1 has a different API (CronExpressionParser rather than
BullMQ's parseExpression usage). Do not force a major override into verified
BullMQ or alter judging/reconciliation to make an audit counter zero. This
assessment expires before any scheduling feature or worker activation changes.

## Monaco: npm graph versus real browser code

The default loader used CDN Monaco 0.55.1 with bundled DOMPurify 3.2.7. Both
workspace and owner-only source-viewer loaders now pin 0.58.0 explicitly. Its AMD
loader and editor entry endpoints were verified available; the core chunk
contains DOMPurify 3.4.17. The latter fixes the five low baseline advisories.
The npm override resolves all seven npm DOMPurify findings to 3.5.0, but does not
rewrite the CDN bundle. No such claim is made.

The two remaining CDN findings, GHSA-qm7q-q8h9-jg8q and GHSA-hrxw-jjj6-2g2j,
require SAFE_FOR_TEMPLATES=true followed by template interpretation/reparse.
The inspected Monaco sanitizer passes allowed tags/attributes/protocol handling
and DOM-fragment/trusted-HTML output modes; it never enables SAFE_FOR_TEMPLATES,
IN_PLACE or XHTML parsing. The core flag references are parser defaults only,
with SAFE_FOR_TEMPLATES and IN_PLACE false. Forms are not in Monaco's default
allowed tag list. This React application does not hand sanitizer output to a
Vue/Angular template compiler and does not configure custom sanitizer hooks.
Thus these two behaviors are unreachable. Keep the actual CDN version/modes
under review; a future loader default, rich HTML integration, hook, template
engine or sanitizer mode invalidates this assessment. Pinned public CDN trust
is still a supply-chain dependency, not an SRI guarantee.

Observed source integrity (read-only public asset checks):

- Old 0.55.1 editor.api-CalNCsUg.js SHA-256 c10d0058fe0ee5d2c46c3b6cbb28474407be5d45ada35973f3230561f82c4de5.
- New 0.58.0 editor-CG9c2pE-.js SHA-256 bc34aecdb29d5f51297784776a071dc9627c63b91f9e421d0c50d601f038227a.
  These hashes are evidence from this review, not a silently introduced runtime
  integrity or authorization protocol.

## Verification and operational scope

Final results are recorded after the corrected frozen install, production audit,
frontend build, API/worker compilation, Linux runtime image inspection and tests.
Raw production audit exit remains 1 for the two disclosed inapplicable findings;
there are no ignoreCves/ignoreGhsas, severity filtering or altered audit inputs.
No major Zod, cron-parser, BullMQ, judging, quota or authorization changes were
made. Execution remains disabled; this decision does not authorize demos.

Account-specific deployment and post-deploy smoke steps remain in BROWSING.md:
Neon endpoint/owner/runtime credentials and guarded migrations, stable Vercel
origin, fixed Render API origin, Google client/origin and SMTP sender/STARTTLS
credentials. No paid provisioning, publication or deployment was performed.

## Final verification results

- Unsuppressed production audit: exit 1, **0 critical, 1 high, 1 moderate, 0 low**.
  Only GHSA-mrhx-c7xc-m3w5 and GHSA-r9w7-75q6-r884 remain in the npm graph.
- Separate advisory query for actual CDN DOMPurify 3.4.17: the two disclosed
  SAFE_FOR_TEMPLATES findings; both inapplicable under the inspected configuration.
- Normal Windows pnpm 10.28.0 frozen installation, lifecycle scripts enabled:
  passed with cross-spawn 7.1.2. Initial 7.1.1 failed its known PATH batch-directory
  regression; the failure was corrected, not bypassed with ignore-scripts.
- Linux amd64 production image build and production installation: passed.
  Actual runtime: Node 24.24.0, cross-spawn 7.1.2, semver 7.8.6, cron-parser 4.9.0;
  Angular core/common/forms and validator-package absent; native Argon2 hash/verify
  passed in a read-only, network-disabled container.
- Patched graph frontend production build: passed, lint/types and 14 pages.
  Build resolutions: Next 15.5.31, PostCSS 8.5.33, npm DOMPurify 3.5.0.
  Standalone traces physically contain PostCSS 8.5.33 and Next's unversioned
  vendored Zod; no npm Monaco/DOMPurify runtime package was traced there.
- Frontend: **211 tests passed** against the corrected installed graph, including
  collection rejection, Zod-consumer review guard and actual CDN pin.
- API: **238 tests passed** against the corrected installed graph. An initial
  resource-contended parallel run had two import/hook timeouts; a serial rerun
  passed with original assertions and test timeouts unchanged.
- API production compilation and worker TypeScript no-emit checks passed.
- Actual browser: pinned Monaco 0.58.0 editable/read-only editor smoke and all four
  language IDs passed in an owned headless Chrome profile with sandbox enabled.
  An initial CDP command timeout during competing builds was diagnosed and the
  bounded isolated browser retry passed; no application guard was relaxed.
- Actual corrected Linux API + fresh disposable PostgreSQL 16.2: 16 migrations,
  login/session/workspace 200, Run/Submit 503, invalid CSRF 403, zero submission,
  quota, enqueue-attempt and execution records. No Redis or Judge0 was present.
  Owned test containers/internal network and browser profile were cleaned up.
- All filled operational credentials, raw audit/CDN evidence, node_modules, build
  output and browser profiles remain outside the history-free deployment export.
  Report and reviewed manifest/lockfile changes are included. Existing unrelated
  working-tree changes are preserved and excluded from the export.

These results authorize only a **browsing dependency-readiness GO**. Complete
Neon/Render/Vercel/Google/SMTP account-specific checks in BROWSING.md before public
promotion. No hosted service, AWS instance or application execution was activated.
