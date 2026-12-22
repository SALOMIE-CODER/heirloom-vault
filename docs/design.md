# Design

This document describes the behaviour of the heirloom-vault contract in plain language. Each section covers one function, then a final section lists every rule that required a deliberate choice.

## Overview

One contract instance holds many independent vaults. Each vault is identified by a monotonically increasing `u64` id. A vault holds a Stellar asset on behalf of an owner and distributes it to named heirs if the owner stops checking in.

---

## Functions

### `init(min_interval_secs)`

Sets the minimum heartbeat interval for the deployment. Can only be called once; a second call returns `AlreadyInitialized`. After `init` succeeds, `min_interval_secs` is fixed for the lifetime of the contract.

### `create_vault(owner, token, interval_secs, heirs) -> u64`

Creates a new vault and returns its id. The owner must authorise the call.

Preconditions:
- `interval_secs >= min_interval_secs`
- Between 1 and 10 heirs inclusive
- Each heir's basis-point share is at least 1
- Shares sum to exactly 10,000
- No two heirs share the same address
- The owner is not in the heirs list

On success the deadline is set to `now + interval_secs`. The vault starts with zero balance.

### `deposit(vault_id, from, amount)`

Transfers `amount` tokens from `from` to the contract and adds to the vault balance. The caller must authorise their own transfer. Anyone may fund a vault — the depositor does not have to be the owner.

Preconditions: amount > 0, vault is not closed, vault is not matured.

A deposit does not reset the deadline.

### `heartbeat(vault_id)`

The owner proves they are alive. Sets `deadline = now + interval_secs`. The owner must authorise the call.

Preconditions: vault is not closed, `now < deadline`.

A heartbeat is not possible once the deadline has passed. See **Decision: maturity is final** below.

### `withdraw(vault_id, amount)`

The owner withdraws tokens before the deadline. The owner must authorise the call. The deadline is not reset; a withdrawal is not a heartbeat.

Preconditions: vault is not closed, `now < deadline`, amount > 0, amount ≤ balance.

### `close(vault_id)`

The owner closes the vault and receives the full balance. Marks the vault permanently closed. No further calls on this vault succeed except read-only queries.

Preconditions: vault is not already closed, `now < deadline`.

### `claim(vault_id, heir)`

An heir claims their share after the deadline. The heir must authorise the call.

Preconditions: vault is not closed, `now >= deadline`, heir is in the list, heir has not yet claimed.

At the first claim the current balance is snapshotted as `matured_balance`. Subsequent claims use this snapshot so that late deposits do not change anyone's entitlement (deposits are blocked after maturity anyway, so this is a belt-and-suspenders measure).

The heir's payout is `matured_balance * bps / 10_000` (integer division). The last heir to claim receives whatever balance remains in the contract, which absorbs all rounding dust. See **Decision: rounding** below.

### `get_vault(vault_id)`

Returns the full vault state. **Also extends the storage TTL** for this vault (calls `bump_vault`
internally). When invoked as a real on-chain transaction this costs a fee and writes a TTL-extension
ledger change. When invoked as a simulation (read-only preflight) it does not write anything.

### `status(vault_id)`

Returns one of `Active`, `Matured`, `Closed`, or `Settled`.

- `Active`: deadline has not passed and vault is not closed.
- `Matured`: deadline has passed, vault is not closed, and not all heirs have claimed.
- `Closed`: the owner closed the vault.
- `Settled`: all heirs have claimed.

**Also extends the storage TTL** for this vault. Same on-chain/simulation distinction as `get_vault`.

### `time_left(vault_id)`

Returns seconds until the deadline, or 0 if the deadline has passed.

### `claimable(vault_id, heir)`

Returns the amount the heir can claim right now. Returns 0 if the vault is not matured, the heir
has already claimed, or the address is not an heir. For the last remaining claimant this returns
the remaining balance (not the floor amount), consistent with what `claim` will pay.

**Also extends the storage TTL** for this vault. Same on-chain/simulation distinction as
`get_vault`: as a simulation it is free; as a submitted transaction it costs a fee.

### `bump(vault_id)`

Extends the storage TTL for this vault to the maximum persistent lifetime. Anyone may call. See the **Storage lifetime** section.

---

## Storage lifetime

