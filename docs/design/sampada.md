# Sampada — Treasure trove of MyGita enhancements

**Status:** Current  
**Last updated:** 9 November 2026

Sampada keeps both future possibilities and completed enhancements. Items retain their number after completion so decisions and delivery history remain traceable.

| List | Meaning |
| --- | --- |
| **To unfold** | Approved possibilities that are not yet implemented and verified. |
| **Done** | Enhancements that have been implemented, documented and regression-tested. |

## To unfold

### 25. Product–book–experience–shloka model

**Status:** To unfold

**Tag:** Major

Let a product contain selectable books, each a container of related subject content, such as Bhagavad Gita or Ganesha Atharva. Each book supports experiences that combine a generic player with content bindings and present its content in panels. An experience's canonical sequence defines its available shlokas; each navigation view selects, orders and groups any subset without repeating a SID. Home presents product → book → experience. Product “Gitaverse” and book “Bhagavad Gita” are editable localized display names; existing IDs remain unchanged.

Plan three separately released stages: Media-owned product, book and experience configuration with no visible reader change; Home, links and progress migration; then view coverage, offline readiness and safe shared-content editing. MyGita owns reusable players. Agree the stage A contract with Claude before implementation; release the compatible app before raising Media's minimum Kit version. This builds on items 17, 19 and 23.

### 24. Gitajyoti profile attachment

**Status:** To unfold

**Tag:** Major

Gitajyoti owns learner registration and the canonical Crockford Base32 Profile ID. MyGita permits only attachment of an existing, API-verified Profile ID, while retaining a minimal device-local profile projection for offline preferences, journey, notes and cached media. A browser session cookie provides seamless same-device attachment; a different browser or installed PWA verifies Profile ID plus date of birth and Turnstile. Multiple verified profiles may be attached on one device. MyGita never creates a learner identity, stores API session data, or caches API responses in its service worker.

The initial implementation now has a lazy API provider/repository boundary, canonical string PIDs in local state, and a read-only Profile ID panel. Focused regressions cover session attachment, DOB verification, direct verification without a duplicate lookup, offline local reuse, and privacy-safe event handling. Full browser acceptance and deployed API verification remain before this item can move to Done.

An exactly matching same-device session can attach the incoming profile behind a setup message; otherwise attachment requires verification. The local profile projection retains invitation connections and may store an API-supplied `analytics_pid`, which is sent to configured analytics providers only when analytics is enabled. The canonical Profile ID is not sent to those providers. Live API, device and installed-PWA acceptance remain outstanding.

### 22. Deterministic analytics integration tests

**Status:** To unfold

**Tag:** Minor

Keep browser regression independent of live Microsoft Clarity and Google Analytics script availability. Intercept their external scripts with deterministic local no-op test adapters while continuing to verify MyGita's analytics event mapping, privacy projection and provider adapters through automated unit and integration tests.

The platform, Gita and Sukta browser fixtures now isolate third-party analytics, and their CI steps have bounded runtimes. Continue to verify the event and provider contracts independently of live vendor scripts.

Consider a separate non-blocking live-provider smoke check for detecting upstream integration changes. A failure or exception inside a live third-party analytics script should be reported for investigation without blocking an otherwise verified MyGita build and deployment.

### 21. Configurable content languages and renderer panels

**Status:** To unfold

**Tag:** Major

Languages are data: the manifest and product config declare source, content and interface languages; renderer panels bind to roles; adding a language needs data and a font, no code change.

The language model and role-bound renderer panels are delivered for each product. Remaining work is one shared language registry, a book-level source language in the manifest, removing the remaining hardcoded English and Kannada choices, and registries that list localized files by row instead of one column per language.

### 20. Manifest-driven media-cache cleanup

**Status:** To unfold

**Tag:** Major

Introduce a complete, versioned media manifest that lets the PWA remove obsolete cached media selectively instead of clearing every offline asset. The manifest should identify the product, schema and content version, declare that its asset inventory is complete, and list each cache-managed asset with its canonical URL, revision and size.

Apply cleanup only after a successfully fetched and validated complete manifest. Compare it with the last applied manifest, retain unchanged assets, remove URLs no longer present, and refresh assets whose revisions changed. Explicitly downloaded offline collections should be refreshed rather than silently discarded; opportunistically cached media may be removed and fetched again when needed. Run cleanup in bounded background batches, preserve the last-known-good cache on any failure, and keep its metadata separate from profiles, resume points and journey data in IndexedDB.

Deliver this only after the new MyGita PWA and scripture-organized media paths are verified. Until then, keep legacy audio URLs operational alongside `audio/bhagavad-gita/` so existing sessions and caches continue to work. Decommission the legacy paths only after a compatibility window and production verification.

