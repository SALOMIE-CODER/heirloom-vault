# Threat notes

For each scenario: what happens, and what the contract does not cover.

---

## `init` has no authorization: anyone can initialize a fresh deployment

**What happens:** `init(min_interval_secs)` accepts any caller; it has no `require_auth`. An
attacker who watches the network can call `init` on a freshly deployed wasm before the legitimate
deployer does, setting a `min_interval_secs` of their choice (for example, 1 second, which allows
vaults with a 1-second interval — effectively no dead-man's switch).

The contract's own protection: `init` can only be called once. The second call returns
`AlreadyInitialized`. So if the deployer calls `init` before the attacker, the attacker's call
fails. The window is the time between the deploy transaction landing and the init transaction
landing.

**What the deployment script does about it:** `scripts/demo.sh` deploys the wasm and immediately
calls `init` in the same script run, with no manual step between. It then verifies that a second
`init` call fails with `AlreadyInitialized`. The evidence of both calls is recorded in
`evidence/run.json` (scenario 1).

**What is not covered:** the deployment script cannot guarantee atomicity. There is no Stellar
mechanism to execute deploy-then-init as a single atomic operation. If an attacker monitors the
mempool and submits an init with higher fee before the script's init lands, the attacker's init
wins. For a production deployment, the deployer must monitor the deploy transaction and re-deploy
if the init is stolen. This is a known limitation of the admin-less design. An alternative design
would have init accept the deployer's signature, but that requires an admin key, which was
deliberately excluded (see the admin-less design section below).

**Code reference:** `lib.rs`, `init` function. The `AlreadyInitialized` guard is on line 1 of
`init`.

---

## Owner loses their private key

**What happens:** the owner can no longer call `heartbeat`. The deadline will pass. Once `now >= deadline` the vault is matured and heirs may claim their shares. The design treats this as an intentional outcome: an unresponsive owner is indistinguishable from a deceased one, and the vault fulfils its purpose.

**What is not covered:** there is no recovery path. If the owner loses their key and later recovers it (for example, from a backup), it is too late — the vault is final. There is no admin function to extend the deadline on behalf of a known-alive owner.

**Code reference:** `heartbeat` returns `Error::VaultMatured` when `now >= deadline` (`lib.rs`, heartbeat function). The `VaultMatured` error is distinct from any auth error.

---

## Owner is alive but cannot call in time

**What happens:** network outage, software failure, hospitalisation, or any other reason the owner cannot submit a transaction before the deadline. The vault matures and heirs may claim. The contract cannot distinguish between "owner is unreachable" and "owner is dead".

**What is not covered:** there is no grace period beyond the interval itself. The owner must plan the interval to be long enough to tolerate realistic outages. A production deployment should set `min_interval_secs` to several days at minimum. The README and design docs note that the demo value is not safe for real funds.

**Code reference:** `min_interval_secs` is enforced in `create_vault` (`lib.rs`, `Error::IntervalTooShort`).

---

## Heir loses their private key

**What happens:** that heir's share stays locked in the contract indefinitely. All other heirs can still claim their shares without being blocked. The contract tracks claims per-heir and does not require all heirs to claim before any can receive.

**What is not covered:** the locked share is irrecoverable. There is no mechanism for one heir to claim on behalf of another, and no timeout that re-distributes unclaimed shares. Units held for a lost-key heir will remain in the contract until storage expires. After full settlement (all other heirs claimed), the remaining balance equals the lost heir's share and is permanently stranded unless the heir's key is recovered.

**Code reference:** `claims_remaining` tracks unclaimed heirs; `Error::AlreadySettled` is only returned when `claims_remaining == 0` (all have claimed). A single unclaimed heir leaves `claims_remaining == 1` indefinitely.

---

## Someone funds a vault with a token the owner did not expect

**What happens:** the vault stores one token address set at creation. The `deposit` function accepts only that token; it calls `token::Client::new(&env, &vault.token).transfer(...)` using the vault's token. A depositor attempting to send a different token would need to call a different contract entirely; they cannot use this vault's `deposit` function to inject a foreign token.

**What is not covered:** the depositor sends the correct token but in an amount the owner did not want (for example, an unusually large amount that changes the heirs' expectations). The contract has no deposit limit per vault. Anyone may fund a vault.

**Code reference:** `vault.token` is fixed at creation (`lib.rs`, `create_vault`). The token client is constructed from `vault.token` in `deposit`.

---

## Storage lifetime lapses

**What happens:** Soroban persistent storage has a maximum TTL (~180 days at 5 s/ledger as of protocol 30). If no one calls any vault function (including `bump`) for longer than that period, the ledger may evict the vault entry. The vault would then return `Error::VaultNotFound` on any call, and the token balance held by the contract address would still exist on the token ledger but be irrecoverable through this contract.

**What is not covered:** the contract cannot guarantee permanent storage. It can only extend to the maximum TTL the network permits. For a vault holding real value, someone (owner, heir, or a keeper bot) must call `bump` or any vault function at least once every ~180 days.

**Code reference:** `EXTEND_TO_LEDGERS = 3_110_400` and `EXTEND_THRESHOLD = 1_555_200` in `lib.rs` (the protocol-30 testnet network maximum, confirmed accepted by the network in `evidence/ttl-probe.json`). `bump_vault` is called on every vault-touching function. `bump()` is a public, permissionless extension call. See `docs/design.md` (Storage lifetime section) for measured resource fees.

**Test reference:** `test_bump_keeps_vault_readable` advances the ledger sequence by 2,000,000 and verifies the vault is still readable after `bump`. `test_extend_to_ledgers_equals_network_max` pins the constant to 3,110,400.

---

## Token with transfer fees or callbacks

**What happens:** the contract assumes that `token.transfer(from, to, amount)` moves exactly `amount` units from `from` to `to` with no side effects. Some tokens implement transfer fees (the recipient receives less than `amount`) or callbacks (the token calls back into the caller during transfer). Both violate this assumption.

If the token charges a fee on transfer into the contract, `deposit` will credit the full `amount` to `vault.balance` but the contract's actual token balance will be less. The invariant (`balance == sum of vault balances`) will then be false, and heirs will receive less than promised when they claim (the token transfer in `claim` will fail or the last claimant will receive a shortfall).

If the token calls back into this contract during a transfer, the Soroban execution model (single-threaded, non-reentrant frames) prevents a mid-function re-entry. However, a callback to a *different* contract that then calls back here is theoretically possible if the token is adversarial.

**What is not covered:** this contract does not support fee-on-transfer tokens. It does not support tokens with mutable supply or rebase mechanics. Only standard Stellar asset contracts (which do not have these properties) are supported. This is not checked on-chain.

---

## Front-running at the deadline second

**What happens:** the `claim` and `heartbeat` functions have a strict boundary at `now >= deadline`. In the same ledger, a heartbeat and a claim for the same vault cannot both succeed: if `now < deadline` then `claim` fails; if `now >= deadline` then `heartbeat` fails. There is no ambiguous window.

However, within a single ledger, transaction ordering is determined by fee priority (and sequence number for the same account). An attacker who watches the mempool and sees a heartbeat transaction could submit a `claim` with a higher fee to execute first. If that ledger's timestamp is exactly `deadline`, the claim would succeed and the heartbeat would fail.

**What is not covered:** the contract cannot prevent fee-based ordering within a ledger. The owner must ensure the interval is long enough that a brief transaction-ordering attack cannot reliably cause maturity. Front-running is not a threat for typical intervals (days); it is only relevant for very short intervals (seconds or minutes), which the README explicitly discourages for real funds.

---

## Admin-less design

**What happens:** there is no admin, owner, or upgrade authority for the contract itself. Once deployed, the contract code cannot be changed. There is no pause function. There is no emergency withdrawal. The contract `init` function sets `min_interval_secs` once and that value cannot be changed.

**What this means:** a bug in the contract code is permanent. If a vulnerability is found after deployment, there is no way to pause the contract or migrate funds. Each vault's owner can call `close` to retrieve their funds before maturity, but only while the vault is active. After maturity there is no admin override.

This is a deliberate trade-off: the absence of admin keys means no party can unilaterally drain or freeze vaults, which is the trust model this contract is designed to provide.

**What is not covered:** protocol-level upgrades (a Stellar core upgrade that changes how persistent storage works, for example) could affect all contracts. This is outside the contract's control.
