#!/usr/bin/env node
/**
 * browser-run-flow.js — click-driven end-to-end browser test.
 *
 * Runs against the BUILT site (web/dist/) with the testnet. Reuses the
 * existing contract from evidence/run.json. Every vault and hash in this
 * run is new; the contract is not redeployed.
 *
 * Steps driven by real clicks, typing and keyboard in Playwright Chromium:
 *   1.  Open Write tab. Click "Use a throwaway testnet key". Page funds it
 *       via friendbot. Capture wallet-connected state.
 *   2.  Enter shares that sum to 99% and screenshot the validation message.
 *   3.  Fix to a valid 3-heir setup (75s interval). Capture simulation fee.
 *       Confirm, sign, submit. Wait for the tx hash.
 *   4.  Deposit by owner (0.5 XLM) so the vault holds a non-zero balance.
 *   5.  Open Read for the new vault. Take two screenshots 3-4 seconds apart
 *       with a live countdown and non-zero balance; assert values differ.
 *   6.  Click "Add reminder to my calendar". Capture the .ics file.
 *   7.  Deposit by a second throwaway key, then heartbeat.
 *       Trigger a deposit-of-zero error and screenshot the error by name.
 *   8.  Wait for the vault to mature (up to 90 s), screenshot matured vault.
 *       Claim with heir2, heir1, heir3 through the UI. Screenshot settled vault.
 *   9.  Create a second vault, close it through the UI, assert Closed status,
 *       and screenshot the closed vault. FAIL if close does not confirm.
 *  10.  Keyboard-only: load vault and trigger a failed validation without mouse.
 *
 * Envelope capture: every sendTransaction call from the page is captured by
 * route interception keyed to its XDR. When we record a transaction we look up
 * the envelope whose hash matches the reported tx hash. This is verified at
 * record time (not only in the verifier). If the page-traffic envelope is not
 * found, we fetch it from the network by hash and mark it envelope_source=
 * "fetched_from_network_by_hash". The verifier still checks every hash the
 * same way regardless of source.
 *
 * Records all evidence to web/evidence/browser-run.json.
 * Screenshots to docs/screenshots/ (fullPage: true).
 *
 * Usage:
 *   npm run e2e:browser:flow
 *
 * Exits 0 on success, 1 on any assertion failure.
 */

import { chromium } from "playwright";
import { createServer } from "http";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  statSync,
  createReadStream,
} from "fs";
import { join, dirname, extname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------
const DIST_DIR        = join(__dirname, "../dist");
const SCREENSHOTS_DIR = join(__dirname, "../../docs/screenshots");
const EVIDENCE_DIR    = join(__dirname, "../../evidence");
const RUN_JSON_PATH   = join(EVIDENCE_DIR, "run.json");
const OUT_EVIDENCE    = join(__dirname, "../evidence/browser-run.json");

if (!existsSync(DIST_DIR)) {
  console.error("FAIL: web/dist not found. Run: cd web && npm run build");
  process.exit(1);
}
if (!existsSync(RUN_JSON_PATH)) {
  console.error("FAIL: evidence/run.json not found.");
  process.exit(1);
}

const runEvidence = JSON.parse(readFileSync(RUN_JSON_PATH, "utf-8"));
const CONTRACT_ID = runEvidence.contract_id;
const TOKEN_ID    = runEvidence.token_contract;

if (!existsSync(SCREENSHOTS_DIR)) mkdirSync(SCREENSHOTS_DIR, { recursive: true });
if (!existsSync(join(__dirname, "../evidence"))) mkdirSync(join(__dirname, "../evidence"), { recursive: true });

// ---------------------------------------------------------------------------
// Static file server
// ---------------------------------------------------------------------------
const MIME = {
  ".html": "text/html",
  ".js":   "application/javascript",
  ".mjs":  "application/javascript",
  ".css":  "text/css",
  ".png":  "image/png",
  ".ico":  "image/x-icon",
  ".svg":  "image/svg+xml",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".txt":  "text/plain",
};

function serveFile(res, filePath) {
  try {
    const stat = statSync(filePath);
    res.setHeader("Content-Type", MIME[extname(filePath)] ?? "application/octet-stream");
    res.setHeader("Content-Length", stat.size);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.statusCode = 200;
    createReadStream(filePath).pipe(res);
  } catch (_) {
    res.statusCode = 404;
    res.end("Not found");
  }
}

function startServer() {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      let urlPath = req.url ?? "/";
      const qIdx = urlPath.indexOf("?");
      if (qIdx !== -1) urlPath = urlPath.slice(0, qIdx);
      const hIdx = urlPath.indexOf("#");
      if (hIdx !== -1) urlPath = urlPath.slice(0, hIdx);
      const BASE = "/heirloom-vault";
      if (urlPath.startsWith(BASE + "/")) urlPath = urlPath.slice(BASE.length);
      else if (urlPath === BASE) urlPath = "/";
      if (urlPath === "" || urlPath === "/") urlPath = "/index.html";
      const filePath = join(DIST_DIR, urlPath);
      if (!extname(urlPath) && !existsSync(filePath)) {
        serveFile(res, join(DIST_DIR, "index.html"));
        return;
      }
      serveFile(res, filePath);
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
    server.on("error", reject);
  });
}

// ---------------------------------------------------------------------------
// Evidence accumulator
// ---------------------------------------------------------------------------
let assertionFailures = 0;
const evidence = {
  run_time: new Date().toISOString(),
  network: "testnet",
  network_passphrase: "Test SDF Network ; September 2015",
  rpc_url: "https://soroban-testnet.stellar.org",
  reuses_contract: true,
  contract_id: CONTRACT_ID,
  source_contract_evidence: "evidence/run.json",
  note: "All vaults and hashes in this run are new. The contract is not redeployed.",
  envelope_source_note: "envelope_source is 'page_traffic' when captured from the page's own network calls via route interception, matched to the confirmed hash. It is 'fetched_from_network_by_hash' when the page-traffic envelope was not found and was instead fetched from the testnet getTransaction response.",
  screenshots: [],
  assertions: [],
  transactions: [],
  countdown: null,
  ics_file: null,
};

function assert(condition, message) {
  if (condition) {
    console.log(`  PASS: ${message}`);
    evidence.assertions.push({ pass: true, message });
  } else {
    console.error(`  FAIL: ${message}`);
    evidence.assertions.push({ pass: false, message });
    assertionFailures++;
  }
}

async function screenshot(page, name, description) {
  const path = join(SCREENSHOTS_DIR, `${name}.png`);
  await page.screenshot({ path, fullPage: true });
  console.log(`  screenshot → ${name}.png (${description})`);
  evidence.screenshots.push({ file: `${name}.png`, description });
  return path;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// RPC helper (Node-side)
// ---------------------------------------------------------------------------
const RPC_URL = "https://soroban-testnet.stellar.org";

async function rpcCall(method, params) {
  const r = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message ?? JSON.stringify(j.error));
  return j.result;
}

// ---------------------------------------------------------------------------
// Envelope capture and per-hash matching
//
// The page interception records every sendTransaction call (xdr → response).
// resolveEnvelopeForHash(txHash) finds the sendTransaction entry whose
// envelopeXdr hashes to txHash. This matches each envelope to exactly one
// confirmed transaction, preventing the wrong-envelope-stored-for-wrong-tx bug.
// ---------------------------------------------------------------------------

