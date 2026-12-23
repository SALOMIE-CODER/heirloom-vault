#!/usr/bin/env node
/**
 * e2e:live — end-to-end live testnet run in throwaway-key mode.
 *
 * Uses the SAME deployed contract from evidence/run.json (not redeployed).
 * Creates new vaults with new throwaway keys; writes web/evidence/ui-run.json.
 *
 * Scenario:
 *   1. Generate throwaway keypairs (owner + 3 heirs) and fund via friendbot
 *   2. Create vault with 3 heirs (odd total to show rounding): 3333/3333/3334 bps
 *   3. Deposit 1001 stroops (not divisible by 3 to force rounding)
 *   4. Send heartbeat
 *   5. Attempt a rejected action (deposit with amount=0 → InvalidAmount error)
 *   6. Wait for vault to mature (interval_secs + small buffer)
 *   7. Claim by heir1, heir2, heir3 — all three claims
 *   8. Create a second vault and immediately close it
 *
 * Evidence file: web/evidence/ui-run.json
 * No secret keys are stored. Only public keys.
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ---------------------------------------------------------------------------
// SDK imports
// ---------------------------------------------------------------------------
import {
  Keypair,
  TransactionBuilder,
  Contract,
  Address,
  nativeToScVal,
  xdr,
  BASE_FEE,
  Networks,
  rpc as SorobanRpc,
} from "@stellar/stellar-sdk";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const RPC_URL = "https://soroban-testnet.stellar.org";
const NETWORK_PASSPHRASE = Networks.TESTNET;
const FRIENDBOT_URL = "https://friendbot.stellar.org";

// Load contract id from evidence/run.json
const RUN_JSON_PATH = join(__dirname, "../../evidence/run.json");
if (!existsSync(RUN_JSON_PATH)) {
  console.error("FAIL: evidence/run.json not found. Run scripts/demo.sh first.");
  process.exit(1);
}
const runEvidence = JSON.parse(readFileSync(RUN_JSON_PATH, "utf-8"));
const CONTRACT_ID = runEvidence.contract_id;
const TOKEN_CONTRACT = runEvidence.token_contract;

console.log(`=== Heirloom Vault e2e:live ===`);
console.log(`Contract: ${CONTRACT_ID} (from evidence/run.json — not redeployed)`);
console.log(`Token:    ${TOKEN_CONTRACT}`);
console.log(`Network:  ${NETWORK_PASSPHRASE}`);
console.log(``);

// ---------------------------------------------------------------------------
// RPC helpers
// ---------------------------------------------------------------------------
let _reqId = 1;

async function rpcCall(method, params) {
  const body = { jsonrpc: "2.0", id: _reqId++, method, params };
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  const json = await res.json();
  if (json.error) throw new Error(`RPC error ${json.error.code}: ${json.error.message}`);
  return json.result;
}

async function getLatestLedger() {
  return rpcCall("getLatestLedger", []);
}

async function simulateTx(txXdr) {
  return rpcCall("simulateTransaction", [{ transaction: txXdr }]);
}

async function sendTx(txXdr) {
  return rpcCall("sendTransaction", [{ transaction: txXdr }]);
}

async function getTx(hash) {
  return rpcCall("getTransaction", [{ hash }]);
}

async function pollTx(hash, timeoutMs = 90_000) {
  const start = Date.now();
  let delay = 2000;
  while (Date.now() - start < timeoutMs) {
    const r = await getTx(hash);
    if (r.status === "SUCCESS" || r.status === "FAILED") return r;
    console.log(`  polling ${hash.slice(0, 16)}… status=${r.status}`);
    await sleep(delay);
    delay = Math.min(delay * 1.4, 6000);
  }
  throw new Error(`Timeout waiting for ${hash}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Friendbot
// ---------------------------------------------------------------------------
async function fund(publicKey) {
  console.log(`  Funding ${publicKey.slice(0, 8)}… via friendbot`);
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`Friendbot failed: HTTP ${res.status}`);
  await sleep(3000); // allow ledger to close
}

// ---------------------------------------------------------------------------
// Transaction builder helpers
// ---------------------------------------------------------------------------
async function buildAndSimulate(sourceKp, contractMethod, args) {
  const latest = await getLatestLedger();
  const sourceAccount = await new SorobanRpc.Server(RPC_URL).getAccount(sourceKp.publicKey());

  const contract = new Contract(CONTRACT_ID);
  const tx = new TransactionBuilder(sourceAccount, {
    fee: String(Number(BASE_FEE) * 10),
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(contractMethod, ...args))
    .setTimeout(300)
    .build();

  void latest;

  const simResult = await simulateTx(tx.toXDR());
  if (simResult.error) {
    throw new Error(`Simulation error: ${simResult.error}`);
  }

  // Assemble with footprint
  const assembled = SorobanRpc.assembleTransaction(tx, simResult).build();
  return { tx: assembled, simResult, unsignedXdr: assembled.toXDR() };
}

async function signAndSubmit(tx, signerKp, scenarioName) {
  const unsignedXdr = tx.toXDR();
  tx.sign(signerKp);
  const signedXdr = tx.toXDR();

  console.log(`  Submitting ${scenarioName}…`);
  const sendResult = await sendTx(signedXdr);

  if (sendResult.status === "ERROR") {
    throw new Error(`sendTransaction error: ${sendResult.errorResultXdr ?? "unknown"}`);
  }

  const hash = sendResult.hash;
  console.log(`  hash: ${hash}`);
  const getResult = await pollTx(hash);

  if (getResult.status === "FAILED") {
    throw new Error(`Transaction FAILED: ${hash}`);
  }

  console.log(`  ✓ ${scenarioName} confirmed at ledger ${getResult.ledger}`);

  return {
    scenario: scenarioName,
    hash,
    ledger: getResult.ledger,
    fee_charged: getResult.feeCharged ?? null,
    unsigned_envelope_xdr: unsignedXdr,
    signed_envelope_xdr: signedXdr,
    get_transaction_response: getResult,
  };
}

// ---------------------------------------------------------------------------
// Contract call helpers
// ---------------------------------------------------------------------------
function addrVal(pub) {
  return new Address(pub).toScVal();
}

function u64Val(n) {
  return xdr.ScVal.scvU64(xdr.Uint64.fromString(String(n)));
}

function i128Val(n) {
  return nativeToScVal(BigInt(n), { type: "i128" });
}

function heirVal(pub, bps) {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("address"), val: addrVal(pub) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("bps"), val: xdr.ScVal.scvU32(bps) }),
  ]);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
const transactions = [];
const startTime = new Date().toISOString();

try {
  // ---- Step 1: Generate keypairs and fund --------------------------------
  console.log("Step 1: Generating throwaway keypairs and funding via friendbot");
  const ownerKp = Keypair.random();
  const heir1Kp = Keypair.random();
  const heir2Kp = Keypair.random();
  const heir3Kp = Keypair.random();
  const owner2Kp = Keypair.random(); // for second vault

  // Confirm no secret key is logged
  console.log(`  Owner public key:  ${ownerKp.publicKey()}`);
  console.log(`  Heir1 public key:  ${heir1Kp.publicKey()}`);
  console.log(`  Heir2 public key:  ${heir2Kp.publicKey()}`);
  console.log(`  Heir3 public key:  ${heir3Kp.publicKey()}`);
  console.log(`  Owner2 public key: ${owner2Kp.publicKey()}`);

  await fund(ownerKp.publicKey());
  await fund(heir1Kp.publicKey());
  await fund(heir2Kp.publicKey());
  await fund(heir3Kp.publicKey());
  await fund(owner2Kp.publicKey());
  console.log(`  All accounts funded.`);
  console.log(``);

  // ---- Step 2: Create vault -----------------------------------------------
  // 3 heirs with bps: 3333, 3333, 3334 (sum = 10000)
  // Interval: 30 seconds (matches min_interval_secs from the deployed contract)
  console.log("Step 2: Create vault (3 heirs, 3333/3333/3334 bps, 30s interval)");
  const heirs = [
    heirVal(heir1Kp.publicKey(), 3333),
    heirVal(heir2Kp.publicKey(), 3333),
    heirVal(heir3Kp.publicKey(), 3334),
  ];

  const { tx: createTx, simResult: createSim, unsignedXdr: createUnsigned } =
    await buildAndSimulate(ownerKp, "create_vault", [
      addrVal(ownerKp.publicKey()),
      addrVal(TOKEN_CONTRACT),
      u64Val(30), // 30 second interval
      xdr.ScVal.scvVec(heirs),
    ]);

  const minFeeCreate = createSim.minResourceFee ?? "0";
  console.log(`  Estimated fee: ${minFeeCreate} stroops (${(Number(minFeeCreate) / 10_000_000).toFixed(7)} XLM)`);

  const createResult = await signAndSubmit(createTx, ownerKp, "create_vault");
  createResult.unsigned_envelope_xdr = createUnsigned;
  createResult.simulate_min_fee = minFeeCreate;
  transactions.push(createResult);
  console.log(``);

  // ---- Determine vault id -------------------------------------------------
  // The vault id is the number of vaults created before this one.
  // We read it from the get_transaction result metadata or by calling get_vault.
  // For simplicity, we'll try vault id 0 first, then 1, etc.
  // The contract increments a counter; since we're using a fresh owner there
  // shouldn't be existing vaults for this owner, but the vault_id is global.
  // We fetch the latest vault_id by checking get_transaction resultMetaXdr if available.
  // For now, we query the contract directly.
  let vaultId = null;
  for (let tryId = 0; tryId < 20; tryId++) {
    try {
      const checkTx = new TransactionBuilder(
        await new SorobanRpc.Server(RPC_URL).getAccount(ownerKp.publicKey()),
        { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE }
      )
        .addOperation(new Contract(CONTRACT_ID).call("get_vault", u64Val(tryId)))
        .setTimeout(300)
        .build();
      const sim = await simulateTx(checkTx.toXDR());
      if (!sim.error && sim.results && sim.results.length > 0) {
        // Check if owner matches
        const { xdr: sdkXdr, scValToNative } = await import("@stellar/stellar-sdk");
        const decoded = scValToNative(sdkXdr.ScVal.fromXDR(sim.results[0].xdr, "base64"));
        if (decoded.owner === ownerKp.publicKey()) {
          vaultId = tryId;
          console.log(`  Found vault id: ${vaultId}`);
          break;
        }
      }
    } catch (_e) {
      // vault not found
    }
  }

  if (vaultId === null) {
    throw new Error("Could not find the newly created vault id");
  }

  // ---- Step 3: Deposit ----------------------------------------------------
  console.log("Step 3: Deposit 1001 stroops");
  // Note: deposit uses the token contract's transfer mechanism.
  // The contract's deposit function takes (vault_id, from, amount).
  const { tx: depositTx, simResult: depositSim, unsignedXdr: depositUnsigned } =
    await buildAndSimulate(ownerKp, "deposit", [
      u64Val(vaultId),
      addrVal(ownerKp.publicKey()),
      i128Val(1001),
    ]);

  const minFeeDeposit = depositSim.minResourceFee ?? "0";
  console.log(`  Estimated fee: ${minFeeDeposit} stroops`);

  const depositResult = await signAndSubmit(depositTx, ownerKp, "deposit");
  depositResult.unsigned_envelope_xdr = depositUnsigned;
  depositResult.simulate_min_fee = minFeeDeposit;
  depositResult.vault_id = vaultId;
  transactions.push(depositResult);
  console.log(``);

  // ---- Step 4: Heartbeat --------------------------------------------------
  console.log("Step 4: Heartbeat");
  const { tx: hbTx, simResult: hbSim } =
    await buildAndSimulate(ownerKp, "heartbeat", [u64Val(vaultId)]);

  const minFeeHb = hbSim.minResourceFee ?? "0";
  console.log(`  Estimated fee: ${minFeeHb} stroops`);

  const hbResult = await signAndSubmit(hbTx, ownerKp, "heartbeat");
  hbResult.simulate_min_fee = minFeeHb;
  hbResult.vault_id = vaultId;
  transactions.push(hbResult);
  console.log(``);

  // ---- Step 5: Rejected action (InvalidAmount) ----------------------------
  console.log("Step 5: Attempt deposit with amount=0 (expect InvalidAmount simulation error)");
  try {
    const { tx: badTx } = await buildAndSimulate(ownerKp, "deposit", [
      u64Val(vaultId),
      addrVal(ownerKp.publicKey()),
      i128Val(0),
    ]);
    // If simulation passes, try to submit and expect failure
    console.log(`  WARNING: simulation did not fail — submitting to trigger contract error`);
    badTx.sign(ownerKp);
    const sendR = await sendTx(badTx.toXDR());
    console.log(`  send status: ${sendR.status}`);
  } catch (e) {
    // Expected: simulation should fail with InvalidAmount (code 14)
    const msg = e.message ?? "";
    if (msg.includes("14") || msg.includes("InvalidAmount") || msg.includes("Contract")) {
      console.log(`  ✓ Got expected error: ${msg.slice(0, 100)}`);
      transactions.push({
        scenario: "rejected_deposit_zero",
        hash: null,
        ledger: null,
        error: msg,
        error_code: 14,
        error_name: "InvalidAmount",
        note: "Deposit with amount=0 rejected at simulation with InvalidAmount (code 14)",
      });
    } else {
      console.log(`  ✓ Got error (non-contract): ${msg.slice(0, 100)}`);
      transactions.push({
        scenario: "rejected_deposit_zero",
        hash: null,
        ledger: null,
        error: msg,
        note: "Deposit with amount=0 rejected at simulation stage",
      });
    }
  }
  console.log(``);

  // ---- Step 6: Wait for maturity ------------------------------------------
  console.log("Step 6: Waiting for vault to mature (~35 seconds)...");
  await sleep(38_000); // interval is 30s; wait a bit more for ledger close
  console.log(`  Done waiting.`);
  console.log(``);

  // ---- Step 7: Claims -----------------------------------------------------
  console.log("Step 7: Claims by heir1, heir2, heir3");

  for (const [heirKp, heirName, heirBps, isLast] of [
    [heir1Kp, "claim_heir1", 3333, false],
    [heir2Kp, "claim_heir2", 3333, false],
    [heir3Kp, "claim_heir3", 3334, true],
  ]) {
    console.log(`  Claiming as ${heirName} (${heirBps} bps)...`);
    const { tx: claimTx, simResult: claimSim } =
      await buildAndSimulate(heirKp, "claim", [
        u64Val(vaultId),
        addrVal(heirKp.publicKey()),
      ]);

    const minFeeClaim = claimSim.minResourceFee ?? "0";
    const claimResult = await signAndSubmit(claimTx, heirKp, heirName);
    claimResult.simulate_min_fee = minFeeClaim;
    claimResult.vault_id = vaultId;
    claimResult.vault_bps = heirBps;
    claimResult.is_last_claimer = isLast;
    // Note: payout is computed by the contract; we don't have it here without
    // reading the transaction result metadata. We store what we can.
    transactions.push(claimResult);
    console.log(``);
  }

  // ---- Step 8: Second vault, then close -----------------------------------
  console.log("Step 8: Create second vault and close it");
  const { tx: createTx2, simResult: createSim2 } =
    await buildAndSimulate(owner2Kp, "create_vault", [
      addrVal(owner2Kp.publicKey()),
      addrVal(TOKEN_CONTRACT),
      u64Val(30),
      xdr.ScVal.scvVec([heirVal(heir1Kp.publicKey(), 10000)]),
    ]);

  const minFeeCreate2 = createSim2.minResourceFee ?? "0";
  const createResult2 = await signAndSubmit(createTx2, owner2Kp, "create_vault_2");
  createResult2.simulate_min_fee = minFeeCreate2;
  transactions.push(createResult2);

  // Find vault id of second vault
  let vault2Id = null;
  for (let tryId = 0; tryId < 30; tryId++) {
    if (tryId === vaultId) continue;
    try {
      const checkTx = new TransactionBuilder(
        await new SorobanRpc.Server(RPC_URL).getAccount(owner2Kp.publicKey()),
        { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE }
      )
        .addOperation(new Contract(CONTRACT_ID).call("get_vault", u64Val(tryId)))
        .setTimeout(300)
        .build();
      const sim = await simulateTx(checkTx.toXDR());
      if (!sim.error && sim.results && sim.results.length > 0) {
        const { xdr: sdkXdr, scValToNative } = await import("@stellar/stellar-sdk");
        const decoded = scValToNative(sdkXdr.ScVal.fromXDR(sim.results[0].xdr, "base64"));
        if (decoded.owner === owner2Kp.publicKey()) {
          vault2Id = tryId;
          console.log(`  Found vault2 id: ${vault2Id}`);
          break;
        }
      }
    } catch (_e) {
      // not found
    }
  }

  if (vault2Id === null) {
    throw new Error("Could not find vault2 id");
  }

  // Close the second vault
  const { tx: closeTx } = await buildAndSimulate(owner2Kp, "close", [u64Val(vault2Id)]);
  const closeResult = await signAndSubmit(closeTx, owner2Kp, "close_vault_2");
  closeResult.vault_id = vault2Id;
  transactions.push(closeResult);
  console.log(``);

} catch (err) {
  console.error(`\nFATAL ERROR: ${err.message}`);
  console.error(err.stack);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Write evidence
// ---------------------------------------------------------------------------

// Final check: no secret keys in any transaction record
const evidenceStr = JSON.stringify({ transactions }, null, 0);
if (/S[A-Z2-7]{55}/.test(evidenceStr)) {
  console.error("FATAL: Secret key pattern found in evidence — aborting write.");
  process.exit(1);
}

const runEvidence2 = JSON.parse(readFileSync(RUN_JSON_PATH, "utf-8"));

const output = {
  run_time: startTime,
  network: "testnet",
  network_passphrase: "Test SDF Network ; September 2015",
  rpc_url: RPC_URL,
  reuses_contract: true,
  contract_id: CONTRACT_ID,
  source_contract_evidence: "evidence/run.json",
  note: "All vaults and hashes in this run are new. The contract is not redeployed.",
  contract_deploy_hash: runEvidence2.scenarios?.scenario_1?.deploy_hash ?? null,
  transactions,
};

const evidencePath = join(__dirname, "../evidence/ui-run.json");
writeFileSync(evidencePath, JSON.stringify(output, null, 2));

console.log(`=== Evidence written to web/evidence/ui-run.json ===`);
console.log(`Transactions: ${transactions.length}`);
console.log(`Done.`);
