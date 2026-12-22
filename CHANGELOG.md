# Changelog

All entries are appended in order. Do not edit existing entries.

## 2026-12-22

- Initial implementation: `HeirloomVault` contract with `init`, `create_vault`, `deposit`, `heartbeat`, `withdraw`, `close`, `claim`, `get_vault`, `status`, `time_left`, `claimable`, and `bump`.
- Full offline test suite covering success paths, every error case, auth checks, boundary conditions, rounding rule, and a property-style randomised test.
- `docs/design.md`: function descriptions and all design decisions.
- `docs/threat-notes.md`: threat model covering key loss, timing, storage expiry, and admin-less design.
- CI workflow: fmt, clippy, test, wasm build.
