# S-25 Stage B — reviewed contract and Home mock-up

**Status: Stage B contract approved for local work; the simplified history and Continue amendment was reviewed by Claude and accepted by the user for implementation.** Step 4 is implemented and locally verified; Claude’s two blocking review findings have been fixed locally and await re-review. Stage B as a whole is not complete. Commits, pushes and release require separate authorization. Stage A remains deployed.

## 1. Boundary and identity

Home retains “Choose an experience” and horizontal product pills. For a product with one available book, show that book already selected and its experience cards; for multiple available books, show book pills and the selected book’s experience cards. Media owns products, books, experience definitions, product associations, availability, order, localized Home content, experience card images and bindings. Media Admin uses Kit plans to edit and publish within the scope below. MyGita owns the app shell, reusable player templates and capabilities, layout, visual styles, interface messages, generic fallback artwork, user profiles, PWA and navigation. Media carries no executable player code. Stable IDs control behavior; display names do not.

Books and book/experience definitions can be shared by many products. A shared book or experience has the same name, description and image in all products; availability is per product/book/experience. Product selectors are pills; experience cards alone have images. Existing profile database name, cache prefixes and `PROFILE_DB_VERSION = 4` remain unchanged.

## 2. Media product configuration version 2

`catalog.json` keeps its top-level format. Its `product_config.schema_version` becomes `2`. Existing root registry references use `{path, hash}` and inventories declare file contracts. In v2:

- `registry/products.csv`: retain the Stage A product identity, enabled flag, ordering, languages, and configured default/journey book and experience references.
- `registry/product-books.csv`: retain `product_id#book_id#enabled#order`.
- `registry/book-experiences.csv`: remove `enabled`; add `card_image_url`. Proposed exact columns: `book_id#experience_id#template_id#order#card_image_url`. A definition and its order, template, shared card image and configuration belong to `(book_id, experience_id)` and are reused by products.
- `registry/product-book-experiences.csv`: `product_id#book_id#experience_id#enabled`, keyed by all three IDs. Add root `product_config.product_book_experiences: {path, hash}`. Every row must reference an existing product/book link and book/experience definition. A missing row means **not offered**; validator warns on a potential combination without a row, rather than assuming it is enabled. Migration writes a row for every current combination, preserving Stage A availability.
- Add `product_config.card_image_hashes`, a map from logical experience-card image path to its SHA-256 hash. It is a path-to-hash map, **not** `{path, hash}` registry references: the Stage A snapshot loader treats those as text. Claude's Media inventory/build writes the map. Validate that every declared card image is inventoried, has the same content hash, an allowed MIME and acceptable size. Requests incorporate the declared hash so the service worker can cache changed same-path images separately for offline use.

The B app and Kit read both v1 and v2. For v1, derive associations in memory from the existing product-book and book-experience rows; write nothing back. Keep the currently bundled and precached three card images as v1 fallbacks through the app/Media release gap; remove only in a later release. Migration must not remove working app assets before the v2 Media release.

Use normal mount resolution for logical image paths, including `file://`. No Home load of `files.json` or book manifests: use root-hashed registries and the image hash map. Book manifests and configuration are read on opening the relevant book/experience. Keep the last valid product configuration separately available offline even if a newer cached catalog contains invalid product configuration. A product-config error must not prevent unrelated changed books being staged.

## 3. Shared availability, selection and plans

Implement **one shared Kit resolution function** used by both MyGita and Media Admin; public read functions expose resolved availability and resolved defaults without breaking their existing signatures. It calculates state without mutating files:

- An experience association is available when its product, product-book link and product-book-experience row are all enabled. Hide a book with no available experience and a product with no available book. An enabled product with no available experience produces a validator **warning**, not a blocking error. An absent v2 association is not offered.
- Resolve a product's default to its configured default when available; otherwise choose the first available experience by product book order, then book experience order. Skip unsupported templates unless no other available choice exists. An unsupported enabled experience remains visible with “Update app to use this experience” and an update action; never silently select a different renderer.
- Resolve journey to its configured journey experience when available; otherwise use the resolved default. The configured default/journey must point to an existing association but need not point to an enabled one. Keep configured and resolved values distinct in the API and Admin.
- Enabling/disabling changes **only the row the editor chose**. Do not auto-enable/disable a product or product-book link and do not rewrite default/journey fields. When availability returns, prior configured settings apply again; explicitly disabled rows remain disabled. This replaces the earlier draft's automatic writes. Preview only actual changes, using staged snapshots, preconditions, complete resulting file texts, inventory/catalog effects and publish order. No partial activation on conflict or interruption.
- If a user is already in an experience when a change is detected, allow that session to continue; apply the newer configuration after leaving. Direct links to an unavailable association show “This experience is currently unavailable” and a route Home. Changes in one product do not alter another product's association.

Home remembers the last valid selected product per profile; otherwise choose the first visible product in Media order. On a product change, select the last-used available book in that product, otherwise the resolved default's book, otherwise the first available book by product order. Show product pills horizontally. If there is one available book, show its name selected; for multiple books, show book pills. Show only the selected book's experiences. After an experience opens from Home, Contents or a link, save product, book and experience; save the book per profile and product so Home restores that choice.

In a verse experience, the existing chapter button and **C** shortcut open Contents. Replace the separate collection trigger, collections button, collection dialog and **B** shortcut; their book selection moves to Contents. Show Product, Book and Experience as a wrapping row of pills without visible labels; keep their labels available to screen readers. Multiple choices show a dropdown indicator; a sole choice is a non-interactive pill without an indicator. Keep the visible View label and omit View entirely if the experience has no navigation views. Names and view labels come from Media; examples in mock-ups are not test assertions.

Changing product, book or experience changes only the panel's pending choice: never move the player, URL or saved state. Preselect the book using the Home rule above; then preselect the last-used available experience for that product/book, otherwise the resolved default if in that book, otherwise the first supported available experience by book order. Show View only while the pending product/book/experience is the currently open tuple; otherwise do not load the pending experience’s view files. On Open, use its saved view, otherwise its first enabled view. Until the pending tuple matches the open experience, replace the contents list with one action, e.g. “Open Gita Yoga · continue at 2.47” or “Open Gita Yoga · start at the first verse”. No other book's contents are loaded merely to show this action. An unsupported experience shows “Update app to use this experience” and offers Update, not Open. Closing Contents discards the pending selection. A view change for the currently open tuple applies immediately under existing MA-31 rules. View names and definitions are loaded from that open book’s experience folder.

On Open, stop current audio before loading the destination; navigate only on successful open. On failure or unavailable offline content, explain the problem and keep the current verse open. Restore its last position for that tuple, or use its first verse if none; never transfer a SID between books automatically. Save selection only after success. Mobile uses a full-height panel. Focus enters and remains in the panel; Escape closes it; focus returns to the opener. Announce changes to the Open action to screen readers. Home pills expose their selected state and work by keyboard.

## 4. Text, card images and accessibility

All Home names and card text use **app/interface language**, then English, then blank; a missing name finally falls back to the stable ID. This replaces today's product-pill use of content language. Language IDs come from Media's language registry; do not hardcode `sa`, `kn` or `en` as the complete set. Extend existing localized registry files and `planLocalizedMetadataMutation` to all localized Home fields. A blank English name is rejected by both Kit plan and validator, even though the A Kit currently accepts it. Validate text as text, never HTML. Preserve current ordered feature semantics. Existing Media already has card text including Purusha Sukta descriptions; verify migration rather than overwrite it.

Experience card images are shared across languages and decorative: the card name supplies its accessible label; no image-alt field. Supported types are WebP, PNG and JPEG, with a **250 KB maximum** through a new Kit semantic size policy (proposed use `experience-card`). Validate actual bytes and MIME through the shared Kit, including before staging and at publication. Gita Chant shares the current Gita Yoga image; Sukta Chant has no image and uses generic artwork. Claude prepares/organizes the Media images. An absent or unavailable image uses app-owned generic fallback artwork without blocking text.

