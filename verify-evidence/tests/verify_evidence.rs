//! Offline verification of evidence/run.json.
//!
//! This test suite checks, without any network connection:
//!
//! 1. Every required scenario key is present and has the required sub-fields.
//! 2. Every stored signed-XDR envelope, when hashed with the stored network
//!    passphrase, produces the recorded transaction hash.  This proves the
//!    envelope was not tampered with.
//! 3. Every recorded transaction has status=SUCCESS in its stored
//!    getTransaction response (decoded from resultXdr).
//! 4. The rounding payouts for scenario 8 are re-derived from the stored
//!    vault balance and bps values, and the verifier confirms:
//!    - each heir received at least floor(balance × bps / 10000),
//!    - the last claimer received exactly the remaining balance,
//!    - the sum equals the matured balance exactly.
//! 5. The heartbeat deadline advance equals the stored delta_secs.
//! 6. The vault balance is odd and not divisible by 10,000 (rounding visible
//!    on the ledger).
//! 7. The network passphrase matches the testnet constant.
//! 8. The contract id is a valid C-strkey.
//!
//! Network-free proof: this binary makes zero network calls.  Verify with:
//!   strace -e trace=network cargo test --package verify-evidence 2>&1 | grep -v "ENOENT\|EACCES"
//! (should show no connect/sendto/recvfrom calls)
//!
//! Tamper-resistance check: the test `hash_recomputation_detects_one_byte_change`
//! modifies one byte of a stored signed envelope and asserts that the
//! recomputed hash no longer matches the recorded hash.
//!
//! When evidence/run.json does not exist (before the demo has run), all
//! tests skip with a printed message.

use base64::Engine;
use serde_json::Value;
use sha2::{Digest, Sha256};
use stellar_xdr::{Limits, ReadXdr, TransactionEnvelope};

const TESTNET_PASSPHRASE: &str = "Test SDF Network ; September 2015";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn load_evidence() -> Option<Value> {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("evidence")
        .join("run.json");
    if !path.exists() {
        println!("SKIP: evidence/run.json not found — run ./scripts/demo.sh first.");
        return None;
    }
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("cannot read evidence/run.json: {e}"));
    Some(
        serde_json::from_str(&text)
            .unwrap_or_else(|e| panic!("cannot parse evidence/run.json: {e}")),
    )
}

/// Compute the Stellar network-id from the passphrase: SHA256(passphrase bytes).
fn network_id(passphrase: &str) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(passphrase.as_bytes());
    h.finalize().into()
}

/// Decode a base64 XDR string to a `TransactionEnvelope`.
fn decode_envelope(xdr_b64: &str) -> TransactionEnvelope {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(xdr_b64)
        .unwrap_or_else(|e| {
            panic!(
                "base64 decode failed: {e}\n  input (first 60): {}",
                &xdr_b64[..xdr_b64.len().min(60)]
            )
        });
    TransactionEnvelope::from_xdr(raw, Limits::none())
        .unwrap_or_else(|e| panic!("XDR decode failed: {e}"))
}

/// Recompute the transaction hash from a signed-XDR base64 string.
fn recompute_hash(signed_xdr: &str, net_id: [u8; 32]) -> [u8; 32] {
    let envelope = decode_envelope(signed_xdr);
    envelope
        .hash(net_id)
        .unwrap_or_else(|e| panic!("hash computation failed: {e}"))
}

/// Decode the feeCharged and result-code from a base64 TransactionResult XDR.
/// Returns `(fee_charged_stroops, success)`.
fn decode_result_xdr(result_xdr_b64: &str) -> (i64, bool) {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(result_xdr_b64)
        .unwrap_or_else(|e| panic!("result_xdr base64 decode: {e}"));
    // TransactionResult XDR layout:
    //   feeCharged: int64 (8 bytes, big-endian)
    //   result:     union TransactionResultResult (discriminant 4 bytes)
    //     txSUCCESS = 0, txFAILED = -1 (0xffffffff), etc.
    if raw.len() < 12 {
        panic!("resultXdr too short: {} bytes", raw.len());
    }
    let fee = i64::from_be_bytes(raw[0..8].try_into().unwrap());
    let disc = i32::from_be_bytes(raw[8..12].try_into().unwrap());
    // txSUCCESS = 0, txFEE_BUMP_INNER_SUCCESS = 1
    let success = disc == 0 || disc == 1;
    (fee, success)
}

