# Log (append only)

## W-0001 · 2026-11-03 · Codex · S-19 · media-only playback
Commits: mygita b12ac6e · Scripture content loads only from media; products keep configuration.

## W-0002 · 2026-11-03 · user · S: fix · CI clones the media repo
Commits: mygita ba395ad (edited on GitHub; author "Gita Jyoti") · .github/workflows/deploy-pages.yml clones lotsgj/media to ../media.

## W-0003 · 2026-11-03 · Codex · S-19 · logical paths + mounts
Commits: mygita 9542b94, media e7b1f34 · catalog schema 2 with mounts; logical paths; generated manifest files; Gita Sara persistence fix.

## W-0004 · 2026-11-04 · Codex · S-19 · playback-only player
Commits: mygita d6930b5 · Edit mode removed (editor.js, editor.css, WritableCollectionWorkspace); media folder remembered (media-folder-store.js).

## W-0005 · 2026-11-04 · Codex · S-21 · content languages + panels
Commits: mygita 50b7b2c · language-model.js; languages + panels per product in distribution.json. CI #8 green on re-run.
Follow-ups: docs.bundle.js stale; remaining hardcoded en/kn (features/19-independent-media.md › Languages).

## W-0006 · 2026-11-04 · Claude · S-19 · content-kit v1
Commits: mygita a2faa16 · CI #9 green
Changed: engine/js/content-kit.js (+ content-kit.bundle.js, scripts/build-content-kit.mjs, 2 test files); collection-data.js exports; encode restored.
Tests: unit 51, contract 26, gita 6, sukta 2, 4 browser suites — all pass.
Follow-ups: editor UI (S-19); later related()/checkSave() for audio.

## W-0007 · 2026-11-04 · Claude · S: — (agent workflow) · agent instructions + shared context
Changed: AGENTS.md, CLAUDE.md (global rules: approval first, Sampada alignment); context/ (README, now, log, adr, features/19-independent-media.md);
docs/design/sampada.md adds S-21 (To unfold, Major).

## W-0008 · 2026-11-04 · Codex · S-21 · panel languages in My Preferences
Changed: removed panel languages from the player menu; existing profiles receive product-grouped experience cards in My Preferences; first-time setup remains simple.
Tests: unit 51, contract 26, Gita and Sukta browser regressions; Gita browser covers hidden-first-use, persistence and reset.

## W-0009 · 2026-11-04 · Codex · S: fix · refresh Rachana bundle
Changed: rebuilt docs/assets/docs.bundle.js from the current shared profile and documentation sources.
Tests: contract 26 pass.

## W-0010 · 2026-11-04 · Codex · S: fix · stabilize media reselection
Changed: generation-guarded media source replacement and experience loads; stale selections cannot overwrite current state; file input resets after use; shared ProfileUI tolerates Rachana without experience controls.
Tests: unit 52; exact CI build/test sequence; Rachana browser; five consecutive Gita browser runs with five file-mode reselections each.

## W-0011 · 2026-11-05 · Codex · S-19 · faster experience opening
Changed: catalog checks occur once per app opening; parsed registries and masters are shared across experiences for the session; ordinary verse experiences render canonical text before audio and visual metadata finish hydrating. Explicit refresh and media-source replacement invalidate the relevant caches.
Tests: engine 6, unit 52, contract 26, Gita contract 6, and Gita browser regression pass.

## W-0012 · 2026-11-06 · Codex · S-19 · content-kit v2 + per-file media sync
Changed: centralized data-driven contracts and generic local-editor API; schema-3 full SHA-256 inventories and publish/validate workflow; hash-addressed progressive cache; changed metadata prefetch; lazy binaries; 24-hour foreground check; safe navigation-boundary activation.
Media: catalog and three book manifests migrated; duplicate validation replaced by content-kit checks and idempotent publish validation.
Tests: engine, unit, contract, Gita/Sukta contracts, platform/Gita/Sukta/Rachana browser regressions, production build and Media tests pass locally.

