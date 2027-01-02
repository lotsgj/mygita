# S-25 Product–book–experience–shloka model
Updated 2026-12-29 · Codex · Sampada: docs/design/sampada.md §25

## Brief — needs and agreed direction
- A product contains books; each book specifies the experiences it supports. Home shows “Choose an experience”, product pills, a selected sole book or book pills for multiple books, then experience cards for the selected book. The visible label is Home, replacing Diksoochi / Home.
- Bhagavad Gita and Ganesha Atharva are books: containers of related content. Gita Sara and Gita Yoga are experiences of Bhagavad Gita; an experience names a reusable player and maps it to content. Its canonical sequence defines the units on offer. Each view selects, orders and groups any subset, without repeated SIDs; verse text and media are shared.
- Media holds products, books and their content configuration for Media Admin to manage. MyGita retains the app shell and reusable player implementations. The user has agreed the decisions below; the concrete contract remains for Claude's review.
- The current live MA-31 navigation contract is reused unchanged, including views, groups, names, sequences, plans and validation. `navigationCoverage` is an editor note only, never reader-facing.
- Related: S-17 product/Home, S-19 independent Media and S-23 Content-Kit; MA-29 is recorded in S-23 Open and is aligned with stage C below.

## Parts
- [x] W-0050 Media-driven chooser regression. **Accept when:** the actual card order matches enabled Media entries, hidden Yoga stays absent, and controlled fixtures still exercise Yoga playback, saved positions and visibility changes.
- [x] Stage A contract and Claude review: specify files, paths, columns, IDs, language fallback, field ownership, Kit reads/validation/plans, explicit minimum and old-Media compatibility. **Accept when:** Claude and the user review the contract before code is written.
- [ ] Stage A — Media product/book/experience configuration, with Admin edits limited to names. **Accept when:** app reads and validates old/new Media and structural parity, but all reader-facing labels, defaults, order, bindings and cards remain app-authoritative; names can differ and Admin says “readers see this from stage B”; existing IDs work and readers see no visible change. Release A on its own, app first then Media, with the required update.
- [ ] Stage B — Home product → book → experience, links and history/Continue compatibility; display “Gitaverse” and “Bhagavad Gita”. **Accept when:** old and new history appear together without migration, existing Continue positions open safely, direct links work, and the reader-facing names change only at this stage; release app first, then Media.
- [ ] Stage C — selected-view coverage, offline readiness, usage warnings, explicit copy and deletion protection. **Accept when:** each behavior is validated on shared content and relevant views, including offline cases; release app first, then Media.
- [x] MA-31 subset-view browser regression. **Accept when:** a view omitting canonical verses verifies its count, first/last, previous/next, saved position and a direct link to an omitted verse.
- [ ] Installed-PWA bridge and each stage release. **Accept when:** the rehearsal and installed-device checks in the reviewed plan pass, including corrective-app recovery for previous-version devices already showing the update screen. Installs older than `b789769` are unsupported. Compatible app is live first. B/C raise the minimum only if compatibility testing requires it.