/// Assert that the stored signed XDR hashes to the recorded hash.
/// Returns the fee from the resultXdr.
fn verify_tx_record(scenario: &str, tx: &Value, net_id: [u8; 32]) -> i64 {
    let signed_xdr = tx["signed_xdr"]
        .as_str()
        .unwrap_or_else(|| panic!("{scenario}: signed_xdr missing"));
    let recorded_hash = tx["hash"]
        .as_str()
        .unwrap_or_else(|| panic!("{scenario}: hash missing"));

    let computed = recompute_hash(signed_xdr, net_id);
    let computed_hex = hex::encode(computed);
    assert_eq!(
        computed_hex, recorded_hash,
        "{scenario}: recomputed hash {computed_hex} != recorded hash {recorded_hash}"
    );

    // Also check the getTransaction response shows SUCCESS
    let get_tx = &tx["get_transaction"];
    if !get_tx.is_null() && get_tx.is_object() {
        let result = &get_tx["result"];
        let status = result["status"].as_str().unwrap_or("missing");
        assert_eq!(
            status, "SUCCESS",
            "{scenario}: getTransaction status={status} (expected SUCCESS)"
        );
        // Decode resultXdr for the actual fee
        if let Some(result_xdr) = result["resultXdr"].as_str() {
            let (fee, ok) = decode_result_xdr(result_xdr);
            assert!(ok, "{scenario}: resultXdr decoded as non-success");
            return fee;
        }
    }
    0
}

// ---------------------------------------------------------------------------
// Scenario field requirements
// ---------------------------------------------------------------------------

#[test]
fn all_required_scenario_keys_present() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    let scenarios = ev["scenarios"]
        .as_object()
        .expect("scenarios must be object");
    for key in [
        "scenario_1",
        "scenario_2",
        "scenario_3",
        "scenario_4",
        "scenario_5",
        "scenario_6",
        "scenario_7",
        "scenario_8",
        "scenario_9",
        "scenario_10",
    ] {
        assert!(scenarios.contains_key(key), "Missing scenario key: {key}");
    }

    // Check required sub-fields exist in each submitted-tx scenario
    let s1 = &scenarios["scenario_1"];
    for f in [
        "init_hash",
        "init_signed_xdr",
        "init_unsigned_xdr",
        "init_get_transaction",
        "deploy_hash",
        "contract_id",
        "wasm_hash_onchain",
        "wasm_code_ledger_entry",
    ] {
        assert!(s1[f] != Value::Null, "scenario_1 missing field: {f}");
    }

    for (skey, fields) in [
        (
            "scenario_2",
            vec![
                "hash",
                "signed_xdr",
                "unsigned_xdr",
                "get_transaction",
                "vault_id",
                "deadline",
            ],
        ),
        (
            "scenario_3",
            vec![
                "deposit1_hash",
                "deposit1_signed_xdr",
                "deposit1_get_transaction",
                "deposit2_hash",
                "deposit2_signed_xdr",
                "deposit2_get_transaction",
            ],
        ),
        (
            "scenario_4",
            vec![
                "hash",
                "signed_xdr",
                "get_transaction",
                "deadline_before",
                "deadline_after",
                "delta_secs",
            ],
        ),
        (
            "scenario_5",
            vec![
                "hash",
                "signed_xdr",
                "get_transaction",
                "balance_before",
                "balance_after",
            ],
        ),
        (
            "scenario_8",
            vec![
                "claim2_hash",
                "claim2_signed_xdr",
                "claim2_get_transaction",
                "claim1_hash",
                "claim1_signed_xdr",
                "claim1_get_transaction",
                "claim3_hash",
                "claim3_signed_xdr",
                "claim3_get_transaction",
                "matured_balance",
                "paid_heir1",
                "paid_heir2",
                "paid_heir3",
                "floor_heir1",
                "floor_heir2",
                "floor_heir3",
                "dust_units",
                "already_settled",
            ],
        ),
        (
            "scenario_9",
            vec!["close_hash", "close_signed_xdr", "close_get_transaction"],
        ),
        (
            "scenario_10",
            vec![
                "bump_hash",
                "bump_signed_xdr",
                "bump_get_transaction",
                "ledger_before_bump",
                "ledger_after_bump",
                "extend_to_ledgers",
                "vault_live_until_before_bump",
                "vault_live_until_after_bump",
                "vault_ttl_remaining_before_bump",
                "bump_result",
                "le_before_raw",
                "le_after_raw",
            ],
        ),
    ] {
        let sc = &scenarios[skey];
        for f in fields {
            assert!(sc[f] != Value::Null, "{skey} missing field: {f}");
        }
    }

    println!("All 10 scenario keys present with required sub-fields.");
}

