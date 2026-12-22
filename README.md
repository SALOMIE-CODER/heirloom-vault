# heirloom-vault

A Soroban smart contract that holds a Stellar asset for its owner and distributes it to named heirs if the owner stops checking in.

**Status: contract and tests only. Not deployed. Not audited. Not safe for real funds.**

## What it does

One contract holds many independent vaults. Each vault has:

- An **owner** who proves they are alive by calling `heartbeat` before a periodic deadline.
- Up to **10 heirs**, each with a basis-point share (1 bp = 0.01%) that sums to 10,000.
- A **token** (a Stellar asset contract address) that is held in the vault.

If the owner calls `heartbeat` before the deadline, the deadline resets to `now + interval_secs`. If the owner misses the deadline, the vault matures and heirs may each claim their share.

## Demo interval warning

The `min_interval_secs` parameter is set once when the contract is deployed. For a live demonstration this is set to a small value (minutes) so the vault can mature quickly. **A small interval is not safe for real funds.** A production deployment should use an interval measured in days or weeks to tolerate network outages, software failures, and travel.

## How to run the tests

```
cargo test
```

This runs all offline tests using the Soroban test utilities. No network connection is required.

## Other checks

```
# Format check
cargo fmt --check

# Lint with warnings as errors
cargo clippy --all-targets -- -D warnings

# Build the WASM (requires wasm32v1-none target)
cargo build --target wasm32v1-none --release
```

## Storage lifetime

Vault data is stored in Soroban persistent storage, which is extended to approximately 6 months (3,110,400 ledgers at 5 s/ledger) on every vault-touching call. If no one calls any vault function for longer than that period, the ledger may evict the data. Call `bump(vault_id)` periodically (or run a keeper) to prevent expiry for vaults holding real value.

## Layout

```
Cargo.toml                      workspace
contracts/heirloom-vault/
  src/lib.rs                    contract
  src/test.rs                   tests
  Cargo.toml
docs/design.md                  function-by-function description and decisions
docs/threat-notes.md            threat model
CHANGELOG.md
LICENSE
.github/workflows/ci.yml
```

## Not audited

This code has not been reviewed for security. It must not be used for real funds.
