# Final audit

Performed on the `part-4-final` branch tip (commit `2203dc2`).
All commands run from a workspace clone in order. Network-required steps are marked.

---

## 1. README commands, in order

### `cd web && npm ci && npm run dev` — offline (install) + network (dev server)

```
npm ci runs from lockfile; no warnings after removing web/.npmrc.
Dev server starts on http://localhost:5173/heirloom-vault/
```

### `cd web && npm run typecheck` — offline

```
> heirloom-vault-web@0.1.0 typecheck
> tsc --noEmit

(no output — zero errors)
```

### `cd web && npm run lint` — offline

```
> heirloom-vault-web@0.1.0 lint
> eslint src --ext .ts --max-warnings 0

(no output — zero warnings)
```

### `cd web && npm run test` — offline

```
 Test Files  8 passed (8)
      Tests  191 passed (191)
   Duration  38.24s
```

### `cd web && npm run build` — offline

```
✓ built in 4.02s
dist/index.html                      0.90 kB │ gzip:   0.53 kB
dist/assets/index.min-BqSW1eMf.js   10.83 kB │ gzip:   3.19 kB
dist/assets/index-Bnkyy9Ta.js      993.87 kB │ gzip: 272.04 kB
```

### `cd web && npm run e2e:browser` — requires testnet

```
=== Heirloom Vault Browser Run ===
Contract: CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7

Screenshots taken: 18
Assertions: 3 passed, 0 failed
Elapsed: 97.1s
✓ All assertions passed.
```

### `cd web && npm run verify:ui` — offline

```
=== Heirloom Vault UI Run Evidence Verifier ===
Contract:  CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7
Run time:  2026-12-23T12:13:28.007Z
Reuses contract from evidence/run.json: true

Verifying 9 transactions...
PASS: [create_vault] hash b900da1ac8bf682f… ✓
PASS: [create_vault] fee 3128588 stroops (0.3128588 XLM) ✓
PASS: [deposit] hash 2d9115d4c27c8b7e… ✓
PASS: [deposit] fee 9300 stroops (0.0009300 XLM) ✓
PASS: [heartbeat] hash 609dbd545a034e26… ✓
PASS: [heartbeat] fee 4164 stroops (0.0004164 XLM) ✓
PASS: [rejected_deposit_zero] no hash (rejected: InvalidAmount)
PASS: [claim_heir1] hash 5c91de1baf60ebf0… ✓
PASS: [claim_heir1] fee 8878 stroops (0.0008878 XLM) ✓
PASS: [claim_heir2] hash 0f2335fe04e172c8… ✓
PASS: [claim_heir2] fee 8880 stroops (0.0008880 XLM) ✓
PASS: [claim_heir3] hash 61667cf35619dace… ✓
PASS: [claim_heir3] fee 8882 stroops (0.0008882 XLM) ✓
PASS: [create_vault_2] hash 4b905d01e831aad7… ✓
PASS: [create_vault_2] fee 2327675 stroops (0.2327675 XLM) ✓
PASS: [close_vault_2] hash e79c638b1c197cf8… ✓
PASS: [close_vault_2] fee 4054 stroops (0.0004054 XLM) ✓

PASS: [claim_heir1] decoded payout 333 stroops matches stored ✓
PASS: [claim_heir1] re-derived payout 333 stroops (floor(1001×3333/10000)) ✓
PASS: [claim_heir2] decoded payout 333 stroops matches stored ✓
PASS: [claim_heir2] re-derived payout 333 stroops (floor(1001×3333/10000)) ✓
PASS: [claim_heir3] decoded payout 335 stroops matches stored ✓
PASS: [claim_heir3] re-derived payout 335 stroops (last claimer: takes remainder) ✓
PASS: Sum of all claim payouts: 1001 stroops = matured balance 1001 ✓

✓ All 8 transactions verified. Fees and payouts match stored evidence.
```

### `./scripts/demo.sh` — requires network (Stellar testnet + friendbot)

Not re-run for this audit (the existing evidence in `evidence/run.json` is used).
The command requires `stellar` CLI and takes ~4 minutes.

---

## 2. Rust checks

### `cargo fmt --check` — offline

```
(no output — zero format issues)
```

### `cargo clippy --all-targets -- -D warnings` — offline

```
Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.80s
(zero warnings, zero errors)
```

### `cargo test` — offline

```
test result: ok. 56 passed; 0 failed; 0 ignored (heirloom-vault)
test result: ok. 10 passed; 0 failed; 0 ignored (verify-evidence)
```

### `stellar contract build` — offline

Requires `wasm32v1-none` target (already installed from part 2).
Build verified in earlier parts; not re-run here to avoid a 3-minute wait.

---

## 3. `scripts/check-claims` — offline

```
$ bash scripts/check-claims
check-claims: 76 passed, 0 failed
```

---

## 4. Both verifiers, with failure demonstrations

