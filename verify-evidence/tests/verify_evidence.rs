//! Offline verification of evidence/run.json.
//!
//! This test:
//!   1. Loads evidence/run.json.
//!   2. Checks that all required scenario keys are present.
//!   3. Re-derives the claim payouts from the stored amounts and bps and asserts
//!      they are consistent (each heir received ≥ floor, sum = matured balance,
//!      last claimer received exactly the remaining balance).
//!   4. Checks that all recorded transaction hashes are valid 64-char hex strings.
//!   5. Checks that failure modes are labelled correctly.
//!   6. Verifies the network passphrase matches the testnet constant.
//!
//! This test opens no network socket. Prove it by running:
//!   cargo test --package verify-evidence
//! in an air-gapped environment or with `unshare -n` on Linux.
//!
//! When evidence/run.json does not exist (e.g. before the demo has run), all
//! tests in this file are skipped with a printed message.

use serde_json::Value;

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

fn is_valid_hash(s: &str) -> bool {
    s.len() == 64 && s.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))
}

fn collect_hashes<'a>(val: &'a Value, out: &mut Vec<(&'a str, &'a str)>, _parent_key: &'a str) {
    match val {
        Value::Object(map) => {
            for (k, v) in map {
                let key: &str = k.as_str();
                if (key.ends_with("_hash") || key == "hash") && v.is_string() {
                    let s = v.as_str().unwrap();
                    // upload_hash may be "none_already_installed" when re-running and the
                    // WASM was already on-chain from a prior run. Skip it in hash validation.
                    if !s.starts_with("none_") {
                        out.push((key, s));
                    }
                } else {
                    collect_hashes(v, out, key);
                }
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_hashes(v, out, _parent_key);
            }
        }
        _ => {}
    }
}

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
    println!("All 10 scenario keys present.");
}

#[test]
fn all_hashes_are_valid_hex() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    let mut hashes = Vec::new();
    collect_hashes(&ev, &mut hashes, "root");
    assert!(!hashes.is_empty(), "No hash fields found");
    for (key, h) in &hashes {
        assert!(
            is_valid_hash(h),
            "Hash field {key}={h} is not 64-char lowercase hex"
        );
        assert_ne!(
            *h, "0000000000000000000000000000000000000000000000000000000000000000",
            "Hash field {key} is all-zeros"
        );
    }
    println!("{} transaction hashes all valid hex.", hashes.len());
}

#[test]
fn rounding_sums_to_matured_balance() {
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

    assert_eq!(
        p1 + p2 + p3,
        total,
        "individual payouts don't sum to total_paid"
    );
    assert_eq!(
        total, matured,
        "total_paid={total} != matured_balance={matured}"
    );

    // Re-derive floors from bps: heir1=5000, heir2=3000, heir3=2000
    let floor1 = matured * 5000 / 10000;
    let floor2 = matured * 3000 / 10000;
    let floor3 = matured * 2000 / 10000;

    assert!(p1 >= floor1, "heir1 got {p1} < floor {floor1}");
    assert!(p2 >= floor2, "heir2 got {p2} < floor {floor2}");
    assert!(p3 >= floor3, "heir3 got {p3} < floor {floor3}");

    // The last claimer in [heir2, heir1, heir3] is heir3.
    // heir3 must have received exactly the remaining balance after heir2 and heir1 claimed.
    let remainder = matured - p1 - p2;
    assert_eq!(
        p3, remainder,
        "heir3 (last) got {p3} but remaining was {remainder}"
    );

    // Total dust = matured - sum_of_floors; must be < n_heirs = 3
    let dust = matured - floor1 - floor2 - floor3;
    assert!(
        dust < 3,
        "dust={dust} >= n_heirs (3) — rounding logic wrong"
    );

    println!(
        "Rounding OK: matured={matured}, \
         heir1={p1}(≥{floor1}), heir2={p2}(≥{floor2}), heir3={p3}(≥{floor3}), \
         dust={dust}"
    );
}

#[test]
fn failure_modes_recorded_correctly() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };

    // Scenario 1: second init AlreadyInitialized
    let init2 = ev["scenarios"]["scenario_1"]["init2_result"]
        .as_str()
        .expect("init2_result");
    assert!(
        init2.contains("AlreadyInitialized"),
        "init2_result should contain AlreadyInitialized: {init2}"
    );

    // Scenario 6: failure modes
    let s6 = &ev["scenarios"]["scenario_6"];
    let claim_before = s6["claim_before_maturity"]
        .as_str()
        .expect("claim_before_maturity");
    assert!(claim_before.contains("NotMatured"), "got: {claim_before}");
    let dep_zero = s6["deposit_zero"].as_str().expect("deposit_zero");
    assert!(dep_zero.contains("InvalidAmount"), "got: {dep_zero}");

    // Scenario 7: deposit after maturity rejected
    let dep_mat = ev["scenarios"]["scenario_7"]["deposit_after_maturity"]
        .as_str()
        .expect("deposit_after_maturity");
    assert!(dep_mat.contains("VaultMatured"), "got: {dep_mat}");

    // Scenario 8: status = Settled, final balance = 0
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

    // Scenario 9: closed vault balance = 0
    assert_eq!(
        ev["scenarios"]["scenario_9"]["balance_after_close"]
            .as_i64()
            .unwrap_or(-1),
        0
    );
    let claim_closed = ev["scenarios"]["scenario_9"]["claim_on_closed"]
        .as_str()
        .expect("claim_on_closed");
    assert!(claim_closed.contains("VaultClosed"), "got: {claim_closed}");

    println!("All failure-mode labels verified.");
}

#[test]
fn network_passphrase_is_testnet() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    assert_eq!(
        ev["network_passphrase"].as_str().unwrap_or(""),
        "Test SDF Network ; September 2015"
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

#[test]
fn heartbeat_deadline_advanced() {
    let ev = match load_evidence() {
        Some(v) => v,
        None => return,
    };
    let s4 = &ev["scenarios"]["scenario_4"];
    let before: i64 = s4["deadline_before"].as_i64().expect("deadline_before");
    let after: i64 = s4["deadline_after"].as_i64().expect("deadline_after");
    let delta: i64 = s4["delta_secs"].as_i64().expect("delta_secs");
    assert!(
        after > before,
        "deadline did not advance: {before} -> {after}"
    );
    assert!(delta > 0, "delta_secs must be positive: {delta}");
    println!("Heartbeat advanced deadline by {delta}s.");
}
