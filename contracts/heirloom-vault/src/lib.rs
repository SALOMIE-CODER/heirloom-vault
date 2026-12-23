#![no_std]

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, vec, Address, Env,
    Vec,
};

// ---------------------------------------------------------------------------
// Storage lifetime constants
//
// OBSERVED (protocol 30, Stellar testnet, scripts/probe-ttl-cost.sh run
//   2026-12-23, evidence in evidence/ttl-probe.json):
//
//   Network maxEntryTtl = 3,110,400 ledgers (~180 days at 5 s/ledger)
//   minPersistentEntryTtl = 120,960 ledgers (~1 week)
//
// MEASURED resource fees for create_vault (simulation minResourceFee):
//   EXTEND_TO = 3,110,400 : 1,968,128 stroops = 0.1968128 XLM
//   EXTEND_TO = 3,110,399 : 1,968,128 stroops = 0.1968128 XLM
//   EXTEND_TO =   518,400 :   338,962 stroops = 0.0338962 XLM
//   EXTEND_TO =    17,280 :    89,156 stroops = 0.0089156 XLM
//   (arithmetic: stroops / 10,000,000 = XLM)
//
// MEASURED feeCharged (from resultXdr, ledger-confirmed):
//   EXTEND_TO = 3,110,400 : 1,708,096 stroops = 0.1708096 XLM  → SUCCESS
//   EXTEND_TO = 3,110,399 : 1,708,096 stroops = 0.1708096 XLM  → SUCCESS
//
// Both maxEntryTtl and maxEntryTtl-1 were ACCEPTED by the network at normal
// cost. The contract therefore uses the full network maximum so vault data
// persists for ~180 days without a manual bump. The friendbot gives 10,000 XLM
// per account; a single create_vault call at maxEntryTtl costs ~0.17 XLM,
// well within that budget.
//
// EXTEND_TO_LEDGERS: target TTL extended to on every vault-touching call.
// EXTEND_THRESHOLD: only extend when remaining TTL < this value, saving
//   CPU on rapid successive calls to the same vault.
//   Set to half of EXTEND_TO_LEDGERS = 1,555,200 ledgers (~90 days).
//
// What is guaranteed: vault data will not expire as long as any vault
//   function is called at least once every ~180 days.
// What is NOT guaranteed: if nobody calls any vault function (including bump)
//   for longer than ~180 days, the ledger may evict the entry.
// ---------------------------------------------------------------------------
const EXTEND_TO_LEDGERS: u32 = 3_110_400; // network maxEntryTtl (~180 days at 5 s/ledger)
const EXTEND_THRESHOLD: u32 = 1_555_200; // ~90 days — extend when TTL falls below this

// ---------------------------------------------------------------------------
// Storage keys
// ---------------------------------------------------------------------------

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    MinIntervalSecs,
    NextVaultId,
    Vault(u64),
}

// ---------------------------------------------------------------------------
// Heir and vault types
// ---------------------------------------------------------------------------

/// A single heir: address and basis-point share (1 bp = 0.01%).
/// Shares across all heirs must sum to exactly 10,000.
#[contracttype]
#[derive(Clone)]
pub struct Heir {
    pub address: Address,
    pub bps: u32,
}

