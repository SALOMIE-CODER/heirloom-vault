# heirloom-vault

A Soroban smart contract that holds a Stellar asset for its owner and distributes it to named heirs if the owner stops checking in. The companion web dashboard lets you create, maintain, and claim from a vault in a browser — no backend, no database, no tracking.

**Status: deployed on testnet. Not audited. Not safe for real funds.**

## Try it

```
# Start the dashboard locally (builds from source):
cd web && npm ci && npm run dev
```

The dashboard will be available at `http://localhost:5173/heirloom-vault/`.

Hosted dashboard (after GitHub Pages is enabled — see note below):  
`https://<owner>.github.io/heirloom-vault/`

> **GitHub Pages note:** The Pages deployment workflow (`.github/workflows/pages.yml`)
> deploys `web/dist` from `main` only. The repository owner must first enable
> Pages in the repository settings (Settings → Pages → Source: GitHub Actions).
> The hosted URL will be added to this README after the owner confirms it works.

## Screenshots

Screenshots and HTML snapshots (generated from replay fixtures) are in
[`docs/screenshots/`](docs/screenshots/). Playwright/Chromium was not available
in the CI environment; the snapshots show the same vault data from the XDR
replay tests in `web/src/__tests__/replay.test.ts`.


## Live deployment (testnet)

The contract address and transaction links below are written by `scripts/demo.sh` after each run. Run the demo to generate new evidence; the values shown here will be from the most recent run committed to this branch.

