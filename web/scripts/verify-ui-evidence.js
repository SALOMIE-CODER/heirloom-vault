#!/usr/bin/env node
/**
 * Verify the UI run evidence (web/evidence/ui-run.json).
 *
 * For every transaction in the evidence:
 *   1. Re-derive the transaction hash from the stored signed envelope XDR.
 *   2. Assert the hash matches the stored hash field.
 *   3. Re-derive the payout amounts for claim transactions and assert they
 *      match the stored amounts.
 *
 * Usage:
 *   node scripts/verify-ui-evidence.js [--tamper]
 *
 *   --tamper  Introduces a one-byte mutation to demonstrate that the verifier
 *             catches it (exits non-zero with an error message).
 *
 * Exits 0 on success, 1 on any failure.
 */

import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { createHash } from "crypto";
import { TransactionBuilder, Networks } from "@stellar/stellar-sdk";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const EVIDENCE_FILE = join(__dirname, "../evidence/ui-run.json");
const TAMPER = process.argv.includes("--tamper");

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
const NETWORK_PASSPHRASE =
  evidence.network_passphrase ?? Networks.TESTNET;

console.log("=== Heirloom Vault UI Run Evidence Verifier ===");
console.log(`Contract: ${evidence.contract_id}`);
console.log(`Run time: ${evidence.run_time}`);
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

/**
 * Compute the Stellar transaction hash from a signed XDR envelope string.
 * Uses TransactionBuilder.fromXDR to parse, then calls .hash() which implements
 * SHA-256(network_id || envelope_type_bytes || transaction_bytes).
 */
function computeTxHash(signedXdrBase64, networkPassphrase) {
  const tx = TransactionBuilder.fromXDR(signedXdrBase64, networkPassphrase);
  return tx.hash().toString("hex");
}

for (const tx of transactions) {
  const scenario = tx.scenario ?? "(unnamed)";

  // Skip records without a hash (e.g. rejected simulations)
  if (!tx.hash) {
    if (tx.error) {
      pass(`[${scenario}] no hash (rejected at simulation: ${tx.error_name ?? tx.error.slice(0, 60)})`);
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

  // --tamper: mutate one byte of the first signed XDR
  if (TAMPER && tx === transactions.find((t) => t.hash)) {
    const buf = Buffer.from(signedXdr, "base64");
    const idx = Math.floor(buf.length / 2);
    buf[idx] = buf[idx] ^ 0x01;
    signedXdr = buf.toString("base64");
    console.log(`  [tamper] Mutated byte ${idx} of "${scenario}" XDR`);
  }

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

  // Check no secret key in this record
  const txStr = JSON.stringify(tx);
  if (/S[A-Z2-7]{55}/.test(txStr)) {
    console.error(`  [${scenario}] FAIL: secret key pattern found in evidence record`);
    failures++;
  }
}

console.log("");

// Re-derive payout amounts for claim transactions
const claimTxs = transactions.filter((tx) => tx.scenario?.startsWith("claim_"));
if (claimTxs.length > 0) {
  console.log(`Re-deriving ${claimTxs.length} claim payout(s)...`);
  for (const tx of claimTxs) {
    if (
      tx.payout_stroops !== undefined &&
      tx.vault_matured_balance !== undefined &&
      tx.vault_bps !== undefined
    ) {
      const maturedBal = BigInt(tx.vault_matured_balance);
      const bps = Number(tx.vault_bps);
      const isLast = Boolean(tx.is_last_claimer);
      const remainingBefore = BigInt(
        tx.vault_balance_before ?? tx.vault_matured_balance
      );
      const expectedPayout = isLast
        ? remainingBefore
        : (maturedBal * BigInt(bps)) / 10_000n;

      if (expectedPayout === BigInt(tx.payout_stroops)) {
        pass(
          `[${tx.scenario}] payout re-derived: ${expectedPayout} stroops ✓`
        );
      } else {
        console.error(
          `  [${tx.scenario}] FAIL payout: expected ${expectedPayout}, stored ${tx.payout_stroops}`
        );
        failures++;
      }
    } else {
      // No payout data stored (the e2e script doesn't decode result metadata)
      console.log(`  [${tx.scenario}] no payout_stroops stored — hash verified only`);
    }
  }
  console.log("");
}

if (failures === 0 && !TAMPER) {
  console.log(
    `✓ All ${transactions.filter((t) => t.hash).length} transactions verified successfully.`
  );
  process.exit(0);
} else if (TAMPER) {
  if (failures > 0) {
    console.log(
      `✓ Tamper detection working: ${failures} failure(s) detected on mutated transaction.`
    );
    process.exit(1);
  } else {
    fail("Tamper not detected — verifier is broken.");
  }
} else {
  fail(`${failures} verification failure(s). See above.`);
}
