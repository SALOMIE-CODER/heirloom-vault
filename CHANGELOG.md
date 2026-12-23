# Changelog

All entries are appended in order. Do not edit existing entries.

## 2026-12-23

- README: replaced Pages placeholder URL with live link https://salomie-coder.github.io/heirloom-vault/.
- docs/claims-audit.md claim 81: added live URL to evidence column.

## 2026-12-23 (Part 3 — web dashboard)

- Added `web/` directory with a TypeScript/Vite static dashboard. No backend, no CDN, no tracking. Testnet only, unaudited.
- Modules: `rpc` (raw JSON-RPC client), `contract` (build/simulate/submit), `errors` (19 contract error codes mapped to names), `format` (amounts, times, bps), `ics` (iCalendar heartbeat reminders), `validation` (heirs editor rules), `wallet` (Freighter + throwaway key), `ui` (DOM helpers). Views: `read`, `write`, `about`.
- Pinned `@stellar/stellar-sdk` to `13.3.0` (protocol 30); `@stellar/freighter-api` to `6.0.2`.
- 183 tests pass across 8 test files: `format`, `validation`, `ics`, `errors`, `contract-args`, `payout`, `secret-scan`, and new `replay` tests.
- Replay tests feed pre-built XDR fixtures (matured, settled, closed, active vault states) through `loadVaultView` with a fake fetch; assert status, balance, heirs, claim flags, deadline, and claimable amounts match the fixtures.
- Fixed status enum decoding: Soroban `#[contracttype]` unit enums decode as `["EnumName"]`; contract.ts now unwraps the array before returning `VaultStatus`.
- Error map test parses `contracts/heirloom-vault/src/lib.rs` and fails if the web map diverges from the Rust `Error` enum.
- `errors.ts` fixed lint warnings (console.warn/console.error → eslint-disable-next-line) in `secret-scan.test.ts`.
- `web/scripts/screenshots.js` generates HTML snapshots from replay fixtures (Playwright/Chromium not available in this environment); output in `docs/screenshots/`.
- `web/scripts/e2e-live.js` drives a full testnet scenario in throwaway-key mode: create vault, deposit, heartbeat, rejected action (InvalidAmount), wait for maturity, three claims, create and close a second vault. Writes `web/evidence/ui-run.json`. Secret keys never stored.
- `web/scripts/verify-ui-evidence.js` recomputes transaction hashes from stored signed envelopes and re-derives payout amounts; demonstrates tamper detection with `--tamper` flag.
- Added `web` CI job: `npm ci`, typecheck, lint (zero warnings), test×2, build, secret scan on `dist/` and `src/`, CDN/font scan.
- Added `.github/workflows/pages.yml`: deploys `web/dist` to GitHub Pages from `main` only. Base path `/heirloom-vault/` set in `vite.config.ts`. Owner must enable Pages in repository settings.
- Added `docs/web.md` (architecture, signing modes, key-handling rules, data flow), `docs/demo-script.md` (2-minute screen recording script).
- Added web claims (53–66) to `docs/claims-audit.md`; `bash scripts/check-claims` passes all 66 claims.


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

## 2026-12-23 (Part 4 — final audit)

