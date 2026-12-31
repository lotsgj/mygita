# S-25 Stage B — simplified history and Continue: Claude review

**Status:** User-directed design amendment; Claude review requested. The previously approved contract is amended by this proposal. This handoff does not authorize implementation, commits, pushes or release. Current Kit version: `4.20261230-175637`; this documentation change does not change the Kit.

Please review the revised [Stage B contract](25-stage-b-contract.md) and [implementation plan](25-stage-b-implementation-plan.md), especially their history, Continue and rollback sections.

## Agreed direction

1. **One history list:** show old and new records together in Your journey, without separate sections. Display localized “Not recorded” for an absent product or book. Preserve available verse, experience, date and count information. Do not infer a book or product for old records, merge rows based on SID, or attribute unknown records to product/book totals. Unknown records remain visible when a product is selected.
2. **No history migration:** leave old history records as they are; new activity uses the new book-aware format. There is no migration ledger, automatic attribution, reconciliation, or history-resolution screen. To open an old record, ask for a book only if needed; do not rewrite its history when the user chooses.
3. **Continue is independent of history:** retain and read the existing Stage A resume sources in their existing order. Open an unambiguous Gita location directly; for a legacy Sukta location without a book, ask the user before opening. New Continue positions carry product, book, experience and verse. Existing direct-link rules remain unchanged.
4. **Rollback:** keep database version 4 and preserve existing profiles and preferences. Stage A sees its own history and new activity; on returning to B, both old and new rows appear in the single list, with no copying or merging. A cannot count B-only history through its old `pid` index. B must safely clean up its orphaned rows and settings if a profile was deleted while A was running, without touching other profiles.

The earlier Step 1 handoff and previous contract's history-migration ledger, legacy SID migration table, unresolved-history screen and rollback count reconciliation are superseded. Their unrelated Kit and Media v2 work is unaffected.

## Review requested

- Is the mixed list clear when the selected product is shown, while old unattributed records stay visible and do not inflate product/book totals? Check duplicate SIDs, missing dates and counts.
- For Continue after B → A → B, recommend deterministic precedence between a B position and a later A position, including missing timestamps and a shared Sukta SID. Do not assume a historical book. Verify the existing Stage A resume source order and how `lastExperience` interacts with it.
- Review the exact new record keys and transactions against the existing IndexedDB schema, including A deleting a profile and safe, idempotent orphan cleanup. Identify any race or rollback risk.
- Confirm offline behavior and the prompt when the required book or experience is unavailable; recommend tests for the above cases.

Please report any blocking issues or contract wording changes through the user. Media and Media Admin are not changed by this handoff.