## W-0013 · 2026-11-07 · Codex · S-19 · Content-Kit 3 Tranche 1
Changed: unified deterministic 3.x kit identity; split-ready mount inventory; explicit file contracts and typed fields; manifest-driven collection tree; pure reference graph and grace-aware move plans; minimum-kit guard.
Media: catalog, book manifests, `media.ver`, and 1,106-file hashed inventory migrated to Content-Kit 3; reproducible inventory builder and validation added.
Docs: Rachana, Sampada, S-19 and ADRs aligned; Tranche 2 retains runtime/PWA inventory cutover, multi-mount publishing and retiring-path cleanup.
Tests: MyGita unit 61 and contract 26; Media contract 4; full browser regression and production build passed during implementation; final generated bundles match source.

## W-0014 · 2026-11-07 · Codex · S-19 · Content-Kit 3 contract hardening
Changed: tree language and experience assignment now use manifest/registry relationships only; illustration `alt_text` is explicitly multiline; kit compatibility compares numeric majors and rejects malformed versions.
Transition: mount prefixes are documented and tested as authoritative runtime routing only until the Tranche 2 inventory cutover; they do not express Content-Kit ownership.
Tests: MyGita unit 61 and contract 26; focused Content-Kit/docs 28; Media contract 4; generated bundles and whitespace checks pass.

## W-0015 · 2026-11-07 · Codex · S-22 · analytics integration-test backlog
Changed: Sampada records deterministic local Clarity/GA stubs for blocking browser regression and a separate optional non-blocking live-provider smoke check.
Reason: CI run 42350581717 passed application tests but was blocked by an exception inside Clarity's externally hosted beta script.

## W-0016 · 2026-11-08 · Codex · S-23 · Content-Kit 4 Tranche 1
Changed: frozen separate v4 contract and standalone bundle for parts, variants, renditions, defaults, structured identity, generic bindings, resolver explanations, coverage and idempotent publication plans; active v3 runtime unchanged.
Fixtures: representative verse, question, image, audio, composition and transaction data for parallel Media Admin/MyGita implementation.
Docs: S-23 added to Sampada; Rachana contract, S-23 context and ADR-007 record the clean three-tranche Media-first cutover.
Tests: focused v4/docs 20, full unit 68, full contract 29, production MyGita build and whitespace checks pass.

## W-0017 · 2026-11-08 · Codex · S-23 · Content-Kit 4 Tranche 2
Changed: activated CK4 across MyGita and locally migrated all three Media books to canonical collection/variant/default registries. Renderer compatibility is explicitly separated under `runtime_view`; inventory-owned mounts no longer depend on prefixes.
Media Admin: unblocked on the shared CK4 bundle, content tree, file contracts, validator and idempotent publisher.
Tests: Media 4/4; MyGita unit 68/68 and contract 29/29.

## W-0018 · 2026-11-09 · Codex · S-23 · Content-Kit 4 Tranche 2A hardening
Changed: added the canonical `collections(media, bookId)` join and one tree node per collection; defined stable item keys and default-variant coverage authority; added Media-wide contributor/cue-purpose registries; corrected image versus metadata parts; and derived current renditions from inventory MIME type and hash.
Publication: canonical CK4 metadata now regenerates read-only `runtime/` compatibility files; direct runtime edits are blocked; the Media publisher refreshes inventory, manifests, catalog and `media.ver` after generated writes.
Tests: publish acceptance proves a canonical title edit reaches the runtime copy and its hashes; all canonical variants validate against real language/contributor registries. Product bindings and higher-level mutation-plan builders remain Tranche 2B.

## W-0019 · 2026-11-09 · Codex · S-23 · Content-Kit 4 contract completion
Changed: added Media-wide language IDs and validator-ready registries, contract-owned English labels, declared lexicographic attribute priorities, preference-side `any` semantics and scalar-only `none` validation.
Tests: MyGita 115 non-browser checks; Media 4/4 plus validator over 1,155 files and three books.

## W-0020 · 2026-11-09 · Codex · S-23 · Content-Kit 4 product bindings and usage
Changed: every Gita and Sukta experience declares kit-4 binding slots; `configuredExperiences()` normalizes product configuration and real Media compositions; player audio and declared collections use those slots; `usage()` reports collection and resolved-variant consumers.
Tests: every real normalized row resolves through CK4; Swami Brahmananda usage covers Gita 700, Gita Chant and Gita Sara; Gita/Sukta contracts and browser parity pass.