## 5. Media-only products and player capabilities

A product, book and experience with entirely new IDs must work from Media plus generic app defaults, without adding `products/<id>/data/distribution.json` or changing app code. Resolve languages, panels and text alignment from Media, with generic template defaults; derive card style from template and use generic app messages. Replace product-specific loading and validation wording (`loading.title`, `data.title`, `profile.contentLanguage`, `validation.contentLanguage`) with generic wording. Replace `gita-sara` ID checks in `collection-data.js` (`supportsTextFirst`) and `player-core.js` (`gitaSaraView`) with reusable template capabilities. Creation/deletion of products, books or experiences, template changes, bindings and content languages are **not editable in B's Admin**, even though a new valid Media product must be consumable by the app.

## 6. Links, history and Continue

New links identify product, book and experience, optionally SID/view; validate the full tuple. An older link's `collection` value that matches a book ID identifies the book. For an old link without a product, choose the last selected eligible product, otherwise the first eligible product in Media order; if none, show unavailable. An old Sukta link without a book opens Home with Suktas selected and asks the reader to choose a book, then opens the linked verse there or reports it unavailable. Never infer the book, even from the SID or a single apparent SID match. Explicit product links never silently switch product. Preserve MA-31 view semantics and role values: ordered unique-SID subset, saved/default view, SID-preserving manual switch, and first eligible view for a linked SID outside the current view.

Keep `PROFILE_DB_VERSION` at **4** and preserve existing profiles, preferences, resume and history. New element IDs, links, Continue positions and history references identify product, book and experience together. Both Sukta books use the `sukta-chant` experience ID. This amendment supersedes the earlier history migration, per-record Sukta assignment, migration/rollback ledgers and history-resolution screen.

**One history list, no migration.** Read legacy `diksoochiEngagement` rows and new book-aware rows through a common display model; never rewrite, copy, merge or assign the old history to a book. Display both formats in the same Your journey list, with missing product or book shown as “Not recorded” (localized). Do not infer or backfill a book from a SID, even if it occurs in only one known book. Show the recorded verse ID, experience, count and date where present; missing values use the same neutral placeholder. Show legacy records without a recorded product alongside the selected product’s new records rather than hiding them or claiming they belong to that product. Product/book totals count only records with the relevant recorded identity; unassigned old records do not contribute to those totals. Preserve the existing count normalization. Old and new rows stay separate; do not merge by SID or claim that they represent the same activity.

When opening an old history record, use its existing experience and verse; if the book is not known, ask the reader to choose before navigating. Opening the record does not change or assign its historical data. If the selected book does not contain the verse or any later destination load fails, show an unavailable message and retain the reader’s product, book, experience, verse, language and URL. In file mode retain the full pending destination while asking for Media, without recording Home as the last view. No history-resolution screen, per-record migration prompt, history migration ledger, periodic migration or rollback history reconciliation is required.

**Continue is separate from history.** Continue retains the last experience and verse and can read the old resume format without migrating history. Preserve Stage A's existing resume lookup order: `products[product].experiences[experience]`, then `experiences[experience]`, then the root SID when `view === 'experience'`. A Gita position whose book is unambiguous opens directly; an old Sukta position without a book asks for a book before opening and does not infer it from a SID. A known new position carries product, book, experience and SID. If an experience is unavailable, use the previously agreed selected-product resolved default. The Continue card remains global across products, while product-specific journey totals follow the selected product. Profiles and existing panel-language, navigation-view and other preferences are retained.

Keep old and new history references distinct so Stage A cannot count new-format rows through its legacy `pid` index. On B → A rollback, A sees the old records and its own later activity; B's new records are not merged into A. When B returns it reads both formats again, so A's later activity is visible as legacy data without a migration pass. Profile deletion must not leave B-only history or settings associated with a deleted profile; design and test cleanup without changing unrelated profiles. Exact storage keys, read paths, Continue precedence when both A and B have positions, and safe cleanup after deletion by A remain review items for Claude; do not infer an unapproved precedence rule.

