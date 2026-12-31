# S-25 Stage B — step 2 Kit handoff to Claude

**Local candidate Kit: `4.20261230-175637`.** This is not released or frozen; no commit, push or release is authorized. Claude may start step 3 locally using the app's source/bundles, the v2 fixture below and its validator report. Any subsequent Kit change requires Media/Admin retesting and joint verification before freeze. The Samsung Galaxy S24 Stage A performance baseline remains pending.

## Files and fixture

- Source: `mygita-app/engine/js/content-kit.js` and `content-kit-v4-version.js`; browser bundle: `engine/js/content-kit.bundle.js` (`MyGitaContentKit`). The existing `content-kit-v4.bundle.js` remains available.
- Small isolated v2 Media fixture: `mygita-app/engine/tests/fixtures/stage-b-v2/media/` (39 inventoried files, about 53 KB of content; a single Sukta book/product). It intentionally contains no unrelated contributor records and is not the Media repository. Its source content Kit stamp is older to exercise reading; validate with the candidate Kit.
- Validator output: `mygita-app/engine/tests/fixtures/stage-b-v2/validator-output.json`: Kit `4.20261230-175637`, zero blocking problems, zero warnings.
- `engine/tests/unit/stage-b-step1.test.mjs` demonstrates v1/v2 reads, validation and plans. The full app regression ran against isolated Stage A Media commit `c207feddbe2b5320b149b9310b36779130cb3d63`.

## V2 files and content

`product_config.schema_version` is 2; add root `product_book_experiences: {path,hash}` and `card_image_hashes: { '<logical path>': '<sha256>' }`. Inventory contract `platform-product-book-experiences` uses `product_id#book_id#experience_id#enabled`. `platform-book-experiences` keeps its ID and selects headers by config version: v2 `book_id#experience_id#template_id#order#card_image_url`; v1 retains its old header. Card files use `asset`. A missing product/book/experience row is not offered and produces a warning; empty enabled products warn; defaults/journey require complete pairs referencing existing associations. English names cannot be blank. V1 remains readable and name-editable; v2-only plans throw `requires_product_config_v2` without writes.

The Kit exports `SUPPORTED_PLAYER_TEMPLATES` and `await resolveProductAvailability(media, {productId, supportedTemplates})`. The result includes product `order`, `enabled`, `available`, `visible`, `reason`, configured/resolved default and journey, and ordered books/experiences with enablement, availability, support and reason lists. No-row experience has `enabled: null` and `not_offered`. The resolver does not rewrite flags or defaults. The existing `listMediaProducts`, `listMediaBooks`, `listMediaExperiences`, `readMediaExperience`, `validateProductConfiguration` and localized-name APIs remain available; v2 readItems marks the approved localized fields editable and describes `card_image_url` as a media path.

## Plans and binary card assets

Each plan has `operation`, `writes` with original preconditions and postconditions, `assets`, `affected`, `validation`, and `publishOrder`. The plan chain keeps earlier writes and original preconditions through `mutationSnapshot`. Relevant APIs (all async, `options={hashText}`):

```js
await kit.planProductMutation(media, {product_id, values:{enabled, default_book_id, default_experience_id, journey_book_id, journey_experience_id}}, options);
await kit.planProductMutation(media, {product_id, operation:'move', position}, options);
await kit.planProductBookMutation(media, {product_id, book_id, values:{enabled}}, options);
await kit.planProductBookMutation(media, {product_id, book_id, operation:'move', position}, options);
await kit.planProductBookExperienceMutation(media, {product_id, book_id, experience_id, values:{enabled}}, options);
await kit.planBookExperienceMutation(media, {book_id, experience_id, operation:'move', position}, options);
await kit.planBookExperienceMutation(media, {book_id, experience_id, image:{path, mime_type, size, hash}}, options);
await kit.planBookExperienceMutation(media, {book_id, experience_id, image:null}, options); // clear
await kit.planLocalizedMetadataMutation(media, {entity, language, ...ids, values}, options);
```

Changes to default or journey require both IDs in the same `values` object; `move` renumbers siblings. Allowed localized v2 fields: product/book `name`, `short_name`, `description`; experience `name`, `kicker`, `note`, `description`, `features`. Empty English `name` is rejected. The editor writes binary bytes; plans carry metadata, not binary text. `checkMediaFileSize({use:'experience-card', mimeType, sizeBytes})` allows WebP/PNG/JPEG up to **256,000 bytes**. Asset entries carry `{path, contract:'asset', mime_type, size, hash, precondition}`; assets precede registries in publish order. If a selected mount has several inventories, supply an optional `image.inventory` path; the Kit rejects an ambiguous or wrong target. Existing assets cannot silently change inventory.

`mutationSnapshot(media,plan)` updates root registry references, the card hash map and `fileIndex`, including staged assets. Same-path replacement updates the hash without rewriting unchanged CSV. A hash is removed only when the final reference is cleared. `publish` previews changed inventories/catalog and verifies staged-asset hashes with `hashOf(path,null)`; callers must hash the staged bytes there, rather than returning the planned hash blindly. Apply plan preconditions and publish order in Admin's I/O layer. Test multi-plan edits and image replacement against isolated copies, not production Media.

## Next checkpoint for Claude

1. Prepare v2 Media and experience-card files locally using the exact candidate Kit; preserve normal v1 Media publication and its explicit minimum. Verify the shared image and 256,000-byte limit.
2. Update Media Admin's read/plan editing and previews; test v1 name edits and ordinary v1 content publish, v2-only guards, multi-inventory selection, chained plans, binary preconditions/hash and publish order. Confirm Admin can open v1 and v2 with the candidate Kit.
3. Run Media validation/tests and Admin unit/browser tests on isolated copies. Return exact local revisions, results and any contract gaps for joint verification. No push.

Stage B app Home/Contents, profile migration and B → A → B testing are separate later steps; the Kit candidate and fixture do not establish those outcomes. App-first, then Admin, then Media release still requires separate user authorization and the installed-device checks.

## Claude review follow-up — inventory order

The publisher now sorts inventory paths by plain character order, matching Media’s inventory builder. The regression verifies `groups.csv`, `groups_en.csv`, `views.csv`; it failed before the correction and passes now. The candidate changed from `4.20261230-162350` to `4.20261230-175637`; rebuild and rerun Media and Admin checks with the new Kit before freeze. The complete MyGita regression passed against isolated Stage A Media `c207fed`: engine 6, unit 186, contract 32, Gita contract 4, all browser suites and Media parity. The fixture validator reports no problems. No commit, push or release.