## W-0021 · 2026-11-09 · Codex · S-23 · Content-Kit 4 mutation plans
Changed: added pure plans for item add/change/remove, variant add/change, default change and collection add/change; each supplies full canonical texts, hash conditions and affected publication files. `mutationSnapshot()` enables collections, validation, usage and publish preview before I/O.
Tests: every plan applies to an isolated real-Media snapshot; resulting collections and variants validate; publish preview updates derived hashes without blocking.

## W-0022 · 2026-11-09 · Codex · S-23 · Content-Kit 4 remote cutover
Changed: published the verified Media commits first and MyGita commits second, then aligned Rachana, Sampada and the feature checkpoint with the deployed state.
Deployment: MyGita workflow run 42564134772 passed for exact commit `aa65af8c`; local and remote main matched before deployment verification.

## W-0023 · 2026-11-09 · Codex · fix · Restore deployed Rachana
Changed: the unified platform build now versions, brands and publishes Rachana while explicitly excluding every documentation asset from the PWA precache and service-worker handling.
Tests: distribution contracts require the complete documentation surface; the platform browser regression opens `docs.html` from `dist/mygita`; focused contracts and both Rachana browser modes pass.

## W-0024 · 2026-11-14 · Codex · S-19, S-23 · Repository ownership and layout
Changed: recorded the final four-repository `apps/gita-jyoti/` layout, assigned MyGita and separately-conversed Website work to Codex, assigned Media and Media Admin to Claude, and required user-mediated cross-repository hand-offs.
Contracts: retained the `media` sibling name and documented the stable MyGita Kit paths consumed by Media; MA-13 and MA-15 are done.
Tests: ownership contract and stale-path search pass; existing operational `../media` paths remain unchanged.

## W-0025 · 2026-11-16 · Codex · S-24 · Gitajyoti profile attachment checkpoint
Changed: added lazy API provider/repository, canonical string PIDs, API-verified profile attachment UI, minimal local projection, local reuse and a read-only Profile ID panel. Existing MyGita profile creation is replaced by external Gitajyoti registration plus attachment.
Privacy: API session data and personal registration fields stay out of local projection and analytics; raw PIDs remain local adapter keys only.
Tests: unit 85/85 covers session/DOB/local attachment and string PID events. Browser/API acceptance remains open; S-24 stays To unfold.

## W-0026 · 2026-11-17 · Codex · S-24 · Browser regression reliability
Changed: converted platform and product browser fixtures to canonical mocked Profile IDs, removed legacy local-profile creation paths, and ensured browser/server resources are closed on both success and failure.
CI: browser suites are now isolated as platform, Gita, Sukta and Rachana steps; each has its own cap and the overall build is limited to 20 minutes.
Tests: Gita, Sukta, platform and Rachana browser regression; unit 85/85; contract 30/30.

## W-0027 · 2026-11-19 · Codex · S-23 · Acharya portrait contributor contract
Changed: contributors may optionally declare `portrait_url`, a mounted logical path to an ordinary `image/profile/acharya/<contributor_id>-<n>.webp` or `.png` asset. The kit enforces the `acharya` role, filename/path, inventory entry and WebP/PNG MIME type, and exposes safe logical portrait resolution.
Compatibility: existing three-column contributor registries remain valid; no Media content, registry or inventory was edited in MyGita.
Tests: unit 87/87 and contract 30/30; both generated Content-Kit bundles match their sources.

## W-0028 · 2026-11-20 · Codex · S-24 · Seamless PID setup and analytics identity
Changed: a `?pid=` with an exactly matching Gitajyoti session shows an unobtrusive setup state, attaches locally and opens Home; mismatches retain the PID and require DOB plus Turnstile proof. The local projection preserves immutable invitation connections and optional API-provided `analytics_pid`.
Privacy: GA receives `user_id` and Clarity receives `identify` only from `analytics_pid` when the existing analytics preference permits it; raw canonical PIDs are never sent to either vendor.
Tests: full unit 91/91, contract 30/30, platform/Gita/Sukta/Rachana browser regressions and rebuilt MyGita distribution pass locally.