### Claude review: detailed history, Continue and rollback rules (2026-12-31)

- Home shows the history Details control whenever any meaningful old or new row exists, even if the product totals are zero. Each stored row has its own stable storage-key identity in cards and table; never combine rows by SID. Order by latest activity first, missing dates last, then SID. Unknown experience IDs remain visible and show an unavailable message on opening. On expansion show Sanskrit and meaning in the preferred content language, falling back to English. New rows use their recorded book. Old Gita rows use the fixed legacy mapping only to display text while their product and book remain “Not recorded” and their totals and stored rows remain untouched. Old Sukta and unknown-experience rows show no verse text because their book is unknown. If the meaning is missing, retain the Sanskrit. Use an accessible icon to open the verse. Totals count distinct (book, SID) pairs from new assigned activity only.
- Store new positions inside the existing `resumePoints` row as `s25b: {last, lastView, positions, selected}`; `last` contains product, book, experience, sid, language and savedAt. `lastView` has value and savedAt; positions are keyed product/book/experience and selected choices by product/book. B never changes A’s root fields or `products` and `experiences` maps. A saves preserve `s25b`; A removes the whole resume row with the profile.
- Compare A’s `lastExperience` (or root when view is experience) with `s25b.last` by valid savedAt; a missing or invalid timestamp is older than a valid timestamp, and B wins ties. B timestamps are at least one millisecond later than A’s savedAt. Compare last views similarly. Gita per-experience positions compare A and B; per-book Sukta positions use B only. A legacy Sukta position is offered on Continue and asks for a book when activated. Reopening after a verse remains supported; if its book is unknown, open Home and defer the question until Continue.
- Resolve the product/book for opening an old record or Continue using the fixed Stage A experience mapping only: the four Gita experiences map to the Bhagavad Gita product/book, and sukta-chant maps to Sukta with book unknown. This mapping never attributes old history in the list or totals. Use saved valid configuration offline; if content, book or experience is unavailable, stay put and explain without saving a position.
- New engagement keys are `s25b:eng:<P(pid)>:<E(product)>:<E(book)>:<E(experience)>:<E(sid)>`; rows include `profileCreatedAt` and no `pid`. Read by profile key prefix. Every B history/resume write checks the profile and its creation timestamp in the same transaction. B deletion removes its engagement key range as well as A’s data. After Home is usable, remove B engagement rows whose profile is absent or whose nonempty creation timestamp differs from the profile’s; never show such rows. If either timestamp is absent retain the row. Cleanup is idempotent and transactional.
- Tests cover old/new/empty history, matching SIDs across books and experiences, offline and unavailable content, every legacy resume source, timestamp ties and wrong clocks, B → A → B, concurrent tabs, delete and reattach with the same profile ID, and preservation of another profile.

## 7. Offline, refresh and performance

On first-ever offline opening without valid saved Media config, show the app shell and “Connect to the internet to load MyGita content.” No bundled bootstrap catalog is required. Later offline openings use the last valid saved product configuration and actually cached content; missing images use generic fallback and missing content needs a connection. Expanded offline-readiness indicators remain Stage C.

Check Media on **every app open or reopen**, including Home-only use; remove the current 24-hour throttle and the early return that waits for an experience to load. No periodic polling while the app remains open. If refresh or new configuration validation fails, retain and use the last valid product configuration, including offline after a newer invalid catalog was cached; record a diagnostic without overwriting valid state.

Performance target: Home interactive within **2 seconds median across 20 warm openings of the installed PWA on one mid-range Android phone**. The user will name the phone. First measure today's app on the same phone and record device, OS, app version, network and cache conditions. Report the 95th percentile and slowest run as well as separate cold and slow-network results. Do not present simulated/browser-only checks as the installed-device result.

## 8. Kit API, Admin scope and validation