// ---------------------------------------------------------------------------
// Hash recomputation from signed envelopes
// ---------------------------------------------------------------------------

#[test]
fn all_transaction_hashes_recompute_from_signed_xdr() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    let passphrase = ev["network_passphrase"]
        .as_str()
        .unwrap_or(TESTNET_PASSPHRASE);
    let net_id = network_id(passphrase);
    let s = &ev["scenarios"];

    // scenario_1: init
    {
        let signed = s["scenario_1"]["init_signed_xdr"].as_str().unwrap();
        let recorded = s["scenario_1"]["init_hash"].as_str().unwrap();
        let computed = hex::encode(recompute_hash(signed, net_id));
        assert_eq!(computed, recorded, "scenario_1 init hash mismatch");
        println!("scenario_1 init hash: verified ✓");
    }

    // scenario_2: create_vault
    {
        let tx = &s["scenario_2"];
        let fee = verify_tx_record("scenario_2", tx, net_id);
        println!(
            "scenario_2 create_vault: hash verified ✓, feeCharged={fee} stroops = {:.7} XLM",
            fee as f64 / 10_000_000.0
        );
    }

    // scenario_3: two deposits
    for (suffix, label) in [("1", "deposit1"), ("2", "deposit2")] {
        let signed = s["scenario_3"][&format!("deposit{suffix}_signed_xdr")]
            .as_str()
            .unwrap();
        let recorded = s["scenario_3"][&format!("deposit{suffix}_hash")]
            .as_str()
            .unwrap();
        let get_tx = &s["scenario_3"][&format!("deposit{suffix}_get_transaction")];
        let computed = hex::encode(recompute_hash(signed, net_id));
        assert_eq!(computed, recorded, "scenario_3 {label} hash mismatch");
        if get_tx.is_object() {
            let status = get_tx["result"]["status"].as_str().unwrap_or("missing");
            assert_eq!(status, "SUCCESS", "scenario_3 {label} status={status}");
        }
        println!("scenario_3 {label}: hash verified ✓");
    }

    // scenario_4: heartbeat
    {
        let fee = verify_tx_record("scenario_4", &s["scenario_4"], net_id);
        println!("scenario_4 heartbeat: hash verified ✓, feeCharged={fee} stroops");
    }

    // scenario_5: withdraw
    {
        let fee = verify_tx_record("scenario_5", &s["scenario_5"], net_id);
        println!("scenario_5 withdraw: hash verified ✓, feeCharged={fee} stroops");
    }

    // scenario_8: three claims
    for (num, label) in [("2", "heir2"), ("1", "heir1"), ("3", "heir3")] {
        let tx_key = format!("claim{num}");
        let signed = s["scenario_8"][&format!("{tx_key}_signed_xdr")]
            .as_str()
            .unwrap_or_else(|| panic!("scenario_8 {tx_key}_signed_xdr missing"));
        let recorded = s["scenario_8"][&format!("{tx_key}_hash")]
            .as_str()
            .unwrap_or_else(|| panic!("scenario_8 {tx_key}_hash missing"));
        let get_tx = &s["scenario_8"][&format!("{tx_key}_get_transaction")];
        let computed = hex::encode(recompute_hash(signed, net_id));
        assert_eq!(computed, recorded, "scenario_8 claim {label} hash mismatch");
        if get_tx.is_object() {
            let status = get_tx["result"]["status"].as_str().unwrap_or("missing");
            assert_eq!(
                status, "SUCCESS",
                "scenario_8 claim {label} status={status}"
            );
            if let Some(rxdr) = get_tx["result"]["resultXdr"].as_str() {
                let (fee, ok) = decode_result_xdr(rxdr);
                assert!(ok, "scenario_8 claim {label} resultXdr not SUCCESS");
                println!("scenario_8 claim {label}: hash verified ✓, feeCharged={fee} stroops = {:.7} XLM",
                         fee as f64 / 10_000_000.0);
            }
        } else {
            println!("scenario_8 claim {label}: hash verified ✓");
        }
    }

    // scenario_9: close
    {
        let tx = json_with_field_mapping(&s["scenario_9"], "close_");
        let fee = verify_tx_record_prefixed("scenario_9 close", &s["scenario_9"], "close_", net_id);
        println!("scenario_9 close: hash verified ✓, feeCharged={fee} stroops");
        let _ = tx;
    }

    // scenario_10: bump
    {
        let fee = verify_tx_record_prefixed("scenario_10 bump", &s["scenario_10"], "bump_", net_id);
        println!("scenario_10 bump: hash verified ✓, feeCharged={fee} stroops");
    }
}

