/**
 * Write view: sign and submit transactions.
 * Handles: create_vault, deposit, heartbeat, withdraw, close, claim, bump.
 */

import {
  CONTRACT_ID,
  TESTNET_RPC_URL,
  argsCreateVault,
  argsDeposit,
  argsHeartbeat,
  argsWithdraw,
  argsClose,
  argsClaim,
  argsBump,
  prepareWrite,
  submitAndPoll,
} from "../contract.js";
import { stroopsToXlm, percentToBps, BPS_TOTAL } from "../format.js";import { formatRpcError } from "../errors.js";
import {
  el,
  showError,
  showLoading,
  buildDetails,
  buildStepIndicator,
  buildConfirmModal,
  explorerLink,
  showToast,
  announce,
  labeledField,
} from "../ui.js";
import {
  WalletState,
  SignMode,
  createThrowawayKey,
  loadExistingKey,
  signTransaction,
  isFreighterAvailable,
  getFreighterPublicKey,
  clearActiveKey,
} from "../wallet.js";
import { validateHeirs, HeirRow } from "../validation.js";

const STEPS = ["Build", "Simulate", "Confirm", "Sign", "Submit", "Done"];

let walletState: WalletState = { mode: "none", publicKey: null };

export function renderWriteView(container: HTMLElement): void {
  container.innerHTML = "";

  const h1 = el("h1", { text: "Write Transactions" });
  container.appendChild(h1);

  const intro = el("p", {
    text: "Every write action simulates first, shows the estimated fee, then asks for confirmation before signing.",
    attrs: { style: "margin-bottom:1rem;" },
  });
  container.appendChild(intro);

  // Warning
  const warn = el("div", {
    className: "card",
    attrs: { style: "background:var(--warning-bg);border-color:var(--warning);margin-bottom:1rem;" },
  });
  warn.innerHTML = `<strong style="color:var(--warning);">⚠ Testnet only. Unaudited. Not for real funds.</strong>`;
  container.appendChild(warn);

  // Wallet bar
  const walletBar = buildWalletBar(container);
  container.appendChild(walletBar);

  // Config bar
  const rpcInput = document.createElement("input");
  rpcInput.type = "text";
  rpcInput.id = "write-rpc";
  rpcInput.value = TESTNET_RPC_URL;
  rpcInput.setAttribute("aria-label", "RPC URL");

  const contractInput = document.createElement("input");
  contractInput.type = "text";
  contractInput.id = "write-contract";
  contractInput.value = CONTRACT_ID;
  contractInput.setAttribute("aria-label", "Contract ID");

  const configCard = el("div", { className: "card" });
  configCard.appendChild(el("div", { className: "card-title", text: "Settings" }));
  const configGrid = el("div", { className: "config-bar", attrs: { style: "border:none;padding:0;margin:0;" } });
  configGrid.appendChild(labeledField("RPC URL", rpcInput));
  configGrid.appendChild(labeledField("Contract ID", contractInput));
  configCard.appendChild(configGrid);
  container.appendChild(configCard);

  // Action tabs
  const tabBar = el("div", { className: "tab-bar", attrs: { role: "tablist" } });
  const actions = [
    "Create Vault",
    "Deposit",
    "Heartbeat",
    "Withdraw",
    "Close",
    "Claim",
    "Bump",
  ];

  const actionPanels: HTMLElement[] = [];
  const tabBtns: HTMLButtonElement[] = [];

  const tabContent = el("div", { attrs: { id: "tab-content" } });

  actions.forEach((action, i) => {
    const btn = document.createElement("button");
    btn.className = "tab-btn" + (i === 0 ? " active" : "");
    btn.textContent = action;
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", i === 0 ? "true" : "false");
    btn.setAttribute("aria-controls", `panel-${i}`);
    btn.setAttribute("id", `tab-${i}`);
    tabBtns.push(btn);
    tabBar.appendChild(btn);

    const panel = el("div", {
      attrs: {
        id: `panel-${i}`,
        role: "tabpanel",
        "aria-labelledby": `tab-${i}`,
        style: i === 0 ? "" : "display:none",
      },
    });
    actionPanels.push(panel);
    tabContent.appendChild(panel);

    btn.addEventListener("click", () => {
      tabBtns.forEach((b, j) => {
        b.classList.toggle("active", j === i);
        b.setAttribute("aria-selected", j === i ? "true" : "false");
      });
      actionPanels.forEach((p, j) => {
        (p as HTMLElement).style.display = j === i ? "" : "none";
      });
    });
  });

  container.appendChild(tabBar);
  container.appendChild(tabContent);

  // Build each panel
  buildCreateVaultPanel(actionPanels[0], rpcInput, contractInput);
  buildDepositPanel(actionPanels[1], rpcInput, contractInput);
  buildHeartbeatPanel(actionPanels[2], rpcInput, contractInput);
  buildWithdrawPanel(actionPanels[3], rpcInput, contractInput);
  buildClosePanel(actionPanels[4], rpcInput, contractInput);
  buildClaimPanel(actionPanels[5], rpcInput, contractInput);
  buildBumpPanel(actionPanels[6], rpcInput, contractInput);
}

