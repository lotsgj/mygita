# Now — 2026-11-17 · Codex

## Active
| Work | Agent | S | Scope | Claimed paths | State |
| --- | --- | --- | --- | --- | --- |
| W-0025 | Codex | S-24 | Gitajyoti-verified profile attachment and local profile projection | engine/js/profile-*, engine/js/player/, engine/player.html, tests, docs/design, context | checkpointed; browser/API acceptance remains |
| W-0026 | Codex | S-24 | Browser regression reliability for Profile ID attachment | engine/tests/browser/platform.cjs, workflow, context | done; full browser, unit and contract regression passes |
| W-0030 | Codex | S-23 | Contributor credits, Kit diagnostics, deck rendition and resolver indexes | engine/js/content-kit*.js, tests, docs/design, context | done; Media/Admin restamp and migration handed to Claude |
| W-0031 | Codex | S-23 | MA-25 book chapter registry and player integration | engine/js/content-kit*, engine/js/player/, engine/js/media-contract.js, tests, docs/design, context | migrated Media regression complete locally; awaiting user authorization for coordinated release |
| W-0032 | Codex | S-23 | MA-27 field descriptions and required flags | engine/js/content-kit*, engine/tests/, docs/design/, context | Kit 4.20261205-125814 released; CI and deployment passed |
| W-0033 | Codex | S-23 | MA-28 blank item coverage | engine/js/content-kit*, engine/tests/, docs/design/, context | implemented; full local regression passed |
| W-0035 | Codex | fix | MA-30 source reference caption | engine/js/player/, engine/css/, engine/tests/, products/gita/tests/, context | implemented; local Gita/Sukta browser, unit and contract checks pass; commit and release pending |
| W-0036 | Codex | S-23 | MA-31 navigation views | engine/js/content-kit*, engine/js/player/, engine/js/media-experience-adapter.js, engine/tests/, products/gita/tests/, docs/design/, context | local implementation and staged navigation checks pass; exact release and CI verification pending; Media publication blocked until compatible app release |

## Needs user
- —

## Handoffs (last 5)
- 2026-12-24 Codex → user/Claude: MA-31 Kit `4.20261224-114818` declares navigation view contracts and plans in Rachana. Prepare Media/Admin locally; do not publish Media until the matching app deploy is verified, because inventory generation raises the minimum Kit version.
- 2026-12-05 Codex → user/Claude: MA-28 addition, Kit `4.20261205-145320`, exposes `checkMediaFileSize({ use, mimeType, sizeBytes })` and `describe().mediaFileSizeLimits`. Admin must apply `acharya-portrait` before staging; Media validator must determine uses from semantic references and check actual bytes, including portrait references. Do not classify only by folder. Both integrations and over-limit validator test remain with Claude.
- 2026-12-05 Codex → user/Claude: MA-28 Kit `4.20261205-144519` adds `blank` and `blank_keys` per coverage variant. Blank expected rows still count as present; `blank: null` means no rule is declared. See S-23 and the Kit design for contract details.
- 2026-12-05 Codex → user/Claude: MA-27 Kit `4.20261205-125814` exposes `readItems` field labels and required flags. `media-path` alone does not guarantee a binary asset; `planItemMutation` changes references but does not replace asset bytes. See S-23 Open and Rachana for the complete contract and publication caveats.
- 2026-12-05 Codex → user/Claude: MA-25 Kit `4.20261205-120000` declares `book-chapters` and `book-chapter-names`. Add `chapters: { structural: <path>, localized: { <language>: <path> } }` to each book manifest, inventory paths with those contracts, migrate masters, rebuild and validate locally; set Media minimum Kit for release. Do not push before joint verification.
- 2026-11-21 Codex → user/Claude: Content-Kit `4.20261121-120000` adds ordered multi-contributor `voice`, complete runtime audio credits, non-fatal portrait diagnostics, deck `json` rendition support, and cached resolver/configuration paths. Please migrate Media voice values to ordered contributor IDs, remove temporary pair IDs when the registry permits, rebuild inventory, validate, publish, then re-run Media Admin review.
- 2026-11-19 Codex → user/Claude: W-0027 makes `portrait_url` an optional logical-path field in the contributor contract. Claude may add published Acharya WebP/PNG assets and corresponding `acharya` contributor rows, then rebuild the Media inventory and publish.
- 2026-11-20 Codex → user/Claude: W-0028 consumes optional `analytics_pid` on profile GET/verify responses. API should add it additively to those profile objects; MyGita continues safely without it and never emits canonical PIDs to analytics.
- 2026-11-20 Codex → user/Website: W-0029 adds `pnpm run dev -- --website-url <website-origin>` for local registration testing. The Website's registration return URL remains `?pid=<profile-id>`; MyGita's API selection is unaffected.
- 2026-11-14 Codex → user/Claude: W-0024 records the final `apps/gita-jyoti/` sibling layout and ownership boundary. Codex owns MyGita and Website (separate conversation); Claude owns Media and Media Admin; cross-repository work goes through the user.
- 2026-11-09 Codex → user: W-0023 restores Rachana to the unified MyGita Pages artifact while retaining its browser-only, non-precache boundary; distribution and browser regressions cover the public route.
- 2026-11-09 Codex → user/Media Admin: W-0022 completes the coordinated Content-Kit 4 remote cutover; Media was published first, MyGita second, and deployment run 42564134772 passed for commit aa65af8c.
- 2026-11-09 Codex → user/Media Admin: W-0021 completes local Content-Kit 4 implementation; canonical mutation plans, snapshots, usage, validation and publish previews are ready. Coordinated remote cutover is next.