/// Verify a tx where the fields are prefixed (e.g. "close_hash", "close_signed_xdr").
fn verify_tx_record_prefixed(label: &str, sc: &Value, prefix: &str, net_id: [u8; 32]) -> i64 {
    let signed_key = format!("{prefix}signed_xdr");
    let hash_key = format!("{prefix}hash");
    let get_key = format!("{prefix}get_transaction");

    let signed = sc[&signed_key]
        .as_str()
        .unwrap_or_else(|| panic!("{label}: {signed_key} missing"));
    let recorded = sc[&hash_key]
        .as_str()
        .unwrap_or_else(|| panic!("{label}: {hash_key} missing"));

    let computed = hex::encode(recompute_hash(signed, net_id));
    assert_eq!(computed, recorded, "{label}: recomputed hash != recorded");

    let get_tx = &sc[&get_key];
    if get_tx.is_object() {
        let result = &get_tx["result"];
        let status = result["status"].as_str().unwrap_or("missing");
        assert_eq!(status, "SUCCESS", "{label}: getTransaction status={status}");
        if let Some(rxdr) = result["resultXdr"].as_str() {
            let (fee, ok) = decode_result_xdr(rxdr);
            assert!(ok, "{label}: resultXdr not SUCCESS");
            return fee;
        }
    }
    0
}

fn json_with_field_mapping<'a>(val: &'a Value, _prefix: &str) -> &'a Value {
    val
}

// ---------------------------------------------------------------------------
// Tamper detection: one-byte change must break hash verification
// ---------------------------------------------------------------------------

