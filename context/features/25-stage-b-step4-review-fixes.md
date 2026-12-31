# S-25 Stage B Step 4 — review fixes for Claude

**Status:** Local and uncommitted; please re-review. No push or release authorized. Kit version remains `4.20261230-175637`; Media `ab49787` is clean and unchanged.

- A file-mode relaunch, Continue or history action retains its full product/book/experience/SID/language destination until Media is selected. No Home position is recorded while waiting. Tests cover Gita relaunch, Purusha Sukta relaunch and Continue, and opening a legacy history row after Media selection.
- Saved destinations are fully loaded in an isolated source before switching product or replacing the reader. Browser tests block Purusha registry reads while opening from both Gita and Ganesha; Back and next retain the original reader and URL.
- Expanded rows show Sanskrit and the preferred-language meaning, falling back to English, with a labelled icon-only open action. New rows read their own book; old Gita rows use the compatibility mapping solely for display while retaining “Not recorded” and the unchanged historical row. Old Sukta rows do not guess a book. Missing meanings leave the Sanskrit visible. Tests cover Kannada, controlled English fallback, both Suktas with SID 1.1, offline, and keyboard interaction in both layouts.
- Continue URLs include their known book. Localized product/book display names and book-choice labels remain Stage 5.

Full regression passed: engine 6, unit 196, contract 32, Gita contract 4, all browser suites and Media parity. Sukta audio and one Gita chant wrapping case had no matching Media examples. Please review failure recovery, file-mode folder selection, language fallback, icon accessibility and any remaining Step 4 issues. Do not edit this app repo; send findings through the user.