## Open
- S25-01 · done · Stage A contract reviewed; app and Kit implemented and locally regressed; the reviewed Kit candidate is `4.20261230-083632`. Claude stages Media/Admin next; joint validation and device rehearsal remain pending. Publication-state workflow remains backlog.
- S25-02 · accepted · Reuse MA-31 unchanged: each view is a unique-SID ordered subset of the canonical experience sequence, with existing roles `anchor`, `power` or blank. Add the subset-view browser acceptance in Parts; no separate shared set or completeness rule.
- S25-03 · accepted · Stage B Media owns shared localized Home text and experience-card images; product/book selectors are pills. The last valid product is selected, otherwise the first visible product in order. See the reviewed Stage B contract for migration and fallback details.
- S25-04 · accepted · First offline opening without saved Media shows a connection-required shell; no bundled fallback catalog. Warm-cache Home target is 2 seconds median of 20 installed-PWA openings on a user-named mid-range Android phone; report p95, slowest, cold and slow-network results.
- S25-05 · accepted amendment · Keep old history unchanged and display it alongside new book-aware history in one list; show absent product/book as “Not recorded” and never assign unrecorded rows to product/book totals. Do not migrate or reconcile history. Continue reads existing positions independently; unambiguous Gita opens directly, and legacy Sukta without a book asks. Old links without a book also ask. Continue precedence across A/B and deletion cleanup are for Claude review.
- S25-06 · accepted · Claude makes `minimum_kit_version` explicit in step 0; it may never exceed the Kit in use. Once the local Kit version changes, no Media rebuild or push until step 0 is complete. A raises the minimum to the frozen deployed A Kit by user choice, not technical necessity; B/C raise it only if compatibility tests require it. The live app opened three experiences with additive `product_config`, but installed/offline behavior was not tested; current Kit `openMedia` rejects unknown contract IDs.
- S25-07 · accepted · The required-update UI exists since `b789769` (2026-12-05). Older installs are unsupported and receive only the normal update notice; no compatibility code, conditions or tests are planned for them. The A app clears a remembered requirement immediately if its own Kit meets the saved minimum, including offline; otherwise a freshly fetched valid catalog with a compatible minimum clears it. Offline, failed or invalid fetches and cached-only data retain an unmet requirement. The previous app cannot clear an already remembered screen merely by restoring the minimum: rehearse a corrective app for affected devices, and restore the minimum to protect devices not yet affected. Verify supported installed devices, offline recovery, profiles and progress.
- S25-08 · asked · Coordinate MA-29 in S-23: selected-view coverage, multiple items per SID, composition authority and safe shared-item mutation; preserve user-approved usage, copy and deletion behavior.
- S25-09 · accepted · Every root `product_config` file entry has `{path, hash}`. Resolve and refresh those files from root hashes, including added/removed references, without loading `files.json` or the Gita manifest for Home. Claude's inventory script writes hashes; stage validated updates atomically.
- S25-10 · accepted · Stage A provides only six new Kit operations: `listMediaProducts`, `listMediaBooks`, `listMediaExperiences`, `readMediaExperience`, `validateProductConfiguration`, `planLocalizedMetadataMutation`. Plans accept staged snapshots for multiple pre-save edits; global registry `affected` has no invented book manifest. Other product/book/experience mutation plans wait for B; existing signatures stay unchanged.
- S25-11 · accepted · Before B replace `gita-sara` literal checks in `collection-data.js` (`supportsTextFirst`) and `player-core.js` (`gitaSaraView`) with template capabilities. Card images, `branding.aboutTitle/aboutBody`, `home.intro`, `diksoochi.knowEmpty/useEmpty`, `data.title` remain app-owned in A and need placement before B; Purusha needs its own description before B.

- S25-12 · backlog · **First:** closing Contents or navigating elsewhere must cancel a pending Open; show a loading state and prevent repeat activation. Add a slow-load browser regression.
- S25-13 · done · A pending Media update is preserved during verse navigation and applied with the product projection when leaving; browser regression advances a verse before Home on Media v1 and v2.
- S25-14 · backlog · Preserve localized names for hidden experiences in Your journey; test history after hiding an experience.
- S25-15 · backlog · Refresh the open reader’s Contents labels after an interface-language change; test Product, Book and Experience in the chosen language.
- S25-16 · backlog · An unsupported-template direct link should offer Update; an empty Home should explain that no experiences are available. Test both states.

## Details — user-agreed decisions