**Constants:**
- `EXTEND_TO_LEDGERS = 17_280` (1 day at 5 s/ledger). The network's `maxEntryTtl` as read
  from protocol 30 testnet is 3,110,400 ledgers (~180 days). Extending to that maximum was
  tested in the live Part 2 deploy; a deploy+init pair at maxEntryTtl cost ~6,396 XLM in
  resource fees on testnet (observed 2026-12-22). The testnet friendbot gives 10,000 XLM
  per account; this fits for a single pair but leaves little room for the full demo sequence.
  To fit the demo in one account, `EXTEND_TO_LEDGERS` is set to 17,280 (1 day), which costs
  ~996 XLM per new-entry call. A production deployment that can fund the rent should use a
  larger value. The contract logic is correct at any value; this constant only controls how
  long data persists without a manual `bump`.
- `EXTEND_THRESHOLD = 8_640` (12 hours) — extend only when the remaining TTL has fallen
  below this, saving CPU on rapid successive calls.

Every function that reads or writes a vault extends the persistent TTL of that vault's entry to `EXTEND_TO_LEDGERS` ledgers if the remaining TTL has fallen below `EXTEND_THRESHOLD`. The contract instance TTL is extended on every call.

**What is guaranteed:** vault data will not expire as long as any vault function is called at least once every ~6 months.

**What is not guaranteed:** if no one calls any vault function (including `bump`) for longer than the maximum persistent TTL (~6 months), the ledger may evict the data. The vault would then be unrecoverable. This is a property of the Stellar ledger, not of this contract. The README describes this.

---

## Decisions

### Decision: maturity is final

Once `now >= deadline` the vault is matured. A late `heartbeat` call returns `VaultMatured`. There is no rescue mechanism. The rationale: once the grace period has ended, the heirs' entitlement has vested. Allowing a late heartbeat would require defining a race condition between the owner and the heirs, which is complex and hard to audit.

### Decision: rounding — last claimer receives the dust

Each heir's payout is computed as `matured_balance * bps / 10_000` using integer (floor) division. Because shares sum to exactly 10,000 and `i128` division rounds down, the total floored payouts are at most `n_heirs - 1` units less than `matured_balance`. The last heir to call `claim` receives `vault.balance` (whatever remains), not the floored amount. This guarantees the contract balance reaches exactly zero after all claims without any residual stranded units. The maximum excess above a heir's floor that the last claimer can receive is at most `n_heirs - 1` units, which at 10 heirs is at most 9 units.

### Decision: deadline boundary

The deadline is the first timestamp at which the vault is considered matured.

- `now < deadline` → vault is active; `heartbeat` succeeds; `claim` fails with `NotMatured`.
- `now >= deadline` → vault is matured; `heartbeat` fails with `VaultMatured`; `claim` succeeds.

The tests in `test.rs` pin this boundary explicitly:
- `test_heartbeat_at_deadline_minus_one`: `now = deadline - 1` → heartbeat succeeds.
- `test_heartbeat_at_deadline_exact_errors`: `now = deadline` → heartbeat fails.
- `test_claim_one_second_before_deadline_errors`: `now = deadline - 1` → claim fails.
- `test_claim_at_deadline_exact_succeeds`: `now = deadline` → claim succeeds.

### Decision: minimum interval exists

`min_interval_secs` is set once at deployment. For a production deployment this would be set to a value measured in days. The demo deployment uses a small value (minutes) so the vault can mature quickly in a demonstration. The README states this clearly.

### Decision: one owner per vault, immutable

The owner is set at creation and cannot be changed. There is no ownership transfer function. This avoids a class of access-control bugs at the cost of inflexibility.

### Decision: snapshot on first claim (`matured_balance`)

The snapshot is taken at the moment the first heir calls `claim`. Because deposits are rejected once the vault is matured, the balance at the first claim equals the balance at the moment of maturity in all normal cases. The snapshot guards against any theoretical edge case where multiple heirs claim in the same ledger with different apparent balances.

### Decision: `claims_remaining` for last-claimer detection

Rather than iterating the `claimed` flags on every claim, the contract keeps a `claims_remaining` counter. When it reaches 1, the current claimant is the last one and receives `vault.balance` directly. This is O(1) per claim and does not require sorting or scanning.

### Reentrancy

The Soroban token interface transfers tokens by calling the token contract's `transfer` function. The token contract is a separate contract that cannot call back into the vault during the same invocation frame; Soroban's single-threaded, single-frame execution model does not allow mid-function re-entry. All state is written to storage before the token transfer is performed in `close` and `withdraw`; for `claim`, the balance is decremented before the transfer. This eliminates re-entrancy risk without additional guards.