// ---------------------------------------------------------------------------
// Wallet bar
// ---------------------------------------------------------------------------

function buildWalletBar(_container: HTMLElement): HTMLElement {
  const bar = el("div", { className: "wallet-bar", attrs: { id: "wallet-bar" } });

  function refresh(): void {
    bar.innerHTML = "";

    if (walletState.publicKey) {
      bar.appendChild(el("span", { text: "Signing as:" }));
      bar.appendChild(
        el("span", {
          className: "wallet-address",
          text: walletState.publicKey,
          attrs: { title: walletState.publicKey },
        }),
      );
      const modeLabel =
        walletState.mode === "throwaway" ? "throwaway key"
        : walletState.mode === "existing" ? "existing testnet key"
        : "Freighter";
      bar.appendChild(
        el("span", {
          text: `(${modeLabel})`,
          attrs: { style: "color:var(--text-muted);font-size:0.8rem;" },
        }),
      );

      if (walletState.mode === "throwaway" || walletState.mode === "existing") {
        bar.appendChild(
          el("span", {
            className: "wallet-warning",
            text: "⚠ Key in memory only: closing this tab destroys it.",
          }),
        );
      }

      const disconnectBtn = el("button", {
        className: "btn btn-ghost btn-sm",
        text: "Disconnect and clear key",
        attrs: { type: "button" },
      });
      disconnectBtn.addEventListener("click", () => {
        clearActiveKey();
        walletState = { mode: "none", publicKey: null };
        refresh();
        announce("Wallet disconnected and key cleared.");
      });
      bar.appendChild(disconnectBtn);
    } else {
      bar.appendChild(el("span", { text: "No wallet connected.", attrs: { style: "color:var(--text-muted);" } }));

      if (isFreighterAvailable()) {
        const freighterBtn = el("button", {
          className: "btn btn-primary btn-sm",
          text: "Connect Freighter",
          attrs: { type: "button" },
        });
        freighterBtn.addEventListener("click", async () => {
          try {
            const pub = await getFreighterPublicKey();
            walletState = { mode: "freighter", publicKey: pub };
            refresh();
            announce("Freighter connected.");
          } catch (err) {
            showToast(formatRpcError(err), "error");
          }
        });
        bar.appendChild(freighterBtn);
      }

      const throwawayBtn = el("button", {
        className: "btn btn-secondary btn-sm",
        text: "Use a throwaway testnet key",
        attrs: { type: "button" },
      });
      throwawayBtn.addEventListener("click", async () => {
        throwawayBtn.disabled = true;
        throwawayBtn.textContent = "Generating…";
        try {
          const pub = await createThrowawayKey();
          walletState = { mode: "throwaway", publicKey: pub };
          refresh();
          announce(`Throwaway key created: ${pub.slice(0, 8)}…. Closing this tab destroys the key.`);
        } catch (err) {
          showToast(formatRpcError(err), "error");
          throwawayBtn.disabled = false;
          throwawayBtn.textContent = "Use a throwaway testnet key";
        }
      });
      bar.appendChild(throwawayBtn);

      // Existing testnet key section
      const existingSection = el("div", {
        attrs: {
          id: "existing-key-section",
          style: "margin-top:0.75rem;padding:0.75rem;border:1px solid var(--border);border-radius:6px;background:var(--surface);",
        },
      });

      const existingWarn = el("p", {
        attrs: { style: "font-size:0.8rem;color:var(--warning);margin:0 0 0.5rem 0;" },
        text: "⚠ Testnet keys only. Never paste a key that holds real funds. The key stays in memory for this tab only and is never sent to any server.",
      });
      existingSection.appendChild(existingWarn);

      const keyInputRow = el("div", { attrs: { style: "display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;" } });

      const keyInput = document.createElement("input");
      keyInput.type = "password";
      keyInput.id = "existing-key-input";
      keyInput.placeholder = "Paste testnet secret key (S…)";
      keyInput.setAttribute("aria-label", "Existing testnet secret key");
      keyInput.setAttribute("autocomplete", "off");
      keyInput.setAttribute("spellcheck", "false");
      keyInput.style.flex = "1";
      keyInput.style.minWidth = "0";

      const connectBtn = el("button", {
        className: "btn btn-secondary btn-sm",
        text: "Use existing key",
        attrs: { type: "button", id: "existing-key-connect" },
      });

      keyInputRow.appendChild(keyInput);
      keyInputRow.appendChild(connectBtn);
      existingSection.appendChild(keyInputRow);

      const keyError = el("span", {
        className: "field-error",
        attrs: { id: "existing-key-error", role: "alert", style: "display:block;margin-top:0.25rem;" },
        text: "",
      });
      existingSection.appendChild(keyError);

      connectBtn.addEventListener("click", () => {
        const raw = keyInput.value;
        // Clear the field immediately, before any error path
        keyInput.value = "";
        keyError.textContent = "";
        try {
          const pub = loadExistingKey(raw);
          walletState = { mode: "existing", publicKey: pub };
          refresh();
          announce(`Existing key loaded: ${pub.slice(0, 8)}…. Key is in memory only.`);
        } catch (err) {
          // Error must not contain the input value
          keyError.textContent = err instanceof Error ? err.message : "Invalid key.";
        }
      });

      bar.appendChild(existingSection);
    }
  }

  refresh();
  return bar;
}