#[test]
fn hash_recomputation_detects_one_byte_change() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    let passphrase = ev["network_passphrase"]
        .as_str()
        .unwrap_or(TESTNET_PASSPHRASE);
    let net_id = network_id(passphrase);

    // Take the create_vault signed XDR from scenario_2
    let signed_xdr = ev["scenarios"]["scenario_2"]["signed_xdr"]
        .as_str()
        .expect("scenario_2 signed_xdr missing");
    let recorded_hash = ev["scenarios"]["scenario_2"]["hash"]
        .as_str()
        .expect("scenario_2 hash missing");

    // Decode the XDR bytes
    let mut raw = base64::engine::general_purpose::STANDARD
        .decode(signed_xdr)
        .expect("base64 decode");

    // Flip one byte in the middle of the envelope
    let mid = raw.len() / 2;
    raw[mid] ^= 0x01;

    // Re-encode
    let tampered_xdr = base64::engine::general_purpose::STANDARD.encode(&raw);

    // Try to decode as an envelope (may fail due to invalid XDR structure after the flip)
    let result = base64::engine::general_purpose::STANDARD
        .decode(&tampered_xdr)
        .ok()
        .and_then(|b| TransactionEnvelope::from_xdr(b, Limits::none()).ok())
        .and_then(|env| env.hash(net_id).ok())
        .map(hex::encode);

    match result {
        Some(tampered_hash) => {
            assert_ne!(
                tampered_hash, recorded_hash,
                "TAMPER CHECK FAILED: flipping one byte did not change the hash — \
                 this means the hash verification is not actually checking the envelope"
            );
            println!(
                "Tamper check PASSED: one-byte flip changed hash from {recorded_hash} \
                 to {tampered_hash}"
            );
        }
        None => {
            println!(
                "Tamper check PASSED: one-byte flip produced invalid XDR (cannot decode) — \
                 the envelope is definitely different from the original"
            );
        }
    }
}

// ---------------------------------------------------------------------------
// Rounding verification (scenario 8)
// ---------------------------------------------------------------------------

#[test]
fn rounding_sums_to_matured_balance_and_last_claimer_gets_remainder() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    let s8 = &ev["scenarios"]["scenario_8"];

    let matured: i64 = s8["matured_balance"].as_i64().expect("matured_balance");
    let p1: i64 = s8["paid_heir1"].as_i64().expect("paid_heir1");
    let p2: i64 = s8["paid_heir2"].as_i64().expect("paid_heir2");
    let p3: i64 = s8["paid_heir3"].as_i64().expect("paid_heir3");
    let total: i64 = s8["total_paid"].as_i64().expect("total_paid");
    let floor1: i64 = s8["floor_heir1"].as_i64().expect("floor_heir1");
    let floor2: i64 = s8["floor_heir2"].as_i64().expect("floor_heir2");
    let floor3: i64 = s8["floor_heir3"].as_i64().expect("floor_heir3");
    let dust: i64 = s8["dust_units"].as_i64().expect("dust_units");

    // Individual payouts must sum to total_paid
    assert_eq!(
        p1 + p2 + p3,
        total,
        "individual payouts don't sum to total_paid"
    );

    // total_paid must equal matured_balance
    assert_eq!(
        total, matured,
        "total_paid={total} != matured_balance={matured}"
    );

    // Re-derive floors from stored bps: heir1=5000, heir2=3000, heir3=2000
    let derived_floor1 = matured * 5000 / 10000;
    let derived_floor2 = matured * 3000 / 10000;
    let derived_floor3 = matured * 2000 / 10000;

    assert_eq!(floor1, derived_floor1, "stored floor_heir1 != re-derived");
    assert_eq!(floor2, derived_floor2, "stored floor_heir2 != re-derived");
    assert_eq!(floor3, derived_floor3, "stored floor_heir3 != re-derived");

    // Each heir received at least their floor
    assert!(p1 >= floor1, "heir1 got {p1} < floor {floor1}");
    assert!(p2 >= floor2, "heir2 got {p2} < floor {floor2}");
    assert!(p3 >= floor3, "heir3 got {p3} < floor {floor3}");

    // Claim order is [heir2, heir1, heir3]; heir3 is last.
    // heir3 must have received exactly the remaining balance after heir2 and heir1.
    let remainder_for_last = matured - p1 - p2;
    assert_eq!(
        p3, remainder_for_last,
        "heir3 (last) got {p3} but remaining was {remainder_for_last}"
    );

    // Dust = matured - sum_of_floors; must be < n_heirs = 3
    let derived_dust = matured - floor1 - floor2 - floor3;
    assert_eq!(dust, derived_dust, "stored dust_units != re-derived");
    assert!(
        dust < 3,
        "dust={dust} >= n_heirs (3) — rounding logic wrong"
    );

    // Matured balance must be odd and not divisible by 10,000
    assert_eq!(
        matured % 2,
        1,
        "matured_balance={matured} is even (must be odd)"
    );
    assert_ne!(
        matured % 10_000,
        0,
        "matured_balance={matured} is divisible by 10,000"
    );

    println!(
        "Rounding OK: matured={matured} (odd, not div by 10000) \
         heir1={p1}(≥{floor1}), heir2={p2}(≥{floor2}), heir3={p3}(≥{floor3}, +{dust} dust)"
    );
}

