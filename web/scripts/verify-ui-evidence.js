#!/usr/bin/env node
/**
 * Verify the UI run evidence (web/evidence/ui-run.json).
 *
 * For every transaction in the evidence (offline — no network):
 *   1. Re-derive the transaction hash from the stored signed envelope XDR and
 *      assert it matches the stored hash field.
 *   2. Decode the fee from the stored resultXdr and assert it matches the stored
 *      fee_charged field.
 *   3. Assert the stored result status is SUCCESS where expected.
 *   4. For claim transactions: decode the payout amount from the stored
 *      claim_made event in contractEventsXdr, re-derive it from the vault state
 *      recorded before each claim (floor(maturedBalance × bps / 10000); last
 *      claimer takes the remainder), assert the decoded amount matches the
 *      re-derived amount, and assert the three claim payouts sum to the matured
 *      balance.
 *
 * Usage:
 *   node scripts/verify-ui-evidence.js [--tamper-envelope] [--tamper-payout]
 *
 *   --tamper-envelope  Mutates one byte of the first signed XDR envelope to
 *                      demonstrate hash mismatch detection.
 *   --tamper-payout    Changes one stored payout by 1 stroops to demonstrate
 *                      payout-arithmetic detection.
 *
 * Both tamper modes exit non-zero (expected failure).
 * Without tamper flags the script exits 0 on full success, 1 on any failure.
 */

import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { TransactionBuilder, Networks, xdr, Address } from "@stellar/stellar-sdk";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const EVIDENCE_FILE = join(__dirname, "../evidence/ui-run.json");
const TAMPER_ENV = process.argv.includes("--tamper-envelope");
const TAMPER_PAY = process.argv.includes("--tamper-payout");
// Legacy flag kept for backwards compat
const TAMPER_LEGACY = process.argv.includes("--tamper");
const TAMPER = TAMPER_ENV || TAMPER_LEGACY;