// ---------------------------------------------------------------------------
// Generic write flow
// ---------------------------------------------------------------------------

interface WriteAction {
  method: string;
  argsBuilder: () => import("@stellar/stellar-sdk").xdr.ScVal[];
  validateInputs: () => string | null; // returns error string or null
}

async function executeWriteAction(
  _panel: HTMLElement,
  resultArea: HTMLElement,
  rpcUrl: string,
  contractId: string,
  action: WriteAction,
): Promise<void> {
  const { method, argsBuilder, validateInputs } = action;

  if (!walletState.publicKey) {
    showError(resultArea, "Connect a wallet or generate a throwaway key first.");
    return;
  }

  const validationError = validateInputs();
  if (validationError) {
    showError(resultArea, validationError);
    return;
  }

  resultArea.innerHTML = "";

  // Step 1 & 2: Build + Simulate
  resultArea.appendChild(buildStepIndicator(STEPS, 1));
  showLoading(resultArea, "Simulating transaction…");

  let assembledXdr: string;
  let minResourceFee: bigint;
  let sim: import("../rpc.js").SimulateTransactionResult;

  try {
    const args = argsBuilder();
    const result = await prepareWrite({
      rpcUrl,
      contractId,
      sourcePublicKey: walletState.publicKey,
      method,
      args,
    });
    assembledXdr = result.assembledXdr;
    minResourceFee = result.minResourceFee;
    sim = result.sim;
  } catch (err) {
    resultArea.innerHTML = "";
    showError(resultArea, `Simulation failed: ${formatRpcError(err)}`);
    return;
  }

  // Step 3: Confirm
  resultArea.innerHTML = "";
  resultArea.appendChild(buildStepIndicator(STEPS, 2));

  const feePreview = el("div", { className: "fee-preview" });
  feePreview.innerHTML = `Estimated fee: <strong>${stroopsToXlm(minResourceFee)}</strong> (${minResourceFee} stroops)`;
  resultArea.appendChild(feePreview);
  resultArea.appendChild(buildDetails("Raw simulation response", JSON.stringify(sim, null, 2)));

  await new Promise<void>((resolve, reject) => {
    const confirmBody = document.createElement("div");
    confirmBody.innerHTML = `
      <p>You are about to submit <strong>${method}</strong> to the testnet.</p>
      <p>Estimated fee: <strong>${stroopsToXlm(minResourceFee)}</strong></p>
      <p style="font-size:0.85rem;color:var(--text-muted);">This is testnet only. No real funds at risk.</p>
    `;
    const modal = buildConfirmModal(
      `Confirm: ${method}`,
      confirmBody,
      () => resolve(),
      () => reject(new Error("Cancelled by user.")),
    );
    document.body.appendChild(modal);
    (modal.querySelector(".btn-primary") as HTMLElement | null)?.focus();
  }).catch((err) => {
    if ((err as Error).message === "Cancelled by user.") {
      resultArea.innerHTML = "";
      resultArea.appendChild(el("p", { text: "Action cancelled.", attrs: { style: "color:var(--text-muted);" } }));
      return;
    }
    throw err;
  });

  if (resultArea.querySelector("p")?.textContent?.includes("cancelled")) return;

  // Step 4: Sign
  resultArea.innerHTML = "";
  resultArea.appendChild(buildStepIndicator(STEPS, 3));
  showLoading(resultArea, "Signing…");

  let signedXdr: string;
  try {
    signedXdr = await signTransaction(assembledXdr, walletState.mode as SignMode);
  } catch (err) {
    resultArea.innerHTML = "";
    showError(resultArea, `Signing failed: ${formatRpcError(err)}`);
    return;
  }

  // Step 5: Submit
  resultArea.innerHTML = "";
  resultArea.appendChild(buildStepIndicator(STEPS, 4));
  showLoading(resultArea, "Submitting and waiting for finality…");

  try {
    const result = await submitAndPoll(rpcUrl, signedXdr);

    // Step 6: Done
    resultArea.innerHTML = "";
    resultArea.appendChild(buildStepIndicator(STEPS, 5));

    const txResult = el("div", { className: "tx-result" });
    txResult.appendChild(el("h4", { text: "Transaction confirmed ✓" }));

    const hashRow = el("p");
    hashRow.textContent = "Hash: ";
    hashRow.appendChild(explorerLink(result.hash));
    txResult.appendChild(hashRow);

    txResult.appendChild(el("p", { text: `Ledger: ${result.ledger}` }));
    txResult.appendChild(buildDetails("Raw getTransaction response", JSON.stringify(result.raw, null, 2)));

    resultArea.appendChild(txResult);
    showToast(`${method} confirmed on ledger ${result.ledger}`, "success");
    announce(`Transaction confirmed. Hash: ${result.hash.slice(0, 12)}…`);
  } catch (err) {
    resultArea.innerHTML = "";
    showError(resultArea, `Submission failed: ${formatRpcError(err)}`);
  }
}