Keep existing signatures for `listMediaProducts`, `listMediaBooks`, `listMediaExperiences`, `readMediaExperience` and `validateProductConfiguration`; extend results with resolved availability/default as appropriate. Add the shared resolver above. Extend `planLocalizedMetadataMutation` to all localized Home fields. Add pure plans:

- `planProductMutation`: enabled, order, configured default and journey.
- `planProductBookMutation`: enabled and order.
- `planProductBookExperienceMutation`: enabled only.
- `planBookExperienceMutation`: shared book-level experience order and card image.

Plans use the current staged-snapshot, original precondition, complete writes and `publishOrder` model. Admin performs I/O and shows resulting edits and warnings. Experience order is per book and shared across products. Creating/deleting entities, editing templates/bindings and content languages remain out of scope for B Admin. Validate duplicate keys, references, schemas, hashes, image types/sizes, names and invalid default targets; missing associations and enabled empty products are warnings, not automatic writes.

## 9. Home and Contents mock-ups — for review, not final styling

Product pills are horizontal. Book pills appear for products with multiple available books; a sole available book is already selected and shown as text. Experience cards belong to the selected product/book. Text uses app language.

**Home — one book (desktop; structure follows the live Home)**
```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ MyGita                                                        Profile   ☰   │
│ Your journey                                                                 │
│ [ Continue card ]                         [ Journey card ]                   │
│                                                                              │
│ Choose an experience                                                         │
│ [ Gitaverse ● ]  [ Suktas ]                                                  │
│ Bhagavad Gita                                                                │
│ ┌───────────────────┐  ┌───────────────────┐  ┌──────────────────────────┐  │
│ │ experience image  │  │ experience image  │  │ generic artwork          │  │
│ │ Kicker            │  │ Kicker            │  │ Kicker                   │  │
│ │ Gita Yoga         │  │ Gita Chant        │  │ New experience           │  │
│ │ Note            + │  │ Note            + │  │ Update app to use …      │  │
│ └───────────────────┘  └───────────────────┘  └──────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────┘
```
Cards retain the live image, kicker, name, note and `+`. Selecting a card opens its detail panel, which contains description, features and Continue; descriptions and Open buttons are not placed on the card itself. Unsupported cards offer Update rather than opening the experience. Product and view labels shown here are examples from Media, not literal test expectations.

**Home — multiple books (mobile)**
```text
┌───────────────────────────────────┐
│ MyGita                   Profile  │
│ Your journey                      │
│ [ Continue ]    [ Journey ]       │
│ Choose an experience              │
│ [ Gitaverse ] [ Suktas ● ]        │
│ [ Ganesha Atharva ● ][ Purusha ▸]│
│ ┌───────────────────────────────┐ │
│ │ Image / generic artwork       │ │
│ │ Kicker                        │ │
│ │ Sukta Chant                   │ │
│ │ Note                        + │ │
│ └───────────────────────────────┘ │
└───────────────────────────────────┘
```
Book pills form a horizontal scrollable row on narrow screens. A sole book is selected and shown by name; no separate pill is required.

**Contents — current experience and view**
```text
┌──────────────────────────────────────┐
│ Contents                          ✕  │
│ [ Gitaverse ▾ ]  [ Bhagavad Gita ]  │
│ [ Gita Sara ▾ ]                     │
│ View        [ By chapter          ▾ ]│
│                                      │
│ 1 — Arjuna Vishada Yoga              │
│ 2 — Sankhya Yoga                     │
└──────────────────────────────────────┘
```
A single Product, Book or Experience choice is a non-interactive pill without a dropdown indicator; omit View if no views exist or the pending tuple differs from the open experience. For a different pending tuple, replace the list with e.g. `[ Open Gita Yoga · continue at 2.47 ]`. Changing only the current experience's view applies immediately; labels are loaded from Media. The panel has visible labels, trapped focus, Escape-to-close and focus restoration.