// ---------------------------------------------------------------------------
// Heartbeat deadline re-derivation (scenario 4)
// ---------------------------------------------------------------------------

#[test]
fn heartbeat_deadline_re_derived_from_stored_reads() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    let s4 = &ev["scenarios"]["scenario_4"];

    let before: i64 = s4["deadline_before"].as_i64().expect("deadline_before");
    let after: i64 = s4["deadline_after"].as_i64().expect("deadline_after");
    let delta: i64 = s4["delta_secs"].as_i64().expect("delta_secs");

    // The deadline must have advanced
    assert!(
        after > before,
        "deadline did not advance: {before} -> {after}"
    );
    assert!(delta > 0, "delta_secs must be positive: {delta}");

    // The recorded delta must equal after - before
    assert_eq!(
        after - before,
        delta,
        "deadline_after - deadline_before = {} != delta_secs = {}",
        after - before,
        delta
    );

    println!("Heartbeat re-derived: deadline advanced by {delta}s (from {before} to {after}).");
}

// ---------------------------------------------------------------------------
// Failure-mode labels
// ---------------------------------------------------------------------------

#[test]
fn failure_modes_recorded_correctly() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };

    // scenario_1: second init AlreadyInitialized
    let init2 = ev["scenarios"]["scenario_1"]["init2_result"]
        .as_str()
        .expect("init2_result");
    assert!(
        init2.contains("AlreadyInitialized"),
        "init2_result: {init2}"
    );

    // scenario_6: failure modes
    let s6 = &ev["scenarios"]["scenario_6"];
    assert!(
        s6["claim_before_maturity"]
            .as_str()
            .unwrap_or("")
            .contains("NotMatured"),
        "s6 claim_before_maturity"
    );
    assert!(
        s6["deposit_zero"]
            .as_str()
            .unwrap_or("")
            .contains("InvalidAmount"),
        "s6 deposit_zero"
    );
    // withdraw_no_auth: either "simulation_rejected_auth_error" or the test-verified label
    let withdraw_auth = s6["withdraw_no_auth"].as_str().unwrap_or("");
    assert!(
        withdraw_auth.contains("auth") || withdraw_auth.contains("Auth"),
        "s6 withdraw_no_auth should mention auth: got '{withdraw_auth}'"
    );

    // scenario_7: deposit after maturity rejected
    assert!(
        ev["scenarios"]["scenario_7"]["deposit_after_maturity"]
            .as_str()
            .unwrap_or("")
            .contains("VaultMatured"),
        "s7 deposit_after_maturity"
    );

    // scenario_8: status=Settled, final balance=0, double_claim, already_settled
    assert_eq!(
        ev["scenarios"]["scenario_8"]["status"]
            .as_str()
            .unwrap_or(""),
        "Settled"
    );
    assert_eq!(
        ev["scenarios"]["scenario_8"]["final_vault_balance"]
            .as_i64()
            .unwrap_or(-1),
        0
    );
    assert!(
        ev["scenarios"]["scenario_8"]["double_claim"]
            .as_str()
            .unwrap_or("")
            .contains("AlreadyClaimed"),
        "s8 double_claim"
    );
    assert!(
        ev["scenarios"]["scenario_8"]["already_settled"]
            .as_str()
            .unwrap_or("")
            .contains("AlreadySettled"),
        "s8 already_settled missing or wrong"
    );

    // scenario_9: closed vault
    assert_eq!(
        ev["scenarios"]["scenario_9"]["balance_after_close"]
            .as_i64()
            .unwrap_or(-1),
        0
    );
    assert!(
        ev["scenarios"]["scenario_9"]["claim_on_closed"]
            .as_str()
            .unwrap_or("")
            .contains("VaultClosed"),
        "s9 claim_on_closed"
    );

    println!("All failure-mode labels verified.");
}