### 19. Independently released books and media

**Status:** To unfold

**Tag:** Major

Move canonical verse masters, questions, experience associations and reusable media to the independently deployed `media.gitajyoti.org` catalog so content can evolve without requiring a MyGita PWA release. Product and experience configuration currently resides in MyGita; item 25 explores moving their content configuration into Media. Preserve the normalized player model across remote and local-folder sources.

The reading boundary is delivered locally: the media repository has validated Bhagavad Gita, Ganesha Atharva and Purusha Sukta books; MyGita retains only product/experience configuration and platform assets; and all scripture masters, registries, associations, chapter icons, questions and binary media resolve from media. An executable audit covers all current Gita experiences and both Sukta collections without bundled scripture fallback. File mode selects media once, web/PWA uses the configured remote root, used content is cached progressively, and runtime source diagnostics expose the active book and content version.

Content-Kit 4 is active after the coordinated Media and MyGita cutover. It supplies explicit contracts, variants and file inventory, reference and usage queries, mutation plans and publication previews. Media Admin and Media own their local editing and publication workflows; MyGita owns the shared Kit. Multi-mount publishing and retiring-path behavior still need their own verification before being treated as complete.

Startup loading now checks the root catalog once per app opening rather than on a timer, shares parsed book registries and verse masters across experiences during that session, and lets ordinary verse experiences display canonical text before audio and visual metadata finish hydrating. Reopening the app performs the next catalog check; explicitly changing or refreshing the media source clears the session cache.

The service worker can retain the last valid Media catalog for offline reopening; cached or downloaded content is available subject to what the device has stored. The player also detects an incompatible Media minimum Kit version and presents a persistent required-update flow with offline and retry feedback. Installed-device cold-start and required-update behavior still need end-to-end verification. Media Admin's local editing and publishing workflows are separate from the playback-only app; broader conflict protection and source diagnostics remain to be assessed.

### 17. MyGita app-brand and product transition

**Status:** To unfold

**Tag:** Major

Complete the transition from the current Gitaverse Bhagavad Gita application to the MyGita app brand without treating a hostname change as an automatic PWA migration. Design the `mygita.gitajyoti.org` release, keep the existing Gitaverse origin available during beta-user migration, provide clear install guidance, and preserve or explicitly migrate profile, journey and other origin-bound local data.

The multi-product application foundation is delivered: MyGita has a source-controlled, localized product registry; Home presents product pills and product-specific experience cards; product-aware URLs and resume points preserve the actual journey; product choice persists per profile; `file://` mode selects the `products` folder once and isolates an unavailable product; and the unified build produces `dist/mygita` with Bhagavad Gita and Sukta products. MyGita remains the shell identity across Home, About and PWA surfaces when products change. GitHub Actions now verifies the engine, documentation and both products, then publishes only the unified distribution to GitHub Pages. The remaining work in this item is repository Pages enablement, custom-domain/DNS cutover, beta-user PWA migration guidance and the still-open product grouping decisions below.

Rename the technical `products/gita` identifier only as a separate contract-tested change. Decide whether Suktas remain collections in one product or become independent products, and apply the same collection-first rule to the future Advaita Chants product. Product separation should follow a real need for distinct branding, audience, navigation, release cadence, ownership or storage—not merely the existence of another scripture.

### 1. Diksoochi — Able · Use

**Status:** To unfold

**Tag:** Major

Complete the remaining Able and Use dimensions of the calm, profile-specific Gita compass. The Diksoochi landing, embedded experience selection, continuation action and Know dimension are delivered. The remaining dimensions require explicit user input rather than inferred behavior.

Do not calculate one overall score. Present each dimension as a simple, encouraging sentence. When reliable data is unavailable, do not display zero; explain that this part of the relationship will unfold with future activity or experiences.

#### Able

Purpose: **I am becoming comfortable chanting and interpreting the Gita.**

- Let the user self-assess chanting as **Learning**, **With guidance**, or **Independently**.
- Let the user mark **I can explain this in my own words**.
- Never infer chanting or interpretation ability merely from opening content or playing audio.
- Offer **Continue practising**, prioritising a shloka marked Learning or With guidance.
- Empty state: “Your growing ability to chant and interpret shlokas will unfold here as you reflect on your confidence.”

Example:

> You can chant **12 shlokas with guidance** and **5 independently**. You feel able to explain **8 shlokas in your own words**.

#### Use

Purpose: **I can bring the Gita into my life.**

