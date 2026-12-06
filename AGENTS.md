# Nightingale Project Rules

## Project

Nightingale helps doctors and specialists manage appointments, contact patients, and reduce missed visits. The first version serves independent practices and their assistants. Support for clinics with many doctors or sites comes later.

## Source of truth

[Open Design](./design-reference/open-design/prototype-v2/index.html) is the approved visual reference for Agenda, Pacientes including the clinical record, and all seven Configuración sections. DESIGN.md, DESIGN-RULES.md, and design-system/ cover details the reference leaves open. The design-prototype/ folder is historical. Product permissions, persistence and API rules continue to apply.

The [Master Plan](./docs/master-plan.md) is the project source of truth.

The [Patient Hub Master Plan](./patient-hub-docs/Master-Plan.md) is the source for the Hub scope agreed on 2026-11-14. Its [documentation index](./patient-hub-docs/README.md) replaces the initial Hub specification. The Hub includes public sites for independent doctors and clinics in its first version; this does not add full clinic management to the desktop.

The [Design and Interface Master Plan](./docs/design-master-plan.md) is the approved source of truth for UI/UX, including surfaces, flows, components, interface states, accessibility, frontend rules, and derived design plans. Its approval does not authorize design or implementation work by itself.

The [Nightingale API contract copy](./docs/contracts/api-v1/nightingale-api.md) is the current state of Nightingale API (contract v1, model revision `api-v1.3`, cut 2026-12-06; 168 paths, 323 schemas, 120 batch actions [15 online-only] and 45 sync projections). The bundle was generated with the official exporter from API HEAD `7ede8abf138814947ebdb6617daf830429373b1d` (`Implement clinical documents (P-20261117-04-clinical-documents)`) via `.tmp/contracts-review-20261206` (identical JSON bodies and `sourceSha256=00162f4f4b42e25933cd434296d773eb6fb621870231fa2585747eb3398b8bde`, updated `sourceHead`). Its JSON artifacts (`openapi.json`, schemas, `capabilities.json`, `manifest.json`) are generated and fixed: do not edit them by hand. A contract update arrives as a complete new export copied from the `nightingale-api` repository, never as a local edit. Any change that interacts with Nightingale API must read this contract first. The portable guide still contains older stage 1 and 2 narrative; the generated JSON is authoritative for the current catalog and shapes. Clinical documents are now imported in the contract and planned in `tasks/P-20261206-02-clinical-documents-desktop/` (Draft; not yet implemented in Rust/SQLite/React); billing, subscriptions, and operator routes remain outside desktop scope. Follow the [contract update runbook](docs/contracts/README.md) for every later import.

- Read the relevant parts before plans, design choices, or product code changes.
- Run desktop use cases in Rust and save local data in SQLite. Local work must not need HTTP. Rust sends complete operations to Nightingale API over HTTPS and receives approved changes. Do not give the desktop SQL access or PostgreSQL credentials. Do not share database files between devices.
- Keep domain rules free of framework and storage code. React calls specific Rust commands through Tauri; React does not run SQL or hold cloud secrets.
- Keep appointment status separate from sync status. A local booking stays pending until Nightingale API confirms its PostgreSQL transaction. The API must check access, versions and shared rules even if Rust has checked them. Save the effect, prior-operation result, audit record and change record in one transaction.
- Patient Hub has a public site and lets patients view and act on an existing appointment. It has a web interface in its own repository; Nightingale API owns all server functions, public reads, appointment access, policy and requests. Public reads need no patient account and return only data meant for publication. Patients cannot book appointments or mark a no-show. They can confirm, cancel under the policy and request a new time without reserving it. Rust consumes Nightingale API and keeps its local view; no separate Hub API or database exists in the target design.
- Keep the last valid local permissions while offline. Permission changes need an authorized online operation. Check permission versions and revocations on reconnect; a client timestamp alone cannot prove that a change was allowed.
- Keep three projects in separate repositories: Nightingale (desktop), Nightingale Patient Hub (web interface), and Nightingale API (Python/FastAPI, all Hub server functions, sync and shared transactions). Nightingale API also owns reminder, n8n integration and data-processing modules and workers. Run external work after commit; do not wait for it in a sync transaction. n8n is an external tool. Do not add cloud servers or web apps to this repository. The patient-hub-docs folder holds documents only until an explicit move to the Hub repository.
- Include the API v1.3 clinical record stages 1, 2 and 3 in the desktop target, under per-section permissions and local-first rules. Stage 3 includes declared medication, care plans, diagnostic reports/results with private attachments, specialty templates/records, dentistry, and online individual series/growth using the `measurements` permission; there is no published `clinicalAnalytics` permission. Keep automated diagnoses, medical decision support, electronic/digital signatures, pharmacy/lab electronic networks, automatic result extraction, laboratory integrations and general clinical analytics outside this scope. Do not expose clinical content through the Hub, messaging, public search, or operational/public analytics.
- Include the Venezuelan vademecum as an authenticated, online-only, read-only desktop target through the four `A/vademecum` GET routes. It is a global reference catalog, not patient-declared medication or a thirteenth clinical permission. Do not add it to SQLite, Outbox, snapshots, delta or SSE, and do not turn its content into prescriptions, recommendations, interactions or alerts. Preserve its catalog context, sources, provenance and medical/review notices. A later implementation plan must name the Rust remote-read and React owners; no vademecum consumer exists yet.
- Include printable clinical documents (prescriptions with pharmacy/patient copies and diagnostic orders with handwritten paper signature, immutable snapshots, private PDF, and minimal verification QR) in the desktop target once Nightingale API publishes their contract (`P-20261117-04-clinical-documents`) and a desktop implementation plan is approved. Enforce explicit per-document/professional permissions (never inferred from `notes` and never creating declared medication, dispensation, or lab integrations); keep electronic signatures and pharmacy/lab network transmission outside scope.
- The current foundation covers desktop development on Windows, macOS, and Linux. Web services need later plans; their absence does not block this foundation.
- A direct user request can change the spec. If a request conflicts with it and does not clearly replace it, state the conflict before implementation.
- Do not edit the spec as a side effect of code work. Change it only when the user asks or approves a spec change.