### Structure, ownership and localization
- Maintain separate product and book registries; products reference books, and a book may belong to more than one product. A book owns related collections and declares its supported experiences.
- MyGita owns the app shell, generic player templates and capabilities, profiles, navigation, PWA and user data. Media Admin manages product, book, collection and item lifecycles in Media; Media supplies no executable player code.
- A book-specific experience selects a reusable template and has supported languages, panel bindings and content collections within app-defined capabilities. In stage A Admin edits names only; defaults, order, bindings and cards wait for B. Arbitrary layout editing remains out of scope.
- Store structural metadata separately from language-specific metadata files. Resolve each field by requested language → English → blank; for names use stable ID last. Blank means not given; missing non-English rows are allowed. Reject unknown columns and JSON keys; no stage A extension mechanism. Optional `books_sa.csv` retains Sanskrit book names.
- Experience availability is resolved per product/book/experience without automatically rewriting configured flags or defaults. Shared books and experiences use the same content across products. Unavailable experiences retain configuration, content and progress; a direct link shows “This experience is currently unavailable” with a route back Home. See `25-stage-b-contract.md` for the shared resolver and fallback rules.
- Each enabled experience declares its template and required capabilities. In B, unsupported enabled experiences remain visible with “Update app to use” and an update action. Media's minimum Kit version separately establishes whether the app understands its contract.
- Product “Gitaverse” and book “Bhagavad Gita” are the initial localized display names, editable in Media Admin. No behavior, lookup, migration or test depends on display text; existing IDs remain unchanged. Stage A does not change what readers see; stage B introduces the new product name.

### Views and content
- The experience's canonical sequence is the set of verses on offer. A view chooses any of these SIDs once each and determines their order and grouping. A smaller view is complete in itself: no shared 126-unit set, completeness requirement or `introduction`/`member`/`closing` role is introduced.
- Reuse the deployed MA-31 views, groups, localized names, sequences, mutation plans and validation unchanged. The existing per-view `role` stays `anchor`, `power` or blank. Counts and previous/next navigation follow only the active view's selected verses. `navigationCoverage` is an informational editor note in Media Admin and is never shown to readers.
- Preserve MA-31 link and switching behavior: keep the SID when it exists in the selected view; a manual switch otherwise starts at that view's first verse. For a direct link or go-to outside the current view, choose the first enabled view containing the requested SID; if none contains it, show an unavailable message instead of silently changing the SID.
- Bind verse, audio, illustration, question and other collections and fallbacks at the experience level. Views share those bindings and vary only sequence and grouping; view-specific binding overrides are out of scope for now.
- Media Admin measures coverage against the selected view's sequence. Show shloka-specific content separately from fallback content; fallback does not count as completed custom content.
- Editing a shared item updates every experience and view that uses it; show usage before saving and offer an explicit “Create a copy” action. Block deletion while references exist, list affected uses, and require references to be removed or replaced first.

### Stage A field ownership inventory — proposal for contract review

The table inventories every currently present top-level field and relevant nested fields in `products/*/data/distribution.json`, `products/*/data/experiences/*/experience.json` and `products/collection*.csv`. “Media” identifies the intended metadata home; during A all reader values remain app-authoritative and Admin edits names only. Split entries identify distinct responsibilities. Paths and exact columns are specified in the revised stage A contract.