- Let the user connect a shloka with a situation, decision, relationship, habit or difficulty through an optional private reflection.
- On a later visit, allow the outcome **It helped**, **I am still exploring**, or **It did not help in this situation**.
- Offer **Return to my reflections** when application data exists.
- Until life-application experiences are available, state that this dimension will unfold later.
- Empty state: “This part of your Diksoochi will unfold as you connect the Gita with choices, relationships, challenges and everyday life.”

Example:

> You have connected **6 shlokas** with situations in your life. **4 insights felt helpful**, while **2 are still unfolding**.

#### Gentle next step

End with one grounded recommendation, selected in this order:

1. Resume unfinished activity.
2. Continue a shloka marked Learning.
3. Revisit an application awaiting reflection.
4. Continue exploring the current chapter.

Include the reassurance:

> Diksoochi is a personal compass, not a test. Your journey is stored separately for this profile on this device.

#### Suggested delivery order

1. Add the self-assessment controls required for Able.
2. Add private reflection and follow-up experiences required for Use.

### 2. I WISH — Share feedback with Sudhama

**Status:** To unfold

**Tag:** Major

Create a warm, simple feedback feature named **I WISH**. Feedback is addressed to **Sudhama — Krishna’s most helpful friend**.

Make I WISH accessible from the landing page and the player menu. Opening it should show a short invitation such as:

> What do you wish Gitaverse could do for you? Share an idea, a difficulty, or something that would make your Gita journey more meaningful. Sudhama is listening.

Provide two clearly labelled contact actions:

- **Message Sudhama on WhatsApp** — open a configurable WhatsApp number with a short prefilled introduction.
- **Email Sudhama** — open a configurable email address with an I WISH subject and a short message template.

The WhatsApp number and email address must live in editable application configuration rather than being embedded throughout the UI or source modules. Either channel may be hidden when it has not been configured.

The optional prefilled message may include non-personal technical context useful for support, such as app version, experience name, language and current SID. Clearly show this context to the user before opening WhatsApp or email. Do not include the profile name, date of birth, profile photo, private reflections or analytics identifiers.

Example introduction:

> Namaste Sudhama, I wish Gitaverse could…

Keep this as a user-initiated external contact action. Gitaverse should not silently transmit feedback or contact information.

### 4. Garuda — contextual guide

**Status:** To unfold

**Tag:** Major

Create **Garuda**, a simple contextual guide that helps the user understand what is available and what to do next. Guidance should be brief, relevant to the current screen or activity, and dismissible. Garuda should support the user without becoming a chatty or intrusive assistant.

### 5. Make Install app prominent

**Status:** To unfold

**Tag:** Minor

Make **Install Gitaverse** prominently visible when installation is supported and the app is not already installed. Keep it discoverable from the landing experience and provide a clear fallback explanation when the browser requires manual installation steps.

### 6. Choose an audio voice or collection

**Status:** To unfold

**Tag:** Major

Let the user choose the audio voice or collection used for an experience—for example, **Swami Brahmananda**, **Acharini Padma**, and future contributors. Present only collections compatible with the current content and audio purpose, remember the choice for the profile, and fall back clearly when the selected collection has no audio for a particular SID.

### 7. Bhetal — reflect and go deeper

**Status:** To unfold

**Tag:** Major

Create a feature, provisionally named **Bhetal**, that helps the user reflect, question assumptions and go deeper into a shloka or teaching. Its interaction model, relationship with MyGita, and final name will be designed later.

### 8. Sadguru — interpretations from acharyas

**Status:** To unfold

**Tag:** Major

Create **Sadguru**, an experience for studying interpretations from Prabhuji and other respected acharyas. Preserve the source and attribution of every interpretation, let the user choose whose interpretation to explore, and keep commentary distinct from the canonical shloka text and translation.

### 11. Automated verse-content verification

**Status:** To unfold

**Tag:** Major

Create layered verification for the Sanskrit, English and Kannada verse masters. Extend the existing schema and SID checks with required-field completeness, script and character checks, pada alignment, word-by-word structure, duplicate or placeholder detection, and a change report that identifies modified fields and unexpected cross-language edits.

Introduce an approved-source comparison and a separate verification ledger containing language, SID, field, source, review status, reviewer, review date and content hash. A content change should invalidate the previous verification for that field. Structural errors should fail the build; suspicious content should produce a review report; semantic accuracy of meanings and word-by-word explanations should remain human-verified.

Run the validator in GitHub Actions, publish its change report with the build, and document the verification workflow in Rachana when implemented.

### 13. Gita Yoga cue-region playback

**Status:** To unfold

**Tag:** Major

