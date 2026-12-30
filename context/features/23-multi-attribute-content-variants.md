# S-23 Multi-attribute content variants
Updated 2026-11-09 · Codex · Sampada: docs/design/sampada.md §23 · ADR: 007

## Brief — current truth
- Content-Kit 4 is the active Media/MyGita contract locally and remotely. Canonical CK4 registries are authoritative; files under `runtime/` are generated, read-only compatibility projections rebuilt by publish.
- Canonical model: book → collection → part → semantic variant → item → rendition → asset.
- Paths carry identity only. Part contracts fix file/records representation; variants use content_url.
- Media-global contributor and cue-purpose vocabularies; dedicated defaults.csv per book/type; composition binds a collection item and never a variant.
- Semantic selection precedes capability-based rendition selection. Resolver output explains exact, any, explicit fallback and capability decisions.
- No Content-Kit 3 compatibility or dual publication. The coordinated cutover published Media first and MyGita second.

## Parts
- [x] Tranche 1 executable contract, fixtures, resolver, coverage and plan shapes — W-0016
- [x] Tranche 2A local Media migration, canonical collection API and derived runtime publication — W-0017, W-0018
- [x] Tranche 2B product bindings and higher-level mutation-plan builders — W-0019, W-0020, W-0021
- [x] Tranche 3 coordinated Media-first remote cutover — W-0022
- [x] Acharya portrait contributor contract — W-0027

## Open
- MA-29 · asked · Experience-driven content coverage and safe multi-item editing: compare a selected experience/view sequence with collection items, distinguish shloka-specific items from fallbacks, and plan adding, removing and reordering multiple items per SID with their composition references. Decide composition authority and semantic asset-size use; coordinate with S-25 stage C. No implementation or contract is implied by this entry.
- MA-31 · accepted · Gita Sara navigation views: chapter-wise and Tattvamasi-wise, over the same book content and existing experience sequence. Kit and app deployed in `bee7178`; Claude's Media/Admin implementation remains — W-0036.
- MA-31 follow-up · accepted · Early text and navigation-list fixes deployed in `7482798` as MyGita `1.45-1`. The optional publisher enhancement for previously undeclared files remains open — W-0037.
- MA-30 · accepted · App-only source reference captions use the specified first-line split rule across players and Journey; local Gita/Sukta browser, unit and contract checks pass. Commit and release pending — W-0035.
- MA-28 addition · accepted · Kit `4.20261205-145320` exposes `describe().mediaFileSizeLimits` and `checkMediaFileSize({ use, mimeType, sizeBytes })`; Media validator and Media Admin integration remain Claude's handoff. Limits are 150 KiB portraits, 5 MiB images, 10 MiB audio and 1 MiB deck JSON — W-0034.
- MA-28 · done · Kit `4.20261205-144519` declares content fields per file contract, exposes them as variant `content_fields`, and reports `blank`/`blank_keys` separately from missing rows. Present counts include blank rows; unknown rules report `blank: null`. Empty coverage does not block publication — W-0033.
- MA-27 · done · Kit `4.20261205-125814` released with field descriptions. `readItems` fields supply `name`, `label`, `editable`, `type` and `required`, with required flags matching `checkFile`; `media-path` denotes a logical reference, not necessarily an asset or an automatically safe binary replacement. `planItemMutation` changes a collection item's row but does not write asset bytes; caller stages the asset, checks references and publishes inventory/hash changes. `deck_url` refers to a JSON descriptor. Source meaning fields are multiline. Verse metadata uses `verse-details` (`name`, `short_name`, `description`) for the current runtime; other collection metadata uses `ck4-collection-metadata` (`title`, `short_name`, `description`, `attribution`); no normalization/migration is implied. `chapter_name` is no longer in canonical `VERSE_LOCKED`, but is protected for legacy masters — W-0032.
- MA-25 · accepted · Book chapter registry with explicit language declarations, canonical chapter validation and player join; migrated Media regression complete locally, coordinated release pending — W-0031.
- Exact existing-content migration IDs and verification report are implementation outputs, not runtime legacy mappings.
- Media Admin can now implement item and collection-field editing against `collections(media, bookId)`, the shared contract bundle, canonical tree, validation and safe publication workflow.
- MA-1 · done · Mutation plans for item, variant, default and collection changes — W-0021.
- MA-2 · done · Kit-4 product and experience binding slots and composition — W-0020.
- MA-3 · done · Shared collection/variant usage queries — W-0020.
- MA-4 · done · Media-wide language registry — W-0019.
- MA-5 · done · Shared validation-registry adapter — W-0019.
- MA-6 · done · Contract-owned English display labels — W-0019.
- MA-7 · done · Declared lexicographic resolver priorities — W-0019.
- MA-8 · done · Preference-side versus variant-side `any` semantics — W-0019.
- MA-9 · done · Scalar-only `none` sentinel — W-0019.
- MA-10 · done · Verified W-0016–W-0018 baselines checkpointed per repository.
- MA-13 · done · Final sibling-repository ownership and user-mediated hand-off boundary documented — W-0024.
- MA-15 · done · MyGita context and Rachana use the final `apps/gita-jyoti/…` folder layout — W-0024.
- MA-17 · accepted · Acharya portraits use ordinary `image/profile/acharya/<contributor_id>-<n>.(webp|png)` assets. `registry/contributors.csv` optionally adds `portrait_url`, a logical media path; only an `acharya` contributor may use it, and it must be an inventoried WebP or PNG image. No profile type, file-id layer or Acharya registry — W-0027.
- MA-18 · done · `openMedia()` returns usable media plus typed validation problems for malformed portraits; publish remains blocking and inventory rebuild precedes final validation — W-0030.
- MA-19 · done · Live-Media tests assert contributor contract properties rather than historical IDs — W-0030.
- MA-20 · done · Runtime audio credits preserve every contributor in stable declared order — W-0030.
- MA-21 · done · Variant `voice` is an ordered contributor-ID list; matching accepts any requested member, while contributor registry roles remain person-level — W-0030.
- MA-11 · done · Deck rendition declares a browser-supported presentation format and resolves under device capability checks — W-0030.
- MA-12 · done · Kit indexes variants/items and configured experience rows once per Media open; usage and resolver previews reuse them — W-0030.

