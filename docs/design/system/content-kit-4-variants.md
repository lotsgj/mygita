# Content-Kit 4 variant contract

**Status:** Partial  
**Last updated:** 24 December 2026

Content-Kit 4 makes content variation explicit data. Its executable contract is frozen and the Media/MyGita integration is complete locally and remotely. Canonical CK4 registries are authoritative; the existing renderers consume an explicitly isolated `runtime_view` until their normalized input layer is replaced. Files under `runtime/` are generated, read-only projections rebuilt during publication.

## Canonical model

The hierarchy is **book → collection → part → semantic variant → item → rendition → asset**. A book is a digital book; a collection is reusable content of one type within that book; a part is a component with its own dimensions and key space; a semantic variant differs by meaning or presentation; a rendition is another physical delivery of that same semantic content; and an asset is one inventoried physical file.

Paths identify files only. Filenames and folders never determine language, mode, voice, theme, ownership or experience membership.

## Content types and parts

The initial types are verse, question, image, audio, video and deck. Every type supports localized `collection-metadata`. Verse and question text are file-level parts. Image metadata is file-level while image items are records. Audio and video recordings are records. The part contract fixes representation and every variant row uses `content_url`.

Icon is not a separate type: chapter icons are an image collection whose configured binding expresses their use.

## Book chapters

Books declare chapter files in their manifest as `chapters: { structural, localized: { en, kn, ... } }`; each path is also included in the manifest files and mount inventory. The inventory declares `book-chapters` for `cid#order` and `book-chapter-names` for each `cid#name` file. The localized mapping declares each file's language explicitly. Verse masters use `cid` to join chapters and no longer carry chapter names. Names fall back from the requested language to English, then the chapter ID. Chapter selector order comes from the registry; an experience's sequence continues to control verse navigation. Existing books without a chapter declaration retain their legacy master format during the transition.

The Kit checks unique chapter IDs and positive unique ordering, known languages and chapter references, and verse membership. Missing translations are allowed. A chapter with no verse or a verse with an unknown chapter blocks publication. Renaming a chapter changes one row in its language file.

## Editor field descriptions

For an inventoried file, `readItems(file, text).fields` supplies each field's `name`, English `label`, `editable`, `type` and `required`. Required reflects the same field rule used by `checkFile`; cross-file checks remain the responsibility of `checkSave` and publication validation. Fields may also have types such as `json`, `ms`, `hash`, `enum` or `external-url`, so consumers must handle unsupported types safely. Generated or otherwise read-only files expose no editable fields.

`media-path` identifies a logical reference; it does not by itself say the target is a binary asset. For example, `deck_url` points to a JSON deck descriptor. `planItemMutation` can update a collection item's path but does not write binary content, rebuild the inventory, or validate segment timings. A caller staging replacement bytes must check whether the path is shared, include the changed asset and inventory/hash updates, revalidate any timing bindings and publish in the established order. A new path avoids changing other references; reuse a path only when updating every reference is intentional.

Verse collection metadata currently uses the `verse-details` fields `name`, `short_name` and `description`, which the verse runtime expects. Other collection metadata uses `ck4-collection-metadata` with `title`, `short_name`, `description` and `attribution`. Editors must use each file's declared contract; unifying these shapes requires a separate migration.

## Attributes and renditions

Semantic attributes include ordered languages, voice, mode, theme and subtitles. `voice` is an ordered comma-separated contributor-ID list: lead first, then the remaining credited people. A preference for any listed contributor matches the recording; a contributor's registry role does not constrain that match. Variant-side `any` is a wildcard fallback ranked below an exact match. Preference-side `any` means the caller is indifferent to that attribute; defaults and later tie-breakers decide. `none` has no value and is eligible only when explicitly requested, explicitly listed as a fallback, or the caller is indifferent. It is a scalar sentinel and cannot appear inside an ordered list. An omitted attribute does not apply to the part.