// ---------------------------------------------------------------------------
// Individual action panels
// ---------------------------------------------------------------------------

function buildCreateVaultPanel(panel: HTMLElement, rpcInput: HTMLInputElement, contractInput: HTMLInputElement): void {
  const card = el("div", { className: "card" });
  card.appendChild(el("div", { className: "card-title", text: "Create Vault" }));
  card.appendChild(el("p", {
    text: "Create a new vault. You are the owner. Shares must sum to exactly 100% (10,000 bps).",
    attrs: { style: "font-size:0.85rem;color:var(--text-muted);margin-bottom:1rem;" },
  }));

  const tokenInput = document.createElement("input");
  tokenInput.type = "text";
  tokenInput.id = "cv-token";
  tokenInput.placeholder = "Token contract address (C…)";
  tokenInput.setAttribute("aria-label", "Token contract address");

  const intervalInput = document.createElement("input");
  intervalInput.type = "number";
  intervalInput.id = "cv-interval";
  intervalInput.placeholder = "e.g. 86400";
  intervalInput.min = "1";
  intervalInput.setAttribute("aria-label", "Interval in seconds");

  card.appendChild(labeledField("Token contract address", tokenInput, "The Stellar asset contract (SAC) address.", "cv-token-err"));
  card.appendChild(labeledField("Interval (seconds)", intervalInput, "Must be ≥ min_interval_secs.", "cv-interval-err"));

  // Heirs editor
  const heirsLabel = el("div", {
    text: "Heirs (up to 10)",
    attrs: { style: "font-size:0.875rem;font-weight:600;margin-bottom:0.5rem;" },
  });
  card.appendChild(heirsLabel);

  const heirsEditor = el("div", { className: "heirs-editor", attrs: { id: "cv-heirs-editor" } });
  card.appendChild(heirsEditor);

  let heirRows: Array<{ addressInput: HTMLInputElement; shareInput: HTMLInputElement; row: HTMLElement }> = [];

  function addHeirRow(): void {
    if (heirRows.length >= 10) return;
    const rowEl = el("div", { className: "heir-row" });

    const addrInput = document.createElement("input");
    addrInput.type = "text";
    addrInput.placeholder = "Heir address (G…)";
    addrInput.setAttribute("aria-label", `Heir ${heirRows.length + 1} address`);

    const shareInput = document.createElement("input");
    shareInput.type = "number";
    shareInput.placeholder = "50";
    shareInput.min = "0.01";
    shareInput.max = "100";
    shareInput.step = "0.01";
    shareInput.setAttribute("aria-label", `Heir ${heirRows.length + 1} share percent`);
    shareInput.style.width = "90px";

    const sharePreview = el("span", { className: "heir-share-preview", text: "— bps" });

    const removeBtn = el("button", {
      className: "btn btn-ghost btn-sm",
      text: "✕",
      attrs: { type: "button", "aria-label": "Remove heir" },
    });

    shareInput.addEventListener("input", () => {
      const bps = percentToBps(shareInput.value);
      sharePreview.textContent = isNaN(bps) ? "— bps" : `${bps} bps`;
      updateSumStatus();
    });

    removeBtn.addEventListener("click", () => {
      rowEl.remove();
      heirRows = heirRows.filter((r) => r.row !== rowEl);
      updateSumStatus();
    });

    rowEl.appendChild(addrInput);
    rowEl.appendChild(shareInput);
    rowEl.appendChild(sharePreview);
    rowEl.appendChild(removeBtn);
    heirsEditor.appendChild(rowEl);
    heirRows.push({ addressInput: addrInput, shareInput, row: rowEl });
    updateSumStatus();
  }

  const sumStatus = el("div", { className: "heirs-sum-status sum-error", attrs: { id: "cv-sum-status" } });

  function updateSumStatus(): void {
    const sum = heirRows.reduce((acc, r) => acc + percentToBps(r.shareInput.value), 0);
    if (sum === BPS_TOTAL) {
      sumStatus.className = "heirs-sum-status sum-ok";
      sumStatus.textContent = `✓ Shares sum to 100% (${sum} bps)`;
    } else {
      sumStatus.className = "heirs-sum-status sum-error";
      sumStatus.textContent = `Shares sum to ${(sum / 100).toFixed(2)}% (${sum} bps) — must be exactly 100%`;
    }
  }

  const addHeirBtn = el("button", {
    className: "btn btn-ghost btn-sm",
    text: "+ Add heir",
    attrs: { type: "button" },
  });
  addHeirBtn.addEventListener("click", addHeirRow);
  addHeirBtn.style.marginBottom = "0.5rem";

  // Add one row by default
  addHeirRow();

  card.appendChild(addHeirBtn);
  card.appendChild(sumStatus);

  const heirsValidationError = el("span", {
    className: "field-error",
    attrs: { id: "cv-heirs-err", role: "alert" },
  });
  card.appendChild(heirsValidationError);

  const submitBtn = el("button", {
    className: "btn btn-primary",
    text: "Create Vault",
    attrs: { type: "button" },
  });

  const resultArea = el("div", { attrs: { id: "cv-result" } });
  card.appendChild(submitBtn);
  card.appendChild(resultArea);

  submitBtn.addEventListener("click", () => {
    const owner = walletState.publicKey;
    if (!owner) {
      showError(resultArea, "Connect a wallet first.");
      return;
    }

    const heirData: HeirRow[] = heirRows.map((r) => ({
      address: r.addressInput.value.trim(),
      percentStr: r.shareInput.value,
    }));

    executeWriteAction(panel, resultArea, rpcInput.value, contractInput.value, {
      method: "create_vault",
      argsBuilder: () =>
        argsCreateVault(
          owner,
          tokenInput.value.trim(),
          parseInt(intervalInput.value, 10),
          heirData.map((h) => ({ address: h.address, bps: percentToBps(h.percentStr) })),
        ),
      validateInputs: () => {
        if (!tokenInput.value.trim()) return "Enter a token contract address.";
        if (!intervalInput.value || parseInt(intervalInput.value, 10) < 1)
          return "Interval must be at least 1 second.";
        const v = validateHeirs(owner, heirData);
        return v.valid ? null : (v.error ?? "Invalid heirs.");
      },
    });
  });

  panel.appendChild(card);
}

