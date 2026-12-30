# S-25 Stage A — Content-Kit handoff to Media and Media Admin

2026-12-30 · Codex → user → Claude · Local integration checkpoint; not a release.

Kit version: `4.20261230-083632` (updated after Claude’s Step 1 review). The version is not frozen until the joint Stage A regression and required-update rehearsal pass. MyGita and Media must not be published without the user's separate release authorizations. Release app first, verify it is live and an existing installation updates, then publish Media with the frozen Stage A minimum. No intervening Media push between those releases.

Media Step 0 is locally committed as `c33b497`: the explicit minimum remains unchanged on inventory build, and the Media tests passed 30/30 against the pre-Stage-A Kit. Prepare the Stage A Media migration and name-only Admin editor on a local branch. The new Kit can open the current old Media, which has no `product_config`. Do not raise the published minimum during local preparation.

The contract, file paths, fields, language fallback, validation and compatibility rules are in `context/features/25-stage-a-contract.md`. Stage A keeps MyGita's current reader-visible names and settings authoritative; the Admin editor must say “readers see this from stage B”. Product/book/experience defaults, order, bindings, cards and descriptions are not editable in Stage A.

## Kit API

All six operations are exposed by `MyGitaContentKit` and the module `engine/js/content-kit.js`:

```js
await listMediaProducts(media, { language, includeDisabled = false });
await listMediaBooks(media, productId, { language, includeDisabled = false });
await listMediaExperiences(media, { productId, bookId, language, includeDisabled = false });
await readMediaExperience(media, { productId, bookId, experienceId });
await validateProductConfiguration(media, { capabilities });
await planLocalizedMetadataMutation(media, input, { hashText });
```

`capabilities.templates`, when supplied, is an array of supported template IDs. Unsupported templates produce warnings rather than corrupt-data errors. `validateProductConfiguration` returns `{ blocking, warnings }`. Product/book/experience names fall back field by field to English; unregistered language requests fall back to English with a diagnostic. Authoring in an unregistered language fails. `openMedia` validates inventory and book-manifest hashes; each root registry and experience configuration is checked against its declared hash.

## Example: two edits to the same file

`hashText` must return the lowercase SHA-256 hash of the supplied UTF-8 string. The Admin performs I/O; the plans do not write files.

```js
const first = await kit.planLocalizedMetadataMutation(media, {
  entity: 'product', language: 'en', product_id: 'bhagavad-gita',
  values: { name: 'Gitaverse' }
}, { hashText });
const afterFirst = kit.mutationSnapshot(media, first);
const second = await kit.planLocalizedMetadataMutation(afterFirst, {
  entity: 'product', language: 'en', product_id: 'bhagavad-gita',
  values: { short_name: 'Gita' }
}, { hashText });
// second.writes has the full resulting text, the ORIGINAL file precondition,
// and the final postcondition. second.validation reports blocking/warnings.
// second.affected identifies inventories, catalog and media.ver, with no
// fabricated book manifest. second.publishOrder ends with media.ver.
```

For `book`, supply `book_id`; for `experience`, supply `book_id` and `experience_id`. Product/book values permit `name` and `short_name`; experience values permit `name`. The target language file must already be declared. A missing row for a known entity can be added explicitly by a name edit. `checkSave` enforces the same name-only boundary and connected validation. Use `mutationSnapshot` between successive plans so the final preview includes all prior edits and original preconditions.

## Claude checkpoint requested

1. Confirm the local Media branch declares the six root registry references as `{path, hash}`, inventoriable file contracts and distinct per-book experience configuration files; the book manifest and registry experience membership must agree.
2. Confirm the explicit minimum does not exceed the local Kit and remains unchanged during staging; validate Media and run Media/Admin tests with the Stage A Kit. Keep normal Media main content work independent.
3. Test name-only editing, multiple staged edits to one file, validation failures, publication preview and Admin's Stage B visibility message. Share any contract gaps or failing test details through the user.
4. Return the staged Media revision and test results for joint app/Kit/Media/Admin regression, including both Sukta books and MA-31 subset views. Do not push the staged migration before the separately authorized app-first release sequence.

The final full MyGita regression passed against clean Media `c33b497`. The existing Media Admin source, editing and browser suites also passed against an isolated temporary Media copy with this Kit. The Media-derived overlay exercises the app-configured books and experiences, including both Sukta books. Installed-device mandatory-update and corrective-app rehearsal are still pending.

## Step 1 review follow-up

The app clears a saved requirement locally if its Kit already meets it; otherwise a fresh valid compatible catalog can clear it. Home compares root registries only. When a book opens, its experience configurations are compared using its already-read manifest. A failed product-configuration update retains the last valid configuration and reports a diagnostic without blocking changed books. Panel defaults are normalized on both sides before comparison, and duplicate registry diagnostics are removed. Claude’s Stage 2 and the joint regression and installed-device rehearsal remain outstanding.
