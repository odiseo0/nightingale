# P-20261206-01-clinical-research-alignment: Align Future Clinical Research with Desktop Docs

**Status:** Draft  
**Created:** 2026-12-06  
**Updated:** 2026-12-06  
**Task list:** [todo.md](todo.md)

## Overview

Document and organize in the `nightingale` desktop repository the future UX surfaces, local-first/offline boundaries, and dependency backlog derived from the NotebookLM clinical research (*Arquitectura del Software Médico Nightingale* — Pediatrics, Dentistry, 3 Additional Ideas, 4 Deepening Lines, and Agenda–Clinical synergy), **without interrupting or altering** the active approved plan [P-20261126-01-open-design-desktop](../P-20261126-01-open-design-desktop/plan.md) (`T05–T45`), [P-20261123-01-clinical-stage-3](../P-20261123-01-clinical-stage-3/plan.md), or [P-20261123-02-vademecum-online](../P-20261123-02-vademecum-online/plan.md).

This plan is **documentation-and-planning only**. It produces no React, Rust, SQLite, CSS, or contract bundle edits.

## Source of Truth

- [AGENTS.md](../../AGENTS.md) and [tasks/README.md](../README.md) (including architecture checks).
- [docs/master-plan.md](../../docs/master-plan.md), [docs/srs.md](../../docs/srs.md), and [docs/technical-architecture.md](../../docs/technical-architecture.md).
- [docs/design-master-plan.md](../../docs/design-master-plan.md) (normative labels `Propuesta UX` and `Pendiente`, Open Design precedence).
- [docs/specifications/desktop-api-v1.3.md](../../docs/specifications/desktop-api-v1.3.md) and pinned [API contract bundle](../../docs/contracts/api-v1/nightingale-api.md).
- [P-20261126-01-open-design-desktop/c01-contract-differences.md](../P-20261126-01-open-design-desktop/c01-contract-differences.md) (`C11`/`C12` contract gaps).
- Upstream domain consolidation in `nightingale-api` ([P-20261206-01-specialty-clinical-research](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/tasks/P-20261206-01-specialty-clinical-research/plan.md) and future `docs/specialty-clinical-domains.md`).

## Architecture Decisions

- **Preserve Open Design v2 boundary:** Keep `P-20261126-01-open-design-desktop` (`C01–C15`) isolated as the active visual implementation plan. New research capabilities beyond `C11`/`C12` enter `docs/design-master-plan.md` strictly as `Propuesta UX` / `Pendiente`.
- **Single contract owner:** Do not invent HTTP shapes or edit `docs/contracts/api-v1/`. Desktop plans consume official exports from `nightingale-api`.
- **Local-first vs. cloud/online split:** Explicitly separate capabilities that require local SQLite + Outbox intentions (odontogram layers, periodontogram, session traceability, questionnaires, care plan alternatives) from online-only reads/files (WHO/CDC LMS growth comparisons unless static tables are approved offline, S3 report attachments, Vademecum) and local printable PDFs (parent deliverables, consents, never leaked to Patient Hub or WhatsApp).
- **No automated diagnosis or prescribing:** Respect `AGENTS.md` and `srs.md` §6.2; any future weight-based dosing calculator or informative clinical alert remains gated on explicit `nightingale-api` decision approval.

## Dependency Order

```text
T01 (Cross-map NotebookLM research vs. P-20261126-01 & desktop-api-v1.3)
  └──► T02 (Record future UX surfaces as Propuesta UX / Pendiente in design-master-plan.md)
         └──► C01 (Review UX boundary & non-interference with Open Design)
                ├──► T03 (Record local-first, offline, sync & Hub checks per future block)
                └──► T04 (Create ordered Draft successor plan skeletons in tasks/)
                       └──► C02 (Final documentary verification & handoff)
```

## Task List

### Phase 1: Gap Mapping and Future UX Backlog

- [ ] **T01:** Map all NotebookLM clinical capabilities (Pediatrics, Dentistry, 3 Additional Ideas, 4 Deepening Lines, Agenda–Clinical synergy) against `P-20261126-01-open-design-desktop` (`C11`/`C12`), `c01-contract-differences.md`, and `desktop-api-v1.3.md`, separating active `C11`/`C12` contract blockers from post-Open-Design desktop backlog.
- [ ] **T02:** Document the post-Open-Design UX surfaces in `docs/design-master-plan.md` strictly labeled `Propuesta UX` / `Pendiente` (3-layer odontogram, 6-point periodontogram, 5-phase + Plan A/B/C care comparison, session & dental lab traceability, systemic safety cross-check panel, neurodevelopment milestones/questionnaires, corrected gestational age, assisted weight-based dosing UI, printable parent deliverables, sub-specialty views, odontopediatría, and Agenda $\leftrightarrow$ Clinical suggestion prompts).

### C01: UX Scope and Open Design Non-Interference Review

- [ ] Review T01–T02 with the user to confirm zero overlap with `P-20261126-01-open-design-desktop` (`T05–T45`) and accurate separation of `Propuesta UX` vs. approved Open Design requirements.

### Phase 2: Architecture Checks and Dependency-Ordered Draft Plans

- [ ] **T03:** Document the `tasks/README.md` architecture checks (component owner, Rust use case, SQLite local state, offline guarantees, sync/contract dependency on `nightingale-api`, and Hub/Vademecum exclusions) for each future clinical block in `docs/technical/components/clinical-records.md` (future scope section) or a dedicated specification draft.
- [ ] **T04:** Prepare dependency-ordered `Draft` follow-up plan entries/skeletons (without modifying active plans or writing code): (1) `C11`/`C12` contract-uplift consumer plan once `nightingale-api` exports missing pediatric/template endpoints, (2) Desktop clinical-documents consumer plan (after `nightingale-api/P-20261117-04`), and (3) Advanced Pediatrics, Dentistry, and Cross-Specialty expansion plans.

### C02: Final Documentary Alignment Review

- [ ] Verify relative links, `git diff --check`, and `git status --short` (docs/planning files only); present the alignment package for user review.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Research items accidentally expand active `P-20261126-01` tasks (`T31–T36`) | High | Keep active `C11`/`C12` strictly bound to `c01-contract-differences.md` and tag everything else as post-Open-Design `Pendiente`. |
| Desktop docs assume API contracts not yet exported by `nightingale-api` | Medium | Cross-reference `nightingale-api/tasks/P-20261206-01-specialty-clinical-research` and mark API export as hard prerequisite. |
| Offline expectations conflict with online-only LMS growth or S3 attachments | Medium | Document explicit offline vs. online boundary per block under T03 before any Rust/SQLite plan is drafted. |

## Open Questions

- Should `C11`/`C12` API contract gaps (talla/longitud, perímetro cefálico, 4 curvas OMS completas, `specialty="pediatrics"`, catálogo de plantillas) be addressed in `nightingale-api` concurrently while `P-20261126-01` progresses through `C02–C10`, or deferred until `C10`?
- For future offline usability, should OMS/CDC/Fenton reference tables stay online-only in `nightingale-api` or eventually be bundled as verified read-only static assets in the desktop app?
