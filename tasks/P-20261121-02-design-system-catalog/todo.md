# Task list · P-20261121-02-design-system-catalog

[Plan](plan.md) · Updated 2026-11-21

## T01 · Map the component inventory

**Status:** Done  
**Depends on:** None  
**Size:** M  
**Files:** `design-system/index.html`

Map the design master plan, desktop prototype, and requested examples to catalog entry IDs. Record source and review status.

- [x] Every requested concept maps to a distinct entry or named variant.
- [x] The inventory covers reusable design and prototype patterns across the desktop areas.
- [x] Each entry has a source and an evidence-based review label.

**Verification:** Compare entries with §19 and the prototype routes, then follow reference links in a browser.

Reconciled 141 entries with the catalog and prototype. A local HTML parser found 141 unique entry IDs, a direct link to each entry, 28 requested names and aliases, and valid local source paths.

## T02 · Build the catalog and token samples

**Status:** Done  
**Depends on:** T01  
**Size:** M  
**Files:** `design-system/index.html`, `design-system/styles.css`, `design-system/catalog.js`

Create the standalone shell, grouped token samples, section jumps, and search.

- [x] Every documented token role has a value and sample or an explicit open decision.
- [x] Search matches Spanish names and English aliases and supports empty results, clearing, and direct links.
- [x] The catalog opens directly with local assets and reads well at narrow and wide widths.

**Verification:** Run node --check on the script. Open the file in a browser and test keyboard use, search, responsive layout and offline assets.

### C01 · Inventory and foundations

- [x] Focused checks and browser review complete.
- [x] User review complete.

Edge 158 opened the local HTML, loaded both fonts with HTTP(S) requests blocked, and passed search, clearing, direct links, keyboard skip navigation, and reflow at 320, 800 and 1440 px. The page also reflowed with text set to 200% at 800 px. Script syntax and all 102 existing UI tests passed. This checkpoint used headless Edge. The user approved C01 on 2026-11-21. Screen reader checks remain pending.

The catalog uses the current 4 px type scale from DESIGN.md. The older interface refresh uses 14 px body text and 18 px form group titles. Its 224 px calendar column is recorded as an example alongside the documented 160 px minimum.

## T03 · Add actions and navigation samples

**Status:** Done  
**Depends on:** C01  
**Size:** M  
**Files:** `design-system/index.html`, `design-system/styles.css`, `design-system/catalog.js`

Add small samples for button variants, links, site and app navigation, tabs and transient controls.

- [x] Each inventory entry has a sample and use note.
- [x] Key button, menu, popover, and modal demos work by keyboard.
- [x] Overlay dismissal returns focus to the trigger.

**Verification:** Run node --check if the script changes. Test Tab, activation, Escape and narrow layouts in a browser.

Edge 158 verified 25 specimens, keyboard activation, tab arrow and End keys, menu item selection, Escape and focus return, safe initial focus in the confirmation dialog, tooltip dismissal, and reflow at 320, 800 and 1440 px.

## T04 · Add form samples

**Status:** Done  
**Depends on:** T03  
**Size:** M  
**Files:** `design-system/index.html`, `design-system/styles.css`, `design-system/catalog.js`

Add compact input, selection, date/time, filtering, validation and draft examples.

- [x] Each form entry has a labeled sample.
- [x] Validation identifies its field and retains input.
- [x] Date and selection controls support keyboard operation.

**Verification:** Run node --check if the script changes. Submit invalid and valid fictional inputs and test focus in a browser.

Edge verified 26 form samples, field and summary focus, correction without losing values, native date and selection controls by keyboard, draft retention on Escape, and reset only after confirmation.

## T05 · Add data display and feedback samples

**Status:** Done  
**Depends on:** T04  
**Size:** M  
**Files:** `design-system/index.html`, `design-system/styles.css`, `design-system/catalog.js`

Add cards, data display, status labels, notices and loading, empty, error and stale states.

- [x] Every data and feedback entry has a sample.
- [x] Status remains clear without color or motion.
- [x] The data table retains headers and keyboard access to scroll.

**Verification:** Run node --check if the script changes. Test status feedback, reduced motion and narrow tables in a browser.