| Field | Value |
|---|---|
| Contract | [`CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7`](https://stellar.expert/explorer/testnet/contract/CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7) |
| Deploy tx | [`37655dc8...`](https://stellar.expert/explorer/testnet/tx/37655dc8b08be28a16b79bc29749839c854d3209b7409995dde971bc130b8df0) |
| Init tx | [`198a29da...`](https://stellar.expert/explorer/testnet/tx/198a29da7d76b1353e9d909b3be24a1c65e4277ac227e842bc3ef89382b464bb) |
| Bump tx | [`deb1be6f...`](https://stellar.expert/explorer/testnet/tx/deb1be6f66f7272b01751ec30e31c19dc62c27e8f356b04acf25afca0d3198bf) |
| WASM sha256 | `454dc39dea9b42633034388b99ab22c85637758e5e78b1fe7f5fce551e6a0333` |
| Run time | 2026-12-23T01:31:29Z |

See [`evidence/run.json`](evidence/run.json) for the full run record and [`docs/live-proof.md`](docs/live-proof.md) for a human-readable summary.

## What it does

One contract holds many independent vaults. Each vault has:

- An **owner** who proves they are alive by calling `heartbeat` before a periodic deadline.
- Up to **10 heirs**, each with a basis-point share (1 bp = 0.01%) that sums to 10,000.
- A **token** (a Stellar asset contract address) that is held in the vault.

If the owner calls `heartbeat` before the deadline, the deadline resets to `now + interval_secs`. If the owner misses the deadline, the vault matures and heirs may each claim their share.

## How to run

### Contract demo

Run the full live demo on testnet (requires `stellar` CLI, `curl`, `python3`):

```
./scripts/demo.sh
```

This builds the WASM, creates fresh throwaway accounts via friendbot, deploys a **new** contract instance, initialises it, runs all 10 scenarios, and writes `evidence/run.json` and `docs/live-proof.md`. Every run creates new accounts and a new contract id — nothing is cached between runs.

The demo uses `min_interval_secs=30` and vault intervals of 75 seconds so the full run completes in about 3–4 minutes.

**These short intervals are not safe for real funds.** A production deployment should use intervals measured in days or weeks.

Vault 1 is funded with 1,003 stroops (odd, not divisible by 10,000) across two deposits, to show rounding on the ledger. After claims by heir2, heir1, heir3 (in that order), heir3 (last claimer) receives the floor plus the rounding remainder. The verifier re-derives this arithmetic from the stored vault state.

### Web dashboard

```
cd web
npm ci            # install from lockfile
npm run dev       # local dev server on http://localhost:5173/heirloom-vault/
npm run typecheck # strict TypeScript check
npm run lint      # ESLint, zero warnings
npm run test      # 183 unit and replay tests (all offline)
npm run build     # production build to web/dist/
```

### End-to-end live UI run

```
cd web && npm run e2e:live
```

Drives the dashboard code in throwaway-key mode against the real testnet. Uses the existing deployed contract (not redeployed). Creates new vaults with new throwaway keys; writes `web/evidence/ui-run.json`. Takes ~2 minutes (30-second vault interval + maturity wait).

### Verify UI evidence

```
cd web && npm run verify:ui
```

Recomputes every transaction hash from the stored signed envelope XDR. Use `--tamper` to demonstrate that the verifier catches a one-byte mutation:

```
node scripts/verify-ui-evidence.js --tamper
```

## Measure TTL costs

```
./scripts/probe-ttl-cost.sh
```

This deploys fresh probe contracts with four different `EXTEND_TO_LEDGERS` values (3,110,400 / 3,110,399 / 518,400 / 17,280), simulates and submits `create_vault`, and records the raw `simulateTransaction` and `getTransaction` responses in `evidence/ttl-probe.json`. Run this independently of the demo.

## Offline evidence verification

```
cargo test --package verify-evidence
```

This verifier, without any network connection:

- recomputes every transaction hash from its stored signed-XDR envelope using the `stellar-xdr` crate and asserts it equals the recorded hash;
- decodes each `resultXdr` and asserts the transaction succeeded (status=SUCCESS);
- re-derives the rounding payouts from the stored vault balance and bps values and checks they sum to the matured balance;
- re-derives the heartbeat deadline movement from the stored before/after reads;
- asserts the matured balance is odd and not divisible by 10,000;
- fails if any required field is missing.

The tamper test `hash_recomputation_detects_one_byte_change` demonstrates that flipping one byte of a stored signed envelope produces a different hash (or invalid XDR), so the verifier cannot be fooled by a modified envelope.

## Demo interval warning

The `min_interval_secs` parameter is set once when the contract is deployed. For a live demonstration this is set to a small value (minutes) so the vault can mature quickly. **A small interval is not safe for real funds.** A production deployment should use an interval measured in days or weeks to tolerate network outages, software failures, and travel.

## What the demo does not prove

- It does not show a real days-long interval. The demo uses 75-second intervals for speed.
- The contract is not audited. No security review has been done.
- The testnet is periodically reset; the deployed contract will not survive a reset.
- The demo accounts are throwaway; no real funds are at risk.

## How to run the tests

```
cargo test
```

This runs all offline tests (56 contract tests + offline evidence-verification tests) using the Soroban test utilities. No network connection is required. The evidence-verification tests fail when `evidence/run.json` does not exist (run `demo.sh` first) or when it contains the old evidence format (run `demo.sh` again from this branch).

## Other checks

```
# Format check
cargo fmt --check

# Lint with warnings as errors
cargo clippy --all-targets -- -D warnings

# Build the WASM (requires wasm32v1-none target)
stellar contract build
```

## Storage lifetime

Vault data is stored in Soroban persistent storage, extended to `EXTEND_TO_LEDGERS = 3,110,400` ledgers (~180 days at 5 s/ledger) on every vault-touching call. This equals the protocol-30 testnet network `maxEntryTtl`.

Measured resource fees (from `evidence/ttl-probe.json`, `scripts/probe-ttl-cost.sh`):

| EXTEND_TO | minResourceFee (sim) | feeCharged (ledger) | Accepted? |
|---|---|---|---|
| 3,110,400 (max) | 1,968,128 stroops = 0.1968 XLM | 1,708,096 stroops = 0.1708 XLM | ✅ SUCCESS |
| 3,110,399 | 1,968,128 stroops = 0.1968 XLM | 1,708,096 stroops = 0.1708 XLM | ✅ SUCCESS |
| 518,400 | 338,962 stroops = 0.0339 XLM | — | sim only |
| 17,280 | 89,156 stroops = 0.0089 XLM | — | sim only |

Arithmetic: stroops / 10,000,000 = XLM. Source: `evidence/ttl-probe.json`.

The contract uses the full maximum so vault data persists for ~180 days without a manual `bump`. The friendbot gives 10,000 XLM per account; a single `create_vault` at the maximum TTL costs ~0.17 XLM, well within that budget.

If no one calls any vault function for longer than ~180 days, the ledger may evict the data. Call `bump(vault_id)` periodically to prevent expiry for vaults holding real value.

## Layout

```
Cargo.toml                      workspace
contracts/heirloom-vault/
  src/lib.rs                    contract
  src/test.rs                   tests (56 tests, includes TTL constant pin)
  Cargo.toml
verify-evidence/
  tests/verify_evidence.rs      offline evidence verification
  Cargo.toml
docs/design.md                  function-by-function description and decisions
docs/threat-notes.md            threat model
docs/live-proof.md              generated live-run summary
docs/claims-audit.md            factual claims mapped to code/tests/evidence
scripts/demo.sh                 one-command testnet demo
scripts/probe-ttl-cost.sh       TTL cost probe (generates evidence/ttl-probe.json)
scripts/check-claims            offline claims-audit checker
evidence/run.json               live run evidence (includes signed XDR for every tx)
evidence/ttl-probe.json         raw simulation and submission results for 4 TTL values
CHANGELOG.md
LICENSE
.github/workflows/ci.yml
```

## Not audited

This code has not been reviewed for security. It must not be used for real funds.