| Current field | Proposed destination and meaning |
| --- | --- |
| `distribution.schemaVersion` | Media: version of the new data contract; app: supported schema definitions and parser. |
| `distribution.id` | App: distribution IDs `gitaverse` / `suktaverse`; they are distinct from Media `product_id` values `bhagavad-gita` / `sukta`, which remain unchanged. |
| `distribution.name`, `shortName`, `description` | Media: per-language product display metadata; stage A retains existing visible values, stage B presents the new product label. |
| `distribution.canonicalUrl` | App: platform/deployment URL and PWA identity. |
| `distribution.databaseName`, `cachePrefix` | App: existing local database and cache identity; do not move or silently rename. |
| `distribution.defaultExperience`, `journeyExperience` | Media: configured defaults and book/experience references, validated against enabled/supported experiences; app: selection and journey behavior. Preserve current defaults during stage A. |
| `distribution.mediaOrigin` | App: deployment/media-source configuration and mount resolution; content values in Media remain logical paths. |
| `distribution.languages.source`, `defaultContent`, `content` | Media: book/experience-supported content languages and content defaults; app: user preference and fallback behavior. |
| `distribution.languages.interface` | App: supported interface locales, interface translations and locale controls. |
| `distribution.languages.registry` entries `name`, `nativeName`, `script`, `direction` | Media: content-language `name`, `nativeName`, `script`; app: text direction, rendering, fonts and shell interface locales. |
| `distribution.experiences` entries `id`, `bookId`, `bookIds` | Media: stable experience identity and book associations; preserve IDs and normalize single/multiple book associations without assuming a globally unique SID. |
| Experience entry `renderer` | Media: template/capability ID; app: template implementation and supported-capability registry. |
| Experience entry `textAlignment`, `panels` | Media: permitted template settings and bindings, including panel `id`, `binding`, `fields`, `userSelectable`; app: allowed settings, panel layout, implementation and validation. |
| Experience entry `label` | Media: localized experience display name. |
| Experience entry `cardClass` | App: presentation styling and supported template-to-style mapping, not executable Media styling. |
| Experience entry `kickerKey`, `noteKey`, `descriptionKey`, `featuresKey` | Media: localized kicker, note, description and feature text as editable data. App: generic UI translation keys and rendering. Migrate the existing keyed values without a stage A visible change. |
| Experience entry `cardImage` | App in A: existing card images and rendering remain unchanged. Decide placement, logical references and offline behavior before B. |
| `distribution.translations` | Split: product/experience-specific names, descriptions and card text move to localized Media metadata; generic interface, profile, loading, error, help and update strings remain app-owned. Review every existing key during stage A so none is lost. |
| `distribution.branding.aboutTitle`, `aboutBody` | App-owned in A; decide product-specific placement before B. |
| `distribution.branding.fluteImage` | App: reusable shell/control asset. |
| `distribution.branding.socialImage`, `socialImageAlt`, `icon192`, `icon512`, `maskableIcon512`, `appleTouchIcon`, `themeStyles`, `themeColor`, `backgroundColor` | App: deployment/PWA shell identity, installed-app icons, social metadata and theme. Stage A preserves current assets and presentation; later product-specific branding needs a separately reviewed contract. |
| `experience.json` fields `id`, `schemaVersion`, `title` | Media: stable experience identity and data-contract version; localized name files own the editable name, with no duplicate Media `title`. App: parser and current reader display in A. |
| `experience.json` fields `verseCollection`, `verseCollections`, `languages` | Media: book/verse collection associations and supported content languages; preserve existing IDs and validate membership. |
| `experience.json.renderer` | App: executable renderer and capability mapping; in new Media `template_id` exists only in `book-experiences.csv`, not the JSON. Replace hardcoded Gita Sara ID checks with template capabilities by B. |
| `experience.json.bindings` and binding fields `contentType`, `part`, `collection`, `collections`, `resource`, `collectionField`, `orderField`, `followsProfileLanguage`, `variantPreferences`, `renditionPreferences` | Media: template-constrained content bindings and preferences; app/Kit: template capabilities, resolution, validation and execution. User preferences stay on-device in the app. |
| `experience.json.fallbacks` fields `collection`, `sid`, `order` | Media: fallback item references; app/Kit: validation and resolution. |
| `experience.json.resources` and `collectionResources` keys `audio`, `images`, `sequence`, `decks`, `illustrations`, `contemplations`, `media` | Media: one manifest-linked configuration per book/experience with that book's logical resources; translate existing `collectionResources` into the appropriate book config, then omit the old field. Keep `$book`. App uses its own existing config in A. |
| `products/collection.csv`: `product_id`, `enabled`, `order` | Media: stable product identity, availability and presentation order. |
| `products/collection.csv`: `path` | App-owned in A for existing configuration. Media's root `product_config` points to `{path, hash}` registry files; do not infer identity from paths. Define old-field retirement/projection in B. |
| `products/collection_<lang>.csv`: `product_id`, `name`, `short_name`, `description` | Media: stable product key and per-language editable display text. One localized file per language; specify fallback in stage A. |