**First opening offline, no saved configuration**
```text
┌─────────────────────────────┐
│ MyGita                      │
│                             │
│ Connect to the internet to  │
│ load MyGita content.        │
│                             │
│ [ Try again ]               │
└─────────────────────────────┘
```

**Your journey — one list for old and new history**
```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Your journey                                                             │
│ Product      Book               Experience     Verse     Chants   Last   │
│ Gitaverse    Bhagavad Gita      Gita Yoga      2.47          3    …      │
│ Not recorded Not recorded       Sukta Chant    1.3           4    …      │
└──────────────────────────────────────────────────────────────────────────┘
```
The old row remains in the same list, with unknown fields explicitly shown as “Not recorded”; it is not attributed to a product/book total. A book choice is requested only if needed to open it, not to migrate it. Continue remains separate from the history list.

## 10. Verification and release order

1. The user approved this contract with six clarifications; Claude has no blocking objections. User names the Android benchmark phone. The implementation plan remains subject to Claude review and user approval; no code until implementation is authorized.
2. Codex implements app/Kit locally with v1 Media and an isolated v2 test folder; automated coverage includes version parsing, shared resolution, warning/blocking rules, plans, image hash freshness, name validation and unknown-ID product.
3. Claude prepares v2 Media and Admin edits locally; ordinary v1 content publication may continue. No Stage B push yet.
4. Joint tests: B app + v1 and v2 Media; deployed A app + v2 Media, including schema_version 2, unknown inventory contract and registry columns; HTTP, `file://`, offline/service-worker and installed behavior. Test B → A → B with old and new history remaining distinct, no migrated copies or double counting, profiles intact, and Continue positions readable without guessing a book. Review and test the chosen Continue precedence. Cover multiple profiles, shared experience across products, independent availability, defaults/journey, old links, legacy records with missing identity and MA-31 views. Keep A/B data safe on rollback. Measure against the user-named phone. Verify Media/Admin tests and plan previews; freeze the Kit only after checks.
5. With user authorization, release B app first and verify deployment and installed PWA; then Claude publishes v2 Media. Raise the explicit minimum only if compatibility tests require it. Earlier scratch tests showed A experiences still opening with an unknown key/contract or extra column but product config diagnostics; A Kit `openMedia` rejects the unknown contract and the extra column is blocking. Schema v2 itself and installed/offline/file behavior remain unverified. Do not treat scratch evidence as a full compatibility pass.

## 11. Review checkpoint

Claude reviewed the simplified history and Continue amendment on 2026-12-31; the user authorized the contract update and Step 4 implementation. Step 4 is locally implemented, including mixed history, legacy Continue, B → A → B storage behavior, and offline and disconnected file-mode checks. The full local regression passed against clean Media `ab497878c10aff9a7ac33b2e08972d57193fc291`; the revised rollback assertion was also rerun separately. Claude’s Step 3 v2 Media/Admin work remains local. Stage B Step 5, joint v1/v2 verification, the Samsung S24 baseline, Kit freeze and release remain pending. No Stage B push or release has been authorized.

Claude’s 2026-12-31 Step 4 review found file-mode pending destinations and failed-load reader preservation defects. W-0042 fixes both locally, adds Sanskrit and preferred-language meaning (English fallback) and an accessible open icon, restores keyboard coverage, and preserves the book in Continue URLs. Full regression passes; Claude re-review remains pending. Product/book display-name localization remains Stage 5.

Claude’s second Step 4 review found core-first, competing-request and loading-state regressions. W-0043 addresses these locally and adds file-mode Continue-card details; full regression passes against clean Media `df984e3`. Claude re-review and Samsung S24 timing remain pending. The public Kit version is unchanged but the generated shared Kit bundle hash changed; Media/Admin rechecks are required before freeze.

Claude’s core-first review found that opening a menu or Your journey incorrectly canceled pending audio. W-0044 fixes the post-core hydration guard in the app and verifies Go to, Your journey and Home against Media v1 `ab49787`; full regression passes. Claude re-review is pending. Kit source/version/bundles are unchanged by W-0044.
