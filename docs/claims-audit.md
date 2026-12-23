# Claims audit

Every factual statement in the README and docs mapped to a code line, test, or evidence record.
Run `bash scripts/check-claims` to verify all references exist.

The table uses these reference formats:
- `path/to/file` — the file must exist in the repository
- `path/to/file:N` — the file must exist (line number is informational)
- `test::name` — a test function with that name must exist under `contracts/`
- `evidence:key` — a key with that name must appear in `evidence/run.json`

| claim_id | Claim | Reference |
|---|---|---|
| 01 | Contract holds many vaults identified by a u64 id | contracts/heirloom-vault/src/lib.rs:DataKey |
| 02 | `init` can only be called once; second call returns AlreadyInitialized | test::test_init_twice_errors |
| 03 | `create_vault` requires owner auth | test::test_create_vault_requires_owner_auth |
| 04 | `create_vault` enforces interval_secs >= min_interval_secs | test::test_create_vault_interval_too_short |
| 05 | `create_vault` requires 1–10 heirs | test::test_create_vault_no_heirs |
| 06 | `create_vault` requires shares sum to 10,000 | test::test_create_vault_bad_bps_sum |
| 07 | `create_vault` rejects duplicate heir addresses | test::test_create_vault_duplicate_heir |
| 08 | `create_vault` rejects owner as heir | test::test_create_vault_owner_is_heir |
| 09 | Anyone may fund a vault (deposit not restricted to owner) | test::test_deposit_by_third_party |
| 10 | Deposit after maturity fails with VaultMatured | test::test_deposit_after_maturity_errors |
| 11 | Deposit after close fails with VaultClosed | test::test_deposit_after_close_errors |
| 12 | `heartbeat` requires owner auth | test::test_heartbeat_requires_owner_auth |
| 13 | Heartbeat at deadline−1 succeeds | test::test_heartbeat_at_deadline_minus_one |
| 14 | Heartbeat at exactly deadline fails | test::test_heartbeat_at_deadline_exact_errors |
| 15 | `withdraw` does not reset the deadline | contracts/heirloom-vault/src/lib.rs |
| 16 | `withdraw` requires owner auth | test::test_withdraw_requires_owner_auth |
| 17 | Withdraw after maturity fails | test::test_withdraw_after_maturity_errors |
| 18 | Withdraw that empties vault leaves balance at zero | test::test_withdraw_empties_vault |
| 19 | `close` returns full balance to owner and marks vault closed | test::test_close_success |
| 20 | `close` requires owner auth | test::test_close_requires_owner_auth |
| 21 | After close, deposit/heartbeat/withdraw/claim all fail | test::test_all_calls_after_close_fail |
| 22 | `claim` requires heir auth | test::test_claim_requires_heir_auth |
| 23 | Claim before maturity fails with NotMatured | test::test_claim_before_maturity_errors |
| 24 | Claim at exactly deadline succeeds | test::test_claim_at_deadline_exact_succeeds |
| 25 | Double claim fails with AlreadyClaimed | test::test_double_claim_errors |
| 26 | Claim by non-heir fails with NotAnHeir | test::test_claim_non_heir_errors |
| 27 | Last claimer receives the rounding remainder | test::test_claim_rounding_three_heirs |
| 28 | Rounding holds regardless of claim order | test::test_claim_rounding_different_order |
| 29 | Sum of payouts equals matured balance exactly | test::test_property_random_vaults |
| 30 | claimable() sum = vault balance when one heir remains | test::test_claimable_sum_equals_balance |
| 31 | Two vaults are independent | test::test_two_vaults_independent |
| 32 | Invariant: contract token balance = sum of vault balances | test::test_invariant_holds_after_claims |
| 33 | Storage bump keeps vault readable after large ledger advance | test::test_bump_keeps_vault_readable |
| 34 | Contract was deployed on testnet | evidence:scenario_1 |
| 35 | Second init rejected with AlreadyInitialized on testnet | evidence:scenario_1 |
| 36 | Deposit by third party succeeded on testnet | evidence:scenario_3 |
| 37 | Heartbeat advanced deadline on testnet | evidence:scenario_4 |
| 38 | Claims summed to matured balance on testnet | evidence:scenario_8 |
| 39 | Close returned balance to owner on testnet | evidence:scenario_9 |
| 40 | Storage bump transaction confirmed on testnet | evidence:scenario_10 |
| 41 | EXTEND_TO_LEDGERS = 3_110_400 (network maxEntryTtl, protocol 30) | contracts/heirloom-vault/src/lib.rs |
| 42 | Network maxEntryTtl = 3,110,400 (protocol 30 testnet); create_vault at max TTL costs 1,708,096 stroops (0.1708096 XLM) confirmed on-chain | evidence/ttl-probe.json |
| 43 | init has no authorization; anyone can initialize | docs/threat-notes.md |
| 44 | Demo uses min_interval_secs=30 seconds (not safe for real funds) | README.md |
| 45 | get_vault, status, claimable extend storage TTL | docs/design.md |
| 46 | Cargo.lock is committed for reproducible builds | Cargo.lock |
| 47 | Vault 1 matured balance is odd and not divisible by 10,000; last claimer receives rounding remainder | evidence:scenario_8 |
| 48 | UI live run evidence stores fee_charged decoded from resultXdr for every transaction | web/evidence/ui-run.json |
| 49 | UI live run claim payouts (333/333/335) sum to matured balance (1001) | web/evidence/ui-run.json |
| 50 | verify:ui re-derives payouts from vault state and asserts sum equals matured balance | web/scripts/verify-ui-evidence.js |
| 51 | verify:ui detects a one-byte mutation of a signed envelope (--tamper-envelope) | web/scripts/verify-ui-evidence.js |
| 52 | verify:ui detects a one-stroops change to a stored payout (--tamper-payout) | web/scripts/verify-ui-evidence.js |
| 53 | Real PNG screenshots captured by Playwright Chromium (not HTML fragments) in docs/screenshots/ | docs/screenshots/ |
| 54 | Browser flow test loads vault 1 using only keyboard (Tab/Enter) | web/evidence/browser-run.json |
| 55 | Browser flow test: form rejects load when vault id is empty | web/evidence/browser-run.json |
| 56 | Replay active-vault fixture uses real deadline 1798028103 from ui-run.json heartbeat | web/src/test-fixtures/rpc-responses.ts |
| 57 | No fixture deadline is more than one year from its recorded ledger close time | web/src/__tests__/replay.test.ts |
| 58 | Browser flow run captures live countdown (two screenshots, values differ) | web/evidence/browser-run.json |
| 59 | Browser flow run downloaded .ics calendar file with 2 VEVENT entries | web/evidence/browser-run.json |
| 60 | verify-browser-run detects a one-byte envelope mutation (--tamper-envelope) | web/scripts/verify-browser-run.js |
| 61 | verify-browser-run detects a one-stroops change to a stored payout (--tamper-payout) | web/scripts/verify-browser-run.js |
| 62 | Browser flow claim payouts (2640000+2640000+2720000) sum to matured balance (8000000) | web/evidence/browser-run.json |
| 63 | AlreadyClaimed is recorded while another heir is still pending | evidence:scenario_8 |
| 64 | AlreadySettled is recorded after all heirs have claimed | evidence:scenario_8 |
| 65 | TTL probe confirmed create_vault at maxEntryTtl (3,110,400) succeeds on testnet | evidence/ttl-probe.json |
| 66 | WASM code ledger entry exists on testnet (wasm_code_ledger_entry in scenario_1) | evidence:scenario_1 |
| 67 | Every submitted transaction has a stored signed XDR envelope in evidence | evidence:scenario_2 |
| 68 | Web dashboard is a static site — no backend, no database, no tracking | docs/web.md |
| 69 | Dashboard reads vault state by simulating view functions (free, no signing) | docs/web.md |
| 70 | Simulated reads do not extend storage TTL; use Bump to extend explicitly | docs/web.md |
| 71 | Countdown is based on ledger close time, not browser clock | docs/web.md |
| 72 | Throwaway key never stored in localStorage, sessionStorage, URL, or logs | web/src/wallet.ts |
| 73 | Contract error codes are mapped to names; test parses lib.rs | web/src/__tests__/errors.test.ts |
| 74 | Heirs editor validates: 1–10 heirs, bps sum=10000, no duplicates, owner not heir | web/src/__tests__/validation.test.ts |
| 75 | Calendar .ics file has CRLF line endings, two events, UTC times | web/src/__tests__/ics.test.ts |
| 76 | Fee conversion: 1 XLM = 10,000,000 stroops | web/src/__tests__/format.test.ts |
| 77 | Replay tests feed XDR fixtures through loadVaultView; assert status, balance, heirs, claims | web/src/__tests__/replay.test.ts |
| 78 | Payout arithmetic re-derived from evidence payouts | web/src/__tests__/payout.test.ts |
| 79 | Stellar SDK pinned to 13.3.0 (supports protocol 30) | web/package.json |
| 80 | Web CI job: install, typecheck, lint, test×2, build, secret scan | .github/workflows/ci.yml |
| 81 | GitHub Pages deployment from main only, base path /heirloom-vault/ — live at https://salomie-coder.github.io/heirloom-vault/ | .github/workflows/pages.yml |
| 82 | "Use an existing testnet key" mode: secret lives in memory only, field cleared on connect, disconnect clears it | web/src/wallet.ts |
| 83 | Existing key: secret never in localStorage, sessionStorage, cookie, console, or DOM after connect | web/src/__tests__/wallet-existing-key.test.ts |
| 84 | Existing key: bad-key error message does not echo the input value | web/src/__tests__/wallet-existing-key.test.ts |
| 85 | Browser flow: all 9 transactions submitted through the page (all page_traffic) | web/evidence/browser-run.json |
| 86 | Browser flow: each heir claims by connecting their key via "Use an existing testnet key" | web/scripts/browser-run-flow.js |
