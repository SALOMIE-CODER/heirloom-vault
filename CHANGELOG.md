# Changelog

All entries are appended in order. Do not edit existing entries.

## 2026-12-23 (Part 2b — scenario 10 TTL fix and evidence rebuild)

- Fixed scenario 10 to read vault persistent entry and contract instance entry via raw `getLedgerEntries` before and after `bump`, recording real `liveUntilLedgerSeq`, current ledger, and TTL remaining. Removed the placeholder calculation that inferred TTL from creation time.
- Added `vault_live_until_before_bump`, `vault_live_until_after_bump`, `vault_ttl_remaining_before_bump`, `bump_result`, `le_before_raw`, `le_after_raw` fields to scenario 10.
- Added `ttl_readings_from_get_ledger_entries` test to verify-evidence: re-derives TTL remaining, checks bump result matches threshold logic, asserts raw `getLedgerEntries` responses are present.
- Updated `all_required_scenario_keys_present` to require the new scenario 10 fields.
- Deleted old `evidence/run.json` and `docs/live-proof.md`; ran demo end-to-end once; committed new evidence.
- Fixed live-proof.md TTL section to show actual `liveUntilLedgerSeq` readings from the ledger.

- Measured real resource fees for `create_vault` at four TTL values using `scripts/probe-ttl-cost.sh`. Results in `evidence/ttl-probe.json`:
  - EXTEND_TO=3,110,400 (network max): sim minResourceFee=1,968,128 stroops=0.1968128 XLM; ledger feeCharged=1,708,096 stroops=0.1708096 XLM; **accepted (SUCCESS)**
  - EXTEND_TO=3,110,399: same fees; **accepted (SUCCESS)**
  - Previous claims of "~6,396 XLM" and "~996 XLM" were unit errors (stroops mistaken for XLM); removed from all docs and code comments.
- Raised `EXTEND_TO_LEDGERS` from 17,280 to 3,110,400 (network `maxEntryTtl`); `EXTEND_THRESHOLD` from 8,640 to 1,555,200. Both accepted at normal cost (~0.17 XLM).
- Added `test_extend_to_ledgers_equals_network_max` to pin the constant; all 56 tests pass.
- Rewrote `scripts/demo.sh` to record, for every submitted transaction: unsigned XDR, signed XDR, raw `getTransaction` response (including `resultXdr` with `feeCharged`).
- Vault 1 funded with 1,003 stroops (odd, not divisible by 10,000); heirs 5000/3000/2000 bps; claim order heir2→heir1→heir3; heir3 (last) receives 202 (floor 200 + 2 dust).
- Added `already_settled` record (AlreadySettled #18) after all heirs have claimed.
- Scenario 10 records raw `simulateTransaction` response before bump, showing `liveUntilLedgerSeq` from `stateChanges`; honest note that threshold was not met for a fresh vault.
- Scenario 1 records raw `getLedgerEntries` response for the WASM code entry, proving the code exists on-chain.
- Rewrote `verify-evidence`: recomputes every tx hash from signed XDR using `stellar-xdr` crate; decodes `resultXdr` for SUCCESS; re-derives all payout amounts and floors; checks rounding properties; demonstrates one-byte-change tamper detection; network-free.
- Updated `docs/design.md`, `docs/threat-notes.md`, `docs/claims-audit.md`, `lib.rs`, `README.md` with measured fee figures and new constant; removed all unproven cost claims.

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