function fail(msg) {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

function pass(msg) {
  console.log(`PASS: ${msg}`);
}

if (!existsSync(EVIDENCE_FILE)) {
  fail(
    `ui-run.json not found at ${EVIDENCE_FILE}. ` +
      "Run npm run e2e:live to generate it."
  );
}

const evidence = JSON.parse(readFileSync(EVIDENCE_FILE, "utf-8"));
const NETWORK_PASSPHRASE = evidence.network_passphrase ?? Networks.TESTNET;

console.log("=== Heirloom Vault UI Run Evidence Verifier ===");
console.log(`Contract:  ${evidence.contract_id}`);
console.log(`Run time:  ${evidence.run_time}`);
console.log(`Reuses contract from evidence/run.json: ${evidence.reuses_contract}`);
console.log("");

if (!evidence.reuses_contract) {
  fail("Evidence does not confirm it reuses the existing contract from evidence/run.json");
}

const transactions = evidence.transactions;
if (!Array.isArray(transactions) || transactions.length === 0) {
  fail("No transactions found in evidence");
}

console.log(`Verifying ${transactions.length} transactions...`);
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
// Fee decoding from resultXdr (TransactionResult)
// ---------------------------------------------------------------------------

function decodeFeeFromResultXdr(resultXdrBase64) {
  const result = xdr.TransactionResult.fromXDR(resultXdrBase64, "base64");
  return result.feeCharged().toString();
}

// ---------------------------------------------------------------------------
// Claim payout decoding from contractEventsXdr
// Returns { amount, heir, remainingBalance } or null if no claim_made event.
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
// 1 & 2. Hash and fee verification for each transaction
// ---------------------------------------------------------------------------

let firstHashedTx = true;
for (const tx of transactions) {
  const scenario = tx.scenario ?? "(unnamed)";

  if (!tx.hash) {
    if (tx.error) {
      pass(
        `[${scenario}] no hash (rejected: ${tx.error_name ?? String(tx.error).slice(0, 60)})`
      );
    } else {
      console.log(`  [${scenario}] skipped (no hash field)`);
    }
    continue;
  }

  let signedXdr = tx.signed_envelope_xdr;
  if (!signedXdr) {
    console.error(`  [${scenario}] FAIL: missing signed_envelope_xdr`);
    failures++;
    continue;
  }

  // --tamper-envelope: mutate one byte of the first envelope
  if (TAMPER && firstHashedTx) {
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
    pass(`[${scenario}] hash ${tx.hash.slice(0, 16)}… ✓`);
  }

  // Fee check: decode from resultXdr and compare to stored fee_charged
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
  } else if (!resp?.resultXdr) {
    console.log(`  [${scenario}] no resultXdr — fee not verified`);
  }

  // Result status check
  if (resp?.status && resp.status !== "SUCCESS") {
    console.error(`  [${scenario}] FAIL: result status is ${resp.status}, expected SUCCESS`);
    failures++;
  }

  // Secret scan
  if (/S[A-Z2-7]{55}/.test(JSON.stringify(tx))) {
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

    // Decode payout from stored event XDR
    const decoded = resp?.events ? decodeClaimEvent(resp.events) : null;
    if (!decoded) {
      console.error(`  [${scenario}] FAIL: no claim_made event found in contractEventsXdr`);
      failures++;
      continue;
    }

    const decodedAmount = BigInt(decoded.amount);
    totalDecoded += decodedAmount;

    // Apply tamper-payout: add 1 to the first stored payout_stroops to show detection
    let storedPayout = tx.payout_stroops !== undefined ? BigInt(tx.payout_stroops) : null;
    if (TAMPER_PAY && tx === claimTxs[0] && storedPayout !== null) {
      console.log(`  [tamper-payout] adding 1 to stored payout for "${scenario}"`);
      storedPayout = storedPayout + 1n;
    }

    // Assert decoded amount matches stored payout
    if (storedPayout !== null && decodedAmount !== storedPayout) {
      console.error(
        `  [${scenario}] FAIL decoded payout ${decodedAmount} ≠ stored ${storedPayout}`
      );
      failures++;
    } else if (storedPayout !== null) {
      pass(`[${scenario}] decoded payout ${decodedAmount} stroops matches stored ✓`);
    }

    // Re-derive expected payout from vault state
    if (
      tx.vault_matured_balance !== undefined &&
      tx.vault_bps !== undefined
    ) {
      const matBal = BigInt(tx.vault_matured_balance);
      const bps = BigInt(tx.vault_bps);
      const isLast = Boolean(tx.is_last_claimer);
      const remainingBefore = BigInt(tx.vault_balance_before ?? tx.vault_matured_balance);
      const expectedPayout = isLast ? remainingBefore : (matBal * bps) / 10_000n;

      if (expectedPayout !== decodedAmount) {
        console.error(
          `  [${scenario}] FAIL re-derived payout ${expectedPayout} ≠ decoded ${decodedAmount}`
        );
        failures++;
      } else {
        pass(
          `[${scenario}] re-derived payout ${expectedPayout} stroops (${
            isLast ? "last claimer: takes remainder" : `floor(${matBal}×${bps}/10000)`
          }) ✓`
        );
      }

      // Verify remaining_balance_after matches decoded event
      if (tx.remaining_balance_after !== undefined) {
        const storedRemaining = BigInt(tx.remaining_balance_after);
        const decodedRemaining = decoded.remaining !== null ? BigInt(decoded.remaining) : null;
        if (decodedRemaining !== null && decodedRemaining !== storedRemaining) {
          console.error(
            `  [${scenario}] FAIL remaining balance: stored=${storedRemaining} decoded=${decodedRemaining}`
          );
          failures++;
        }
      }
    }
  }

  console.log("");

  // Assert sum of payouts equals matured balance
  if (maturedBalance !== null) {
    if (totalDecoded === maturedBalance) {
      pass(
        `Sum of all claim payouts: ${totalDecoded} stroops = matured balance ${maturedBalance} ✓`
      );
    } else {
      console.error(
        `FAIL sum of payouts ${totalDecoded} ≠ matured balance ${maturedBalance}`
      );
      failures++;
    }
  }

  console.log("");
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------

if (TAMPER || TAMPER_PAY) {
  if (failures > 0) {
    console.log(
      `✓ Tamper detection working: ${failures} failure(s) detected.`
    );
    process.exit(1);
  } else {
    fail("Tamper not detected — verifier is broken.");
  }
} else if (failures === 0) {
  const hashVerified = transactions.filter((t) => t.hash).length;
  console.log(`✓ All ${hashVerified} transactions verified. Fees and payouts match stored evidence.`);
  process.exit(0);
} else {
  fail(`${failures} verification failure(s). See above.`);
}
