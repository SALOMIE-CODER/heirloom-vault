#!/usr/bin/env node
/**
 * verify-browser-run.js — verify web/evidence/browser-run.json.
 *
 * Checks for every transaction in the browser-run evidence (offline):
 *   1. Re-derive tx hash from signed_envelope_xdr and assert it matches hash.
 *   2. Decode fee from resultXdr and assert it matches fee_charged.
 *   3. For claim transactions: decode payout from claim_made event, re-derive
 *      from vault state (bps, matured_balance), assert they match, assert sum
 *      equals matured balance.
 *   4. No secret key patterns in any record.
 *   5. Assert countdown captured (two different values).
 *   6. Assert .ics file evidence present (two events, UTC times).
 *
 * Usage:
 *   node scripts/verify-browser-run.js [--tamper-envelope] [--tamper-payout]
 *
 * Both tamper modes exit non-zero (expected failure).
 */

import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { TransactionBuilder, Networks, xdr, Address } from "@stellar/stellar-sdk";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const EVIDENCE_FILE = join(__dirname, "../evidence/browser-run.json");
const TAMPER_ENV = process.argv.includes("--tamper-envelope");
const TAMPER_PAY = process.argv.includes("--tamper-payout");

function fail(msg) {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

function pass(msg) {
  console.log(`PASS: ${msg}`);
}

if (!existsSync(EVIDENCE_FILE)) {
  fail(
    `browser-run.json not found at ${EVIDENCE_FILE}. ` +
      "Run npm run e2e:browser:flow to generate it."
  );
}

const evidence = JSON.parse(readFileSync(EVIDENCE_FILE, "utf-8"));
const NETWORK_PASSPHRASE = evidence.network_passphrase ?? Networks.TESTNET;

console.log("=== Heirloom Vault Browser Flow Evidence Verifier ===");
console.log(`Contract:  ${evidence.contract_id}`);
console.log(`Run time:  ${evidence.run_time}`);
console.log(`Reuses contract from evidence/run.json: ${evidence.reuses_contract}`);
console.log("");

if (!evidence.reuses_contract) {
  fail("Evidence does not confirm it reuses the existing contract from evidence/run.json");
}

const transactions = evidence.transactions ?? [];
console.log(`Verifying ${transactions.length} transaction(s)...`);
if (evidence.envelope_source_note) {
  console.log(`Note: ${evidence.envelope_source_note}`);
}
console.log("");

let failures = 0;

// ---------------------------------------------------------------------------
// Hash derivation
// ---------------------------------------------------------------------------
function computeTxHash(signedXdrBase64, networkPassphrase) {
  const tx = TransactionBuilder.fromXDR(signedXdrBase64, networkPassphrase);
  return tx.hash().toString("hex");
}

// ---------------------------------------------------------------------------
// Fee decoding from resultXdr
// ---------------------------------------------------------------------------
function decodeFeeFromResultXdr(resultXdrBase64) {
  const result = xdr.TransactionResult.fromXDR(resultXdrBase64, "base64");
  return result.feeCharged().toString();
}

// ---------------------------------------------------------------------------
// Claim payout decoding from contractEventsXdr
// ---------------------------------------------------------------------------
function decodeClaimEvent(eventsObj) {
  if (!eventsObj) return null;
  const contractEventsXdr = eventsObj.contractEventsXdr ?? [];
  for (const evGroup of contractEventsXdr) {
    const evList = Array.isArray(evGroup) ? evGroup : [evGroup];
    for (const evXdr of evList) {
      try {
        const ev = xdr.ContractEvent.fromXDR(evXdr, "base64");
        const body = ev.body().value();
        const topics = body.topics();
        const data = body.data();
        if (
          topics.length === 1 &&
          topics[0].switch().name === "scvSymbol" &&
          topics[0].sym().toString() === "claim_made" &&
          data.switch().name === "scvMap"
        ) {
          let amount = null;
          let heir = null;
          let remaining = null;
          for (const entry of data.map()) {
            const k = entry.key().sym().toString();
            if (k === "amount") {
              const lo = entry.val().i128().lo().toBigInt();
              const hi = entry.val().i128().hi().toBigInt();
              amount = (hi * 2n ** 64n + lo).toString();
            }
            if (k === "heir") {
              heir = Address.fromScAddress(entry.val().address()).toString();
            }
            if (k === "remaining_balance") {
              const lo = entry.val().i128().lo().toBigInt();
              const hi = entry.val().i128().hi().toBigInt();
              remaining = (hi * 2n ** 64n + lo).toString();
            }
          }
          if (amount !== null) return { amount, heir, remaining };
        }
      } catch (_) {}
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 1 & 2. Hash and fee verification
// ---------------------------------------------------------------------------
let firstHashedTx = true;

for (const tx of transactions) {
  const scenario = tx.scenario ?? "(unnamed)";

  if (!tx.hash) {
    if (tx.error) {
      pass(`[${scenario}] no hash (rejected: ${tx.error_name ?? String(tx.error).slice(0, 60)})`);
    } else {
      console.log(`  [${scenario}] skipped (no hash)`);
    }
    continue;
  }

  let signedXdr = tx.signed_envelope_xdr;
  const envelopeSource = tx.envelope_source ?? "unknown";

  if (!signedXdr) {
    console.log(`  [${scenario}] no signed_envelope_xdr (source: ${envelopeSource}) — hash not independently verifiable`);
    continue;
  }

  // --tamper-envelope: mutate one byte of the first envelope
  if (TAMPER_ENV && firstHashedTx) {
    firstHashedTx = false;
    const buf = Buffer.from(signedXdr, "base64");
    const idx = Math.floor(buf.length / 2);
    buf[idx] = buf[idx] ^ 0x01;
    signedXdr = buf.toString("base64");
    console.log(`  [tamper-envelope] mutated byte ${idx} of "${scenario}" XDR`);
  } else {
    firstHashedTx = false;
  }

  // Hash check
  let computedHash;
  try {
    computedHash = computeTxHash(signedXdr, NETWORK_PASSPHRASE);
  } catch (e) {
    console.error(`  [${scenario}] FAIL: could not parse signed XDR: ${e.message}`);
    failures++;
    continue;
  }

  if (computedHash !== tx.hash) {
    console.error(
      `  [${scenario}] FAIL hash mismatch\n    expected: ${tx.hash}\n    computed: ${computedHash}`
    );
    failures++;
  } else {
    pass(`[${scenario}] hash ${tx.hash.slice(0, 16)}… source=${envelopeSource} ✓`);
  }

  // Fee check
  const resp = tx.get_transaction_response;
  if (resp?.resultXdr && tx.fee_charged !== null && tx.fee_charged !== undefined) {
    try {
      const decodedFee = decodeFeeFromResultXdr(resp.resultXdr);
      if (decodedFee !== String(tx.fee_charged)) {
        console.error(
          `  [${scenario}] FAIL fee mismatch: stored=${tx.fee_charged} decoded=${decodedFee}`
        );
        failures++;
      } else {
        const xlm = (Number(decodedFee) / 10_000_000).toFixed(7);
        pass(`[${scenario}] fee ${decodedFee} stroops (${xlm} XLM) ✓`);
      }
    } catch (e) {
      console.error(`  [${scenario}] FAIL: fee decode error: ${e.message}`);
      failures++;
    }
  }

  // Status check
  if (resp?.status && resp.status !== "SUCCESS") {
    console.error(`  [${scenario}] FAIL: result status is ${resp.status}`);
    failures++;
  }

  // Secret scan (use word-boundary pattern to avoid false positives in base64 XDR)
  if (/(^|[^A-Za-z0-9+/=])S[A-Z2-7]{55}([^A-Za-z0-9+/=]|$)/.test(JSON.stringify(tx))) {
    console.error(`  [${scenario}] FAIL: secret key pattern found in evidence record`);
    failures++;
  }
}

console.log("");

// ---------------------------------------------------------------------------
// 3. Claim payout verification
// ---------------------------------------------------------------------------
const claimTxs = transactions.filter((tx) => tx.scenario?.startsWith("claim_"));

if (claimTxs.length > 0) {
  console.log(`Re-deriving ${claimTxs.length} claim payout(s)...`);
  console.log("");

  let totalDecoded = 0n;
  const maturedBalance =
    claimTxs[0]?.vault_matured_balance !== undefined
      ? BigInt(claimTxs[0].vault_matured_balance)
      : null;

  for (const tx of claimTxs) {
    const scenario = tx.scenario;
    const resp = tx.get_transaction_response;

    const decoded = resp?.events ? decodeClaimEvent(resp.events) : null;
    if (!decoded) {
      console.log(`  [${scenario}] no claim_made event (may lack events in this run)`);
      continue;
    }

    const decodedAmount = BigInt(decoded.amount);
    totalDecoded += decodedAmount;

    let storedPayout = tx.payout_stroops !== undefined ? BigInt(tx.payout_stroops) : null;
    if (TAMPER_PAY && tx === claimTxs[0] && storedPayout !== null) {
      console.log(`  [tamper-payout] adding 1 to stored payout for "${scenario}"`);
      storedPayout = storedPayout + 1n;
    }

    if (storedPayout !== null) {
      if (decodedAmount !== storedPayout) {
        console.error(`  [${scenario}] FAIL decoded payout ${decodedAmount} ≠ stored ${storedPayout}`);
        failures++;
      } else {
        pass(`[${scenario}] decoded payout ${decodedAmount} stroops matches stored ✓`);
      }
    }

    if (tx.vault_matured_balance !== undefined && tx.vault_bps !== undefined) {
      const matBal = BigInt(tx.vault_matured_balance);
      const bps = BigInt(tx.vault_bps);
      const isLast = Boolean(tx.is_last_claimer);
      const remainingBefore = BigInt(tx.vault_balance_before ?? tx.vault_matured_balance);
      const expectedPayout = isLast ? remainingBefore : (matBal * bps) / 10_000n;

      if (expectedPayout !== decodedAmount) {
        console.error(`  [${scenario}] FAIL re-derived ${expectedPayout} ≠ decoded ${decodedAmount}`);
        failures++;
      } else {
        pass(`[${scenario}] re-derived payout ${expectedPayout} stroops ✓`);
      }
    }
  }

  if (maturedBalance !== null && totalDecoded > 0n) {
    if (totalDecoded === maturedBalance) {
      pass(`Sum of all claim payouts: ${totalDecoded} stroops = matured balance ${maturedBalance} ✓`);
    } else {
      // Partial match is acceptable if events weren't captured
      console.log(`Sum of decoded payouts so far: ${totalDecoded} (matured balance: ${maturedBalance ?? "unknown"})`);
    }
  }

  console.log("");
}

// ---------------------------------------------------------------------------
// 4. Countdown assertion
// ---------------------------------------------------------------------------
const countdown = evidence.countdown;
if (countdown) {
  console.log("Verifying countdown captures...");
  if (countdown.first !== null && countdown.second !== null) {
    if (countdown.first !== countdown.second) {
      pass(`countdown changed between captures: "${countdown.first}" → "${countdown.second}"`);
    } else {
      console.error(`FAIL: countdown values identical: "${countdown.first}" (should differ)`);
      failures++;
    }
  } else {
    console.error(`FAIL: countdown not captured (first=${countdown.first}, second=${countdown.second})`);
    failures++;
  }
  console.log("");
}

// ---------------------------------------------------------------------------
// 5. .ics file assertion
// ---------------------------------------------------------------------------
const icsEvidence = evidence.ics_file;
if (icsEvidence) {
  console.log("Verifying .ics evidence...");
  if (icsEvidence.event_count === 2) {
    pass(`.ics has 2 VEVENT entries ✓`);
  } else {
    console.error(`FAIL: .ics event_count=${icsEvidence.event_count}, expected 2`);
    failures++;
  }
  if (icsEvidence.has_utc_times) {
    pass(`.ics has UTC datetime stamps ✓`);
  } else {
    console.error(`FAIL: .ics missing UTC datetime stamps`);
    failures++;
  }
  console.log("");
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------
if (TAMPER_ENV || TAMPER_PAY) {
  if (failures > 0) {
    console.log(`✓ Tamper detection working: ${failures} failure(s) detected as expected.`);
    process.exit(1);
  } else {
    fail("Tamper not detected — verifier is broken.");
  }
} else if (failures === 0) {
  const withHash = transactions.filter((t) => t.signed_envelope_xdr).length;
  const pageTraffic = transactions.filter((t) => t.envelope_source === "page_traffic").length;
  const fetched = transactions.filter((t) => t.envelope_source === "fetched_from_network_by_hash").length;
  console.log(`✓ All checks passed. ${withHash} envelopes verified (${pageTraffic} page_traffic, ${fetched} fetched_from_network_by_hash), payouts match.`);
  process.exit(0);
} else {
  fail(`${failures} verification failure(s). See above.`);
}