## W-0029 · 2026-11-20 · Codex · S-24 · Local Website registration origin
Changed: added the MyGita development server with a `--website-url` option. It rewrites the registration link only while serving `engine/player.html`; production and built HTML retain `https://gitajyoti.org/register.html` and no local port enters shipped browser code.
Tests: development-server unit 2/2 and live local HTTP response check pass.

## 2026-11-20 · Codex · S: fix · Platform session-attachment regression
Changed: made the browser fixture install its mock same-device session before the `?pid=` navigation, rather than into the discarded prior document.
Tests: platform browser regression passes locally.

## 2026-11-20 · Codex · S: fix · Platform analytics isolation
Changed: the platform browser fixture now stubs Clarity and Google Analytics requests, matching the Gita and Sukta browser fixtures, so analytics vendor scripts cannot influence application regression results.
Tests: platform browser regression passes against a build with CI-style Clarity and GA IDs.

## W-0030 · 2026-11-21 · Codex · S-23 · Contributor and resolver hardening
Changed: Content-Kit `4.20261121-120000` represents audio voice as an ordered contributor list, matches any requested member, and generates complete ordered audio credits. Portrait defects are diagnostics during opening but block publication. Deck descriptors resolve as JSON renditions under device format checks; item and configured-experience caches support repeated resolver and usage work.
Handoff: Claude must migrate and republish Media voice rows, rebuild inventory, and revalidate Media Admin against this Kit version.
Tests: unit 95/95, contract 30/30, engine 6/6, Gita 6/6 and Sukta 2/2 pass; both Content-Kit bundles regenerated.

## 2026-11-21 · Codex · S: fix · Rachana regression cleanup
Changed: close the Rachana Playwright browser before its static HTTP server, preventing the server from waiting on Chromium keep-alive sockets after the test reports success.
Tests: Rachana browser regression passes and exits normally.

## 2026-12-04 · Codex · S: fix · Offline Media catalog
Changed: the service worker retains the last valid Media catalog and uses it when a fresh request fails, allowing cached book manifests and content to be resolved offline.
Tests: offline catalog fallback and Media source unit tests pass; device cold-start verification remains outstanding.

## 2026-12-05 · Codex · S: fix · Required Media compatibility update
Changed: the player checks the Media minimum Kit version, preserves the compatible cached catalog, and persists a required-update screen with offline and retry feedback.
Tests: unit 98/98, contract 30/30 and platform browser pass; end-to-end installed PWA update verification remains outstanding.

## W-0031 · 2026-12-05 · Codex · S-23 · Book chapter registry
Changed: Kit `4.20261205-120000` adds book chapter and localized name contracts, chapter-to-verse validation, and player joins with registry ordering and English fallback. Legacy Media remains readable while the migration is prepared.
Tests: 101 unit, 30 contract, 6 engine, 6 Gita and 2 Sukta tests pass; platform, Gita, Sukta and Rachana browser checks pass. Full migrated Media validation is pending Claude's local migration.

## W-0031 · 2026-12-05 · Codex · S-23 · Migrated Media verification
Changed: adjusted chapter and bundle tests to select files by contract and support both current and migrated Media layouts.
Tests: 101 unit, 30 contract, 6 engine, 6 Gita, 2 Sukta, Media parity and all four browser regressions pass against migrated Media. Prior preparatory engine rejects new Media; current engine loads all three prior books. English/Kannada chapter names and order match prior masters.

## W-0032 · 2026-12-05 · Codex · S-23 · Editor field descriptions
Changed: Kit `4.20261205-125814` returns labels and required flags from `readItems`, aligns source meaning fields to multiline and preserves legacy chapter locking; documented media-path and verse metadata behavior.
Tests: unit 102/102, contract 30/30, Gita 6/6, Sukta 2/2 and platform browser pass; release pending.

