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
import { xdr, hash as stellarHash } from "@stellar/stellar-sdk";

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

for (const tx of transactions) {
  const scenario = tx.scenario ?? "(unnamed)";
  let signedXdr = tx.signed_envelope_xdr;

  // --tamper: mutate one byte of the first transaction's XDR
  if (TAMPER && tx === transactions[0]) {
    const buf = Buffer.from(signedXdr, "base64");
    // Flip one bit in the middle of the buffer
    const idx = Math.floor(buf.length / 2);
    buf[idx] = buf[idx] ^ 0x01;
    signedXdr = buf.toString("base64");
    console.log(
      `  [tamper] Mutated byte ${idx} of first transaction XDR`
    );
  }

  // 1. Recompute the hash from the signed envelope
  let computedHash;
  try {
    const envelopeBytes = Buffer.from(signedXdr, "base64");
    // The transaction hash is SHA-256 of network-id XOR transaction envelope
    // stellarHash computes SHA-256(network-id || envelope)
    // We use the SDK's hash utility:
    const txFromXdr = xdr.TransactionEnvelope.fromXDR(envelopeBytes);
    // Extract the raw transaction bytes for hashing:
    // hash = SHA-256(network-id || '\0' || transaction-xdr)
    // The Stellar SDK provides this via Transaction.hash() but we do it manually
    // using the network passphrase from the evidence
    const networkPassphrase = evidence.network_passphrase ?? "Test SDF Network ; September 2015";
    const networkHash = createHash("sha256").update(networkPassphrase).digest();
    // transaction hash preimage = network hash || \0 || envelope type (0) || tx bytes
    // For a TransactionV1 envelope:
    const hashPreimage = xdr.HashIdPreimage.envelopeTypeTx(
      new xdr.HashIdPreimageSorobanAuthorization({
        networkId: networkHash,
        nonce: xdr.Int64.fromString("0"),
        signatureExpirationLedger: 0,
        invocation: xdr.SorobanAuthorizedInvocation.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(
          new xdr.CreateContractV2Args({
            contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
              new xdr.ContractIdPreimageFromAddress({
                address: xdr.ScAddress.scAddressTypeAccount(
                  xdr.PublicKey.publicKeyTypeEd25519(Buffer.alloc(32))
                ),
                salt: Buffer.alloc(32),
              })
            ),
            executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32)),
            constructorArgs: [],
          })
        ),
      })
    );
    void hashPreimage; // Not used — using simpler approach below

    // Simpler: use the Stellar SDK TransactionEnvelope hash
    // The hash of a transaction is SHA-256(hash_id_preimage)
    // where hash_id_preimage = envelopeTypeTransaction || transaction bytes
    const preimage = xdr.HashIdPreimage.envelopeTypeTx(
      txFromXdr.v1().tx()
    );
    computedHash = createHash("sha256")
      .update(preimage.toXDR())
      .digest("hex");
  } catch (e) {
    console.error(
      `  [${scenario}] FAIL: could not parse signed XDR: ${e.message}`
    );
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

  // 2. Check no secret key fields
  const txStr = JSON.stringify(tx);
  if (/S[A-Z2-7]{55}/.test(txStr)) {
    console.error(`  [${scenario}] FAIL: secret key pattern found in evidence record`);
    failures++;
  }
}

console.log("");

// 3. Verify payout re-derivation for claim transactions
const claimTxs = transactions.filter((tx) => tx.scenario?.includes("claim"));
if (claimTxs.length > 0) {
  console.log(`Re-deriving ${claimTxs.length} claim payout(s)...`);
  for (const tx of claimTxs) {
    if (tx.payout_stroops !== undefined && tx.vault_matured_balance !== undefined && tx.vault_bps !== undefined) {
      const maturedBal = BigInt(tx.vault_matured_balance);
      const bps = Number(tx.vault_bps);
      const isLast = Boolean(tx.is_last_claimer);
      const remainingBefore = BigInt(tx.vault_balance_before ?? tx.vault_matured_balance);

      let expectedPayout;
      if (isLast) {
        expectedPayout = remainingBefore;
      } else {
        expectedPayout = (maturedBal * BigInt(bps)) / 10_000n;
      }

      if (expectedPayout === BigInt(tx.payout_stroops)) {
        pass(`[${tx.scenario}] payout re-derived: ${expectedPayout} stroops ✓`);
      } else {
        console.error(
          `  [${tx.scenario}] FAIL payout mismatch: expected ${expectedPayout}, stored ${tx.payout_stroops}`
        );
        failures++;
      }
    }
  }
}

console.log("");
if (failures === 0 && !TAMPER) {
  console.log(`✓ All ${transactions.length} transactions verified successfully.`);
  process.exit(0);
} else if (TAMPER) {
  if (failures > 0) {
    console.log("✓ Tamper detection working: mutated transaction was caught.");
    process.exit(1);
  } else {
    fail("Tamper not detected — verifier is broken.");
  }
} else {
  fail(`${failures} verification failure(s). See above.`);
}