Turn a Gita Yoga composite recording into directly selectable learning regions without modifying or cropping the source audio. Read boundaries from the collection’s validated `cue-purpose.csv` and `cue.csv` files, and show available regions in cue order near the shared audio control.

Marker text should follow the profile’s app language where a translated cue description is available. Selecting a region should start it immediately and stop at its declared end, avoiding a separate select-then-play action. Desktop markers should provide hover help; all markers need keyboard navigation, accessible names, and clear active/progress states.

Missing or invalid cue metadata must not block the full recording, verse text, or navigation. The feature should work with a large complete-Gita cue catalog through the existing indexed lookup rather than scanning all records on every verse.

### 14. Gita Sara expanded media

**Status:** To unfold

**Tag:** Major

Expand Gita Sara beyond its initial Google-deck medium while preserving the canonical shloka and meaning as the complete foundational experience. Add reusable collections and player adapters for images, native video, GIF and other animation, and localized text-contemplation slides. Allow one SID to compose these types into a mixed, explicitly ordered media set without placing physical asset paths in the experience renderer.

The playback delivery is complete: reusable localized illustration and contemplation collections, a unified media sequence, safe logical media resolution, shared defaults, and the fixed three-panel renderer with media and question controls are in place. Inline Edit mode has been removed from MyGita. A separate local-only editor for images, animated GIFs, Google Decks, bilingual metadata and questions remains a major future item. Native video, other media types, offline external-media packages, attribution editing, and choosing among multiple authoring collections remain deferred.

Extend the media-set editor to add and preview compatible reusable assets, change URLs and metadata, reorder associations, remove an association without deleting its source asset, and maintain accessibility, attribution and licensing information. Media failures or unavailable items must not block verse text or navigation.

#### Gita Sara media and question editing — delivered foundation

The planned local-only editor will list the current mixed image/GIF/Google-deck sequence, preview each asset, add a supported type, edit source fields and localized metadata, reorder items with up/down controls, and remove an association from the current shloka without silently deleting the reusable asset. Image editing covers a logical media path plus required English/Kannada alternative text and optional captions; Google-deck editing covers its provider descriptor and title.

The question editor should manage an explicitly ordered bilingual list with required English and Kannada text. It should add, edit, reorder, and remove questions. Removing every authored item remains valid: normal playback then receives the shared transformation image and Truth question. Playback navigation and the one/all question toggle remain hidden while editing.

`media.csv` should be the single authority for cross-type association and order. `contemplations.csv` remains authoritative for question association and order. New image and deck assets initially belong to the existing Gita Sara collections; collection selection can follow when multiple authoring collections exist. Saving must validate the complete draft before writing the smallest affected set of composition, catalog, and localized-master files. Writable-folder and download-only modes must produce equivalent changes, retain conflict detection, and preserve unrelated rows and columns.

Add native and offline-capable deck alternatives, including exported slide-image sets or video, together with explicit **Make available offline** packages and storage estimates. Reuse the shared media resolver, cache identity, event model and editing lifecycle across Gita Sara and any later Gita Yoga or Gita 700 media enhancements. Google-deck support remains the deliberately narrow first Gita Sara delivery; this item begins only after that experience is implemented and verified.

### 16. My Notes — shloka questions, comments and voice reflections

**Status:** To unfold

**Tag:** Major

Create one profile-specific Notes capability shared by every experience. Pressing `N` in Gita 700, Gita Yoga, Gita Sara or a future renderer should open a focused editor already associated with the current SID. A note may be a question or comment and may contain text, a voice recording, or both. Notes belong to the profile and shloka rather than the originating renderer, while retaining the source experience as useful context.

Make **My Notes** available from the landing experience. Direct navigation should open a dedicated Notes experience for reviewing notes across shlokas, initially supporting search and simple question, comment, text and voice filters. Contextual navigation should open the composer over the current shloka and surface earlier notes for that SID without disrupting the underlying experience.

Persist note metadata and voice blobs locally in IndexedDB, separately from canonical collections and temporary content edits. Provide a recoverable export/import path before treating Notes as complete, because clearing browser storage or uninstalling the PWA can otherwise remove personal work. Never transmit note text, audio or other private reflection content to Clarity; analytics should contain operational events only and note-entry surfaces must remain masked from session recording.

The reviewed visual direction is retained in `x/notes/`: it demonstrates both direct Notes-library navigation and the contextual `N` editor, including responsive mobile treatment. Revisit storage limits, recording formats, export packaging, accessibility, localization and optional future synchronization when implementation is scheduled.

## Done

### 23. Multi-attribute content variants

**Status:** Done

**Tag:** Major

**Completed:** 9 November 2026