### W-0036 plan — MA-31 navigation views
1. Specify the manifest discovery entry, explicit view type, CSV contracts and Kit read/validation APIs. Accept when valid one- and two-level fixtures, chapter references, language fallback and every invalid rule are tested without changing Media.
2. Add snapshot-based view, group and verse mutation plans and coverage. Accept when plans preserve whole subtrees, renumber positions, preview impact and validation, and refuse deletion of nonempty groups or the last enabled view; incomplete editor drafts cannot be published.
3. Add app navigation over already validated canonical rows, per-profile/experience view preference, group hierarchy, deep links, resume, fallback and real-chapter analytics. Accept when chapter, Tattvamasi, subsets, invalid files and offline/reload behavior pass, including existing renderer and journey regressions.
4. Test old app/new Media, new app/old Media, new app/new Media and offline old cached Media; complete full regressions and release the app before Media publication. Accept when each result is documented and the exact deployment succeeds.
5. Hand contracts and plans to Claude for Media publication and Media Admin editing; accept when Media validation, 160-row content and Admin plan tests pass. Media files, inventory and publication remain Claude-owned.

### W-0037 plan — MA-31 follow-up
1. Restore early Gita Sara text and load navigation alongside hydration without changing the visible SID; accept when delayed-view, saved view and invalid fallback checks pass and three 150 ms latency runs average within 10% of no navigation.
2. Highlight, focus and scroll to the current topic, localize the grouped-list title and eliminate chapter-grid overflow; accept when desktop and mobile browser checks pass.
3. Run regressions and deploy without changing the Kit version; accept when CI and the deployed version are verified. Media remains Claude-owned.

