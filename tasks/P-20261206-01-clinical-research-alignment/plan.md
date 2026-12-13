# P-20261206-01-clinical-research-alignment: Align Specialty Clinical Modules with Desktop Architecture

**Status:** Completed (C01–C02 accepted by user on 2026-12-11)
**Created:** 2026-12-06
**Updated:** 2026-12-11
**Task list:** [todo.md](todo.md)

## Overview

Align the `nightingale` desktop repository with the upstream domain consolidation in `nightingale-api` ([P-20261206-01-specialty-clinical-research](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/tasks/P-20261206-01-specialty-clinical-research/plan.md)) derived from the NotebookLM clinical research (*Arquitectura del Software Médico Nightingale* — Pediatrics, Dentistry, 3 Additional Ideas, 4 Deepening Lines, and Agenda–Clinical synergy).

This alignment formalizes two core product principles for the desktop app:

1. **Complete, account-activatable clinical modules (not form templates):** Pediatrics (chronological/preventive paradigm) and Dentistry (topographic/sequential paradigm) are designed as full clinical domain modules with longitudinal state, calculations, keyboard-first ergonomics, and safety signals—serving our first real users (a pediatrician and a dentist). Each account activates only the specialty/sub-specialty modules it uses (a dentist sees Dentistry; a pediatrician sees Pediatrics; Odontopediatría composes both on the shared clinical record core; deactivating a module hides active capture while keeping historical data read-only).
2. **Reusable Desktop Specialty Module Playbook:** Establish the desktop architecture, UX, offline/sync, and clinical verification precedent so future specialties and sub-specialties follow one disciplined pattern.

This plan is **documentation-and-planning only**. Its acceptance checkpoints (`C01`–`C02`) depend on user review alongside `C01`–`C02` of `nightingale-api/P-20261206-01-specialty-clinical-research`, and it produces no React, Rust, SQLite, CSS, or `docs/contracts/api-v1/` edits. It preserves the completed/approved baselines [P-20261126-01-open-design-desktop](../P-20261126-01-open-design-desktop/plan.md) (`C02–C15` implemented and verified on Windows), [P-20261206-02-clinical-documents-desktop](../P-20261206-02-clinical-documents-desktop/plan.md) (`Completed`), [P-20261206-03-vademecum-desktop-ui](../P-20261206-03-vademecum-desktop-ui/plan.md) (`Completed`), [P-20261123-01-clinical-stage-3](../P-20261123-01-clinical-stage-3/plan.md), and [P-20261123-02-vademecum-online](../P-20261123-02-vademecum-online/plan.md).

## Source of Truth

- [AGENTS.md](../../AGENTS.md) and [tasks/README.md](../README.md) (including architecture checks §§94–111).
- [docs/master-plan.md](../../docs/master-plan.md), [docs/srs.md](../../docs/srs.md), and [docs/technical-architecture.md](../../docs/technical-architecture.md).
- [docs/design-master-plan.md](../../docs/design-master-plan.md) (§1 no-backlog rule; §2 normative labels `Propuesta UX` and `Pendiente`, Open Design precedence, and §35 future surfaces).
- [docs/specifications/desktop-api-v1.3.md](../../docs/specifications/desktop-api-v1.3.md) and pinned [API contract bundle](../../docs/contracts/api-v1/nightingale-api.md).
- [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) (deliverable of T01/T03/T04).
- [P-20261126-01-open-design-desktop/c01-contract-differences.md](../P-20261126-01-open-design-desktop/c01-contract-differences.md) (`C11`/`C12` contract gaps) and `P-20261126-01` evidence (`evidence-t31/t33/t34/t35/t36/t45`).
- Upstream domain consolidation in `nightingale-api` ([P-20261206-01-specialty-clinical-research](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/tasks/P-20261206-01-specialty-clinical-research/plan.md) and [docs/specialty-clinical-domains.md](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/docs/specialty-clinical-domains.md)).

## Architecture Decisions

- **Per-account module visibility and isolation:** Desktop navigation, quick actions, and capture views expose only the specialty/sub-specialty modules enabled for the active account, while preserving read-only access to historical clinical records if a module is later deactivated.
- **Preserve Open Design v2 and `design-master-plan.md` §1 compliance:** Keep `P-20261126-01-open-design-desktop` (`C01–C15`) intact. New specialty UX surfaces enter `docs/design-master-plan.md` (§35) strictly as conceptual `Propuesta UX` / `Pendiente` surface descriptions—never backlog, priorities, or implementation order (which belong in `tasks/` and `docs/specifications/specialty-clinical-modules.md`).
- **Single contract owner:** Do not invent HTTP shapes or edit `docs/contracts/api-v1/`. Desktop implementation slices consume official exports from `nightingale-api`.
- **Local-first ergonomics and offline resilience:** Explicitly design for real consultation speed (keyboard-first capture for odontogram/6-point periodontogram; age-contextual Pediatric well-child flow), SQLite + Outbox durability across restarts, and optional verified static SHA-256 LMS tables for offline Pediatric growth rendering once `SC-O06` is approved in `nightingale-api`.
- **Weight-based dosing vs. Vademecum separation:** Vademecum (`src/features/vademecum/`) remains strictly a read-only reference guide; its doses are never treated as automated truth or auto-populated into prescriptions. The Pediatric / Pediatric-Dentistry arithmetic dosing calculator (`mg/kg/day → ml`, adult max ceiling warning, `0.5 ml` rounding, bottle count) is clinician-entered, transparent, editable, and explicitly confirmed before issuing through `clinical_documents`.
- **No automated diagnosis and strict Hub/WhatsApp clinical exclusion:** Respect `AGENTS.md` and `srs.md` §6.2; safety cues (channel crossing, milestone regression, live-vaccine spacing, dental systemic cross-check) remain informative clinician-confirmed signals, and clinical content never leaks to Patient Hub or WhatsApp.

