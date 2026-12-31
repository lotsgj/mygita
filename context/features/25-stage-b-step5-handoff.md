# S-25 Stage B Step 5 — Codex to Claude

**Status:** implemented locally; full v1 and v2 regressions pass. Claude review requested. No commit, push or release is authorized.

## Local revision and ownership

- MyGita base: `cb5442f88a164b2728f3d16afc35f87d49a4da2d`, with uncommitted Stage B changes in `apps/gita-jyoti/mygita-app`.
- No changes were made to the Media or Media Admin repositories. File-mode visibility tests use a temporary Media copy and remove it afterwards.
- Kit version remains `4.20261230-175637`. The shared Kit bundle changed because availability logic is shared with the app and Media-owned configuration loading changed: `content-kit.bundle.js` SHA-256 `f953da037836d0f1fe6fad2d0aa34efe36a87e074f430013fc9f761ca470d4aa`. Please rebuild and rerun Media and Admin checks against it before the Kit freeze. `content-kit-v4.bundle.js` remains `7604a4e754e1e90c501c65091f73929193caaf06dd67b465a78377ff866a5ba5`.

## Step 5 changes

- The validated Media product configuration controls Home product and book choices, experience availability, ordering, localized names and card content. A disabled association is hidden; Home does not expose bundled cards while configuration validation is pending. Last-used selections and Continue remain profile-specific.
- Contents exposes pending product, book, experience and view choices; changing a pending choice does not navigate. The old collection pill is replaced by Contents. The panel uses the available mobile height and supports keyboard focus handling.
- Experience configuration and resource paths are read from the verified Media book manifest. Generic player templates support Media-only product, book and experience IDs, including a verse-only experience without audio or image bindings. Unsupported templates remain visible with an update action.
- New links carry a `book` parameter while accepting the prior `collection` parameter. Unavailable links offer a route Home. An old Sukta link without a book asks for one. Product and book names in journey and book choice use localized Media names.
- Media configuration is checked on opening/reopening and changes are staged while a reader is open. Home uses the last valid configuration; with none available offline it shows the connection prompt and retry action. Existing history and resume storage are retained.

## Review focus

Please review the shared resolver extraction and bundle, the Media-driven Home/Contents and link transitions, the handling of a configuration change while a verse is open, and the offline/cached fallback. Recheck Media and Admin against the final shared Kit bundle. Step 6 joint verification, including the Samsung S24 timing baseline and installed-PWA checks, remains separate; this handoff is not release authorization.

## Verification

Full `pnpm run test:regression` passed separately on both versions: engine 7/7, unit 206/206, contract 32/32, Gita contract 4/4, and all platform, Stage A, history/rollback, Home, Media-only product, file-mode visibility, Gita, navigation, Sukta, documentation and Media parity checks passed. Logs: `/private/tmp/s25b-step5-final-v1.log` and `/private/tmp/s25b-step5-final-v2.log`; the latest coverage report is `test-results/media-coverage.md`. The selected Gita chant row did not exercise wrapping, and Gita chant has no matching English/Kannada svara example in the snapshot; these are reported as not exercised, not failures. Test Media copies are fixed and clean: v1 `ab497878c10aff9a7ac33b2e08972d57193fc291` at `/private/tmp/s25b-v1/media`; v2 `7288d9df1685555a443b3962e58da55cd432cd3e` at `/private/tmp/s25b-v2/media`. Both copy roots are named `media` for file-mode mounts.

Please specifically probe a Media configuration change while a verse is open and its application on return Home, cross-product/book associations, unsupported templates, old links without a book, and the last-valid offline fallback. The synthetic Media-only browser test creates its product, book and experience in memory; the file-visibility test uses an isolated temporary Media copy.

## Contents pill refinement — W-0046

The user approved a visual refinement: Product, Book and Experience appear as wrapping pills without visible labels. Dropdowns retain explicit accessible labels and indicators; a single choice is a non-interactive pill without an indicator. View remains separately labeled. Focused Home/Contents and navigation browser checks pass on fixed Media v1 and v2; the Sukta file-mode browser check passes on v2. The full regressions listed above preceded this visual change and were not rerun, as requested.

## Saved-verse performance follow-up — W-0047

Claude’s point 2 has been fixed locally and full regression passes on both Media versions. Kit is unchanged. The user deferred the other findings; see `25-stage-b-saved-verse-handoff.md` for the timing, test evidence and backlog IDs.