### MA-31 accepted contract — navigation views
- A product contains books; Bhagavad Gita is a book, Gita Sara is its experience, and chapter-wise/Tattvamasi-wise are views over the experience's existing SIDs. Canonical masters and composition files remain in their existing order; the active view is an ordered index over loaded rows. Renderer content, media and real-chapter journey metrics stay shared.
- Optional `navigation` on the Gita Sara book-manifest experience entry identifies inventoried `views.csv`, `groups.csv`, and language-to-path mappings for their localized name files. Each enabled view references its sequence by logical path; all resources and sequences must be declared in manifest and inventory. Missing navigation declarations preserve current chapter-wise behavior. Paths and schema must be obtained from the manifest and Kit, never inferred by callers.
- `views.csv` contains unique view ID, order, enabled state, explicit type (`chapter` or `grouped`) and sequence path; the exact field name for the type will be fixed in the tested contract. `views_<lang>.csv` supplies names. Chapter type uses the existing `sequence` contract and book chapter registry; grouped type uses `navigation-sequence` with `position#group_id#sid#role` and localized `groups` files. Tattvamasi uses `tattvamasi-order.csv`; the existing `sequence.csv` remains unchanged.
- `groups.csv`: `view_id#group_id#parent_id#chapter`. Localized files: `view_id#group_id#name`. Parent blank means root; depth is not fixed, with two levels required in the first release. Group order at each level is first appearance in the sequence. A chapter-backed group uses book chapter names/icons and must contain only verses belonging to that chapter; it needs no localized group-name row. Non-chapter groups require an English name and use English as fallback if Kannada is missing.
- Validate unique view IDs and order, at least one enabled view, contiguous sequence positions from 1, unique SID per view, SIDs in both master and experience sequence, valid parent/chapter references, acyclic groups, leaf-only verse assignments, nonempty groups, and contiguous group runs at every depth. Missing Kannada names are warnings; experience SIDs absent from a view are informational because subset views are valid. `role` is `anchor`, `power` or blank, with no visual treatment for now. Future repeated verses require a stable occurrence ID; position is not identity.
- The first enabled view is the first-use default; store selected view per profile/product/book/experience separately from SID. Switching keeps the SID if present or selects the new view's first SID. Go-to or links choose the first enabled view containing the requested SID; if none does, show an unavailable message. Missing/disabled saved view selects first enabled. Invalid or absent optional view data reports a diagnostic and recovers using the canonical chapter sequence, even if that view is disabled in the chooser; never silently load a different SID for a direct link. A missing requested SID within a manually switched subset follows the agreed first-verse rule.
- Kit interface names: `listNavigationViews`, `readNavigationView`, `navigationCoverage`, `validateNavigationViews`, `planNavigationViewMutation`, `planNavigationGroupMutation`, `planNavigationVerseMutation`; signatures follow the established snapshot/plan conventions. Contract IDs: `navigation-views`, `navigation-view-names`, `navigation-groups`, `navigation-group-names`, `navigation-sequence`. Plans return full changed texts, validation and impact; moving a group moves all descendants together.
- Release risk: Media `scripts/inventory.cjs` stamps `minimum_kit_version` to the local Kit version on every build. Changing Kit version followed by any Media push can force older installed apps to update. Claude holds Media pushes until the matching app release and compatibility matrix are verified; no Kit version change or Media migration is implied by recording this plan.

### W-0031 plan — book chapter registry
1. Add editable chapter contracts and validation; accept when registry fixtures detect missing, duplicate and unknown chapters.
2. Join chapter names and order in the player while retaining old Media support; accept when current and migrated fixtures render correctly.
3. Rebuild bundles and test; accept when the Kit can be handed to Claude for local Media migration and coordinated verification.

### W-0032 plan — editor field descriptions
1. Add contract-owned English labels and required flags to every `readItems` field, aligning their types and required flags with `checkFile`; accept when representative CSV, JSON and asset fields are covered by tests.
2. Clarify media-path replacement and verse metadata, preserve legacy master safety, rebuild bundles and test; accept when the hand-off states the supported APIs and limitations.

### W-0033 plan — blank coverage
1. Declare content fields by contract and attach them to variants; accept when real collections expose the rules without editor inference.
2. Extend coverage with blank counts and keys for expected present rows; accept when blank, missing, optional-field and extra-row cases pass, including Kannada contemplations.
3. Rebuild, run regressions and release the Kit; accept when both bundles agree and CI is green.

### W-0034 plan — media file limits
1. Declare limits and validate explicit use, MIME and byte size; accept when boundary and invalid-input tests pass.
2. Rebuild bundles and run regression; accept when Kit API and browser bundle agree.
3. Hand the released API to Claude; accept when Media Admin and Media can enforce the same limits.