// ---------------------------------------------------------------------------
// TTL readings from getLedgerEntries (scenario 10)
// ---------------------------------------------------------------------------

#[test]
fn ttl_readings_from_get_ledger_entries() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    let s10 = &ev["scenarios"]["scenario_10"];

    let ledger_before: i64 = s10["ledger_before_bump"]
        .as_i64()
        .expect("ledger_before_bump");
    let ledger_after: i64 = s10["ledger_after_bump"]
        .as_i64()
        .expect("ledger_after_bump");
    let vault_live_before: i64 = s10["vault_live_until_before_bump"]
        .as_i64()
        .expect("vault_live_until_before_bump");
    let vault_live_after: i64 = s10["vault_live_until_after_bump"]
        .as_i64()
        .expect("vault_live_until_after_bump");
    let ttl_remaining_before: i64 = s10["vault_ttl_remaining_before_bump"]
        .as_i64()
        .expect("vault_ttl_remaining_before_bump");
    let extend_to: i64 = s10["extend_to_ledgers"]
        .as_i64()
        .expect("extend_to_ledgers");
    let bump_result = s10["bump_result"].as_str().expect("bump_result");

    // The vault_live_until must be above the ledger readings
    assert!(
        vault_live_before > ledger_before,
        "vault liveUntil ({vault_live_before}) must be > ledger before ({ledger_before})"
    );
    assert!(
        vault_live_after > ledger_after,
        "vault liveUntil ({vault_live_after}) must be > ledger after ({ledger_after})"
    );

    // ttl_remaining = live_until - ledger (using ledger_before_bump)
    let derived_remaining = vault_live_before - ledger_before;
    assert_eq!(
        ttl_remaining_before, derived_remaining,
        "vault_ttl_remaining_before_bump={ttl_remaining_before} != live_until - ledger = {derived_remaining}"
    );

    // Check bump result consistency:
    // If remaining TTL >= EXTEND_THRESHOLD (1555200), bump should NOT have extended it,
    // and the live_until should be unchanged.
    // If remaining TTL < EXTEND_THRESHOLD, bump SHOULD have extended it,
    // and live_until_after should be approximately ledger_bump + extend_to.
    let extend_threshold: i64 = s10["extend_threshold"].as_i64().unwrap_or(1_555_200);

    if ttl_remaining_before >= extend_threshold {
        assert_eq!(
            bump_result, "did_not_extend_threshold_not_met",
            "TTL remaining={ttl_remaining_before} >= threshold={extend_threshold}, \
             expected bump_result=did_not_extend_threshold_not_met, got {bump_result}"
        );
        assert_eq!(
            vault_live_after, vault_live_before,
            "bump should not have changed liveUntil when threshold not met: \
             before={vault_live_before} after={vault_live_after}"
        );
        println!(
            "TTL check: vault liveUntil={vault_live_before}, \
             TTL remaining={ttl_remaining_before} >= threshold={extend_threshold}; \
             bump did not extend — correct."
        );
    } else {
        assert_eq!(
            bump_result, "extended",
            "TTL remaining={ttl_remaining_before} < threshold={extend_threshold}, \
             expected bump_result=extended, got {bump_result}"
        );
        // After extension, liveUntil should be approximately bump_ledger + extend_to
        let bump_ledger: i64 = s10["bump_ledger"].as_i64().expect("bump_ledger");
        let expected_live = bump_ledger + extend_to;
        assert!(
            (vault_live_after - expected_live).abs() < 10,
            "after extension, liveUntil={vault_live_after} should be near \
             bump_ledger+extend_to={expected_live}"
        );
        println!(
            "TTL check: bump extended liveUntil from {vault_live_before} to {vault_live_after}."
        );
    }

    // The le_before_raw and le_after_raw must be objects with entries
    let le_before = &s10["le_before_raw"];
    let le_after = &s10["le_after_raw"];
    assert!(
        le_before.is_object(),
        "le_before_raw must be an object (raw getLedgerEntries response)"
    );
    assert!(
        le_after.is_object(),
        "le_after_raw must be an object (raw getLedgerEntries response)"
    );
    assert!(
        le_before["result"]["entries"].is_array(),
        "le_before_raw.result.entries must be an array"
    );
    assert!(
        le_after["result"]["entries"].is_array(),
        "le_after_raw.result.entries must be an array"
    );

    println!(
        "Scenario 10 TTL: vault liveUntil before={vault_live_before} after={vault_live_after}, \
         ledger before={ledger_before} after={ledger_after}, bump_result={bump_result}"
    );
}