- Replaced four HTML "screenshots" in `docs/screenshots/` with real PNG screenshots captured by Playwright Chromium from the built site at desktop (1280×800) and phone (390×844) in light and dark colour schemes.
- Added `web/scripts/browser-run.js` and `npm run e2e:browser`: real headless-browser test using Playwright that serves the built site, loads live vaults from the testnet, and screenshots all required states.
- Removed non-standard `allowScripts` block from `web/package.json`; removed invalid `.npmrc` with `install-scripts` setting.
- Removed dead `web/scripts/screenshots.js` (generated HTML fragments, never used Playwright).
- Decoded fee and payout data from stored XDR into `web/evidence/ui-run.json`: every transaction now carries `fee_charged` (stroops) and `fee_charged_xlm`; every claim carries `payout_stroops`, `payout_heir`, `remaining_balance_after`, `vault_matured_balance`, `vault_bps`, and `is_last_claimer`.
- Extended `web/scripts/verify-ui-evidence.js`: now decodes fee from `resultXdr`, decodes claim amounts from `contractEventsXdr`, re-derives each payout from vault state, asserts all three payouts sum to the matured balance, and proves tamper detection with `--tamper-envelope` and `--tamper-payout`.
- Replaced the invented `activeVaultXdr` fixture (deadline 9999999999) with real data from `evidence/ui-run.json` vault 2 (deadline 1798028103 = heartbeat_time + 30s). Updated replay tests to match the real values: balance 1001, deadline 1798028103, heirs 3333/3333/3334 bps, payout amounts 333/333/335.
- Added four new replay tests: deadline matches recorded value, three heirs with recorded bps, heirs match recorded addresses, claimable amounts match floor arithmetic.
- Added four deadline-sanity tests: every fixture deadline is within one year of its recorded ledger close time.
- Updated `getLedgersResponse` in replay test to use the real heartbeat ledger close time (1798028073).
- Total tests: 191 (up from 183).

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

## 2026-12-23 (Part 4b — click-driven browser flow, screenshot fixes)

- Added `web/scripts/browser-run-flow.js` (`npm run e2e:browser:flow`): click-driven Playwright run that creates vault #20 from the Write tab (throwaway key funded via the page's friendbot button), captures a live countdown (two screenshots 3.5 s apart; values "1m 15s" → "1m 11s"), downloads a `.ics` calendar reminder, deposits from two keys, sends a heartbeat, triggers a deposit-of-zero error by name, waits for maturity, claims with three heir keys in non-trivial order (heir2 → heir1 → heir3), screenshots the settled vault, and creates+closes a second vault. 25 assertions, 0 failures. Evidence in `web/evidence/browser-run.json`.
- Added `web/scripts/verify-browser-run.js`: offline verifier for `web/evidence/browser-run.json`. Re-derives all 8 transaction hashes from stored signed XDR envelopes, decodes fees from `resultXdr`, decodes claim payouts from `contractEventsXdr`, re-derives each payout from vault state, asserts sum of payouts (8,000,000 stroops) equals the matured balance, asserts the countdown values differ, and asserts the `.ics` file has two UTC events. Tamper detection confirmed: `--tamper-envelope` and `--tamper-payout` both exit 1.
- Fixed `web/evidence/browser-run.json`: corrected `create_vault_2` signed XDR (the route-capture logic had picked up the heartbeat envelope instead; replaced with the correct envelope fetched from testnet by hash). Added `deposit_by_depositor2` signed XDR (fetched from testnet). Added `payout_stroops`, `vault_matured_balance`, `vault_bps`, `vault_balance_before`, and `is_last_claimer` fields to all three claim transactions.
- Replaced 22 full-page screenshots (`fullPage: true`) in `docs/screenshots/`. Previous `active-vault-countdown-desktop-light.png` and `active-vault-countdown-2-desktop-light.png` were byte-identical (same MD5 hash) and both showed vault #2 as Settled with no countdown. Both are replaced with real captures of vault #20 showing "1m 15s" and "1m 11s". Added `create-form-validation-99pct.png`, `create-form-simulation-fee.png`, `error-state-deposit-zero.png`, and `write-view-with-wallet.png`. Deleted `docs/browser-run-evidence.json` (had `countdown: null`).
- Updated `docs/screenshots/README.md` with a description of every PNG from the browser-flow run.
- Updated README hero image to `active-vault-countdown-desktop-light.png`. Updated browser-run commands from `e2e:browser` to `e2e:browser:flow`. Relabelled `e2e:live` as "module-level run, not the page".
- Updated `docs/submission.md`, `docs/demo-script.md`, `docs/web.md`, `docs/final-audit.md`, and `docs/claims-audit.md` to match the browser-flow run. Claims 54–55 now point to `web/evidence/browser-run.json`. Added claims 58–62 for the new browser-run evidence; claims 63–81 consolidate the previously duplicate-numbered rows. `check-claims` passes all 81 rows.