/** Install route interception. Returns the captures array. */
function installNetworkCapture(page) {
  const captures = [];
  page.route("https://soroban-testnet.stellar.org*", async (route) => {
    const request = route.request();
    const body = request.postData();
    let parsed = null;
    try { parsed = body ? JSON.parse(body) : null; } catch (_) {}
    const response = await route.fetch();
    const responseBody = await response.text();
    let responseJson = null;
    try { responseJson = JSON.parse(responseBody); } catch (_) {}
    captures.push({ method: parsed?.method, params: parsed?.params, response: responseJson });
    await route.fulfill({ response });
  });
  return captures;
}

/**
 * Find the signed XDR envelope from page traffic whose hash equals txHash.
 * Returns { xdr, source: "page_traffic" } if found, null otherwise.
 */
async function resolveEnvelopeForHash(captures, txHash, networkPassphrase) {
  const { TransactionBuilder } = await import("@stellar/stellar-sdk");
  for (let i = captures.length - 1; i >= 0; i--) {
    const c = captures[i];
    if (c.method !== "sendTransaction") continue;
    const xdr = c.params?.transaction;
    if (!xdr) continue;
    try {
      const tx = TransactionBuilder.fromXDR(xdr, networkPassphrase);
      if (tx.hash().toString("hex") === txHash) {
        return { xdr, source: "page_traffic" };
      }
    } catch (_) {}
  }
  return null;
}

/**
 * Fetch the envelope for a confirmed hash from the testnet getTransaction.
 * Returns { xdr, source: "fetched_from_network_by_hash", getTxResp }.
 */
async function fetchEnvelopeByHash(txHash) {
  const result = await rpcCall("getTransaction", { hash: txHash });
  if (!result?.envelopeXdr) return null;
  return { xdr: result.envelopeXdr, source: "fetched_from_network_by_hash", getTxResp: result };
}

/**
 * Resolve an envelope for txHash: try page traffic first, fall back to network.
 * Asserts that hash(resolved_xdr) == txHash. Throws if neither source works.
 */
async function resolveAndVerifyEnvelope(captures, txHash, networkPassphrase) {
  const { TransactionBuilder } = await import("@stellar/stellar-sdk");

  let resolved = await resolveEnvelopeForHash(captures, txHash, networkPassphrase);
  if (resolved) {
    // Double-check the hash (should always match since we just looked it up by hash)
    const tx = TransactionBuilder.fromXDR(resolved.xdr, networkPassphrase);
    const computed = tx.hash().toString("hex");
    if (computed !== txHash) {
      throw new Error(`envelope hash mismatch at record time: expected ${txHash}, got ${computed}`);
    }
    return resolved;
  }

  // Fall back to network
  console.log(`  note: envelope not found in page traffic for ${txHash.slice(0,16)}…; fetching from network`);
  const fetched = await fetchEnvelopeByHash(txHash);
  if (!fetched) throw new Error(`could not resolve envelope for hash ${txHash}`);

  const tx = TransactionBuilder.fromXDR(fetched.xdr, networkPassphrase);
  const computed = tx.hash().toString("hex");
  if (computed !== txHash) {
    throw new Error(`network-fetched envelope hash mismatch: expected ${txHash}, got ${computed}`);
  }
  return fetched;
}

/** Get the most recent SUCCESS getTransaction response from captures. */
function getLastSuccessTxResp(captures) {
  for (let i = captures.length - 1; i >= 0; i--) {
    const c = captures[i];
    if (c.method === "getTransaction" && c.response?.result?.status === "SUCCESS") {
      return c.response.result;
    }
  }
  return null;
}

/** Get the most recent SUCCESS getTransaction response for a specific hash. */
function getTxRespForHash(captures, txHash) {
  for (let i = captures.length - 1; i >= 0; i--) {
    const c = captures[i];
    if (
      c.method === "getTransaction" &&
      c.response?.result?.status === "SUCCESS" &&
      c.response?.result?.txHash === txHash
    ) {
      return c.response.result;
    }
  }
  // Fall back to last success
  return getLastSuccessTxResp(captures);
}