Content-Kit 4 replaces language-specific filename and column conventions with explicit, contract-driven content variants. Each collection exposes independently dimensioned parts—such as recordings, images, metadata and questions—using semantic attributes including ordered languages, voice, mode and theme. Format and quality are selectable renditions of the same semantic content. MyGita and Media Admin share one deterministic resolver, coverage model and mutation-plan contract.

CK4 is active in MyGita and Media locally and remotely. All Media books expose canonical registries; Media Admin receives validator-ready vocabularies and labels; every Gita and Sukta experience resolves through binding slots; usage queries protect referenced collections; and mutation builders preview item, variant, default and collection changes through an isolated snapshot and publisher. Renderer-facing files under `runtime/` remain generated and read-only. The coordinated cutover published Media first and MyGita second, and the exact MyGita deployment commit passed GitHub Actions.

Subsequent Kit updates add chapter registries and localized chapter names, field descriptions and required flags for editors, separate blank-item coverage, contributor portrait rules, and shared file-size checks. Media and Media Admin adopted the size policy; further experience-driven coverage and coordinated media-item plans are under review as MA-29. Item 25 explores a broader product/book/experience contract and does not change the completed status of this initial Kit delivery.

### 18. Installed-PWA foreground update check

**Status:** Done

**Tag:** Minor

An installed mobile PWA now checks its service-worker registration when a suspended page returns to the foreground, is shown again through `pageshow`, or regains connectivity. A waiting worker is surfaced immediately, ordinary foreground checks are throttled, and automated tests cover resume, throttling, reconnection and waiting-worker behaviour.

### 15. Gita Sara focused two-panel view

**Status:** Done

**Tag:** Minor

**Completed:** 12 October 2026

Gita Sara can hide or restore its contemplation questions with `Q` or the shared-menu **Questions (On/Off)** item. The menu item is capability-driven so Gita 700 and Gita Yoga can adopt it when their question experience is designed; unsupported renderers hide it. Desktop preserves the media panel’s exact one-third dimensions and gives the removed panel space to the verse. Bounded larger targets emphasize Sanskrit and meaning while also allowing transliteration and word-by-word meaning to use the available space; fit logic protects long content. Invariant media dimensions preserve image, animation and deck framing without per-asset treatments. Mobile retains full-width vertical stacking and its established type scale. The preference persists per profile, remains stable through navigation and fullscreen, and emits only the privacy-safe selected view to analytics.

### 12. Gita Yoga foundation

**Status:** Done

**Tag:** Major

**Completed:** 9 October 2026

Gita Yoga is a live Vak Shuddhi and guided-chanting experience. It is offered above Gita 700 in **Choose an experience**, while **Continue your journey** still follows the profile’s genuinely last-visited experience and SID.

The renderer provides a responsive three-panel learning view for Sanskrit, Kannada, and English. Desktop fits one Sanskrit panel and two equal language panels between the shared bars without an inner scrollbar; mobile uses a natural-height vertical stack. Preferred content language controls Kannada/English order in both layouts. Eight semantic content fields exist once in the DOM and become the eight unique edit targets, avoiding duplicated responsive views and the overlap they can cause.

The experience composes the reusable AJ Padma and AJ Vijay learning-mode collection where audio is currently available. All canonical SIDs remain present and missing work-in-progress audio does not block content. The collection loader also supports and validates optional cue-purpose and cue files and indexes them efficiently, establishing the data foundation for segment playback.

User-selectable audio collections remain item 6. Visible cue markers and click-to-play learning regions remain item 13.

### 10. Diksoochi foundation and Know

**Status:** Done

**Tag:** Major

**Completed:** 30 September 2026

Diksoochi is the profile landing experience and contains Choose an experience. It presents Know, Able and Use, gives one resume-or-begin recommendation, and uses bounded profile-local engagement aggregates for Know. Ten seconds of visible engagement is the minimum meaningful threshold. Able and Use remain explicit unfolding states until their user-input experiences are delivered.

### 3. Consistent chapter names

**Status:** Done

**Tag:** Minor

**Completed:** 29 September 2026

Every chapter UI now displays the number and chapter name consistently in the selected content language. English and Kannada masters provide the names, including Dhyana, and the interface contains no hard-coded chapter-name exception.

### 9. Global app-language preference

**Status:** Done

**Tag:** Major

**Completed:** 29 September 2026

Every profile now has a mandatory app-language preference, independently of its preferred Gita content language. The app language governs Gitaverse labels, actions, dialogs and messages; content language governs chapter names and verse content. The `lang` URL parameter overrides content only. Existing profiles migrate their earlier language preference to both fields, and analytics records the two dimensions separately.