function buildVaultIdPanel(
  title: string,
  description: string,
  method: string,
  extraFields: (card: HTMLElement, getExtra: () => { vaultIdInput: HTMLInputElement }) => {
    argsBuilder: (vaultId: number) => import("@stellar/stellar-sdk").xdr.ScVal[];
    validateExtra: () => string | null;
  },
  panel: HTMLElement,
  rpcInput: HTMLInputElement,
  contractInput: HTMLInputElement,
): void {
  const card = el("div", { className: "card" });
  card.appendChild(el("div", { className: "card-title", text: title }));
  card.appendChild(el("p", { text: description, attrs: { style: "font-size:0.85rem;color:var(--text-muted);margin-bottom:1rem;" } }));

  const vaultIdInput = document.createElement("input");
  vaultIdInput.type = "number";
  vaultIdInput.id = `${method}-vault-id`;
  vaultIdInput.placeholder = "e.g. 0";
  vaultIdInput.min = "0";
  vaultIdInput.setAttribute("aria-label", "Vault ID");
  card.appendChild(labeledField("Vault ID", vaultIdInput));

  const { argsBuilder, validateExtra } = extraFields(card, () => ({ vaultIdInput }));

  const submitBtn = el("button", {
    className: "btn btn-primary",
    text: title,
    attrs: { type: "button" },
  });
  const resultArea = el("div");
  card.appendChild(submitBtn);
  card.appendChild(resultArea);

  submitBtn.addEventListener("click", () => {
    const vaultId = parseInt(vaultIdInput.value, 10);
    executeWriteAction(panel, resultArea, rpcInput.value, contractInput.value, {
      method,
      argsBuilder: () => argsBuilder(vaultId),
      validateInputs: () => {
        if (isNaN(vaultId) || vaultId < 0) return "Enter a valid vault id.";
        return validateExtra();
      },
    });
  });

  panel.appendChild(card);
}