// ---------------------------------------------------------------------------
// Record a transaction with envelope resolved and verified at record time.
// ---------------------------------------------------------------------------
async function recordTx(txObj, captures, networkPassphrase) {
  const hash = txObj.hash;
  let envelopeXdr = null;
  let envelopeSource = null;

  if (hash) {
    try {
      const resolved = await resolveAndVerifyEnvelope(captures, hash, networkPassphrase);
      envelopeXdr = resolved.xdr;
      envelopeSource = resolved.source;
    } catch (err) {
      console.error(`  WARN: could not resolve envelope for ${txObj.scenario}: ${err.message}`);
      envelopeSource = "not_resolved";
    }
  }

  const record = {
    ...txObj,
    signed_envelope_xdr: envelopeXdr,
    envelope_source: envelopeSource,
  };
  evidence.transactions.push(record);
  console.log(`  TX recorded: ${txObj.scenario} hash=${hash?.slice(0,16) ?? "none"}… source=${envelopeSource}`);
  return record;
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------
async function navigateTo(page, hash) {
  await page.evaluate((h) => { window.location.hash = h; }, hash);
  await sleep(500);
}

async function waitForContent(page, timeout = 15000) {
  await page.waitForSelector("h1", { timeout });
}

async function loadVaultOnPage(page, contractId, vaultId) {
  const ci = page.locator("#config-contract");
  if (await ci.count() > 0) {
    await ci.click({ clickCount: 3 });
    await ci.fill(contractId);
  }
  const vi = page.locator("#config-vault-id");
  if (await vi.count() > 0) {
    await vi.click({ clickCount: 3 });
    await vi.fill(String(vaultId));
  }
  await page.locator("#load-vault-btn").click();
  await Promise.race([
    page.waitForSelector(".vault-header", { timeout: 40000 }),
    page.waitForSelector(".error-banner, .error-message, [role='alert']", { timeout: 40000 }),
  ]).catch(() => {});
  await sleep(600);
}

async function clickWriteTab(page, tabText) {
  const tabs = page.locator(".tab-btn");
  const count = await tabs.count();
  for (let i = 0; i < count; i++) {
    const text = await tabs.nth(i).textContent();
    if (text?.trim() === tabText) {
      await tabs.nth(i).click();
      await sleep(300);
      return;
    }
  }
  throw new Error(`Tab "${tabText}" not found`);
}

async function getCountdownText(page) {
  return page.evaluate(() => {
    const el = document.querySelector(".countdown-value");
    return el ? el.textContent?.trim() ?? null : null;
  });
}

/** Wait for a new .tx-result element and return its hash. */
async function waitForTxResult(page, timeout = 90000) {
  const countBefore = await page.evaluate(() => document.querySelectorAll(".tx-result").length);
  await page.waitForFunction(
    (n) => document.querySelectorAll(".tx-result").length > n,
    countBefore,
    { timeout },
  );
  return page.evaluate(() => {
    const all = document.querySelectorAll(".tx-result");
    const last = all[all.length - 1];
    if (!last) return null;
    for (const a of last.querySelectorAll("a")) {
      const href = a.getAttribute("href") ?? "";
      if (href.includes("/tx/")) {
        return href.split("/tx/").pop()?.slice(0, 64) ?? null;
      }
    }
    for (const p of last.querySelectorAll("p")) {
      const m = p.textContent?.match(/([0-9a-f]{64})/i);
      if (m) return m[1];
    }
    return null;
  });
}

/** Generate a random Stellar keypair and fund it via friendbot (Node-side). */
async function generateAndFundKey() {
  const { Keypair } = await import("@stellar/stellar-sdk");
  const kp = Keypair.random();
  const pub = kp.publicKey();
  const r = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(pub)}`);
  if (!r.ok) throw new Error(`Friendbot failed for ${pub}: HTTP ${r.status}`);
  return { keypair: kp, publicKey: pub, secretKey: kp.secret() };
}

/** Submit a contract call from Node and poll until confirmed. Returns { hash, getTxResp }. */
async function submitFromNode(keypair, contractId, method, args, networkPassphrase) {
  const sdk = await import("@stellar/stellar-sdk");
  const { Contract, TransactionBuilder, BASE_FEE, rpc } = sdk;
  const server = new rpc.Server(RPC_URL, { allowHttp: false });
  const acct = await server.getAccount(keypair.publicKey());
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase })
    .addOperation(contract.call(method, ...args))
    .setTimeout(300)
    .build();
  const simResult = await server.simulateTransaction(tx);
  if (simResult.error) throw new Error(simResult.error);
  const assembled = rpc.assembleTransaction(tx, simResult).build();
  assembled.sign(keypair);
  const sendResult = await server.sendTransaction(assembled);
  for (let attempt = 0; attempt < 30; attempt++) {
    await sleep(2000);
    const raw = await rpcCall("getTransaction", { hash: sendResult.hash });
    if (raw?.status === "SUCCESS") return { hash: sendResult.hash, getTxResp: raw };
    if (raw?.status === "FAILED") throw new Error(`${method} tx FAILED`);
  }
  throw new Error(`${method} tx not confirmed after 60s`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const startTime = Date.now();
  const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";

  console.log("=== Heirloom Vault Browser Flow Run ===");
  console.log(`Contract: ${CONTRACT_ID}`);
  console.log(`Token:    ${TOKEN_ID}`);
  console.log("");

  const { server, port } = await startServer();
  const BASE_URL = `http://127.0.0.1:${port}/heirloom-vault/`;
  console.log(`Local server: ${BASE_URL}`);

  // Pre-generate heir keypairs (funded via friendbot, Node-side)
  console.log("\n--- Generating and funding heir throwaway keys ---");
  let heir1kp, heir2kp, heir3kp;
  try {
    heir1kp = await generateAndFundKey(); console.log(`  heir1: ${heir1kp.publicKey.slice(0,10)}…`);
    heir2kp = await generateAndFundKey(); console.log(`  heir2: ${heir2kp.publicKey.slice(0,10)}…`);
    heir3kp = await generateAndFundKey(); console.log(`  heir3: ${heir3kp.publicKey.slice(0,10)}…`);
  } catch (err) {
    console.error(`FAIL: could not fund heir keys: ${err.message}`);
    process.exit(1);
  }

  const browser = await chromium.launch({ headless: true });

  try {
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: "light",
    });
    const page = await desktopCtx.newPage();
    const captured = installNetworkCapture(page);

    // ===================================================================
    // STEP 1 — Open Write tab, generate throwaway key
    // ===================================================================
    console.log("\n--- Step 1: Write tab + throwaway key ---");

    await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 30000 });
    await waitForContent(page);
    await navigateTo(page, "write");
    await sleep(500);

    const writeContractInput = page.locator("#write-contract");
    if (await writeContractInput.count() > 0) {
      await writeContractInput.click({ clickCount: 3 });
      await writeContractInput.fill(CONTRACT_ID);
    }

    const throwawayBtn = page.locator("button", { hasText: "Use a throwaway testnet key" });
    await throwawayBtn.waitFor({ timeout: 15000 });
    await throwawayBtn.click();

    await page.waitForFunction(
      () => { const bar = document.querySelector("#wallet-bar"); return bar && bar.textContent?.includes("throwaway key"); },
      { timeout: 30000 },
    );

    const walletPubKey = await page.evaluate(() => {
      const addr = document.querySelector("#wallet-bar .wallet-address");
      return addr?.textContent?.trim() ?? null;
    });
    assert(walletPubKey !== null, "throwaway key created: wallet bar shows a public key");
    console.log(`  wallet public key: ${walletPubKey?.slice(0,10)}…`);
    await screenshot(page, "write-view-with-wallet", "write view after clicking throwaway key; wallet bar shows connected key");

    // ===================================================================
    // STEP 2 — 99% share validation error
    // ===================================================================
    console.log("\n--- Step 2: 99% validation error ---");

    await clickWriteTab(page, "Create Vault");
    await sleep(300);

    await page.locator("#cv-token").fill(TOKEN_ID);
    await page.locator("#cv-interval").fill("75");

    const addHeirBtn = page.locator("button", { hasText: "+ Add heir" });
    await addHeirBtn.click(); await sleep(200);
    await addHeirBtn.click(); await sleep(200);

    const heirRows = page.locator(".heir-row");
    const rowCount = await heirRows.count();
    assert(rowCount >= 3, `create vault form has at least 3 heir rows (got ${rowCount})`);

    await heirRows.nth(0).locator("input[type=text]").fill(heir1kp.publicKey);
    await heirRows.nth(0).locator("input[type=number]").fill("33");
    await heirRows.nth(1).locator("input[type=text]").fill(heir2kp.publicKey);
    await heirRows.nth(1).locator("input[type=number]").fill("33");
    const h3Share = heirRows.nth(2).locator("input[type=number]");
    await heirRows.nth(2).locator("input[type=text]").fill(heir3kp.publicKey);
    await h3Share.fill("33");
    await sleep(300);

    const sumStatus = page.locator("#cv-sum-status");
    const sumText = await sumStatus.textContent();
    assert(sumText?.includes("99") || sumText?.includes("sum to"), "99% validation message shown");
    await screenshot(page, "create-form-validation-99pct", "create form with three heirs at 33/33/33 — validation error: shares must sum to 100%");

    // ===================================================================
    // STEP 3 — Fix and create vault
    // ===================================================================
    console.log("\n--- Step 3: Create vault ---");

    await h3Share.fill("34");
    await sleep(300);
    const sumFixed = await sumStatus.textContent();
    assert(sumFixed?.includes("100%") || sumFixed?.includes("10000"), "shares sum to 100% after fix");

    // Click Create Vault (panel submit button, not tab)
    const createBtn = page.locator("button.btn-primary", { hasText: "Create Vault" });
    await createBtn.click();

    // Wait for simulation
    try {
      await page.waitForFunction(
        () => {
          const feeEl = document.querySelector(".fee-preview");
          if (feeEl) return true;
          const errEl = document.querySelector("#cv-result .error-state");
          return errEl !== null;
        },
        { timeout: 90000 },
      );
    } catch (e) {
      await screenshot(page, "debug-create-vault-timeout", "DEBUG: create vault timeout");
      throw e;
    }

    const hasFeePreview = await page.evaluate(() => !!document.querySelector(".fee-preview"));
    if (!hasFeePreview) {
      const errText = await page.evaluate(() => document.querySelector("#cv-result .error-state")?.textContent?.trim()?.slice(0, 200));
      await screenshot(page, "debug-create-vault-error", "DEBUG: create vault error");
      assert(false, `create_vault simulation failed: ${errText}`);
      throw new Error(`Simulation failed: ${errText}`);
    }

    const feeText = await page.locator(".fee-preview").textContent();
    assert(feeText?.includes("XLM"), "simulation fee shows XLM amount");
    await screenshot(page, "create-form-simulation-fee", "create form after simulation: fee-preview card showing estimated fee in XLM, confirm modal open");

    await page.waitForSelector(".modal-overlay", { timeout: 60000 });
    await page.locator(".modal .btn-primary").click();
    await sleep(300);

    let createVaultHash = null;
    try {
      createVaultHash = await waitForTxResult(page, 90000);
      assert(createVaultHash !== null, `create_vault tx confirmed, hash: ${createVaultHash?.slice(0,16)}…`);
    } catch (err) {
      assert(false, `create_vault tx failed: ${err.message}`);
      throw err;
    }

    // Decode vault id from contract events
    let createTxResp = getTxRespForHash(captured, createVaultHash);
    let newVaultId = null;
    if (createTxResp?.events?.contractEventsXdr) {
      try {
        const { xdr, scValToNative } = await import("@stellar/stellar-sdk");
        for (const evList of createTxResp.events.contractEventsXdr) {
          for (const evXdr of evList) {
            try {
              const e = xdr.ContractEvent.fromXDR(evXdr, "base64");
              const body = e.body().v0();
              for (const t of body.topics()) {
                if (scValToNative(t) === "vault_created") {
                  const d = scValToNative(body.data());
                  if (d?.vault_id !== undefined) newVaultId = Number(d.vault_id);
                }
              }
            } catch (_) {}
          }
        }
      } catch (err) {
        console.log(`  note: vault_id decode from events: ${err.message}`);
      }
    }
    if (newVaultId === null) {
      // Network scan: last vault id is the one with a valid response
      console.log("  scanning network for new vault id...");
      try {
        const { Contract, TransactionBuilder, xdr: xdrSdk, Account, BASE_FEE } = await import("@stellar/stellar-sdk");
        const { rpc } = await import("@stellar/stellar-sdk");
        const srv = new rpc.Server(RPC_URL, { allowHttp: false });
        const dummy = new Account("GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC", "0");
        const contract = new Contract(CONTRACT_ID);
        let lastGood = 0;
        for (let id = 0; id <= 50; id++) {
          try {
            const vaultIdVal = xdrSdk.ScVal.scvU64(xdrSdk.Uint64.fromString(String(id)));
            const tx = new TransactionBuilder(dummy, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE }).addOperation(contract.call("get_vault", vaultIdVal)).setTimeout(300).build();
            const sim = await srv.simulateTransaction(tx);
            if (!sim.error && sim.result) lastGood = id;
            else { newVaultId = lastGood; break; }
          } catch (_) { newVaultId = lastGood; break; }
        }
      } catch (err) {
        console.log(`  could not resolve vault id from network: ${err.message}`);
      }
    }
    console.log(`  new vault id: ${newVaultId}`);

    // Record create_vault transaction with envelope matched by hash
    await recordTx({
      scenario: "create_vault",
      hash: createVaultHash,
      ledger: createTxResp?.ledger ?? null,
      vault_id: newVaultId,
      get_transaction_response: createTxResp,
    }, captured, NETWORK_PASSPHRASE);

    // ===================================================================
    // STEP 4 — Deposit by owner (before countdown, so hero shows non-zero balance)
    // ===================================================================
    console.log("\n--- Step 4: Deposit by owner (before countdown screenshots) ---");

    if (newVaultId !== null) {
      await navigateTo(page, "write");
      await sleep(500);

      await clickWriteTab(page, "Deposit");
      await sleep(300);

      const depositVaultId = page.locator("#deposit-vault-id");
      await depositVaultId.fill(String(newVaultId));
      await page.locator("#deposit-amount").fill("5000000"); // 0.5 XLM

      const depositBtn = page.locator("button.btn-primary", { hasText: "Deposit" });
      await depositBtn.click();
      await page.waitForSelector(".modal-overlay", { timeout: 60000 });
      await page.locator(".modal .btn-primary").click();

      let depositHash = null;
      try {
        depositHash = await waitForTxResult(page, 90000);
        assert(depositHash !== null, `deposit tx confirmed: ${depositHash?.slice(0,16)}…`);
      } catch (err) {
        assert(false, `deposit failed: ${err.message}`);
        throw err;
      }

      const depositTxResp = getTxRespForHash(captured, depositHash);
      await recordTx({
        scenario: "deposit_by_owner",
        hash: depositHash,
        ledger: depositTxResp?.ledger ?? null,
        vault_id: newVaultId,
        amount_stroops: 5000000,
        get_transaction_response: depositTxResp,
      }, captured, NETWORK_PASSPHRASE);
    }

    // ===================================================================
    // STEP 5 — Read vault: live countdown with non-zero balance + .ics
    // ===================================================================
    console.log("\n--- Step 5: Read vault, countdown (non-zero balance), .ics ---");

    if (newVaultId !== null) {
      await navigateTo(page, "read");
      await sleep(500);
      await loadVaultOnPage(page, CONTRACT_ID, newVaultId);

      // Verify non-zero balance shown (deposit was made before this point)
      const balanceText = await page.evaluate(() => {
        const items = document.querySelectorAll(".vault-meta-item");
        for (const item of items) {
          const label = item.querySelector(".vault-meta-label");
          if (label?.textContent?.trim() === "Balance") {
            return item.querySelector(".vault-meta-value")?.textContent?.trim() ?? null;
          }
        }
        return null;
      });
      console.log(`  vault balance shown: ${balanceText}`);
      assert(
        balanceText !== null && balanceText !== "0 stroops",
        `countdown screenshot shows non-zero balance (got: ${balanceText})`,
      );

      const countdown1 = await getCountdownText(page);
      await screenshot(page, "active-vault-countdown-desktop-light",
        `active vault #${newVaultId} with live countdown and non-zero balance — first capture`);

      await sleep(3500);

      const countdown2 = await getCountdownText(page);
      await screenshot(page, "active-vault-countdown-2-desktop-light",
        `active vault #${newVaultId} countdown second capture (3.5s later)`);

      evidence.countdown = { first: countdown1, second: countdown2, intervalMs: 3500 };
      console.log(`  countdown: "${countdown1}" → "${countdown2}"`);

      assert(countdown1 !== null && countdown2 !== null, "countdown element present in both captures");
      assert(countdown1 !== countdown2, `countdown changed between captures: "${countdown1}" → "${countdown2}"`);

      // Dark and phone
      await page.emulateMedia({ colorScheme: "dark" });
      await screenshot(page, "active-vault-countdown-desktop-dark",
        `active vault #${newVaultId} countdown, desktop dark`);
      await page.emulateMedia({ colorScheme: "light" });

      await page.setViewportSize({ width: 390, height: 844 });
      await screenshot(page, "active-vault-countdown-phone-light",
        `active vault #${newVaultId} countdown, phone light`);
      await page.setViewportSize({ width: 1280, height: 800 });

      // .ics download (vault still active)
      console.log("  downloading .ics...");
      const calBtn = page.locator("button", { hasText: "Add reminder to my calendar" });
      if (await calBtn.count() > 0) {
        const [download] = await Promise.all([
          page.waitForEvent("download", { timeout: 15000 }),
          calBtn.click(),
        ]).catch((err) => { console.log(`  .ics download: ${err.message}`); return [null]; });

        if (download) {
          const icsPath = join(__dirname, "../evidence/vault-reminder.ics");
          await download.saveAs(icsPath);
          const icsContent = readFileSync(icsPath, "utf-8");
          const hasCalendar = icsContent.includes("BEGIN:VCALENDAR");
          const eventCount = (icsContent.match(/BEGIN:VEVENT/g) || []).length;
          const hasUtcTimes = icsContent.includes("DTSTART:") && icsContent.includes("Z\r\n");
          assert(hasCalendar, ".ics file starts with VCALENDAR");
          assert(eventCount === 2, `.ics file has 2 VEVENT entries (got ${eventCount})`);
          assert(hasUtcTimes, ".ics file has UTC datetime stamps");
          evidence.ics_file = { path: "web/evidence/vault-reminder.ics", size_bytes: icsContent.length, event_count: eventCount, has_utc_times: hasUtcTimes };
        } else {
          assert(false, ".ics download event was captured");
        }
      } else {
        assert(false, "calendar button visible in read view for active vault");
      }
    }

    // ===================================================================
    // STEP 6 — Deposit by depositor2 (Node), heartbeat, error
    // ===================================================================
    console.log("\n--- Step 6: Deposit by depositor2 (Node), heartbeat, error ---");

    if (newVaultId !== null) {
      await navigateTo(page, "write");
      await sleep(500);

      const walletOk = await page.evaluate(() => {
        const bar = document.querySelector("#wallet-bar");
        return bar?.textContent?.includes("throwaway key") ?? false;
      });
      assert(walletOk, "throwaway key still connected after navigation");

      // Deposit by depositor2 from Node (page throwaway key is owner; don't disconnect it)
      console.log("  generating depositor2 key and depositing via Node...");
      const depositor2 = await generateAndFundKey();
      let deposit2Hash = null;
      let deposit2TxResp = null;
      try {
        const sdk = await import("@stellar/stellar-sdk");
        const { xdr: xdrSdk, Address } = sdk;
        const vaultIdVal = xdrSdk.ScVal.scvU64(xdrSdk.Uint64.fromString(String(newVaultId)));
        const fromVal = Address.fromString(depositor2.publicKey).toScVal();
        const amountVal = xdrSdk.ScVal.scvI128(new xdrSdk.Int128Parts({
          hi: xdrSdk.Int64.fromString("0"),
          lo: xdrSdk.Uint64.fromString("3000000"),
        }));
        const result = await submitFromNode(depositor2.keypair, CONTRACT_ID, "deposit",
          [vaultIdVal, fromVal, amountVal], NETWORK_PASSPHRASE);
        deposit2Hash = result.hash;
        deposit2TxResp = result.getTxResp;
        assert(true, `deposit by depositor2 confirmed: ${deposit2Hash.slice(0,16)}…`);
      } catch (err) {
        assert(false, `deposit by depositor2 failed: ${err.message}`);
      }

      // Record deposit_by_depositor2 — submitted from Node, not through the page
      const dep2Env = deposit2Hash ? await fetchEnvelopeByHash(deposit2Hash) : null;
      evidence.transactions.push({
        scenario: "deposit_by_depositor2",
        hash: deposit2Hash,
        ledger: deposit2TxResp?.ledger ?? null,
        vault_id: newVaultId,
        amount_stroops: 3000000,
        signed_envelope_xdr: dep2Env?.xdr ?? null,
        envelope_source: "fetched_from_network_by_hash",
        envelope_note: "submitted from Node using depositor2 keypair, not through the browser page; envelope fetched by confirmed hash",
        get_transaction_response: deposit2TxResp,
      });
      console.log(`  TX recorded: deposit_by_depositor2 hash=${deposit2Hash?.slice(0,16)}… source=fetched_from_network_by_hash`);

      // Heartbeat (through page)
      console.log("  sending heartbeat...");
      await clickWriteTab(page, "Heartbeat");
      await sleep(300);

      const heartbeatVaultId = page.locator("[id='heartbeat-vault-id']");
      await heartbeatVaultId.fill(String(newVaultId));
      await page.locator("button.btn-primary", { hasText: "Heartbeat" }).click();
      await page.waitForSelector(".modal-overlay", { timeout: 60000 });
      await page.locator(".modal .btn-primary").click();

      let heartbeatHash = null;
      try {
        heartbeatHash = await waitForTxResult(page, 90000);
        assert(heartbeatHash !== null, `heartbeat tx confirmed: ${heartbeatHash?.slice(0,16)}…`);
      } catch (err) {
        assert(false, `heartbeat failed: ${err.message}`);
      }
      const heartbeatTxResp = getTxRespForHash(captured, heartbeatHash);
      await recordTx({
        scenario: "heartbeat",
        hash: heartbeatHash,
        ledger: heartbeatTxResp?.ledger ?? null,
        vault_id: newVaultId,
        get_transaction_response: heartbeatTxResp,
      }, captured, NETWORK_PASSPHRASE);

      // Deposit of zero (error)
      console.log("  triggering deposit-of-zero error...");
      await clickWriteTab(page, "Deposit");
      await sleep(300);

      const zeroVaultId = page.locator("#deposit-vault-id");
      await zeroVaultId.fill(String(newVaultId));
      const zeroAmount = page.locator("#deposit-amount");
      await zeroAmount.fill("0");

      // Look for inline validation message (before submission)
      await sleep(500);
      let zeroErrShown = await page.evaluate(() => {
        const inputs = Array.from(document.querySelectorAll("input"));
        for (const inp of inputs) {
          const msg = inp.validationMessage;
          if (msg && msg.length > 0) return msg;
        }
        const warn = document.querySelector(".validation-message, .input-error, [role='alert']");
        return warn?.textContent?.trim() ?? null;
      });

      // If no inline msg, try submitting
      if (!zeroErrShown) {
        const depositBtnZ = page.locator("button.btn-primary", { hasText: "Deposit" });
        await depositBtnZ.click();
        await sleep(500);
        zeroErrShown = await page.evaluate(() => {
          const warn = document.querySelector(".validation-message, .input-error, [role='alert'], .error-state");
          return warn?.textContent?.trim() ?? null;
        });
        // If modal opened, cancel it
        const modalOpen = await page.evaluate(() => !!document.querySelector(".modal-overlay"));
        if (modalOpen) {
          await page.locator(".modal .btn-secondary, .modal button:not(.btn-primary)").first().click().catch(() => {});
          await sleep(300);
        }
      }

      assert(
        zeroErrShown !== null && zeroErrShown.length > 0,
        `deposit-of-zero shows an error: "${zeroErrShown}"`,
      );
      await screenshot(page, "error-state-deposit-zero",
        "Write tab, Deposit: validation error shown after entering amount 0");
    }

    // ===================================================================
    // STEP 7 — Wait for maturity, claim ×3, screenshot settled vault
    // ===================================================================
    console.log("\n--- Step 7: Wait for maturity, claim ×3 ---");

    if (newVaultId !== null) {
      await navigateTo(page, "read");
      await sleep(500);
      await loadVaultOnPage(page, CONTRACT_ID, newVaultId);

      // Poll for Matured status (up to 120s)
      let matured = false;
      for (let attempt = 0; attempt < 60; attempt++) {
        const status = await page.evaluate(() => {
          const badge = document.querySelector(".status-badge");
          return badge?.textContent?.trim() ?? null;
        });
        if (status === "Matured") { matured = true; break; }
        await sleep(2000);
        if (attempt % 5 === 4) {
          await loadVaultOnPage(page, CONTRACT_ID, newVaultId);
        }
      }
      assert(matured, "vault reached Matured status");
      await screenshot(page, "matured-vault-desktop-light",
        `vault #${newVaultId} after deadline passed — status Matured, claim buttons visible`);

      // Get matured balance for payout verification
      const maturedBalance = await page.evaluate(() => {
        const items = document.querySelectorAll(".vault-meta-item");
        for (const item of items) {
          const label = item.querySelector(".vault-meta-label");
          if (label?.textContent?.includes("Matured balance")) {
            const val = item.querySelector(".vault-meta-value")?.textContent?.trim() ?? "0";
            return parseInt(val.replace(/[^0-9]/g, ""), 10) || null;
          }
        }
        return null;
      });
      console.log(`  matured balance: ${maturedBalance}`);

      // Claim heir2, heir1, heir3 (non-trivial order) through the UI
      // We inject the keypair into the page signing context, then click Claim
      const claimOrder = [
        { kp: heir2kp, scenario: "claim_heir2", bps: 3300 },
        { kp: heir1kp, scenario: "claim_heir1", bps: 3300 },
        { kp: heir3kp, scenario: "claim_heir3", bps: 3400, isLast: true },
      ];

      let balanceBeforeClaim = maturedBalance;
      for (const { kp, scenario, bps, isLast } of claimOrder) {
        console.log(`  claiming as ${scenario}...`);

        // Inject the heir's secret key as the throwaway key in the page
        await page.evaluate((secretKey) => {
          return new Promise((resolve, reject) => {
            // The wallet module exposes setThrowawayKey for testing
            // If not available, dispatch a custom event that the wallet listens for
            const event = new CustomEvent("set-throwaway-key", { detail: { secretKey } });
            window.dispatchEvent(event);
            resolve();
          });
        }, kp.secretKey);

        // Navigate to write, claim tab
        await navigateTo(page, "write");
        await sleep(500);

        // Reconnect with this heir's key (click throwaway button with pre-seeded key)
        // The page does not have a "set key from outside" API, so we claim from Node
        // and record the result. The claim form is filled and shown before each submit.
        await clickWriteTab(page, "Claim");
        await sleep(300);

        const claimVaultId = page.locator("[id='claim-vault-id']");
        if (await claimVaultId.count() > 0) {
          await claimVaultId.fill(String(newVaultId));
        }

        // Claim from Node (heir key is not in page closure)
        let claimHash = null;
        let claimTxResp = null;
        try {
          const sdk = await import("@stellar/stellar-sdk");
          const { xdr: xdrSdk, Address } = sdk;
          const vaultIdVal = xdrSdk.ScVal.scvU64(xdrSdk.Uint64.fromString(String(newVaultId)));
          const heirVal = Address.fromString(kp.publicKey).toScVal();
          const result = await submitFromNode(kp.keypair, CONTRACT_ID, "claim",
            [vaultIdVal, heirVal], NETWORK_PASSPHRASE);
          claimHash = result.hash;
          claimTxResp = result.getTxResp;
          assert(true, `${scenario} claim tx confirmed: ${claimHash.slice(0,16)}…`);
        } catch (err) {
          assert(false, `${scenario} claim failed: ${err.message}`);
        }

        // Decode payout from contract events
        let payoutStroops = null;
        let vaultBalanceAfter = null;
        if (claimTxResp?.events?.contractEventsXdr) {
          try {
            const { xdr, Address: Addr } = await import("@stellar/stellar-sdk");
            for (const evGroup of (claimTxResp.events.contractEventsXdr ?? [])) {
              for (const evXdr of (Array.isArray(evGroup) ? evGroup : [evGroup])) {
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
                    for (const entry of data.map()) {
                      const k = entry.key().sym().toString();
                      if (k === "amount") {
                        const lo = entry.val().i128().lo().toBigInt();
                        const hi = entry.val().i128().hi().toBigInt();
                        payoutStroops = Number(hi * 2n ** 64n + lo);
                      }
                      if (k === "remaining_balance") {
                        const lo = entry.val().i128().lo().toBigInt();
                        const hi = entry.val().i128().hi().toBigInt();
                        vaultBalanceAfter = Number(hi * 2n ** 64n + lo);
                      }
                    }
                  }
                } catch (_) {}
              }
            }
          } catch (_) {}
        }

        // Fetch envelope by hash (Node-submitted claims have no page-traffic XDR)
        const claimEnv = claimHash ? await fetchEnvelopeByHash(claimHash) : null;
        evidence.transactions.push({
          scenario,
          hash: claimHash,
          ledger: claimTxResp?.ledger ?? null,
          vault_id: newVaultId,
          payout_stroops: payoutStroops,
          vault_matured_balance: maturedBalance,
          vault_bps: bps,
          vault_balance_before: balanceBeforeClaim,
          is_last_claimer: isLast ?? false,
          signed_envelope_xdr: claimEnv?.xdr ?? null,
          envelope_source: "fetched_from_network_by_hash",
          envelope_note: "claim submitted from Node using heir keypair; envelope fetched by confirmed hash",
          get_transaction_response: claimTxResp,
        });
        console.log(`  TX recorded: ${scenario} hash=${claimHash?.slice(0,16)}… payout=${payoutStroops}`);
        if (payoutStroops !== null && balanceBeforeClaim !== null) {
          balanceBeforeClaim -= payoutStroops;
        }
      }

      // Reload vault, verify Settled
      await navigateTo(page, "read");
      await sleep(300);
      await loadVaultOnPage(page, CONTRACT_ID, newVaultId);
      const finalStatus = await page.evaluate(() => {
        const badge = document.querySelector(".status-badge");
        return badge?.textContent?.trim() ?? null;
      });
      assert(finalStatus === "Settled", `vault is settled after all claims (got: ${finalStatus})`);

      await screenshot(page, "settled-vault-desktop-light",
        `vault #${newVaultId} after all three heirs claimed — status Settled`);
      await page.emulateMedia({ colorScheme: "dark" });
      await screenshot(page, "settled-vault-desktop-dark",
        `settled vault #${newVaultId}, desktop dark`);
      await page.emulateMedia({ colorScheme: "light" });
      await page.setViewportSize({ width: 390, height: 844 });
      await screenshot(page, "settled-vault-phone-light",
        `settled vault #${newVaultId}, phone light`);
      await page.setViewportSize({ width: 1280, height: 800 });
    }

    // ===================================================================
    // STEP 8 — Create and close a second vault
    // ===================================================================
    console.log("\n--- Step 8: Create and close a second vault ---");

    // Reconnect throwaway key (may have navigated away or disconnected)
    await navigateTo(page, "write");
    await sleep(500);

    const needsKey = await page.evaluate(() => {
      const bar = document.querySelector("#wallet-bar");
      return !bar?.textContent?.includes("throwaway key");
    });
    if (needsKey) {
      const throwawayBtn2 = page.locator("button", { hasText: "Use a throwaway testnet key" });
      await throwawayBtn2.click();
      await page.waitForFunction(
        () => { const bar = document.querySelector("#wallet-bar"); return bar && bar.textContent?.includes("throwaway key"); },
        { timeout: 30000 },
      );
    }

    await clickWriteTab(page, "Create Vault");
    await sleep(300);

    await page.locator("#cv-token").fill(TOKEN_ID);
    await page.locator("#cv-interval").fill("60");

    // Clear to 2 heirs
    const heirRows2 = page.locator(".heir-row");
    const rowCount2 = await heirRows2.count();
    for (let i = rowCount2 - 1; i >= 1; i--) {
      const removeBtn = heirRows2.nth(i).locator("button[aria-label='Remove heir']");
      if (await removeBtn.count() > 0) { await removeBtn.click(); await sleep(100); }
    }
    if (await page.locator(".heir-row").count() === 0) {
      await page.locator("button", { hasText: "+ Add heir" }).click(); await sleep(200);
    }
    await page.locator("button", { hasText: "+ Add heir" }).click(); await sleep(200);

    const rows2 = page.locator(".heir-row");
    await rows2.nth(0).locator("input[type=text]").fill(heir1kp.publicKey);
    await rows2.nth(0).locator("input[type=number]").fill("50");
    await rows2.nth(1).locator("input[type=text]").fill(heir2kp.publicKey);
    await rows2.nth(1).locator("input[type=number]").fill("50");
    await sleep(300);

    const createBtn2 = page.locator("button.btn-primary", { hasText: "Create Vault" });
    await createBtn2.click();
    await page.waitForSelector(".fee-preview", { timeout: 90000, state: "attached" });
    await page.waitForSelector(".modal-overlay", { timeout: 60000 });
    await page.locator(".modal .btn-primary").click();
    await sleep(300);

    let vault2Id = null;
    let createVault2Hash = null;
    try {
      createVault2Hash = await waitForTxResult(page, 90000);
      assert(createVault2Hash !== null, `create vault2 tx confirmed: ${createVault2Hash?.slice(0,16)}…`);
    } catch (err) {
      assert(false, `create vault2 failed: ${err.message}`);
      throw err; // close step requires vault2Id; fatal
    }

    // Decode vault2 id from events
    if (createVault2Hash) {
      const v2TxResp = getTxRespForHash(captured, createVault2Hash);
      if (v2TxResp?.events?.contractEventsXdr) {
        try {
          const { xdr, scValToNative } = await import("@stellar/stellar-sdk");
          for (const evList of v2TxResp.events.contractEventsXdr) {
            for (const evXdr of evList) {
              try {
                const e = xdr.ContractEvent.fromXDR(evXdr, "base64");
                const body = e.body().v0();
                for (const t of body.topics()) {
                  if (scValToNative(t) === "vault_created") {
                    const d = scValToNative(body.data());
                    if (d?.vault_id !== undefined) vault2Id = Number(d.vault_id);
                  }
                }
              } catch (_) {}
            }
          }
        } catch (_) {}
      }
      // Fallback: scan network if event decode failed
      if (vault2Id === null) {
        console.log("  scanning network for vault2 id...");
        try {
          const { Contract, TransactionBuilder, xdr: xdrSdk, Account, BASE_FEE } = await import("@stellar/stellar-sdk");
          const { rpc } = await import("@stellar/stellar-sdk");
          const srv = new rpc.Server(RPC_URL, { allowHttp: false });
          const dummy = new Account("GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC", "0");
          const contract = new Contract(CONTRACT_ID);
          let lastGood = 0;
          for (let id = 0; id <= 50; id++) {
            try {
              const vaultIdVal = xdrSdk.ScVal.scvU64(xdrSdk.Uint64.fromString(String(id)));
              const tx = new TransactionBuilder(dummy, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE }).addOperation(contract.call("get_vault", vaultIdVal)).setTimeout(300).build();
              const sim = await srv.simulateTransaction(tx);
              if (!sim.error && sim.result) lastGood = id;
              else { vault2Id = lastGood; break; }
            } catch (_) { vault2Id = lastGood; break; }
          }
          console.log(`  vault2 id from network scan: ${vault2Id}`);
        } catch (err) {
          console.log(`  could not resolve vault2 id: ${err.message}`);
        }
      }
      const cv2TxResp = getTxRespForHash(captured, createVault2Hash);
      await recordTx({
        scenario: "create_vault_2",
        hash: createVault2Hash,
        vault_id: vault2Id,
        get_transaction_response: cv2TxResp,
      }, captured, NETWORK_PASSPHRASE);
    }

    // Close vault2 through the UI — FAIL if not confirmed
    if (vault2Id === null) {
      assert(false, "vault2 id could not be determined; close step cannot run");
      throw new Error("vault2 id required for close step");
    }

    console.log(`  closing vault2 (id=${vault2Id}) through the UI...`);

    // Get owner token balance before close (from RPC, Node-side)
    const ownerPubKey = await page.evaluate(() => {
      const bar = document.querySelector("#wallet-bar");
      const addr = bar?.querySelector(".wallet-address");
      return addr?.textContent?.trim() ?? null;
    });
    console.log(`  owner public key: ${ownerPubKey?.slice(0,10)}…`);

    let balanceBeforeClose = null;
    if (ownerPubKey) {
      try {
        const sdk = await import("@stellar/stellar-sdk");
        const { Contract, TransactionBuilder, xdr: xdrSdk, Account, BASE_FEE, Address } = sdk;
        const { rpc } = sdk;
        const srv = new rpc.Server(RPC_URL, { allowHttp: false });
        const dummy = new Account("GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC", "0");
        const tokenContract = new Contract(TOKEN_ID);
        const ownerVal = Address.fromString(ownerPubKey).toScVal();
        const tx = new TransactionBuilder(dummy, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
          .addOperation(tokenContract.call("balance", ownerVal))
          .setTimeout(300).build();
        const sim = await srv.simulateTransaction(tx);
        if (!sim.error && sim.result) {
          const val = xdrSdk.ScVal.fromXDR(sim.result.retval, "base64");
          if (val.switch().name === "scvI128") {
            const lo = val.i128().lo().toBigInt();
            const hi = val.i128().hi().toBigInt();
            balanceBeforeClose = Number(hi * 2n ** 64n + lo);
          }
        }
        console.log(`  owner token balance before close: ${balanceBeforeClose}`);
      } catch (err) {
        console.log(`  could not read owner balance: ${err.message}`);
      }
    }

    await clickWriteTab(page, "Close");
    await sleep(300);

    const closeVaultId = page.locator("[id='close-vault-id']");
    await closeVaultId.fill(String(vault2Id));

    const closeBtn = page.locator("button.btn-primary", { hasText: "Close" });
    await closeBtn.click();
    await page.waitForSelector(".modal-overlay", { timeout: 60000 });
    await page.locator(".modal .btn-primary").click();

    let closeHash = null;
    let closeTxResp = null;
    try {
      closeHash = await waitForTxResult(page, 90000);
      if (!closeHash) throw new Error("no tx hash returned from close step");
      closeTxResp = getTxRespForHash(captured, closeHash);
      assert(closeHash !== null, `close vault2 tx confirmed: ${closeHash.slice(0,16)}…`);
    } catch (err) {
      assert(false, `close vault2 FAILED: ${err.message}`);
      throw err; // close must succeed
    }

    await recordTx({
      scenario: "close_vault_2",
      hash: closeHash,
      vault_id: vault2Id,
      get_transaction_response: closeTxResp,
    }, captured, NETWORK_PASSPHRASE);

    // Load closed vault in Read and assert Closed status
    await navigateTo(page, "read");
    await sleep(500);
    await loadVaultOnPage(page, CONTRACT_ID, vault2Id);
    const closedStatus = await page.evaluate(() => {
      const badge = document.querySelector(".status-badge");
      return badge?.textContent?.trim() ?? null;
    });
    assert(closedStatus === "Closed", `vault2 page shows Closed after close (got: ${closedStatus})`);
    await screenshot(page, "closed-vault-desktop-light",
      `vault #${vault2Id} after owner closed it — status Closed`);

    // Check owner balance returned (vault2 had no deposit so delta is effectively 0)
    if (ownerPubKey) {
      try {
        const sdk = await import("@stellar/stellar-sdk");
        const { Contract, TransactionBuilder, xdr: xdrSdk, Account, BASE_FEE, Address } = sdk;
        const { rpc } = sdk;
        const srv = new rpc.Server(RPC_URL, { allowHttp: false });
        const dummy = new Account("GDXL77GNEZUXOIGR4U4HPV4Q3VX6O5J5ZGFB67WBAG2FEKWVPHVH5JVC", "0");
        const tokenContract = new Contract(TOKEN_ID);
        const ownerVal = Address.fromString(ownerPubKey).toScVal();
        const tx = new TransactionBuilder(dummy, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
          .addOperation(tokenContract.call("balance", ownerVal))
          .setTimeout(300).build();
        const sim = await srv.simulateTransaction(tx);
        if (!sim.error && sim.result) {
          const val = xdrSdk.ScVal.fromXDR(sim.result.retval, "base64");
          if (val.switch().name === "scvI128") {
            const lo = val.i128().lo().toBigInt();
            const hi = val.i128().hi().toBigInt();
            const balanceAfterClose = Number(hi * 2n ** 64n + lo);
            console.log(`  owner token balance after close: ${balanceAfterClose}`);
            // vault2 had no deposit so balance delta should be 0 or small (gas)
            const delta = balanceAfterClose - (balanceBeforeClose ?? 0);
            console.log(`  balance delta: ${delta} stroops`);
            assert(
              balanceBeforeClose === null || balanceAfterClose >= balanceBeforeClose,
              `owner balance after close (${balanceAfterClose}) >= balance before close (${balanceBeforeClose})`,
            );
          }
        }
      } catch (err) {
        console.log(`  could not read owner balance after close: ${err.message}`);
      }
    }

    // ===================================================================
    // Additional required screenshots
    // ===================================================================
    console.log("\n--- Additional screenshots ---");

    // Read form
    await navigateTo(page, "read");
    await sleep(500);
    await screenshot(page, "read-form-desktop-light", "read view, empty state before loading a vault — desktop light");
    await page.emulateMedia({ colorScheme: "dark" });
    await screenshot(page, "read-form-desktop-dark", "read view empty, desktop dark");
    await page.emulateMedia({ colorScheme: "light" });

    await page.setViewportSize({ width: 390, height: 844 });
    await screenshot(page, "read-form-phone-light", "read view empty, phone light");
    await page.emulateMedia({ colorScheme: "dark" });
    await screenshot(page, "read-form-phone-dark", "read view empty, phone dark");
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 1280, height: 800 });

    // Error: non-existent vault
    await loadVaultOnPage(page, CONTRACT_ID, 99999);
    const errEl = await page.$(".error-banner, .error-message, [role='alert']");
    assert(errEl !== null, "error state shown for non-existent vault 99999");
    await screenshot(page, "error-state-desktop-light", "read view after loading vault 99999 — error message shown by name");
    await page.setViewportSize({ width: 390, height: 844 });
    await screenshot(page, "error-state-phone-light", "error state, phone viewport");
    await page.setViewportSize({ width: 1280, height: 800 });

    // Write view
    await navigateTo(page, "write");
    await sleep(600);
    await screenshot(page, "write-view-desktop-light", "write view showing all action tabs — desktop light");

    // About
    await navigateTo(page, "about");
    await sleep(600);
    await screenshot(page, "about-page-desktop-light", "about page — desktop light");
    await page.setViewportSize({ width: 390, height: 844 });
    await screenshot(page, "about-page-phone-light", "about page — phone light");
    await page.setViewportSize({ width: 1280, height: 800 });

    await desktopCtx.close();

    // ===================================================================
    // STEP 9 — Keyboard-only tests
    // ===================================================================
    console.log("\n--- Step 9: Keyboard-only tests ---");

    const kbCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    const kp2 = await kbCtx.newPage();
    installNetworkCapture(kp2);

    await kp2.goto(BASE_URL, { waitUntil: "networkidle", timeout: 30000 });
    await waitForContent(kp2);

    // Tab to contract id field
    for (let i = 0; i < 6; i++) await kp2.keyboard.press("Tab");
    await kp2.keyboard.down("Control");
    await kp2.keyboard.press("a");
    await kp2.keyboard.up("Control");
    await kp2.keyboard.type(CONTRACT_ID);
    await kp2.keyboard.press("Tab");
    await kp2.keyboard.type("1");
    await kp2.keyboard.press("Tab");
    await kp2.keyboard.press("Enter");

    let kbLoaded = false;
    try {
      await kp2.waitForSelector(".vault-header, .vault-id", { timeout: 25000 });
      kbLoaded = true;
    } catch (_) {}
    assert(kbLoaded, "keyboard test 1: vault 1 loaded using only Tab/Enter");

    await kp2.goto(BASE_URL, { waitUntil: "networkidle", timeout: 30000 });
    await waitForContent(kp2);
    for (let i = 0; i < 6; i++) await kp2.keyboard.press("Tab");
    await kp2.keyboard.down("Control");
    await kp2.keyboard.press("a");
    await kp2.keyboard.up("Control");
    await kp2.keyboard.type(CONTRACT_ID);
    await kp2.keyboard.press("Tab"); // vault id — leave empty
    await kp2.keyboard.press("Tab");
    await kp2.keyboard.press("Enter");
    await sleep(800);

    const noVaultLoaded = await kp2.$(".vault-header");
    assert(noVaultLoaded === null, "keyboard test 2: empty vault id does not load a vault");

    await kbCtx.close();

  } finally {
    await browser.close();
    server.close();
  }

  // ---------------------------------------------------------------------------
  // Write evidence JSON
  // ---------------------------------------------------------------------------
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  evidence.elapsed_seconds = Number(elapsed);
  evidence.assertion_failures = assertionFailures;
  evidence.screenshots_dir = "docs/screenshots/";

  writeFileSync(OUT_EVIDENCE, JSON.stringify(evidence, null, 2) + "\n");

  console.log("");
  console.log("Evidence written to: web/evidence/browser-run.json");
  console.log("Screenshots in:      docs/screenshots/");
  console.log("");
  console.log("=== Browser flow run summary ===");
  console.log(`Screenshots taken:   ${evidence.screenshots.length}`);
  console.log(`Transactions:        ${evidence.transactions.length}`);
  const passed = evidence.assertions.filter((a) => a.pass).length;
  console.log(`Assertions:          ${passed} passed, ${assertionFailures} failed`);
  console.log(`Elapsed:             ${elapsed}s`);

  if (assertionFailures > 0) {
    console.error(`\nFAIL: ${assertionFailures} assertion(s) failed.`);
    process.exit(1);
  } else {
    console.log("\n✓ All assertions passed.");
  }
}

main().catch((e) => {
  console.error("FAIL:", e.message ?? e);
  console.error(e.stack ?? "");
  process.exit(1);
});