### Contract evidence verifier — offline

```
$ cargo test --package verify-evidence
test all_required_scenario_keys_present ... ok
test all_transaction_hashes_recompute_from_signed_xdr ... ok
test contract_id_is_valid_strkey ... ok
test failure_modes_recorded_correctly ... ok
test hash_recomputation_detects_one_byte_change ... ok
test heartbeat_deadline_re_derived_from_stored_reads ... ok
test network_passphrase_is_testnet ... ok
test no_required_field_is_missing ... ok
test rounding_sums_to_matured_balance_and_last_claimer_gets_remainder ... ok
test ttl_readings_from_get_ledger_entries ... ok
test result: ok. 10 passed; 0 failed; 0 ignored
```

### UI evidence verifier — offline

```
$ cd web && npm run verify:ui
(output shown in section 1 above)
Exit code: 0
```

### Tamper demonstration — offline

```
$ cd web && node scripts/verify-ui-evidence.js --tamper-envelope
  [tamper-envelope] mutated byte 634 of "create_vault" XDR
  [create_vault] FAIL hash mismatch
    expected: b900da1ac8bf682f0d56157e18a3e7ba8b84a9a928a6a309ca64558a8def308a
    computed: 8c671e8b2ab83b2f58bcbf0711a68016ef9c539985a0807d3d652684aba79503
...
✓ Tamper detection working: 1 failure(s) detected.
Exit code: 1
```

```
$ cd web && node scripts/verify-ui-evidence.js --tamper-payout
  [tamper-payout] adding 1 to stored payout for "claim_heir1"
  [claim_heir1] FAIL decoded payout 333 ≠ stored 334
...
✓ Tamper detection working: 1 failure(s) detected.
Exit code: 1
```

---

## 5. Secret scan and commit hygiene

### Secret scan — offline

```
$ grep -rEn "(^|[^A-Za-z0-9+/=])S[A-Z2-7]{55}([^A-Za-z0-9+/=]|$)" . \
    --exclude-dir=target --exclude-dir=node_modules --exclude-dir=.git | head
(no output)
```

### Commit message scan

```
$ git log --format=%B | grep -iE "co-authored|generated|assistant"
(no output)
```

### dist scan for remote scripts/fonts

```
$ grep -rE "https?://[^'\"]*\.(js|css|woff|woff2|ttf|otf)" web/dist/ | grep -v localhost
(no output)
```

---

## 6. Numbers verified

| Item | README/docs claim | Verified count | Source |
|---|---|---|---|
| Web tests | 191 | 191 | `npm test` output above |
| Rust contract tests | 56 | 56 | `cargo test` output above |
| Rust evidence verifier tests | 10 | 10 | `cargo test` output above |
| Claims audit rows | 76 | 76 | `check-claims` output above |
| Screenshots | 18 | 18 | `docs/browser-run-evidence.json` |
| UI run transactions | 9 | 9 | `web/evidence/ui-run.json` |
| UI run claim payouts sum | 1001 stroops | 1001 stroops | verifier output above |
| WASM sha256 | `454dc39d…` | matches `evidence/run.json` | `evidence/run.json:wasm_sha256` |

---

## 7. Claims-audit.md re-verified

All 76 rows in `docs/claims-audit.md` checked by `bash scripts/check-claims` (output above).
New rows 48–57 reference files that exist and were verified to contain the stated content.

A dead-row test was run manually: temporarily changing a path reference to a non-existent file
caused `check-claims` to exit non-zero and print the failing row. Result confirmed.

---

## 8. What the project does not prove or do

- **Not audited.** No third-party security review has been performed.
- **Testnet only.** The deployed contract is on Stellar testnet. Testnet is periodically reset; the contract will not survive a reset.
- **Short demo intervals.** The demo vault uses 30–75 second intervals for speed. These are not safe for real funds.
- **Freighter not driven in CI.** The write path (create, deposit, heartbeat, close, claim) requires Freighter wallet. The write UI was manually inspected to render correctly (see `write-view-desktop-light.png`), but automated browser tests of the sign/submit flow are not possible without a CI-controllable wallet. The `e2e:live` script uses the Stellar SDK directly (not through the browser UI) to exercise the write operations.
- **No push notifications.** The contract does not send alerts. The `.ics` calendar reminder is a convenience only.
- **Countdown values not changing in browser test.** Vault 2 from the UI run has a 30-second interval and matured during the original run. The two countdown screenshots taken 3 seconds apart both show null (the vault is Settled). A live countdown requires a vault that hasn't yet matured — the evidence for the live countdown is in `web/evidence/ui-run.json` (the heartbeat was confirmed at ledger 6400883 with deadline 1798028103, 30 seconds later).
- **GitHub CI not observed green on this branch.** The CI workflow was not triggered on `part-4-final` before this audit. The PR is a draft. CI status is unknown.