function buildDepositPanel(panel: HTMLElement, rpcInput: HTMLInputElement, contractInput: HTMLInputElement): void {
  buildVaultIdPanel(
    "Deposit",
    "Deposit tokens into a vault. You must be the depositor and have approved the token transfer.",
    "deposit",
    (card, getExtra) => {
      const amountInput = document.createElement("input");
      amountInput.type = "number";
      amountInput.id = "deposit-amount";
      amountInput.placeholder = "e.g. 1000000 (stroops)";
      amountInput.min = "1";
      amountInput.setAttribute("aria-label", "Amount in stroops");
      card.appendChild(labeledField("Amount (stroops)", amountInput, "1 XLM = 10,000,000 stroops"));

      return {
        argsBuilder: (vaultId) => {
          const { vaultIdInput } = getExtra();
          void vaultIdInput;
          return argsDeposit(vaultId, walletState.publicKey ?? "", BigInt(amountInput.value));
        },
        validateExtra: () => {
          if (!amountInput.value || parseInt(amountInput.value, 10) < 1) return "Enter an amount > 0.";
          if (!walletState.publicKey) return "Connect a wallet first.";
          return null;
        },
      };
    },
    panel,
    rpcInput,
    contractInput,
  );
}

function buildHeartbeatPanel(panel: HTMLElement, rpcInput: HTMLInputElement, contractInput: HTMLInputElement): void {
  buildVaultIdPanel(
    "Heartbeat",
    "Send a heartbeat as the vault owner to reset the deadline to now + interval.",
    "heartbeat",
    (_card, _getExtra) => ({
      argsBuilder: (vaultId) => argsHeartbeat(vaultId),
      validateExtra: () => {
        if (!walletState.publicKey) return "Connect a wallet first.";
        return null;
      },
    }),
    panel,
    rpcInput,
    contractInput,
  );
}