Release: MyGita commit `930bfa0`; GitHub Actions run 47494448844 passed build, browser regressions and Pages deployment.
# W-0033 · 2026-12-05 · Codex · S-23 · blank item coverage

Kit `4.20261205-144519` adds contract-declared content fields and separate blank coverage without changing existing presence counts or publication validation. Tests cover missing, blank, partly filled and extra items and Kannada contemplations. Engine, unit, contract, Gita, Sukta and all four browser suites pass locally.

## W-0034 · 2026-12-05 · Codex · S-23 · Media size limits
Kit `4.20261205-145320` declares shared limits and checks explicit use, MIME type and actual byte count. Boundary, invalid input and module/bundle parity tests pass; engine, unit, contract, Gita, Sukta and platform browser suites pass. Media and Media Admin integration handed to Claude.

## W-0035 · 2026-12-23 · Codex · fix · MA-30 source reference captions
Changed: split first-line source references for four players and expanded Journey; Media remains unchanged. Player bundles and local MyGita distribution rebuilt.
Tests: reference helper, unit, contract, Gita browser matrix and Sukta browser pass locally; local screenshot matrix saved to /tmp/mygita-ma30-screenshots. Commit and release pending.

## 2026-12-23 · Codex · fix · Experience text alignment
Changed: Gita Chant config centres player-4 text, including wrapped lines; Sukta retains left alignment. Gita Sara and Gita 700 centre word-by-word meaning.
Tests: Gita and Sukta browser regressions and 30 contract tests pass locally; includes desktop, mobile and wrapped chant text.

## 2026-12-23 · Codex · S-15 · Gita Sara question default
Changed: profiles without a saved choice open Gita Sara in two-panel mode; saved questions-on/off choices remain authoritative.
Tests: Gita and Sukta browser regressions and 30 contract tests pass locally, including new mobile/desktop defaults and persistence.

## W-0036 · 2026-12-24 · Codex · S-23 · Navigation views
Changed: Kit 4.20261224-114818 adds navigation contracts, validation, reads, publication checks and edit plans; the player supports localized hierarchical views, per-profile choice and canonical fallback. Media remains unchanged.
Tests: 116 unit, 30 contract, 6 engine and 8 product tests pass; Gita, Sukta, platform, Rachana and staged navigation browser checks pass. Previous engine rejects the staged new minimum; current engine loads old Media; Gita offline reload passes. MyGita commit `bee7178` deployed as `1.44-1`; Actions run `51526982448` passed. Claude's Media/Admin migration remains.

## W-0037 · 2026-12-24 · Codex · S-23 · Navigation loading follow-up
Changed: Gita Sara displays text before navigation and media hydration; late navigation keeps the current SID. Group lists mark, focus and scroll to the current topic; grouped titles are localized and chapter columns fit the dialog. Kit version unchanged.
Tests: delayed-navigation, SID preservation, saved view, fallback, desktop/mobile and 1280px grid checks pass. With 150 ms media latency, three 2.40 runs averaged 1438 ms without navigation and 1460 ms with navigation (1.015x). Unit, contract, engine, product and browser regressions pass locally. Commit `7482798` deployed as `1.45-1`; Actions `51534453874` passed.

## 2026-12-29 · Codex · fix · MyGita social preview
Changed: use the reviewed 1200 × 630 Krishna illustration and configured title, description and image alternative text for MyGita's sharing metadata.
Tests: built platform metadata and exact image dimensions verified locally; Actions run `52470555954` passed and deployed, and the live image and Open Graph metadata were verified.
CI follow-up: Media now supplies a D.1 illustration, so the browser regression checks it and selects a currently unillustrated verse for the fallback test instead of assuming D.1 is empty.
CI follow-up: the GA privacy test excludes the initialization Date from its profile-ID search; timestamps can coincidentally contain the digits `99`, while configuration and event payloads remain checked.
CI follow-up: the navigation browser fixture replaces matching manifest entries because published Media now has navigation files with those same paths.