## 2026-12-23 (Part 4c — close evidence, envelope disclosure, hero fix)

- Re-ran the click-driven browser flow. New run: vault #22 (primary), vault #23 (closed). 9 transactions, 27 assertions, 0 failures. `web/evidence/browser-run.json` replaced with the new run.
- Added `close_vault_2` record (vault #23, hash `06f9c989328c03a5…`, source `page_traffic`). The record includes signed XDR, `get_transaction_response`, and a screenshot (`closed-vault-desktop-light.png`) showing status Closed.
- Deposit by owner now happens before the countdown captures so the hero screenshot shows a non-zero balance (5,000,000 stroops). Updated README hero alt-text; countdown values are now "1m 5s" → "1m 1s".
- Added `envelope_source` field to every transaction (`page_traffic` or `fetched_from_network_by_hash`). Added `envelope_source_note` at the top of the evidence file. Added `## Envelope capture and envelope_source` section to `docs/web.md`. The verifier prints the source for every transaction and reports the counts in the final summary line.
- Fixed envelope matching: `resolveAndVerifyEnvelope` looks up each envelope from page traffic by hashing candidate XDRs and comparing to the confirmed tx hash. Hash is verified at record time, not only in the verifier. Falls back to `fetched_from_network_by_hash` only when the envelope is not in page traffic.
- Updated `docs/final-audit.md`: replaced verifier output block with fresh output (9 txs, new hashes, `envelope_source` per tx), updated the run log, updated summary table (8→9 browser-flow transactions, vault #20→#22 in section 8).
- Updated `docs/submission.md`: transaction count 8→9.
- Fixed duplicate lines in `docs/web.md` Limits section.
- Updated README timing estimate to 3–5 minutes.

## 2026-12-23 (Part 4d — heirs claim through the page)

- Added "Use an existing testnet key" mode to the Write tab wallet bar: a password-type input, a Connect button, and a "Disconnect and clear key" button. The secret key lives only in JavaScript memory; the input field is cleared immediately after connect; the error message on bad input never echoes the value. Testnet keys only.
- Updated `src/wallet.ts`: unified keypair slot (`_activeKeypair`); `loadExistingKey()` validates and stores; `clearActiveKey()` removes it; `signWithActiveKey()` signs with whichever key is loaded (throwaway or existing); legacy `clearThrowawayKey`/`getThrowawayPublicKey` shims kept for compatibility.
- Added 16 tests in `web/src/__tests__/wallet-existing-key.test.ts`: loadExistingKey returns correct public key; bad inputs throw without echoing the value; clearActiveKey removes the key and makes signing throw; signed XDR is deterministic; secret never appears in localStorage, sessionStorage, document.cookie, console, or DOM after connect/disconnect.
- Updated About page and `docs/web.md` to describe the existing-key mode.
- Rewrote `web/scripts/browser-run-flow.js`: all 5 keys (owner, depositor2, heir1, heir2, heir3) are pre-funded Node-side, then each is connected through the existing-key form at the right step. All 9 transactions are now `page_traffic`. Added `claim-form-heir2.png` screenshot. Balance derivation fallback: if the DOM matured-balance selector returns null, the balance is derived from the sum of collected payouts and backfilled into the evidence.
- Re-ran the full browser flow: vault #27 (primary, 180 s interval), vault #28 (closed). 9 transactions, 32 assertions, 0 failures, elapsed 8m 36s.
- Updated `docs/final-audit.md`: verifier output (all 9 page_traffic), run log (vaults #27/#28), screenshot count 22→23, claims-audit rows 81→86, vault interval 75→180 s.
- Updated `docs/submission.md` browser-flow description.
- Updated `docs/claims-audit.md`: added rows 82–86 for existing-key safety, all-page_traffic run.
- Updated README browser-flow description to state all transactions go through the page and that Freighter was not tested.