function buildWithdrawPanel(panel: HTMLElement, rpcInput: HTMLInputElement, contractInput: HTMLInputElement): void {
  buildVaultIdPanel(
    "Withdraw",
    "Withdraw tokens from the vault before the deadline (owner only).",
    "withdraw",
    (card, _getExtra) => {
      const amountInput = document.createElement("input");
      amountInput.type = "number";
      amountInput.id = "withdraw-amount";
      amountInput.placeholder = "e.g. 500000 (stroops)";
      amountInput.min = "1";
      amountInput.setAttribute("aria-label", "Amount in stroops");
      card.appendChild(labeledField("Amount (stroops)", amountInput, "1 XLM = 10,000,000 stroops"));

      return {
        argsBuilder: (vaultId) => argsWithdraw(vaultId, BigInt(amountInput.value)),
        validateExtra: () => {
          if (!amountInput.value || parseInt(amountInput.value, 10) < 1) return "Enter an amount > 0.";
          return null;
        },
      };
    },
    panel,
    rpcInput,
    contractInput,
  );
}

function buildClosePanel(panel: HTMLElement, rpcInput: HTMLInputElement, contractInput: HTMLInputElement): void {
  buildVaultIdPanel(
    "Close",
    "Close the vault and return all funds to the owner (before the deadline, owner only).",
    "close",
    (_card, _getExtra) => ({
      argsBuilder: (vaultId) => argsClose(vaultId),
      validateExtra: () => null,
    }),
    panel,
    rpcInput,
    contractInput,
  );
}

function buildClaimPanel(panel: HTMLElement, rpcInput: HTMLInputElement, contractInput: HTMLInputElement): void {
  buildVaultIdPanel(
    "Claim",
    "Claim your proportional share after the vault matures (heir only).",
    "claim",
    (card, _getExtra) => {
      const heirInput = document.createElement("input");
      heirInput.type = "text";
      heirInput.id = "claim-heir";
      heirInput.placeholder = "Your address (G…)";
      heirInput.setAttribute("aria-label", "Heir address");

      // Auto-fill from wallet
      if (walletState.publicKey) heirInput.value = walletState.publicKey;
      card.appendChild(labeledField("Heir address", heirInput, "Defaults to your connected wallet."));

      return {
        argsBuilder: (vaultId) => argsClaim(vaultId, heirInput.value.trim()),
        validateExtra: () => {
          if (!heirInput.value.trim()) return "Enter the heir address.";
          return null;
        },
      };
    },
    panel,
    rpcInput,
    contractInput,
  );
}

function buildBumpPanel(panel: HTMLElement, rpcInput: HTMLInputElement, contractInput: HTMLInputElement): void {
  buildVaultIdPanel(
    "Bump",
    "Extend the vault's storage TTL so its data persists on the ledger for another ~180 days. Anyone can call this.",
    "bump",
    (_card, _getExtra) => ({
      argsBuilder: (vaultId) => argsBump(vaultId),
      validateExtra: () => null,
    }),
    panel,
    rpcInput,
    contractInput,
  );
}

// Suppress unused import warnings
void showToast;