Format and optional quality, dimensions, resolution, bitrate and sample rate are rendition attributes. Resolution always selects a semantic variant before selecting a supported rendition. Current Media catalogs derive one rendition for each referenced asset from the inventory MIME type and hash; filenames do not determine format. Deck presentation uses the `json` format for its descriptor so browser capability checks use the same resolution path. Dedicated rendition registries remain a later extension.

## Identity and registries

A collection is identified by book, content type and collection ID. A variant is additionally scoped by part and variant ID; a rendition ID is scoped by its variant. Binding-slot IDs are scoped by product and configured experience. Language, contributor and cue-purpose IDs are Media-global.

Variant registries live at `registry/<type>/<part>-variants.csv`; rendition registries use `<part>-renditions.csv`; and `registry/<type>/defaults.csv` holds one default variant per collection part. Languages, contributors and cue purposes are ID-based, Media-wide vocabularies declared by the root catalog. Ordered languages serialize as comma-separated BCP-47 codes, preserving order. The kit exposes these registries in validator-ready form, so callers do not rebuild ID lists. `registry/contributors.csv` has `contributor_id#name#roles` and may append `portrait_url`. Every `*_url` column holds a host-less logical media path; mounts turn it into a local or remote address. A contributor portrait is an ordinary `image/profile/acharya/<contributor_id>-<n>.(webp|png)` asset. Only an `acharya` role may set `portrait_url`, and it must resolve to an inventoried `image/webp` or `image/png` file.

Item keys follow each part contract's declared key components. A single component remains unchanged; compound components join with `:` in declaration order, so `sid + order` becomes `1.1:2`. The default variant of a part defines its `expected_keys`; coverage compares every other variant with that stable baseline.

## Composition and configured experiences

### Navigation views

An experience may declare `navigation: { views, view_names, groups, group_names }` in its book manifest. The name mappings are keyed by language and every path, including each view's sequence, is a logical, inventoried path also declared by the book. `navigation-views` uses `view_id#order#enabled#type#sequence`; type is `chapter` or `grouped`. Localized `navigation-view-names` use `view_id#name`; `navigation-groups` uses `view_id#group_id#parent_id#chapter`; localized `navigation-group-names` use `view_id#group_id#name`; and `navigation-sequence` uses `position#group_id#sid#role`. A chapter view references the existing experience sequence. Grouped views may have nested groups and use chapter names and icons when `chapter` is set. The order of groups comes from first appearance in the sequence. A view may omit verses but cannot repeat them or add verses outside the experience.

`listNavigationViews(media, bookId, experienceId, language)`, `readNavigationView(media, bookId, experienceId, viewId, language)`, `navigationCoverage(media, bookId, experienceId, viewId)` and `validateNavigationViews(media, bookId, experienceId)` read the snapshot. Names fall back to English; missing Kannada names are warnings. Validation rejects invalid trees, empty groups or sequences, noncontiguous groups, unknown or duplicate verses, and the absence of an enabled view. The player falls back to its canonical chapter order if optional navigation is absent or invalid.

`planNavigationViewMutation`, `planNavigationGroupMutation` and `planNavigationVerseMutation` take `media`, an input containing `book_id`, `experience_id`, the relevant `view_id` and `operation`, and `{ hashText }`. They return full writes, preconditions, affected publication files, a `validation` report and `impact`; `mutationSnapshot` previews the result. View operations are `add`, `change`, `move` and `remove`; group operations are `add`, `change`, `move` and `remove`; verse operations are `add`, `change`, `move` and `remove`. Moves use one-based `position` for views and verses and `before_group_id` for group siblings. New views receive a new sequence path in `values.sequence`; names are supplied by language in `names`. Group moves include descendant verses. Nonempty groups and the last enabled view cannot be removed or disabled. An incomplete draft may be staged but publication blocks on validation errors.