## Dependency Order

**Hard prerequisite:** `nightingale-api/P-20261206-01-specialty-clinical-research` **`C02` accepted** for final desktop checkpoint closure. Execution is strictly sequential:

```text
Prerequisite: nightingale-api/P-20261206-01 docs/specialty-clinical-domains.md
  └──► T01 (Cross-map domains vs. current desktop baseline & Extend-vs-New matrix)
         └──► T02 (Record conceptual UX surfaces as Propuesta UX / Pendiente in design-master-plan.md §35)
                └──► C01 (Review UX boundary, §1 compliance & per-account module isolation)
                       └──► T03 (Draft docs/specifications/specialty-clinical-modules.md: arch checks + testing/verification)
                              └──► T04 (Record dependency-ordered Successor Implementation Roadmap)
                                     └──► C02 (Final documentary verification & handoff)
```

## Task List

### Phase 0 (Desktop Alignment) · Gap Mapping and Future UX Surfaces

- [x] **T01:** Cross-map `nightingale-api/docs/specialty-clinical-domains.md` and the 12 NotebookLM sources against the current desktop baseline (`P-20261126-01` `C02–C15`, `P-20261206-02`, `P-20261206-03`, `c01-contract-differences.md`, and `desktop-api-v1.3.md`), recording the "Extend existing vs. New typed module" matrix and verified code gaps (`valid_tooth_fdi` `1..=5` parity bug in `dentistry.rs`, `pediatric-helpers.ts`, `specialty-helpers.ts`, account module gating) in [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) §2.
- [x] **T02:** Document the future specialty UX surfaces in [docs/design-master-plan.md](../../docs/design-master-plan.md) §35 strictly labeled `Propuesta UX` / `Pendiente` and compliant with §1 (conceptual surfaces only, zero backlog/priorities/tasks).

### C01: UX Scope, §1 Compliance, and Per-Account Isolation Review

- [x] Review T01–T02 with the user to confirm `docs/design-master-plan.md` §1 compliance, `Propuesta UX` / `Pendiente` provenance, Vademecum vs. dosing separation, and per-account module isolation. *(Accepted by user on 2026-12-11.)*

### Phase 0 (Desktop Alignment) · Architecture Checks, Clinical Verification, and Roadmap

- [x] **T03:** Create [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) §§3–4 covering all `tasks/README.md` §§94–111 architecture checks per module and the desktop clinical testing & verification strategy (oracle parity, offline/restart/permission matrix, keyboard/a11y, 6 timed scenarios).
- [x] **T04:** Record the dependency-ordered **Successor Implementation Roadmap Table** (Slices 1–4) in [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) §5 without creating premature empty `tasks/` folders or duplicating `P-20261206-02`.

### C02: Final Documentary Alignment Review

- [x] Verify relative links, `git diff --check`, and `git status --short` (docs/planning files only); deliver the alignment package for user review and selection of the first implementation slice (after `nightingale-api` `C02` acceptance). *(Accepted by user on 2026-12-11.)*

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `design-master-plan.md` §1 violated by adding backlog or task ordering | Medium | Kept §35 strictly to conceptual surface descriptions labeled `Propuesta UX` / `Pendiente`; slice order lives in `docs/specifications/specialty-clinical-modules.md` §5. |
| Desktop docs assume API contracts or `SC-Oxx` decisions not yet closed | High | Checkpoints `C01`–`C02` remain pending user acceptance alongside `nightingale-api/P-20261206-01` `C02`. |
| Vademecum UI accidentally coupled to automated dosing/prescribing | High | Enforced explicit boundary in §35.2 and `specialty-clinical-modules.md` §3.3: Vademecum stays read-only reference; dosing calculator requires clinician-entered parameters and confirmation. |
| Offline expectations conflict with online-only LMS growth or S3 attachments | Medium | Specified verified SHA-256 static LMS asset option under `SC-O06` and kept S3 imaging/attachments explicitly online-reauthorized. |

## Open Questions

- Should WHO/CDC/Fenton LMS reference tables be bundled as verified SHA-256 read-only static assets in the desktop binary (mirroring API authority) so Pediatric growth charts work offline during clinic outages?
- After Slice 1 (account module activation + `C11`/`C12` uplift + core anthropometry), which specialty slice do you want to implement first: **Slice 2 (Pediatrics)** or **Slice 3 (Dentistry)**?
