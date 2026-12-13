# Nightingale Desktop — Agent Guide

Nightingale is a local-first clinical practice management & EHR desktop app (**Tauri 2 + Rust + SQLite + React 19/TypeScript**) syncing with Nightingale API.

## Code Navigation
- This repo is indexed by **CodeGraph** (`.codegraph/`): use `codegraph_explore` (MCP) or `codegraph explore "<query>"` before grep/reading files to trace symbols and IPC/domain call paths.

## Where to Read First
| Task | Read |
|---|---|
| Product goals, SRS & architecture | [docs/master-plan.md](docs/master-plan.md), [docs/srs.md](docs/srs.md), [docs/technical-architecture.md](docs/technical-architecture.md) |
| UI design, tokens & UX rules | [DESIGN.md](DESIGN.md), [DESIGN-RULES.md](DESIGN-RULES.md), [docs/design-master-plan.md](docs/design-master-plan.md) |
| API contracts & Rust components | [docs/contracts/README.md](docs/contracts/README.md), [docs/README.md](docs/README.md) |
| Clinical & specialty specs | [docs/specifications/specialty-clinical-modules.md](docs/specifications/specialty-clinical-modules.md), [Dentistry plan](tasks/P-20261213-02-dentistry-module-desktop/plan.md) |
| Active tasks & plan rules | [tasks/README.md](tasks/README.md), [CONTRIBUTING.md](CONTRIBUTING.md) |

## Skills (`.agents/`)
- **Any UI/UX page, component, or review:** [laws-of-ux](.agents/laws-of-ux/SKILL.md) (read alongside `DESIGN.md` & `DESIGN-RULES.md`)
- **Multi-file/feature planning:** [planning-task-breakdown](.agents/planning-task-breakdown/SKILL.md)
- **Implementation & bug fixes:** [minimal-code](.agents/minimal-code/SKILL.md)
- **Framework/library API work:** [docs-first-framework-code](.agents/docs-first-framework-code/SKILL.md)
- **Pre-merge/diff review:** [code-review](.agents/code-review/SKILL.md)

## Workflow & Domain Invariants
- Understand the product goal from `docs/` before designing or changing features; stop at checkpoints for user approval; never commit, push, or deploy without explicit user request.
- Local-first: Rust owns domain use cases and SQLite; React calls typed Tauri IPC commands. Keep accepted remote state separate from local `sync_outbox` intentions (`appointment_status != sync_status`), and keep normal background sync silent in UI.
- Offline ops validate locally; shared reservation/permission truth is confirmed by Nightingale API on sync.
- Clinical data is gated by the 12 `ClinicalPermissions` and never leaked to administrative search, messaging, or public Hub; no automated diagnoses, clinical decision support, or `billing` inside clinical modules (`Plan A/B/C` has zero prices/budgets).
- Visual judgment: light theme only; Montserrat (headings), Mulish (UI/body), Phosphor icons only; `tabular-nums` on numbers/dates; never rely on color alone for clinical meaning.

## Verification (Enforced by Tests)
- Frontend build: `pnpm build`
- UI, design-system & Rust-boundary checks: `pnpm test:ui`
- Rust suite (Windows MSVC): `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