## W-0038 · 2026-12-29 · Codex · fix · Media-driven regression and coverage
Changed: discover configured product/book cases and test examples from actual Media; report browser outcomes, unexercised scenarios and Media revision locally and in CI. Media publication does not trigger MyGita CI or a release; no Kit change.
Tests: full `pnpm run test:regression` passed against clean Media `979ad1f2c47c3113a953cc66ead5340b908fdaab`; final Gita and report-classification checks passed again. Coverage is in ignored `test-results/media-coverage.md`; no deployment or push performed.

## 2026-12-29 · Codex · fix · CI Media root normalization
Changed: browser harnesses normalize `MYGITA_MEDIA_ROOT` before containment checks; a unit test covers CI-style `..`, relative and default paths.
Tests: full `pnpm run test:regression` passed with `MYGITA_MEDIA_ROOT="$PWD/../media"` against clean Media `979ad1f2c47c3113a953cc66ead5340b908fdaab`, including the platform browser check that failed in Actions run `52494518091`.

## 2026-12-29 · Codex · S-25 · Review and staging decisions
Changed: record Claude's review and user-approved app-first releases, unchanged MA-31 views, stage A/B/C plan, field inventory, Sukta ambiguity, Kit minimum and update-bridge checks; describe MA-29 in S-23 and update Sampada.
Review: stage A wire contract is the next deliverable for Claude and user before code; field ownership, offline bootstrap and performance threshold are proposals awaiting review. No runtime or Media changes.

## 2026-12-29 · Codex · S-25 · Stage A contract draft
Changed: propose Media product/book/experience registries, localization, template bindings, Kit APIs/plans, old/new compatibility and app-first rollout in `context/features/25-stage-a-contract.md`, with explicit review questions and a Claude handoff.
Review: draft only; Claude and user approval required before implementation. No runtime or Media changes.

## 2026-12-29 · Codex · S-25 · Stage A review revision
Changed: incorporate Claude's review and user decisions into the stage A contract and S-25, including names-only editing, hash-first metadata, per-book configs, parity and update/rollback gates; ADR-008 records app-first releases.
Review: staged-plan details, older installs, rollback rehearsal and B field placement remain open. No runtime, Media, Admin or release changes.

## 2026-12-29 · Codex · S-25 · Reviewed stage A release plan
Changed: recorded steps 0–5, the explicit-minimum safeguard, Kit freeze, unsupported older installs and corrective-app recovery; ADR-009 clarifies ADR-008.
Review: documentation only; implementation, device rehearsal and separately authorized releases remain outstanding.


## W-0039 · 2026-12-30 · Codex · S-25 · Stage A app/Kit checkpoint
Changed: local Kit `4.20261230-073717`, root-hash registry and configuration validation, staged name plans, background parity/cache fallback and mandatory-update recovery; added subset and Stage A browser checks.
Tests: full MyGita regression passed against clean Media `c33b497`; existing Media Admin source/edit/browser suites passed using an isolated copy. Claude staged Media/Admin, joint verification and installed-device rehearsal remain.

- 2026-12-30 · S-25 W-0039: addressed Claude’s Stage A review: offline clearing of already-satisfied required updates, independent book staging when product metadata fails, normalized panel parity, per-book deferred manifest checks, and deduplicated registry diagnostics. Kit candidate `4.20261230-083632`; joint regression and release remain pending.

## W-0039 · 2026-12-30 · Codex · S-25 · Stage A joint local checkpoint
Tests: full app regression passed on isolated Media `c207feddbe2b5320b149b9310b36779130cb3d63`; actual structural and configuration parity empty across two products, three books and six combinations. Claude reports Media and Admin tests passing on Admin `e76fd536c421877a97a92905811a1b97653af932` with Kit `4.20261230-083632`. Sukta audio and one wrapping case lacked examples. App checkpoint is this commit; installed-device rehearsal and release remain pending.

## 2026-12-30 · Codex · S-25 · Stage B contract for review
Changed: draft product-specific experience associations, shared cards, auto-availability/default rules, safe progress migration, offline and performance acceptance; list open API, publication and migration questions for Claude. No code, Media or release changes.