### W-0030 plan — contributor and runtime hardening
1. Replace live contributor-ID assertions with role/registry contract checks; make ordered voice lists validate, resolve and produce complete credits. Accept when current Media and multi-voice fixtures pass without historical IDs.
2. Return non-fatal media validation diagnostics while retaining publish blocking; define deck's browser rendition. Accept when malformed portraits remain inspectable and a deck resolves under device capabilities.
3. Index item lookup and configured experience usage. Accept when real-Media usage is under one second and full experience resolution is suitable for interactive preview.

### W-0027 plan — Acharya portrait contract
1. Extend the contributor registry contract with optional `portrait_url`, retaining compatibility with the existing three-column registry. Accept when both schemas parse and `*_url` is documented as a logical path.
2. Validate role, path, inventory and MIME rules; expose contributor portrait resolution. Accept when WebP and PNG resolve, while non-Acharya, uninventoried and wrong-MIME paths fail.
3. Rebuild the shared bundles and run focused unit regression. Accept when existing Media remains valid without portrait data and all portrait tests pass.

### W-0019 plan — contract completion
1. Add the Media language registry and validation-registry adapter. Accept when unknown variant languages fail without caller-built ID lists.
2. Add contract-owned English labels. Accept when Media Admin can obtain type, part, attribute, value and field labels from `describe()`.
3. Make resolver comparison lexicographic and formalize `any`/`none`. Accept when declared higher-priority attributes win, preference-side `any` is indifferent, variant-side `any` is a fallback, and mixed `none` lists fail.
4. Rebuild bundles and inventories, run full relevant regression, then checkpoint and commit.

### W-0020 plan — product bindings and usage
1. Define binding slots and kit-4 composition rows. Accept when all Gita and Sukta experience rows resolve against real collections.
2. Migrate player loading to the normalized binding model. Accept when existing browser behavior is unchanged and `audioBinding` is absent.
3. Add `usage()`. Accept when every experience using `chanting-swami-brahmananda` is reported.
4. Rebuild, run full regression, then checkpoint and commit.

### W-0021 plan — mutation plans
1. Add item mutation plans. Accept when add/change/remove round-trip through a snapshot and `collections()`.
2. Add variant/default mutation plans. Accept when add/change/default operations validate and resolve.
3. Add collection mutation plans with usage-aware removal warnings. Accept when canonical and generated publication effects preview correctly and Media validates.
4. Rebuild, run full regression, then checkpoint and commit.

## Details
- Rachana: docs/design/system/content-kit-4-variants.md
- Source: engine/js/content-kit-v4.js; standalone bundle: engine/js/content-kit-v4.bundle.js.
- Fixtures: engine/tests/fixtures/content-kit-v4/.

## Changes
- 2026-11-08 Tranche 1 contract and representative fixtures created after MyGita/Media Admin design review (Codex)
- 2026-11-08 Tranche 2 migrated all local Media books, activated CK4 in MyGita and exposed canonical files to Media Admin (Codex)
- 2026-11-09 Tranche 2A completed canonical collection joins, ID vocabularies, MIME-derived current renditions and generated read-only runtime publication (Codex)
- 2026-11-09 Tranche 2B completed contract vocabularies, resolver semantics, product bindings, usage queries and mutation-plan previews (Codex)
- 2026-11-09 Tranche 3 published Media first and MyGita second; the exact MyGita deployment commit passed GitHub Actions (Codex)
- 2026-11-19 MA-17 added optional contributor `portrait_url`, strict Acharya role/path/inventory/MIME validation, and logical portrait resolution; WebP and PNG are supported (Codex)
- 2026-11-21 W-0030 completed ordered contributor voices and credits, non-fatal portrait diagnostics with publish blocking, JSON deck rendition support, and immutable-Media resolver/configuration caches (Codex)
- 2026-12-05 W-0031 adds chapter registry contracts and player joins in Kit 4.20261205-120000; migrated Media and release verification remain pending (Codex)
- 2026-12-05 W-0031 joint verification passes against Claude's migrated Media; English/Kannada names and order match the previous Media, and release remains pending (Codex)
- 2026-12-05 W-0032 releases field descriptions and required flags in Kit 4.20261205-125814 (Codex)
