# Changelog

All entries are appended in order. Do not edit existing entries.

## 2026-12-22 (Part B — live run)

- Deployed contract to Stellar testnet: `CA4QAKNVJPTO27F4TYB4NHCRG24TXMC3DPGCRIT4J6U6HPW35YAO47BU`.
- Ran all 10 demo scenarios; evidence written to `evidence/run.json`.
- Generated `docs/live-proof.md` from the evidence.
- Added `scripts/demo.sh`: one-command testnet demo (build, fund, deploy, init, 10 scenarios, evidence).
- Added `verify-evidence/`: offline evidence verification (7 tests, no network required).
- Added `docs/claims-audit.md` and `scripts/check-claims`: every factual claim mapped to code/test/evidence.
- Updated README with live contract id, transaction hashes, explorer links, and "How to run" section.
- Fixed `verify-evidence` tests to skip gracefully when `evidence/run.json` is absent.

## 2026-12-22 (Part A — fixes)

- A1: Committed `Cargo.lock`; removed it from `.gitignore` for reproducible builds.
- A2: CI now runs on all branches and pull requests; pinned Stellar CLI download to sha256 `3b63e324...`; added claims-check step.
- A3: Documented `init` authorization risk in `docs/threat-notes.md`; demo script deploys and inits in the same run and verifies the second init fails.
- A4: Documented that `get_vault`, `status`, and `claimable` extend storage TTL in `docs/design.md` and in the function doc comments.
- A5: Added `test_claimable_sum_equals_balance`: verifies sum of `claimable()` equals vault balance for balances 10,000, 9,999, and 100,001 in both claim orders.
- A6: Lowered `EXTEND_TO_LEDGERS` to 17,280 (1 day) after observing that extending to `maxEntryTtl` (3,110,400) costs ~6,396 XLM per new-entry call on testnet (protocol 30); documented observed cost and network settings in `lib.rs` and `docs/design.md`.

## 2026-12-22

- Initial implementation: `HeirloomVault` contract with `init`, `create_vault`, `deposit`, `heartbeat`, `withdraw`, `close`, `claim`, `get_vault`, `status`, `time_left`, `claimable`, and `bump`.
- Full offline test suite covering success paths, every error case, auth checks, boundary conditions, rounding rule, and a property-style randomised test.
- `docs/design.md`: function descriptions and all design decisions.
- `docs/threat-notes.md`: threat model covering key loss, timing, storage expiry, and admin-less design.
- CI workflow: fmt, clippy, test, wasm build.: `HeirloomVault` contract with `init`, `create_vault`, `deposit`, `heartbeat`, `withdraw`, `close`, `claim`, `get_vault`, `status`, `time_left`, `claimable`, and `bump`.
- Full offline test suite covering success paths, every error case, auth checks, boundary conditions, rounding rule, and a property-style randomised test.
- `docs/design.md`: function descriptions and all design decisions.
- `docs/threat-notes.md`: threat model covering key loss, timing, storage expiry, and admin-less design.
- CI workflow: fmt, clippy, test, wasm build.