#[contracttype]
#[derive(Clone)]
pub struct VaultState {
    pub owner: Address,
    pub token: Address,
    pub interval_secs: u64,
    pub deadline: u64,
    pub balance: i128,
    pub heirs: Vec<Heir>,
    /// Per-heir claimed flag; parallel to `heirs`.
    pub claimed: Vec<bool>,
    /// Snapshot of balance taken at the first claim.
    pub matured_balance: i128,
    /// How many heirs have not yet claimed; starts at heirs.len().
    pub claims_remaining: u32,
    pub closed: bool,
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

#[contractevent]
pub struct VaultCreated {
    pub vault_id: u64,
    pub owner: Address,
    pub token: Address,
    pub interval_secs: u64,
}

#[contractevent]
pub struct DepositMade {
    pub vault_id: u64,
    pub from: Address,
    pub amount: i128,
    pub new_balance: i128,
}

#[contractevent]
pub struct HeartbeatSent {
    pub vault_id: u64,
    pub owner: Address,
    pub new_deadline: u64,
}

#[contractevent]
pub struct WithdrawMade {
    pub vault_id: u64,
    pub owner: Address,
    pub amount: i128,
    pub new_balance: i128,
}

#[contractevent]
pub struct VaultClosed {
    pub vault_id: u64,
    pub owner: Address,
    pub returned: i128,
}

#[contractevent]
pub struct ClaimMade {
    pub vault_id: u64,
    pub heir: Address,
    pub amount: i128,
    pub remaining_balance: i128,
}

// ---------------------------------------------------------------------------
// Contract error enum
// ---------------------------------------------------------------------------

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    /// init() was called a second time.
    AlreadyInitialized = 1,
    /// init() has not been called yet.
    NotInitialized = 2,
    /// interval_secs is below min_interval_secs.
    IntervalTooShort = 3,
    /// Heirs list is empty.
    NoHeirs = 4,
    /// Heirs list exceeds the 10-entry limit.
    TooManyHeirs = 5,
    /// An heir's basis-point share is zero.
    ZeroBps = 6,
    /// Heir shares do not sum to exactly 10,000.
    BadBpsSum = 7,
    /// Two heirs share the same address.
    DuplicateHeir = 8,
    /// The owner appears in the heirs list.
    OwnerIsHeir = 9,
    /// Vault id does not exist.
    VaultNotFound = 10,
    /// The vault has been closed by the owner.
    VaultClosed = 11,
    /// The vault is matured (deadline passed); operation not allowed.
    VaultMatured = 12,
    /// The vault has not matured yet; operation requires maturity.
    NotMatured = 13,
    /// deposit/withdraw amount is zero or negative.
    InvalidAmount = 14,
    /// Withdraw amount exceeds the vault balance.
    InsufficientBalance = 15,
    /// The caller is not in the heirs list.
    NotAnHeir = 16,
    /// The heir has already claimed their share.
    AlreadyClaimed = 17,
    /// All heirs have claimed; vault is fully settled.
    AlreadySettled = 18,
    /// Arithmetic overflow during balance computation.
    Overflow = 19,
}

// ---------------------------------------------------------------------------
// Vault status (returned by status())
// ---------------------------------------------------------------------------

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Status {
    /// Deadline has not passed; owner can heartbeat/withdraw/close.
    Active,
    /// Deadline passed; heirs can claim; not all have claimed yet.
    Matured,
    /// Closed by the owner before maturity.
    Closed,
    /// All heirs have claimed.
    Settled,
}

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

#[contract]
pub struct HeirloomVault;

#[contractimpl]
impl HeirloomVault {
    // -----------------------------------------------------------------------
    // Initialisation
    // -----------------------------------------------------------------------

