# Evidence T44 · Integración nativa, calidad y migraciones

## Comprobaciones ejecutadas

- `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check`: **0** diferencias de formato.
- `cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets --locked -- -D warnings`: **0** advertencias, **0** errores.
- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked`:
  - `nightingale_lib` unit tests: **500 passed; 0 failed; 10 ignored**.
  - `tests/core_persistence.rs`: **5 passed; 0 failed** (verifica migración a `user_version = 14`, rollback transaccional y persistencia tras reapertura).
  - Doc-tests: **1 passed; 0 failed**.
