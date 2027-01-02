# S-15 Gita Sara focused two-panel view

## Brief
Picture, shloka and optional questions appear left to right on desktop and top to bottom on mobile. Questions default off and the profile remembers the selected view.

## Parts
- [x] Keep the desktop picture width unchanged when questions are hidden.
- [x] Keep the touched panel visible across mobile shloka swipes.

## Open
None.

## Details
Q and the Questions menu toggle the last panel. The shloka takes its space on desktop. Mobile swipe navigation resolves the panel after rendering so a change in verse height also moves the question scroll target. The page bottom limits scrolling for short content.

## Changes
- 2027-01-02 W-0049 reordered panels and restored the panel on mobile swipes.
