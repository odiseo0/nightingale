# T08: Backend documentation and synthetic evidence

Date: 2026-11-24. Status: complete. Depends on T07 (done).

## What was delivered

- `docs/technical/components/vademecum.md` (new, Spanish, matching the other component guides): responsibility and hard limits (no persistence/Outbox/sync/cache, no clinical permission, no patient, no clinical effect), the shared owner/assistant access rule, the refresh + session-gate + denial lifecycle, the four routes and commands with their exact query contract, safe identifier encoding (including the dot-segment rejection rationale), the stable error inventory (503 ≠ empty page), the lossless DTO guarantees, the TypeScript client boundary, and the focused test command. It states explicitly that no screens exist, that URLs are data, and that real API/OIDC verification (V05) is pending opt-in.
- `docs/README.md`: the component guide is listed, and the stale sentence "no tiene consumidor de escritorio" now reflects the delivered backend reader with real verification still pending.
- `README.md`: the vademecum paragraph now states the backend reader (four typed IPC commands + TypeScript client) exists, while the future screen obligations are unchanged.
- `docs/operations/development.md`: added the focused `tests::components::vademecum` command and an explicit note that the real opt-in vademecum test does not exist yet and loopback does not substitute it.

## Claims check

No guide claims screens, visual accessibility, cache, a thirteenth clinical permission, production readiness, or executed real integration. V01/V03/V04 point at the contract/loopback/IPC evidence (evidence-t02…t07); V02 is described as DTO-only; V05 is marked pending.

## Verification results

| Check | Result |
|---|---|
| Documentation links | All new/edited links resolve to existing files |
| `pnpm quality` | Passes |
| `git diff --check` | Clean |
| No-persistence statement vs code | Matches the T06 static scan and full-database tests |

## Skills applied

- `$minimal-code`: documentation only; three one-line/one-paragraph edits instead of rewriting existing guides.
- `$docs-first-framework-code`: not applicable.
