# heirloom-vault

A Soroban smart contract that holds a Stellar asset for its owner and distributes it to named heirs if the owner stops checking in.

**Status: deployed on testnet. Not audited. Not safe for real funds.**

## Live deployment (testnet)

| Field | Value |
|---|---|
| Contract | [`CA4QAKNVJPTO27F4TYB4NHCRG24TXMC3DPGCRIT4J6U6HPW35YAO47BU`](https://stellar.expert/explorer/testnet/contract/CA4QAKNVJPTO27F4TYB4NHCRG24TXMC3DPGCRIT4J6U6HPW35YAO47BU) |
| Deploy tx | [`940b0eab...`](https://stellar.expert/explorer/testnet/tx/940b0eab63ead5b30567ab2dc817ef208e4296fed9dccff4c74173cf3e34f27c) |
| Init tx | [`5ebcce9f...`](https://stellar.expert/explorer/testnet/tx/5ebcce9f91b8645087a6350da5d51b5a1634fec907fb59ae5b819271577a3a6d) |
| Example claim tx | [`7de5fd16...`](https://stellar.expert/explorer/testnet/tx/7de5fd16af381347a9d2f7c8ec95aef5ad0aee5d423cc6e2716f5c3f7049d019) |
| Close tx | [`cb2ab098...`](https://stellar.expert/explorer/testnet/tx/cb2ab098d9e906052920ccfd53683da007302cba4530641431a036728eb8c9bc) |
| WASM sha256 | `dd57ce4295cadbf2236194afc066cf486fbd5e3a0a9843cc0df834424d94af44` |
| Run time | 2026-12-22T19:32:53Z |

See [`evidence/run.json`](evidence/run.json) for the full run record and [`docs/live-proof.md`](docs/live-proof.md) for a human-readable summary.

## What it does

One contract holds many independent vaults. Each vault has:

- An **owner** who proves they are alive by calling `heartbeat` before a periodic deadline.
- Up to **10 heirs**, each with a basis-point share (1 bp = 0.01%) that sums to 10,000.
- A **token** (a Stellar asset contract address) that is held in the vault.

If the owner calls `heartbeat` before the deadline, the deadline resets to `now + interval_secs`. If the owner misses the deadline, the vault matures and heirs may each claim their share.

## How to run

Run the full live demo on testnet (requires `stellar` CLI, `curl`, `python3`):

```
./scripts/demo.sh
```

This builds the WASM, creates fresh throwaway accounts via friendbot, deploys a **new** contract instance, initialises it, runs all 10 scenarios, and writes `evidence/run.json` and `docs/live-proof.md`. Every run creates new accounts and a new contract id — nothing is cached between runs.

The demo uses `min_interval_secs=30` and vault intervals of 75 seconds so the full run completes in about 3 minutes. **These short intervals are not safe for real funds.** A production deployment should use intervals measured in days or weeks.

Verify the stored evidence offline (no network required):

```
cargo test --package verify-evidence
```

## Demo interval warning

The `min_interval_secs` parameter is set once when the contract is deployed. For a live demonstration this is set to a small value (minutes) so the vault can mature quickly. **A small interval is not safe for real funds.** A production deployment should use an interval measured in days or weeks to tolerate network outages, software failures, and travel.

## What the demo does not prove

- It does not show a real days-long interval. The demo uses 75-second intervals for speed.
- The contract is not audited. No security review has been done.
- The testnet is periodically reset; the deployed contract will not survive a reset.
- The demo accounts are throwaway; no real funds are at risk.
- The WASM upload step was skipped on this run (the WASM was already on-chain from a prior run). The contract code is the same WASM whose sha256 is recorded above.

## How to run the tests

```
cargo test
```

This runs all offline tests (54 contract tests + 7 offline evidence-verification tests) using the Soroban test utilities. No network connection is required. The evidence-verification tests skip gracefully if `evidence/run.json` does not exist.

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

Vault data is stored in Soroban persistent storage, extended to `EXTEND_TO_LEDGERS = 17,280` ledgers (~1 day at 5 s/ledger) on every vault-touching call. The network's `maxEntryTtl` as read from protocol 30 testnet is 3,110,400 ledgers (~180 days). The contract uses a smaller value because a new-entry call at `maxEntryTtl` costs ~6,396 XLM in resource fees on testnet; at 17,280 it costs ~996 XLM, which fits within a single friendbot-funded account (10,000 XLM). A production deployment that can fund the rent should use a larger value.

If no one calls any vault function for longer than `EXTEND_TO_LEDGERS` ledgers, the ledger may evict the data. Call `bump(vault_id)` periodically to prevent expiry for vaults holding real value.

## Layout

```
Cargo.toml                      workspace
contracts/heirloom-vault/
  src/lib.rs                    contract
  src/test.rs                   tests (54 tests)
  Cargo.toml
verify-evidence/
  tests/verify_evidence.rs      offline evidence verification (7 tests)
  Cargo.toml
docs/design.md                  function-by-function description and decisions
docs/threat-notes.md            threat model
docs/live-proof.md              generated live-run summary
docs/claims-audit.md            factual claims mapped to code/tests/evidence
scripts/demo.sh                 one-command testnet demo
scripts/check-claims            offline claims-audit checker
evidence/run.json               live run evidence
CHANGELOG.md
LICENSE
.github/workflows/ci.yml
```

## Not audited

This code has not been reviewed for security. It must not be used for real funds.
