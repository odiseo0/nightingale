# P-20261121-02-design-system-catalog · Nightingale design system catalog

**Status:** In progress  
**Created:** 2026-11-21  
**Updated:** 2026-11-21  
**Task list:** [todo.md](todo.md)

## Overview

Build a desktop-first, offline catalog at [design-system/index.html](../../design-system/index.html). A designer or developer can find a token or component, compare its variants, and open a stable link to the entry. Give each entry one small sample. Demonstrate key controls with fictional data. Include compact proposals for Patient Hub and public-site patterns.

The user approved the plan by requesting implementation on 2026-11-21. Work proceeds in order, with user review at each checkpoint.

## Sources and decisions

- [DESIGN.md](../../DESIGN.md) defines token values. [DESIGN-RULES.md](../../DESIGN-RULES.md) and the [design master plan](../../docs/design-master-plan.md) define use, accessibility and presentation. Use the current token if an older sample differs. Keep unresolved token roles visible.
- [Desktop prototype](../../design-prototype/README.md), [interface refresh](../../design-prototype/interface-refresh/README.md), and their checkpoint records provide evidence. Use the labels Based on a reviewed example, In the prototype, and Proposal. A sample reviewed in a flow has no separate component approval.
- [Attio](../../ATTIO.md), [Linear](../../LINEAR.md), and the [Attio gallery](https://nicelydone.club/examples/apps/attio/components) inform proposals. Use Nightingale's light palette, Montserrat, Mulish and Phosphor.
- Follow Modern Web Guidance for semantic HTML, accessible forms, native dialogs and disclosures, popover fallback, and responsive tables. Apply Chunking and Proximity to groups and comparisons. Apply Jakob's Law to keyboard behavior.

## Architecture

The desktop design catalog owns a local HTML file, one stylesheet, and one script. Its public interface is that file and its stable fragments. Native Rust use cases, IPC, SQLite, persisted state, permissions, cloud exceptions, sync contracts and migrations do not apply. Demo state resets on reload. All assets are local. The page works through a direct file URL. No build step or new package.

## Task order

| Checkpoint | Tasks | Review |
|---|---|---|
| C01 | T01 inventory and T02 token samples and search complete | Approved by the user |
| C02 | T03 actions and navigation, T04 forms, and T05 data and feedback complete | User authorized continuation |
| C03 | T06 desktop composites and T07 clinical and data visualization complete | Ready for user review |
| C04 | T08 Hub and public-site proposals, T09 final checks | Coverage, browser and accessibility evidence, user review |

## Risks

- Prototype values can differ from design rules. Record material differences and use current documented values for the catalog.
- A long catalog can be hard to scan. Group by task, link directly to entries, and match names and aliases in search.
- A visual demo can imply product behavior. Use local fixtures and distinguish in-scope patterns from proposals.

## Open questions

None.