Edge verified 12 data display specimens and 13 feedback specimens. The table kept column and row headers and scrolled locally with the arrow keys at 320 px. The loading message remained available with animation disabled. The spinner makes one turn only when a user starts the demo. The toast reports a local sample result.

### C02 · Reusable controls

- [x] Focused checks and browser review complete.
- [x] User review complete.

The user authorized continuation on 2026-11-21.

The catalog has 76 isolated specimens and use notes across the four groups. All local file paths and linked HTML IDs resolve. Headless Edge 158 verified the original token and search paths, the new key controls, Popover API and inline fallback, and reflow at 320, 800 and 1440 px. The catalog loaded from a file URL with HTTP(S) blocked. Setting text size to 200% at 800 px did not add page overflow. Script syntax and all 102 existing UI tests passed. Screen reader testing remains pending.

## T06 · Add desktop pattern samples

**Status:** Done  
**Depends on:** C02  
**Size:** M  
**Files:** `design-system/index.html`, `design-system/styles.css`, `design-system/catalog.js`

Add agenda and operational samples for patterns shared across desktop areas.

- [x] Calendar samples cover Day, Week and List.
- [x] Appointment, review and other desktop patterns fit small samples.
- [x] Calendar navigation and opening a sample event work with a keyboard.

**Verification:** Run node --check if the script changes. Test the calendar and a conflicts sample at narrow and wide sizes.

Edge 158 verified all 23 desktop specimens. It changed the week by keyboard, opened a matching event, and returned focus on Escape. It also checked the empty week, keyboard scrolling within the week table at 320 px, and the conflict comparison in one column at 320 px and two at 1440 px.

## T07 · Add clinical and chart samples

**Status:** Done  
**Depends on:** T06  
**Size:** M  
**Files:** `design-system/index.html`, `design-system/styles.css`, `design-system/catalog.js`

Add reusable clinical patterns and operational metrics, charts, and tables.

- [x] Clinical samples cover all inventoried groups with fictional data.
- [x] Charts identify units and periods and include equivalent tables.
- [x] Labels distinguish absent values from zero and measured data from status.

**Verification:** Run node --check if the script changes. Compare chart labels and values with the equivalent tables and check narrow layout.

Edge 158 verified 23 clinical and 8 chart and metric samples. All four charts provide a table. The bars and their separate table sample show the same counts, including zero. The line charts draw from the table data. The browser check confirmed a plotted systolic point and an unpainted gap at the missing diastolic value. Keyboard checks covered the chart table disclosure, the dental list disclosure, and period change.

### C03 · Desktop patterns

- [x] Focused checks and browser review complete.
- [ ] User review complete.

Headless Edge 158 verified the full C01–C03 path from a file URL with HTTP(S) blocked, including reflow at 320, 800 and 1440 px and text size at 200% at 800 px. The catalog has 130 specimens and use notes across 141 entries. All local paths and referenced HTML IDs resolve. Script syntax and all 102 existing UI tests passed. Screen reader verification remains pending.

## T08 · Add Hub and public-site proposals

**Status:** Todo  
**Depends on:** C03  
**Size:** M  
**Files:** `design-system/index.html`, `design-system/styles.css`, `design-system/catalog.js`

Add compact samples for deferred Hub and public-site ideas.

- [ ] Each proposed pattern has a dedicated sample and source.
- [ ] Editorial grid, bento card and proof marquee use Nightingale tokens.
- [ ] Proof strip stays readable with motion reduced.

**Verification:** Run node --check if the script changes. Inspect the grid, bento card and proof strip at narrow and wide sizes.

## T09 · Verify and hand off the catalog

**Status:** Todo  
**Depends on:** T08  
**Size:** S  
**Files:** `design-system/index.html`, `design-system/styles.css`, `design-system/catalog.js`

Verify coverage, local loading, interaction and accessibility. Record results and limits.

- [ ] Every inventory entry has a sample and working direct link.
- [ ] Keyboard, focus, contrast, motion, zoom and width checks pass.
- [ ] Record a screen reader check or the exact remaining verification gap.

**Verification:** Run node --check and open the local file. Test at 320 px, 800 px, wide, 200% zoom, and with reduced motion.

### C04 · Proposals and final review

- [ ] Focused checks and browser review complete.
- [ ] User review complete.