No unknown current field may be silently dropped: reject unknown CSV columns and JSON keys in stage A; no extension mechanism. Names and path examples do not imply a completed migration.

Additional app-owned A fields: `products/app.json.defaultProduct` (B proposal: first enabled product by order unless a saved valid selection applies), `home.intro`, `diksoochi.knowEmpty`, `diksoochi.useEmpty`, `data.title`, `products/*/data/experiences/collection.csv` and each experience `catalog.csv`. Preserve current values in A; settle their B placement before switching reader authority. Product/experience localized features retain the existing `|` separator. Sukta default and journey both target `sukta-chant` / `ganesha-atharva`; current `home.suktaChantDetail` needs a distinct Purusha description before B.

### Home, links, migration and offline behavior
- Home shows horizontal product pills; a sole book is automatically selected and named, while multiple books use book pills. Show experience cards for the selected product/book and remember valid selections. The in-experience Contents panel uses product, book, experience and view dropdowns.
- New links identify product, book, experience and optionally SID and navigation view. Validate the combination. When view is omitted, use the user's saved view or the default.
- Publication blocks invalid product configuration. Readers use the last valid cached configuration; in A, if none exists, use app config with a diagnostic; from B, show a clear error if no valid cache exists. Do not blank the whole app.
- Keep old history unchanged and display it with new history in one list; do not assign records with unrecorded product/book to product/book totals. Continue reads legacy resume positions and asks for a missing Sukta book. Preserve profiles and preferences; test A/B rollback and profile deletion. Continue precedence across versions is open for Claude review.
- Check Media for changes when the app opens or reopens, not periodically while it remains open. Offline, use the last valid saved configuration and cached content. On a first offline opening with no saved configuration, show the connection-required shell; no bundled fallback catalog. Expanded offline-readiness indicators remain Stage C.
- Mark an experience “Available offline” when its app shell, configuration and required verse text are available locally. Audio, illustrations and other media have separate availability. Missing media does not block cached text and is indicated at the item.
- Stage B opening target: Home interactive within 2 seconds on a representative mobile device with a warm cache. Measure cold and slow-network openings separately; the benchmark environment and statistic are open as B-06 in the Stage B draft.

### Reviewed stage A implementation and release plan

