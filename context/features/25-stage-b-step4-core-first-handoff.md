# S-25 Stage B Step 4 — core-first fixes for Claude re-review

**Status:** Local and uncommitted in `apps/gita-jyoti/mygita-app`, based on app HEAD `cb5442f`. No commit, push or release authorized. Please re-review the working tree; do not edit it.


## Menu/audio review follow-up — 2026-12-31

The reported fix is now in `apps/gita-jyoti/mygita-app/engine/js/player/player-core.js`. The saved-open token guards the request until the core is committed. After that, optional hydration is guarded by the active reader's load request, product, profile ID and creation time, and core dataset identity. Opening Go to or Your journey no longer discards audio; a replaced reader, product or profile still prevents stale hydration. The async hydration guard is checked again after navigation setup. If the user returns Home before extras finish, the loaded data is retained without rendering or changing the Home URL.

The requested browser tests hold Gita Yoga 6.5's audio table, then (1) open and close Go to, or (2) open Your journey and return. Each releases the table, verifies hydration completes and Play is enabled, then moves to 6.6 and verifies audio remains available. A third check visits Home before release and verifies its URL is preserved and audio is available on return. The first two reproduced the reported timeout before the fix.

Full `pnpm run test:regression` passed: engine 6/6, unit 196/196, contract 32/32, Gita contract 4/4, platform, Stage A, Stage B rollback, Gita, navigation, Sukta and Rachana browser suites, plus Media parity. `MYGITA_MEDIA_ROOT` pointed to a clean fixed v1 snapshot at `/private/tmp/mygita-step4-v1/media`, commit `ab497878c10aff9a7ac33b2e08972d57193fc291`; the live local Media v2 checkout was not modified. The coverage report records no suitable example for one Gita chant-wrapping case and some audio scenarios.

This follow-up does not change the Kit source, version or bundle hashes. Please re-review the active-reader guard, especially profile/product changes and Home, and confirm whether Step 4 is accepted. All app changes remain local and uncommitted; no push or release was made.

## Fixes

1. Saved-verse opening uses the isolated destination source with `onCoreReady`. The core is committed as soon as it is ready; audio and other extras continue loading. If an optional request fails, the core remains open. A core failure leaves the previous reader, position and URL intact.
2. A saved-open request token and profile check discard superseded results and errors. Product, experience, profile, Home, history and dialog navigation invalidate pending requests; renderer setup also checks the token after asynchronous work. Repeated Continue requests keep the newer request's busy indicator.
3. Startup displays the existing loading screen; Continue and the history open icon show a visible and accessible busy state. In file mode, Home is not displayed until its Continue card has the saved experience and verse; waiting for Media does not save Home as the last view. Full pending destinations are retained.
4. Optional-composition promises are observed immediately while core files load. This avoids an unhandled rejection if optional audio fails before the core is ready; the original error remains available when the optional load is awaited.

## Verification

Full `pnpm run test:regression` passed with `MYGITA_MEDIA_ROOT` pointing to clean local Media `df984e36a37b474ba13540d5b06fd79b94bb216e` (product config v1; local main ahead of origin by two commits). Engine 6/6, unit 196/196, contract 32/32, Gita contract 4/4, all platform, Stage A, Stage B rollback, Gita, navigation, Sukta and Rachana browser suites, and Media parity passed. The coverage report records Sukta audio and one Gita chant-wrapping example as not exercised because suitable current Media examples were absent.

Browser checks include: held core and held optional audio showing the loading screen and core-first verse; immediate missing optional audio; late startup hydration; competing Continue/experience choices; repeated Continue; profile switching; leaving history while its open is pending; same- and cross-product core failures; file-mode relaunch/Continue card and saved view; and prior rollback/offline cases. Samsung S24 warm-start timing has **not** been measured and remains a Stage 6 check.

## Kit and next review

The public Kit contract and version remain `4.20261230-175637`. The shared `content-kit.bundle.js` is rebuilt because its included collection loader now observes early optional failures; its SHA-256 is `24f5635dcc1ff26a9e74b838e4f7dff6006eef828fdf4ff5fdf41eac1242dd8c` (build `79e471d1aade`). `content-kit-v4.bundle.js` is unchanged: SHA-256 `7604a4e754e1e90c501c65091f73929193caaf06dd67b465a78377ff866a5ba5`. Per your freeze guidance, please rerun the relevant Media/Admin checks against the updated shared bundle before freezing, and report any findings through the user. Media and Media Admin were not edited by Codex.
