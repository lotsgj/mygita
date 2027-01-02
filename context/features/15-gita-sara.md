# S-15 Gita Sara focused two-panel view

## Brief
Picture, shloka and optional questions appear left to right on desktop and top to bottom on mobile. On mobile only the panel area scrolls between the top menu and playback controls. Questions default off and the profile remembers the selected view.

## Parts
- [x] Keep both bars visible during vertical scrolling and horizontal swipes.
- [x] Keep the desktop picture width unchanged when questions are hidden.
- [x] Keep the touched panel visible across mobile shloka swipes.

## Open
None.

## Details
Q and the Questions menu toggle the last panel. The shloka takes its space on desktop. Mobile swipe navigation resolves the panel after rendering so a change in verse height also moves the question scroll target. The renderer scrolls to the target panel, stopping at the end of short content. On short screens the open menu scrolls independently.

## Changes
- 2027-01-02 W-0051 constrained mobile scrolling to the renderer and bounded the open menu.
- 2027-01-02 W-0049 reordered panels and restored the panel on mobile swipes.