## 2026-12-30 · Codex · S-25 · Stage B review revision
Changed: incorporated Claude review and user decisions, including read-time availability, v2 config, image caching/size, v4 profile rollback, migration UX and Home mock-ups. No implementation or release; final review requested.

## 2026-12-30 · Codex · S-25 · Home mock-up correction
Changed: retain the current Choose an experience / product pills / experience cards layout; leave multi-book selection for review. No implementation.

## 2026-12-30 · Codex · S-25 · Product and book selection mock-ups
Changed: Home uses product pills, auto-selected sole book or book pills and selected-book experience cards; Contents uses product/book/experience/view dropdowns. Claude review requested; no implementation.

## 2026-12-30 · Codex · S-25 · Contents and history review
Changed: incorporate Claude’s Home/Contents review, focus and navigation behavior, live card/journey mock-ups, book-aware history and A/B rollback acceptance; user approval pending. No code or Media changes.

## 2026-12-30 · Codex · S-25 · Stage B contract approved
User approved the contract with six clarifications; Claude has no blocking objections. Added proposed tests-first implementation plan, including payloads, v2 Kit, Claude checkpoints, rollback reconciliation and baseline. Implementation, commit, push and release not authorized.

## W-0040 · 2026-12-30 · Codex · S-25 · Stage B step 1
User approved local steps 1–6; commits, pushes and release require separate approval. Tests-first and payload checkpoint in progress; Samsung S24 baseline pending, Claude review required before step 2.

## W-0040 · 2026-12-30 · Codex · S-25 · Step 1 checkpoint
Verified A profile/Kit shapes and fixed Sukta SID lists; added six intentionally failing B tests (Kit APIs absent), 14 A controls pass; payload handoff ready for Claude. Samsung Galaxy S24 benchmark not measured; step 2 waits for Claude review. No commit or release.

## W-0040 · 2026-12-30 · Codex · S-25 · Step 2 started
Claude accepted step 1 with nine clarifications; recorded in step 1 handoff. Implementing v2 Kit locally; S24 baseline remains pending. No commit or push authorized.

## W-0040 · 2026-12-30 · Codex · Stage B Kit in progress
Local candidate `4.20261230-154100`: v2 association/read resolver and card-size policy started; 148 Stage A unit controls pass; two planner tests remain red. V2 plans, image publication, fixture and full validation remain incomplete; do not use for Media/Admin yet.

## W-0040 · 2026-12-30 · Codex · Stage B Kit checkpoint
Kit candidate `4.20261230-162350`, v2 fixture and clean validator output ready for Claude step 3. Full regression passed: engine 6, unit 185, contract 32, Gita contract 4, all browser/Media parity checks; Sukta audio and a wrapping case lacked examples. Samsung S24 baseline and joint verification pending; no commit or push.

## W-0040 · 2026-12-30 · Codex · Inventory ordering fix
Kit `4.20261230-175637` sorts published inventory paths in Media character order; the three-name regression failed before and passes after. Full app regression passes (engine 6, unit 186, contract 32, Gita contract 4, browsers and Media parity). Claude must rebuild/retest Media/Admin before freeze.

## 2026-12-31 · Codex · S-25 · Simplified history and Continue design
User chose one mixed old/new history list, missing product/book “Not recorded”, no history migration or ledger, and legacy Continue read independently. Updated contract/plan; Claude review requested for resume precedence and deletion cleanup. No code changes.

## W-0041 · 2026-12-31 · Codex · S-25 Stage B history and Continue
Implemented separate legacy and book-aware history, Continue/rollback compatibility, guarded profile storage and Rachana bundle integration. Full local regression passes: engine 6, unit 196, contract 32, Gita contract 4, platform/Stage A/Stage B/Gita/navigation/Sukta/Rachana browsers and Media parity; expanded rollback assertion also passes. Media `ab49787` clean; Kit `4.20261230-175637` unchanged. Sukta audio and Gita chant wrapping lacked suitable examples. Step 5 and joint verification remain; no commit or push.