Composition rows name a binding slot, structured collection identity and logical item key. They never name a variant. Product experience configuration defines each slot's content type, part, semantic preferences, rendition preferences, profile-language behavior and the composition fields that supply collection and item identity. `configuredExperiences()` normalizes Gita and Sukta configurations and their existing composition files into the same kit-4 rows. The player and Media Admin therefore consume one binding declaration without `audioBinding` or UI-side interpretation.

The shared resolver combines profile preferences, configured-experience preferences, product defaults, collection defaults, capabilities and explicit fallbacks, then returns the chosen variant and rendition together with its reasoning. Semantic attributes are compared lexicographically in each part contract's declared priority order; a lower-priority exact match cannot outweigh a higher-priority preference. Item lookup and configured experience rows are cached per immutable Media open; callers performing several usage checks may provide the already configured rows. `usage()` reports every product, experience and binding slot using a collection; variant-specific usage applies the same resolver.

## Coverage and segments

Intrinsic coverage compares variants with their part's declared baseline key space. Usage coverage compares a collection with a book or configured-experience sequence. Sparse optional collections remain valid; missing coverage is pending unless completeness is explicitly required.

For contracts that declare `contentFields`, `collections()` exposes them as each variant's `content_fields`. Coverage reports `blank` and `blank_keys` for expected keys whose rows exist but whose declared content fields are all empty or whitespace. Blank rows remain included in `present`; absent rows remain in `missing_keys`, and extra rows do not count. When no blank rule is declared, `blank` is `null` and `blank_keys` is empty, indicating that blankness is unknown. Optional fields do not independently make a row blank, and blank coverage does not block publication.

The shared `describe().mediaFileSizeLimits` policy specifies permitted MIME types and maximum bytes for explicit uses: `image` (5 MiB), `audio` (10 MiB), `deck` JSON (1 MiB), and `acharya-portrait` WebP/PNG (150 KiB). Call `checkMediaFileSize({ use, mimeType, sizeBytes })` with the actual byte count before staging and during validation. It returns `ok` and, on failure, a code and message; an over-limit result also includes `maxBytes` and `sizeBytes`. Missing or unsupported uses, MIME types and invalid sizes fail closed. Callers determine use from explicit context, including contributor portrait references; generic images do not enforce the stricter portrait policy. This helper checks size and declared MIME, not file contents or inventory consistency. Video and other unlisted uses have no policy in this iteration.

Segment meaning and order are semantic, while timings are bound to a rendition and pinned asset hash. This single model supports audio, video and slide timelines. Replacing a segmented asset without revalidating its timing bindings blocks publication.

## Plans and I/O

Content-Kit is pure. Item add/change/remove, variant add/change, default change, and collection add/change builders return complete canonical file texts with logical paths, contracts, precondition hashes or absence checks, and postcondition hashes. Every plan identifies the runtime projections, inventories, book manifest, root catalog and `media.ver` affected by later publication. `openMedia()` exposes non-fatal metadata diagnostics so an editor can inspect imperfect content; `publish()` turns those diagnostics into blocking issues. `mutationSnapshot()` applies a plan in memory so Media Admin can rerun `collections()`, validation, usage checks and `publish()` preview before performing I/O.

Media Admin performs the actual writes and journals progress. Publication remains idempotent and orders assets before inventories, content and registries before manifests, the root catalog after manifests, and `media.ver` last.

## Delivery tranches

Tranche 1 froze the executable contract, standalone bundle, fixtures and tests. Tranche 2 migrated Media, activated CK4 in MyGita, added canonical collections and validation registries, normalized every product experience into binding slots, added collection/variant usage queries, made renderer runtime files derived and read-only, and supplied Media Admin with mutation plans plus a safe publisher. Tranche 3 published Media first and MyGita second; the exact MyGita deployment commit passed GitHub Actions. Content-Kit 4 is a clean remote cutover: there is no Content-Kit 3 compatibility or dual publication.

The executable source is `engine/js/content-kit-v4.js`; representative fixtures are under `engine/tests/fixtures/content-kit-v4/`.