0. **Explicit Media minimum — Claude.** After this handoff and before step 2, stop `inventory.cjs` stamping the minimum, and update the Media test that requires it to equal the current Kit version. Once the local Kit version changes, nobody rebuilds or pushes Media until this step is complete. **Accept when:** rebuilding with a newer Kit preserves the explicit minimum, a minimum above the Kit in use is rejected, and Media tests pass. Codex's step 1 may proceed independently, subject to this safeguard.
1. **Kit and reader support — Codex.** Implement the six operations and name-only staged plans in the stage A contract, root `{path, hash}` references, validation and hash detection; preserve existing APIs and MA-31. Fix remembered required-update recovery as in S25-07. Read configuration and check parity after Home or the first verse is interactive. **Accept when:** old Media loads; new configuration validates; multiple staged edits including two to one file preview together; malformed configuration falls back to cache then app config; Home does not load `files.json` or a book manifest; opening is no slower than today's app; and fresh compatible versus offline recovery tests pass. Handoff to Claude: Kit version, final signatures and a sample two-edit plan.
2. **Media and Admin — Claude.** After step 0, prepare registry and per-book experience configuration and the names-only editor on a local Media branch; leave Media main available for ordinary content. **Accept when:** Media validation and Admin tests pass, the editor says “readers see this from stage B”, experience entries agree, and the explicit minimum does not exceed the Kit in use.
3. **Combined local verification — Codex and Claude.** Compare app and Media structural configuration against current and staged Media; names may differ. Cover every product, book and experience, including both Sukta books and their overlapping SIDs. Run full app, Kit, Media and Admin regressions for hashes, missing/invalid metadata, cache fallback, file mode, offline playback and the MA-31 subset view. **Accept when:** all checks pass, stage A has no visible reader change, and profiles and progress remain intact. Freeze the Kit: rehearsal, deployed app and Media minimum use exactly the same version. Any subsequent Kit change repeats steps 3 and 4.
4. **Required-update and recovery rehearsal — shared.** Use previous live and stage A apps against local or staged Media. **Accept when:** the previous app shows “Please update App to continue”, updates and reopens with profile and progress intact; offline messaging and reconnection work; the A app clears an already-met saved requirement offline and an unmet requirement when a fresh valid compatible catalog permits it; and a corrective app is rehearsed for previous-version devices already showing the screen. Restoring the minimum alone protects only devices that have not seen the raise.
5. **Release A — app first, then Media.** After user authorization, Codex syncs the app and checks Actions and the live deployment. Before publishing Media, verify an installed previous-version device updates to the live A app. After separate user authorization, Claude publishes Media with the frozen A Kit as its explicit minimum; there are no other Media pushes between these publications. Verify live Media and the required update on a second installed device still on the previous version. **Accept when:** both deployments are green, update and offline recovery work with profile and progress intact, and the A app has no update screen or other visible change. On failure restore the previous minimum for devices not yet affected and release a corrective app for those already showing the screen.

No stage B or C code is part of A. Each release requires user authorization.

### Mandatory update and release sequence
- The first S-25 Media cutover requires supported beta installs from `b789769` onward to update before continuing. The “Please update App to continue” message stays visible until the update succeeds; offline users need a connectivity indication. Older installs are unsupported and receive only the normal update notice. Later, an experience-specific unsupported capability need not block other supported experiences.
- For each separately released stage A, B and C: implement MyGita/Kit locally first, then Claude's Media/Admin changes locally; verify both old and new Media compatibility and stage-specific acceptance before remote publication.
- Release **MyGita first, then Media**, as in MA-31. The new app must work with old and new Media before deployment. Verify the new app is live and its update is available; only then publish Media with the explicitly selected minimum Kit version. This avoids a Media-first interval in which the needed app update is unavailable.
- Required-update recovery follows steps 4 and 5 above; restoring the previous minimum does not clear an already remembered screen on the previous app.
- After A Media publication, verify a previous-version installed device sees “Please update App to continue”, updates and reopens with profile/progress intact; an offline device shows a clear message and recovers when connected; an up-to-date app sees no update screen or other visible change. Verify both deployments and old/new compatibility. A Media publication alone does not prove that an installed app updated.

## Changes
- 2026-12-29: Recorded user decisions, Claude review questions, mandatory update and agreed local and remote release order.
- 2026-12-29: Applied Claude's review and user decisions: app-first staged releases, unchanged MA-31 subset views, explicit Kit minimum, editable display names and stage A contract as the next review deliverable.
- 2026-12-29: Drafted the stage A contract and Claude review handoff; explicit open proposals remain unapproved and no implementation is authorized by the draft.
- 2026-12-29: Revised stage A after Claude review and user decisions: names-only editing, root-hash registry loading, app reader authority, per-book configs, staged plans, explicit minimum and tested app-first update/rollback gates.
- 2026-12-29: Recorded the reviewed six-step plan, unsupported older installs, explicit-minimum safeguard, frozen Kit and corrective-app recovery. Documentation only.

- 2026-12-30: Implemented the app and Kit portion locally; full MyGita regression and isolated existing Media Admin suite passed. Claude handoff, joint staged-Media verification and installed-device rehearsal remain.

- 2026-12-30: Drafted `25-stage-b-contract.md` for Claude review, recording product-specific availability, shared card content, automatic defaults, per-record Sukta migration, offline behavior and the warm mobile target. Wire shapes and remaining implementation questions are proposals; no implementation is authorized.