## Project workflow

- For each plan, name the native use case, component owner, local data, offline path, sync contract, and any cloud exception. Use the [planning checks](tasks/README.md#architecture-checks-for-each-plan). Define shared contracts before tasks run in parallel. Do not make a cloud API a prerequisite for native domain work.
- For a feature, broad change or work that spans parts of the app, use `$planning-task-breakdown` before implementation.
- Skip that skill for a small change with clear scope, or when an approved plan already defines the task.
- Before any code change, use `$minimal-code` after tracing the real flow. Stop at the first valid option: no change, reuse, standard library, native feature, installed dependency, one clear line, or minimum new code.
- For framework or library API code, use `$docs-first-framework-code`. Detect installed versions, use the exact official documentation page, and cite it in the handoff.
- Planning may change only planning files. Do not change product code while making the plan.
- Follow the plan and task names in `tasks/README.md`. Store each plan under `tasks/<plan-id>/` as `plan.md` and `todo.md`, unless the user names an external tracker.
- Do not start implementation until the user reviews and approves the plan.
- During implementation, work on one approved task at a time unless the approved plan names independent parallel tasks. Run each task's checks and update its checklist. Keep user review at each checkpoint.
- Preserve user work. Never replace an incomplete plan for different work without a direct choice from the user.

Available project skills:

- `$planning-task-breakdown`: Write a small, ordered, testable implementation plan and task list before broad work.
- `$docs-first-framework-code`: Verify framework and library code against version-matched official documentation and cite each non-trivial pattern.
- `$minimal-code`: Find the smallest correct change, fix root causes, avoid unneeded code, and keep comments and spacing useful.
- `$code-review`: Review code
- `$laws-of-ux`: Some additional Design Rules for UX

## Documentation

Project:

- [Master Plan](./docs/master-plan.md)
- [Design and Interface Master Plan](./docs/design-master-plan.md)
- [Nightingale API contract copy](./docs/contracts/api-v1/nightingale-api.md)
- [Three projects and sync API](docs/decisions/transactional-sync-three-projects.md)
- [Nightingale API specification](docs/specifications/nightingale-api.md)
- [Patient Hub documentation](patient-hub-docs/README.md)
- [Patient Hub technical specification](patient-hub-docs/especificacion-tecnica.md)
- [Plan and task naming rules](tasks/README.md)

Core tools:

- [Rust documentation](https://doc.rust-lang.org/)
- [Tauri 2 documentation](https://v2.tauri.app/)
- [React documentation](https://react.dev/reference/react)
- [TypeScript documentation](https://www.typescriptlang.org/docs/)
- [Vite guide](https://vite.dev/guide/)
- [SQLite documentation](https://www.sqlite.org/docs.html)
- [PostgreSQL documentation](https://www.postgresql.org/docs/)
- [Git documentation](https://git-scm.com/doc)

Agent workflow:

- [Codex guide for `AGENTS.md`](https://developers.openai.com/cookbook/examples/gpt-5/codex_prompting_guide#using-agentsmd)

Use the specification to select the right tool. Check current official documentation before using an API whose details can change.