    /// Set the minimum heartbeat interval once. Errors on second call.
    pub fn init(env: Env, min_interval_secs: u64) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::MinIntervalSecs) {
            return Err(Error::AlreadyInitialized);
        }
        env.storage()
            .instance()
            .set(&DataKey::MinIntervalSecs, &min_interval_secs);
        env.storage().instance().set(&DataKey::NextVaultId, &0u64);
        Self::bump_instance(&env);
        Ok(())
    }

    // -----------------------------------------------------------------------
    // Vault creation
    // -----------------------------------------------------------------------

    /// Create a new vault. Returns the new vault id.
    /// Rules: interval_secs >= min_interval_secs; 1–10 heirs; each share >= 1 bp;
    /// shares sum to 10,000; no duplicate heir; owner may not be an heir.
    pub fn create_vault(
        env: Env,
        owner: Address,
        token: Address,
        interval_secs: u64,
        heirs: Vec<Heir>,
    ) -> Result<u64, Error> {
        owner.require_auth();

        let min: u64 = env
            .storage()
            .instance()
            .get(&DataKey::MinIntervalSecs)
            .ok_or(Error::NotInitialized)?;

        if interval_secs < min {
            return Err(Error::IntervalTooShort);
        }

        let n = heirs.len();
        if n == 0 {
            return Err(Error::NoHeirs);
        }
        if n > 10 {
            return Err(Error::TooManyHeirs);
        }

        let mut bps_sum: u32 = 0;
        for i in 0..n {
            let heir = heirs.get(i).unwrap();
            if heir.bps == 0 {
                return Err(Error::ZeroBps);
            }
            bps_sum = bps_sum.checked_add(heir.bps).ok_or(Error::Overflow)?;
            if heir.address == owner {
                return Err(Error::OwnerIsHeir);
            }
            // Check for duplicates against all earlier entries.
            for j in 0..i {
                if heirs.get(j).unwrap().address == heir.address {
                    return Err(Error::DuplicateHeir);
                }
            }
        }

        if bps_sum != 10_000 {
            return Err(Error::BadBpsSum);
        }

        let now = env.ledger().timestamp();
        let deadline = now.checked_add(interval_secs).ok_or(Error::Overflow)?;

        // Build the parallel `claimed` vec (all false) and claims_remaining.
        let mut claimed: Vec<bool> = vec![&env];
        for _ in 0..n {
            claimed.push_back(false);
        }

        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextVaultId)
            .ok_or(Error::NotInitialized)?;
        let next_id = id.checked_add(1).ok_or(Error::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::NextVaultId, &next_id);

        let vault = VaultState {
            owner: owner.clone(),
            token: token.clone(),
            interval_secs,
            deadline,
            balance: 0,
            heirs,
            claimed,
            matured_balance: 0,
            claims_remaining: n,
            closed: false,
        };

        env.storage().persistent().set(&DataKey::Vault(id), &vault);
        Self::bump_vault(&env, id);
        Self::bump_instance(&env);

        env.events().publish_event(&VaultCreated {
            vault_id: id,
            owner,
            token,
            interval_secs,
        });

        Ok(id)
    }

    // -----------------------------------------------------------------------
    // Deposit
    // -----------------------------------------------------------------------

    /// Deposit `amount` tokens from `from` into the vault. Anyone may fund
    /// a vault; the caller must authorise the transfer.
    pub fn deposit(env: Env, vault_id: u64, from: Address, amount: i128) -> Result<(), Error> {
        from.require_auth();

        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }

        let mut vault = Self::load_vault(&env, vault_id)?;

        if vault.closed {
            return Err(Error::VaultClosed);
        }
        let now = env.ledger().timestamp();
        if now >= vault.deadline {
            return Err(Error::VaultMatured);
        }

        token::Client::new(&env, &vault.token).transfer(
            &from,
            env.current_contract_address(),
            &amount,
        );

        vault.balance = vault.balance.checked_add(amount).ok_or(Error::Overflow)?;
        let new_balance = vault.balance;
        Self::save_vault(&env, vault_id, &vault);

        env.events().publish_event(&DepositMade {
            vault_id,
            from,
            amount,
            new_balance,
        });

        Ok(())
    }

    // -----------------------------------------------------------------------
    // Heartbeat
    // -----------------------------------------------------------------------

    /// Owner proves liveness: resets the deadline to now + interval_secs.
    /// Rejected if the deadline has already passed (vault is then final).
    ///
    /// Decision: once the deadline passes the vault is matured and final.
    /// A late heartbeat is an error. There is no rescue after maturity.
    pub fn heartbeat(env: Env, vault_id: u64) -> Result<(), Error> {
        let mut vault = Self::load_vault(&env, vault_id)?;

        vault.owner.require_auth();

        if vault.closed {
            return Err(Error::VaultClosed);
        }

        let now = env.ledger().timestamp();
        // The deadline is exclusive on the living side: now < deadline → active.
        // A heartbeat is valid only while now < deadline.
        if now >= vault.deadline {
            return Err(Error::VaultMatured);
        }

        vault.deadline = now
            .checked_add(vault.interval_secs)
            .ok_or(Error::Overflow)?;
        let new_deadline = vault.deadline;
        let owner = vault.owner.clone();
        Self::save_vault(&env, vault_id, &vault);

        env.events().publish_event(&HeartbeatSent {
            vault_id,
            owner,
            new_deadline,
        });

        Ok(())
    }

    // -----------------------------------------------------------------------
    // Withdraw
    // -----------------------------------------------------------------------

    /// Owner withdraws `amount` tokens before the deadline. Does not reset
    /// the deadline (not a heartbeat).
    pub fn withdraw(env: Env, vault_id: u64, amount: i128) -> Result<(), Error> {
        let mut vault = Self::load_vault(&env, vault_id)?;

        vault.owner.require_auth();

        if vault.closed {
            return Err(Error::VaultClosed);
        }

        let now = env.ledger().timestamp();
        if now >= vault.deadline {
            return Err(Error::VaultMatured);
        }

        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if amount > vault.balance {
            return Err(Error::InsufficientBalance);
        }

        vault.balance = vault.balance.checked_sub(amount).ok_or(Error::Overflow)?;
        let new_balance = vault.balance;
        let owner = vault.owner.clone();
        token::Client::new(&env, &vault.token).transfer(
            &env.current_contract_address(),
            &vault.owner,
            &amount,
        );
        Self::save_vault(&env, vault_id, &vault);

        env.events().publish_event(&WithdrawMade {
            vault_id,
            owner,
            amount,
            new_balance,
        });

        Ok(())
    }

    // -----------------------------------------------------------------------
    // Close
    // -----------------------------------------------------------------------

    /// Owner closes the vault, returning the full balance. Only before the
    /// deadline. Marks the vault closed; all further calls are rejected.
    pub fn close(env: Env, vault_id: u64) -> Result<(), Error> {
        let mut vault = Self::load_vault(&env, vault_id)?;

        vault.owner.require_auth();

        if vault.closed {
            return Err(Error::VaultClosed);
        }

        let now = env.ledger().timestamp();
        if now >= vault.deadline {
            return Err(Error::VaultMatured);
        }

        let balance = vault.balance;
        vault.balance = 0;
        vault.closed = true;
        let owner = vault.owner.clone();

        if balance > 0 {
            token::Client::new(&env, &vault.token).transfer(
                &env.current_contract_address(),
                &vault.owner,
                &balance,
            );
        }

        Self::save_vault(&env, vault_id, &vault);

        env.events().publish_event(&VaultClosed {
            vault_id,
            owner,
            returned: balance,
        });

        Ok(())
    }

    // -----------------------------------------------------------------------
    // Claim
    // -----------------------------------------------------------------------

    /// Heir claims their share after the deadline.
    ///
    /// Decision (rounding): the heir's payout is
    ///   `matured_balance * bps / 10_000` (integer division, rounds down).
    /// The leftover units (at most heirs.len() - 1) go to the last heir
    /// who claims. This is implemented by tracking `claims_remaining`: when
    /// it reaches 1 the final claimant receives `balance` (whatever remains),
    /// which absorbs all rounding dust. This guarantees the contract ends
    /// at exactly zero after all claims.
    ///
    /// Decision (deadline boundary): the deadline is exclusive on the living
    /// side and inclusive on the matured side. A claim is valid when
    /// `now >= deadline`. A heartbeat is valid when `now < deadline`.
    /// Tests pin this boundary at exactly `deadline - 1` and `deadline`.
    pub fn claim(env: Env, vault_id: u64, heir: Address) -> Result<(), Error> {
        heir.require_auth();

        let mut vault = Self::load_vault(&env, vault_id)?;

        if vault.closed {
            return Err(Error::VaultClosed);
        }

        let now = env.ledger().timestamp();
        if now < vault.deadline {
            return Err(Error::NotMatured);
        }

        if vault.claims_remaining == 0 {
            return Err(Error::AlreadySettled);
        }

        // Find the heir index.
        let n = vault.heirs.len();
        let mut heir_idx: Option<u32> = None;
        for i in 0..n {
            if vault.heirs.get(i).unwrap().address == heir {
                heir_idx = Some(i);
                break;
            }
        }
        let idx = heir_idx.ok_or(Error::NotAnHeir)?;

        if vault.claimed.get(idx).unwrap() {
            return Err(Error::AlreadyClaimed);
        }

        // Snapshot balance on first claim.
        if vault.matured_balance == 0 && vault.claims_remaining == n {
            vault.matured_balance = vault.balance;
        }

        let bps = vault.heirs.get(idx).unwrap().bps as i128;

        let amount = if vault.claims_remaining == 1 {
            // Last claimer gets whatever remains (absorbs rounding dust).
            vault.balance
        } else {
            vault
                .matured_balance
                .checked_mul(bps)
                .ok_or(Error::Overflow)?
                .checked_div(10_000)
                .ok_or(Error::Overflow)?
        };

        vault.claimed.set(idx, true);
        vault.claims_remaining = vault
            .claims_remaining
            .checked_sub(1)
            .ok_or(Error::Overflow)?;
        vault.balance = vault.balance.checked_sub(amount).ok_or(Error::Overflow)?;
        let remaining_balance = vault.balance;

        if amount > 0 {
            token::Client::new(&env, &vault.token).transfer(
                &env.current_contract_address(),
                &heir,
                &amount,
            );
        }

        Self::save_vault(&env, vault_id, &vault);

        env.events().publish_event(&ClaimMade {
            vault_id,
            heir,
            amount,
            remaining_balance,
        });

        Ok(())
    }

    // -----------------------------------------------------------------------
    // Read-only
    // -----------------------------------------------------------------------

    pub fn get_vault(env: Env, vault_id: u64) -> Result<VaultState, Error> {
        let vault = Self::load_vault(&env, vault_id)?;
        // Extends storage TTL. As a submitted transaction this costs a fee and writes
        // a TTL-extension ledger change. As a simulation/preflight it is free.
        Self::bump_vault(&env, vault_id);
        Ok(vault)
    }

    pub fn status(env: Env, vault_id: u64) -> Result<Status, Error> {
        let vault = Self::load_vault(&env, vault_id)?;
        // Extends storage TTL — same cost note as get_vault.
        Self::bump_vault(&env, vault_id);
        Ok(Self::compute_status(&env, &vault))
    }

    /// Seconds remaining until the deadline; zero when matured.
    pub fn time_left(env: Env, vault_id: u64) -> Result<u64, Error> {
        let vault = Self::load_vault(&env, vault_id)?;
        Self::bump_vault(&env, vault_id);
        let now = env.ledger().timestamp();
        if now >= vault.deadline {
            Ok(0)
        } else {
            Ok(vault.deadline - now)
        }
    }

    /// Amount the heir can claim right now; 0 if not claimable.
    /// Also extends the storage TTL for this vault. As a submitted transaction this costs
    /// a fee and writes a TTL-extension ledger change; as a simulation it is free.
    pub fn claimable(env: Env, vault_id: u64, heir: Address) -> Result<i128, Error> {
        let vault = Self::load_vault(&env, vault_id)?;
        Self::bump_vault(&env, vault_id);

        if vault.closed {
            return Ok(0);
        }
        let now = env.ledger().timestamp();
        if now < vault.deadline {
            return Ok(0);
        }
        if vault.claims_remaining == 0 {
            return Ok(0);
        }

        let n = vault.heirs.len();
        for i in 0..n {
            let h = vault.heirs.get(i).unwrap();
            if h.address == heir {
                if vault.claimed.get(i).unwrap() {
                    return Ok(0);
                }
                let snapshot = if vault.matured_balance > 0 {
                    vault.matured_balance
                } else {
                    vault.balance
                };
                let amount = if vault.claims_remaining == 1 {
                    vault.balance
                } else {
                    snapshot
                        .checked_mul(h.bps as i128)
                        .ok_or(Error::Overflow)?
                        .checked_div(10_000)
                        .ok_or(Error::Overflow)?
                };
                return Ok(amount);
            }
        }
        Ok(0)
    }

    /// Extend the storage TTL for this vault. Anyone may call.
    pub fn bump(env: Env, vault_id: u64) -> Result<(), Error> {
        let _ = Self::load_vault(&env, vault_id)?;
        Self::bump_vault(&env, vault_id);
        Self::bump_instance(&env);
        Ok(())
    }

    // -----------------------------------------------------------------------
    // Internal helpers
    // -----------------------------------------------------------------------

    fn load_vault(env: &Env, vault_id: u64) -> Result<VaultState, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Vault(vault_id))
            .ok_or(Error::VaultNotFound)
    }

    fn save_vault(env: &Env, vault_id: u64, vault: &VaultState) {
        env.storage()
            .persistent()
            .set(&DataKey::Vault(vault_id), vault);
        Self::bump_vault(env, vault_id);
        Self::bump_instance(env);
    }

    fn bump_vault(env: &Env, vault_id: u64) {
        env.storage().persistent().extend_ttl(
            &DataKey::Vault(vault_id),
            EXTEND_THRESHOLD,
            EXTEND_TO_LEDGERS,
        );
    }

    fn bump_instance(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(EXTEND_THRESHOLD, EXTEND_TO_LEDGERS);
    }

    fn compute_status(env: &Env, vault: &VaultState) -> Status {
        if vault.closed {
            return Status::Closed;
        }
        if vault.claims_remaining == 0 {
            return Status::Settled;
        }
        let now = env.ledger().timestamp();
        if now >= vault.deadline {
            Status::Matured
        } else {
            Status::Active
        }
    }
}

// ---------------------------------------------------------------------------
// Test-only helpers (outside #[contractimpl] to avoid contract spec errors)
// ---------------------------------------------------------------------------

#[cfg(any(test, feature = "testutils"))]
pub fn check_invariant(env: &Env, contract: &Address, token: &Address, vault_ids: &[u64]) -> bool {
    env.as_contract(contract, || {
        let client = token::Client::new(env, token);
        let contract_balance = client.balance(contract);
        let mut vault_sum: i128 = 0;
        for &id in vault_ids {
            if let Some(v) = env
                .storage()
                .persistent()
                .get::<DataKey, VaultState>(&DataKey::Vault(id))
            {
                vault_sum += v.balance;
            }
        }
        contract_balance == vault_sum
    })
}