- 2026-12-30: Incorporated Claude review and user decisions into `25-stage-b-contract.md`: resolved availability without automatic writes, version 2 config, experience-only card images, app-language Home, reversible profile migration and Home mock-ups. Final review remains before implementation.

- 2026-12-30: User requested the existing Home layout in the Stage B mock-up: “Choose an experience”, product pills and selected-product experience cards; no separate book-pill row. Multiple-book presentation needs review.

- 2026-12-30: User chose product pills, automatic sole-book selection, book pills for multiple books and selected-book experience cards; in-experience Contents uses product/book/experience/view dropdowns. Supersedes the previous no-book-pill mock-up.

- 2026-12-30: Incorporated Claude’s accepted Home pills and requested Contents staging, accessible controls, live Your journey/card structure, per-book history and rollback-safe A/B reconciliation in the Stage B contract; user approval pending.

- 2026-12-30: User approved the Stage B contract with six clarifications on pending views, Continue, unresolved counts, rollback deltas and orphan cleanup. Implementation plan is for review; implementation is not authorized.

- 2026-12-30: W-0040 step 1 handoff drafted for Claude; six Stage B tests red as expected, fourteen Stage A control tests pass. Samsung Galaxy S24 baseline remains pending; step 2 waits for Claude review.

- 2026-12-30: Stage B step 2 completed locally with Kit `4.20261230-162350`, v2 fixture and clean validator output. Full app regression passes; Claude step 3 and joint verification pending.

- 2026-12-30: Claude’s inventory-order review fixed in Kit `4.20261230-175637`; app regression passes. Claude Media/Admin rebuild and retest remain before freeze.

- 2026-12-31: User chose one mixed history list with “Not recorded” for missing product/book, no history migration or ledger, and Continue reading legacy resume independently. Claude review requested for Continue precedence and safe profile cleanup.

- 2026-12-31: W-0041 implements Step 4 locally: separate legacy and book-aware history in one list, Continue compatibility, rollback-safe profile storage, offline/file-mode support and Rachana shared-store integration. Full regression passes; Step 5 and joint verification remain.

- 2026-12-31: W-0042 addresses Claude’s Step 4 review: retain file-mode pending destinations, preflight navigation before replacing the reader, show permitted Sanskrit/meaning with an accessible open icon, restore keyboard checks, and retain the book in Continue URLs. Full regression passes; Claude re-review and Stage 5 display-name localization remain.

- 2026-12-31: W-0043 addresses the second Step 4 review: core-first saved opening, optional-failure handling, latest-choice cancellation and loading states, and a populated file-mode Continue card. Full regression passes; shared Kit bundle hash changed without a public contract/version change. Claude re-review and S24 timing remain pending.

- 2026-12-31: W-0044 fixes the Step 4 menu/journey audio hydration regression and preserves Home navigation while extras load. Go to, Your journey and Home checks plus the full v1 regression pass against `ab49787`; Claude re-review pending.

- 2026-12-31: W-0045 implements Stage B Step 5 locally; full app regressions pass on fixed Media v1 and v2. Shared Kit bundle changed without a version change; Claude review, Media/Admin rechecks and Step 6 remain pending. No commit or push.

- 2026-12-31: W-0046 refines Contents Product, Book and Experience selectors into wrapping, accessibly labeled pills; focused browser checks pass. Full regression was not rerun at the user’s request.

- 2026-12-31: W-0047 fixes saved-verse startup using validated remote cache and parallel registry reads. Full app regression passes on v1/v2; Kit unchanged. S25-12–16 record Claude’s deferred findings, with S25-12 first. Claude review and Step 6 remain pending.

- 2026-12-31: W-0048 restores background Media updates after cached startup and completes S25-13. Full v1/v2 regressions pass; Kit unchanged; Claude review requested.
