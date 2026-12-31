# S-25 Stage B — saved-verse startup review handoff

**Status:** W-0047 implemented locally; Claude review requested. No commit, push or release. MyGita is based on `cb5442f88a164b2728f3d16afc35f87d49a4da2d` with the existing uncommitted Stage B work.

## Fix

A saved, hash-validated product configuration is restored for a remote Media source before any network request. The saved verse can open from that configuration while the current catalog is checked in the background; a newer configuration is staged for application after leaving the reader. Local folder selections do not restore a same-name remote cache. If no valid saved configuration exists, product registry files are fetched and checked in parallel. Invalid snapshots are ignored, and the existing required-update handling remains in force.

The browser regression holds the catalog request open and verifies that the saved verse appears before it is released. Unit checks verify concurrent registry requests, cache validation and local-folder isolation.

## Verification

Full `pnpm run test:regression` passed against each clean fixed snapshot: Media v1 `ab497878c10aff9a7ac33b2e08972d57193fc291` and v2 `7288d9df1685555a443b3962e58da55cd432cd3e`. Each run: engine 7/7, unit 210/210, contract 32/32, Gita contract 4/4, all browser suites and Media parity. Logs: `/private/tmp/s25b-w0047-v1.log`, `/private/tmp/s25b-w0047-v2.log`; latest coverage: `test-results/media-coverage.md`. The selected Gita chant row did not exercise wrapping, and Gita chant has no matching English/Kannada svara example in these snapshots.

Controlled desktop Chrome test, service worker blocked and 300 ms delay per Media request, three warm-cache openings of Gita Yoga 6.5: v1 2045/2051/2036 ms (median 2045 ms); v2 2035/2064/2067 ms (median 2064 ms). This is a simulation, not the Samsung S24 installed-PWA benchmark. Script: `/private/tmp/s25b-w0047-timing.cjs`.

Kit was not changed. Version `4.20261230-175637`; shared bundle SHA-256 `f953da037836d0f1fe6fad2d0aa34efe36a87e074f430013fc9f761ca470d4aa`; v4 bundle `7604a4e754e1e90c501c65091f73929193caaf06dd67b465a78377ff866a5ba5`. No Media/Admin rerun is needed for W-0047.

## Backlog agreed by the user

`S25-12` is first: cancel a pending Contents Open when the panel closes or the user navigates, with a busy state and test. `S25-13` records the stale hidden experience after a verse change; `S25-14` hidden experience names in history; `S25-15` mixed-language Contents; `S25-16` unsupported-template direct-link update action and an empty Home message. Each needs its own test when taken up.

Please review the cache restoration, background staging and saved-verse behavior. Step 6 joint verification, including the installed-PWA checks and Samsung S24 timing, remains separate.

**Follow-up:** W-0048 addresses the Media-refresh regression and S25-13; see `25-stage-b-media-refresh-handoff.md`. S25-12 and S25-14–16 remain backlog.