## W-0042 · 2026-12-31 · Codex · S-25 Step 4 review fixes
Retained full file-mode pending destinations; isolated destination preflight preserves the reader on same/cross-product load failure; history shows Sanskrit and preferred-language meaning with English fallback and an accessible open icon. Added old-Gita attribution, both Sukta books, keyboard, offline, Continue-link and file-resume checks. Full regression: engine 6, unit 196, contract 32, Gita contract 4, all browser suites and Media parity pass against clean Media `ab49787`. Kit `4.20261230-175637` unchanged; re-review pending.

## W-0043 · 2026-12-31 · Codex · S-25 Step 4 core-first re-review fixes
Restored core-first saved-verse opening, optional-failure handling, request cancellation and busy indicators; populated file-mode Continue before Home appears. Full app regression passes: engine 6, unit 196, contract 32, Gita 4, all browsers and Media parity against clean Media `df984e3`; two content examples not exercised. Public Kit version unchanged, shared bundle hash changed; Claude re-review and Media/Admin rechecks before freeze pending. Samsung S24 timing not measured; no commit or push.

## W-0044 · 2026-12-31 · Codex · S-25 Step 4 menu audio hydration
Post-core hydration now follows the active reader instead of the pre-core saved-open token; guarded again after asynchronous setup. Go to, Your journey and Home delayed-audio checks and the full regression pass on clean fixed Media v1 `ab49787` (engine 6, unit 196, contract 32, Gita 4, browser suites and Media parity). Kit unchanged by W-0044; Claude re-review pending; no commit or push.

## W-0045 · 2026-12-31 · Codex · S-25 Stage B Step 5
Media-driven Home, Contents, links, experience loading and offline behavior implemented locally; full v1/v2 regression passes. Shared Kit bundle changed; Claude review and Media/Admin rechecks pending. Step 6 installed-PWA and S24 timing remain; no commit or push.

## W-0046 · 2026-12-31 · Codex · S-25 Contents selector pills
Product, Book and Experience now appear as wrapping pills with accessible labels; single choices have no dropdown. Focused Home/Contents and navigation checks pass on v1/v2 and Sukta file-mode on v2. Full regression not rerun at user request; no commit or push.

## W-0047 · 2026-12-31 · Codex · S-25 saved-verse startup
Restored validated remote configuration before background refresh and parallelized registry reads; local folders remain fresh. Full v1/v2 regressions pass; simulated 300 ms-request medians 2045/2064 ms (three runs each, desktop Chrome). Kit unchanged. S25-12–16 backlog recorded; Claude review pending; no commit or push.

## W-0048 · 2026-12-31 · Codex · S-25 cached Media refresh
Saved validated newer root configuration on background checks; compared all catalog book hashes, applied staged catalog/projection on reader exit, and kept verse navigation on the current snapshot (S25-13). Full v1/v2 regressions pass, including three new browser cases; 300 ms-delay cached opening medians 2055/2060 ms. Kit unchanged. Claude re-review requested; no commit, push or release.

## W-0049 · 2027-01-02 · Codex · S-15 Gita Sara layout and swipe
1. Picture first, shloka second, optional questions last. Desktop picture width and mobile stacking checks pass.
2. Mobile swipes restore the touched panel after render. Both directions, both views, boundaries, scrolling and controls verified in Chrome emulation.
243 unit/contract tests and Gita browser suite with Media ab49787 passed. Current Media passed focused checks but lacks Gita Yoga in the full suite chooser. No commit, push or release.

## W-0050 · 2027-01-02 · Codex · S-25 Media-aware regression
1. Home order and visibility follow the v1/v2 registries. Controlled Yoga fixtures cover renderer, delayed audio, refresh and hidden links. Sara questions wait for content hydration.
2. All 19 regression commands passed on current Media 454d3c5 (Yoga hidden) and compatibility ab49787 (Yoga enabled, Sara deck and fallback covered). No Media edits, commit, push or release.

## W-0051 · 2027-01-02 · Codex · S-15 fixed mobile controls
1. Gita Sara scrolls inside the renderer. Header, footer and short-screen menu checks passed.
2. Chrome touch emulation passed for vertical scrolling, both horizontal directions and controls. Current Media passed all 19 regression commands in an isolated rerun. Compatibility Gita browser passed. No commit, push or release.