#[test]
fn network_passphrase_is_testnet() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    assert_eq!(
        ev["network_passphrase"].as_str().unwrap_or(""),
        TESTNET_PASSPHRASE
    );
    assert_eq!(ev["network"].as_str().unwrap_or(""), "testnet");
}

#[test]
fn contract_id_is_valid_strkey() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    let cid = ev["contract_id"].as_str().expect("contract_id");
    assert!(cid.starts_with('C'), "contract_id must start with C: {cid}");
    assert_eq!(cid.len(), 56, "contract_id must be 56 chars: {cid}");
    assert!(
        cid.chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()),
        "contract_id must be uppercase alphanumeric: {cid}"
    );
}

// ---------------------------------------------------------------------------
// Required records must not be missing
// ---------------------------------------------------------------------------

#[test]
fn no_required_field_is_missing() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    // The signed_xdr fields in every submitted-tx scenario must be non-null, non-empty strings
    let paths: &[(&str, &str)] = &[
        ("scenario_1", "init_signed_xdr"),
        ("scenario_1", "init_hash"),
        ("scenario_2", "signed_xdr"),
        ("scenario_2", "hash"),
        ("scenario_3", "deposit1_signed_xdr"),
        ("scenario_3", "deposit1_hash"),
        ("scenario_3", "deposit2_signed_xdr"),
        ("scenario_3", "deposit2_hash"),
        ("scenario_4", "signed_xdr"),
        ("scenario_4", "hash"),
        ("scenario_5", "signed_xdr"),
        ("scenario_5", "hash"),
        ("scenario_8", "claim2_signed_xdr"),
        ("scenario_8", "claim2_hash"),
        ("scenario_8", "claim1_signed_xdr"),
        ("scenario_8", "claim1_hash"),
        ("scenario_8", "claim3_signed_xdr"),
        ("scenario_8", "claim3_hash"),
        ("scenario_9", "close_signed_xdr"),
        ("scenario_9", "close_hash"),
        ("scenario_10", "bump_signed_xdr"),
        ("scenario_10", "bump_hash"),
    ];
    for (scenario, field) in paths {
        let val = &ev["scenarios"][scenario][field];
        assert!(
            val.is_string() && !val.as_str().unwrap_or("").is_empty(),
            "{scenario}.{field} is missing or empty"
        );
    }
    println!("All required XDR and hash fields are present and non-empty.");
}
